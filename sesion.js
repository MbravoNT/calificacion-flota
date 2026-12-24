// Único punto de salida hacia el servidor: local o, si config.js lo indica, Supabase con la cuenta del SGC.
import { cloud } from './config.js';

// Misma dirección y misma clave de guardado que el SGC: quien ya ingresó allí no vuelve a ingresar aquí.
const client = cloud && window.supabase.createClient(cloud.url, cloud.key, { auth: { detectSessionInUrl: false } });

if (client) navigator.serviceWorker?.register('./sw.js').catch(() => {});

// Copia de lo último consultado, para seguir llenando sin señal. Se borra al salir.
const copies = 'calificacion-datos';
const copied = (route) => /^\/api\/(flota|expediente)/.test(route) && new URL('/copia' + route, location.href).href;
export async function send(route, options = {}) {
  if (!client) return fetch(route, options);
  const copy = !options.method && copied(route);
  try {
    const reply = await request(route, options);
    if (copy && reply.ok) await caches.open(copies).then((cache) => cache.put(copy, reply.clone())).catch(() => {});
    if (copy && reply.status >= 500) throw new Error('sin servicio');
    return reply;
  } catch (error) {
    const saved = copy && await caches.open(copies).then((cache) => cache.match(copy)).catch(() => null);
    if (saved) return saved;
    throw error;
  }
}
async function request(route, options) {
  if (!navigator.onLine) throw new TypeError('sin señal');
  const { data, error } = await client.auth.getSession();
  if (error?.name === 'AuthRetryableFetchError') throw error; // sin señal no es lo mismo que sin cuenta
  if (!data.session) return Response.json({ error: 'Ingresa con tu cuenta del SGC.', cuentas: true }, { status: 401 });
  return fetch(`${cloud.url}/functions/v1/calificacion${route}`, { ...options,
    headers: { ...options.headers, apikey: cloud.key, Authorization: `Bearer ${data.session.access_token}` } });
}
export async function signIn(email, password) {
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.code === 'invalid_credentials' ? 'Correo o contraseña incorrectos.' : 'No se pudo ingresar. Espera unos minutos y reintenta.');
}
export const signOut = () => Promise.all([client?.auth.signOut({ scope: 'local' }), caches.delete(copies)]);

async function blobOf(route) {
  const reply = await send(route);
  if (!reply.ok) throw new Error((await reply.json().catch(() => ({}))).error || 'No se pudo abrir el archivo.');
  const name = reply.headers.get('content-disposition')?.match(/filename\*=UTF-8''(.+)$/)?.[1];
  return { url: URL.createObjectURL(await reply.blob()), name: name && decodeURIComponent(name) };
}
// Las miniaturas llevan la dirección en data-src y se piden solo al acercarse a la vista.
const watcher = new IntersectionObserver((entries) => entries.filter(({ isIntersecting }) => isIntersecting).forEach(async ({ target }) => {
  watcher.unobserve(target);
  try {
    const { url } = await blobOf(target.dataset.src);
    target.onload = () => URL.revokeObjectURL(url);
    target.src = url;
  } catch { target.alt += ' (vista previa no disponible)'; }
}), { rootMargin: '200px' });
export const showImages = (root) => root.querySelectorAll('img[data-src]').forEach((image) => watcher.observe(image));

// Un enlace normal no puede llevar la sesión; en Supabase el archivo se pide aquí y se entrega al navegador.
export function openFiles(report) {
  if (client) document.addEventListener('click', async (event) => {
    const link = event.target.closest('a[href^="/"]');
    if (!link) return;
    event.preventDefault();
    const tab = link.target === '_blank' ? window.open('', '_blank') : null;
    try {
      const { url, name } = await blobOf(link.getAttribute('href'));
      if (tab) tab.location = url;
      else Object.assign(document.createElement('a'), { href: url, download: name || '' }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (error) { tab?.close(); report(error.message, true); }
  });
}
