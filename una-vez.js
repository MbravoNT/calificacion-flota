// Cada dato se escribe una vez: lo que ya está en otra parte del expediente se propone, visible y editable.
// Nunca se copian mediciones, cumplimiento, resultados, verificaciones ni archivos de una prueba a otra.
const visit = 'visita-terreno';
const name = (ref) => ref.startsWith('c') ? `check|${ref}|value` : `value|${ref.replace('.', '|').replace(/^v\|/, visit + '|')}`;
const same = (groups, fields) => fields.map((field) => groups.map((group) => `${group}.${field}`));
const rows = (count, make) => Array.from({ length: count }, (_, row) => make(row));
const period = ['inicio', 'termino', 'periodo'];

// Dentro de una misma prueba: el mismo dato pedido en varios lugares.
const load = (route, hours, conditions, distributions, averages, visits) => [
  ...same(distributions, ['r1', 'r3']), [...distributions.map((group) => group + '.r2'), conditions + '.r8'],
  [conditions + '.r6', hours + '.r2'], ...averages,
  ...rows(4, (row) => [`${route}.${row}-1`, ...visits.map((group) => `${group}.${row}-0`)]),
  ...rows(4, (row) => visits.slice(1).map((group) => `${group}.${row}-1`)), ...rows(4, (row) => visits.slice(1).map((group) => `${group}.${row}-2`)),
];
export const twins = {
  'iq 9.1': [['c7-8', 'v.vin'], ['c7-9', 'v.exterior'], ['c7-10', 'v.interior'], ['c7-11', 'v.carga'], ['c7-12', 'v.alimentacion'], ['c7-14', 'v.aislante']],
  'iq 9.2': [['c8-6', 'v.condensador'], ['c8-7', 'v.evaporador'], ['c8-8', 'v.ventiladores'], ['c8-9', 'v.tipo'], ['c8-10', 'v.potencia'], ['c8-11', 'v.volumen']],
  'oq 9.8': [...same(['t19', 't22', 't24'], period), ['t19.r1', 't21.r1'], ['t22.r1', 't23.r1']],
  'oq 9.9': [...same(['t32', 't35', 't37'], period), ['t32.r1', 't34.r1'], ['t35.r1', 't36.r1'], ['t29.r6', 't31.r2']],
  'oq 9.11': [['t45.r2', 't46.r1'], ['t45.r6', 't46.r6']],
  'oq 9.12': [['t49.r2', 't50.r1'], ['t49.r6', 't50.r6']],
  'pq 9.2': load('t17', 't19', 't16', ['t21', 't27', 't31', 't37', 't41'], [['t21.r4', 't25.r1'], ['t27.r4', 't29.r1'], ['t31.r4', 't35.r1'], ['t37.r4', 't39.r1']], ['t43', 't45', 't47', 't49']),
  'pq 9.3': load('t58', 't60', 't57', ['t62', 't68', 't72', 't78', 't82'], [['t62.r4', 't66.r1'], ['t68.r4', 't70.r1'], ['t72.r4', 't76.r1'], ['t78.r4', 't80.r1']], ['t84', 't86', 't88', 't90']),
  'pq 9.5': [...same(['t104', 't106', 't108'], ['r2', 'r6']), ...same(['t112', 't114', 't116'], ['r2', 'r6'])],
};

// Entre pruebas de una misma temporada: equipos, especificaciones, ruta y período del mismo estudio.
const pick = (from, pairs) => pairs.map(([target, source]) => [target, from, source]);
const pairs = (target, source, fields) => fields.map((field) => [`${target}.${field}`, `${source}.${field}`]);
const cells = (count, columns) => rows(count, (row) => columns.map((column) => `${row}-${column}`)).flat();
export const earlier = {
  'oq 9.3': pick('oq 9.2', [['c8-7', 'c6-6']]),
  'oq 9.4': pick('iq 9.10', [['c9-1', 'c16-1']]),
  'oq 9.9': pick('oq 9.8', [...pairs('t28', 't17', cells(38, [2, 3, 4, 5, 6, 7])), ...pairs('t29', 't18', ['r1', 'r2', 'r3'])]),
  'oq 9.10': [...pick('oq 9.8', pairs('t40', 't19', period)), ...pick('oq 9.9', pairs('t42', 't32', period))],
  'pq 9.2': pick('oq 9.9', [...pairs('t16', 't29', ['r2', 'r3', 'r4', 'r5']), ...pairs('t17', 't30', cells(4, [1, 2]))]),
  'pq 9.3': pick('pq 9.2', [...pairs('t57', 't16', ['r1', 'r2', 'r3', 'r4', 'r5']), ...pairs('t58', 't17', cells(4, [1, 2])),
    ...rows(11, (row) => [2, 3, 4, 6].map((column) => [`t55.${row}-${column}`, row < 6 ? `t12.${row}-${column}` : `t14.${row - 6}-${column}`])).flat()]),
  'pq 9.4': [...pick('pq 9.2', pairs('t94', 't21', ['r1', 'r2', 'r3'])), ...pick('pq 9.3', pairs('t98', 't62', ['r1', 'r2', 'r3']))],
};

export const read = (record, field) => {
  const [section, key, property] = field.split('|');
  return (section === 'check' ? record?.checks?.[key]?.[property] : section === 'limit' ? record?.limits?.[key] : record?.values?.[key]?.[property]) || '';
};
const parts = (id) => { const [, season, year, type] = id.match(/^([a-z]+)(\d*)-(\w+)$/); return { season, year, type }; };

// Datos ya guardados que esta prueba vuelve a pedir: { campo: [valor, de dónde viene] }
export function known({ items, item, test, vehicle }) {
  const { season, year, type } = parts(item.id);
  const out = {};
  const add = (field, value, from) => { if (value && !out[field]) out[field] = [value, from]; };
  for (const [target, source, field] of earlier[`${type} ${test.id}`] || []) {
    const [stage, id] = source.split(' ');
    const origin = items.find((entry) => entry.id === `${season}${year}-${stage}`) || items.find((entry) => entry.id === `verano${year}-${stage}`);
    add(name(target), read(origin?.records[id], name(field)), `${origin?.type} ${id}`);
  }
  for (const key of test.limits || []) for (const other of item.tests) {
    if (other.id !== test.id) add('limit|' + key, item.records[other.id]?.limits?.[key], `${item.type} ${other.id}`);
  }
  if (type === 'iq' && ['9.1', '9.2'].includes(test.id)) {
    // Características del vehículo y del equipo: no cambian con la temporada.
    const fields = [...test.checks.map(({ id }) => name(id)), ...test.groups.flatMap((group) => group.fields.filter(({ id }) => !/^(doc-|momento|instrumento)/.test(id)).map(({ id }) => `value|${group.id}|${id}`))];
    for (const other of items) if (other.id !== item.id && other.type === item.type) for (const field of fields) add(field, read(other.records[test.id], field), `${other.type} ${test.id} ${other.label}`);
    if (test.id === '9.1') [['c7-1', vehicle.patente], ['c7-2', vehicle.marca], ['c7-3', vehicle.modelo]].forEach(([id, value]) => add(name(id), value, 'la lista de flota'));
  }
  add('executedOn', item.executedOn, 'los datos de la etapa');
  return out;
}

// Llena los campos vacíos del formulario y mantiene iguales los que piden lo mismo. Lo distinto que ya se escribió no se toca.
export function fillOnce(form, context, fill) {
  const key = `${parts(context.item.id).type} ${context.test.id}`;
  const control = (field) => form.elements.namedItem(field);
  const sets = (twins[key] || []).map((set) => set.map(name));
  const derived = [
    ...(key === 'iq 9.1' ? [[name('v.modelo'), () => ['c7-2', 'c7-3'].map((id) => control(name(id)).value.trim()).filter(Boolean).join(' ')]] : []),
    [name('v.momento'), () => form.elements.executedOn.value.split('-').reverse().join('/')],
  ].filter(([field]) => control(field)).map(([field, value]) => ({ field, value, last: value() }));
  // Las tablas de destinos traen el número de fila como valor inicial.
  const blank = (input) => !input.value.trim() || (/\|\d-0$/.test(input.name) && /^\d$/.test(input.value));
  const put = (input, value) => {
    if (input.inputMode === 'decimal' && !/^[+-]?\d+([.,]\d+)?$/.test(value.trim())) return false;
    input.value = value.slice(0, input.maxLength > 0 ? input.maxLength : undefined);
    input.classList.toggle('ya-ingresado', Boolean(value));
    return true;
  };
  const sources = new Set();
  if (fill) {
    for (const [field, [value, from]] of Object.entries(known(context))) {
      const input = control(field);
      if (input && blank(input) && put(input, value)) { input.title = 'Ya ingresado en ' + from; sources.add(from); }
    }
    for (const set of sets) {
      const first = set.map(control).find((input) => !blank(input));
      if (first) for (const field of set) if (blank(control(field)) && put(control(field), first.value)) sources.add('esta misma prueba');
    }
    for (const item of derived) { item.last = item.value(); if (item.last && blank(control(item.field)) && put(control(item.field), item.last)) sources.add('esta misma prueba'); }
  }
  const last = new Map(sets.flat().map((field) => [field, control(field).value]));
  form.addEventListener('input', ({ target }) => {
    target.classList.remove('ya-ingresado');
    const set = sets.find((fields) => fields.includes(target.name));
    if (set) {
      const before = last.get(target.name);
      for (const field of set) if (field !== target.name && (blank(control(field)) || control(field).value === before)) put(control(field), target.value) || (target.value ? 0 : control(field).value = '');
      for (const field of set) last.set(field, control(field).value);
    }
    for (const item of derived) if (item.field !== target.name) {
      const value = item.value();
      if (value !== item.last && (blank(control(item.field)) || control(item.field).value === item.last)) put(control(item.field), value);
      item.last = value;
    }
  }, true); // antes de que se guarde el borrador del dispositivo
  return [...sources];
}
