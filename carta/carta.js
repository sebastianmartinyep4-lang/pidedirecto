// Carta pública de un negocio: /carta/?n=<slug>
// Lee los mismos datos que el panel (por ahora en localStorage; luego vendrán de la base de datos).
const KEY = "pidedirecto_panel_v1";
const PERFIL = "pidedirecto_cliente";

let db;
try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) { db = null; }
if (!db) { db = seedData(); localStorage.setItem(KEY, JSON.stringify(db)); }

const slug = new URLSearchParams(location.search).get("n") || location.hash.slice(1);
const n = db.negocios.find((x) => x.slug === slug || x.id === slug);
const carritoKey = "carrito_" + (n ? n.id : "");
let carrito = JSON.parse(sessionStorage.getItem(carritoKey) || "{}"); // { itemId: cantidad }

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (x) => "$" + Number(x || 0).toFixed(2);
const soloDigitos = (t) => String(t || "").replace(/\D/g, "");

function guardarDb() { localStorage.setItem(KEY, JSON.stringify(db)); }
function guardarCarrito() { sessionStorage.setItem(carritoKey, JSON.stringify(carrito)); }
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove("show"), 2000);
}
const recibe = () => n && n.estado !== "pausado";
const item = (id) => n.menu.find((i) => i.id === id);
function lineas() {
  return Object.entries(carrito)
    .map(([id, cant]) => ({ it: item(id), cant }))
    .filter((l) => l.it && l.it.disponible && l.cant > 0);
}
const total = () => Math.round(lineas().reduce((a, l) => a + l.cant * l.it.precio, 0) * 100) / 100;
const unidades = () => lineas().reduce((a, l) => a + l.cant, 0);

function pedidosDelCliente(tel) {
  const d = soloDigitos(tel).slice(-9);
  if (d.length < 9) return 0;
  return db.pedidos.filter((p) => p.negocioId === n.id && p.estado !== "cancelado" && soloDigitos(p.telefono).slice(-9) === d).length;
}

// ---------- vista principal ----------
function render() {
  if (!n) return renderSinNegocio();
  document.title = `${n.nombre} · Carta digital`;
  document.documentElement.style.setProperty("--c", n.color);
  document.querySelector('meta[name="theme-color"]').content = n.color;

  const cats = [...new Set(n.menu.map((i) => i.categoria))];
  const promos = n.promos.filter((p) => p.activa);
  const pt = n.puntos;

  $("#app").innerHTML = `
    <header class="hero">
      <div class="hero-in">
        <div class="logo">${esc(n.nombre.slice(0, 1))}</div>
        <div>
          <h1>${esc(n.nombre)}</h1>
          <p>${esc(n.categoria)}</p>
        </div>
      </div>
      <span class="sello">Pide directo · sin apps</span>
    </header>

    ${!recibe() ? `<div class="aviso">Por ahora este local no está recibiendo pedidos por aquí. Puedes ver la carta igual.</div>` : ""}

    ${promos.length ? `<section class="promos">${promos.map((p) => `
      <div class="promo"><span class="promo-tag">Solo pidiendo aquí</span><b>${esc(p.titulo)}</b><small>${esc(p.detalle)}</small></div>`).join("")}</section>` : ""}

    ${pt.activo ? `<div class="puntos">⭐ Cada pedido suma 1 punto. Con <b>${esc(pt.meta)}</b> pedidos ganas <b>${esc(pt.premio || "un premio")}</b>.</div>` : ""}

    ${cats.length > 1 ? `<nav class="chips" id="chips">${cats.map((c, i) => `<a href="#cat-${i}" class="chip" data-action="irCat" data-i="${i}">${esc(c)}</a>`).join("")}</nav>` : ""}

    <main class="menu">
      ${cats.length ? cats.map((c, i) => `
        <section id="cat-${i}" class="cat">
          <h2>${esc(c)}</h2>
          ${n.menu.filter((it) => it.categoria === c).map(productoHTML).join("")}
        </section>`).join("") : `<p class="vacio">Este local todavía no publica su carta.</p>`}
    </main>

    <footer class="pie">Carta digital por <b>${esc(db.config.marca)}</b></footer>

    ${unidades() && recibe() ? `
      <button class="barra" data-action="abrirPedido">
        <span class="barra-n">${unidades()}</span><span>Ver mi pedido</span><b>${money(total())}</b>
      </button>` : ""}
  `;
}

function productoHTML(it) {
  const cant = carrito[it.id] || 0;
  const foto = it.foto
    ? `<img src="${esc(it.foto)}" alt="${esc(it.nombre)}" loading="lazy">`
    : `<span class="foto-vacia">${esc(it.nombre.slice(0, 1))}</span>`;
  let control;
  if (!it.disponible) control = `<span class="agotado">Agotado</span>`;
  else if (!recibe()) control = "";
  else if (!cant) control = `<button class="mas" data-action="sumar" data-id="${it.id}" aria-label="Agregar ${esc(it.nombre)}">+</button>`;
  else control = `<div class="cant"><button data-action="restar" data-id="${it.id}" aria-label="Quitar uno">−</button><b>${cant}</b><button data-action="sumar" data-id="${it.id}" aria-label="Agregar uno">+</button></div>`;
  return `<article class="prod ${it.disponible ? "" : "off"}">
    <div class="foto">${foto}</div>
    <div class="prod-info">
      <h3>${esc(it.nombre)}</h3>
      ${it.descripcion ? `<p>${esc(it.descripcion)}</p>` : ""}
      <div class="prod-pie"><span class="precio">${money(it.precio)}</span>${control}</div>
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
function abrirPedido() {
  const perfil = JSON.parse(localStorage.getItem(PERFIL) || "{}");
  $("#sheetBody").innerHTML = `
    <div class="sheet-head"><h2>Tu pedido</h2><button class="x" data-action="cerrar" aria-label="Cerrar">✕</button></div>
    <div id="lineas">${lineasHTML()}</div>
    <form id="formPedido" class="form">
      <label>Tu nombre<input name="nombre" required autocomplete="name" value="${esc(perfil.nombre)}"></label>
      <label>Tu WhatsApp<input name="telefono" required inputmode="tel" autocomplete="tel" placeholder="09…" value="${esc(perfil.telefono)}"></label>
      <div id="miPuntos" class="mis-puntos"></div>
      <div class="tipo">
        <label><input type="radio" name="tipo" value="retiro" checked> 🏪 Retiro en el local</label>
        <label><input type="radio" name="tipo" value="delivery"> 🛵 Delivery</label>
      </div>
      <label id="dirWrap" class="hidden">Dirección de entrega<input name="direccion" autocomplete="street-address" placeholder="Calle, número, referencia" value="${esc(perfil.direccion)}"></label>
      <label>Nota (opcional)<input name="nota" placeholder="Sin cebolla, timbre no funciona…"></label>
      <button class="enviar">Pedir por WhatsApp · <span id="totalBtn">${money(total())}</span></button>
      <small class="legal">Se abrirá WhatsApp con tu pedido listo. Pagas directo al local.</small>
    </form>`;
  $("#sheet").classList.remove("hidden");
  document.body.classList.add("sin-scroll");
  actualizarPuntos();
}
function lineasHTML() {
  const ls = lineas();
  if (!ls.length) return `<p class="vacio">Tu pedido está vacío.</p>`;
  return ls.map(({ it, cant }) => `
    <div class="linea">
      <div class="cant"><button type="button" data-action="restar" data-id="${it.id}" aria-label="Quitar uno">−</button><b>${cant}</b><button type="button" data-action="sumar" data-id="${it.id}" aria-label="Agregar uno">+</button></div>
      <span class="grow">${esc(it.nombre)}</span><b>${money(it.precio * cant)}</b>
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
    ? `⭐ ¡Con este pedido completas ${meta} y ganas <b>${esc(n.puntos.premio)}</b>!`
    : `⭐ Llevas <b>${prog}</b> de ${meta} pedidos. Con este sumas ${prog + 1}.`;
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
  localStorage.setItem(PERFIL, JSON.stringify({ nombre: d.nombre.trim(), telefono: d.telefono.trim(), direccion: d.direccion.trim() }));

  const max = Math.max(1000, ...db.pedidos.map((p) => Number(String(p.id).slice(1)) || 0));
  const pedido = {
    id: "P" + (max + 1), negocioId: n.id, fecha: new Date().toISOString(),
    cliente: d.nombre.trim(), telefono: d.telefono.trim(),
    items: ls.map(({ it, cant }) => ({ nombre: it.nombre, cant, precio: it.precio })),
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
  } else if (a === "abrirPedido") abrirPedido();
  else if (a === "cerrar") cerrarPedido();
  else if (a === "cerrarFondo" && e.target === el) cerrarPedido();
  else if (a === "irCat") {
    e.preventDefault();
    const sec = document.getElementById("cat-" + el.dataset.i);
    window.scrollTo({ top: sec.getBoundingClientRect().top + scrollY - 64, behavior: "smooth" });
  }
});
document.addEventListener("change", (e) => {
  if (e.target.name === "tipo") $("#dirWrap").classList.toggle("hidden", e.target.value !== "delivery");
});
document.addEventListener("input", (e) => { if (e.target.name === "telefono") actualizarPuntos(); });
document.addEventListener("submit", (e) => {
  if (e.target.id !== "formPedido") return;
  e.preventDefault();
  enviarPedido(e.target);
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") cerrarPedido(); });
// Si el panel cambia el menú en otra pestaña, la carta se actualiza sola.
window.addEventListener("storage", (e) => {
  if (e.key !== KEY || !e.newValue) return;
  db = JSON.parse(e.newValue);
  Object.assign(n || {}, db.negocios.find((x) => x.id === n?.id) || {});
  render();
});

render();
