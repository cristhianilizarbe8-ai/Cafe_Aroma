/* =========================================================
   Café Aroma · Aroma Bot (asistente de la tienda)
   - Responde carta, precios, horarios, delivery, pagos y cupones
   - Consulta el estado de tus pedidos y AVISA en tiempo real cuando cambia
   - Puede añadir productos al carrito ("quiero 2 capuchinos")
   - Si no sabe algo, te pasa con una persona por WhatsApp
   Usa las variables de script.js (productos, usuario, sb, agregar, aviso, esc, soles…)
   ========================================================= */
(() => {
  const WHATSAPP = ((window.CAFE_CONFIG || {}).WHATSAPP || '51900000000').replace(/\D/g, '');
  const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const wa = (txt = 'Hola Café Aroma, necesito ayuda con mi pedido') => `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(txt)}`;
  const ESTADO = {
    pendiente:  ['⏳ Pendiente', 'Recibimos tu pedido y está en cola. En unos minutos pasa a preparación.'],
    preparando: ['👨‍🍳 Preparando', '¡Ya lo estamos preparando! ☕ Sale en breve.'],
    entregado:  ['✅ Entregado', 'Tu pedido fue entregado. ¡Que lo disfrutes!'],
    cancelado:  ['❌ Cancelado', 'Tu pedido fue cancelado. Si fue un error, escríbenos por WhatsApp y lo resolvemos.'],
  };

  // ---------- Interfaz ----------
  const raiz = document.createElement('div');
  raiz.id = 'bot';
  raiz.innerHTML = `
    <button class="bot-fab" id="bot-fab" aria-label="Abrir asistente de Café Aroma" aria-expanded="false">
      <svg viewBox="0 0 24 24" class="ico-chat"><path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><circle cx="9" cy="10.5" r="1.1" fill="currentColor"/><circle cx="12.5" cy="10.5" r="1.1" fill="currentColor"/><circle cx="16" cy="10.5" r="1.1" fill="currentColor"/></svg>
      <svg viewBox="0 0 24 24" class="ico-x"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>
      <span class="bot-badge" id="bot-badge" hidden>1</span>
    </button>
    <div class="bot-teaser" id="bot-teaser" hidden>¿Te ayudo con tu pedido? 👋</div>
    <section class="bot-panel" id="bot-panel" role="dialog" aria-label="Asistente Aroma" hidden>
      <header class="bot-cab">
        <span class="bot-av"><svg viewBox="0 0 24 24"><path d="M4 10h13v4a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5v-4z" fill="currentColor"/><path d="M17 11h1.5a2.5 2.5 0 0 1 0 5H17" fill="none" stroke="currentColor" stroke-width="1.8"/></svg></span>
        <div><b>Aroma</b><small><i></i> Asistente · responde al instante</small></div>
        <button class="bot-cerrar" id="bot-cerrar" aria-label="Cerrar chat"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button>
      </header>
      <div class="bot-msgs" id="bot-msgs" aria-live="polite"></div>
      <div class="bot-chips" id="bot-chips"></div>
      <form class="bot-form" id="bot-form" autocomplete="off">
        <input id="bot-input" type="text" placeholder="Escribe tu consulta…" maxlength="200" aria-label="Escribe tu consulta">
        <button type="submit" aria-label="Enviar"><svg viewBox="0 0 24 24"><path d="M4 12l16-8-6 16-3-7z" fill="currentColor"/></svg></button>
      </form>
    </section>`;
  document.body.appendChild(raiz);
  const $b = s => raiz.querySelector(s);
  const msgs = $b('#bot-msgs'), chips = $b('#bot-chips'), panel = $b('#bot-panel'), fab = $b('#bot-fab');
  let abierto = false, saludado = false, sinLeer = 0;

  const bajar = () => { msgs.scrollTop = msgs.scrollHeight; };
  function poner(clase, html, acciones = []) {
    const d = document.createElement('div'); d.className = 'bm ' + clase;
    d.innerHTML = `<div class="bm-t">${html}</div>`;
    if (acciones.length) {
      const a = document.createElement('div'); a.className = 'bm-acc';
      acciones.forEach(x => {
        const e = document.createElement(x.href ? 'a' : 'button');
        e.className = 'bm-btn'; e.textContent = x.t;
        if (x.href) { e.href = x.href; e.target = '_blank'; e.rel = 'noopener'; } else e.type = 'button', e.onclick = x.fn;
        a.appendChild(e);
      });
      d.appendChild(a);
    }
    msgs.appendChild(d); bajar(); return d;
  }
  const chipsBase = ['Ver la carta', 'Estado de mi pedido', 'Cupones y descuentos', 'Delivery', 'Horarios', 'Hablar con una persona'];
  function pintarChips(lista = chipsBase) {
    chips.innerHTML = ''; lista.forEach(t => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.onclick = () => enviar(t); chips.appendChild(b); });
  }
  // Respuesta del bot con "escribiendo…"
  function bot(html, acciones, siguientes) {
    return new Promise(res => {
      const t = poner('bot typing', '<span class="pto"></span><span class="pto"></span><span class="pto"></span>');
      setTimeout(() => { t.remove(); poner('bot', html, acciones); pintarChips(siguientes); if (!abierto) marcarNuevo(); res(); }, Math.min(300 + html.length * 3, 900));
    });
  }
  function marcarNuevo() { sinLeer++; const b = $b('#bot-badge'); b.textContent = sinLeer; b.hidden = false; }

  function abrir(v) {
    abierto = v; panel.hidden = !v; raiz.classList.toggle('abierto', v); fab.setAttribute('aria-expanded', String(v));
    $b('#bot-teaser').hidden = true;
    if (v) {
      sinLeer = 0; $b('#bot-badge').hidden = true;
      if (!saludado) { saludado = true; saludar(); }
      setTimeout(() => $b('#bot-input').focus(), 250); bajar();
    }
  }
  fab.onclick = () => abrir(!abierto);
  $b('#bot-cerrar').onclick = () => abrir(false);
  addEventListener('keydown', e => { if (e.key === 'Escape' && abierto) abrir(false); });
  window.abrirBot = () => abrir(true);

  function saludar() {
    const n = (typeof nombreCorto === 'function' && usuario) ? nombreCorto() : '';
    bot(`¡Hola${n ? ', ' + esc(n) : ''}! 👋 Soy <b>Aroma</b>, tu asistente. Puedo mostrarte la carta, ayudarte a pedir, avisarte cómo va tu pedido y resolver tus dudas <b>al instante</b>.`, [], chipsBase);
  }

  // ---------- Entender al cliente ----------
  const NUM = { un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10 };
  const palabrasProducto = p => norm(p.nombre).split(' ').filter(w => w.length >= 4 && w !== 'cafe');
  function productosEn(texto) {
    const out = [];
    (typeof productos !== 'undefined' ? productos : []).forEach(p => {
      for (const w of palabrasProducto(p)) {
        const i = texto.indexOf(w); if (i < 0) continue;
        const m = texto.slice(0, i).match(/(\d+|uno|una|un|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\s+(?:de\s+|cafes?\s+)?$/);
        out.push({ p, n: m ? Math.min(50, NUM[m[1]] || parseInt(m[1], 10) || 1) : 1 }); break;
      }
    });
    return out;
  }
  const lista = () => (typeof productos !== 'undefined' ? productos : []);

  async function estadoPedidos() {
    if (typeof sb === 'undefined' || !sb) return bot('Aún no puedo consultar pedidos porque la tienda no está conectada.');
    if (!usuario) return bot('Para ver tus pedidos necesito que <b>inicies sesión</b> 🙂', [{ t: 'Iniciar sesión', fn: () => { abrir(false); abrirModal('login'); } }]);
    const { data, error } = await sb.from('pedidos').select('id,total,estado,creado_en').eq('usuario_id', usuario.id).order('creado_en', { ascending: false }).limit(3);
    if (error) return bot('No pude consultar tus pedidos ahora. Inténtalo en un momento o escríbenos por WhatsApp.', [{ t: 'WhatsApp', href: wa() }]);
    if (!data.length) return bot('Todavía no tienes pedidos. ¿Quieres ver la carta?', [], ['Ver la carta']);
    const p = data[0], [et, tx] = ESTADO[p.estado] || [p.estado, ''];
    const otros = data.slice(1).map(x => `#${x.id} · ${esc((ESTADO[x.estado] || [x.estado])[0])}`).join('<br>');
    return bot(`Tu último pedido <b>#${p.id}</b> (${soles(p.total)}) está: <b>${et}</b><br>${tx}${otros ? `<br><br><small>Anteriores:<br>${otros}</small>` : ''}<br><br>🔔 Te avisaré aquí mismo cuando cambie de estado.`,
      [{ t: 'Ver mis pedidos', fn: () => { abrir(false); abrirVista('pedidos'); } }], ['Ver la carta', 'Hablar con una persona']);
  }

  function responder(raw) {
    const t = norm(raw);
    if (!t) return;
    // 1) pedir algo
    if (/\b(quiero|quisiera|agrega|agregar|anade|anadir|pon|ponme|pido|dame|comprar|ordenar|llevo)\b/.test(t)) {
      const hallados = productosEn(t);
      if (hallados.length) {
        hallados.forEach(h => agregar(h.p.id, h.n, true));
        const det = hallados.map(h => `${h.n} × ${esc(h.p.nombre)}`).join(', ');
        const total = typeof totalCarrito === 'function' ? soles(totalCarrito()) : '';
        return bot(`¡Listo! Añadí <b>${det}</b> a tu carrito ☕${total ? ` (total ${total})` : ''}.<br><small>Con 5 o más productos tienes <b>10 % de descuento</b>.</small>`,
          [{ t: 'Ver carrito', fn: () => { abrir(false); abrirCarrito(true); } }], ['Ver la carta', 'Cupones y descuentos']);
      }
      return bot('Dime qué café quieres y cuántos, por ejemplo: <i>“quiero 2 capuchinos”</i>. Mira la carta:', [], ['Ver la carta']);
    }
    // 2) precio de un producto
    if (/(cuanto|precio|cuesta|vale|sale)/.test(t)) {
      const h = productosEn(t);
      if (h.length) return bot(h.map(x => `<b>${esc(x.p.nombre)}</b>: ${soles(x.p.precio)} — ${esc(x.p.descripcion || '')}`).join('<br>'), [], ['Ver la carta', 'Cupones y descuentos']);
    }
    if (/\b(hola|holi|buenas|buenos dias|buenas tardes|buenas noches|hey|que tal)\b/.test(t) && t.split(' ').length <= 4) return bot('¡Hola! ☕ ¿En qué te ayudo hoy?', [], chipsBase);
    if (/(estado|pedido|orden|donde esta|demora|tarda|cuanto falta|seguimiento|ya llego|mi cafe)/.test(t)) return estadoPedidos();
    if (/(comprobante|boleta|factura|recibo|constancia)/.test(t))
      return bot('Al confirmar tu pedido te enviamos el <b>comprobante de pago en PDF</b> a tu correo registrado 📧. También puedes descargarlo o reenviarlo desde <b>Mis pedidos</b>.', [{ t: 'Ir a Mis pedidos', fn: () => { abrir(false); usuario ? abrirVista('pedidos') : abrirModal('login'); } }]);
    if (/(cupon|descuento|promo|oferta|codigo|rebaja)/.test(t))
      return bot('🎟️ <b>Descuentos</b><br>• Lleva <b>5 o más productos</b> y ahorra <b>10 %</b> automáticamente.<br>• Si tienes un <b>cupón</b>, escríbelo en tu carrito y pulsa <i>Aplicar</i>. Se usa el descuento mayor (no se suman).',
        [{ t: 'Abrir carrito', fn: () => { abrir(false); abrirCarrito(true); } }]);
    if (/(recomiend|sugier|que pido|que me das|que tomo|popular|el mejor|me antojo|algo (con|de|para|muy)|con chocolate|con leche|bien cargado)/.test(t)) {
      const L = lista(); if (!L.length) return bot('Aún estoy cargando la carta, inténtalo en un momento.');
      const bus = (...k) => L.filter(p => k.some(w => norm(p.nombre + ' ' + p.descripcion).includes(w)));
      let r = /(leche|suave|cremos|dulce)/.test(t) ? bus('leche', 'cremos') : /(fuerte|intenso|amargo|concentrad)/.test(t) ? bus('intenso', 'concentrad', 'profund') : /(chocolate)/.test(t) ? bus('chocolate') : L.filter(p => p.nuevo);
      if (!r.length) r = L.slice(0, 3);
      return bot('Te recomiendo:<br>' + r.slice(0, 3).map(p => `☕ <b>${esc(p.nombre)}</b> (${soles(p.precio)}) — ${esc(p.descripcion || '')}`).join('<br>') + '<br><br>Dime “quiero 1 …” y lo añado.', [], ['Ver la carta', 'Cupones y descuentos']);
    }
    if (/(carta|menu|que (tienen|venden|hay|ofrecen)|productos|cafes|bebidas|precios)/.test(t)) {
      const L = lista();
      if (!L.length) return bot('Estoy cargando la carta… inténtalo de nuevo en un momento.');
      return bot('☕ <b>Nuestra carta</b><br>' + L.map(p => `• ${esc(p.nombre)} — <b>${soles(p.precio)}</b>`).join('<br>') + '<br><br>Escribe, por ejemplo, <i>“quiero 2 latte”</i> y lo añado a tu carrito.',
        [{ t: 'Ir al catálogo', fn: () => { abrir(false); document.getElementById('catalogo').scrollIntoView({ behavior: 'smooth' }); } }], ['Cupones y descuentos', 'Estado de mi pedido']);
    }
    if (/(delivery|envio|domicilio|reparto|llevan|a casa|recoger|para llevar)/.test(t))
      return bot('🛵 <b>Delivery y para llevar</b><br>Entregamos en unos <b>30 minutos</b>, caliente y recién hecho. También puedes pedir en línea y recoger en tienda sin hacer fila.', [], ['Métodos de pago', 'Horarios']);
    if (/(horario|hora|abren|cierran|atienden|abierto|cerrado|hasta que)/.test(t))
      return bot('🕗 Atendemos <b>todos los días de 8:00 a 22:00</b>.', [], ['Dónde están', 'Delivery']);
    if (/(donde (estan|queda|ubic)|ubicacion|direccion del local|local|como llego)/.test(t))
      return bot('📍 Estamos en <b>Huancayo, Junín – Perú</b>.', [{ t: 'Ver en Google Maps', href: 'https://www.google.com/maps/search/?api=1&query=Huancayo%2C+Jun%C3%ADn' }], ['Horarios', 'Delivery']);
    if (/(pago|pagar|yape|tarjeta|efectivo|metodo)/.test(t))
      return bot('💳 Aceptamos <b>Yape</b>, <b>tarjeta</b> y <b>efectivo al recibir</b>. Eliges el método al finalizar tu pedido y recibes tu comprobante por correo.', [], ['Cupones y descuentos', 'Delivery']);
    if (/(registr|crear cuenta|cuenta|iniciar|login|contrasena|ingresar)/.test(t))
      return bot(usuario ? 'Ya iniciaste sesión ✅. Puedes ver tus datos en <b>Mi perfil</b>.' : 'Crear tu cuenta es gratis y rápido 🙂', usuario ? [] : [{ t: 'Crear cuenta', fn: () => { abrir(false); abrirModal('registro'); } }, { t: 'Iniciar sesión', fn: () => { abrir(false); abrirModal('login'); } }]);
    if (/(persona|humano|asesor|agente|whatsapp|wasap|llamar|telefono|reclamo|queja|problema)/.test(t))
      return bot('Con gusto te atiende una persona del equipo 💬', [{ t: 'Abrir WhatsApp', href: wa() }], ['Estado de mi pedido', 'Ver la carta']);
    if (/(gracias|genial|ok gracias|listo|perfecto|chau|adios|hasta luego)/.test(t)) return bot('¡Con gusto! Que disfrutes tu café ☕✨', [], chipsBase);
    // sin coincidencia
    return bot('No estoy seguro de haberte entendido 🤔. Puedo ayudarte con la <b>carta</b>, <b>pedidos</b>, <b>descuentos</b>, <b>delivery</b> y <b>horarios</b>. Si prefieres, te pasa con una persona:',
      [{ t: 'Hablar por WhatsApp', href: wa(raw) }], chipsBase);
  }

  function enviar(texto) {
    const t = String(texto || '').trim(); if (!t) return;
    const d = document.createElement('div'); d.className = 'bm yo'; const b = document.createElement('div'); b.className = 'bm-t'; b.textContent = t; d.appendChild(b);
    msgs.appendChild(d); bajar(); chips.innerHTML = '';
    // los chips con texto fijo
    const mapa = { 'ver la carta': 'carta', 'estado de mi pedido': 'estado de mi pedido', 'cupones y descuentos': 'cupones descuentos', 'delivery': 'delivery', 'horarios': 'horarios', 'hablar con una persona': 'hablar con una persona', 'metodos de pago': 'metodos de pago', 'donde estan': 'donde estan' };
    responder(mapa[norm(t)] || t);
  }
  $b('#bot-form').addEventListener('submit', e => { e.preventDefault(); const i = $b('#bot-input'); const v = i.value; i.value = ''; enviar(v); });

  // ---------- Avisos en tiempo real del estado del pedido ----------
  let canal = null, idCanal = null;
  window.botSesion = function () {
    if (typeof sb === 'undefined' || !sb) return;
    const uid = usuario ? usuario.id : null;
    if (uid === idCanal) return;
    if (canal) { try { sb.removeChannel(canal); } catch (_) {} canal = null; }
    idCanal = uid; if (!uid) return;
    try {
      canal = sb.channel('pedidos-' + uid)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'pedidos', filter: `usuario_id=eq.${uid}` }, p => {
          const n = p.new || {}, o = p.old || {};
          if (!n.estado || (o.estado && o.estado === n.estado)) return;
          const [et, tx] = ESTADO[n.estado] || [n.estado, ''];
          aviso(`Pedido #${n.id}: ${et.replace(/^\S+\s/, '')}`);
          bot(`🔔 <b>Tu pedido #${n.id} cambió de estado</b><br>${et}<br>${tx}`, [{ t: 'Ver mis pedidos', fn: () => { abrir(false); abrirVista('pedidos'); } }]);
        }).subscribe();
    } catch (_) { /* Realtime no activado: el chat sigue funcionando */ }
  };
  if (typeof usuario !== 'undefined' && usuario) window.botSesion();

  pintarChips();
  // Pequeño aviso invitando a chatear (una vez por visita)
  try { if (!sessionStorage.getItem('bot_teaser')) setTimeout(() => { if (!abierto) { $b('#bot-teaser').hidden = false; sessionStorage.setItem('bot_teaser', '1'); setTimeout(() => $b('#bot-teaser').hidden = true, 6000); } }, 5000); } catch (_) {}
})();
