import { testList, renderTest } from './pruebas.js';
import { openFiles, send, signIn, signOut } from './sesion.js';
import { today, draftCount, draftKeys, pendingFiles, monitorConnection } from './campo.js';
monitorConnection(document.querySelector('#connection'));
const reportLink = (plate) => `<a class="btn" href="/registro-terreno?patente=${encodeURIComponent(plate)}" download>Descargar registro de terreno</a>`;

const app = document.querySelector('#app');
const notice = document.querySelector('#notice');
const seasons = () => Object.fromEntries(dossier.items.map((item) => [item.season, item.label]));
const required = (item) => dossier.items.find((entry) => entry.id === item.requiere);
const stageName = (id) => id.replace(/^([a-z]+)(\d*)-(\w+)$/, '$3 $1 $2').trim().toUpperCase();
const statuses = { borrador: 'Borrador', 'en-ejecucion': 'En ejecución', 'en-revision': 'En revisión', aprobado: 'Aprobado' };
const results = { 'sin-evaluar': 'Sin evaluar', conforme: 'Conforme', 'no-conforme': 'No conforme' };
const kinds = { temperatura: 'Registro de temperatura', certificado: 'Certificado de calibración', foto: 'Fotografía', otra: 'Otra evidencia' };
const workflow = {
  borrador: [['iniciar', 'Iniciar ejecución']],
  'en-ejecucion': [['enviar', 'Enviar a revisión']],
  'en-revision': [['aprobar', 'Aprobar etapa'], ['devolver', 'Devolver con observaciones']],
  aprobado: [],
};
const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[ch]);
const showDate = (value) => value ? value.split('-').reverse().join('/') : 'Sin fecha';
const moment = (value) => new Date(value).toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'short', timeStyle: 'short' });
const badge = (status) => `<span class="pill s-${status}">${statuses[status]}</span>`;
const resultBadge = (result) => `<span class="pill r-${result}">${results[result]}</span>`;
const pilot = 'SHJT-73';
const plateHash = (plate, ...parts) => `#${[plate, ...parts].join('/')}`;
const withPlate = (url, plate) => `${url}?patente=${encodeURIComponent(plate)}`;
const word = (item) => { const url = withPlate(`/protocolos/${item.id}`, dossier.patente);
  return `<a class="btn" href="${url}&lleno=1" download>Word con mis datos</a><a class="btn" href="${url}" download>Word en blanco</a>`; };
const stageLink = (stageId, ...parts) => plateHash(dossier.patente, stageId, ...parts);
const stageEndpoint = (item, action, plate = dossier.patente) => withPlate(`/etapas/${item.id}/${action}`, plate);
const visitLink = () => `<a class="btn primary" href="${stageLink('verano-iq', 'visita')}">Checklist de terreno</a>`;
let dossier;
let fleet;
let selection = 'todas';
let noticeTimer;
let navigation = 0;

async function api(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options?.body instanceof Blob ? 300000 : 15000);
  try {
    let response;
    try { response = await send(url, { ...options, signal: controller.signal }); }
    catch { throw Object.assign(new Error('Sin respuesta del portal. Lo que escribiste queda en este dispositivo; reintenta cuando tengas señal.'), { network: true }); }
    const value = await response.json().catch(() => ({ error: 'El portal no devolvió una respuesta válida. Reintenta.' }));
    if (!response.ok) throw Object.assign(new Error(value.error || 'No se pudo completar la acción.'), { status: response.status, accounts: value.cuentas });
    return value;
  } finally { clearTimeout(timer); }
}
function post(url, value) {
  return api(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
}
function message(text, error = false) {
  clearTimeout(noticeTimer);
  notice.textContent = text;
  notice.classList.toggle('error', error);
  notice.hidden = false;
  noticeTimer = setTimeout(() => { notice.hidden = true; }, error ? 9500 : 4500);
}
function option(value, label, current) {
  return `<option value="${value}"${value === current ? ' selected' : ''}>${label}</option>`;
}
function mobileAccess(mobile) {
  return mobile ? `<details class="panel mobile-access"><summary>Acceso desde el celular</summary>
    <p>En la misma red Wi-Fi, abre <a href="${escape(mobile.address)}">${escape(mobile.address)}</a>.</p>
    <p>Código de acceso <strong>${escape(mobile.code)}</strong></p></details>` : '';
}
function fleetDashboard() {
  app.innerHTML = `<section class="hero detail-hero"><span class="eyebrow">Sistema de Gestión de Calidad</span>
    <h1 id="title">Calificación de flota</h1><p>${fleet.vehiculos.length} patentes · Temporadas en curso y anteriores</p></section>
    ${fleet.cuenta ? '' : fleet.mobile ? mobileAccess(fleet.mobile) : '<p class="panel hint">En el notebook, inicia con «Iniciar portal en red privada.cmd» para habilitar el celular en la misma red.</p>'}
    <section id="pending" class="panel" role="status" hidden></section>
    <section class="panel" aria-labelledby="fleet-title">
    <div class="section-top"><h2 id="fleet-title">Expedientes por patente</h2>
    <a class="btn" href="${plateHash(pilot)}">Abrir piloto SHJT-73</a></div>
    <label class="field fleet-search"><span>Buscar por patente, marca o modelo</span>
      <input id="fleet-search" type="search" placeholder="Ej. SHJT-73" autocomplete="off"></label>
    <p id="fleet-count" class="small muted" role="status"></p>
    <div id="fleet-rows" class="fleet-rows"></div></section>`;
  const search = document.querySelector('#fleet-search');
  const normalize = (value) => value.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const renderRows = () => {
    const query = normalize(search.value);
    const vehicles = fleet.vehiculos.filter(({ patente, marca, modelo }) =>
      !query || [patente, marca, modelo, `${marca} ${modelo}`].some((value) => normalize(value).includes(query)));
    document.querySelector('#fleet-count').textContent = `${vehicles.length} de ${fleet.vehiculos.length} patentes`;
    document.querySelector('#fleet-rows').innerHTML = vehicles.length ? vehicles.map((item) =>
      `<a class="fleet-row" href="${plateHash(item.patente)}"><strong>${escape(item.patente)}</strong>
      <span>${escape([item.marca, item.modelo].filter(Boolean).join(' '))}</span>
      <span class="small muted">${escape(item.zona)} · ${item.danado ? '<strong>Expediente dañado: avisa a soporte</strong>' : `${item.aprobados}/${fleet.etapas} etapas aprobadas`}</span></a>`).join('')
      : '<p class="hint">No hay patentes que coincidan con la búsqueda.</p>';
  };
  search.addEventListener('input', renderRows);
  renderRows();
  showPending();
}
// Lo que quedó sin enviar en este dispositivo, para no olvidarlo al volver la señal.
async function showPending() {
  const area = document.querySelector('#pending');
  const files = (await pendingFiles().catch(() => [])).map((entry) => entry.key);
  const keys = [...new Set([...draftKeys(), ...files])].sort();
  area.hidden = !keys.length;
  area.innerHTML = `<h2>Pendiente de enviar desde este dispositivo</h2><p class="hint">Abre cada prueba con señal, envía sus archivos y pulsa «Guardar».</p>
    <ul>${keys.map((key) => {
      const [plate, stage, test] = key.split('/');
      const count = files.filter((file) => file === key).length;
      return `<li><a href="${plateHash(plate, stage, test)}">${escape(plate)} · ${escape(stageName(stage))} · Prueba ${escape(test)}</a>${count ? ` · ${count} archivo(s)` : ''}</li>`;
    }).join('')}</ul>`;
}
function card(item) {
  return `<article class="protocol">
    <div class="flex"><span class="type">${item.type}</span>${badge(item.status)}</div>
    <h3>${item.title}</h3>
    <p class="muted">${item.code} · ${escape(item.owner || 'Sin responsable asignado')}</p>
    <p class="small">Resultado técnico: ${resultBadge(item.result)}</p>
    <p class="small muted">${item.progress.done} de ${item.progress.total} pruebas registradas</p>
    <div class="card-actions"><a class="btn primary" href="${stageLink(item.id)}">Abrir etapa</a>${item.id === 'verano-iq' ? visitLink() : ''}${word(item)}</div>
  </article>`;
}
function gantt(items) {
  const planned = items.filter((item) => item.plannedStart && item.plannedEnd);
  if (!planned.length) return '<p class="hint">Agrega las fechas de inicio y término en una etapa para trazar su barra.</p>';
  const first = Math.min(...planned.map((item) => Date.parse(item.plannedStart)));
  const last = Math.max(...planned.map((item) => Date.parse(item.plannedEnd)));
  const day = 86400000;
  const iso = (time) => new Date(time).toISOString().slice(0, 10);
  return `<div class="schedule"><div class="gantt-header"><span>Etapa</span><div class="axis"><span>${showDate(iso(first))}</span><span>${showDate(iso(last))}</span></div></div>
  ${items.map((item) => {
    const label = `${item.type} · ${item.label}`;
    const start = Date.parse(item.plannedStart);
    const end = Date.parse(item.plannedEnd);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return `<div class="gantt-row"><a class="gantt-label" href="${stageLink(item.id)}">${label}</a><span class="muted small">Sin período completo</span></div>`;
    const span = last - first + day;
    return `<div class="gantt-row"><a class="gantt-label" href="${stageLink(item.id)}">${label}</a>
      <svg width="100%" height="15" viewBox="0 0 1000 15" preserveAspectRatio="none" role="img" aria-label="${showDate(item.plannedStart)} a ${showDate(item.plannedEnd)}"><title>${showDate(item.plannedStart)} a ${showDate(item.plannedEnd)}</title><rect width="1000" height="15" rx="5" fill="#e8eef7"></rect><rect x="${1000 * (start - first) / span}" width="${1000 * (end - start + day) / span}" height="15" rx="5" fill="#2367ab"></rect></svg></div>`;
  }).join('')}<span class="small muted">La planificación se actualiza con las fechas guardadas en cada etapa.</span></div>`;
}
function dashboard() {
  const done = dossier.items.filter((item) => item.status === 'aprobado').length;
  const visible = dossier.items.filter((item) => selection === 'todas' || item.season === selection);
  app.innerHTML = `<a class="btn back" href="#">Volver a la flota</a><section class="hero" aria-labelledby="title"><div class="hero-inner"><div>
    <span class="eyebrow">Expediente de vehículo</span><h1 id="title">${dossier.patente}</h1>
    <p>Calificación de flota · Temporadas en curso y anteriores</p></div>
    <div class="progress"><strong>${done} de ${dossier.items.length} etapas aprobadas</strong><progress aria-label="Etapas aprobadas" value="${done}" max="${dossier.items.length}"></progress></div></div></section>
    <section class="stats" aria-label="Resumen por estado">${Object.entries(statuses).map(([key, label]) =>
      `<div class="stat"><span>${label}</span><strong>${dossier.items.filter((item) => item.status === key).length}</strong></div>`).join('')}</section>
    <div class="section-top"><div><h2>Protocolos del expediente</h2><p class="muted small">Gestiona cada etapa y sus evidencias.</p></div>
    <label class="filter">Temporada <select id="season-filter">${option('todas', 'Todas', selection)}${Object.entries(seasons()).map(([id, label]) => option(id, label, selection)).join('')}</select></label></div>
    ${Object.entries(seasons()).filter(([id]) => selection === 'todas' || id === selection).map(([id, label]) => {
      const group = visible.filter((item) => item.season === id);
      return `<section class="season"><h3>${label}<span class="season-count">${group.length} etapas</span></h3><div class="cards">${group.map(card).join('')}</div></section>`;
    }).join('')}
    <section class="panel"><h2>Documentos de la patente</h2><p class="hint">Las carpetas «Calificación IQ Y OQ» y «Calificación PQ», con sus documentos numerados.</p><a class="btn primary" href="${plateHash(dossier.patente, 'documentos')}">Abrir documentos</a></section>
    <section class="panel"><h2>Registro de la visita</h2><p class="hint">Descarga las mediciones, verificaciones y referencias guardadas para revisión.</p>${reportLink(dossier.patente)}</section>
    <section class="panel"><h2>Carta Gantt</h2>${gantt(visible)}</section>`;
  document.querySelector('#season-filter').addEventListener('change', (e) => {
    selection = e.target.value;
    dashboard();
    document.querySelector('#season-filter').focus();
  });
}
function field(label, input, wide) {
  return `<label class="field${wide ? ' span' : ''}"><span>${label}</span>${input}</label>`;
}
function bind(formId, run, success) {
  const form = document.querySelector('#' + formId);
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(form));
    const plate = dossier.patente;
    const hash = location.hash;
    const buttons = [...form.querySelectorAll('button')];
    buttons.forEach((button) => button.disabled = true);
    try {
      await run(fields, e.submitter);
      if (location.hash !== hash) return;
      const updated = await api(withPlate('/api/expediente', plate));
      if (location.hash !== hash) return;
      dossier = updated;
      render(false);
      message(success);
    } catch (error) { message(error.message, true); }
    finally { buttons.forEach((button) => button.disabled = false); }
  });
}
function detail(item) {
  const plate = dossier.patente;
  const endpoint = (action) => stageEndpoint(item, action, plate);
  const editable = ['borrador', 'en-ejecucion'].includes(item.status);
  const disabled = editable ? '' : ' disabled';
  const input = (name, type = 'text') =>
    `<input name="${name}" type="${type}" value="${escape(item[name])}"${type === 'text' ? ' maxlength="100"' : ''}${disabled}>`;
  const actions = workflow[item.status];
  const generalFiles = item.evidence.filter((entry) => !entry.testId);
  const evidence = generalFiles.length ? `<ul class="list files">${generalFiles.map((entry) => `<li>
    <strong><a href="${endpoint(`evidencias/${entry.id}`)}" download>${escape(entry.name)}</a></strong>
    <p class="small muted">${kinds[entry.kind]}${entry.serial ? ' · Serie ' + escape(entry.serial) : ''} · ${escape(entry.person)} · ${moment(entry.at)}</p></li>`).join('')}</ul>`
    : '<p class="hint">Esta etapa aún no tiene archivos adjuntos.</p>';
  const history = item.history.length ? `<ol class="list">${[...item.history].reverse().map((entry) => `<li>
    <strong>${escape(entry.action)}</strong><p class="small muted">${escape(entry.person)} · ${moment(entry.at)}</p>
    ${entry.detail ? `<p class="small">${escape(entry.detail)}</p>` : ''}
    ${entry.cambios?.length ? `<details class="small"><summary>${entry.cambios.length} cambio(s)</summary><ul>${entry.cambios.map((change) => `<li>${escape(change.campo)}: «${escape(change.antes)}» → «${escape(change.despues)}»</li>`).join('')}</ul></details>` : ''}</li>`).join('')}</ol>`
    : '<p class="hint">El historial se completa al registrar actividades.</p>';
  app.innerHTML = `<a class="btn back" href="${plateHash(plate)}">Volver al expediente</a>
    <section class="hero detail-hero"><div class="hero-inner"><div><span class="eyebrow">${dossier.patente} · ${item.label} · ${item.type}</span>
    <h1 id="title">${item.title}</h1><p>${item.code}</p>${badge(item.status)}${resultBadge(item.result)}</div>${word(item)}</div></section>
    ${item.integro ? '' : '<p class="panel" role="alert"><strong>Los datos de esta etapa no coinciden con su historial.</strong> El archivo se modificó fuera del portal. No se puede guardar hasta que Calidad lo revise.</p>'}
    ${item.requiere && required(item).status !== 'aprobado' ? `<p class="panel hint">Para ${item.past ? 'enviar a revisión' : 'iniciar'} esta etapa debe estar aprobada la etapa ${required(item).type} ${required(item).label}.</p>` : ''}
    ${item.id === 'verano-iq' ? `<section class="panel"><div class="flex"><h2>Visita a terreno</h2>${visitLink()}</div></section>` : ''}
    ${item.past ? '<p class="panel hint"><strong>Registro retrospectivo.</strong> Ingresa la fecha real en que se hizo cada prueba y adjunta su respaldo original. El historial guarda, sin que se pueda editar, quién ingresa cada dato y la fecha y hora de ingreso.</p>' : ''}
    ${testList(item, stageLink)}
    <div class="detail-grid"><div><section class="panel"><h2>Datos de la etapa</h2>
    <p class="hint">${editable ? 'Registra la planificación. El resultado técnico de la etapa se obtiene de las pruebas.' : 'Los datos están cerrados a edición en este estado.'}</p>
    <form id="data-form" class="grid-form" data-id="${item.id}">
    ${field('Responsable', input('owner'), true)}
    ${field('Inicio planificado', input('plannedStart', 'date'))}
    ${field('Término planificado', input('plannedEnd', 'date'))}
    ${field('Fecha de ejecución', input('executedOn', 'date'))}
    ${field('Notas de ejecución', `<textarea name="notes" rows="3" maxlength="${item.id === 'verano-oq' ? 24000 : 3000}"${disabled}>${escape(item.notes)}</textarea>`, true)}
    ${editable ? '<button class="btn primary span" type="submit">Guardar datos</button>' : ''}</form></section>
    <section class="panel"><h2>Evidencias generales</h2><p class="hint">Adjunta aquí archivos que correspondan a toda la etapa. Los respaldos de cada prueba se adjuntan dentro de su registro.</p>${evidence}
    ${editable ? `<form id="proof-form" class="grid-form" data-id="${item.id}">
      ${field('Tipo de evidencia', '<select name="kind" id="kind">' + Object.entries(kinds).map(([id, label]) => option(id, label, '')).join('') + '</select>')}
      ${field('Adjuntado por', '<input name="person" maxlength="100" required>')}
      <label id="serial-field" class="field span" hidden><span>Número de serie de la sonda</span><input name="serial" maxlength="100"></label>
      ${field('Archivo (máximo 25 MB)', '<input name="file" type="file" required>', true)}
      <button class="btn span" type="submit">Adjuntar evidencia</button></form>` : ''}</section></div>
    <div><section class="panel" id="stage-flow"><h2>Flujo de revisión</h2>
    ${actions.length ? `<p class="hint">${item.status === 'en-ejecucion' ? 'Para enviar a revisión, guarda el responsable y la fecha de ejecución de la etapa y completa todas sus pruebas.' : item.status === 'en-revision' ? 'Registra una observación si devuelves la etapa a ejecución.' : 'Completa tu nombre e inicia la ejecución para habilitar el registro de pruebas.'}</p>
      <form id="flow-form" class="grid-form" data-id="${item.id}">
      ${field('Nombre de quien realiza la acción', '<input name="person" maxlength="100" required>', true)}
      ${field('Comentario', '<textarea name="detail" rows="3" maxlength="1500"></textarea>', true)}
      <div class="actions span">${actions.map(([id, label], index) => `<button type="submit" value="${id}" class="btn${index ? '' : ' primary'}">${label}</button>`).join('')}</div></form>`
      : '<p class="hint">La etapa está aprobada. La aprobación y su fecha figuran en el historial.</p><p class="hint">Para publicarla en el SGC, exporta el resumen, guárdalo como PDF y súbelo a la carpeta <strong>Calificación flota</strong> del <a href="https://mbravont.github.io/sgc-newtrans/" target="_blank" rel="noopener">SGC Newtrans</a>.</p>'}</section>
    <section class="panel"><h2>Historial</h2>${history}</section></div></div>`;
  document.querySelector('#go-to-flow')?.addEventListener('click', () => {
    document.querySelector('#stage-flow').scrollIntoView({ block: 'center' });
    document.querySelector('#flow-form input[name="person"]').focus({ preventScroll: true });
  });
  bind('data-form', (data) => post(endpoint('datos'), data), 'Datos guardados.');
  bind('flow-form', (data, submitter) => post(endpoint('flujo'), { ...data, action: submitter?.value }), 'Estado actualizado.');
  bind('proof-form', (data) => {
    if (data.file.size > 25 * 1024 * 1024) throw new Error('El máximo por archivo es 25 MB.');
    const headers = Object.fromEntries(Object.entries({
      'X-File-Name': data.file.name, 'X-Evidence-Kind': data.kind,
      'X-Serial': data.kind === 'certificado' ? data.serial : '', 'X-Person': data.person,
    }).map(([key, value]) => [key, encodeURIComponent(value)]));
    return api(endpoint('evidencias'), { method: 'POST', headers, body: data.file });
  }, 'Evidencia guardada.');
  document.querySelector('#kind')?.addEventListener('change', (e) => {
    const label = document.querySelector('#serial-field');
    const needsSerial = e.target.value === 'certificado';
    label.hidden = !needsSerial;
    label.querySelector('input').required = needsSerial;
  });
}
function renderVisit(item) {
  const model = dossier.piloto;
  const drafts = draftCount(dossier.patente, item.id);
  const editable = ['borrador', 'en-ejecucion'].includes(item.status);
  const tests = item.tests.filter((test) => test.visit);
  const visitTestUrl = (test) => stageLink(item.id, test.id, ...(test.groups.some((group) => group.id === 'visita-terreno') ? ['captura'] : []));
  const visitLinks = (ids) => ids.map((id) => tests.find((test) => test.id === id))
    .filter(Boolean)
    .map((test) => `<a href="${visitTestUrl(test)}" aria-label="Prueba ${test.id} ${escape(test.visit.title)}">${test.id}</a>`)
    .join(' · ');
  const pending = tests.filter((test) => (item.records[test.id]?.result || 'pendiente') === 'pendiente').length;
  const rows = tests.map((test) => {
    const record = item.records[test.id] || {};
    const guidance = model ? (dossier.guia[test.id] || {}) : {};
    const photoGuide = guidance.photos || test.visit.photos;
    const capture = record.values?.['visita-terreno'] || {};
    const checked = test.checks.filter(({ id }) => record.checks?.[id]?.status).length;
    const files = item.evidence.filter((entry) => entry.testId === test.id);
    const photos = files.filter((entry) => entry.kind === 'foto').length;
    const documents = (test.visit.documents || []).map(([id, label]) => {
      const value = capture['doc-' + id];
      return `<li>${escape(label)}<span class="small muted">${value ? escape(value) : 'Sin referencia guardada'}</span></li>`;
    }).join('');
    return `<article class="panel visit-card">
      <h2><a href="${stageLink(item.id, test.id)}">${test.id} ${escape(test.visit.title)}</a></h2>
      <p class="small muted">${checked} de ${test.checks.length} verificaciones con resultado · ${files.length} adjuntos</p>
      ${test.visit.fields ? `<p class="small muted">${test.visit.fields.filter(([id]) => capture[id]).length} de ${test.visit.fields.length} datos de terreno registrados</p>` : ''}
      ${guidance.support ? `<p><strong>Respaldo disponible</strong> ${escape(guidance.support)}</p>` : ''}
      ${guidance.terrain ? `<p><strong>Verificación en terreno</strong> ${escape(guidance.terrain)}</p>` : ''}
      ${guidance.measurements ? `<p><strong>Mediciones y registros</strong> ${escape(guidance.measurements)}</p>` : ''}
      ${photoGuide ? `<p><strong>Fotos y capturas (${photos})</strong> ${escape(photoGuide)}</p>` : ''}
      ${guidance.documents ? `<p><strong>Documentación pendiente</strong> ${escape(guidance.documents)}</p>` : ''}
      ${documents ? `<ul class="visit-documents">${documents}</ul>` : ''}
      <a class="btn" href="${visitTestUrl(test)}">Abrir registro ${test.id}</a>
    </article>`;
  }).join('');
  app.innerHTML = `<a class="btn back" href="${stageLink(item.id)}">Volver al IQ de verano</a>
    <section class="hero detail-hero"><span class="eyebrow">${dossier.patente} · ${item.label}</span>
      <h1 id="title">Checklist de terreno</h1><p>${pending} de ${tests.length} pruebas pendientes.</p>
      <p>Consulta los respaldos disponibles y guarda en cada prueba las fotos, mediciones y documentos pendientes. Registra la fecha real de cada captura y el período que respalda cada documento. Marca el cumplimiento después de verificar la evidencia aplicable.</p></section>
    ${mobileAccess(dossier.mobile)}
    <section class="panel" aria-labelledby="visit-ready"><h2 id="visit-ready">Preparar la visita</h2>
    <p class="hint">Confirma la patente ${escape(dossier.patente)}. Registra el responsable y la fecha real; la temporada del protocolo se conserva para revisión de Calidad.</p>
    ${editable ? `<form id="visit-start" class="grid-form">
      ${field('Responsable de la visita', `<input name="owner" value="${escape(item.owner)}" maxlength="100" required>`)}
      ${field('Fecha real de la visita', `<input name="executedOn" type="date" value="${escape(item.executedOn || today())}" required>`)}
      <button class="btn primary span" type="submit">Guardar datos de la visita</button></form>` : `<p>Etapa en ${statuses[item.status]}. Datos cerrados a edición.</p>`}
    <p class="hint">${drafts ? `${drafts} prueba(s) con borrador en este dispositivo; abre cada prueba para recuperarlo y guardarlo en el portal.` : 'Los avances se protegen en este dispositivo al escribir. «Guardar» confirma el registro en el portal.'}</p>
    <div id="visit-pending" role="status"></div>
    <p class="hint">Si se corta la conexión, conserva abierta la prueba. Vuelve a la misma dirección y navegador para recuperar los borradores y reenviar los archivos pendientes. No borres los datos del navegador antes de confirmarlos.</p>
    ${reportLink(dossier.patente)}</section>
    <section class="panel" aria-labelledby="visit-order">
      <h2 id="visit-order">Orden de la visita</h2>
      <ol class="visit-documents">
        <li><strong>Identificar el vehículo y el equipo.</strong> Fotografía la patente, el VIN y las placas legibles del condensador y el evaporador. Mide largo, ancho y alto del furgón por dentro y por fuera, y las dimensiones de ambas unidades. ${model ? 'Coteja el Hyundai HD35 con el padrón.' : 'Coteja marca y modelo con el padrón.'} ${visitLinks(['9.1', '9.2'])}</li>
        <li><strong>Verificar alimentación, sondas y alarmas.</strong> Registra la tensión real en V CC y fotografía el multímetro y el punto de medición. Confirma si hay respaldo eléctrico. Fotografía la serie y el sello de la sonda, y captura la lectura GPS en °C con patente, fecha y hora. Si hay sensor fijo de humedad, registra su lectura en %HR. Guarda los umbrales alto y bajo y capturas de la activación y recepción de ambas alertas. ${visitLinks(['9.6', '9.4', '9.5'])}</li>
        <li><strong>Revisar el montaje y los contenedores.</strong> Comprueba luces, mando, ventiladores, puertas y sellos. Fotografía fijaciones, tuberías, drenaje y accesos de mantención. Mide en cm el espacio libre para el paso de aire e indica si hay carga. Registra largo, ancho y alto del contenedor en mm. Fotografía la cinta con la lectura visible, su etiqueta y la disposición sobre el pallet. ${visitLinks(['9.3', '9.7', '9.11'])}</li>
      </ol>
    </section>
    <section class="panel" aria-labelledby="visit-docs">
      <h2 id="visit-docs">Documentos pendientes para el cierre</h2>
      <ul class="visit-documents">
        <li><strong>Vehículo e instalación.</strong> Padrón para conciliar el modelo, ficha de carrocería e instrucción de montaje, edición aplicable del ${model ? 'manual R380P' : 'manual de refrigeración'}, programa de mantención, permiso de circulación y revisión técnica u homologación que cubran las fechas evaluadas. Confirma la carga de refrigerante en el registro de servicio. ${visitLinks(['9.1', '9.2', '9.8'])}</li>
        <li><strong>Sondas y respaldo eléctrico.</strong> Registro de asignación por patente y serie, certificado de la sonda para el período y de humedad si hay sensor fijo, referencia de los umbrales, plan de contingencia y documentación del sistema auxiliar si existe. ${visitLinks(['9.4', '9.5', '9.6'])}</li>
        <li><strong>Productos, rutas y contenedores del verano 2026/2027.</strong> Listados por despacho y fichas del cliente, rutas asignadas por Operaciones o bitácora GPS con destinos, frecuencia, tiempos y condiciones climáticas, y ficha técnica del contenedor con condiciones y tiempo de acondicionamiento si corresponde. ${visitLinks(['9.9', '9.10', '9.11'])}</li>
      </ul>
    </section>
    <section class="visit-cards" aria-label="Pruebas de la visita">${rows}</section>
    <section class="panel"><h2>Cierre del IQ</h2><ol class="visit-documents">
      <li>Reúne la versión aprobada del protocolo IQ y verifica que la aprobación sea anterior a los ensayos.</li>
      <li>Completa las 11 pruebas con resultados verificados, fechas reales, responsables, referencias y evidencias.</li>
      <li>Consolida los resultados y las conclusiones. Registra y analiza las desviaciones, cierra las críticas y documenta el seguimiento de las no críticas. Adjunta el control de cambios si corresponde.</li>
      <li>Guarda el responsable y la fecha de ejecución de la etapa, envía el IQ a revisión e incorpora el informe con las firmas de revisión y aprobación antes de iniciar el OQ.</li>
    </ol>
      <a class="btn" href="${stageLink(item.id)}">Ir a datos y revisión del IQ</a></section>`;
  const plate = dossier.patente;
  const pendingArea = document.querySelector('#visit-pending');
  pendingFiles().then((files) => {
    if (!pendingArea.isConnected) return;
    const local = files.filter((entry) => entry.key.startsWith(`${plate}/${item.id}/`));
    pendingArea.innerHTML = local.length ? `<p class="hint">${local.length} archivo(s) aún en este dispositivo. Abre la prueba y pulsa «Reintentar archivos pendientes».</p><ul>${local.map((entry) => `<li><a href="${stageLink(item.id, entry.testId)}">Prueba ${escape(entry.testId)} · ${escape(entry.file.name)}</a></li>`).join('')}</ul>` : '<p class="small muted">Sin archivos pendientes de envío en este dispositivo.</p>';
  }).catch((error) => { if (pendingArea.isConnected) pendingArea.textContent = error.message; });
  bind('visit-start', async (data) => {
    await post(stageEndpoint(item, 'datos', plate), { owner: data.owner, executedOn: data.executedOn,
      plannedStart: item.plannedStart, plannedEnd: item.plannedEnd, notes: item.notes });
    if (item.status === 'borrador') await post(stageEndpoint(item, 'flujo', plate), { person: data.owner, action: 'iniciar' });
  }, 'Datos de la visita guardados en el portal.');
}
function renderDocuments(season) {
  const plate = dossier.patente;
  const hash = location.hash;
  const list = dossier.documentos || [];
  const current = list.find((entry) => entry.temporada === season) || list[0];
  const writes = !dossier.cuenta || dossier.cuenta.registra;
  const files = (entries) => entries.map((file) => `<li><a href="${file.ruta}" download>${escape(file.nombre)}</a>
    ${file.fecha ? `<span class="small muted">${escape([file.detalle, file.persona, moment(file.fecha)].filter(Boolean).join(' · '))}</span>` : ''}</li>`).join('');
  app.innerHTML = `<a class="btn back" href="${plateHash(plate)}">Volver al expediente</a>
    <section class="hero detail-hero"><span class="eyebrow">${plate} · ${escape(current?.nombre || '')}</span><h1 id="title">Documentos de la patente</h1>
      <p>Los archivos que adjuntas en cada prueba aparecen aquí en el documento que les corresponde.</p></section>
    <section class="panel"><label class="field"><span>Temporada</span><select id="documents-season">${list.map((entry) => option(entry.temporada, entry.nombre, current.temporada)).join('')}</select></label>
      ${writes && !dossier.cuenta ? field('Adjuntado por', '<input name="person" maxlength="100">') : ''}<p id="document-state" role="status"></p></section>
    ${current ? current.carpetas.map((folder) => `<section class="panel"><h2>${escape(folder.nombre)}</h2><ul class="list documents">${folder.documentos.map((entry) => {
      const stage = dossier.items.find((item) => item.id === entry.etapa);
      const open = writes && ['borrador', 'en-ejecucion'].includes(stage.status);
      return `<li><strong>${entry.numero} ${escape(entry.nombre)}</strong>
        ${entry.archivos.length ? `<ul>${files(entry.archivos)}</ul>` : '<p class="small muted">Sin archivos</p>'}
        ${open ? `<label class="field"><span class="small">Subir archivo</span><input type="file" multiple data-stage="${stage.id}" data-number="${entry.numero}" aria-label="Subir archivo a ${entry.numero} ${escape(entry.nombre)}"></label>` : ''}</li>`;
    }).join('')}</ul>${folder.otros.length ? `<h3>Otros adjuntos</h3><ul>${files(folder.otros)}</ul>` : ''}</section>`).join('') : '<p class="panel hint">Conéctate para ver los documentos.</p>'}`;
  document.querySelector('#documents-season').addEventListener('change', (event) => { location.hash = plateHash(plate, 'documentos', event.target.value); });
  const state = document.querySelector('#document-state');
  app.querySelectorAll('[data-number]').forEach((input) => input.addEventListener('change', async () => {
    const person = dossier.cuenta?.nombre || app.querySelector('[name="person"]').value.trim();
    const chosen = [...input.files];
    const say = (text, error) => { state.textContent = text; message(text, error); };
    if (!person) { input.value = ''; say('Indica quién adjunta los archivos.', true); return; }
    app.querySelectorAll('[data-number]').forEach((other) => { other.disabled = true; });
    try {
      for (const file of chosen) if (!file.size || file.size > 25 * 1024 * 1024) throw new Error(`${file.name}: archivo vacío o mayor a 25 MB.`);
      for (const [index, file] of chosen.entries()) {
        state.textContent = `Enviando archivo ${index + 1} de ${chosen.length}…`;
        const headers = Object.fromEntries(Object.entries({ 'X-File-Name': file.name, 'X-Evidence-Kind': file.type.startsWith('image/') ? 'foto' : 'otra',
          'X-Person': person, 'X-Test-ID': 'doc ' + input.dataset.number }).map(([key, value]) => [key, encodeURIComponent(value)]));
        await api(stageEndpoint({ id: input.dataset.stage }, 'evidencias', plate), { method: 'POST', headers, body: file });
      }
      message(`${chosen.length} archivo(s) guardado(s) en ${input.dataset.number}.`);
    } catch (error) { say(error.message, true); }
    const updated = await api(withPlate('/api/expediente', plate)).catch(() => null);
    if (location.hash !== hash) return;
    if (updated) { const text = state.textContent; dossier = updated; render(false); if (!text.startsWith('Enviando')) document.querySelector('#document-state').textContent = text; }
    else app.querySelectorAll('[data-number]').forEach((other) => { other.disabled = false; });
  }));
}
function route() {
  const [first, ...parts] = location.hash.slice(1).split('/');
  if (!first) return {};
  if (/^[A-Z0-9]{4}-[A-Z0-9]{2}$/.test(first)) {
    return { plate: first, stageId: parts[0], testId: parts[1] };
  }
  if (/^(verano|invierno)\d*-(iq|oq|pq)$/.test(first)) return { plate: pilot, stageId: first, testId: parts[0] };
  return { plate: first };
}
function render(navigate = true) {
  const { stageId, testId } = route();
  const item = dossier.items.find((entry) => entry.id === stageId);
  const test = item?.tests.find((entry) => entry.id === testId);
  if (item && test) {
    const plate = dossier.patente;
    renderTest({ app, items: dossier.items, vehicle: dossier, item, test, plate, stageLink, endpoint: (action) => stageEndpoint(item, action, plate),
      season: item.label, field, option, escape, api, post, message, word, moment, kinds, showDate, account: dossier.cuenta });
  }
  else if (item?.id === 'verano-iq' && testId === 'visita') renderVisit(item);
  else if (stageId === 'documentos') renderDocuments(testId);
  else if (item) detail(item);
  else dashboard();
  applyAccount(dossier.cuenta);
  if (navigate) focusTitle();
}
// Con cuentas del SGC, los nombres salen de la sesión y el servidor los vuelve a fijar.
function applyAccount(account) {
  document.querySelector('#account').hidden = !account;
  if (!account) return;
  document.querySelector('span.local').textContent = 'Cuenta SGC';
  document.querySelector('#account-name').textContent = `${account.nombre} · ${account.rol}`;
  app.querySelectorAll('[name="person"], [name="owner"], [name="verifiedBy"], [name="verifiedOn"]').forEach((input) => {
    if (input.name === 'person' || (input.name === 'owner' && !input.value)) input.value = account.nombre;
    input.readOnly = true;
  });
  if (!account.registra) app.querySelectorAll('form button').forEach((button) => { button.disabled = true; button.title = 'Tu cuenta es de solo lectura'; });
}
function focusTitle() {
  window.scrollTo(0, 0);
  const heading = document.querySelector('#title');
  heading?.setAttribute('tabindex', '-1');
  heading?.focus({ preventScroll: true });
  if (location.hash.endsWith('/captura')) document.querySelector('#visita-terreno')?.scrollIntoView({ block: 'start' });
}
function login() {
  document.querySelector('#account').hidden = true;
  app.innerHTML = `<section class="panel pairing"><h1 id="title">Acceso a calificación de flota</h1>
    <p class="hint">Usa el mismo correo y contraseña del SGC Newtrans.</p>
    <form id="login-form">${field('Correo', '<input name="email" type="email" required maxlength="200" autocomplete="username">')}
    ${field('Contraseña', '<input name="password" type="password" required autocomplete="current-password">')}
    <button type="submit" class="btn primary">Ingresar</button></form></section>`;
  document.querySelector('#login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.target;
    event.submitter.disabled = true;
    try {
      await signIn(form.elements.email.value.trim(), form.elements.password.value);
      window.dispatchEvent(new Event('online')); // actualiza de inmediato el aviso de conexión
      await openDossier();
    } catch (error) { message(error.message, true); }
    finally { event.submitter.disabled = false; }
  });
}
document.querySelector('#logout').addEventListener('click', async () => {
  try { await signOut(); login(); } catch (error) { message(error.message, true); }
});
window.addEventListener('hashchange', openDossier);
async function openDossier() {
  const request = ++navigation;
  const { plate } = route();
  try {
    if (plate) {
      const updated = await api(withPlate('/api/expediente', plate));
      if (request !== navigation) return;
      if (dossier?.patente !== plate) selection = 'todas';
      dossier = updated;
      render();
    } else {
      const updated = await api('/api/flota');
      if (request !== navigation) return;
      fleet = updated;
      dossier = undefined;
      fleetDashboard();
      applyAccount(fleet.cuenta);
      focusTitle();
    }
  } catch (error) {
    if (request !== navigation) return;
    if (error.status !== 401) {
      if (error.status === 403) document.querySelector('#account').hidden = false; // permite salir y entrar con otra cuenta
      app.innerHTML = `<section class="panel"><h1 id="title">No se pudo abrir el expediente</h1>
        <p class="hint">${escape(error.message)}</p><a class="btn" href="#">Volver a la flota</a></section>`;
      focusTitle();
      return;
    }
    if (error.accounts) { login(); return; }
    app.innerHTML = `<section class="panel pairing"><h1 id="title">Acceso a calificación de flota</h1>
      <p class="hint">Ingresa el código que muestra el portal en el notebook.</p>
      <form id="pair-form">${field('Código de acceso', '<input name="code" required maxlength="24" autocomplete="off" autocapitalize="none" spellcheck="false">')}
      <button type="submit" class="btn primary">Abrir plataforma</button></form></section>`;
    const form = document.querySelector('#pair-form');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      event.submitter.disabled = true;
      try {
        await post('/api/acceso', { code: form.elements.code.value });
        await openDossier();
      } catch (error) { message(error.message, true); }
      finally { event.submitter.disabled = false; }
    });
  }
}
openFiles(message);
openDossier();
