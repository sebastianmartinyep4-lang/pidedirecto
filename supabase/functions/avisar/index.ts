// Envía las notificaciones pendientes. La llama la base cuando un pedido entra o cambia de estado, o se registra un negocio.
// No pide clave: solo recibe el id del pedido o del negocio, y la base decide si falta avisar algo, así que llamarla de más no hace nada.
import webpush from "npm:web-push@3.6.7";

const URL_BASE = Deno.env.get("SUPABASE_URL")!, CLAVE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CONTACTO = "https://siganomas.pages.dev";
async function rpc(funcion: string, datos: unknown) {
  const r = await fetch(`${URL_BASE}/rest/v1/rpc/${funcion}`, {
    method: "POST", headers: { apikey: CLAVE, authorization: `Bearer ${CLAVE}`, "content-type": "application/json" }, body: JSON.stringify(datos),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`${funcion}: ${r.status} ${t}`);
  return t ? JSON.parse(t) : null;
}
async function claves() {
  const hay = await rpc("avisos_claves", {});
  if (hay) return hay;
  const k = webpush.generateVAPIDKeys();
  return await rpc("avisos_claves", { p_publica: k.publicKey, p_privada: k.privateKey });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response(null, { status: 405 });
  try {
    const k = await claves();
    const { pedido, negocio } = await req.json().catch(() => ({}));
    const esId = (x: unknown) => typeof x === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
    const lista = esId(pedido) ? await rpc("avisos_por_enviar", { p_pedido: pedido }) : esId(negocio) ? await rpc("registro_por_avisar", { p_negocio: negocio }) : [];
    const vencidos: string[] = [];
    let enviados = 0;
    await Promise.all(lista.map(async (a: { endpoint: string; p256dh: string; auth: string; aviso: unknown }) => {
      try {
        const d = webpush.generateRequestDetails({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } }, JSON.stringify(a.aviso),
          { vapidDetails: { subject: CONTACTO, publicKey: k.publica, privateKey: k.privada }, TTL: 3600, urgency: "high" });
        const r = await fetch(d.endpoint, { method: "POST", headers: d.headers as Record<string, string>, body: d.body, signal: AbortSignal.timeout(10000) });
        if (r.ok) enviados++;
        else if (r.status === 404 || r.status === 410) vencidos.push(a.endpoint);
        else console.error("no se envió", r.status, (await r.text()).slice(0, 200));
      } catch (e) { console.error("no se envió", String(e)); }
    }));
    if (vencidos.length) await rpc("avisos_quitar", { p_endpoints: vencidos });
    return Response.json({ enviados });
  } catch (e) {
    console.error(String(e));
    return Response.json({ enviados: 0 }, { status: 500 });
  }
});
