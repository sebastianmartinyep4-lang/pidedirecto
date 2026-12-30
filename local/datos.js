// Conversación con la base de datos. panel.js no habla con Supabase directamente.
const Datos = (() => {
  if (!CONEXION.url) return null;
  const sb = supabase.createClient(CONEXION.url, CONEXION.clave);
  // Los errores que escribe la base ya vienen en español; los demás se traducen aquí.
  const DE_ACCESO = {
    invalid_credentials: "El correo o la clave no coinciden.", user_already_exists: "Ese correo ya tiene una cuenta. Entra con tu clave.",
    weak_password: "Usa una clave de al menos 8 caracteres.", email_not_confirmed: "Falta confirmar tu correo. Revisa tu bandeja de entrada.",
    email_address_invalid: "Ese correo no es válido.", over_request_rate_limit: "Demasiados intentos. Espera unos minutos.",
  };
  const falla = (e) => {
    const propio = /^(P0001|PD\d+)$/.test(e.code || "");
    const texto = propio ? e.message : DE_ACCESO[e.code] || (e.code === "23514" ? "Uno de los datos no es válido. Revísalo." : "No se pudo guardar. Revisa tu internet e intenta otra vez.");
    return Object.assign(new Error(texto), { code: e.code, propio });
  };
  const usar = async (p) => { const { data, error } = await p; if (error) throw falla(error); return data; };
  // Muchos equipos tienen mal la hora o la zona: los minutos de cada pedido se cuentan con la hora del servidor.
  let desfase = 0, medido = -Infinity;
  const ahora = () => Date.now() + desfase;
  async function medirHora() {
    if (performance.now() - medido < 10 * 6e4) return;
    try {
      const t = Date.parse((await fetch(location.pathname, { method: "HEAD", cache: "no-store" })).headers.get("date"));
      if (t) { desfase = t - Date.now(); medido = performance.now(); }
    } catch { /* sin conexión: sigue con lo último que midió */ }
  }
  const dia = (t) => Math.floor((t - 5 * 36e5) / 864e5); // día en Ecuador (UTC-5, sin cambio de hora)
  const ms = (t) => (t ? Date.parse(t) : 0);
  const pedido = (p) => ({ ...p, total: Number(p.total), creado: ms(p.creado), para: ms(p.para) });
  const plato = (p) => ({ ...p, precio: p.precio == null ? null : Number(p.precio) });

  return {
    ahora, dia,
    sesion: async () => (await sb.auth.getSession()).data.session,
    alCambiarSesion: (f) => sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") f(); }),
    entrar: (email, password) => usar(sb.auth.signInWithPassword({ email, password })),
    // devuelve la sesión, o null si Supabase pide confirmar el correo
    crearCuenta: async (email, password, data) => (await usar(sb.auth.signUp({ email, password, options: { data } }))).session,
    salir: () => sb.auth.signOut({ scope: "local" }),
    esAdmin: async () => (await usar(sb.from("admins").select("user_id"))).length > 0,
    miNegocio: async () => (await usar(sb.from("miembros").select("negocio_id").limit(1)))[0]?.negocio_id,
    registrar: (nombre, whatsapp) => usar(sb.rpc("registrar_negocio", { p_nombre: nombre, p_whatsapp: whatsapp })),
    negocios: () => usar(sb.from("negocios").select("*").order("creado", { ascending: false })),
    cambiarEstado: (id, estado) => usar(sb.rpc("cambiar_estado_negocio", { p_negocio: id, p_estado: estado })),

    async cargar(id, conPedidos) {
      await medirHora();
      const hoy = dia(ahora()) * 864e5 + 5 * 36e5, desde = new Date(Math.min(hoy, ahora() - 12 * 36e5)).toISOString();
      const [negocio, carta, pedidos] = await Promise.all([
        usar(sb.from("negocios").select("*").eq("id", id).single()),
        usar(sb.from("platos").select("*").eq("negocio_id", id).order("orden").order("creado")),
        conPedidos ? usar(sb.from("pedidos").select("*").eq("negocio_id", id).or(`creado.gte.${desde},estado.in.(nuevo,preparando,listo)`).order("num", { ascending: false }).limit(1000)) : [],
      ]);
      return { ...negocio, carta: carta.map(plato), pedidos: pedidos.map(pedido) };
    },
    // avisa cuando algo del local cambia en cualquier dispositivo
    escuchar(id, alCambiar, alEstado) {
      // un canal por tabla: con varias tablas en un mismo canal, algunas versiones de Supabase Realtime fallan
      const listos = new Set();
      const canales = [["pedidos", `negocio_id=eq.${id}`], ["platos", `negocio_id=eq.${id}`], ["negocios", `id=eq.${id}`]].map(([table, filter]) => {
        const marcar = (ok) => { listos[ok ? "add" : "delete"](table); alEstado(listos.size === 3); };
        // "conectado" es cuando la base confirma que ya manda los cambios, no cuando se abre el canal
        return sb.channel(`${table}-${id}`).on("postgres_changes", { event: "*", schema: "public", table, filter }, alCambiar)
          .on("system", {}, (m) => { if (m.extension === "postgres_changes") marcar(m.status === "ok"); })
          .subscribe((e) => { if (e !== "SUBSCRIBED") marcar(false); });
      });
      return () => canales.forEach((c) => sb.removeChannel(c));
    },
    guardarNegocio: (id, d) => usar(sb.from("negocios").update(d).eq("id", id).select().single()),
    guardarPlato: async (negocio_id, id, d) => plato(await usar(id ? sb.from("platos").update(d).eq("id", id).select().single() : sb.from("platos").insert({ negocio_id, ...d }).select().single())),
    borrarPlato: (id) => usar(sb.from("platos").delete().eq("id", id)),
    tomarOrden: async (id, negocio, datos, total) => pedido(await usar(sb.rpc("tomar_orden", { p_id: id, p_negocio: negocio, p_datos: datos, p_total: total }))),
    mover: async (p, a, minutos, motivo) => pedido(await usar(sb.rpc("mover_pedido", { p_id: p.id, p_de: p.estado, p_a: a, p_minutos: minutos ?? null, p_motivo: motivo ?? "" }))),
    claveAvisos: () => usar(sb.rpc("clave_avisos")),
    avisarLocal: (negocio, s) => usar(sb.rpc("avisar_local", { p_negocio: negocio, p_suscripcion: s })),
    noAvisar: (endpoint) => usar(sb.rpc("no_avisar_local", { p_endpoint: endpoint })),
    liberarMesa: (negocio, mesa) => usar(sb.rpc("liberar_mesa", { p_negocio: negocio, p_mesa: mesa })),
  };
})();
