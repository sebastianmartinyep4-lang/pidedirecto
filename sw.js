// Service worker: permite instalar el panel como app y abrirlo sin conexión.
// Sube la versión cada vez que cambies archivos para que el celular tome lo nuevo.
const VERSION = "panel-v8";
const ARCHIVOS = [
  "./", "./index.html", "./css/panel.css", "./js/data.js", "./js/app.js", "./manifest.webmanifest",
  "./icons/icon-192.png", "./icons/icon-512.png", "./icons/apple-touch-icon.png",
  "./icons/siganomas-claro.svg", "./icons/siganomas-color.svg", "./icons/siganomas-icono.svg",
  "./carta/", "./carta/index.html", "./carta/carta.css", "./carta/carta.js",
  "./js/config.js", "./js/avisos.js", "./js/vendor/supabase.js", "./local/", "./local/index.html", "./local/panel.css", "./local/datos.js", "./local/panel.js", "./local/manifest.webmanifest",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Primero intenta la red (para ver cambios); si no hay conexión, usa la copia guardada.
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((r) => { const copia = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copia)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
// Notificaciones: llegan aunque la página esté cerrada.
self.addEventListener("push", (e) => {
  const a = e.data?.json() ?? {};
  e.waitUntil(self.registration.showNotification(a.titulo || "Tu pedido", {
    body: a.texto || "", tag: a.tag, renotify: !!a.tag, icon: "./icons/icon-192.png", vibrate: [200, 100, 200], data: { url: a.url || "./" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data.url, self.registration.scope);
  e.waitUntil((async () => {
    const abiertas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const ya = abiertas.find((c) => { const u = new URL(c.url); return u.pathname === url.pathname && u.searchParams.get("n") === url.searchParams.get("n"); });
    return ya ? ya.focus() : self.clients.openWindow(url.href);
  })());
});
