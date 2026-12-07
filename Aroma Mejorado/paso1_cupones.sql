-- =====================================================================
--  PASO 1 · CUPONES DE DESCUENTO + DESCUENTO POR CANTIDAD
--  Pega TODO esto en Supabase → SQL Editor → New query → Run.
--  Se puede ejecutar más de una vez sin romper nada.
-- =====================================================================

-- 1) Tabla de cupones (solo el admin la ve; los clientes validan con la función de abajo)
create table if not exists public.cupones (
  codigo      text primary key check (codigo = upper(codigo) and length(codigo) between 3 and 30),
  porcentaje  numeric(5,2) not null check (porcentaje > 0 and porcentaje <= 100),
  activo      boolean not null default true,
  min_compra  numeric(10,2) not null default 0,
  usos_max    int,                       -- null = ilimitado
  usos        int not null default 0,
  vence       date,                      -- null = no vence
  creado_en   timestamptz not null default now()
);
alter table public.cupones enable row level security;
drop policy if exists "cupones: solo admin" on public.cupones;
create policy "cupones: solo admin" on public.cupones
  for all using (public.es_admin()) with check (public.es_admin());

-- 2) El pedido guarda cómo se calculó el total
alter table public.pedidos add column if not exists subtotal  numeric(10,2);
alter table public.pedidos add column if not exists descuento numeric(10,2) not null default 0;
alter table public.pedidos add column if not exists cupon     text;
alter table public.pedidos add column if not exists descuento_motivo text;

-- 3) Cálculo del precio (lo usa la tienda para mostrar y crear_pedido para cobrar).
--    Regla: 5 o más productos = 10 % automático. Si además hay cupón válido,
--    se aplica el MAYOR de los dos (no se suman).
create or replace function public.calcular_precio(p_items jsonb, p_cupon text default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  c_min_cant constant int     := 5;     -- cantidad mínima para el descuento automático
  c_pct_cant constant numeric := 10;    -- porcentaje del descuento por cantidad
  it jsonb; prod record; v_cant int;
  v_sub numeric(10,2) := 0; v_n int := 0;
  v_pct_auto numeric := 0; v_pct_cup numeric := 0;
  v_cup record; v_codigo text := upper(trim(coalesce(p_cupon,'')));
  v_msg text := null; v_pct numeric; v_desc numeric(10,2); v_motivo text := null; v_cup_ok boolean := false;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    return jsonb_build_object('subtotal',0,'cantidad',0,'descuento',0,'total',0,'motivo',null,'cupon_ok',false,'mensaje',null);
  end if;

  for it in select * from jsonb_array_elements(p_items) loop
    v_cant := (it ->> 'cantidad')::int;
    if v_cant is null or v_cant < 1 or v_cant > 50 then raise exception 'Cantidad no válida'; end if;
    select precio into prod from public.productos where id = (it ->> 'producto_id')::bigint and activo = true;
    if not found then raise exception 'Un producto del carrito ya no está disponible'; end if;
    v_sub := v_sub + v_cant * prod.precio; v_n := v_n + v_cant;
  end loop;

  if v_n >= c_min_cant then v_pct_auto := c_pct_cant; end if;

  if v_codigo <> '' then
    select * into v_cup from public.cupones where codigo = v_codigo;
    if not found or not v_cup.activo then v_msg := 'Ese cupón no existe o no está activo.';
    elsif v_cup.vence is not null and v_cup.vence < current_date then v_msg := 'Ese cupón ya venció.';
    elsif v_cup.usos_max is not null and v_cup.usos >= v_cup.usos_max then v_msg := 'Ese cupón ya alcanzó su límite de usos.';
    elsif v_sub < v_cup.min_compra then v_msg := 'Este cupón requiere una compra mínima de S/. ' || v_cup.min_compra || '.';
    else v_pct_cup := v_cup.porcentaje; v_cup_ok := true; end if;
  end if;

  if v_pct_cup >= v_pct_auto and v_pct_cup > 0 then
    v_pct := v_pct_cup; v_motivo := 'Cupón ' || v_codigo || ' (−' || trim(trailing '.' from trim(trailing '0' from v_pct::text)) || '%)';
  elsif v_pct_auto > 0 then
    v_pct := v_pct_auto; v_motivo := 'Por llevar ' || c_min_cant || ' o más productos (−' || c_pct_cant || '%)';
    if v_cup_ok then v_msg := 'Se aplicó el descuento por cantidad porque es mayor que el del cupón.'; v_cup_ok := false; end if;
  else v_pct := 0; end if;

  v_desc := round(v_sub * v_pct / 100, 2);
  return jsonb_build_object('subtotal',v_sub,'cantidad',v_n,'descuento',v_desc,'total',v_sub - v_desc,
    'motivo',v_motivo,'cupon_ok',v_cup_ok and v_motivo like 'Cupón%','mensaje',v_msg);
end;
$$;
revoke all on function public.calcular_precio(jsonb, text) from public;
grant execute on function public.calcular_precio(jsonb, text) to anon, authenticated;

-- 4) crear_pedido ahora acepta cupón (reemplaza a la versión anterior)
drop function if exists public.crear_pedido(jsonb, text, text);
create or replace function public.crear_pedido(
  p_items jsonb, p_direccion text, p_metodo text, p_cupon text default null
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_id bigint; it jsonb; prod record; v_cant int; r jsonb; v_cod text := upper(trim(coalesce(p_cupon,'')));
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión para hacer un pedido'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'El carrito está vacío'; end if;
  if p_metodo not in ('tarjeta','yape','efectivo') then raise exception 'Método de pago no válido'; end if;
  if coalesce(length(trim(p_direccion)), 0) < 5 then raise exception 'Escribe una dirección válida'; end if;

  r := public.calcular_precio(p_items, v_cod);

  insert into public.pedidos (usuario_id, total, subtotal, descuento, cupon, descuento_motivo, direccion, metodo_pago)
  values (auth.uid(), (r->>'total')::numeric, (r->>'subtotal')::numeric, (r->>'descuento')::numeric,
          case when (r->>'cupon_ok')::boolean then v_cod end, r->>'motivo', trim(p_direccion), p_metodo)
  returning id into v_id;

  for it in select * from jsonb_array_elements(p_items) loop
    v_cant := (it ->> 'cantidad')::int;
    select id, nombre, precio into prod from public.productos where id = (it ->> 'producto_id')::bigint and activo = true;
    insert into public.pedido_items (pedido_id, producto_id, nombre, cantidad, precio_unitario)
    values (v_id, prod.id, prod.nombre, v_cant, prod.precio);
  end loop;

  if (r->>'cupon_ok')::boolean then
    update public.cupones set usos = usos + 1 where codigo = v_cod;
  end if;
  return v_id;
end;
$$;
revoke all on function public.crear_pedido(jsonb, text, text, text) from public, anon;
grant execute on function public.crear_pedido(jsonb, text, text, text) to authenticated;

-- 5) Cupones de ejemplo
insert into public.cupones (codigo, porcentaje, min_compra) values ('AROMA10', 10, 0), ('BIENVENIDO15', 15, 20)
on conflict (codigo) do nothing;
