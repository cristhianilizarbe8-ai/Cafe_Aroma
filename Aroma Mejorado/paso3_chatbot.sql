-- =====================================================================
--  PASO 3 · CHATBOT: avisos en tiempo real del estado del pedido
--  Pega esto en Supabase → SQL Editor → Run. (Se puede ejecutar varias veces.)
--  Activa "Realtime" en la tabla pedidos; las políticas RLS siguen protegiendo los datos
--  (cada cliente solo recibe cambios de SUS pedidos).
-- =====================================================================
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'pedidos') then
    alter publication supabase_realtime add table public.pedidos;
  end if;
end $$;
-- Para que el cambio traiga el estado anterior y el nuevo:
alter table public.pedidos replica identity full;
