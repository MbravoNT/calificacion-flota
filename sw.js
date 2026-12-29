// Permite abrir la página sin señal: usa la red si responde y, si no, la última copia de sus archivos.
const store = 'calificacion-pagina';
const files = ['./', 'app.js', 'pruebas.js', 'campo.js', 'una-vez.js', 'sesion.js', 'config.js', 'supabase.js', 'styles.css'];
self.addEventListener('install', (event) => event.waitUntil(caches.open(store).then((cache) => cache.addAll(files)).then(() => self.skipWaiting())));
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(store);
    try {
      const reply = await fetch(request, { signal: AbortSignal.timeout(8000) });
      if (reply.ok) await cache.put(request, reply.clone());
      return reply;
    } catch (error) {
      const copy = await cache.match(request, { ignoreSearch: true });
      if (copy) return copy;
      throw error;
    }
  })());
});
