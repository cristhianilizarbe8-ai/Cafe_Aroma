/* =========================================================
   Café Aroma · script.js  (versión con Supabase)
   ========================================================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const cap = t => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
const emailOk = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const soles = n => { const v = Math.round(Number(n) * 100) / 100; return 'S/. ' + (Number.isInteger(v) ? v : v.toFixed(2)); };
// Escapa texto que viene de la base de datos antes de ponerlo en el HTML (evita inyección de código)
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Fotografías locales de respaldo: se muestran aunque la URL guardada en Supabase no cargue.
const fotosLocales = {
  capuchino: 'img/capuchino.jpg', cappuccino: 'img/capuchino.jpg',
  espresso: 'img/espresso.jpg', americano: 'img/americano.jpg',
  ristretto: 'img/ristretto.jpg', latte: 'img/latte.jpg',
  mocha: 'img/mocha.jpg', mocca: 'img/mocha.jpg'
};
function fotoLocal(nombre = '') {
  const clave = nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return fotosLocales[clave] || 'img/hero-cafe.jpg';
}
function htmlFotoProducto(producto) {
  const respaldo = fotoLocal(producto.nombre);
  const principal = producto.imagen_url || respaldo;
  return `<img src="${esc(principal)}" data-respaldo="${respaldo}" alt="${esc(producto.nombre)}" loading="lazy" onerror="this.onerror=null;this.src=this.dataset.respaldo">`;
}

// ---------- Conexión a Supabase ----------
const CFG = window.CAFE_CONFIG || {};
const configurado = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY &&
  !CFG.SUPABASE_URL.includes('TU-PROYECTO') && !CFG.SUPABASE_ANON_KEY.includes('TU_ANON') && window.supabase);
const sb = configurado ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY) : null;
if (!configurado) $('#aviso-config').hidden = false;

// Traduce los errores de Supabase a mensajes claros
function msgError(err) {
  const m = (err && err.message) || String(err || '');
  if (/invalid login credentials/i.test(m)) return 'Correo o contraseña incorrectos.';
  if (/already registered|already been registered/i.test(m)) return 'Ese correo ya está registrado. Inicia sesión.';
  if (/email not confirmed/i.test(m)) return 'Confirma tu correo antes de iniciar sesión (revisa tu bandeja).';
  if (/rate limit|too many/i.test(m)) return 'Demasiados intentos. Espera un momento e inténtalo de nuevo.';
  if (/password should be at least/i.test(m)) return 'La contraseña es demasiado corta.';
  if (/failed to fetch|network/i.test(m)) return 'No hay conexión con el servidor. Revisa tu internet.';
  if (/row-level security|permission denied/i.test(m)) return 'No tienes permiso para hacer esto.';
  return m || 'Ocurrió un error. Inténtalo de nuevo.';
}

// ---------- Estado ----------
let usuario = null;          // usuario de Supabase Auth
let perfil = null;           // fila de la tabla profiles
let categorias = [];
let productos = [];
let favoritos = new Set();   // ids de productos favoritos
let filtro = 'todos', consulta = '';
let irAPagoTrasLogin = false;
let carrito = [];            // [{id, cant}]
let cupon = '';              // código de cupón aplicado
let calculo = null;          // último cálculo de precios hecho por el servidor
const MIN_CANT_DESC = 5;     // descuento automático: 5 o más productos = 10 %
try { carrito = JSON.parse(localStorage.getItem('cafearoma_carrito') || '[]'); } catch { carrito = []; }
const guardarCarrito = () => { try { localStorage.setItem('cafearoma_carrito', JSON.stringify(carrito)); } catch {} };

// ---------- Avisos (toast) ----------
let tToast;
function aviso(txt) {
  const t = $('#toast');
  t.textContent = txt; t.classList.add('ver');
  clearTimeout(tToast); tToast = setTimeout(() => t.classList.remove('ver'), 2800);
}

// ---------- Navbar ----------
const nav = $('#nav');
const onScroll = () => nav.classList.toggle('solido', scrollY > 30);
addEventListener('scroll', onScroll, { passive: true }); onScroll();
$('#btn-menu').addEventListener('click', () => $('#enlaces').classList.toggle('abierto'));
$$('#enlaces a').forEach(a => a.addEventListener('click', () => $('#enlaces').classList.remove('abierto')));

// ---------- Granos flotando en el hero ----------
(() => {
  const c = $('.granos');
  for (let i = 0; i < 14; i++) {
    const g = document.createElement('i'); g.className = 'grano';
    const s = 14 + Math.random() * 26;
    g.style.cssText = `width:${s}px;height:${s * 1.35}px;left:${Math.random() * 96}%;top:${Math.random() * 96}%;--r:${Math.random() * 360}deg;` +
      `animation-delay:${-Math.random() * 9}s;animation-duration:${7 + Math.random() * 6}s`;
    c.appendChild(g);
  }
})();

// =====================================================================
//  CATÁLOGO (desde la base de datos)
// =====================================================================
async function cargarCatalogo() {
  const grilla = $('#grilla');
  if (!sb) { grilla.innerHTML = '<p class="estado-grilla">Configura Supabase en <b>config.js</b> para ver el catálogo.</p>'; return; }
  grilla.innerHTML = '<p class="estado-grilla">Cargando carta…</p>';
  const [c, p] = await Promise.all([
    sb.from('categorias').select('id,nombre').order('nombre'),
    sb.from('productos').select('id,nombre,descripcion,precio,categoria_id,imagen_url,nuevo').eq('activo', true).order('id'),
  ]);
  if (c.error || p.error) {
    grilla.innerHTML = `<p class="estado-grilla">No se pudo cargar la carta.<br><small>${esc(msgError(c.error || p.error))}</small><br>
      <button class="btn" id="reintentar">Reintentar</button></p>`;
    $('#reintentar').addEventListener('click', cargarCatalogo);
    return;
  }
  categorias = c.data; productos = p.data;
  $('#filtros').innerHTML = `<button class="${filtro === 'todos' ? 'on' : ''}" data-cat="todos">Todos</button>` +
    categorias.map(x => `<button class="${filtro == x.id ? 'on' : ''}" data-cat="${x.id}">${esc(x.nombre)}</button>`).join('');
  dibujarCatalogo(); dibujarCarrito();
}

function dibujarCatalogo() {
  const q = consulta.toLowerCase();
  const lista = productos.filter(p => (filtro === 'todos' || p.categoria_id == filtro) && p.nombre.toLowerCase().includes(q));
  $('#grilla').innerHTML = lista.map((p, i) => `
    <article class="item" style="animation-delay:${i * .07}s">
      ${p.nuevo ? '<span class="nuevo">Nuevo</span>' : ''}
      <button class="fav ${favoritos.has(p.id) ? 'on' : ''}" data-fav="${p.id}" aria-label="Favorito"><svg><use href="#i-heart"/></svg></button>
      <div class="foto">${htmlFotoProducto(p)}</div>
      <h3>${esc(p.nombre)}</h3>
      <p class="desc">${esc(p.descripcion)}</p>
      <div class="pie-item"><span class="precio">${soles(p.precio)}</span>
        <button class="mas" data-add="${p.id}" aria-label="Añadir ${esc(p.nombre)}"><svg><use href="#i-plus"/></svg><span>Añadir</span></button></div>
    </article>`).join('') || '<p class="vacio">No encontramos resultados 😕</p>';
}
$('#filtros').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  $$('#filtros button').forEach(x => x.classList.toggle('on', x === b));
  filtro = b.dataset.cat; dibujarCatalogo();
});
$('#buscar').addEventListener('input', e => { consulta = e.target.value.trim(); dibujarCatalogo(); });
$('#grilla').addEventListener('click', e => {
  const a = e.target.closest('[data-add]'); if (a) return agregar(+a.dataset.add);
  const f = e.target.closest('[data-fav]'); if (f) return alternarFavorito(+f.dataset.fav);
});

// =====================================================================
//  FAVORITOS
// =====================================================================
async function cargarFavoritos() {
  favoritos = new Set();
  if (!sb || !usuario) return dibujarCatalogo();
  const { data } = await sb.from('favoritos').select('producto_id').eq('usuario_id', usuario.id);
  favoritos = new Set((data || []).map(x => x.producto_id));
  dibujarCatalogo();
}
async function alternarFavorito(id) {
  if (!usuario) { aviso('Inicia sesión para guardar favoritos'); return abrirModal('login'); }
  const era = favoritos.has(id);
  era ? favoritos.delete(id) : favoritos.add(id);           // se actualiza al instante
  $$(`[data-fav="${id}"]`).forEach(b => b.classList.toggle('on', !era));
  const { error } = era
    ? await sb.from('favoritos').delete().eq('usuario_id', usuario.id).eq('producto_id', id)
    : await sb.from('favoritos').insert({ usuario_id: usuario.id, producto_id: id });
  if (error) {                                               // si falla, se revierte
    era ? favoritos.add(id) : favoritos.delete(id);
    $$(`[data-fav="${id}"]`).forEach(b => b.classList.toggle('on', era));
    aviso(msgError(error));
  } else aviso(era ? 'Quitado de favoritos' : 'Añadido a favoritos ♥');
}

// =====================================================================
//  CARRITO (se guarda en el navegador)
// =====================================================================
const prod = id => productos.find(p => p.id === id);
function agregar(id, n = 1, silencioso = false) {
  const p = prod(id); if (!p) return;
  const l = carrito.find(x => x.id === id);
  l ? l.cant = Math.min(50, l.cant + n) : carrito.push({ id, cant: n });
  guardarCarrito(); dibujarCarrito();
  if (!silencioso) aviso(`${p.nombre} añadido al carrito`);
}
const lineasCarrito = () => carrito.filter(l => prod(l.id));
const totalCarrito = () => lineasCarrito().reduce((s, l) => s + l.cant * prod(l.id).precio, 0);
function dibujarCarrito() {
  if (productos.length) { carrito = lineasCarrito(); guardarCarrito(); }  // quita productos que ya no existen
  const n = carrito.reduce((s, l) => s + l.cant, 0);
  const b = $('#cuenta'); b.textContent = n; b.classList.toggle('ver', n > 0);
  recalcular();
  $('#lista-carrito').innerHTML = carrito.length ? carrito.map(l => {
    const p = prod(l.id); if (!p) return '';
    return `<div class="lin">
      <div class="mini"><svg><use href="#taza"/></svg>${p.imagen_url ? `<img src="${esc(p.imagen_url)}" alt="" onerror="this.remove()">` : ''}</div>
      <div><b>${esc(p.nombre)}</b><small>${soles(p.precio * l.cant)}</small>
        <div class="cant"><button data-menos="${p.id}" aria-label="Menos"><svg><use href="#i-minus"/></svg></button><span>${l.cant}</span>
          <button data-mas="${p.id}" aria-label="Más"><svg><use href="#i-plus"/></svg></button></div></div>
      <button class="quitar" data-quitar="${p.id}" aria-label="Quitar"><svg><use href="#i-trash"/></svg></button></div>`;
  }).join('') : '<div class="vacio-c"><svg><use href="#i-cart"/></svg><p>Tu carrito está vacío.<br>¡Agrega tu primer café!</p></div>';
}
$('#lista-carrito').addEventListener('click', e => {
  const m = e.target.closest('[data-mas]'), r = e.target.closest('[data-menos]'), q = e.target.closest('[data-quitar]');
  if (m) { const l = carrito.find(x => x.id == m.dataset.mas); l.cant = Math.min(50, l.cant + 1); }
  if (r) { const l = carrito.find(x => x.id == r.dataset.menos); if (--l.cant <= 0) carrito = carrito.filter(x => x !== l); }
  if (q) carrito = carrito.filter(x => x.id != q.dataset.quitar);
  guardarCarrito(); dibujarCarrito();
});
// ----- Precios, descuento por cantidad y cupón (el servidor calcula; aquí solo se muestra) -----
let seqCalculo = 0;
const itemsRPC = () => lineasCarrito().map(l => ({ producto_id: l.id, cantidad: l.cant }));
const MIN_DESC_CANT = 5; // misma regla que el servidor (paso1_cupones.sql)
function pintarTotales(d) {
  $('#sub-total').textContent = soles(d.subtotal);
  $('#desc-fila').hidden = !(d.descuento > 0);
  $('#desc-motivo').textContent = d.motivo || 'Descuento';
  $('#desc-monto').textContent = '−' + soles(d.descuento);
  $('#total').textContent = soles(d.total);
}
function pintarAviso(txt, tipo) {
  const m = $('#cupon-msg'); m.hidden = !txt; m.textContent = txt || ''; m.className = 'cupon-msg ' + (tipo || '');
}
async function recalcular(mostrarMsg = false) {
  const n = lineasCarrito().reduce((s, l) => s + l.cant, 0), sub = totalCarrito(), mi = ++seqCalculo;
  calculo = { subtotal: sub, descuento: 0, total: sub, motivo: null, cantidad: n, cupon_ok: false };
  pintarTotales(calculo);
  if (!n) { pintarAviso(''); return calculo; }
  // pista de ahorro por cantidad
  if (!mostrarMsg) pintarAviso(n < MIN_CANT_DESC && !cupon ? `Lleva ${MIN_CANT_DESC - n} más y ahorra 10 % en todo tu pedido` : '', 'pista');
  if (!sb) return calculo;
  const { data, error } = await sb.rpc('calcular_precio', { p_items: itemsRPC(), p_cupon: cupon || null });
  if (mi !== seqCalculo) return calculo;                       // llegó una respuesta más nueva
  if (error || !data) return calculo;                          // sin función en la BD: se muestra el subtotal
  calculo = data; pintarTotales(data);
  if (cupon && !data.cupon_ok && !/cantidad/.test(data.mensaje || '')) { cupon = ''; $('#cupon-input').value = ''; }
  if (mostrarMsg) pintarAviso(data.mensaje || (data.cupon_ok ? `Cupón aplicado ✔ ${data.motivo.replace(/^Cupón /, '')}` : ''), data.cupon_ok ? 'ok' : (data.mensaje ? 'mal' : ''));
  return calculo;
}
$('#cupon-aplicar').addEventListener('click', async () => {
  const c = $('#cupon-input').value.trim().toUpperCase();
  if (!lineasCarrito().length) return pintarAviso('Agrega un producto antes de usar un cupón.', 'mal');
  if (!c) { cupon = ''; return recalcular(); }
  cupon = c; $('#cupon-input').value = c; await recalcular(true);
});
$('#cupon-input').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#cupon-aplicar').click(); } });

const abrirCarrito = v => { $('#panel').classList.toggle('ver', v); $('#velo').classList.toggle('ver', v); };
$('#btn-carrito').addEventListener('click', () => abrirCarrito(true));
$('#cerrar-carrito').addEventListener('click', () => abrirCarrito(false));
$('#velo').addEventListener('click', () => abrirCarrito(false));
$('#btn-pagar').addEventListener('click', () => {
  if (!lineasCarrito().length) return aviso('Agrega un producto primero');
  abrirCarrito(false);
  if (!usuario) { irAPagoTrasLogin = true; aviso('Inicia sesión para pagar'); return abrirModal('login'); }
  abrirVista('pago');
});

// =====================================================================
//  LOGIN / REGISTRO (Supabase Auth)
// =====================================================================
const modal = $('#modal');
function abrirModal(modo = 'login') {
  cambiarModo(modo);
  modal.classList.add('ver'); modal.setAttribute('aria-hidden', 'false');
  setTimeout(() => $(modo === 'login' ? '#login-email' : '#reg-nombre').focus(), 350);
}
function cerrarModal() { modal.classList.remove('ver'); modal.setAttribute('aria-hidden', 'true'); }
function cambiarModo(modo) {
  const login = modo === 'login';
  $('#form-login').hidden = !login; $('#form-registro').hidden = login;
  $('#tabs').dataset.pos = login ? 0 : 1;
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.auth === modo));
}
document.addEventListener('click', e => {
  const a = e.target.closest('[data-auth]'); if (!a) return;
  e.preventDefault();
  $('#enlaces').classList.remove('abierto');
  modal.classList.contains('ver') ? cambiarModo(a.dataset.auth) : abrirModal(a.dataset.auth);
});
$('#cerrar-modal').addEventListener('click', cerrarModal);
modal.addEventListener('click', e => { if (e.target === modal) cerrarModal(); });

$$('.ojo').forEach(b => b.addEventListener('click', () => {
  const i = b.parentElement.querySelector('input'); const ver = i.type === 'password';
  i.type = ver ? 'text' : 'password'; b.classList.toggle('ver', ver);
}));
$('#reg-pass').addEventListener('input', e => {
  const v = e.target.value; let n = 0;
  if (v.length >= 6) n++; if (v.length >= 8 && /[A-Z]/.test(v) && /\d/.test(v)) n++; if (v.length >= 10 && /[^A-Za-z0-9]/.test(v)) n++;
  $('#fuerza').className = 'fuerza' + (v ? ' f' + Math.max(n, 1) : '');
  $('#fuerza-txt').textContent = v ? ['Débil', 'Media', 'Fuerte'][Math.max(n, 1) - 1] : '';
});

const falla = (el, msg) => { el.textContent = ''; setTimeout(() => el.textContent = msg, 0); };
function ocupado(form, v, txt) {
  const b = $('button[type=submit]', form);
  if (!b.dataset.txt) b.dataset.txt = b.innerHTML;
  b.disabled = v; b.innerHTML = v ? txt : b.dataset.txt;
}

$('#form-login').addEventListener('submit', async e => {
  e.preventDefault();
  const email = $('#login-email').value.trim(), pass = $('#login-pass').value, err = $('#login-error');
  if (!sb) return falla(err, 'Falta configurar Supabase (config.js).');
  if (!emailOk(email)) return falla(err, 'Escribe un correo válido.');
  if (pass.length < 6) return falla(err, 'La contraseña debe tener al menos 6 caracteres.');
  err.textContent = ''; ocupado(e.target, true, 'Entrando…');
  const { error } = await sb.auth.signInWithPassword({ email, password: pass });
  ocupado(e.target, false);
  if (error) return falla(err, msgError(error));
  e.target.reset(); cerrarModal();                       // el resto lo hace onAuthStateChange → aplicarSesion
});

$('#form-registro').addEventListener('submit', async e => {
  e.preventDefault();
  const v = id => $('#' + id).value.trim(), err = $('#reg-error');
  const nombre = v('reg-nombre'), p1 = $('#reg-pass').value, correo = v('reg-email');
  if (!sb) return falla(err, 'Falta configurar Supabase (config.js).');
  if (nombre.length < 3) return falla(err, 'Escribe tu nombre completo.');
  if (!emailOk(correo)) return falla(err, 'Correo no válido.');
  if (!/^\d{9}$/.test(v('reg-tel'))) return falla(err, 'El teléfono debe tener 9 dígitos.');
  if (!v('reg-fecha')) return falla(err, 'Ingresa tu fecha de nacimiento.');
  if (p1.length < 6) return falla(err, 'La contraseña debe tener al menos 6 caracteres.');
  if (p1 !== $('#reg-pass2').value) return falla(err, 'Las contraseñas no coinciden.');
  if (!$('#reg-terminos').checked) return falla(err, 'Debes aceptar los términos y condiciones.');
  err.textContent = ''; ocupado(e.target, true, 'Creando cuenta…');
  const { data, error } = await sb.auth.signUp({
    email: correo, password: p1,
    options: { data: { nombre, telefono: v('reg-tel'), fecha_nacimiento: v('reg-fecha') } },
  });
  ocupado(e.target, false);
  if (error) return falla(err, msgError(error));
  if (data.user && data.user.identities && data.user.identities.length === 0) return falla(err, 'Ese correo ya está registrado. Inicia sesión.');
  e.target.reset(); $('#fuerza').className = 'fuerza'; $('#fuerza-txt').textContent = '';
  if (!data.session) {                                   // el proyecto exige confirmar el correo
    cambiarModo('login'); $('#login-email').value = correo;
    aviso('Cuenta creada. Revisa tu correo para confirmarla y luego inicia sesión.');
  } else cerrarModal();
});

// Se ejecuta cada vez que alguien inicia o cierra sesión
let primeraSesion = true;
async function aplicarSesion(session) {
  const eraVisitante = !usuario;
  usuario = session ? session.user : null;
  perfil = null;
  if (usuario) {
    const { data } = await sb.from('profiles').select('*').eq('id', usuario.id).maybeSingle();
    perfil = data || { id: usuario.id, nombre: usuario.user_metadata?.nombre || usuario.email.split('@')[0], rol: 'usuario' };
  }
  pintarNav();
  await cargarFavoritos();
  if (usuario && eraVisitante && !primeraSesion) {
    const n = nombreCorto();
    aviso(`¡Bienvenido, ${n}!${perfil.rol === 'admin' ? ' (modo administrador)' : ''}`);
    if (irAPagoTrasLogin && lineasCarrito().length) { irAPagoTrasLogin = false; abrirVista('pago'); }
    else $('#catalogo').scrollIntoView({ behavior: 'smooth' });
  }
  if (!usuario && !primeraSesion) cerrarVista();
  primeraSesion = false;
  if (typeof botSesion === 'function') botSesion();   // el chat escucha los cambios de estado de tus pedidos
}
const nombreCorto = () => cap(((perfil && perfil.nombre) || (usuario && usuario.email) || 'amigo').split(/[\s@._-]/)[0]);

function pintarNav() {
  const dentro = !!usuario;
  $('#btn-sesion').hidden = dentro; $('#btn-sesion-movil').hidden = dentro;
  $('#cuenta-wrap').hidden = !dentro;
  $$('.solo-visitante').forEach(el => el.hidden = dentro);
  if (!dentro) { $('#menu-usuario').hidden = true; return; }
  const n = nombreCorto();
  pintarAvatar($('#chip-ini'), n, perfil && perfil.avatar_url); $('#chip-nombre').textContent = n;
  $('#mu-nombre').textContent = (perfil && perfil.nombre) || n; $('#mu-correo').textContent = usuario.email;
  const admin = perfil && perfil.rol === 'admin';
  $('#mu-rol').hidden = !admin; $('#mu-admin').hidden = !admin;
}

// menú de la cuenta
$('#btn-cuenta').addEventListener('click', e => {
  e.stopPropagation();
  const m = $('#menu-usuario'); m.hidden = !m.hidden; $('#btn-cuenta').setAttribute('aria-expanded', String(!m.hidden));
});
document.addEventListener('click', e => { if (!e.target.closest('#cuenta-wrap')) $('#menu-usuario').hidden = true; });
$('#menu-usuario').addEventListener('click', e => {
  const b = e.target.closest('[data-vista]'); if (!b) return;
  $('#menu-usuario').hidden = true; abrirVista(b.dataset.vista);
});
$('#btn-salir').addEventListener('click', async () => {
  $('#menu-usuario').hidden = true;
  const { error } = await sb.auth.signOut();
  error ? aviso(msgError(error)) : aviso('Sesión cerrada. ¡Hasta pronto!');
});

// =====================================================================
//  VISTAS DE CUENTA: perfil, pedidos, favoritos, pago
// =====================================================================
const vista = $('#vista'), cuerpo = $('#vista-cuerpo');
function abrirVista(nombre) {
  if (!usuario) return abrirModal('login');
  vista.classList.add('ver'); vista.setAttribute('aria-hidden', 'false');
  ({ perfil: vistaPerfil, pedidos: vistaPedidos, favoritos: vistaFavoritos, pago: vistaPago }[nombre])();
}
function cerrarVista() { vista.classList.remove('ver'); vista.setAttribute('aria-hidden', 'true'); }
$('#cerrar-vista').addEventListener('click', cerrarVista);
vista.addEventListener('click', e => { if (e.target === vista) cerrarVista(); });
addEventListener('keydown', e => { if (e.key === 'Escape') { cerrarModal(); cerrarVista(); abrirCarrito(false); $('#menu-usuario').hidden = true; } });

// ----- Comprobante de pago (PDF + correo) · usa la función "enviar-comprobante" de Supabase -----
async function pedirComprobante(id, enviar) {
  const { data, error } = await sb.functions.invoke('enviar-comprobante', { body: { pedido_id: id, enviar } });
  if (error || !data) {
    const m = (error && error.message) || '';
    throw new Error(/non-2xx|Failed to send|not found|404/i.test(m)
      ? 'El comprobante aún no está activado (falta publicar la función en Supabase).' : (m || 'No se pudo generar el comprobante.'));
  }
  if (data.error) throw new Error(data.error);
  return data;
}
function descargarPDF(d) {
  const bytes = Uint8Array.from(atob(d.pdf_base64), c => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const a = document.createElement('a'); a.href = url; a.download = d.nombre; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// ----- Mi perfil -----
// ----- Foto de perfil (helpers) -----
function pintarAvatar(el, nombre, url) {
  if (!el) return;
  el.textContent = (nombre || '?').trim()[0].toUpperCase();
  if (!url) return;
  const im = new Image(); im.alt = '';
  im.onload = () => { el.textContent = ''; el.appendChild(im); };
  im.src = url;   // se asigna como propiedad (no como HTML): sin riesgo de inyección
}
function reducirImagen(file, lado = 256) {
  return new Promise((ok, mal) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const s = Math.min(img.width, img.height), c = document.createElement('canvas');
      c.width = c.height = lado;
      c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, lado, lado);
      URL.revokeObjectURL(url);
      c.toBlob(b => b ? ok(b) : mal(new Error('No se pudo procesar la imagen.')), 'image/jpeg', .88);
    };
    img.onerror = () => { URL.revokeObjectURL(url); mal(new Error('El archivo no es una imagen válida.')); };
    img.src = url;
  });
}

function vistaPerfil() {
  const esAdmin = perfil.rol === 'admin';
  const desde = perfil.creado_en ? new Date(perfil.creado_en).toLocaleDateString('es-PE', { month: 'short', year: 'numeric' }) : '—';
  cuerpo.innerHTML = `
    <h3>Mi perfil</h3><p class="sub">${esAdmin ? 'Cuenta de administrador' : 'Tus datos personales'}</p>
    <div class="perfil-cab">
      <div class="av-grande" id="pf-av" aria-hidden="true"></div>
      <div class="perfil-quien">
        <b id="pf-nombre-vista">${esc(perfil.nombre || nombreCorto())}</b>
        <span class="rol-tag ${esAdmin ? 'admin' : ''}">${esAdmin ? 'Administrador' : 'Cliente'}</span>
        <div class="foto-acc">
          <input type="file" id="pf-foto" class="vh" accept="image/png,image/jpeg,image/webp">
          <label for="pf-foto" class="mini-btn" id="pf-foto-lbl">${perfil.avatar_url ? 'Cambiar foto' : 'Subir foto'}</label>
          <button type="button" class="mini-btn claro" id="pf-foto-quitar" ${perfil.avatar_url ? '' : 'hidden'}>Quitar</button>
        </div>
        <small class="foto-ayuda">JPG, PNG o WebP. Se recorta en círculo.</small>
      </div>
    </div>
    <div class="perfil-stats">
      <div><b id="pf-n-pedidos">…</b><span>Pedidos</span></div>
      <div><b>${favoritos.size}</b><span>Favoritos</span></div>
      <div><b>${esc(desde)}</b><span>Miembro desde</span></div>
    </div>
    <form id="form-perfil" novalidate>
      <label class="campo solo-lectura"><svg><use href="#i-mail"/></svg><input type="email" value="${esc(usuario.email)}" readonly aria-label="Correo electrónico (no editable)"></label>
      <label class="campo"><svg><use href="#i-user"/></svg><input type="text" id="pf-nombre" placeholder="Nombre completo" value="${esc(perfil.nombre)}" aria-label="Nombre completo"></label>
      <label class="campo"><svg><use href="#i-phone"/></svg><input type="tel" id="pf-tel" placeholder="Teléfono (9 dígitos)" maxlength="9" value="${esc(perfil.telefono)}" aria-label="Teléfono"></label>
      <p class="error" id="pf-error" role="alert"></p>
      <button class="btn bloque" type="submit">Guardar cambios <svg><use href="#i-check"/></svg></button>
    </form>`;
  pintarAvatar($('#pf-av'), perfil.nombre || nombreCorto(), perfil.avatar_url);
  sb.from('pedidos').select('id', { count: 'exact', head: true }).eq('usuario_id', usuario.id)
    .then(({ count }) => { const n = $('#pf-n-pedidos'); if (n) n.textContent = count ?? 0; });

  const err = $('#pf-error');
  const guardarAvatar = async url => {
    const { error } = await sb.from('profiles').update({ avatar_url: url }).eq('id', usuario.id);
    if (error) throw new Error(/avatar_url/.test(error.message || '') ? 'Falta ejecutar paso4_perfil.sql en Supabase.' : msgError(error));
    perfil.avatar_url = url; pintarNav(); vistaPerfil();
  };
  $('#pf-foto').addEventListener('change', async ev => {
    const f = ev.target.files[0]; if (!f) return;
    if (!/^image\/(png|jpe?g|webp)$/.test(f.type)) return falla(err, 'Elige una imagen JPG, PNG o WebP.');
    if (f.size > 8 * 1024 * 1024) return falla(err, 'La imagen pesa demasiado (máximo 8 MB).');
    err.textContent = ''; $('#pf-foto-lbl').textContent = 'Subiendo…';
    try {
      const blob = await reducirImagen(f);
      const ruta = `${usuario.id}/avatar.jpg`;
      const { error } = await sb.storage.from('avatares').upload(ruta, blob, { contentType: 'image/jpeg', upsert: true, cacheControl: '3600' });
      if (error) throw new Error(/bucket/i.test(error.message || '') ? 'Falta ejecutar paso4_perfil.sql en Supabase.' : msgError(error));
      const { data } = sb.storage.from('avatares').getPublicUrl(ruta);
      await guardarAvatar(`${data.publicUrl}?v=${Date.now()}`);
      aviso('Foto de perfil actualizada ✔');
    } catch (x) { $('#pf-foto-lbl').textContent = perfil.avatar_url ? 'Cambiar foto' : 'Subir foto'; falla(err, x.message); }
  });
  $('#pf-foto-quitar').addEventListener('click', async () => {
    try {
      await sb.storage.from('avatares').remove([`${usuario.id}/avatar.jpg`]);
      await guardarAvatar(null); aviso('Foto eliminada');
    } catch (x) { falla(err, x.message); }
  });

  $('#form-perfil').addEventListener('submit', async e => {
    e.preventDefault();
    const nombre = $('#pf-nombre').value.trim(), tel = $('#pf-tel').value.trim();
    if (nombre.length < 3) return falla(err, 'Escribe tu nombre completo (mínimo 3 letras).');
    if (tel && !/^\d{9}$/.test(tel)) return falla(err, 'El teléfono debe tener exactamente 9 dígitos.');
    err.textContent = ''; ocupado(e.target, true, 'Guardando…');
    const { error } = await sb.from('profiles').update({ nombre, telefono: tel || null }).eq('id', usuario.id);
    ocupado(e.target, false);
    if (error) return falla(err, msgError(error));
    perfil.nombre = nombre; perfil.telefono = tel || null; pintarNav();
    $('#pf-nombre-vista').textContent = nombre; pintarAvatar($('#pf-av'), nombre, perfil.avatar_url);
    aviso('Perfil actualizado ✔');
  });
}

// ----- Mis pedidos -----
async function vistaPedidos() {
  cuerpo.innerHTML = '<h3>Mis pedidos</h3><p class="cargando">Cargando…</p>';
  const { data, error } = await sb.from('pedidos').select('*, pedido_items(*)').eq('usuario_id', usuario.id).order('creado_en', { ascending: false });
  if (error) return cuerpo.innerHTML = `<h3>Mis pedidos</h3><p class="vacio-v">${esc(msgError(error))}</p>`;
  if (!data.length) return cuerpo.innerHTML = '<h3>Mis pedidos</h3><div class="vacio-v"><svg><use href="#i-box"/></svg><p>Aún no has hecho pedidos.<br>¡Pide tu primer café!</p></div>';
  cuerpo.innerHTML = '<h3>Mis pedidos</h3><p class="sub">Tu historial de compras</p>' + data.map(p => `
    <div class="pedido">
      <div class="pedido-cab"><b>Pedido #${p.id}</b><span class="estado ${esc(p.estado)}">${esc(p.estado)}</span></div>
      <small>${new Date(p.creado_en).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' })} · ${esc(p.metodo_pago)}</small>
      <ul>${p.pedido_items.map(i => `<li><span>${i.cantidad} × ${esc(i.nombre)}</span><span>${soles(i.cantidad * i.precio_unitario)}</span></li>`).join('')}</ul>
      ${p.descuento > 0 ? `<div class="pedido-desc"><span>${esc(p.descuento_motivo || 'Descuento')}</span><span>−${soles(p.descuento)}</span></div>` : ''}
      <div class="pedido-pie"><b>${soles(p.total)}</b><div class="pedido-btns">
        <button class="mini-btn claro" data-comp="${p.id}">Comprobante PDF</button><button class="mini-btn claro" data-reenviar="${p.id}">Enviar al correo</button>
        <button class="mini-btn" data-repetir="${p.id}">Volver a pedir</button></div></div>
    </div>`).join('');
  cuerpo.onclick = async e => {
    const c = e.target.closest('[data-comp],[data-reenviar]');
    if (c) {
      const enviar = !!c.dataset.reenviar, id = +(c.dataset.comp || c.dataset.reenviar), txt0 = c.textContent;
      c.disabled = true; c.textContent = 'Generando…';
      try {
        const d = await pedirComprobante(id, enviar);
        if (enviar) aviso(d.enviado ? `Comprobante enviado a ${d.correo} ✔` : (d.error_envio || 'No se pudo enviar el correo'));
        else { descargarPDF(d); aviso('Comprobante descargado ✔'); }
      } catch (x) { aviso(x.message); }
      c.disabled = false; c.textContent = txt0; return;
    }
    const b = e.target.closest('[data-repetir]'); if (!b) return;
    const ped = data.find(x => x.id == b.dataset.repetir); let n = 0;
    ped.pedido_items.forEach(i => { if (i.producto_id && prod(i.producto_id)) { agregar(i.producto_id, i.cantidad, true); n++; } });
    if (!n) return aviso('Esos productos ya no están disponibles');
    cerrarVista(); abrirCarrito(true); aviso('Productos añadidos al carrito');
  };
}

// ----- Favoritos -----
function vistaFavoritos() {
  const lista = productos.filter(p => favoritos.has(p.id));
  if (!lista.length) return cuerpo.innerHTML = '<h3>Favoritos</h3><div class="vacio-v"><svg><use href="#i-heart"/></svg><p>Todavía no tienes favoritos.<br>Toca el corazón ♥ en cualquier café.</p></div>';
  cuerpo.innerHTML = '<h3>Favoritos</h3><p class="sub">Tus cafés preferidos</p>' + lista.map(p => `
    <div class="pedido"><div class="pedido-cab"><b>${esc(p.nombre)}</b><span class="precio" style="font-size:18px">${soles(p.precio)}</span></div>
      <small>${esc(p.descripcion)}</small>
      <div class="pedido-pie" style="margin-top:10px"><button class="mini-btn" data-quitarfav="${p.id}" style="background:#f1e6d1;color:#3B2415">Quitar</button>
        <button class="mini-btn" data-addfav="${p.id}">Añadir al carrito</button></div></div>`).join('');
  cuerpo.onclick = async e => {
    const a = e.target.closest('[data-addfav]'), q = e.target.closest('[data-quitarfav]');
    if (a) agregar(+a.dataset.addfav);
    if (q) { await alternarFavorito(+q.dataset.quitarfav); vistaFavoritos(); }
  };
}

// ----- Pago -----
function vistaPago() {
  const ls = lineasCarrito();
  if (!ls.length) return cuerpo.innerHTML = '<h3>Pago</h3><div class="vacio-v"><svg><use href="#i-cart"/></svg><p>Tu carrito está vacío.</p></div>';
  cuerpo.innerHTML = `
    <h3>Finalizar pedido</h3><p class="sub">Dónde lo entregamos y cómo pagas</p>
    <form id="form-pago" novalidate>
      <div class="metodos modalidad" role="radiogroup" aria-label="Modalidad de entrega">
        <label><input type="radio" name="modalidad" value="delivery" checked><span>Delivery<small>A tu puerta</small></span></label>
        <label><input type="radio" name="modalidad" value="recojo"><span>Recojo en tienda<small>Sin costo de envío</small></span></label>
      </div>
      <p class="modalidad-info" id="mod-info" role="status"></p>
      <label class="campo" id="pg-dir-caja"><svg><use href="#i-pin"/></svg><input type="text" id="pg-dir" placeholder="Dirección de entrega" autocomplete="street-address" aria-label="Dirección de entrega"></label>
      <div class="metodos" role="radiogroup" aria-label="Método de pago">
        <label><input type="radio" name="metodo" value="yape" checked><span>Yape<small>Pago móvil</small></span></label>
        <label><input type="radio" name="metodo" value="tarjeta"><span>Tarjeta<small>Crédito / débito</small></span></label>
        <label><input type="radio" name="metodo" value="efectivo"><span>Efectivo<small id="ef-txt">Al recibir</small></span></label>
      </div>
      <div class="resumen">
        ${ls.map(l => `<div><span>${l.cant} × ${esc(prod(l.id).nombre)}</span><span>${soles(l.cant * prod(l.id).precio)}</span></div>`).join('')}
        ${calculo && calculo.descuento > 0 ? `<div><span>Subtotal</span><span>${soles(calculo.subtotal)}</span></div><div class="desc"><span>${esc(calculo.motivo)}</span><span>−${soles(calculo.descuento)}</span></div>` : ''}
        <div class="tot"><span>Total</span><b>${soles(calculo ? calculo.total : totalCarrito())}</b></div>
      </div>
      <p class="nota">Pago simulado para el proyecto: no se cobra ni se guardan datos de tarjeta. El total lo confirma el servidor.</p>
      <p class="error" id="pg-error"></p>
      <button class="btn bloque" type="submit">Confirmar pedido <svg><use href="#i-arrow"/></svg></button>
    </form>`;
  const TIENDA = 'Recojo en tienda · Café Aroma, Huancayo';
  const actualizarModalidad = () => {
    const rec = $('input[name=modalidad]:checked').value === 'recojo';
    $('#pg-dir-caja').hidden = rec;
    $('#ef-txt').textContent = rec ? 'Al recoger' : 'Al recibir';
    $('#mod-info').textContent = rec
      ? 'Tu pedido estará listo para recoger en la tienda (Lun–Dom · 8:00 a 22:00).'
      : 'Tiempo estimado de entrega: unos 30 minutos desde la confirmación.';
  };
  $$('input[name=modalidad]').forEach(r => r.addEventListener('change', actualizarModalidad));
  actualizarModalidad();
  $('#form-pago').addEventListener('submit', async e => {
    e.preventDefault();
    const recojo = $('input[name=modalidad]:checked').value === 'recojo';
    const dir = recojo ? TIENDA : $('#pg-dir').value.trim(), metodo = $('input[name=metodo]:checked').value, err = $('#pg-error');
    if (!recojo && dir.length < 5) return falla(err, 'Escribe una dirección de entrega válida (calle y número).');
    err.textContent = ''; ocupado(e.target, true, 'Procesando…');
    const items = ls.map(l => ({ producto_id: l.id, cantidad: l.cant }));
    const { data, error } = await sb.rpc('crear_pedido', { p_items: items, p_direccion: dir, p_metodo: metodo, p_cupon: cupon || null });
    ocupado(e.target, false);
    if (error) return falla(err, msgError(error));
    carrito = []; cupon = ''; $('#cupon-input').value = ''; guardarCarrito(); dibujarCarrito();
    cuerpo.innerHTML = `<div class="ok-grande"><div class="visto"><svg><use href="#i-check"/></svg></div>
      <h3>¡Pedido confirmado!</h3><p class="sub">Tu pedido <b>#${data}</b> fue registrado y está <b>pendiente</b>.</p>
      <p class="comp-estado" id="comp-estado">📄 Preparando tu comprobante…</p>
      <button class="btn bloque" id="comp-descargar" disabled>Descargar comprobante (PDF)</button>
      <button class="btn bloque secundario" data-vista-ir="pedidos">Ver mis pedidos</button>
      <button class="btn bloque secundario" data-vista-ir="cerrar">Seguir comprando</button></div>`;
    cuerpo.onclick = ev => {
      const b = ev.target.closest('[data-vista-ir]'); if (!b) return;
      b.dataset.vistaIr === 'pedidos' ? vistaPedidos() : cerrarVista();
    };
    // comprobante: se genera y se envía al correo registrado
    const idPedido = data, est = $('#comp-estado'), btn = $('#comp-descargar');
    pedirComprobante(idPedido, true).then(d => {
      est.textContent = d.enviado ? `✔ Enviamos tu comprobante a ${d.correo}` : `📄 Comprobante listo. ${d.error_envio || ''}`;
      est.classList.add(d.enviado ? 'ok' : 'aviso');
      btn.disabled = false; btn.onclick = () => descargarPDF(d);
    }).catch(x => { est.textContent = '⚠️ ' + x.message; est.classList.add('aviso'); });
  });
}

// =====================================================================
//  Animaciones al hacer scroll + arranque
// =====================================================================
$$('.encabezado,.servicios article,.nos-vis,.nos-txt,.cta .contenedor,.herramientas').forEach(el => el.classList.add('rev'));
const io = new IntersectionObserver(es => es.forEach(x => { if (x.isIntersecting) { x.target.classList.add('visto'); io.unobserve(x.target); } }), { threshold: .12 });
$$('.rev').forEach(el => io.observe(el));

(() => { const im = new Image(); im.onload = () => $('.nos-vis').classList.add('foto'); im.src = 'img/nosotros.jpg'; })();

dibujarCarrito();
cargarCatalogo();
if (sb) {
  sb.auth.getSession().then(({ data }) => aplicarSesion(data.session));
  // importante: no usar "await" dentro de este callback (lo recomienda Supabase)
  sb.auth.onAuthStateChange((evento, session) => {
    if (evento === 'INITIAL_SESSION') return;
    setTimeout(() => aplicarSesion(session), 0);
  });
} else pintarNav();


// ---- Acceso discreto al panel de administrador ----
// 1) Atajo de teclado: Ctrl + Alt + A
// 2) 5 clics seguidos sobre la línea "© 2026 Café Aroma" del pie de página
// (admin.html sigue validando el rol real en Supabase; esto solo es un atajo de navegación)
(function () {
  const ir = () => { location.href = 'admin.html'; };
  document.addEventListener('keydown', e => {
    if (e.ctrlKey && e.altKey && e.key.toLowerCase() === 'a') { e.preventDefault(); ir(); }
  });
  const pie = document.getElementById('pie-secreto');
  if (pie) {
    let n = 0, t;
    pie.addEventListener('click', () => {
      n++; clearTimeout(t); t = setTimeout(() => n = 0, 1500);
      if (n >= 5) { n = 0; ir(); }
    });
  }
})();
