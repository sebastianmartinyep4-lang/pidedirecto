// Comprueba las reglas de la base: quién ve qué y qué pedidos se aceptan.
// Crea cuentas y pedidos falsos: úsalo SOLO con un Supabase local o de prueba, nunca con el de los clientes.
//   SB_URL=... SB_CLAVE=<clave pública> SB_SQL='psql ...' node supabase/pruebas/permisos.mjs
// SB_SQL es un comando que recibe SQL por la entrada, para nombrar al administrador.
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";

const { SB_URL, SB_CLAVE, SB_SQL } = process.env;
const pedir = async (metodo, ruta, cuerpo, token = SB_CLAVE) => {
  const r = await fetch(SB_URL + ruta, { method: metodo, headers: { apikey: SB_CLAVE, authorization: `Bearer ${token}`, "content-type": "application/json", prefer: "return=representation" }, body: cuerpo && JSON.stringify(cuerpo) });
  const t = await r.text();
  return { ok: r.ok, datos: t ? JSON.parse(t) : null };
};
const rpc = (f, d, t) => pedir("POST", "/rest/v1/rpc/" + f, d, t);
const bien = async (p) => { const r = await p; assert(r.ok, JSON.stringify(r.datos)); return r.datos; };
const mal = async (p, texto) => { const r = await p; assert(!r.ok, "debía fallar: " + JSON.stringify(r.datos)); if (texto) assert.match(r.datos.message, texto); return r.datos; };
let n = 0;
const prueba = async (nombre, f) => { await f(); n++; console.log("✓", nombre); };
const marca = Date.now().toString(36);
const cuenta = async (q) => { const d = await bien(pedir("POST", "/auth/v1/signup", { email: `${q}-${marca}@example.com`, password: "clave-de-prueba" })); return { id: d.user.id, t: d.access_token }; };

const [ana, beto, admin, nadie] = await Promise.all(["ana", "beto", "admin", "nadie"].map(cuenta));
execSync(SB_SQL, { input: `insert into public.admins values ('${admin.id}');` });
const A = await bien(rpc("registrar_negocio", { p_nombre: `Sushi Ñandú ${marca}`, p_whatsapp: "0990000001" }, ana.t));
const B = await bien(rpc("registrar_negocio", { p_nombre: `Sushi Ñandú ${marca}`, p_whatsapp: "0990000002" }, beto.t));
const plato = (negocio_id, d, t) => bien(pedir("POST", "/rest/v1/platos", { negocio_id, ...d }, t)).then((x) => x[0]);
const roll = await plato(A.id, { nombre: "Roll", precio: 8.5 }, ana.t);
const ramen = await plato(A.id, { nombre: "Ramen", precio: 7, opciones: [{ nombre: "Tamaño", valores: [{ n: "Medio" }, { n: "Entero", precio: 9.25 }] }] }, ana.t);
const sinPrecio = await plato(A.id, { nombre: "Nuevo" }, ana.t);
const deB = await plato(B.id, { nombre: "Taco", precio: 2 }, beto.t);
await bien(pedir("PATCH", `/rest/v1/negocios?id=eq.${A.id}`, { abierto: true, croquis: [{ id: "m4", clase: "mesa", n: 4, x: 0, y: 0, w: 2, h: 2 }] }, ana.t));

let tel = 990000100;
const datos = (d = {}) => ({ tipo: "retiro", cliente: "Cliente", telefono: "0" + tel++, items: [{ plato: roll.id, cant: 2, op: [] }], ...d });
const crear = (d, total = 17, id = randomUUID()) => rpc("crear_pedido", { p_id: id, p_slug: A.slug, p_datos: d, p_total: total });

await prueba("los enlaces no se repiten", () => assert.notEqual(A.slug, B.slug));
await prueba("una cuenta registra un solo local", () => mal(rpc("registrar_negocio", { p_nombre: "Otro", p_whatsapp: "0990000003" }, ana.t), /ya tiene/));
await prueba("sin aprobación no hay carta ni pedidos", async () => { assert.equal(await bien(rpc("ver_carta", { p_slug: A.slug })), null); await mal(crear(datos()), /no existe/); });
await prueba("un local no puede activarse solo", async () => {
  await mal(rpc("cambiar_estado_negocio", { p_negocio: A.id, p_estado: "activo" }, ana.t), /administrador/);
  await mal(pedir("PATCH", `/rest/v1/negocios?id=eq.${A.id}`, { estado: "activo" }, ana.t));
  await mal(pedir("POST", "/rest/v1/admins", { user_id: ana.id }, ana.t));
});
await bien(rpc("cambiar_estado_negocio", { p_negocio: A.id, p_estado: "activo" }, admin.t));
await bien(rpc("cambiar_estado_negocio", { p_negocio: B.id, p_estado: "activo" }, admin.t));

const id1 = randomUUID(), d1 = datos({ tipo: "local", mesa: "4", items: [{ plato: roll.id, cant: 1, op: [] }, { plato: ramen.id, cant: 2, op: [1] }] });
const p1 = await bien(crear(d1, 27, id1));
await prueba("el pedido del menú entra por aceptar, con mesa y total", () => { assert.equal(p1.estado, "nuevo"); assert.equal(p1.mesa, "4"); assert.equal(p1.total, 27); });
await prueba("reintentar no duplica y no gasta número", async () => { assert.equal((await bien(crear(d1, 27, id1))).num, p1.num); assert.equal((await bien(crear(datos()))).num, p1.num + 1); });
await prueba("reintentar con cambios avisa", async () => assert.equal((await mal(crear({ ...d1, nota: "x" }, 27, id1))).code, "PD001"));
await prueba("el seguimiento no muestra datos personales", async () => { const r = await bien(rpc("ver_pedido", { p_id: id1 })); assert(!("cliente" in r) && !("telefono" in r) && !("direccion" in r)); });
await prueba("rechaza pedidos inválidos", async () => {
  await mal(crear(datos(), 1), /precios cambiaron/);
  await mal(crear(datos({ tipo: "delivery" })), /dirección/);
  await mal(crear(datos({ tipo: "local", mesa: "99" })), /no existe/);
  await mal(crear(datos({ cliente: "" })), /nombre/);
  await mal(crear(datos({ items: [] })), /al menos un plato/);
  await mal(crear(datos({ items: [{ plato: roll.id, cant: -2, op: [] }] })), /cantidad/);
  await mal(crear(datos({ items: [{ plato: sinPrecio.id, cant: 1, op: [] }] })), /precio/);
  await mal(crear(datos({ items: [{ plato: ramen.id, cant: 1, op: [] }] })), /Elige/);
  await mal(crear(datos({ items: [{ plato: deB.id, cant: 1, op: [] }] }), 2), /ya no está/);
});
await prueba("20 pedidos a la vez reciben números distintos", async () => {
  const r = await Promise.all(Array.from({ length: 20 }, () => bien(crear(datos()))));
  assert.equal(new Set(r.map((x) => x.num)).size, 20);
});
await prueba("un mismo teléfono no llena la pantalla", async () => { const d = datos(); for (let i = 0; i < 3; i++) await bien(crear({ ...d, nota: "n" + i })); await mal(crear({ ...d, nota: "n9" }), /esperando respuesta/); });

await prueba("el público no lee ninguna tabla", async () => { for (const t of ["pedidos", "negocios", "platos", "miembros", "admins"]) await mal(pedir("GET", "/rest/v1/" + t)); });
await prueba("otro local, una cuenta sin local y el administrador no ven los pedidos", async () => { for (const c of [beto, nadie, admin]) assert.deepEqual(await bien(pedir("GET", `/rest/v1/pedidos?negocio_id=eq.${A.id}`, null, c.t)), []); });
await prueba("otro local no toca carta, pedidos ni mesas ajenas", async () => {
  assert.deepEqual(await bien(pedir("GET", "/rest/v1/negocios?select=id", null, beto.t)), [{ id: B.id }]);
  assert.deepEqual(await bien(pedir("PATCH", `/rest/v1/platos?id=eq.${roll.id}`, { precio: 0 }, beto.t)), []);
  assert.deepEqual(await bien(pedir("DELETE", `/rest/v1/platos?id=eq.${roll.id}`, null, beto.t)), []);
  await mal(pedir("POST", "/rest/v1/platos", { negocio_id: A.id, nombre: "Intruso" }, beto.t));
  await mal(rpc("mover_pedido", { p_id: id1, p_de: "nuevo", p_a: "rechazado", p_motivo: "x" }, beto.t), /no existe/);
  await mal(rpc("tomar_orden", { p_id: randomUUID(), p_negocio: A.id, p_datos: datos(), p_total: 17 }, beto.t), /acceso/);
  await mal(rpc("liberar_mesa", { p_negocio: A.id, p_mesa: "4" }, beto.t), /acceso/);
});
await prueba("nadie edita un pedido por fuera de los pasos", async () => { await mal(pedir("PATCH", `/rest/v1/pedidos?id=eq.${id1}`, { total: 0 }, ana.t)); await mal(rpc("mover_pedido", { p_id: id1, p_de: "nuevo", p_a: "entregado" }, ana.t), /no se puede/); });
await prueba("si dos dispositivos aceptan a la vez, gana uno", async () => {
  const r = await Promise.all([15, 30].map((m) => rpc("mover_pedido", { p_id: id1, p_de: "nuevo", p_a: "preparando", p_minutos: m }, ana.t)));
  assert.equal(r.filter((x) => x.ok).length, 1); assert.equal(r.find((x) => !x.ok).datos.code, "PD003");
});
await prueba("la orden del personal va directo a cocina", async () => assert.equal((await bien(rpc("tomar_orden", { p_id: randomUUID(), p_negocio: A.id, p_datos: { tipo: "local", mesa: "4", items: [{ plato: roll.id, cant: 1, op: [] }] }, p_total: 8.5 }, ana.t))).estado, "preparando"));
await prueba("una mesa con pedidos activos no se libera", () => mal(rpc("liberar_mesa", { p_negocio: A.id, p_mesa: "4" }, ana.t), /sin terminar/));
await prueba("agotado o cerrado no recibe pedidos", async () => {
  await bien(pedir("PATCH", `/rest/v1/platos?id=eq.${roll.id}`, { disponible: false }, ana.t)); await mal(crear(datos()), /agotó/);
  await bien(pedir("PATCH", `/rest/v1/platos?id=eq.${roll.id}`, { disponible: true }, ana.t));
  await bien(pedir("PATCH", `/rest/v1/negocios?id=eq.${A.id}`, { abierto: false }, ana.t)); await mal(crear(datos()), /no está recibiendo/);
});
await prueba("el administrador prepara la carta de un local", async () => assert.equal((await bien(pedir("PATCH", `/rest/v1/platos?id=eq.${sinPrecio.id}`, { precio: 5 }, admin.t))).length, 1));
console.log(`${n} pruebas pasaron`);
