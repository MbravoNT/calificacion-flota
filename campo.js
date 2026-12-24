import { send } from './sesion.js';
// Recovery belongs to this browser and origin; only an explicit save changes the expediente.
const draftPrefix = 'newtrans:terreno:v1:';
const queues = new Map();
let database;
export const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
export function draftKey(plate, stage, test) { return `${plate}/${stage}/${test}`; }
export function draftCount(plate, stage) {
  try { return Object.keys(localStorage).filter((key) => key.startsWith(draftPrefix + `${plate}/${stage}/`)).length; }
  catch { return 0; }
}
// Pruebas con texto sin guardar en este dispositivo, de cualquier vehículo.
export function draftKeys() {
  try { return Object.keys(localStorage).filter((key) => key.startsWith(draftPrefix)).map((key) => key.slice(draftPrefix.length)); }
  catch { return []; }
}
export function rememberForm(form, key, revision, report) {
  let dirty = false;
  let baseRevision = revision || '';
  const storageKey = draftPrefix + key;
  const serialize = () => Object.fromEntries([...new FormData(form)].filter(([, value]) => typeof value === 'string'));
  let restored;
  try { restored = JSON.parse(localStorage.getItem(storageKey) || 'null'); }
  catch { report('El navegador no permite recuperar borradores. Guarda con frecuencia en el portal.'); }
  if (restored?.fields) {
    for (const [name, value] of Object.entries(restored.fields)) {
      const control = form.elements.namedItem(name);
      if (control && control.type !== 'file') control.value = value;
    }
    baseRevision = restored.revision || '';
    dirty = true;
    report(baseRevision !== (revision || '')
      ? 'Borrador recuperado. El registro del portal cambió; descarga tus cambios antes de resolver el conflicto.'
      : 'Borrador recuperado de este celular. Falta guardarlo en el portal.');
  }
  const persist = () => {
    dirty = true;
    try {
      localStorage.setItem(storageKey, JSON.stringify({ fields: serialize(), revision: baseRevision, at: new Date().toISOString() }));
      report('Borrador protegido en este dispositivo · pendiente de guardar en el portal');
    } catch { report('Sin espacio para proteger el borrador. Guarda en el portal antes de salir.'); }
  };
  form.addEventListener('input', persist);
  form.addEventListener('change', persist);
  const unload = (event) => { if (dirty) { event.preventDefault(); event.returnValue = ''; } };
  window.addEventListener('beforeunload', unload);
  window.addEventListener('hashchange', () => window.removeEventListener('beforeunload', unload), { once: true });
  return {
    revision: () => baseRevision,
    restored: Boolean(restored?.fields),
    snapshot: serialize,
    saved(nextRevision, submitted) {
      baseRevision = nextRevision || '';
      if (JSON.stringify(serialize()) === JSON.stringify(submitted)) {
        dirty = false;
        try { localStorage.removeItem(storageKey); } catch { /* saving to the server still succeeded */ }
        return true;
      }
      persist();
      return false;
    },
    download() {
      const bytes = new Blob([JSON.stringify({ expediente: key, revision: baseRevision, campos: serialize() }, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(bytes);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Borrador-${key.replaceAll('/', '-')}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  };
}

function openDatabase() {
  if (!database) database = new Promise((resolve, reject) => {
    const request = indexedDB.open('newtrans-terreno', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('evidencias', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('No se pudo proteger el archivo en el celular. Revisa el espacio y los permisos del navegador.'));
  }).catch((error) => { database = undefined; throw error; });
  return database;
}
async function transaction(mode, action) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('evidencias', mode);
    const request = action(tx.objectStore('evidencias'));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = tx.onabort = () => reject(new Error('No se pudo guardar el archivo en el celular. Puede faltar espacio.'));
  });
}
export async function pendingFiles(key) {
  return (await transaction('readonly', (store) => store.getAll())).filter((entry) => !key || entry.key === key);
}
export async function queueFiles(key, endpoint, files, metadata) {
  for (const file of files) {
    if (!file.size) throw new Error(`${file.name}: el archivo está vacío.`);
    if (file.size > 25 * 1024 * 1024) throw new Error(`${file.name}: el máximo por archivo es 25 MB.`);
  }
  const entries = files.map((file) => {
    const random = new Uint32Array(4);
    crypto.getRandomValues(random);
    return { id: [...random].map((value) => value.toString(16).padStart(8, '0')).join(''), key, endpoint,
      file, ...metadata, created: new Date().toISOString() };
  });
  // One transaction: a storage failure cannot leave half a selection queued.
  await transaction('readwrite', (store) => {
    let request;
    for (const entry of entries) request = store.put(entry);
    return request;
  });
  return entries;
}
export function sendFiles(key, api, onState) {
  if (queues.has(key)) return queues.get(key);
  const run = (async () => {
    const entries = await pendingFiles(key);
    let sent = 0;
    let result;
    for (const entry of entries) {
      onState(`Enviando archivo ${sent + 1} de ${entries.length}…`);
      const headers = Object.fromEntries(Object.entries({
        'X-File-Name': entry.file.name, 'X-Evidence-Kind': entry.kind,
        'X-Test-ID': entry.testId, 'X-Serial': entry.serial || '', 'X-Person': entry.person, 'X-Upload-ID': entry.id,
      }).map(([name, value]) => [name, encodeURIComponent(value)]));
      result = await api(entry.endpoint, { method: 'POST', headers, body: entry.file });
      await transaction('readwrite', (store) => store.delete(entry.id));
      sent++;
    }
    return { sent, result };
  })().finally(() => queues.delete(key));
  queues.set(key, run);
  return run;
}

export function monitorConnection(element) {
  let stopped = false;
  let busy = false;
  async function check() {
    if (busy || stopped) return;
    busy = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const reply = await send('/api/conexion', { signal: controller.signal, cache: 'no-store' });
      element.textContent = reply.ok ? 'Conectado al portal' : reply.status === 401 ? 'Ingresa de nuevo para continuar' : 'Portal sin respuesta';
      element.dataset.connected = String(reply.ok);
    } catch {
      element.textContent = 'Sin conexión · puedes seguir llenando: queda en este dispositivo hasta que guardes con señal';
      element.dataset.connected = 'false';
    } finally { clearTimeout(timer); busy = false; }
  }
  check();
  const timer = setInterval(check, 15000);
  window.addEventListener('online', check);
  return () => { stopped = true; clearInterval(timer); window.removeEventListener('online', check); };
}
