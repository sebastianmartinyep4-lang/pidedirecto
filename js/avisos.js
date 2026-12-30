// Notificaciones del celular o computadora. Las usan la carta (cliente) y el panel (local).
const Avisos = (() => {
  const puede = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && isSecureContext;
  const bytes = (b64) => Uint8Array.from(atob(b64.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const igual = (a, b) => a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]);
  const raiz = new URL("../", location.href).href;
  return {
    puede,
    permiso: () => (puede ? Notification.permission : "denied"),
    // iPhone y iPad solo las permiten si la página está guardada en la pantalla de inicio
    faltaInstalar: () => !puede && /iPhone|iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1,
    // La pregunta del navegador solo sale después de un toque.
    pedir: async () => (await Notification.requestPermission()) === "granted",
    async suscripcion(clave) {
      await navigator.serviceWorker.register(raiz + "sw.js");
      const { pushManager } = await navigator.serviceWorker.getRegistration(raiz).then((r) => (r.active ? r : navigator.serviceWorker.ready));
      let s = await pushManager.getSubscription();
      if (s && !igual(s.options.applicationServerKey, bytes(clave))) { await s.unsubscribe(); s = null; }
      s ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(clave) });
      return s.toJSON();
    },
    async actual() { return puede ? (await (await navigator.serviceWorker.getRegistration(raiz))?.pushManager.getSubscription())?.endpoint : undefined; },
  };
})();
