// Panel general: controla todos los negocios desde un solo lugar.
// Sin servidor todavía: los datos viven en localStorage (este navegador).
const KEY = "pidedirecto_panel_v1";

let db = cargar();
const state = { tab: "menu", buscar: "", filtroNeg: "", filtroEst: "", mesCobro: mesActual() };

// ---------- utilidades ----------
function cargar() {
  try {
    const s = localStorage.getItem(KEY);
    if (s) return JSON.parse(s);
  } catch (e) { /* datos dañados: se vuelve a la demo */ }
  return seedData();
}
function guardar() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); }
  catch (e) { toast("El navegador se quedó sin espacio: usa fotos más livianas o quita algunas"); }
}
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => "$" + Number(n || 0).toFixed(2);
const uid = () => Math.random().toString(36).slice(2, 9);
const suma = (arr, f) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);
function mesActual() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; }
function hoyISO() { const d = new Date(); return `${mesActual()}-${String(d.getDate()).padStart(2, "0")}`; }
function nombreMes(m) {
  const [y, mm] = m.split("-").map(Number);
  return new Date(y, mm - 1, 1).toLocaleDateString("es-EC", { month: "long", year: "numeric" });
}
function fechaCorta(iso) {
  return new Date(iso).toLocaleString("es-EC", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}
function slugify(t) {
  return String(t).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "negocio";
}
const negocio = (id) => db.negocios.find((n) => n.id === id);
const pedidosDe = (id, mes) => db.pedidos.filter((p) => p.negocioId === id && (!mes || p.fecha.startsWith(mes)));
const validos = (lista) => lista.filter((p) => p.estado !== "cancelado");
const pagadoMes = (n, mes) => n.pagos.some((p) => p.mes === mes);
const enlaceCarta = (n) => `${db.config.dominio}/${n.slug}`;

const ESTADO_NEG = { activo: ["Activo", "ok"], prueba: ["En prueba", "warn"], pausado: ["Pausado", "off"] };
const ESTADO_PED = { nuevo: ["Nuevo", "info"], preparando: ["Preparando", "warn"], entregado: ["Entregado", "ok"], cancelado: ["Cancelado", "off"] };
const badge = (map, k) => `<span class="badge ${map[k]?.[1] || ""}">${esc(map[k]?.[0] || k)}</span>`;
const dot = (color) => `<span class="dot" style="background:${esc(color)}"></span>`;

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("show"), 2200);
}
function abrirModal(html) { $("#modalBody").innerHTML = html; $("#modal").classList.remove("hidden"); $("#modalBody").querySelector("input")?.focus(); }
function cerrarModal() { $("#modal").classList.add("hidden"); $("#modalBody").innerHTML = ""; }
function ir(hash) { if (location.hash === hash) render(); else location.hash = hash; }

function pagina(titulo, html, acciones = "") {
  $("#pageTitle").textContent = titulo;
  $("#topActions").innerHTML = acciones;
  $("#view").innerHTML = html;
  document.title = `${titulo} · ${db.config.marca}`;
}

// ---------- router ----------
function render() {
  const [, ruta = "inicio", id] = (location.hash || "#/inicio").split("/");
  document.querySelectorAll(".nav a").forEach((a) => a.classList.toggle("active", a.dataset.route === ruta));
  $("#brandName").textContent = db.config.marca;
  $("#brandLogo").textContent = db.config.marca.replace(/[^A-ZÁÉÍÓÚÑ]/g, "").slice(0, 2) || db.config.marca.slice(0, 2).toUpperCase();

  if (ruta === "negocios" && id) return vistaNegocio(id);
  const vistas = { inicio: vistaInicio, negocios: vistaNegocios, pedidos: vistaPedidos, cobros: vistaCobros, ajustes: vistaAjustes };
  (vistas[ruta] || vistaInicio)();
}

// ---------- INICIO ----------
function vistaInicio() {
  const mes = mesActual();
  const pedMes = validos(db.pedidos.filter((p) => p.fecha.startsWith(mes)));
  const ventas = suma(pedMes, (p) => p.total);
  const activos = db.negocios.filter((n) => n.estado === "activo");
  const esperado = suma(activos, (n) => n.mensualidad);
  const cobrado = suma(db.negocios.flatMap((n) => n.pagos.filter((p) => p.mes === mes)), (p) => p.monto);
  const pendientes = activos.filter((n) => !pagadoMes(n, mes));
  const ahorro = ventas * (db.config.comisionApps / 100);
  const porPedido = pedMes.length * db.config.cobroPorPedido;

  const conteo = db.negocios.map((n) => ({ n, c: validos(pedidosDe(n.id, mes)).length })).sort((a, b) => b.c - a.c);
  const max = Math.max(1, ...conteo.map((x) => x.c));

  pagina("Inicio", `
    <p class="lead">Resumen de ${esc(nombreMes(mes))}</p>
    <div class="kpis">
      <div class="kpi"><span class="kpi-label">Negocios activos</span><strong>${activos.length}</strong><small>de ${db.negocios.length} en total</small></div>
      <div class="kpi"><span class="kpi-label">Tu ingreso del mes (mensualidades)</span><strong>${money(esperado)}</strong><small>Cobrado ${money(cobrado)} · falta ${money(Math.max(0, esperado - cobrado))}</small></div>
      <div class="kpi"><span class="kpi-label">Pedidos directos del mes</span><strong>${pedMes.length}</strong><small>Con ${money(db.config.cobroPorPedido)} por pedido serían ${money(porPedido)}</small></div>
      <div class="kpi accent"><span class="kpi-label">Ventas que generaste a tus negocios</span><strong>${money(ventas)}</strong><small>Se ahorraron ~${money(ahorro)} en comisiones de apps (${db.config.comisionApps}%)</small></div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-head"><h3>Pendientes de cobro</h3><a href="#/cobros" class="link">Ver cobros →</a></div>
        ${pendientes.length ? `<ul class="list">${pendientes.map((n) => `
          <li>${dot(n.color)}<span class="grow"><b>${esc(n.nombre)}</b><br><small class="muted">${money(n.mensualidad)} · ${esc(nombreMes(mes))}</small></span>
          <button class="btn small" data-action="marcarPagado" data-id="${n.id}" data-mes="${mes}">Marcar pagado</button></li>`).join("")}</ul>`
          : `<p class="empty">Todo cobrado este mes 🎉</p>`}
      </div>
      <div class="card">
        <div class="card-head"><h3>Pedidos por negocio</h3><span class="muted small">este mes</span></div>
        <div class="bars">${conteo.map(({ n, c }) => `
          <a class="bar-row" href="#/negocios/${n.id}"><span class="bar-name">${esc(n.nombre)}</span>
          <span class="bar"><span style="width:${(c / max) * 100}%;background:${esc(n.color)}"></span></span><b>${c}</b></a>`).join("")}</div>
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h3>Últimos pedidos</h3><a href="#/pedidos" class="link">Ver todos →</a></div>
      ${tablaPedidos(db.pedidos.slice(0, 6), true)}
    </div>
  `, `<button class="btn primary" data-action="nuevoNegocio">+ Nuevo negocio</button>`);
}

// ---------- NEGOCIOS ----------
function vistaNegocios() {
  const mes = mesActual();
  const q = state.buscar.toLowerCase();
  const lista = db.negocios.filter((n) => !q || (n.nombre + " " + n.categoria).toLowerCase().includes(q));
  pagina("Negocios", `
    <div class="toolbar"><input type="search" class="input" placeholder="Buscar negocio…" value="${esc(state.buscar)}" data-input="buscar"></div>
    <div class="card no-pad">
      ${lista.length ? `<div class="table-wrap"><table>
        <thead><tr><th>Negocio</th><th>Estado</th><th>Mensualidad</th><th>Pedidos (mes)</th><th>Cobro del mes</th><th>Carta</th><th></th></tr></thead>
        <tbody>${lista.map((n) => `
          <tr class="clickable" data-action="abrirNegocio" data-id="${n.id}">
            <td>${dot(n.color)}<b>${esc(n.nombre)}</b><br><small class="muted">${esc(n.categoria)}</small></td>
            <td>${badge(ESTADO_NEG, n.estado)}</td>
            <td>${money(n.mensualidad)}</td>
            <td>${validos(pedidosDe(n.id, mes)).length}</td>
            <td>${n.estado === "activo" ? (pagadoMes(n, mes) ? `<span class="badge ok">Pagado</span>` : `<span class="badge warn">Pendiente</span>`) : `<span class="muted">—</span>`}</td>
            <td><code>${esc(enlaceCarta(n))}</code></td>
            <td class="right"><span class="link">Abrir →</span></td>
          </tr>`).join("")}</tbody></table></div>`
        : `<p class="empty">No hay negocios${q ? " con esa búsqueda" : ""}.</p>`}
    </div>
  `, `<button class="btn primary" data-action="nuevoNegocio">+ Nuevo negocio</button>`);
}

function formNegocio(n = {}) {
  const v = (k, d = "") => esc(n[k] ?? d);
  return `<form data-form="negocio" data-id="${v("id")}">
    <h2>${n.id ? "Editar negocio" : "Nuevo negocio"}</h2>
    <div class="form-grid">
      <label>Nombre<input class="input" name="nombre" required value="${v("nombre")}"></label>
      <label>Tipo de negocio<input class="input" name="categoria" placeholder="Cafetería, alitas…" value="${v("categoria")}"></label>
      <label>WhatsApp de pedidos<input class="input" name="whatsapp" placeholder="+593 9…" value="${v("whatsapp")}"></label>
      <label>Dueño / contacto<input class="input" name="contacto" value="${v("contacto")}"></label>
      <label>Mensualidad ($)<input class="input" type="number" step="0.01" min="0" name="mensualidad" value="${v("mensualidad", 25)}"></label>
      <label>Instalación ($)<input class="input" type="number" step="0.01" min="0" name="instalacion" value="${v("instalacion", 150)}"></label>
      <label>Estado<select class="input" name="estado">
        ${Object.entries(ESTADO_NEG).map(([k, [t]]) => `<option value="${k}" ${(n.estado || "prueba") === k ? "selected" : ""}>${t}</option>`).join("")}
      </select></label>
      <label>Color de marca<input class="input color" type="color" name="color" value="${v("color", "#2563eb")}"></label>
    </div>
    <div class="modal-actions">
      <button type="button" class="btn ghost" data-action="cerrarModal">Cancelar</button>
      <button class="btn primary">Guardar</button>
    </div>
  </form>`;
}

function vistaNegocio(id) {
  const n = negocio(id);
  if (!n) return pagina("Negocio no encontrado", `<p class="empty">Ese negocio no existe. <a class="link" href="#/negocios">Volver</a></p>`);
  const mes = mesActual();
  const pedMes = validos(pedidosDe(n.id, mes));
  const tabs = { menu: "Menú", promos: "Promos", puntos: "Puntos", pedidos: "Pedidos", pagos: "Pagos" };
  const cuerpo = { menu: tabMenu, promos: tabPromos, puntos: tabPuntos, pedidos: tabPedidosNeg, pagos: tabPagos }[state.tab] || tabMenu;

  pagina(n.nombre, `
    <a href="#/negocios" class="link back">← Todos los negocios</a>
    <div class="card neg-head" style="--c:${esc(n.color)}">
      <div class="neg-logo">${esc(n.nombre.slice(0, 1))}</div>
      <div class="grow">
        <div class="row-gap"><h2>${esc(n.nombre)}</h2>${badge(ESTADO_NEG, n.estado)}</div>
        <p class="muted">${esc(n.categoria)} · ${esc(n.contacto || "sin contacto")} · WhatsApp ${esc(n.whatsapp || "—")}</p>
        <p class="small">Enlace final: <code>${esc(enlaceCarta(n))}</code> <span class="muted">(cuando tengas dominio)</span></p>
      </div>
      <div class="neg-stats">
        <div><strong>${pedMes.length}</strong><small>pedidos del mes</small></div>
        <div><strong>${money(suma(pedMes, (p) => p.total))}</strong><small>ventas del mes</small></div>
        <div><strong>${money(n.mensualidad)}</strong><small>${pagadoMes(n, mes) ? "pagado ✓" : "pendiente"}</small></div>
      </div>
    </div>
    <div class="tabs">${Object.entries(tabs).map(([k, t]) => `<button class="tab ${state.tab === k ? "active" : ""}" data-action="tab" data-tab="${k}">${t}</button>`).join("")}</div>
    <div class="card">${cuerpo(n)}</div>
  `, `
    <a class="btn primary" href="carta/?n=${encodeURIComponent(n.slug)}" target="_blank" rel="noopener">Ver carta ↗</a>
    <button class="btn ghost" data-action="editarNegocio" data-id="${n.id}">Editar datos</button>
    <button class="btn ghost" data-action="togglePausa" data-id="${n.id}">${n.estado === "pausado" ? "Reactivar" : "Pausar"}</button>
    <button class="btn danger-ghost" data-action="borrarNegocio" data-id="${n.id}">Eliminar</button>
  `);
}

function tabMenu(n) {
  const cats = [...new Set(n.menu.map((i) => i.categoria))];
  return `
    <form class="inline-form" data-form="producto" data-neg="${n.id}">
      <input class="input" name="categoria" list="cats-${n.id}" placeholder="Categoría" required>
      <datalist id="cats-${n.id}">${cats.map((c) => `<option value="${esc(c)}">`).join("")}</datalist>
      <input class="input" name="nombre" placeholder="Producto" required>
      <input class="input price-in" name="precio" type="number" step="0.01" min="0" placeholder="Precio" required>
      <button class="btn primary">Agregar</button>
    </form>
    ${cats.length ? cats.map((c) => `
      <h4 class="cat">${esc(c)}</h4>
      ${n.menu.filter((i) => i.categoria === c).map((i) => `
        <div class="item-row ${i.disponible ? "" : "agotado"}">
          <span class="grow">${esc(i.nombre)}${i.foto ? ` <span title="Tiene foto">📷</span>` : ""}${i.descripcion ? `<br><small class="muted">${esc(i.descripcion)}</small>` : ""}</span>
          <b class="price">${money(i.precio)}</b>
          <label class="switch" title="Disponible / agotado"><input type="checkbox" data-change="disponible" data-neg="${n.id}" data-item="${i.id}" ${i.disponible ? "checked" : ""}><span></span></label>
          <small class="muted state-txt">${i.disponible ? "Disponible" : "Agotado"}</small>
          <button class="icon-btn" data-action="editarItem" data-neg="${n.id}" data-item="${i.id}" title="Editar">✎</button>
          <button class="icon-btn danger" data-action="borrarItem" data-neg="${n.id}" data-item="${i.id}" title="Borrar">✕</button>
        </div>`).join("")}`).join("")
      : `<p class="empty">Este negocio aún no tiene productos. Agrega el primero arriba.</p>`}`;
}

function tabPromos(n) {
  return `
    <p class="muted small">Promos exclusivas para quien pide por el enlace directo (no por las apps de delivery).</p>
    <form class="inline-form" data-form="promo" data-neg="${n.id}">
      <input class="input" name="titulo" placeholder="Título (ej. Martes 2x1)" required>
      <input class="input grow" name="detalle" placeholder="Detalle de la promo">
      <button class="btn primary">Agregar</button>
    </form>
    ${n.promos.length ? n.promos.map((p) => `
      <div class="item-row ${p.activa ? "" : "agotado"}">
        <span class="grow"><b>${esc(p.titulo)}</b><br><small class="muted">${esc(p.detalle)}</small></span>
        <label class="switch"><input type="checkbox" data-change="promoActiva" data-neg="${n.id}" data-item="${p.id}" ${p.activa ? "checked" : ""}><span></span></label>
        <small class="muted state-txt">${p.activa ? "Activa" : "Apagada"}</small>
        <button class="icon-btn danger" data-action="borrarPromo" data-neg="${n.id}" data-item="${p.id}" title="Borrar">✕</button>
      </div>`).join("") : `<p class="empty">Sin promos todavía.</p>`}`;
}

function tabPuntos(n) {
  const pt = n.puntos;
  const porCliente = {};
  for (const p of validos(pedidosDe(n.id))) {
    const k = p.telefono;
    porCliente[k] ??= { nombre: p.cliente, telefono: k, pedidos: 0 };
    porCliente[k].pedidos++;
  }
  const clientes = Object.values(porCliente).sort((a, b) => b.pedidos - a.pedidos);
  const meta = Math.max(1, Number(pt.meta) || 1);
  return `
    <form class="form-grid puntos-form" data-form="puntos" data-neg="${n.id}">
      <label class="check"><input type="checkbox" name="activo" ${pt.activo ? "checked" : ""}> Programa de puntos activo</label>
      <label>Pedidos para ganar premio<input class="input" type="number" min="1" name="meta" value="${esc(pt.meta)}"></label>
      <label>Premio<input class="input" name="premio" value="${esc(pt.premio)}" placeholder="Ej. 1 bebida gratis"></label>
      <div class="end"><button class="btn primary">Guardar</button></div>
    </form>
    <h4 class="cat">Clientes (1 punto por pedido)</h4>
    ${clientes.length ? `<div class="table-wrap"><table>
      <thead><tr><th>Cliente</th><th>Teléfono</th><th>Pedidos</th><th>Progreso al premio</th><th>Premios ganados</th></tr></thead>
      <tbody>${clientes.map((c) => {
        const prog = c.pedidos % meta;
        return `<tr><td>${esc(c.nombre)}</td><td>${esc(c.telefono)}</td><td>${c.pedidos}</td>
        <td><div class="mini-bar"><span style="width:${(prog / meta) * 100}%;background:${esc(n.color)}"></span></div><small class="muted">${prog} de ${meta}</small></td>
        <td>${Math.floor(c.pedidos / meta)}</td></tr>`;
      }).join("")}</tbody></table></div>` : `<p class="empty">Aún no hay clientes con pedidos.</p>`}`;
}

function tabPedidosNeg(n) {
  const lista = pedidosDe(n.id);
  return lista.length ? tablaPedidos(lista, false) : `<p class="empty">Sin pedidos todavía.</p>`;
}

function tabPagos(n) {
  const pagos = [...n.pagos].sort((a, b) => b.mes.localeCompare(a.mes));
  return `
    <form class="inline-form" data-form="pago" data-neg="${n.id}">
      <input class="input" type="month" name="mes" value="${mesActual()}" required>
      <input class="input price-in" type="number" step="0.01" min="0" name="monto" value="${esc(n.mensualidad)}" required>
      <select class="input" name="metodo">${["Transferencia", "Efectivo", "De Una", "Payphone"].map((m) => `<option>${m}</option>`).join("")}</select>
      <button class="btn primary">Registrar pago</button>
    </form>
    <p class="muted small">Instalación acordada: ${money(n.instalacion)} · Cliente desde ${esc(n.alta || "—")}</p>
    ${pagos.length ? `<div class="table-wrap"><table>
      <thead><tr><th>Mes</th><th>Monto</th><th>Método</th><th>Fecha</th><th></th></tr></thead>
      <tbody>${pagos.map((p) => `<tr><td>${esc(nombreMes(p.mes))}</td><td>${money(p.monto)}</td><td>${esc(p.metodo)}</td><td>${esc(p.fecha)}</td>
      <td class="right"><button class="icon-btn danger" data-action="borrarPago" data-neg="${n.id}" data-item="${p.id}" title="Borrar">✕</button></td></tr>`).join("")}</tbody>
    </table></div>` : `<p class="empty">Sin pagos registrados.</p>`}`;
}

// ---------- PEDIDOS ----------
function tablaPedidos(lista, conNegocio) {
  if (!lista.length) return `<p class="empty">No hay pedidos con estos filtros.</p>`;
  return `<div class="table-wrap"><table>
    <thead><tr><th>#</th><th>Fecha</th>${conNegocio ? "<th>Negocio</th>" : ""}<th>Cliente</th><th>Productos</th><th>Tipo</th><th>Total</th><th>Estado</th></tr></thead>
    <tbody>${lista.map((p) => {
      const n = negocio(p.negocioId);
      return `<tr>
        <td class="muted">${esc(p.id)}</td>
        <td>${esc(fechaCorta(p.fecha))}</td>
        ${conNegocio ? `<td>${n ? dot(n.color) + esc(n.nombre) : "—"}</td>` : ""}
        <td>${esc(p.cliente)}<br><small class="muted">${esc(p.telefono)}</small>${p.direccion ? `<br><small>📍 ${esc(p.direccion)}</small>` : ""}${p.nota ? `<br><small>📝 ${esc(p.nota)}</small>` : ""}</td>
        <td class="small">${p.items.map((i) => `${i.cant}× ${esc(i.nombre)}`).join("<br>")}</td>
        <td>${p.tipo === "delivery" ? "🛵 Delivery" : "🏪 Retiro"}</td>
        <td><b>${money(p.total)}</b></td>
        <td><select class="input estado-sel est-${p.estado}" data-change="estadoPedido" data-id="${p.id}">
          ${Object.entries(ESTADO_PED).map(([k, [t]]) => `<option value="${k}" ${p.estado === k ? "selected" : ""}>${t}</option>`).join("")}
        </select></td>
      </tr>`;
    }).join("")}</tbody></table></div>`;
}

function vistaPedidos() {
  const lista = db.pedidos.filter((p) => (!state.filtroNeg || p.negocioId === state.filtroNeg) && (!state.filtroEst || p.estado === state.filtroEst));
  pagina("Pedidos", `
    <div class="toolbar">
      <select class="input" data-change="filtroNeg"><option value="">Todos los negocios</option>
        ${db.negocios.map((n) => `<option value="${n.id}" ${state.filtroNeg === n.id ? "selected" : ""}>${esc(n.nombre)}</option>`).join("")}</select>
      <select class="input" data-change="filtroEst"><option value="">Todos los estados</option>
        ${Object.entries(ESTADO_PED).map(([k, [t]]) => `<option value="${k}" ${state.filtroEst === k ? "selected" : ""}>${t}</option>`).join("")}</select>
      <span class="muted small">${lista.length} pedidos · ${money(suma(validos(lista), (p) => p.total))}</span>
    </div>
    <div class="card no-pad">${tablaPedidos(lista, true)}</div>
  `, `<button class="btn ghost" data-action="pedidoPrueba">+ Pedido de prueba</button>`);
}

// ---------- COBROS ----------
function vistaCobros() {
  const mes = state.mesCobro;
  const lista = db.negocios.filter((n) => n.estado === "activo" || pagadoMes(n, mes));
  const esperado = suma(lista.filter((n) => n.estado === "activo"), (n) => n.mensualidad);
  const cobrado = suma(db.negocios.flatMap((n) => n.pagos.filter((p) => p.mes === mes)), (p) => p.monto);
  const pedidosMes = validos(db.pedidos.filter((p) => p.fecha.startsWith(mes))).length;
  pagina("Cobros", `
    <div class="toolbar"><label class="row-gap">Mes <input class="input" type="month" value="${mes}" data-change="mesCobro"></label></div>
    <div class="kpis three">
      <div class="kpi"><span class="kpi-label">Esperado</span><strong>${money(esperado)}</strong><small>mensualidades de negocios activos</small></div>
      <div class="kpi"><span class="kpi-label">Cobrado</span><strong>${money(cobrado)}</strong><small>${esc(nombreMes(mes))}</small></div>
      <div class="kpi"><span class="kpi-label">Comparación por pedido</span><strong>${money(pedidosMes * db.config.cobroPorPedido)}</strong><small>${pedidosMes} pedidos × ${money(db.config.cobroPorPedido)}</small></div>
    </div>
    <div class="card no-pad">
      ${lista.length ? `<div class="table-wrap"><table>
        <thead><tr><th>Negocio</th><th>Estado</th><th>Mensualidad</th><th>Cobro</th><th></th></tr></thead>
        <tbody>${lista.map((n) => {
          const ok = pagadoMes(n, mes);
          return `<tr><td>${dot(n.color)}<a class="link" href="#/negocios/${n.id}">${esc(n.nombre)}</a></td>
          <td>${badge(ESTADO_NEG, n.estado)}</td><td>${money(n.mensualidad)}</td>
          <td>${ok ? `<span class="badge ok">Pagado</span>` : `<span class="badge warn">Pendiente</span>`}</td>
          <td class="right">${ok
            ? `<button class="btn small ghost" data-action="deshacerPago" data-id="${n.id}" data-mes="${mes}">Deshacer</button>`
            : `<button class="btn small" data-action="marcarPagado" data-id="${n.id}" data-mes="${mes}">Marcar pagado</button>`}</td></tr>`;
        }).join("")}</tbody></table></div>` : `<p class="empty">No hay negocios activos este mes.</p>`}
    </div>
    <p class="muted small">Los negocios "En prueba" no pagan mensualidad hasta que los pases a Activo.</p>
  `);
}

// ---------- AJUSTES ----------
function vistaAjustes() {
  const c = db.config;
  pagina("Ajustes", `
    <div class="card">
      <h3>Tu plataforma</h3>
      <form class="form-grid" data-form="config">
        <label>Nombre de tu marca<input class="input" name="marca" value="${esc(c.marca)}" required></label>
        <label>Dominio de las cartas<input class="input" name="dominio" value="${esc(c.dominio)}" placeholder="tumarca.com"></label>
        <label>Comisión típica de apps de delivery (%)<input class="input" type="number" min="0" max="100" name="comisionApps" value="${esc(c.comisionApps)}"></label>
        <label>Cobro por pedido para comparar ($)<input class="input" type="number" step="0.01" min="0" name="cobroPorPedido" value="${esc(c.cobroPorPedido)}"></label>
        <div class="end"><button class="btn primary">Guardar</button></div>
      </form>
      <p class="muted small">"PideDirecto" es un nombre provisional: cámbialo cuando elijas tu marca.</p>
    </div>
    <div class="card">
      <h3>Respaldo de datos</h3>
      <p class="muted">Por ahora todo se guarda en este navegador. Descarga un respaldo para no perder nada.</p>
      <div class="row-gap wrap">
        <button class="btn" data-action="exportar">Descargar respaldo</button>
        <label class="btn ghost file-btn">Cargar respaldo<input type="file" accept="application/json,.json" data-change="importar" hidden></label>
        <button class="btn danger-ghost" data-action="reiniciar">Reiniciar datos de ejemplo</button>
      </div>
    </div>
  `);
}

// ---------- acciones ----------
const acciones = {
  openSidebar: () => document.body.classList.add("sidebar-open"),
  closeSidebar: () => document.body.classList.remove("sidebar-open"),
  cerrarModal,
  modalBackdrop: (d, el, e) => { if (e.target === el) cerrarModal(); },
  nuevoNegocio: () => abrirModal(formNegocio()),
  editarNegocio: (d) => abrirModal(formNegocio(negocio(d.id))),
  abrirNegocio: (d) => { state.tab = "menu"; ir("#/negocios/" + d.id); },
  tab: (d) => { state.tab = d.tab; render(); },
  togglePausa: (d) => {
    const n = negocio(d.id);
    n.estado = n.estado === "pausado" ? "activo" : "pausado";
    guardar(); render(); toast(n.estado === "pausado" ? "Negocio pausado: su carta deja de recibir pedidos" : "Negocio reactivado");
  },
  borrarNegocio: (d) => {
    const n = negocio(d.id);
    if (!confirm(`¿Eliminar "${n.nombre}" con todos sus pedidos y pagos? No se puede deshacer.`)) return;
    db.negocios = db.negocios.filter((x) => x.id !== d.id);
    db.pedidos = db.pedidos.filter((p) => p.negocioId !== d.id);
    guardar(); ir("#/negocios"); toast("Negocio eliminado");
  },
  editarItem: (d) => {
    const i = negocio(d.neg).menu.find((x) => x.id === d.item);
    abrirModal(`<form data-form="productoEdit" data-neg="${d.neg}" data-item="${d.item}">
      <h2>Editar producto</h2>
      <div class="form-grid">
        <label>Categoría<input class="input" name="categoria" value="${esc(i.categoria)}" required></label>
        <label>Nombre<input class="input" name="nombre" value="${esc(i.nombre)}" required></label>
        <label>Precio ($)<input class="input" type="number" step="0.01" min="0" name="precio" value="${esc(i.precio)}" required></label>
        <div class="full foto-campo">
          <div class="foto-prev" id="fotoPrev">${i.foto ? `<img src="${esc(i.foto)}" alt="">` : "Sin foto"}</div>
          <div class="foto-btns">
            <label class="btn">📷 Subir foto<input type="file" accept="image/*" data-change="subirFoto" hidden></label>
            <button type="button" class="btn ghost" data-action="quitarFoto">Quitar</button>
            <small class="muted">Se ajusta sola a 800 px para que cargue rápido.</small>
          </div>
          <input type="hidden" name="foto" value="${esc(i.foto)}">
        </div>
        <label class="full">Descripción (opcional)<input class="input" name="descripcion" placeholder="Ingredientes, tamaño…" value="${esc(i.descripcion)}"></label>
      </div>
      <div class="modal-actions"><button type="button" class="btn ghost" data-action="cerrarModal">Cancelar</button><button class="btn primary">Guardar</button></div>
    </form>`);
  },
  borrarItem: (d) => { const n = negocio(d.neg); n.menu = n.menu.filter((x) => x.id !== d.item); guardar(); render(); toast("Producto borrado"); },
  borrarPromo: (d) => { const n = negocio(d.neg); n.promos = n.promos.filter((x) => x.id !== d.item); guardar(); render(); toast("Promo borrada"); },
  borrarPago: (d) => { const n = negocio(d.neg); n.pagos = n.pagos.filter((x) => x.id !== d.item); guardar(); render(); toast("Pago borrado"); },
  marcarPagado: (d) => {
    const n = negocio(d.id);
    n.pagos.push({ id: uid(), mes: d.mes, monto: n.mensualidad, metodo: "Transferencia", fecha: hoyISO() });
    guardar(); render(); toast(`${n.nombre}: pago registrado`);
  },
  deshacerPago: (d) => { const n = negocio(d.id); n.pagos = n.pagos.filter((p) => p.mes !== d.mes); guardar(); render(); toast("Pago quitado"); },
  pedidoPrueba: () => {
    const opciones = db.negocios.filter((n) => n.estado !== "pausado" && n.menu.some((i) => i.disponible));
    if (!opciones.length) return toast("Primero agrega un negocio con productos");
    const n = opciones[Math.floor(Math.random() * opciones.length)];
    const disp = n.menu.filter((i) => i.disponible);
    const items = Array.from({ length: 1 + Math.floor(Math.random() * 2) }, () => {
      const p = disp[Math.floor(Math.random() * disp.length)];
      return { nombre: p.nombre, cant: 1 + Math.floor(Math.random() * 2), precio: p.precio };
    });
    const max = Math.max(1000, ...db.pedidos.map((p) => Number(p.id.slice(1)) || 0));
    db.pedidos.unshift({
      id: "P" + (max + 1), negocioId: n.id, fecha: new Date().toISOString(), cliente: "Cliente de prueba", telefono: "0990000000",
      items, total: Math.round(items.reduce((a, x) => a + x.cant * x.precio, 0) * 100) / 100, estado: "nuevo", tipo: "retiro",
    });
    guardar(); render(); toast(`Pedido de prueba para ${n.nombre}`);
  },
  exportar: () => {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `respaldo-${slugify(db.config.marca)}-${hoyISO()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  },
  reiniciar: () => {
    if (!confirm("¿Borrar todo y volver a los datos de ejemplo?")) return;
    db = seedData(); guardar(); ir("#/inicio"); toast("Datos de ejemplo restaurados");
  },
};

// Reduce la imagen (máx. 800 px, JPEG) para que quepa en el navegador y cargue rápido en la carta.
function reducirImagen(file, max = 800) {
  return new Promise((ok, mal) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      ok(c.toDataURL("image/jpeg", 0.8));
    };
    img.onerror = mal;
    img.src = URL.createObjectURL(file);
  });
}
function ponerFoto(src) {
  const f = document.querySelector('form[data-form="productoEdit"]');
  if (!f) return;
  f.foto.value = src;
  $("#fotoPrev").innerHTML = src ? `<img src="${esc(src)}" alt="">` : "Sin foto";
}
acciones.quitarFoto = () => ponerFoto("");

const cambios = {
  subirFoto: (el) => {
    const file = el.files[0];
    if (!file) return;
    reducirImagen(file).then(ponerFoto).catch(() => toast("No se pudo leer esa imagen"));
  },
  disponible: (el) => { const i = negocio(el.dataset.neg).menu.find((x) => x.id === el.dataset.item); i.disponible = el.checked; guardar(); render(); },
  promoActiva: (el) => { const p = negocio(el.dataset.neg).promos.find((x) => x.id === el.dataset.item); p.activa = el.checked; guardar(); render(); },
  estadoPedido: (el) => { db.pedidos.find((p) => p.id === el.dataset.id).estado = el.value; guardar(); render(); toast("Estado actualizado"); },
  filtroNeg: (el) => { state.filtroNeg = el.value; render(); },
  filtroEst: (el) => { state.filtroEst = el.value; render(); },
  mesCobro: (el) => { if (el.value) { state.mesCobro = el.value; render(); } },
  importar: (el) => {
    const f = el.files[0];
    if (!f) return;
    f.text().then((t) => {
      const data = JSON.parse(t);
      if (!Array.isArray(data.negocios) || !Array.isArray(data.pedidos) || !data.config) throw new Error("formato");
      db = data; guardar(); ir("#/inicio"); toast("Respaldo cargado");
    }).catch(() => toast("Ese archivo no es un respaldo válido"));
  },
};

const formularios = {
  negocio: (fd, f) => {
    const d = Object.fromEntries(fd);
    d.mensualidad = Number(d.mensualidad) || 0;
    d.instalacion = Number(d.instalacion) || 0;
    let n = f.dataset.id && negocio(f.dataset.id);
    if (n) {
      Object.assign(n, d);
    } else {
      let slug = slugify(d.nombre), k = 2;
      while (db.negocios.some((x) => x.slug === slug || x.id === slug)) slug = `${slugify(d.nombre)}-${k++}`;
      n = { id: slug, slug, ...d, alta: hoyISO(), menu: [], promos: [], puntos: { activo: false, meta: 10, premio: "" }, pagos: [] };
      db.negocios.push(n);
      state.tab = "menu";
    }
    guardar(); cerrarModal(); ir("#/negocios/" + n.id); toast("Negocio guardado");
  },
  producto: (fd, f) => {
    const d = Object.fromEntries(fd);
    negocio(f.dataset.neg).menu.push({ id: uid(), categoria: d.categoria.trim(), nombre: d.nombre.trim(), precio: Number(d.precio) || 0, disponible: true });
    guardar(); render(); toast("Producto agregado");
    $(".inline-form input[name=nombre]")?.focus();
  },
  productoEdit: (fd, f) => {
    const d = Object.fromEntries(fd);
    const i = negocio(f.dataset.neg).menu.find((x) => x.id === f.dataset.item);
    Object.assign(i, { categoria: d.categoria.trim(), nombre: d.nombre.trim(), precio: Number(d.precio) || 0, foto: d.foto.trim(), descripcion: d.descripcion.trim() });
    guardar(); cerrarModal(); render(); toast("Producto actualizado");
  },
  promo: (fd, f) => {
    const d = Object.fromEntries(fd);
    negocio(f.dataset.neg).promos.push({ id: uid(), titulo: d.titulo.trim(), detalle: d.detalle.trim(), activa: true });
    guardar(); render(); toast("Promo agregada");
  },
  puntos: (fd, f) => {
    negocio(f.dataset.neg).puntos = { activo: fd.get("activo") === "on", meta: Math.max(1, Number(fd.get("meta")) || 10), premio: fd.get("premio").trim() };
    guardar(); render(); toast("Programa de puntos guardado");
  },
  pago: (fd, f) => {
    const d = Object.fromEntries(fd);
    negocio(f.dataset.neg).pagos.push({ id: uid(), mes: d.mes, monto: Number(d.monto) || 0, metodo: d.metodo, fecha: hoyISO() });
    guardar(); render(); toast("Pago registrado");
  },
  config: (fd) => {
    const d = Object.fromEntries(fd);
    Object.assign(db.config, {
      marca: d.marca.trim(), dominio: d.dominio.trim() || db.config.dominio,
      comisionApps: Number(d.comisionApps) || 0, cobroPorPedido: Number(d.cobroPorPedido) || 0,
    });
    guardar(); render(); toast("Ajustes guardados");
  },
};

// ---------- eventos ----------
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-action]");
  if (!el) return;
  if (el.tagName === "TR" && e.target.closest("a, button, select, input")) return;
  acciones[el.dataset.action]?.(el.dataset, el, e);
});
document.addEventListener("change", (e) => {
  const el = e.target.closest("[data-change]");
  if (el) cambios[el.dataset.change]?.(el);
});
document.addEventListener("input", (e) => {
  const el = e.target.closest("[data-input]");
  if (!el) return;
  state[el.dataset.input] = el.value;
  const pos = el.selectionStart;
  render();
  const nuevo = document.querySelector(`[data-input="${el.dataset.input}"]`);
  nuevo?.focus();
  nuevo?.setSelectionRange(pos, pos);
});
document.addEventListener("submit", (e) => {
  const f = e.target;
  if (!f.dataset.form) return;
  e.preventDefault();
  formularios[f.dataset.form]?.(new FormData(f), f);
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") { cerrarModal(); acciones.closeSidebar(); } });
window.addEventListener("hashchange", () => { state.tab = "menu"; acciones.closeSidebar(); render(); window.scrollTo(0, 0); });

guardar();
render();

// App instalable: registra el service worker (necesita https o localhost).
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
