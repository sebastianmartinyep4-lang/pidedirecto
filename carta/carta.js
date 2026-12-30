// Carta pública de un negocio: /carta/?n=<slug>
// Con Supabase conectado (js/config.js), la carta y los pedidos son reales y llegan a la pantalla del local.
// Los negocios de ejemplo siguen leyendo los datos del panel en localStorage y piden por WhatsApp.
const KEY = "pidedirecto_panel_v1";
const PERFIL = "pidedirecto_cliente";

let db;
try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) { db = null; }
if (!db) { db = seedData(); localStorage.setItem(KEY, JSON.stringify(db)); }

const parametros = new URLSearchParams(location.search);
const slug = parametros.get("n") || location.hash.slice(1);
let n = db.negocios.find((x) => x.slug === slug || x.id === slug);
let carritoKey = "carrito_" + (n ? n.id : "");
let carrito = JSON.parse(sessionStorage.getItem(carritoKey) || "{}"); // { clave: cantidad }, clave = itemId o itemId~opción~opción

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (x) => "$" + Number(x || 0).toFixed(2);
const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONO_MESA = svg('<path d="M3 9h18M6 9l-1 11M18 9l1 11M4 5h16l1 4H3z"/>');
// texto blanco u oscuro según el color que eligió el negocio
function sobreColor(hex) {
  const [r, g, b] = (/^#[\da-f]{6}$/i.test(hex) ? hex : "#0b7a3b").match(/[\da-f]{2}/gi).map((x) => { const v = parseInt(x, 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? "#17181b" : "#fff";
}
const soloDigitos = (t) => String(t || "").replace(/\D/g, "");

function guardarDb() { localStorage.setItem(KEY, JSON.stringify(db)); }
function guardarCarrito() { sessionStorage.setItem(carritoKey, JSON.stringify(carrito)); }
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove("show"), 2000);
}
const recibe = () => n && (n.enLinea ? n.recibe : n.estado !== "pausado");
const item = (id) => n.menu.find((i) => i.id === id);
const opcionesDe = (it) => it.opciones || [];
// Precio con las opciones elegidas; null = todavía no tiene precio.
const precioDe = (it, op = []) => opcionesDe(it).reduce((p, o, i) => o.valores[op[i]]?.precio ?? p, it.precio);
function lineas() {
  return Object.entries(carrito).map(([clave, cant]) => {
    const [id, ...resto] = clave.split("~");
    const it = item(id), op = resto.map(Number);
    if (!it || !it.disponible || cant < 1 || opcionesDe(it).some((o, i) => !o.valores[op[i]])) return null;
    return { clave, it, op, cant, detalle: opcionesDe(it).map((o, i) => o.valores[op[i]].n).join(", "), precio: precioDe(it, op) };
  }).filter((l) => l && l.precio != null);
}
const total = () => Math.round(lineas().reduce((a, l) => a + l.cant * l.precio, 0) * 100) / 100;
const unidades = () => lineas().reduce((a, l) => a + l.cant, 0);

function pedidosDelCliente(tel) {
  const d = soloDigitos(tel).slice(-9);
  if (d.length < 9) return 0;
  return db.pedidos.filter((p) => p.negocioId === n.id && p.estado !== "cancelado" && soloDigitos(p.telefono).slice(-9) === d).length;
}

// ---------- vista principal ----------
function render() {
  if (!n) return slug && CONEXION.url ? renderAviso("Esta carta no está disponible", "Revisa el enlace o pregunta en el local.") : renderSinNegocio();
  document.title = `${n.nombre} · Carta digital`;
  document.documentElement.style.setProperty("--c", n.color);
  document.documentElement.style.setProperty("--sobre", sobreColor(n.color));
  document.querySelector('meta[name="theme-color"]').content = n.color;
  const corrido = $("#chips")?.scrollLeft || 0;

  const cats = [...new Set(n.menu.map((i) => i.categoria))];
  const promos = n.promos.filter((p) => p.activa);
  const pt = n.puntos;

  $("#app").innerHTML = `
    <header class="hero">
      <div class="hero-in">
        <div class="logo">${esc(n.nombre.slice(0, 1))}</div>
        <div class="grow">
          <h1>${esc(n.nombre)}</h1>
          <p>${esc([n.categoria, n.direccion].filter(Boolean).join(" · "))}</p>
        </div>
      </div>
      ${mesa && recibe() ? `<p class="sello">${ICONO_MESA}<span>Estás en la <b>mesa ${esc(mesa)}</b>. Pide y te lo llevamos.</span></p>` : ""}
    </header>

    ${n.enLinea ? `<div id="seguimiento">${seguimientoHTML()}</div>` : ""}

    ${!recibe() ? `<div class="aviso">Por ahora este local no está recibiendo pedidos por aquí. Puedes ver la carta igual.</div>` : ""}

    ${promos.length ? `<section class="promos">${promos.map((p) => `
      <div class="promo"><span class="promo-tag">Solo pidiendo aquí</span><b>${esc(p.titulo)}</b><small>${esc(p.detalle)}</small></div>`).join("")}</section>` : ""}

    ${pt.activo ? `<div class="puntos">Cada pedido suma 1 punto. Con <b>${esc(pt.meta)}</b> pedidos ganas <b>${esc(pt.premio || "un premio")}</b>.</div>` : ""}

    ${cats.length > 1 ? `<nav class="chips" id="chips">${cats.map((c, i) => `<a href="#cat-${i}" class="chip" data-action="irCat" data-i="${i}">${esc(c)}</a>`).join("")}</nav>` : ""}

    <main class="menu">
      ${cats.length ? cats.map((c, i) => `
        <section id="cat-${i}" class="cat">
          <h2>${esc(c)}</h2>
          ${n.menu.filter((it) => it.categoria === c).map(productoHTML).join("")}
        </section>`).join("") : `<p class="vacio">Este local todavía no publica su carta.</p>`}
    </main>

    <footer class="pie">Carta digital por <img src="../icons/siganomas-color.svg" alt="Siganomás"></footer>

    ${unidades() && recibe() ? `
      <button class="barra" data-action="abrirPedido">
        <span class="barra-n">${unidades()}</span><span>Ver mi pedido</span><b>${money(total())}</b>
      </button>` : ""}
  `;
  if ($("#chips")) $("#chips").scrollLeft = corrido;
  marcarCat(false);
}

// resalta la sección que se está viendo
let catActual = -1;
function marcarCat(mover = true) {
  const secs = [...document.querySelectorAll(".cat")], chips = document.querySelectorAll(".chip");
  if (!chips.length || !innerHeight) return;
  const alFinal = innerHeight + scrollY >= document.documentElement.scrollHeight - 4 && scrollY > 0;
  const i = alFinal ? secs.length - 1 : Math.max(0, secs.findLastIndex((x) => x.getBoundingClientRect().top < 110));
  chips.forEach((c, j) => c.toggleAttribute("aria-current", i === j));
  if (mover && i !== catActual) $("#chips").scrollTo({ left: chips[i].offsetLeft - 16, behavior: "smooth" });
  catActual = i;
}
addEventListener("scroll", () => marcarCat(), { passive: true });
addEventListener("resize", () => marcarCat(false));

function productoHTML(it) {
  const cant = lineas().filter((l) => l.it === it).reduce((a, l) => a + l.cant, 0);
  const elige = opcionesDe(it).length > 0;
  const precios = opcionesDe(it).reduce((ps, o) => [...new Set(o.valores.flatMap((v) => (v.precio == null ? ps : [v.precio])))], [it.precio]);
  const sinPrecio = precios.some((p) => p == null);
  // el primer plato con foto de la carta va en grande
  const portada = it.foto && n.menu.find((x) => x.foto && x.disponible) === it;
  let control;
  if (!it.disponible) control = `<span class="agotado">Agotado</span>`;
  else if (!recibe() || sinPrecio) control = "";
  else if (elige) control = `<button class="mas" data-action="elegir" data-id="${it.id}" aria-label="Elegir ${esc(it.nombre)}">${cant || "+"}</button>`;
  else if (!cant) control = `<button class="mas" data-action="sumar" data-id="${it.id}" aria-label="Agregar ${esc(it.nombre)}">+</button>`;
  else control = `<div class="cant"><button data-action="restar" data-id="${it.id}" aria-label="Quitar uno">−</button><b>${cant}</b><button data-action="sumar" data-id="${it.id}" aria-label="Agregar uno">+</button></div>`;
  return `<article class="prod ${it.disponible ? "" : "off"} ${portada ? "portada" : ""}">
    ${it.foto ? `<div class="foto"><img src="${esc(it.foto)}" alt="${esc(it.nombre)}" ${portada ? "" : 'loading="lazy"'}></div>` : ""}
    <div class="prod-info">
      <h3>${esc(it.nombre)}</h3>
      ${it.descripcion ? `<p>${esc(it.descripcion)}</p>` : ""}
      <div class="prod-pie"><span class="precio">${sinPrecio ? "Precio pendiente" : (precios.length > 1 ? "Desde " : "") + money(Math.min(...precios))}</span>${control}</div>
    </div>
  </article>`;
}

function renderSinNegocio() {
  document.title = "Cartas digitales";
  $("#app").innerHTML = `
    <header class="hero"><div class="hero-in"><div class="logo">★</div><div><h1>Cartas digitales</h1><p>Elige un local</p></div></div></header>
    <main class="menu">${db.negocios.map((x) => `
      <a class="local" href="?n=${encodeURIComponent(x.slug)}" style="--c:${esc(x.color)}">
        <span class="logo chico">${esc(x.nombre.slice(0, 1))}</span><span><b>${esc(x.nombre)}</b><br><small>${esc(x.categoria)}</small></span>
      </a>`).join("")}</main>`;
}

// ---------- hoja del pedido ----------
const NOMBRES_FORMA = { local: "Comer aquí", retiro: "Para llevar", delivery: "A domicilio" };
const formas = () => (mesa ? ["local"] : n.enLinea ? ["local", "retiro", "delivery"].filter((f) => n.formas.includes(f)) : ["retiro", "delivery"]);
function abrirPedido() {
  const perfil = JSON.parse(localStorage.getItem(PERFIL) || "{}");
  $("#sheetBody").innerHTML = `
    <div class="sheet-head"><h2>Tu pedido</h2><button class="x" data-action="cerrar" aria-label="Cerrar">✕</button></div>
    <div id="lineas">${lineasHTML()}</div>
    <form id="formPedido" class="form">
      <label>Tu nombre<input name="nombre" required maxlength="80" autocomplete="name" value="${esc(perfil.nombre)}"></label>
      <label>Tu WhatsApp<input name="telefono" required maxlength="25" inputmode="tel" autocomplete="tel" placeholder="09…" value="${esc(perfil.telefono)}"></label>
      <div id="miPuntos" class="mis-puntos"></div>
      ${mesa ? `<input type="hidden" name="tipo" value="local"><p class="mis-puntos">Para la <b>mesa ${esc(mesa)}</b></p>` : `<div class="tipo">
        ${formas().map((f, i) => `<label><input type="radio" name="tipo" value="${f}" ${i ? "" : "checked"}> ${NOMBRES_FORMA[f]}</label>`).join("\n        ")}
      </div>`}
      ${n.enLinea && !mesa ? `<label id="llegadaWrap" class="${formas()[0] === "local" ? "" : "hidden"}">¿A qué hora llegas? (opcional)<input name="llegada" maxlength="60" placeholder="Llego a las 19:30"></label>` : ""}
      <label id="dirWrap" class="${formas()[0] === "delivery" ? "" : "hidden"}">Dirección de entrega<input name="direccion" maxlength="250" autocomplete="street-address" placeholder="Calle, número, referencia" value="${esc(perfil.direccion)}"></label>
      <label>Nota (opcional)<input name="nota" maxlength="300" placeholder="Sin cebolla, timbre no funciona…"></label>
      <button class="enviar">${n.enLinea ? "Enviar pedido" : "Pedir por WhatsApp"} · <span id="totalBtn">${money(total())}</span></button>
      <small class="legal">${n.enLinea ? "El local lo revisa y te confirma aquí mismo. Pagas directo al local." : "Se abrirá WhatsApp con tu pedido listo. Pagas directo al local."}</small>
    </form>`;
  $("#sheet").classList.remove("hidden");
  document.body.classList.add("sin-scroll");
  actualizarPuntos();
}
function lineasHTML() {
  const ls = lineas();
  if (!ls.length) return `<p class="vacio">Tu pedido está vacío.</p>`;
  return ls.map(({ it, clave, cant, detalle, precio }) => `
    <div class="linea">
      <div class="cant"><button type="button" data-action="restar" data-id="${clave}" aria-label="Quitar uno">−</button><b>${cant}</b><button type="button" data-action="sumar" data-id="${clave}" aria-label="Agregar uno">+</button></div>
      <span class="grow">${esc(it.nombre)}${detalle ? `<small>${esc(detalle)}</small>` : ""}</span><b>${money(precio * cant)}</b>
    </div>`).join("") + `<div class="linea total"><span class="grow">Total</span><b>${money(total())}</b></div>`;
}
function actualizarPuntos() {
  const box = $("#miPuntos");
  if (!box || !n.puntos.activo) return;
  const tel = $("#formPedido").telefono.value;
  const c = pedidosDelCliente(tel);
  const meta = Math.max(1, Number(n.puntos.meta) || 10);
  if (soloDigitos(tel).length < 9) { box.innerHTML = ""; return; }
  const prog = c % meta;
  box.innerHTML = prog === meta - 1
    ? `¡Con este pedido completas ${meta} y ganas <b>${esc(n.puntos.premio)}</b>!`
    : `Llevas <b>${prog}</b> de ${meta} pedidos. Con este sumas ${prog + 1}.`;
}
function cerrarPedido() {
  $("#sheet").classList.add("hidden");
  document.body.classList.remove("sin-scroll");
}

function enviarPedido(f) {
  const ls = lineas();
  if (!ls.length) return toast("Agrega algo a tu pedido");
  const d = Object.fromEntries(new FormData(f));
  if (d.tipo === "delivery" && !d.direccion.trim()) return toast("Escribe la dirección de entrega");
  if (n.enLinea) return enviarEnLinea(f, d, ls);
  localStorage.setItem(PERFIL, JSON.stringify({ nombre: d.nombre.trim(), telefono: d.telefono.trim(), direccion: d.direccion.trim() }));

  const max = Math.max(1000, ...db.pedidos.map((p) => Number(String(p.id).slice(1)) || 0));
  const pedido = {
    id: "P" + (max + 1), negocioId: n.id, fecha: new Date().toISOString(),
    cliente: d.nombre.trim(), telefono: d.telefono.trim(),
    items: ls.map(({ it, cant, precio }) => ({ nombre: it.nombre, cant, precio })),
    total: total(), estado: "nuevo", tipo: d.tipo,
    direccion: d.tipo === "delivery" ? d.direccion.trim() : "", nota: d.nota.trim(),
  };
  db.pedidos.unshift(pedido);
  guardarDb();

  const msg = [
    `Hola ${n.nombre} 👋, quiero hacer este pedido:`,
    "",
    ...pedido.items.map((i) => `• ${i.cant}× ${i.nombre} — ${money(i.cant * i.precio)}`),
    "",
    `*Total: ${money(pedido.total)}*`,
    `Nombre: ${pedido.cliente}`,
    pedido.tipo === "delivery" ? `🛵 Delivery a: ${pedido.direccion}` : "🏪 Retiro en el local",
    pedido.nota ? `Nota: ${pedido.nota}` : "",
    "",
    `Pedido ${pedido.id} · hecho desde la carta digital`,
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");
  const url = `https://wa.me/${soloDigitos(n.whatsapp)}?text=${encodeURIComponent(msg)}`;

  carrito = {}; guardarCarrito();
  const c = pedidosDelCliente(pedido.telefono);
  const meta = Math.max(1, Number(n.puntos.meta) || 10);
  $("#sheetBody").innerHTML = `
    <div class="listo">
      <div class="check">✓</div>
      <h2>¡Pedido listo!</h2>
      <p>Toca el botón para enviarlo por WhatsApp a ${esc(n.nombre)}.</p>
      <a class="enviar" href="${esc(url)}" target="_blank" rel="noopener">Abrir WhatsApp</a>
      ${n.puntos.activo ? `<p class="mis-puntos">${c % meta === 0
        ? `🎉 ¡Completaste ${meta} pedidos! Pide tu premio: <b>${esc(n.puntos.premio)}</b>`
        : `⭐ Llevas <b>${c % meta}</b> de ${meta} pedidos para ganar ${esc(n.puntos.premio)}.`}</p>` : ""}
      <button class="link-btn" data-action="cerrar">Volver a la carta</button>
    </div>`;
  window.open(url, "_blank", "noopener");
  render();
}

// ---------- opciones de un plato ----------
function abrirOpciones(id) {
  const it = item(id);
  $("#sheetBody").innerHTML = `
    <div class="sheet-head"><h2>${esc(it.nombre)}</h2><button class="x" data-action="cerrar" aria-label="Cerrar">✕</button></div>
    ${it.descripcion ? `<p class="legal" style="text-align:left">${esc(it.descripcion)}</p>` : ""}
    <form id="formOpciones" class="form" data-id="${it.id}">
      ${opcionesDe(it).map((o, i) => `<fieldset class="opciones"><legend>${esc(o.nombre)}</legend><div class="tipo">${o.valores.map((v, j) => `
        <label><input type="radio" name="op${i}" value="${j}" required> ${esc(v.n)}${v.precio != null ? ` · ${money(v.precio)}` : ""}</label>`).join("")}</div></fieldset>`).join("")}
      <button class="enviar">Agregar</button>
    </form>`;
  $("#sheet").classList.remove("hidden");
  document.body.classList.add("sin-scroll");
}

// ---------- pedidos en línea ----------
let mesa = "";   // viene en el enlace del QR: ?n=local&mesa=4
let misPedidos = []; // pedidos enviados desde este celular, el más nuevo primero
let claveAvisos = null; // sin clave, el servicio de notificaciones no está activo y no se ofrece
const conAviso = new Set(); // pedidos que ya avisan a este celular
const FIN = ["entregado", "rechazado", "cancelado"];
async function llamar(funcion, datos) {
  let r, cuerpo;
  try {
    r = await fetch(`${CONEXION.url}/rest/v1/rpc/${funcion}`, {
      method: "POST", headers: { apikey: CONEXION.clave, "content-type": "application/json" }, body: JSON.stringify(datos), signal: AbortSignal.timeout(15000),
    });
    cuerpo = await r.json();
  } catch (e) { throw Object.assign(new Error("No hay conexión. Revisa tu internet e intenta otra vez."), { red: true }); }
  if (r.ok) return cuerpo;
  const propio = /^(P0001|PD\d+)$/.test(cuerpo.code || "");
  throw Object.assign(new Error(propio ? cuerpo.message : "No se pudo enviar. Intenta otra vez."), { code: cuerpo.code });
}
const pedidosKey = () => "pedidos_" + n.id;
const guardarPedidos = () => localStorage.setItem(pedidosKey(), JSON.stringify(misPedidos));
function recordarPedido(p) {
  const i = misPedidos.findIndex((x) => x.id === p.id);
  if (i < 0) misPedidos = [p, ...misPedidos.filter((x) => x.estado !== "entregado")]; else misPedidos[i] = p;
  guardarPedidos();
}
function olvidarPedido(id) { misPedidos = misPedidos.filter((p) => p.id !== id); guardarPedidos(); }
const hora = (t) => new Date(t).toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Guayaquil" });

async function cargarCarta() {
  const c = await llamar("ver_carta", { p_slug: slug });
  if (c) n = { ...c, enLinea: true, promos: [], puntos: { activo: false } };
  return c;
}
async function conectar() {
  if (!slug || !CONEXION.url) return render();
  renderAviso("Abriendo la carta…", "");
  try { if (!(await cargarCarta())) return render(); }
  catch (e) { return renderAviso("No pudimos abrir la carta", e.message, `<button class="enviar" data-action="reintentar">Intentar otra vez</button>`); }
  carritoKey = "carrito_" + n.id;
  carrito = JSON.parse(sessionStorage.getItem(carritoKey) || "{}");
  const pedida = parametros.get("mesa") || "";
  mesa = n.mesas.includes(pedida) && n.formas.includes("local") ? pedida : "";
  // un pedido de hace más de 6 horas ya no interesa
  misPedidos = JSON.parse(localStorage.getItem(pedidosKey()) || "[]").filter((p) => Date.now() - Date.parse(p.creado) < 6 * 36e5);
  render();
  seguir();
  if (Avisos.puede && Avisos.permiso() !== "denied") {
    claveAvisos = await llamar("clave_avisos", {}).catch(() => null);
    avisarPedidos();
  }
}
// Con el permiso ya dado, cada pedido nuevo avisa solo.
async function avisarPedidos() {
  if (claveAvisos && Avisos.permiso() === "granted") {
    const faltan = misPedidos.filter((p) => !FIN.includes(p.estado) && !conAviso.has(p.id));
    if (faltan.length) {
      try {
        const s = await Avisos.suscripcion(claveAvisos);
        for (const p of faltan) { await llamar("avisar_cliente", { p_pedido: p.id, p_suscripcion: s }); conAviso.add(p.id); }
      } catch (e) { console.warn("Sin notificaciones:", e); pintarSeguimiento(); return false; }
    }
  }
  pintarSeguimiento();
  return true;
}
const pintarSeguimiento = () => { if ($("#seguimiento")) $("#seguimiento").innerHTML = seguimientoHTML(); };
function renderAviso(titulo, texto, extra = "") {
  document.title = "Carta digital";
  $("#app").innerHTML = `<main class="menu listo" style="padding-top:80px"><h2>${titulo}</h2><p>${esc(texto)}</p>${extra}</main>`;
}

let idPedido = null, enviando = false; // el mismo id en cada reintento: la base no lo duplica
async function enviarEnLinea(f, d, ls) {
  if (enviando) return;
  const texto = (k) => String(d[k] || "").trim();
  if (soloDigitos(d.telefono).length < 9) return toast("Escribe un teléfono válido");
  const perfil = JSON.parse(localStorage.getItem(PERFIL) || "{}");
  localStorage.setItem(PERFIL, JSON.stringify({ nombre: texto("nombre"), telefono: texto("telefono"), direccion: texto("direccion") || perfil.direccion || "" }));
  const datos = {
    tipo: d.tipo, cliente: texto("nombre"), telefono: texto("telefono"), nota: texto("nota"),
    ...(d.tipo === "delivery" ? { direccion: texto("direccion") } : {}),
    ...(d.tipo === "local" ? (mesa ? { mesa } : { llegada: texto("llegada") }) : {}),
    items: ls.map((l) => ({ plato: l.it.id, cant: l.cant, op: l.op })),
  };
  idPedido ??= crypto.randomUUID();
  const boton = f.querySelector(".enviar"), antes = boton.innerHTML;
  enviando = true; boton.disabled = true; boton.textContent = "Enviando…";
  try {
    let p;
    try { p = await llamar("crear_pedido", { p_id: idPedido, p_slug: slug, p_datos: datos, p_total: total() }); }
    catch (e) {
      // el primer intento sí había llegado, y después cambió algo: muestra el que tiene el local
      if (e.code !== "PD001") throw e;
      p = await llamar("ver_pedido", { p_id: idPedido });
      toast("Tu pedido ya había llegado sin los últimos cambios");
    }
    idPedido = null; carrito = {}; guardarCarrito(); recordarPedido(p);
    cerrarPedido(); render(); scrollTo({ top: 0 }); seguir(); avisarPedidos();
  } catch (e) {
    boton.disabled = false; boton.innerHTML = antes;
    toast(e.message);
    if (e.code === "PD002") { // cambió la carta: actualiza precios y platos, sin cerrar el pedido
      try { await cargarCarta(); render(); $("#lineas").innerHTML = lineasHTML(); $("#totalBtn").textContent = money(total()); } catch (e2) { /* se queda como estaba */ }
    }
  } finally { enviando = false; }
}

const estadoEnPalabras = (p) => ({
    nuevo: ["Esperando al local", "Ya tienen tu pedido. Aquí verás cuando lo acepten."],
    preparando: ["Pedido aceptado", p.para ? `Estará listo cerca de las ${hora(p.para)}.` : "Lo están preparando."],
    listo: { retiro: ["Listo para retirar", "Ya puedes pasar por él."], delivery: ["Tu pedido está listo", "Sale pronto a tu dirección."], local: ["Tu pedido está listo", "Ya te lo llevan."] }[p.tipo],
    entregado: p.tipo === "delivery" ? ["Salió a entrega", "Va en camino a tu dirección."] : ["Pedido entregado", "Gracias por pedir directo."],
    rechazado: ["El local rechazó tu pedido", p.motivo ? `Motivo: ${p.motivo}.` : "Escríbele al local si quieres saber por qué."],
    cancelado: ["El local canceló tu pedido", p.motivo ? `Motivo: ${p.motivo}.` : "Escríbele al local si quieres saber por qué."],
  }[p.estado]);
const CAMPANA = svg('<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>');
const avisosHTML = () => {
  const activos = misPedidos.filter((p) => !FIN.includes(p.estado));
  if (!claveAvisos || !activos.length || Avisos.permiso() === "denied") return "";
  return activos.every((p) => conAviso.has(p.id)) ? `<p class="avisame">${CAMPANA}Te avisaremos con una notificación en este celular.</p>`
    : `<button class="avisame" data-action="avisame">${CAMPANA}Avisarme con una notificación</button>`;
};
const seguimientoHTML = () => avisosHTML() + misPedidos.map((p) => {
  const [titulo, texto] = estadoEnPalabras(p);
  const paso = { nuevo: 1, preparando: 2, listo: 3, entregado: 3 }[p.estado];
  return `<section class="seguimiento ${p.estado}" role="status"><small>Pedido #${p.num} · ${money(p.total)}</small><b>${titulo}</b><span>${esc(texto)}</span>
    ${paso ? `<ol class="avance">${["Enviado", "Aceptado", "Listo"].map((t, i) => `<li class="${i < paso ? "ya" : ""}">${t}</li>`).join("")}</ol>` : ""}
    <div>${n.whatsapp ? `<a href="https://wa.me/${internacional(n.whatsapp)}?text=${encodeURIComponent(`Hola, escribo por mi pedido #${p.num}`)}" target="_blank" rel="noopener">Escribir al local</a>` : ""}${FIN.includes(p.estado) ? `<button class="link-btn" data-action="otroPedido" data-id="${p.id}">Cerrar</button>` : ""}</div></section>`;
}).join("");
// 0991234567 (Ecuador) -> 593991234567
const internacional = (t) => soloDigitos(t).replace(/^0(?=\d{9}$)/, "593");
// La respuesta del local se muestra encima de todo: el cliente puede estar viendo la carta más abajo.
let avisos = [];
function avisarCambio(p) {
  avisos = [p, ...avisos.filter((x) => x.id !== p.id)];
  let d = $("#respuesta");
  if (!d) {
    d = document.createElement("dialog"); d.id = "respuesta";
    d.addEventListener("close", () => { avisos = []; });
    document.body.append(d);
  }
  d.innerHTML = avisos.map((x) => { const [titulo, texto] = estadoEnPalabras(x); return `<div class="${x.estado}"><small>Pedido #${x.num}</small><h2>${titulo}</h2><p>${esc(texto)}</p></div>`; }).join("")
    + `<form method="dialog"><button class="enviar">Entendido</button></form>`;
  if (!d.open) d.showModal();
  navigator.vibrate?.([200, 100, 200]);
}
let espera, preguntando = false;
async function seguir() {
  clearTimeout(espera);
  const activos = misPedidos.filter((p) => !FIN.includes(p.estado));
  if (!activos.length) return;
  if (document.visibilityState === "visible" && !preguntando) {
    preguntando = true;
    await Promise.all(activos.map(async ({ id }) => {
      try {
        const p = await llamar("ver_pedido", { p_id: id }), antes = misPedidos.find((x) => x.id === id);
        if (!antes) return;
        if (!p) return olvidarPedido(id);
        if (p.estado === antes.estado) return;
        recordarPedido(p);
        if (p.estado !== "entregado") avisarCambio(p);
      } catch (e) { /* reintenta en la próxima vuelta */ }
    }));
    preguntando = false;
    pintarSeguimiento();
  }
  clearTimeout(espera); espera = setTimeout(seguir, misPedidos.some((p) => p.estado === "nuevo") ? 4000 : 8000);
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") seguir(); });

// ---------- eventos ----------
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-action]");
  if (!el) return;
  const a = el.dataset.action;
  if (a === "sumar" || a === "restar") {
    const id = el.dataset.id;
    carrito[id] = Math.max(0, (carrito[id] || 0) + (a === "sumar" ? 1 : -1));
    if (!carrito[id]) delete carrito[id];
    guardarCarrito();
    render();
    if (!$("#sheet").classList.contains("hidden")) {
      if (!unidades()) return cerrarPedido();
      $("#lineas").innerHTML = lineasHTML();
      $("#totalBtn").textContent = money(total());
    }
  } else if (a === "elegir") abrirOpciones(el.dataset.id);
  else if (a === "otroPedido") { olvidarPedido(el.dataset.id); render(); }
  else if (a === "avisame") Avisos.pedir().then(async (si) => {
    if (!si) { pintarSeguimiento(); toast("Sin permiso no hay notificaciones. Verás la respuesta aquí."); }
    else if (!(await avisarPedidos())) toast("No se pudieron activar. Verás la respuesta aquí.");
  });
  else if (a === "reintentar") conectar();
  else if (a === "abrirPedido") abrirPedido();
  else if (a === "cerrar") cerrarPedido();
  else if (a === "cerrarFondo" && e.target === el) cerrarPedido();
  else if (a === "irCat") {
    e.preventDefault();
    const sec = document.getElementById("cat-" + el.dataset.i);
    window.scrollTo({ top: sec.getBoundingClientRect().top + scrollY - 64, behavior: "smooth" });
  }
});
document.addEventListener("change", (e) => {
  if (e.target.name !== "tipo") return;
  $("#dirWrap").classList.toggle("hidden", e.target.value !== "delivery");
  $("#llegadaWrap")?.classList.toggle("hidden", e.target.value !== "local");
});
document.addEventListener("input", (e) => { if (e.target.name === "telefono") actualizarPuntos(); });
document.addEventListener("submit", (e) => {
  if (e.target.id === "formOpciones") {
    e.preventDefault();
    const clave = [e.target.dataset.id, ...new FormData(e.target).values()].join("~");
    carrito[clave] = (carrito[clave] || 0) + 1;
    guardarCarrito(); cerrarPedido(); render();
    return;
  }
  if (e.target.id !== "formPedido") return;
  e.preventDefault();
  enviarPedido(e.target);
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") cerrarPedido(); });
// Si el panel cambia el menú en otra pestaña, la carta se actualiza sola.
window.addEventListener("storage", (e) => {
  if (e.key !== KEY || !e.newValue || n?.enLinea) return;
  db = JSON.parse(e.newValue);
  Object.assign(n || {}, db.negocios.find((x) => x.id === n?.id) || {});
  render();
});

conectar();
