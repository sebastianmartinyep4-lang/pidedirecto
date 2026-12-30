// Panel del local: pantalla de pedidos, tomar orden, carta y croquis, conectados entre dispositivos.
{
const $ = (q) => document.querySelector(q);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => (n == null ? "Sin precio" : "$" + Number(n).toFixed(2));
const MIN = 60000;
const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const TIPOS = {
  local: ["Comer aquí", svg('<path d="M3 12h18a9 9 0 0 1-6 8H9a9 9 0 0 1-6-8zM14 9l6-6M10 9l5-6"/>')],
  retiro: ["Para llevar", svg('<path d="M5 8h14l-1 13H6zM9 8V6a3 3 0 0 1 6 0v2"/>')],
  delivery: ["Domicilio", svg('<circle cx="6" cy="17" r="3"/><circle cx="18" cy="17" r="3"/><path d="M9 17h6l2-9h-3M3 11h7v4"/>')],
};
const ESTADOS = { nuevo: "Por aceptar", preparando: "Preparando", listo: "Listos" };
const VISTAS = { pedidos: "Pedidos", tomar: "Tomar orden", hoy: "Hoy", carta: "Carta", local: "Mi local" };
const ICONOS = {
  pedidos: svg('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9.500 8h5M9.500 12h5"/>'),
  tomar: svg('<path d="M4 20l1-4L16 5l3 3L8 19zM13.500 7.500l3 3"/>'),
  hoy: svg('<path d="M5 20v-6M12 20V5M19 20v-9"/>'),
  carta: svg('<path d="M12 6c-2-1.700-5-2-8-1.500V19c3-.5 6-.2 8 1.500 2-1.700 5-2 8-1.500V4.500C17 4 14 4.300 12 6zM12 6v14.500"/>'),
  local: svg('<path d="M4 10l1.500-6h13L20 10M5 10v10h14V10M4 10h16M10 20v-5h4v5"/>'),
};
const ESTADO_LOCAL = { pendiente: "En revisión", activo: "Activo", pausado: "Pausado", rechazado: "Rechazado" };

const guardado = (k, v) => { try { if (v !== undefined) localStorage.setItem(k, v); return localStorage.getItem(k); } catch { return null; } };
const ordenVacia = (tipo = "local") => ({ id: crypto.randomUUID(), tipo, mesa: "", cliente: "", telefono: "", direccion: "", nota: "", items: [] });
const s = { etapa: "cargando", registro: false, admin: false, miembro: false, lista: [], vista: VISTAS[guardado("panel_vista")] ? guardado("panel_vista") : "pedidos",
  filtro: "", paso: "nuevo", cat: "", pieza: "", revisar: false, orden: ordenVacia() };
let L = null; // el local abierto: datos, carta, croquis y pedidos

const reloj = (t) => new Date(t).toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Guayaquil" });
const mins = (t) => Math.max(0, Math.round(t / MIN));
const suma = (it) => Math.round(it.reduce((a, x) => a + x.cant * x.precio, 0) * 100) / 100;
const vistas_ = () => (s.miembro ? Object.keys(VISTAS) : ["carta", "local"]); // el administrador no ve pedidos

function avisar(t) {
  const a = $("#aviso"); a.textContent = t; a.classList.add("ver");
  // dentro de un diálogo abierto, el aviso tiene que vivir ahí para verse
  ($("#hoja").open ? $("#hoja") : document.body).append(a);
  clearTimeout(avisar.t); avisar.t = setTimeout(() => a.classList.remove("ver"), 3500);
}
$("#hoja").addEventListener("close", () => document.body.append($("#aviso")));

// ---------- sonido y pantalla encendida ----------
let audio;
const suena = () => audio?.state === "running";
function timbre() {
  if (!suena()) return;
  [880, 1175].forEach((f, i) => {
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * 0.18;
    o.frequency.value = f; g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.36);
  });
}
const despertar = () => { if (document.visibilityState === "visible") navigator.wakeLock?.request("screen").catch(() => {}); };
// el navegador solo deja sonar después de un toque
addEventListener("click", async () => {
  if (suena()) return;
  try { audio ??= new AudioContext(); await audio.resume(); despertar(); if (L) refrescar(); } catch { /* sin sonido */ }
});
const porAceptar = () => L.pedidos.filter((p) => p.estado === "nuevo").length;
// insiste mientras haya pedidos sin aceptar
setInterval(() => { if (L && s.miembro && s.vista === "pedidos" && porAceptar()) timbre(); }, 10000);

// ---------- datos en vivo ----------
let dejarDeEscuchar = null, enVivo = false, sinRed = false, cargando = false, otraVez = false, croquisSucio = false, ultimaCarga = 0;
async function recargar() {
  if (!L) return;
  if (cargando) { otraVez = true; return; }
  cargando = true;
  const id = L.id;
  try {
    const n = await Datos.cargar(id, s.miembro);
    if (L?.id !== id) return;
    const antes = new Set(L.pedidos.map((p) => p.id));
    const nuevos = n.pedidos.filter((p) => !antes.has(p.id) && ESTADOS[p.estado]);
    if (croquisSucio || arrastre) n.croquis = L.croquis;
    L = n; sinRed = false; ultimaCarga = Date.now();
    if (nuevos.length) {
      nuevos.forEach((p) => { p.recien = true; });
      if (s.filtro && nuevos.some((p) => p.tipo !== s.filtro)) s.filtro = ""; // un filtro no puede esconder un pedido que acaba de entrar
      timbre();
      avisar(nuevos.length > 1 ? `Entraron ${nuevos.length} pedidos` : nuevos[0].origen === "menu" ? `Menú digital: pedido #${nuevos[0].num} por aceptar` : `Orden #${nuevos[0].num} para cocina`);
    }
  } catch { sinRed = true; }
  finally { cargando = false; }
  refrescar();
  if (otraVez) { otraVez = false; recargar(); }
}
let pronto;
const recargarPronto = () => { clearTimeout(pronto); pronto = setTimeout(recargar, 150); };
// respaldo por si el aviso en vivo se corta sin decir nada
setInterval(() => { if (L && document.visibilityState === "visible" && Date.now() - ultimaCarga > (enVivo && !sinRed ? 45000 : 8000)) recargar(); }, 4000);
for (const ev of ["online", "focus"]) addEventListener(ev, recargarPronto);
addEventListener("offline", () => { sinRed = true; if (L) refrescar(); });
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { recargarPronto(); if (suena()) despertar(); } });

const ponerPedido = (p) => { const i = L.pedidos.findIndex((x) => x.id === p.id); if (i < 0) L.pedidos.unshift(p); else L.pedidos[i] = p; };

// Una acción a la vez: el botón queda ocupado y los errores se muestran en palabras.
let ocupado = false;
async function hacer(f) {
  if (ocupado) return;
  ocupado = true;
  document.activeElement?.setAttribute?.("aria-busy", "true");
  try { await f(); }
  catch (e) { avisar(e.propio !== undefined ? e.message : "Algo falló. Intenta otra vez."); if (e.propio === undefined) console.error(e); if (/^PD/.test(e.code || "")) recargar(); }
  finally { ocupado = false; document.querySelectorAll("[aria-busy]").forEach((x) => x.removeAttribute("aria-busy")); }
}
const guardarNegocio = (d) => hacer(async () => { Object.assign(L, await Datos.guardarNegocio(L.id, d)); pintar(); });
let esperaCroquis;
function guardarCroquis() {
  croquisSucio = true; clearTimeout(esperaCroquis);
  const id = L.id, croquis = L.croquis;
  esperaCroquis = setTimeout(async () => {
    try { await Datos.guardarNegocio(id, { croquis }); if (L?.croquis === croquis) croquisSucio = false; }
    catch (e) { avisar("El croquis no se guardó: " + e.message); if (L?.id === id) guardarCroquis(); }
  }, 700);
}

// ---------- notificaciones ----------
// Avisan de un pedido nuevo aunque el panel no esté a la vista. Son por dispositivo: cada uno las activa o no.
let avisos = { clave: null, activos: false };
async function activarAvisos() {
  const s_ = await Avisos.suscripcion(avisos.clave);
  await Datos.avisarLocal(s.miembro && L ? L.id : null, s_);
  avisos.activos = true; guardado("panel_avisos", "si");
}
async function prepararAvisos() {
  if (!(s.miembro || s.admin) || !Avisos.puede) return;
  avisos = { clave: await Datos.claveAvisos().catch(() => null), activos: false };
  if (avisos.clave && Avisos.permiso() === "granted" && guardado("panel_avisos") === "si") await activarAvisos().catch((e) => console.warn("Sin notificaciones:", e));
  if (s.etapa === "admin") pintar(); else if (L) refrescar();
}
async function quitarAvisos() {
  const e = await Avisos.actual().catch(() => null);
  if (e) await Datos.noAvisar(e);
  avisos.activos = false;
}
const ofrecerAvisos = () => avisos.clave && !avisos.activos && Avisos.permiso() !== "denied" && guardado("panel_avisos") !== "no";
const bloqueAvisos = () => {
  const nota = Avisos.faltaInstalar() ? "En iPhone o iPad: toca Compartir, luego Agregar a inicio, y abre el panel desde ese ícono."
    : !avisos.clave ? "Este navegador no las permite. Prueba con Chrome."
    : Avisos.permiso() === "denied" ? "Están bloqueadas. Permítelas en los ajustes de este sitio en el navegador."
    : `Te llega un aviso cuando ${[s.miembro && "entra un pedido", s.admin && "se registra un negocio"].filter(Boolean).join(" o ")}, aunque el panel no esté a la vista.`;
  return `<div class="bloque"><h3>Notificaciones</h3><label class="fila"><div>Avisarme en este dispositivo<small>${nota}</small></div><input type="checkbox" class="sw" data-a="avisos" ${avisos.activos ? "checked" : ""} ${avisos.clave && Avisos.permiso() !== "denied" ? "" : "disabled"}></label></div>`;
};

// ---------- entrar y salir ----------
async function abrirLocal(id, miembro) {
  dejarDeEscuchar?.(); enVivo = false; croquisSucio = false;
  s.miembro = miembro;
  L = await Datos.cargar(id, miembro); ultimaCarga = Date.now(); sinRed = false;
  Object.assign(s, { etapa: "local", filtro: "", cat: "", pieza: "", revisar: false, orden: ordenVacia() });
  if (!vistas_().includes(s.vista)) s.vista = vistas_()[0];
  if (miembro && L.estado === "pendiente") s.vista = "carta";
  prepararAvisos();
  dejarDeEscuchar = Datos.escuchar(id, recargarPronto, (ok) => { if (ok && !enVivo) recargarPronto(); enVivo = ok; });
  pintar();
}
function cerrarLocal() { dejarDeEscuchar?.(); dejarDeEscuchar = null; L = null; }
async function iniciar() {
  if (!Datos) { s.etapa = "sinconexion"; return pintar(); }
  try {
    const ses = await Datos.sesion();
    if (!ses) { cerrarLocal(); s.etapa = "entrar"; return pintar(); }
    s.admin = await Datos.esAdmin();
    const mio = await Datos.miNegocio();
    if (mio) return await abrirLocal(mio, true);
    cerrarLocal();
    if (s.admin) { s.lista = await Datos.negocios(); s.etapa = "admin"; prepararAvisos(); }
    else { s.etapa = "registro"; s.datos = ses.user.user_metadata || {}; }
    pintar();
  } catch (e) { console.error(e); s.etapa = "error"; pintar(); }
}

// ---------- croquis ----------
const COLS = 12, FILAS = 10;
let arrastre = null;
const ESTADO_MESA = { nuevo: "Por aceptar", listo: "Lista", preparando: "En cocina", entregado: "Comiendo", libre: "Libre" };
const mesas = () => L.croquis.filter((i) => i.clase === "mesa");
const pedidosMesa = (m) => L.pedidos.filter((p) => p.mesa === String(m) && !["rechazado", "cancelado"].includes(p.estado) && !p.mesa_libre);
const estadoMesa = (m) => { const e = pedidosMesa(m).map((p) => p.estado); return ["nuevo", "listo", "preparando", "entregado"].find((x) => e.includes(x)) || "libre"; };
const caja = (i) => `left:${+i.x / COLS * 100}%;top:${+i.y / FILAS * 100}%;width:${+i.w / COLS * 100}%;height:${+i.h / FILAS * 100}%`;
// uso: "elegir" (tomar orden), "editar" (Mi local) o "ubica" (dónde está una mesa)
function croquis(uso, marcada) {
  return `<div class="croquis ${uso}">${L.croquis.map((i) => {
    const m = String(i.n), e = i.clase === "mesa" && uso !== "editar" ? estadoMesa(m) : "";
    const cls = `${i.clase === "mesa" ? "mesa" : "zona"} ${i.redonda ? "redonda" : ""} ${i.clase === "zona" && i.h > i.w ? "alta" : ""} ${e ? "e-" + e : ""} ${(uso === "editar" ? s.pieza === i.id : i.clase === "mesa" && m === marcada) ? "marcada" : ""}`;
    const dentro = i.clase === "zona" ? `<span>${esc(i.n)}</span>` : `<b>${esc(i.n)}</b>${uso === "elegir" ? `<small>${ESTADO_MESA[e]}</small>` : ""}`;
    if (uso === "editar") return `<button class="${cls}" style="${caja(i)}" data-a="pieza" data-v="${esc(i.id)}" aria-label="${esc(i.clase === "mesa" ? "Mesa " + m : i.n)}">${dentro}</button>`;
    return i.clase === "mesa" && uso === "elegir" ? `<button class="${cls}" style="${caja(i)}" data-a="oMesa" data-v="${esc(m)}">${dentro}</button>` : `<div class="${cls}" style="${caja(i)}">${dentro}</div>`;
  }).join("")}</div>`;
}
const pieza = () => L.croquis.find((i) => i.id === s.pieza);
const limite = (v, max) => Math.min(Math.max(0, v), max);
function editor() {
  const i = pieza(), paso = (k, t) => `<div class="paso"><span>${t}</span><button class="sec" data-a="medida" data-v="${k}" data-n="-1" aria-label="Menos ${t.toLowerCase()}">−</button><button class="sec" data-a="medida" data-v="${k}" data-n="1" aria-label="Más ${t.toLowerCase()}">+</button></div>`;
  return `<div class="bloque"><h3>Croquis del local</h3><p class="ayuda">Agrega tus mesas y arrástralas a su lugar. Toca una pieza para cambiarla.</p>
    ${croquis("editar")}
    <div class="herr"><button class="sec" data-a="ponerMesa">Agregar mesa</button>${["Barra", "Caja", "Cocina", "Entrada", "Baños", "Pared"].map((z) => `<button class="sec" data-a="ponerZona" data-v="${z}">${z}</button>`).join("")}</div>
    ${i ? `<div class="ajustes"><label class="campo">${i.clase === "mesa" ? "Número de mesa" : "Nombre"}<input id="piezaNombre" value="${esc(i.n)}" maxlength="14" autocomplete="off"></label>
      ${paso("w", "Ancho")}${paso("h", "Alto")}${i.clase === "mesa" ? `<button class="sec" data-a="redonda">${i.redonda ? "Hacer cuadrada" : "Hacer redonda"}</button>` : ""}<button class="sec" data-a="quitar">Quitar</button></div>` : ""}</div>`;
}
function poner(datos) {
  const choca = (x, y) => L.croquis.some((i) => x < i.x + i.w && x + datos.w > i.x && y < i.y + i.h && y + datos.h > i.y);
  let lugar = [0, 0];
  buscar: for (let y = 0; y <= FILAS - datos.h; y++) for (let x = 0; x <= COLS - datos.w; x++) if (!choca(x, y)) { lugar = [x, y]; break buscar; }
  const i = { ...datos, id: crypto.randomUUID().slice(0, 8), x: lugar[0], y: lugar[1] };
  L.croquis.push(i); s.pieza = i.id; guardarCroquis();
}

// ---------- comanda ----------
const items = (p) => p.items.map((i) => `${i.cant}× ${esc(i.nombre)}`).join(", ");
function comanda(p) {
  const [nombre, icono] = TIPOS[p.tipo], espera = mins(Datos.ahora() - p.creado);
  const falta = p.para ? Math.round((p.para - Datos.ahora()) / MIN) : 0;
  const tiempo = p.estado === "preparando"
    ? (falta < 0 ? `<span class="tarde">${-falta} min tarde</span>` : `<span>Listo en <b>${falta} min</b></span>`)
    : `<span class="${p.estado === "nuevo" && espera >= 5 ? "tarde" : ""}">Hace ${espera} min</span>`;
  // cuánto va del tiempo prometido al cliente
  const avance = p.estado === "preparando" && p.para ? `<div class="avance ${falta < 0 ? "pasado" : ""}"><i style="width:${Math.round(limite((Datos.ahora() - p.creado) / Math.max(MIN, p.para - p.creado), 1) * 100)}%"></i></div>` : "";
  const sigue = { nuevo: "Aceptar", preparando: "Está listo", listo: p.tipo === "delivery" ? "Salió a entrega" : p.tipo === "local" ? "Servido" : "Entregado" }[p.estado];
  return `<article class="comanda es-${p.estado} ${p.recien ? "llega" : ""}">
    <h3 class="tipo t-${p.tipo}">${icono}${nombre}${p.mesa ? `<button class="verMesa" data-a="verMesa" data-v="${esc(p.mesa)}" aria-label="Ver mesa ${esc(p.mesa)} en el croquis">Mesa ${esc(p.mesa)}</button>` : `<span>${esc(p.llegada)}</span>`}</h3>
    <div class="cuerpo">
      <div class="meta"><span><b>#${p.num}</b> ${esc(p.cliente)}</span>${tiempo}</div>${avance}
      <p class="origen">${p.origen === "menu" ? "Del menú digital" : "Tomada en el local"}</p>
      <ul class="items">${p.items.map((i) => `<li><b>${i.cant}×</b><span>${esc(i.nombre)}${i.detalle ? `<small>${esc(i.detalle)}</small>` : ""}</span></li>`).join("")}</ul>
      ${p.nota ? `<p class="nota">${esc(p.nota)}</p>` : ""}
      ${p.direccion ? `<p class="dir">${esc(p.direccion)}</p>` : ""}
      <div class="total"><span>${p.telefono ? `<a href="tel:${esc(p.telefono.replace(/[^\d+]/g, ""))}" style="color:inherit">Tel. ${esc(p.telefono)}</a>` : "Total"}</span><b>${money(p.total)}</b></div>
      <div class="acc"><button class="sec" data-a="rechazar" data-n="${p.id}">${p.estado === "nuevo" ? "Rechazar" : "Cancelar"}</button>
        <button class="pri" data-a="${p.estado === "nuevo" ? "aceptar" : "avanzar"}" data-n="${p.id}">${sigue}</button></div>
    </div></article>`;
}

// ---------- vistas del local ----------
const enlaceCarta = () => new URL(`../carta/?n=${L.slug}`, location.href).href;
const vistas = {
  pedidos() {
    const activos = L.pedidos.filter((p) => ESTADOS[p.estado]);
    const ver = activos.filter((p) => !s.filtro || p.tipo === s.filtro);
    const f = (k, n, i = "") => `<button class="f" data-a="filtro" data-v="${k}" aria-pressed="${s.filtro === k}">${i}<span>${n} (${k ? activos.filter((p) => p.tipo === k).length : activos.length})</span></button>`;
    return `<div class="filtros">${f("", "Todos")}${Object.entries(TIPOS).map(([k, [n, i]]) => f(k, n, i)).join("")}
        ${suena() ? "" : `<button class="sec fin" data-a="sonido">Activar el sonido</button>`}
        ${ofrecerAvisos() ? `<button class="sec ${suena() ? "fin" : ""}" data-a="avisos">Activar notificaciones</button>` : ""}</div>
      <div class="pasos">${Object.entries(ESTADOS).map(([k, n]) => `<button data-a="paso" data-v="${k}" aria-pressed="${s.paso === k}">${n} (${ver.filter((p) => p.estado === k).length})</button>`).join("")}</div>
      <div class="tablero">${Object.entries(ESTADOS).map(([k, n]) => {
        const l = ver.filter((p) => p.estado === k).sort((a, b) => a.creado - b.creado);
        const nada = { nuevo: L.abierto ? "Aquí esperan los pedidos del menú digital hasta que los aceptes." : "El local está cerrado: no entran pedidos del menú digital.", preparando: "Nada en cocina.", listo: "Nada por entregar." }[k];
        return `<section class="col ${s.paso === k ? "ver" : ""}" data-e="${k}"><h2><span>${n}</span><span>${l.length}</span></h2>${l.map(comanda).join("") || `<p class="vacio">${nada}</p>`}</section>`;
      }).join("")}</div>`;
  },
  tomar() {
    const o = s.orden, n = o.items.reduce((a, x) => a + x.cant, 0), total = money(suma(o.items));
    const cats = [...new Set(L.carta.map((p) => p.categoria))], ver = L.carta.filter((p) => !s.cat || p.categoria === s.cat);
    if (!L.carta.length) return `<div class="ancho"><h2>Tomar orden</h2><p class="vacio">Primero agrega platos en Carta.</p></div>`;
    const campo = (id, t, extra = "") => `<label class="campo">${t}<input id="o-${id}" data-o="${id}" value="${esc(o[id])}" autocomplete="off" ${extra}></label>`;
    return `<div class="toma ${s.revisar ? "revisar" : ""}">
      <section class="platos"><div class="tresTipos" role="group" aria-label="Tipo de pedido">${Object.entries(TIPOS).map(([k, [t, i]]) => `<button class="t-${k}" data-a="oTipo" data-v="${k}" aria-pressed="${o.tipo === k}">${i}${t}</button>`).join("")}</div>
        ${o.tipo === "local" && !o.mesa ? (mesas().length ? `<h2 class="paso1">Toca la mesa</h2>${croquis("elegir")}` : `<p class="vacio" style="margin-top:18px">Agrega tus mesas en Mi local para elegir quién pide.</p>`) + "</section>" : `${o.mesa && o.tipo === "local" ? `<div class="mesaSel"><h2>Mesa ${esc(o.mesa)}</h2><button class="sec" data-a="cambiarMesa">Cambiar mesa</button></div>` : ""}
        <div class="cats">${["", ...cats].map((c) => `<button data-a="cat" data-v="${esc(c)}" aria-pressed="${s.cat === c}">${esc(c || "Todo")}</button>`).join("")}</div>
        <div class="tiles">${ver.map((p) => { const c = o.items.filter((x) => x.plato === p.id).reduce((a, x) => a + x.cant, 0), hay = p.disponible && tienePrecio(p);
          return `<button data-a="agregar" data-v="${p.id}" ${hay ? "" : "disabled"}><span>${esc(p.nombre)}</span><small>${p.disponible ? precioTxt(p) : "Agotado"}</small>${c ? `<b>${c}</b>` : ""}</button>`; }).join("")}</div></section>`}
      <section class="orden"><h2 class="tipo t-${o.tipo}">${TIPOS[o.tipo][1]}${TIPOS[o.tipo][0]}<span>${o.tipo === "local" ? (o.mesa ? "Mesa " + esc(o.mesa) : "Elige la mesa") : ""}</span></h2>
        <div class="cuerpo">${o.items.length ? `<ul class="lineas">${o.items.map((x, i) => `<li><span>${esc(x.nombre)}${x.detalle ? `<small>${esc(x.detalle)}</small>` : ""}</span><button data-a="menos" data-n="${i}" aria-label="Quitar uno de ${esc(x.nombre)}">−</button><b>${x.cant}</b><button data-a="mas" data-n="${i}" aria-label="Agregar uno de ${esc(x.nombre)}">+</button></li>`).join("")}</ul>` : `<p class="vacio">Toca los platos para agregarlos.</p>`}
          <div class="campos">${o.tipo === "local" ? "" : campo("cliente", "Nombre del cliente", 'maxlength="80"') + campo("telefono", o.tipo === "delivery" ? "Teléfono" : "Teléfono (opcional)", 'inputmode="tel" maxlength="25"')}${o.tipo === "delivery" ? campo("direccion", "Dirección de entrega", 'maxlength="250"') : ""}${campo("nota", "Nota para cocina (opcional)", 'maxlength="300"')}</div>
          <div class="total"><span>${n} ${n === 1 ? "plato" : "platos"}</span><b>${total}</b></div>
          <div class="acc"><button class="sec solomovil" data-a="revisar" data-v="">Volver</button><button class="pri" data-a="enviar">Enviar a cocina</button></div></div></section>
      ${n && !s.revisar ? `<button class="barra" data-a="revisar" data-v="1"><span>Revisar orden (${n})</span><b>${total}</b></button>` : ""}</div>`;
  },
  hoy() {
    const dia = Datos.dia(Datos.ahora()), hoy = L.pedidos.filter((p) => Datos.dia(p.creado) === dia);
    const ok = hoy.filter((p) => !["rechazado", "cancelado", "nuevo"].includes(p.estado)), fin = hoy.filter((p) => !ESTADOS[p.estado]).sort((a, b) => b.creado - a.creado);
    return `<div class="ancho"><h2>${money(suma(ok.map((p) => ({ cant: 1, precio: p.total }))))} en ${ok.length} ${ok.length === 1 ? "pedido" : "pedidos"}</h2><p>Pedidos aceptados hoy.</p>
      <div class="cifras">${Object.entries(TIPOS).map(([k, [n]]) => `<div class="t-${k}"><b>${ok.filter((p) => p.tipo === k).length}</b>${n}</div>`).join("")}</div>
      <div class="bloque"><h3>Terminados</h3>${fin.map((p) => `<div class="fila"><div><b>#${p.num}</b> ${esc(p.cliente || (p.mesa ? "Mesa " + p.mesa : ""))} <span class="marca t-${p.tipo}">${TIPOS[p.tipo][0]}</span>
        <small>${reloj(p.creado)} · ${items(p)}${p.motivo ? ` · <span class="tarde">${p.estado === "cancelado" ? "Cancelado" : "Rechazado"}: ${esc(p.motivo)}</span>` : ""}</small></div><b class="${p.motivo ? "off" : ""}">${money(p.total)}</b></div>`).join("") || `<p class="vacio">Todavía no hay pedidos terminados.</p>`}</div></div>`;
  },
  carta() {
    const cats = [...new Set(L.carta.map((p) => p.categoria))];
    return `<div class="ancho"><h2>Carta</h2><p>Toca un plato para cambiarlo. Apágalo cuando se acabe y nadie podrá pedirlo.</p>
      <p><button class="pri" data-a="editarPlato" data-v="">Agregar plato</button></p>
      ${cats.map((k) => `<section class="bloque"><h3>${esc(k)}</h3>${L.carta.filter((p) => p.categoria === k).map((p) => `<div class="fila"><button class="plato ${p.disponible ? "" : "off"}" data-a="editarPlato" data-v="${p.id}">${esc(p.nombre)}${tienePrecio(p) ? "" : "<small>Sin precio: todavía no se puede pedir</small>"}</button><span>${p.disponible ? precioTxt(p) : "Agotado"}</span><input type="checkbox" class="sw" data-a="disponible" data-v="${p.id}" aria-label="${esc(p.nombre)} disponible" ${p.disponible ? "checked" : ""}></div>`).join("")}</section>`).join("")
      || `<p class="vacio">Tu carta está vacía. Agrega tu primer plato.</p>`}</div>`;
  },
  local() {
    const campo = (k, t, max, extra = "") => `<label class="campo">${t}<input name="${k}" value="${esc(L[k])}" maxlength="${max}" autocomplete="off" ${extra}></label>`;
    return `<div class="ancho"><h2>Mi local</h2><p></p>
      <div class="bloque"><h3>Cómo recibes pedidos del menú digital</h3>${Object.entries(TIPOS).map(([k, [n]]) => `<label class="fila"><div>${n}<small>${{ local: "El cliente pide desde su mesa o avisa a qué hora llega", retiro: "Pasa a retirar al local", delivery: "Escribe su dirección de entrega" }[k]}</small></div><input type="checkbox" class="sw" data-a="forma" data-v="${k}" ${L.formas.includes(k) ? "checked" : ""}></label>`).join("")}</div>
      ${s.miembro ? bloqueAvisos() : ""}
      ${editor()}
      <div class="bloque"><h3>Enlace de tu carta</h3>${["pendiente", "rechazado"].includes(L.estado) ? `<p style="padding-bottom:14px">Funcionará cuando tu local esté activado.</p>` : ""}<div class="fila"><div><a class="enlace" style="color:inherit" href="${esc(enlaceCarta())}" target="_blank" rel="noopener">${esc(enlaceCarta())}</a></div><button class="sec" data-a="copiar">Copiar</button></div>
        <div class="fila"><div>Enlace por mesa<small>Agrega <b>&amp;mesa=4</b> al final y el pedido llega con esa mesa. Es lo que llevará cada QR.</small></div></div></div>
      <div class="bloque"><h3>Datos del local</h3><form id="datosLocal" style="display:grid;gap:14px;padding-bottom:16px">
        ${campo("nombre", "Nombre", 60, "required")}${campo("categoria", "Tipo de comida", 60, 'placeholder="Sushi y ramen"')}${campo("whatsapp", "WhatsApp", 25, 'inputmode="tel" required')}${campo("direccion", "Dirección", 200)}
        <label class="campo">Color de la carta<input type="color" name="color" value="${esc(L.color)}"></label>
        <label class="campo">Tiempo normal de preparación (minutos)<input type="number" name="demora" min="5" max="180" value="${L.demora}" required></label>
        <button class="pri">Guardar datos</button></form></div>
      <div class="bloque"><h3>Dos dispositivos a la vez</h3><p style="padding-bottom:14px">Entra con el mismo correo y clave en cada uno. Deja una tablet en Pedidos y usa un celular en Tomar orden. Cada uno recuerda su pantalla.</p></div>
      ${s.admin ? `<button class="sec" data-a="verAdmin">Ver todos los locales</button> ` : ""}<button class="sec" data-a="salir">Cerrar sesión</button></div>`;
  },
};

// ---------- opciones de un plato ----------
const precioCon = (p, op) => p.opciones.reduce((v, o, i) => o.valores[op[i]]?.precio ?? v, p.precio);
function preciosDe(p) { // todos los precios posibles, sin combinar grupos que no cambian el precio
  let base = [p.precio];
  p.opciones.forEach((o) => { base = [...new Set(o.valores.flatMap((v) => (v.precio == null ? base : [v.precio])))]; });
  return base;
}
const tienePrecio = (p) => preciosDe(p).every((x) => x != null);
const precioTxt = (p) => { const v = preciosDe(p); return !tienePrecio(p) ? "Sin precio" : v.length > 1 ? "Desde " + money(Math.min(...v)) : money(v[0]); };
// En el editor se escriben así, una por línea →  Tamaño: Medio, Entero = 9.25
const opcionesATexto = (ops) => ops.map((o) => `${o.nombre}: ${o.valores.map((v) => v.n + (v.precio != null ? ` = ${v.precio}` : "")).join(", ")}`).join("\n");
function textoAOpciones(t) {
  return t.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const [, nombre, resto] = l.match(/^([^:]+):(.+)$/) || [];
    const valores = (resto || "").split(",").map((v) => v.trim()).filter(Boolean).map((v) => {
      const [n, precio] = v.split("=").map((x) => x.trim());
      if (precio === undefined) return { n };
      if (!n || !/^\$?\d+(\.\d{1,2})?$/.test(precio)) throw new Error(`Revisa el precio en “${v}”. Escríbelo así: Entero = 9.25`);
      return { n, precio: Number(precio.replace("$", "")) };
    });
    if (!nombre || !valores.length) throw new Error(`Revisa la línea “${l}”. Escríbela así: Tamaño: Medio, Entero`);
    return { nombre: nombre.trim(), valores };
  });
}

// ---------- pantallas sin local abierto ----------
function entrada() {
  const r = s.registro;
  return `<div class="entrada"><section class="izq"><img class="firma" src="../icons/siganomas-claro.svg" alt="Siganomás">
      <div><h1>${r ? "Tu local recibe pedidos directo" : "Siga nomás, ya llegan tus pedidos"}</h1><p>${r ? "Sin comisión por pedido. El dinero va directo a ti." : "Acéptalos y toma órdenes desde tu celular o tablet."}</p></div>
      <svg class="puerta" viewBox="70 40 230 280" aria-hidden="true"><path d="M70 320V110a70 70 0 0 1 70-70h90a70 70 0 0 1 70 70v210z" fill="#17301f"/><path d="M70 320V110a70 70 0 0 1 70-70l65 50a34 34 0 0 1 14 28v202z" fill="#ffc629"/><circle cx="190" cy="215" r="11" fill="#0b7a3b"/></svg></section>
    <section class="der"><div class="cual"><button data-a="alternar" aria-pressed="${!r}" ${r ? "" : "disabled"}>Ya tengo cuenta</button><button data-a="alternar" aria-pressed="${r}" ${r ? "disabled" : ""}>Registrar mi local</button></div>
      <h2>${r ? "Registra tu local" : "Entra a tu local"}</h2><form id="${r ? "crear" : "entrar"}">
      ${r ? `<label class="campo">Nombre del local<input name="nombre" required maxlength="60" autocomplete="organization"></label><label class="campo">WhatsApp del local<input name="whatsapp" required inputmode="tel" maxlength="25" autocomplete="tel" placeholder="09…"></label>` : ""}
      <label class="campo">Correo<input name="correo" type="email" required autocomplete="username"></label>
      <label class="campo">Clave<input name="clave" type="password" required ${r ? 'minlength="8" autocomplete="new-password"' : 'autocomplete="current-password"'}>${r ? "<small>Al menos 8 caracteres</small>" : ""}</label>
      <button class="pri">${r ? "Registrar" : "Entrar"}</button></form></section></div>`;
}
const pantalla = (t, p, extra = "") => `<div class="tope"><img src="../icons/siganomas-claro.svg" alt="Siganomás"></div><main class="angosto"><h2 style="font-size:32px;margin:40px 0 8px">${t}</h2><p style="margin-bottom:18px">${p}</p>${extra}</main>`;
const otras = {
  cargando: () => pantalla("Abriendo…", ""),
  sinconexion: () => pantalla("Falta conectar el sistema", "La dirección y la clave pública de Supabase van en js/config.js."),
  error: () => pantalla("No pudimos abrir tu local", "Revisa tu internet e intenta otra vez.", `<button class="pri" data-a="reintentar">Intentar otra vez</button>`),
  entrar: entrada,
  confirmar: () => pantalla("Revisa tu correo", "Te enviamos un enlace para confirmar tu cuenta. Después vuelve aquí y entra.", `<button class="sec" data-a="alternar">Entrar</button>`),
  registro: () => pantalla("Registra tu local", "Es lo último para terminar tu cuenta.", `<form id="registrar"><label class="campo">Nombre del local<input name="nombre" required maxlength="60" value="${esc(s.datos.nombre)}"></label><label class="campo">WhatsApp del local<input name="whatsapp" required inputmode="tel" maxlength="25" value="${esc(s.datos.whatsapp)}"></label><button class="pri">Registrar</button></form><p style="margin-top:18px"><button class="sec" data-a="salir">Cerrar sesión</button></p>`),
  admin: () => `<div class="tope"><img src="../icons/siganomas-claro.svg" alt="Siganomás"></div><main><div class="ancho"><h2>Locales</h2><p>Activa un local cuando esté listo para recibir pedidos. Puedes preparar su carta y su croquis; sus pedidos solo los ve el local.</p>
    <div class="bloque">${s.lista.map((n) => `<div class="fila negocio"><div>${esc(n.nombre)} <span class="marca estado-${n.estado}">${ESTADO_LOCAL[n.estado]}</span><small>${esc(n.whatsapp)} · registrado el ${new Date(n.creado).toLocaleDateString("es-EC")}</small></div>
      ${n.estado === "pendiente" ? `<button class="sec" data-a="estadoLocal" data-v="${n.id}" data-n="rechazado">Rechazar</button>` : ""}<button class="sec" data-a="preparar" data-v="${n.id}">Preparar</button><button class="${n.estado === "activo" ? "sec" : "pri"}" data-a="estadoLocal" data-v="${n.id}" data-n="${n.estado === "activo" ? "pausado" : "activo"}">${n.estado === "activo" ? "Pausar" : "Activar"}</button></div>`).join("") || `<p class="vacio">Todavía no se registra ningún local.</p>`}</div>
    ${bloqueAvisos()}
    <button class="sec" data-a="reintentar">Actualizar</button> <button class="sec" data-a="salir">Cerrar sesión</button></div></main>`,
};

const cinta = () => (sinRed ? `<div class="cinta mal" role="alert">Sin conexión: los pedidos nuevos no están entrando. Revisa el internet.</div>`
  : !s.miembro ? `<div class="cinta">Estás preparando este local como administrador. <button class="enlaceBtn" data-a="verAdmin">Volver a la lista</button></div>`
  : L.estado === "pendiente" ? `<div class="cinta">Tu local está en revisión. Mientras tanto, arma tu carta y tus mesas.</div>`
  : L.estado === "rechazado" ? `<div class="cinta">Tu registro no fue aprobado, así que este local no recibe pedidos. Escríbenos si crees que es un error.</div>`
  : L.estado === "pausado" ? `<div class="cinta">Tu local está pausado y no recibe pedidos. Escríbenos para activarlo.</div>` : "");
function pintar() {
  if (s.etapa !== "local") { $("#app").innerHTML = otras[s.etapa](); return; }
  const n = s.miembro ? porAceptar() : 0;
  document.title = (n ? `(${n}) ` : "") + L.nombre;
  $("#app").innerHTML = `${cinta()}<div class="marco">
    <header><div class="quien"><span class="inicial" style="--c:${esc(L.color)}">${esc(L.nombre[0].toUpperCase())}</span><h1>${esc(L.nombre)}</h1></div>
      <button class="abierto ${L.abierto ? "" : "no"}" data-a="abrir" aria-pressed="${L.abierto}"><i></i>${L.abierto ? "Abierto" : "Cerrado"}</button>
      <nav>${vistas_().map((k) => `<button data-a="vista" data-v="${k}" ${s.vista === k ? 'aria-current="page"' : ""}>${ICONOS[k]}<span>${VISTAS[k]}</span>${k === "pedidos" && n ? `<b aria-label="${n} por aceptar">${n}</b>` : ""}</button>`).join("")}</nav>
      <img class="firma" src="../icons/siganomas-claro.svg" alt="Siganomás"></header>
    <main>${vistas[s.vista]()}</main></div>`;
  L.pedidos.forEach((p) => delete p.recien);
}
// Redibuja por un cambio que llegó de fuera, sin borrar lo que se está escribiendo ni mover la página.
// Tampoco redibuja en medio de un toque: el botón desaparecería bajo el dedo y el toque se perdería.
let tocando = false;
addEventListener("pointerdown", () => { tocando = true; }, true);
for (const ev of ["pointerup", "pointercancel"]) addEventListener(ev, () => setTimeout(() => { tocando = false; if (refrescar.falta && L) { refrescar.falta = false; refrescar(); } }, 80), true);
function refrescar() {
  if (s.etapa !== "local") return;
  if (arrastre || tocando) { refrescar.falta = true; return; }
  const act = document.activeElement;
  if (act?.closest?.("#app") && /^(INPUT|TEXTAREA)$/.test(act.tagName) && act.type !== "checkbox") { refrescar.falta = true; return; }
  if (s.vista === "local" && $("#datosLocal")?.dataset.sucio) return;
  redibujar();
}
document.addEventListener("focusout", () => setTimeout(() => { if (refrescar.falta && L) { refrescar.falta = false; refrescar(); } }, 200));
function redibujar() {
  const y = scrollY, x = $(".cats")?.scrollLeft || 0, act = document.activeElement?.closest?.("#app [data-a]")?.dataset;
  pintar();
  if ($(".cats")) $(".cats").scrollLeft = x;
  scrollTo(0, y);
  if (act && !$("#hoja").open) [...document.querySelectorAll(`#app [data-a="${act.a}"]`)].find((e) => e.dataset.v === act.v && e.dataset.n === act.n)?.focus({ preventScroll: true });
}

function hoja(html) { $("#hoja").innerHTML = html; if (!$("#hoja").open) $("#hoja").showModal(); }
const pedido = (id) => L.pedidos.find((p) => p.id === id);
function sumar(p, op) {
  const it = s.orden.items, clave = JSON.stringify(op), ya = it.find((x) => x.plato === p.id && JSON.stringify(x.op) === clave);
  if (ya) ya.cant++;
  else it.push({ plato: p.id, op, cant: 1, nombre: p.nombre, detalle: p.opciones.map((o, i) => o.valores[op[i]].n).join(", "), precio: precioCon(p, op) });
}
// si la carta cambió mientras se tomaba la orden, usa los precios nuevos y quita lo que ya no existe
function repasarOrden() {
  s.orden.items = s.orden.items.filter((x) => {
    const p = L.carta.find((c) => c.id === x.plato);
    if (!p || !p.disponible || p.opciones.some((o, i) => !o.valores[x.op[i]])) return false;
    x.precio = precioCon(p, x.op); return x.precio != null;
  });
}

const cerrar = () => $("#hoja").close();
const mover = (id, a, m, motivo) => hacer(async () => { const p = await Datos.mover(pedido(id), a, m, motivo); ponerPedido(p); if ($("#hoja").open) cerrar(); redibujar(); avisar({ preparando: `#${p.num} pasó a cocina`, listo: `#${p.num} está listo`, entregado: `#${p.num} terminado, queda en Hoy`, rechazado: `#${p.num} rechazado`, cancelado: `#${p.num} cancelado` }[a]); });
// las que devuelven true ya redibujan por su cuenta
const acciones = {
  vista: (d) => { s.vista = d.v; s.revisar = false; guardado("panel_vista", d.v); if (d.v === "tomar") repasarOrden(); scrollTo(0, 0); },
  filtro: (d) => { s.filtro = d.v; },
  paso: (d) => { s.paso = d.v; },
  sonido: () => { setTimeout(timbre, 200); },
  avisos: () => {
    hacer(async () => {
      if (avisos.activos) { await quitarAvisos(); guardado("panel_avisos", "no"); }
      else if (!(await Avisos.pedir())) avisar("El navegador no dio permiso para notificaciones.");
      else {
        try { await activarAvisos(); avisar("Listo: este dispositivo te avisa de cada pedido nuevo"); }
        catch (e) { console.warn(e); avisar("No se pudieron activar las notificaciones en este dispositivo."); }
      }
    }).then(redibujar);
    return true;
  },
  alternar: () => { s.registro = s.etapa === "entrar" && !s.registro; s.etapa = "entrar"; },
  reintentar: () => { iniciar(); return true; },
  salir: () => { hacer(async () => { await quitarAvisos().catch(() => {}); await Datos.salir(); cerrarLocal(); s.etapa = "entrar"; pintar(); }); return true; },
  verAdmin: () => { hacer(async () => { s.lista = await Datos.negocios(); cerrarLocal(); s.etapa = "admin"; pintar(); scrollTo(0, 0); }); return true; },
  preparar: (d) => { hacer(async () => { const mio = await Datos.miNegocio(); await abrirLocal(d.v, mio === d.v); scrollTo(0, 0); }); return true; },
  estadoLocal: (d) => { hacer(async () => { const n = await Datos.cambiarEstado(d.v, d.n); s.lista = s.lista.map((x) => (x.id === n.id ? n : x)); pintar(); avisar(`${n.nombre}: ${ESTADO_LOCAL[n.estado].toLowerCase()}`); }); return true; },
  abrir: () => { const a = !L.abierto; guardarNegocio({ abierto: a }).then(() => { if (L?.abierto === a) avisar(a ? "Local abierto: recibes pedidos" : "Local cerrado: el menú digital no recibe pedidos"); }); return true; },
  forma: (d) => { guardarNegocio({ formas: L.formas.includes(d.v) ? L.formas.filter((x) => x !== d.v) : [...L.formas, d.v] }).then(redibujar); return true; },
  copiar: () => { navigator.clipboard.writeText(enlaceCarta()).then(() => avisar("Enlace copiado"), () => avisar("No se pudo copiar. Mantén presionado el enlace.")); },
  // tomar orden
  oTipo: (d) => { s.orden.tipo = d.v; },
  oMesa(d) {
    const ps = pedidosMesa(d.v), abiertos = ps.some((p) => p.estado !== "entregado");
    if (!ps.length) { s.orden.mesa = d.v; return; }
    hoja(`<h2 id="hojaTitulo">Mesa ${esc(d.v)}: ${ESTADO_MESA[estadoMesa(d.v)].toLowerCase()}</h2>
      ${ps.map((p) => `<div class="fila"><div><b>#${p.num}</b> ${ESTADO_MESA[p.estado]}<small>${items(p)}</small></div><b>${money(p.total)}</b></div>`).join("")}
      <div class="fila"><div>Total de la mesa</div><b class="grande">${money(suma(ps.map((p) => ({ cant: 1, precio: p.total }))))}</b></div>
      <div class="pila"><button class="pri" data-a="mesaTomar" data-v="${esc(d.v)}">Agregar otra orden</button>${abiertos ? "" : `<button class="sec" data-a="liberar" data-v="${esc(d.v)}">Ya se fueron: liberar mesa</button>`}<button class="sec" data-a="cerrar">Volver</button></div>`);
  },
  mesaTomar: (d) => { s.orden.mesa = d.v; cerrar(); },
  cambiarMesa: () => { s.orden.mesa = ""; },
  liberar: (d) => { hacer(async () => { await Datos.liberarMesa(L.id, d.v); pedidosMesa(d.v).forEach((p) => { p.mesa_libre = true; }); cerrar(); redibujar(); avisar(`Mesa ${d.v} quedó libre`); }); return true; },
  verMesa: (d) => hoja(`<h2 id="hojaTitulo">Mesa ${esc(d.v)}</h2><p>Está marcada en el croquis.</p>${croquis("ubica", d.v)}<div class="pila"><button class="sec" data-a="cerrar">Volver</button></div>`),
  cat: (d) => { s.cat = d.v; },
  revisar: (d) => { s.revisar = !!d.v; scrollTo(0, 0); },
  mas: (d) => { s.orden.items[d.n].cant++; },
  menos: (d) => { const it = s.orden.items; if (!--it[d.n].cant) it.splice(d.n, 1); },
  agregar(d) {
    const p = L.carta.find((x) => x.id === d.v);
    if (!p.opciones.length) return sumar(p, []);
    hoja(`<form id="opciones" data-p="${p.id}"><h2 id="hojaTitulo">${esc(p.nombre)}</h2>${p.opciones.map((o, i) => `<fieldset class="eleg" style="margin:0"><legend>${esc(o.nombre)}</legend>${o.valores.map((v, j) => `<label><input type="radio" name="op${i}" value="${j}" required><span>${esc(v.n)}${v.precio != null ? ` ${money(v.precio)}` : ""}</span></label>`).join("")}</fieldset>`).join("")}
      <div class="acc"><button type="button" class="sec" data-a="cerrar">Volver</button><button class="pri">Agregar</button></div></form>`);
  },
  enviar() {
    const o = s.orden;
    const falta = !o.items.length ? "Agrega al menos un plato." : o.tipo === "local" && !o.mesa ? "Elige la mesa." : o.tipo !== "local" && !o.cliente.trim() ? "Escribe el nombre del cliente."
      : o.tipo === "delivery" && !(o.telefono.trim() && o.direccion.trim()) ? "Escribe el teléfono y la dirección." : "";
    if (falta) return avisar(falta);
    hacer(async () => {
      const datos = { tipo: o.tipo, nota: o.nota.trim(), items: o.items.map(({ plato, cant, op }) => ({ plato, cant, op })),
        ...(o.tipo === "local" ? { mesa: o.mesa } : { cliente: o.cliente.trim(), telefono: o.telefono.trim() }), ...(o.tipo === "delivery" ? { direccion: o.direccion.trim() } : {}) };
      try {
        const p = await Datos.tomarOrden(o.id, L.id, datos, suma(o.items));
        ponerPedido(p); s.orden = ordenVacia(o.tipo); s.revisar = false; s.paso = "preparando"; pintar(); scrollTo(0, 0);
        avisar(`Orden #${p.num} enviada a cocina`);
      } catch (e) {
        if (e.code === "PD001") { o.id = crypto.randomUUID(); throw Object.assign(new Error("Esta orden ya se había enviado antes de tus cambios. Mírala en Pedidos antes de enviar otra."), { code: e.code, propio: true }); }
        if (e.code === "PD002") { await recargar(); repasarOrden(); redibujar(); }
        throw e;
      }
    });
    return true;
  },
  // pedidos
  aceptar(d) {
    const p = pedido(d.n), t = [...new Set([15, 20, 30, 45, L.demora])].sort((a, b) => a - b);
    hoja(`<h2 id="hojaTitulo">¿En cuánto tiempo está listo?</h2><p>Pedido #${p.num}, ${TIPOS[p.tipo][0].toLowerCase()}. El cliente verá la hora.</p>
      <div class="ops">${t.map((m) => `<button class="${m === L.demora ? "pri" : "sec"}" data-a="confirmar" data-n="${p.id}" data-v="${m}">${m} min</button>`).join("")}</div><button class="sec" data-a="cerrar">Volver</button>`);
  },
  confirmar: (d) => { mover(d.n, "preparando", +d.v); return true; },
  rechazar(d) {
    const nuevo = pedido(d.n).estado === "nuevo";
    hoja(`<h2 id="hojaTitulo">${nuevo ? "¿Por qué lo rechazas?" : "¿Por qué se cancela?"}</h2><p>${pedido(d.n).origen === "menu" ? "El cliente verá este motivo." : "Queda anotado en Hoy."}</p>
      <div class="ops">${(nuevo ? ["Se acabó un plato", "Cocina llena", "Fuera de zona", "Ya cerramos"] : ["Error al tomarla", "Se acabó un plato", "El cliente canceló", "Otro motivo"]).map((m) => `<button class="sec" data-a="negar" data-n="${d.n}" data-v="${m}">${m}</button>`).join("")}</div><button class="sec" data-a="cerrar">Volver</button>`);
  },
  negar: (d) => { mover(d.n, pedido(d.n).estado === "nuevo" ? "rechazado" : "cancelado", null, d.v); return true; },
  avanzar: (d) => { mover(d.n, pedido(d.n).estado === "preparando" ? "listo" : "entregado"); return true; },
  // carta
  disponible: (d) => { hacer(async () => { const p = L.carta.find((x) => x.id === d.v); Object.assign(p, await Datos.guardarPlato(L.id, p.id, { disponible: !p.disponible })); }).then(redibujar); return true; },
  editarPlato(d) {
    const p = L.carta.find((x) => x.id === d.v), v = p || { nombre: "", categoria: L.carta.at(-1)?.categoria || "", descripcion: "", precio: null, opciones: [] };
    hoja(`<form id="plato" data-p="${p ? p.id : ""}"><h2 id="hojaTitulo">${p ? "Cambiar plato" : "Agregar plato"}</h2>
      <label class="campo">Nombre<input name="nombre" required maxlength="80" value="${esc(v.nombre)}" autocomplete="off"></label>
      <div class="dos"><label class="campo">Sección<input name="categoria" required maxlength="60" value="${esc(v.categoria)}" list="secciones" autocomplete="off"></label><label class="campo">Precio<input name="precio" type="number" inputmode="decimal" min="0" max="9999" step="0.01" value="${v.precio ?? ""}"></label></div>
      <datalist id="secciones">${[...new Set(L.carta.map((x) => x.categoria))].map((c) => `<option value="${esc(c)}">`).join("")}</datalist>
      <label class="campo">Descripción (opcional)<textarea name="descripcion" rows="2" maxlength="400">${esc(v.descripcion)}</textarea></label>
      <label class="campo">Lo que el cliente elige (opcional)<textarea name="opciones" rows="2" placeholder="Tamaño: Medio = 5, Entero = 9.25">${esc(opcionesATexto(v.opciones))}</textarea><small>Una por línea. El precio va solo si cambia.</small></label>
      <div class="acc">${p ? `<button type="button" class="sec" data-a="borrarPlato" data-v="${p.id}">Eliminar</button>` : `<button type="button" class="sec" data-a="cerrar">Volver</button>`}<button class="pri">Guardar</button></div></form>`);
  },
  borrarPlato(d) {
    const p = L.carta.find((x) => x.id === d.v);
    hoja(`<h2 id="hojaTitulo">¿Eliminar ${esc(p.nombre)}?</h2><p>No se puede deshacer. Si solo se acabó por hoy, mejor apágalo.</p><div class="acc"><button class="sec" data-a="cerrar">Volver</button><button class="pri peligro" data-a="borrarSi" data-v="${p.id}">Eliminar</button></div>`);
  },
  borrarSi: (d) => { hacer(async () => { await Datos.borrarPlato(d.v); L.carta = L.carta.filter((x) => x.id !== d.v); cerrar(); redibujar(); }); return true; },
  // croquis
  pieza: (d) => { s.pieza = d.v; },
  ponerMesa: () => poner({ clase: "mesa", n: Math.max(0, ...mesas().map((i) => +i.n || 0)) + 1, w: 2, h: 2, redonda: false }),
  ponerZona: (d) => poner({ clase: "zona", n: d.v, w: 3, h: 1 }),
  medida(d) { const i = pieza(), k = d.v, min = i.clase === "mesa" ? 2 : 1, tope = k === "w" ? COLS - i.x : FILAS - i.y; i[k] = Math.max(min, Math.min(tope, i[k] + +d.n)); guardarCroquis(); },
  redonda: () => { const i = pieza(); i.redonda = !i.redonda; guardarCroquis(); },
  quitar() {
    const i = pieza();
    if (i.clase === "mesa" && pedidosMesa(i.n).length) return avisar("Esa mesa tiene un pedido. Libérala antes de quitarla.");
    L.croquis = L.croquis.filter((x) => x !== i); s.pieza = ""; guardarCroquis();
  },
  cerrar,
};

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-a]");
  if (!b || arrastre) return;
  if (ocupado && b.type === "checkbox") { e.preventDefault(); return; }
  if (acciones[b.dataset.a](b.dataset) === true) return;
  if (b.closest("#hoja") && !["mesaTomar", "cerrar"].includes(b.dataset.a)) return;
  const arriba = ["vista", "revisar", "alternar"].includes(b.dataset.a);
  redibujar(); if (arriba) scrollTo(0, 0);
});
const formularios = {
  entrar: async (d) => { await Datos.entrar(d.correo.trim(), d.clave); await iniciar(); },
  crear: async (d) => {
    const ses = await Datos.crearCuenta(d.correo.trim(), d.clave, { nombre: d.nombre.trim(), whatsapp: d.whatsapp.trim() });
    if (!ses) { s.etapa = "confirmar"; return pintar(); }
    s.registro = false;
    try { await Datos.registrar(d.nombre, d.whatsapp); } catch (e) { await iniciar(); throw e; }
    await iniciar();
  },
  registrar: async (d) => { await Datos.registrar(d.nombre, d.whatsapp); await iniciar(); },
  datosLocal: async (d, f) => { delete f.dataset.sucio; try { Object.assign(L, await Datos.guardarNegocio(L.id, { ...d, demora: +d.demora })); } catch (e) { f.dataset.sucio = 1; throw e; } document.activeElement?.blur(); redibujar(); avisar("Datos guardados"); },
  opciones: async (d, f) => { sumar(L.carta.find((x) => x.id === f.dataset.p), Object.values(d).map(Number)); cerrar(); redibujar(); },
  plato: async (d, f) => {
    let opciones;
    try { opciones = textoAOpciones(d.opciones); } catch (e) { return avisar(e.message); }
    const id = f.dataset.p, orden = Math.max(0, ...L.carta.map((x) => x.orden)) + 1;
    const p = await Datos.guardarPlato(L.id, id, { nombre: d.nombre.trim(), categoria: d.categoria.trim(), descripcion: d.descripcion.trim(), precio: d.precio === "" ? null : +d.precio, opciones, ...(id ? {} : { orden }) });
    if (id) L.carta = L.carta.map((x) => (x.id === id ? p : x)); else L.carta.push(p);
    cerrar(); redibujar(); avisar(`${p.nombre} guardado`);
  },
};
document.addEventListener("submit", (e) => { e.preventDefault(); const f = e.target; hacer(() => formularios[f.id](Object.fromEntries(new FormData(f)), f)); });
document.addEventListener("input", (e) => { const k = e.target.dataset.o; if (k) s.orden[k] = e.target.value; const f = e.target.closest("#datosLocal"); if (f) f.dataset.sucio = 1; });
document.addEventListener("change", (e) => {
  if (e.target.id !== "piezaNombre") return;
  const i = pieza(), v = e.target.value.trim();
  if (!i || v === String(i.n)) return;
  const usado = i.clase === "mesa" && mesas().some((x) => x !== i && String(x.n) === v);
  const conPedido = i.clase === "mesa" && pedidosMesa(i.n).length;
  if (!v || usado || conPedido) { e.target.value = i.n; return avisar(conPedido ? "Esa mesa tiene un pedido. Libérala antes de cambiar su número." : usado ? `Ya hay una mesa ${v}.` : "Escribe un nombre."); }
  i.n = v; guardarCroquis();
  const b = [...document.querySelectorAll(".croquis.editar button")].find((x) => x.dataset.v === i.id); if (b) b.firstElementChild.textContent = v;
});

// ---------- mover piezas del croquis: dedo, ratón o flechas ----------
document.addEventListener("pointerdown", (e) => {
  const b = e.target.closest(".croquis.editar button"); if (!b) return;
  const i = L.croquis.find((x) => x.id === b.dataset.v), r = b.parentNode.getBoundingClientRect();
  arrastre = { b, i, r, x: e.clientX, y: e.clientY, x0: i.x, y0: i.y }; b.setPointerCapture(e.pointerId);
});
document.addEventListener("pointermove", (e) => {
  if (!arrastre) return;
  const { b, i, r, x, y, x0, y0 } = arrastre;
  i.x = limite(x0 + Math.round((e.clientX - x) / r.width * COLS), COLS - i.w);
  i.y = limite(y0 + Math.round((e.clientY - y) / r.height * FILAS), FILAS - i.h);
  b.style.cssText = caja(i);
});
for (const ev of ["pointerup", "pointercancel"]) document.addEventListener(ev, () => {
  if (!arrastre) return;
  const { i, x0, y0 } = arrastre; arrastre = null;
  if (i.x !== x0 || i.y !== y0) guardarCroquis();
});
document.addEventListener("keydown", (e) => {
  const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], b = e.target.closest?.(".croquis.editar button");
  if (!m || !b) return;
  e.preventDefault(); const i = L.croquis.find((x) => x.id === b.dataset.v);
  i.x = limite(i.x + m[0], COLS - i.w); i.y = limite(i.y + m[1], FILAS - i.h); b.style.cssText = caja(i); guardarCroquis();
});

pintar(); iniciar();
Datos?.alCambiarSesion(() => { if (L) { cerrarLocal(); s.etapa = "entrar"; pintar(); } });
// actualiza los minutos de espera
setInterval(() => { if (L && s.vista === "pedidos" && !$("#hoja").open) refrescar(); }, 30000);
}
