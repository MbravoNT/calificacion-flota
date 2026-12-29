import { showImages } from './sesion.js';
import { draftKey, rememberForm, pendingFiles, queueFiles, sendFiles } from './campo.js';
import { fillOnce } from './una-vez.js';

const outcomes = {
  pendiente: 'Pendiente', conforme: 'Conforme', 'no-conforme': 'No conforme',
  informativo: 'Informativo registrado', 'no-aplica': 'No aplica',
};
const limitLabels = {
  min: 'Límite inferior aprobado (°C)', max: 'Límite superior aprobado (°C)',
  recovery: 'Tiempo máximo de recuperación aprobado (min)', tolerance: 'Tolerancia aprobada (°C)',
  ref: 'Documento y versión de referencia',
};

function status(result = 'pendiente') {
  return `<span class="pill r-${result}">${outcomes[result]}</span>`;
}

export function testList(item, stageLink) {
  return `<section class="panel test-list"><div class="flex"><h2>Pruebas del protocolo</h2>
    <span class="pill">${item.progress.done} de ${item.progress.total} registradas</span></div>
    ${item.status === 'borrador' ? '<p class="hint">Puedes consultar los criterios ahora. Para registrar resultados, inicia la ejecución.</p><button type="button" class="btn primary" id="go-to-flow">Ir al inicio de ejecución</button>' : ''}
    <ul class="list">${item.tests.map((test) => `<li class="test-list-row">
    <a href="${stageLink(item.id, test.id)}"><span class="test-num">${test.id}</span> ${test.title}</a>
    ${status(item.records[test.id]?.result)}</li>`).join('')}</ul></section>`;
}

export function renderTest({ app, items, vehicle, item, test, plate, stageLink, endpoint, season, field, option, escape, api, post, message, word, moment, kinds, showDate, account }) {
  let record = item.records[test.id] || {};
  let evidence = item.evidence.filter((entry) => entry.testId === test.id);
  const editing = item.status === 'en-ejecucion';
  const localKey = draftKey(plate, item.id, test.id);
  const index = item.tests.findIndex((entry) => entry.id === test.id);
  const adjacent = [[index - 1, 'Anterior'], [index + 1, 'Siguiente']].filter(([at]) => item.tests[at]);
  const draftHeading = `## Prueba ${test.id} · Preparación documental`;
  const draftNotes = item.id === 'verano-oq'
    ? item.notes?.split(/^## /m).find((section) => section.startsWith(draftHeading.slice(3) + '\n'))
    : '';
  const draftParagraphs = draftNotes?.split('\n').slice(1).map((line) => line.trim()).filter(Boolean);
  const disabled = editing ? '' : ' disabled';
  const select = (name, values, value, label, lock = disabled) => `<select name="${name}" aria-label="${escape(label)}"${lock}>${values.map(([key, label]) => option(key, label, value)).join('')}</select>`;
  const text = (name, value = '', max = 250, kind = 'text', label = '', lock = disabled) =>
    `<input name="${name}" value="${escape(value)}" type="${kind === 'date' ? 'date' : 'text'}" ${kind === 'decimal' ? 'inputmode="decimal" placeholder="Ej. 18,5"' : ''} ${label ? `aria-label="${escape(label)}"` : ''} maxlength="${max}"${lock}>`;
  const area = (name, value, rows = 2, max = 3000) => `<textarea name="${name}" rows="${rows}" maxlength="${max}"${disabled}>${escape(value)}</textarea>`;
  const measurement = (name, spec, value, label) => spec.kind === 'si-no'
    ? select(name, [['', 'Selecciona'], ['si', 'Sí'], ['no', 'No']], value, label)
    : text(name, value, 250, spec.kind, label).replace(/>$/, spec.hint ? ` placeholder="${escape(spec.hint)}">` : '>');
  const choices = Object.entries(outcomes).filter(([key]) => test.informative ? key !== 'conforme' : key !== 'informativo');
  const checkTable = `<div class="check-grid">${test.checks.map((check) => {
    const value = record.checks?.[check.id] || {};
    const opts = [['', 'Pendiente'], ['si', 'Sí'], ['no', 'No'], ['no-aplica', 'No aplica']];
    if (check.informative) opts.splice(1, 0, ['registrado', 'Registrado']);
    return `<div class="check-row"><div><strong>${escape(check.label)}</strong>
      <p class="muted small">${escape(check.spec)}${check.informative ? ' (informativo)' : ''}</p></div>
      ${field('Valor o hallazgo', text(`check|${check.id}|value`, value.value, 450))}
      ${field('Cumplimiento', select(`check|${check.id}|status`, opts, value.status, check.label))}
      <div class="check-justification"><label class="field" ${value.status === 'no-aplica' ? '' : 'hidden'}>
      <span>Justificación de No aplica</span>${text(`check|${check.id}|justification`, value.justification, 350)}</label></div></div>`;
  }).join('')}</div>`;
  const details = test.groups.map((group) => {
    const values = record.values?.[group.id] || {};
    return `<details class="test-detail" ${group.optional ? 'id="visita-terreno" open' : Object.keys(values).length && test.groups.length <= 4 ? 'open' : ''}>
      <summary>${escape(group.title)} <span class="muted small">${Object.keys(values).length ? '· Con datos' : record.groupNotes?.[group.id] ? '· Con observación' : ''}</span></summary>
      ${group.fields ? `<div class="grid-form measurements">${group.fields.map((entry) =>
        field(escape(entry.label), measurement(`value|${group.id}|${entry.id}`, { ...entry, hint: entry.id.startsWith('doc-') ? 'Código, versión, fecha o archivo' : entry.hint }, values[entry.id], entry.label))).join('')}</div>`
        : `<div class="table-scroll" tabindex="0" aria-label="${escape(group.title)}"><table class="measurement-table"><thead><tr>
        ${group.columns.map((column) => `<th scope="col">${escape(column.label)}</th>`).join('')}</tr></thead>
        <tbody>${group.rows.map((row, index) => `<tr>${group.columns.map((column, col) => {
          const key = `${index}-${col}`;
          return column.fixed
            ? `<td>${escape(row[col])}</td>`
            : `<td>${measurement(`value|${group.id}|${key}`, column, values[key] ?? row[col],
              `${column.label}, fila ${index + 1}`)}</td>`;
        }).join('')}</tr>`).join('')}</tbody></table></div>`}
      <div class="measurements">${field('Observación del bloque o motivo si queda sin datos', area('groupNote|' + group.id, record.groupNotes?.[group.id], 2, 600))}</div>
      </details>`;
  }).join('');
  const resultText = () => `Resultado guardado: ${outcomes[record.result || 'pendiente']}` +
    (record.withinRange === true ? ' · Mínima y máxima en rango' : record.withinRange === false ? ' · Temperatura fuera del rango' : '') +
    (record.outsideApproved ? ' · Se superó el límite aprobado de recuperación o tolerancia' : '');
  app.innerHTML = `<nav class="actions back" aria-label="Navegación de la prueba"><a class="btn" href="${stageLink(item.id)}">Volver al protocolo ${item.type}</a>
    ${test.visit ? `<a class="btn" href="${stageLink(item.id, 'visita')}">Volver al checklist</a>` : ''}
    ${adjacent.map(([at, label]) => `<a class="btn" href="${stageLink(item.id, item.tests[at].id)}">${label}: ${item.tests[at].id}</a>`).join('')}</nav>
    <section class="hero detail-hero"><div class="hero-inner"><div>
      <span class="eyebrow">${escape(plate)} · ${season} · ${item.type} ${test.id}</span>
      <h1 id="title" class="test-title">${escape(test.title)}</h1>
      <p>${item.code} · Sección ${test.source}</p></div>${word(item)}</div></section>
    <section class="panel criterion"><h2>Criterio de aceptación</h2><p>${escape(test.criterion)}</p>
    ${test.informative ? '<p class="hint">Prueba informativa. Registra los resultados observados.</p>' : ''}
    ${test.instructions.length ? `<details class="test-detail"><summary>Objetivo y método del Word</summary>
      <ul class="instructions">${test.instructions.map((part) => `<li>${escape(part.replace(/^• /, ''))}</li>`).join('')}</ul></details>` : ''}</section>
    ${editing ? '' : '<p class="panel hint">Consulta del registro. La edición está disponible cuando la etapa está en ejecución.</p>'}
    ${draftParagraphs?.length ? `<section class="panel"><h2>Preparación documental</h2>
      ${draftParagraphs.map((line) => `<p>${escape(line)}</p>`).join('')}
      <a class="btn" href="${stageLink(item.id)}">Ver notas del OQ</a></section>` : ''}
    <nav class="actions field-shortcuts" aria-label="Secciones del registro"><a class="btn" href="#mediciones" data-section="mediciones">Mediciones</a><a class="btn" href="#verificaciones" data-section="verificaciones">Verificaciones</a><a class="btn" href="#resultado" data-section="resultado">Resultado</a><a class="btn" href="#evidencias" data-section="evidencia-prueba">Fotos y archivos</a></nav>
    <p id="ya-ingresado" class="panel hint" role="status" hidden></p>
    <form id="execution-form" autocomplete="off">
      ${test.limits ? `<section class="panel"><h2>Límites aprobados para esta ejecución</h2>
        <p class="hint">Toma los valores de la especificación o protocolo aprobado y registra la referencia.</p>
        <div class="grid-form">${test.limits.map((key) => field(limitLabels[key],
          text('limit|' + key, record.limits?.[key], key === 'ref' ? 400 : 40, key === 'ref' ? 'text' : 'decimal'), key === 'ref')).join('')}
        ${(test.observed || []).map(({ key, label }) => field(key === 'recovery' ? label + ' o sin excursión' : label,
          key === 'recovery' ? text('observed|' + key, record.observed?.[key] === 'sin-excursion' ? 'Sin excursión' : record.observed?.[key], 40) :
            text('observed|' + key, record.observed?.[key], 40, 'decimal'))).join('')}</div></section>` : ''}
      ${test.groups.length ? `<section class="panel" id="mediciones"><h2>Mediciones y registros</h2><p class="hint">${test.visit ? 'Ingresa los datos de terreno o las referencias de los documentos revisados. Guarda la prueba para retomar desde otro equipo.' : 'Abre cada bloque para ingresar los datos. Adjunta las series originales del registrador como evidencia.'}</p>${details}</section>` : ''}
      <section class="panel" id="verificaciones"><h2>Verificaciones del protocolo</h2>${checkTable}</section>
      <section class="panel" id="resultado"><h2>Resultado de la prueba</h2><div class="grid-form">
      ${field('Realizado por', text('person', record.person || item.owner, 100))}
      ${field('Fecha de ejecución', text('executedOn', record.executedOn, 10, 'date'))}
      ${field('Verificado por', text('verifiedBy', record.verifiedBy, 100))}
      ${field('Fecha de verificación', text('verifiedOn', record.verifiedOn, 10, 'date'))}
      ${field('Resultado', select('result', choices, record.result || 'pendiente', 'Resultado de la prueba'), true)}
      ${field('Referencia de documentación revisada', text('reference', record.reference, 500), true)}
      ${field('Observaciones', area('notes', record.notes), true)}
      ${field('Desviación y acción correctiva o referencia', area('deviation', record.deviation, 2, 450), true)}
      <label class="field span" id="reason-field"><span>Motivo de la corrección</span>${text('reason', '', 500)}</label>
      </div></section>
      <div class="save-tray panel${editing ? '' : ' viewing'}"><span id="saved-result" role="status">${resultText()}</span>
      ${editing && account ? '<button class="btn" type="button" id="verify-test" hidden>Verificar esta prueba</button>' : ''}
      ${editing ? '<div class="actions"><button class="btn" type="submit" value="pendiente">Guardar avance pendiente</button><button class="btn primary" type="submit" value="resultado">Guardar resultado</button></div>' : ''}</div>
    </form>
    <section class="panel" id="evidencia-prueba"><h2>Evidencias de esta prueba</h2>${test.visit?.photos ? `<p class="hint">${escape(test.visit.photos)}</p>` : ''}<div id="proof-list"></div>
    ${editing ? `<form id="test-proof" class="grid-form">
      ${field('Tipo de evidencia', select('kind', Object.entries(kinds), test.visit?.photos ? 'foto' : test.visit ? 'otra' : 'temperatura', 'Tipo de evidencia'))}
      ${field('Adjuntado por', `<input name="person" value="${escape(record.person || item.owner)}" maxlength="100" required>`)}
      <label class="field span" id="test-serial" hidden><span>Número de serie de la sonda</span><input name="serial" maxlength="100"></label>
      ${field('Archivos (máximo 25 MB cada uno)', '<input name="file" type="file" multiple>', true)}
      <label class="field span camera-field"><span>Tomar una fotografía con el celular</span><input name="camera" type="file" accept="image/*" capture="environment"></label>
      <p class="hint span">Selecciona varias fotos o documentos, o toma una foto. Al enviarlos se protegen primero en este dispositivo y luego se adjuntan a esta prueba.</p>
      <button class="btn primary span" type="submit">Guardar y enviar archivos</button></form>` : ''}<p id="upload-state" role="status"></p><div id="pending-files"></div>${editing ? '<button class="btn" type="button" id="retry-files">Reintentar archivos pendientes</button><button class="btn" type="button" id="download-draft">Descargar copia del borrador</button>' : ''}</section>`;
  const renderFiles = () => {
    app.querySelector('#proof-list').innerHTML = evidence.length ? `<ul class="list files">${evidence.map((entry) => `<li>
      ${entry.mime?.startsWith('image/') ? `<a href="${endpoint(`evidencias/${entry.id}`)}&vista=1" target="_blank" rel="noopener"><img class="proof-thumbnail" data-src="${endpoint(`evidencias/${entry.id}`)}&vista=1" alt="${escape(entry.name)}"></a>` : ''}<strong><a href="${endpoint(`evidencias/${entry.id}`)}" download>${escape(entry.name)}</a></strong>
      <p class="small muted">${kinds[entry.kind]}${entry.serial ? ' · Serie ' + escape(entry.serial) : ''} · ${escape(entry.person)} · ${moment(entry.at)}</p></li>`).join('')}</ul>`
      : '<p class="hint">Agrega aquí los archivos que respaldan el resultado.</p>';
    showImages(app);
  };
  renderFiles();
  app.querySelectorAll('[data-section]').forEach((link) => link.addEventListener('click', (event) => {
    event.preventDefault();
    app.querySelector('#' + link.dataset.section)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }));
  if (!editing) return;
  const execution = app.querySelector('#execution-form');
  const recovery = rememberForm(execution, localKey, record.revision, (text) => {
    if (execution.isConnected) app.querySelector('#saved-result').textContent = text;
  });
  const sources = fillOnce(execution, { items, vehicle, item, test }, (record.result || 'pendiente') === 'pendiente');
  if (sources.length) {
    const notice = app.querySelector('#ya-ingresado');
    notice.hidden = false;
    notice.textContent = `Los campos en verde se llenaron con lo que ya habías ingresado en: ${sources.join(', ')}. Revísalos, corrige lo que haga falta y guarda.`;
  }
  app.querySelector('#download-draft').addEventListener('click', () => recovery.download());
  const updateJustification = () => app.querySelectorAll('.check-row').forEach((row) => {
    row.querySelector('.check-justification label').hidden = row.querySelector('select').value !== 'no-aplica';
  });
  execution.addEventListener('change', updateJustification);
  updateJustification();
  const updateReason = () => { app.querySelector('#reason-field').hidden = !record.result || record.result === 'pendiente'; };
  updateReason();
  const verify = app.querySelector('#verify-test');
  const updateVerify = () => {
    if (!account) return;
    verify.hidden = !record.result || record.result === 'pendiente' || Boolean(record.verifiedBy) || record.person === account.nombre;
    execution.elements.person.value = record.person || account.nombre;
    execution.elements.verifiedBy.value = record.verifiedBy || '';
    execution.elements.verifiedOn.value = record.verifiedOn || '';
  };
  updateVerify();
  verify?.addEventListener('click', async () => {
    verify.disabled = true;
    try {
      record = (await post(endpoint('verificar'), { testId: test.id, revision: record.revision })).record;
      recovery.saved(record.revision, recovery.snapshot());
      updateVerify();
      app.querySelector('#saved-result').textContent = resultText();
      message('Prueba verificada a tu nombre.');
    } catch (error) { message(error.message, true); }
    finally { verify.disabled = false; }
  });
  execution.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = { testId: test.id, revision: recovery.revision(), checks: {}, values: {}, groupNotes: {}, limits: {}, observed: {} };
    for (const [name, value] of new FormData(execution)) {
      const [section, key, property] = name.split('|');
      if (section === 'check') (payload.checks[key] ??= {})[property] = value;
      else if (section === 'value') (payload.values[key] ??= {})[property] = value;
      else if (section === 'limit') payload.limits[key] = value;
      else if (section === 'groupNote') payload.groupNotes[key] = value;
      else if (section === 'observed') payload.observed[key] = key === 'recovery' && /^sin excursi[oó]n$/i.test(value.trim()) ? 'sin-excursion' : value;
      else payload[name] = value;
    }
    if (e.submitter?.value === 'pendiente') { payload.result = 'pendiente'; execution.elements.result.value = 'pendiente'; }
    const submitted = recovery.snapshot();
    const buttons = [...execution.querySelectorAll('button')];
    buttons.forEach((button) => button.disabled = true);
    try {
      const response = await post(endpoint('prueba'), payload);
      record = response.record;
      const clean = recovery.saved(record.revision, submitted);
      if (execution.isConnected) app.querySelector('#saved-result').textContent = clean ? resultText() + ' · Guardado en el portal' : 'Quedan cambios nuevos en el borrador de este dispositivo';
      if (clean) execution.elements.reason.value = '';
      updateReason();
      updateVerify();
      message('Prueba guardada en el portal.');
    } catch (error) { message(error.message, true); }
    finally { buttons.forEach((button) => button.disabled = false); }
  });
  const upload = app.querySelector('#test-proof');
  const serial = app.querySelector('#test-serial');
  const uploadStatus = app.querySelector('#upload-state');
  const setUploadState = (text) => { if (uploadStatus.isConnected) uploadStatus.textContent = text; };
  const updateUpload = () => {
    const required = upload.elements.kind.value === 'certificado';
    serial.hidden = !required;
    upload.elements.serial.required = required;
    upload.elements.file.accept = upload.elements.kind.value === 'foto' ? 'image/*' : '';
    upload.querySelector('.camera-field').hidden = upload.elements.kind.value !== 'foto';
  };
  upload.elements.kind.addEventListener('change', updateUpload);
  updateUpload();
  async function renderPending() {
    const entries = await pendingFiles(localKey);
    if (!upload.isConnected) return;
    app.querySelector('#pending-files').innerHTML = entries.length
      ? `<p class="hint">${entries.length} archivo(s) protegido(s) en este dispositivo; falta confirmación del portal.</p><ul>${entries.map((entry) => `<li>${escape(entry.file.name)} · ${escape(entry.person)}</li>`).join('')}</ul>` : '';
    app.querySelector('#retry-files').hidden = !entries.length;
  }
  let sending = false;
  async function synchronize() {
    if (sending) return;
    sending = true;
    try {
      const { sent, result } = await sendFiles(localKey, api, setUploadState);
      if (result) evidence = result.evidence.filter((entry) => entry.testId === test.id);
      if (upload.isConnected) renderFiles();
      setUploadState(sent ? `${sent} archivo(s) confirmado(s) en el portal.` : 'No hay archivos pendientes.');
    } catch (error) {
      setUploadState(`Archivos conservados en este dispositivo. ${error.message}`);
    } finally { sending = false; await renderPending().catch((error) => setUploadState(error.message)); }
  }
  app.querySelector('#retry-files').addEventListener('click', synchronize);
  const reconnect = () => { if (upload.isConnected) synchronize(); };
  window.addEventListener('online', reconnect);
  window.addEventListener('hashchange', () => window.removeEventListener('online', reconnect), { once: true });
  renderPending().catch((error) => setUploadState(error.message));
  upload.addEventListener('submit', async (event) => {
    event.preventDefault();
    const files = [...upload.elements.file.files, ...upload.elements.camera.files];
    if (!files.length) { message('Selecciona un archivo o toma una fotografía.', true); return; }
    const person = upload.elements.person.value.trim() || execution.elements.person.value.trim();
    if (!person) { message('Indica quién adjunta los archivos.', true); return; }
    const button = event.submitter;
    button.disabled = true;
    try {
      // Validate the whole selection before consuming any input.
      for (const file of files) if (!file.size || file.size > 25 * 1024 * 1024) throw new Error(`${file.name}: archivo vacío o mayor a 25 MB.`);
      await queueFiles(localKey, endpoint('evidencias'), files, {
        kind: upload.elements.kind.value, person, testId: test.id,
        serial: upload.elements.kind.value === 'certificado' ? upload.elements.serial.value.trim() : '',
      });
      upload.elements.file.value = '';
      upload.elements.camera.value = '';
      await renderPending();
      await synchronize();
    } catch (error) { message(error.message, true); await renderPending().catch(() => {}); }
    finally { button.disabled = false; }
  });
}
