// @ts-nocheck
// =====================================================================
//  Café Aroma · Función "enviar-comprobante"
//  1) Genera el comprobante de pago en PDF de un pedido.
//  2) Lo envía al correo REGISTRADO del cliente (Gmail SMTP).
//  3) Devuelve el PDF para poder descargarlo desde la tienda.
//  Solo el dueño del pedido puede pedirlo (se valida con su sesión).
// =====================================================================
import { PDFDocument, StandardFonts, rgb } from "npm:pdf-lib@1.17.1";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const soles = (n) => "S/. " + Number(n || 0).toFixed(2);
const fechaLima = (iso) =>
  new Date(iso).toLocaleString("es-PE", { timeZone: "America/Lima", dateStyle: "long", timeStyle: "short" });
const numeroComprobante = (id) => "CA-" + String(id).padStart(6, "0");
// Helvetica estándar solo admite caracteres Latin-1: limpiamos lo demás para que no falle
const limpio = (t) => String(t ?? "").replace(/[^\x20-\x7E -ÿ]/g, "").trim();

// ---------------------------------------------------------------------
//  PDF
// ---------------------------------------------------------------------
export async function crearPDF({ pedido, items, cliente }) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595.28, 841.89]); // A4
  const W = 595.28, H = 841.89, M = 42;
  const f = await pdf.embedFont(StandardFonts.Helvetica);
  const fb = await pdf.embedFont(StandardFonts.HelveticaBold);
  const fi = await pdf.embedFont(StandardFonts.HelveticaOblique);
  const oscuro = rgb(0.231, 0.141, 0.082), medio = rgb(0.478, 0.243, 0.078), caramelo = rgb(0.788, 0.478, 0.169);
  const dorado = rgb(0.91, 0.718, 0.396), gris = rgb(0.45, 0.4, 0.33), linea = rgb(0.92, 0.875, 0.79), verde = rgb(0.12, 0.42, 0.21);
  const txt = (t, x, y, o = {}) => page.drawText(limpio(t), { x, y, size: o.size || 10, font: o.font || f, color: o.color || oscuro });
  const ancho = (t, size, font = f) => font.widthOfTextAtSize(limpio(t), size);
  const derecha = (t, xr, y, o = {}) => txt(t, xr - ancho(t, o.size || 10, o.font || f), y, o);

  // Cabecera
  page.drawRectangle({ x: 0, y: H - 110, width: W, height: 110, color: oscuro });
  page.drawRectangle({ x: 0, y: H - 114, width: W, height: 4, color: caramelo });
  page.drawCircle({ x: M + 24, y: H - 55, size: 24, color: caramelo });
  txt("CA", M + 24 - ancho("CA", 16, fb) / 2, H - 61, { size: 16, font: fb, color: rgb(1, 1, 1) });
  txt("CAFÉ AROMA", M + 62, H - 52, { size: 20, font: fb, color: rgb(1, 1, 1) });
  txt("ROASTERY & COFFEE SHOP · HUANCAYO, PERÚ", M + 62, H - 68, { size: 7.5, color: dorado });
  derecha("COMPROBANTE DE PAGO", W - M, H - 48, { size: 13, font: fb, color: dorado });
  derecha("N° " + numeroComprobante(pedido.id), W - M, H - 66, { size: 11, font: fb, color: rgb(1, 1, 1) });
  derecha(fechaLima(pedido.creado_en), W - M, H - 82, { size: 8.5, color: rgb(0.85, 0.78, 0.66) });

  // Datos del cliente / pedido (dos columnas)
  let y = H - 150;
  const bloque = (x, titulo, filas) => {
    txt(titulo, x, y, { size: 8, font: fb, color: caramelo });
    let yy = y - 16;
    for (const [k, v] of filas) {
      txt(k, x, yy, { size: 8.5, color: gris });
      txt(v || "-", x + 62, yy, { size: 9.5, font: fb });
      yy -= 15;
    }
  };
  bloque(M, "CLIENTE", [["Nombre", cliente.nombre], ["Correo", cliente.email], ["Teléfono", cliente.telefono]]);
  const metodo = { yape: "Yape", tarjeta: "Tarjeta", efectivo: "Efectivo" }[pedido.metodo_pago] || pedido.metodo_pago;
  bloque(W / 2 + 6, "PEDIDO", [
    ["Pedido", "#" + pedido.id], ["Pago", metodo],
    ["Estado", String(pedido.estado || "").replace(/^./, (c) => c.toUpperCase())],
  ]);
  y -= 66;
  txt("ENTREGA", M, y, { size: 8, font: fb, color: caramelo });
  txt(pedido.direccion || "-", M, y - 15, { size: 9.5, font: fb });
  y -= 50;

  // Tabla de productos
  const colCant = M + 8, colDesc = M + 52, colPU = W - M - 105, colImp = W - M - 8;
  page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 24, color: oscuro });
  txt("CANT.", colCant, y + 2, { size: 8, font: fb, color: dorado });
  txt("DESCRIPCIÓN", colDesc, y + 2, { size: 8, font: fb, color: dorado });
  derecha("P. UNIT.", colPU + 40, y + 2, { size: 8, font: fb, color: dorado });
  derecha("IMPORTE", colImp, y + 2, { size: 8, font: fb, color: dorado });
  y -= 28;
  let par = false;
  for (const it of items) {
    if (par) page.drawRectangle({ x: M, y: y - 8, width: W - 2 * M, height: 26, color: rgb(0.985, 0.968, 0.93) });
    par = !par;
    txt(String(it.cantidad), colCant + 6, y, { size: 10, font: fb });
    txt(it.nombre, colDesc, y, { size: 10 });
    derecha(soles(it.precio_unitario), colPU + 40, y, { size: 10, color: gris });
    derecha(soles(it.cantidad * it.precio_unitario), colImp, y, { size: 10, font: fb });
    y -= 26;
  }
  page.drawLine({ start: { x: M, y: y + 12 }, end: { x: W - M, y: y + 12 }, thickness: 0.8, color: linea });

  // Totales
  y -= 8;
  const xl = W - M - 230, xr = W - M - 8;
  const subtotal = Number(pedido.subtotal ?? items.reduce((s, i) => s + i.cantidad * i.precio_unitario, 0));
  const descuento = Number(pedido.descuento || 0);
  txt("Subtotal", xl, y, { size: 10, color: gris }); derecha(soles(subtotal), xr, y, { size: 10 });
  y -= 18;
  if (descuento > 0) {
    txt(pedido.descuento_motivo || "Descuento", xl, y, { size: 9, color: verde, font: fb });
    derecha("- " + soles(descuento), xr, y, { size: 10, color: verde, font: fb });
    y -= 18;
  }
  y -= 12;
  page.drawRectangle({ x: xl - 12, y: y - 12, width: 230 + 20, height: 34, color: oscuro });
  txt("TOTAL PAGADO", xl, y - 1, { size: 10, font: fb, color: dorado });
  derecha(soles(pedido.total), xr, y - 2, { size: 15, font: fb, color: rgb(1, 1, 1) });
  y -= 60;

  // Mensaje y pie
  txt("¡Gracias por tu compra!", M, y, { size: 13, font: fb, color: medio });
  txt("Saborea · Conecta · Disfruta", M, y - 16, { size: 9.5, font: fi, color: gris });
  page.drawLine({ start: { x: M, y: 74 }, end: { x: W - M, y: 74 }, thickness: 0.8, color: linea });
  txt("Documento de uso interno del proyecto académico Café Aroma (UPLA). No constituye comprobante electrónico SUNAT.", M, 58, { size: 7.5, color: gris });
  txt("Café Aroma · Huancayo, Junín – Perú · hola@cafearoma.pe", M, 46, { size: 7.5, color: gris });

  pdf.setTitle("Comprobante " + numeroComprobante(pedido.id));
  pdf.setAuthor("Café Aroma");
  return await pdf.save(); // Uint8Array
}

const aBase64 = (u8) => {
  let s = ""; const paso = 0x8000;
  for (let i = 0; i < u8.length; i += paso) s += String.fromCharCode(...u8.subarray(i, i + paso));
  return btoa(s);
};

function cuerpoCorreo({ pedido, cliente }) {
  const nom = limpio(cliente.nombre || "").split(" ")[0] || "cliente";
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#3B2415">
  <div style="background:#3B2415;color:#fff;padding:22px 26px;border-radius:14px 14px 0 0">
    <div style="font-size:20px;font-weight:bold;letter-spacing:2px">CAFÉ AROMA</div>
    <div style="font-size:11px;color:#E8B765;letter-spacing:1.5px">ROASTERY &amp; COFFEE SHOP</div></div>
  <div style="background:#FBF6EC;padding:26px;border:1px solid #eadfc9;border-top:0;border-radius:0 0 14px 14px">
    <h2 style="margin:0 0 8px">¡Gracias por tu compra, ${esc(nom)}!</h2>
    <p style="margin:0 0 14px;line-height:1.6">Recibimos tu pedido <b>#${pedido.id}</b> por <b>${soles(pedido.total)}</b>.
    Adjuntamos tu <b>comprobante de pago ${numeroComprobante(pedido.id)}</b> en PDF.</p>
    <p style="margin:0;color:#8d7a57;font-size:13px">Te avisaremos cuando tu pedido esté listo. Si necesitas ayuda, responde desde el chat de nuestra tienda.</p>
  </div></div>`;
  const text = `¡Gracias por tu compra, ${nom}! Tu pedido #${pedido.id} por ${soles(pedido.total)} fue registrado. Adjuntamos tu comprobante ${numeroComprobante(pedido.id)}.`;
  return { html, text };
}

// ---------------------------------------------------------------------
//  Servidor
// ---------------------------------------------------------------------
if (typeof Deno !== "undefined") {
  Deno.serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
    try {
      const auth = req.headers.get("Authorization") || "";
      if (!auth) return json({ error: "Inicia sesión para pedir tu comprobante." }, 401);
      const { pedido_id, enviar = true } = await req.json().catch(() => ({}));
      if (!Number.isInteger(pedido_id)) return json({ error: "Pedido no válido." }, 400);

      // Cliente de Supabase con la sesión del usuario: las políticas RLS siguen activas
      const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2.80.0");
      const sb = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_ANON_KEY"), {
        global: { headers: { Authorization: auth } },
      });
      const { data: u, error: eu } = await sb.auth.getUser();
      if (eu || !u?.user) return json({ error: "Sesión no válida." }, 401);

      const { data: pedido } = await sb.from("pedidos").select("*").eq("id", pedido_id).eq("usuario_id", u.user.id).maybeSingle();
      if (!pedido) return json({ error: "No encontramos ese pedido en tu cuenta." }, 404);
      const [{ data: items }, { data: perfil }] = await Promise.all([
        sb.from("pedido_items").select("nombre,cantidad,precio_unitario").eq("pedido_id", pedido_id).order("id"),
        sb.from("profiles").select("nombre,telefono").eq("id", u.user.id).maybeSingle(),
      ]);
      const cliente = { nombre: perfil?.nombre || u.user.email, telefono: perfil?.telefono, email: u.user.email };

      const pdfBytes = await crearPDF({ pedido, items: items || [], cliente });
      const nombreArchivo = `Comprobante-${numeroComprobante(pedido.id)}.pdf`;
      const respuesta = { pdf_base64: aBase64(pdfBytes), nombre: nombreArchivo, correo: cliente.email, enviado: false };

      if (enviar) {
        const usuarioSmtp = Deno.env.get("GMAIL_USER"), claveSmtp = Deno.env.get("GMAIL_APP_PASSWORD");
        if (!usuarioSmtp || !claveSmtp) {
          respuesta.error_envio = "El correo aún no está configurado (faltan GMAIL_USER y GMAIL_APP_PASSWORD).";
        } else {
          try {
            const { SMTPClient } = await import("https://deno.land/x/denomailer@1.6.0/mod.ts");
            const smtp = new SMTPClient({
              connection: { hostname: "smtp.gmail.com", port: 465, tls: true, auth: { username: usuarioSmtp, password: claveSmtp } },
            });
            const { html, text } = cuerpoCorreo({ pedido, cliente });
            await smtp.send({
              from: `Café Aroma <${usuarioSmtp}>`,
              to: cliente.email,
              subject: `Tu comprobante de pago ${numeroComprobante(pedido.id)} · Café Aroma`,
              content: text, html,
              attachments: [{ filename: nombreArchivo, content: respuesta.pdf_base64, encoding: "base64", contentType: "application/pdf" }],
            });
            await smtp.close();
            respuesta.enviado = true;
          } catch (e) {
            console.error("SMTP:", e);
            respuesta.error_envio = "No se pudo enviar el correo. Revisa la clave de aplicación de Gmail.";
          }
        }
      }
      return json(respuesta);
    } catch (e) {
      console.error(e);
      return json({ error: "Ocurrió un error al generar el comprobante." }, 500);
    }
  });
}
