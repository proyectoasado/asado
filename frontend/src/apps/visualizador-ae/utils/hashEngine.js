// Motor puro de las tablas hash, con encadenamiento o con direccionamiento
// abierto (sondeo lineal). Igual que los otros motores: genera los pasos de la
// animación y el estado resultante, sin depender de Vue ni del DOM.
//
// La tabla se guarda como el arreglo de sus m casillas, cada una
// { keys: [{ id, value }], deleted }: en encadenamiento, keys es la lista de la
// casilla; en sondeo lineal tiene a lo sumo una clave y deleted marca una
// lápida. Así el tamaño forma parte del estado y deshacer también lo restaura.

import { createNodeId, parseNodeValue } from './linkedListEngine.js';

export const HASH_STRUCTURE = 'hash_table';

// Los mismos límites valida el backend (apps/visualizador-ae/workspaces.js).
export const INITIAL_SIZE = 3;
export const MAX_SIZE = 100;
export const MAX_HASH_KEYS = 30;

export const COLLISION_METHODS = [
  {
    id: 'chaining',
    label: 'Encadenamiento',
    description: 'Cada casilla tiene una lista enlazada simple con las claves que caen en ella.',
    threshold: 1,
    maxThreshold: 3
  },
  {
    id: 'linear',
    label: 'Sondeo lineal',
    description: 'Direccionamiento abierto: si la casilla está ocupada se prueba con la siguiente.',
    threshold: 0.7,
    maxThreshold: 0.9
  }
];
export const MIN_THRESHOLD = 0.5;

export const DEFAULT_HASH_CONFIG = { valueType: 'int', collision: 'chaining', threshold: 1, resizeTo: null };

const methodOf = (collision) => COLLISION_METHODS.find((c) => c.id === collision) || COLLISION_METHODS[0];

export function validThreshold(raw, collision) {
  return typeof raw === 'number' && raw >= MIN_THRESHOLD && raw <= methodOf(collision).maxThreshold;
}

function isPrime(n) {
  for (let d = 2; d * d <= n; d += 1) if (n % d === 0) return false;
  return n > 1;
}

/** Primer primo mayor que 2m, el tamaño sugerido al redimensionar. */
export function nextPrime(m) {
  let p = 2 * m + 1;
  while (!isPrime(p)) p += 1;
  return p;
}

/** Tamaño sugerido, sin pasar del máximo que se dibuja. */
export const suggestedSize = (m) => Math.min(nextPrime(m), m < 97 ? 97 : MAX_SIZE);

/** ¿Se puede pasar de m casillas a size? Tiene que haber al menos una más. */
export const validSize = (size, m) => Number.isInteger(size) && size > m && size <= MAX_SIZE;

export function normalizeHashConfig(cfg) {
  const method = methodOf(cfg?.collision);
  return {
    valueType: 'int',
    collision: method.id,
    threshold: validThreshold(cfg?.threshold, method.id) ? cfg.threshold : method.threshold,
    // Tamaño elegido para la próxima redimensión; null, el sugerido.
    resizeTo: validSize(cfg?.resizeTo, INITIAL_SIZE) ? cfg.resizeTo : null
  };
}

/** h(k) = k mod m, siempre entre 0 y m−1 (también con claves negativas). */
export const hash = (key, m) => ((key % m) + m) % m;

export function createTable(m = INITIAL_SIZE) {
  return Array.from({ length: m }, () => ({ keys: [], deleted: false }));
}

/** Copia de la tabla. Un archivo recién creado no tiene casillas: empieza con 3. */
export function cloneTable(slots) {
  if (!slots?.length) return createTable();
  return slots.map((s) => ({ keys: s.keys.map((k) => ({ id: k.id, value: k.value })), deleted: Boolean(s.deleted) }));
}

export const tableKeys = (slots) => (slots || []).flatMap((s) => s.keys);

/** Número con hasta dos decimales y coma decimal. */
export const formatFactor = (x) => String(Number(x.toFixed(2))).replace('.', ',');

const hashText = (key, m) => `h(${key}) = ${key} mod ${m} = ${hash(key, m)}`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------------------
// Pasos
// ---------------------------------------------------------------------------

function createContext(slots, config, { threshold, size } = {}) {
  const cfg = normalizeHashConfig(config);
  const table = cloneTable(slots);
  const m = table.length;
  return {
    slots: table,
    collision: cfg.collision,
    threshold: validThreshold(threshold, cfg.collision) ? threshold : cfg.threshold,
    // Tamaño al que se pasa si hay que redimensionar.
    size: [size, cfg.resizeTo, suggestedSize(m)].find((s) => validSize(s, m)),
    // Tabla nueva durante una redimensión.
    next: null,
    steps: []
  };
}

/**
 * Agrega un paso con el estado actual.
 * highlights: idClave -> estado. slots: "m:casilla" -> estado.
 * markers: nombre -> "m:casilla".
 */
function emit(ctx, message, { highlights = {}, slots = {}, markers = {} } = {}) {
  const m = ctx.slots.length;
  const n = tableKeys(ctx.slots).length + (ctx.next ? tableKeys(ctx.next).length : 0);
  const alpha = n / m;
  const stats = [
    { label: 'Claves (n)', value: n },
    { label: 'Casillas (m)', value: m },
    { label: 'Factor de carga α = n / m', value: `${n} / ${m} = ${formatFactor(alpha)}`, alert: alpha > ctx.threshold },
    { label: 'Umbral', value: formatFactor(ctx.threshold) }
  ];
  if (ctx.collision === 'linear') stats.push({ label: 'Lápidas', value: ctx.slots.filter((s) => s.deleted).length });
  ctx.steps.push({
    nodes: cloneTable(ctx.slots),
    next: ctx.next ? cloneTable(ctx.next) : null,
    // Lista más larga al empezar la redimensión, lugar que se reserva en las
    // dos tablas para que no se corran a medida que una se vacía.
    reserve: ctx.reserve || 0,
    collision: ctx.collision,
    message,
    highlights: { ...highlights },
    slots: { ...slots },
    markers: { ...markers },
    stats
  });
}

// ---------------------------------------------------------------------------
// Búsqueda, común a las tres operaciones
// ---------------------------------------------------------------------------

// Recorre la lista de la casilla. found: posición en la lista, o −1.
function searchChain(ctx, key) {
  const m = ctx.slots.length;
  const i = hash(key, m);
  const at = `${m}:${i}`;
  const { keys } = ctx.slots[i];
  const base = { slots: { [at]: 'active' }, markers: { 'h(k)': at } };
  emit(ctx, `${hashText(key, m)}: ${keys.length ? `recorremos la lista de la casilla ${i}.` : `la casilla ${i} está vacía (NULL).`}`, base);
  for (let p = 0; p < keys.length; p += 1) {
    const equal = keys[p].value === key;
    emit(
      ctx,
      equal
        ? `${keys[p].value} = ${key}: la clave está en la casilla ${i}.`
        : `${keys[p].value} ≠ ${key}: ${p + 1 < keys.length ? 'seguimos con el próximo nodo.' : 'el próximo es NULL, terminó la lista.'}`,
      { ...base, highlights: { [keys[p].id]: equal ? 'found' : 'active' } }
    );
    if (equal) return { i, found: p, comparisons: p + 1 };
  }
  return { i, found: -1, comparisons: keys.length };
}

// Sondeo lineal desde h(k). found: casilla de la clave, o −1; free: casilla en
// la que iría (la primera lápida del camino o la vacía que cortó el sondeo).
function probe(ctx, key) {
  const m = ctx.slots.length;
  const start = hash(key, m);
  let free = -1;
  for (let j = 0; j < m; j += 1) {
    const i = (start + j) % m;
    const at = `${m}:${i}`;
    const slot = ctx.slots[i];
    const where = j === 0 ? hashText(key, m) : `(${start} + ${j}) mod ${m} = ${i}`;
    const marks = { slots: { [at]: 'active' }, markers: { 'h(k)': `${m}:${start}`, i: at } };
    if (slot.deleted) {
      const first = free === -1;
      if (first) free = i;
      emit(ctx, `${where}: hay una lápida. La clave puede estar más adelante, seguimos.`, marks);
      continue;
    }
    const [item] = slot.keys;
    if (!item) {
      emit(ctx, `${where}: la casilla está vacía, termina el sondeo.`, marks);
      return { found: -1, free: free === -1 ? i : free, tombstone: free !== -1, probes: j + 1 };
    }
    const equal = item.value === key;
    emit(ctx, `${where}: ${equal ? `está ${key}.` : `está ocupada por ${item.value}, probamos con la siguiente.`}`, {
      ...marks, slots: {}, highlights: { [item.id]: equal ? 'found' : 'active' }
    });
    if (equal) return { found: i, free, tombstone: false, probes: j + 1 };
  }
  emit(ctx, `Probamos las ${m} casillas: termina el sondeo.`);
  return { found: -1, free, tombstone: free !== -1, probes: m };
}

// ---------------------------------------------------------------------------
// Redimensión
// ---------------------------------------------------------------------------

// Ubica la clave en la tabla (sin repetidos ni lápidas). Devuelve la casilla.
function place(slots, item, collision) {
  let i = hash(item.value, slots.length);
  if (collision === 'linear') while (slots[i].keys.length) i = (i + 1) % slots.length;
  slots[i].keys.push(item);
  return i;
}

function resize(ctx, size) {
  const m = ctx.slots.length;
  const n = tableKeys(ctx.slots).length;
  const dead = ctx.slots.filter((s) => s.deleted).length;
  emit(ctx, `α = ${n} / ${m} = ${formatFactor(n / m)} supera el umbral de ${formatFactor(ctx.threshold)}: hay que redimensionar.`);
  ctx.reserve = Math.max(1, ...ctx.slots.map((s) => s.keys.length));
  ctx.next = createTable(size);
  emit(
    ctx,
    `Creamos una tabla de ${size} casillas, ${size === nextPrime(m) ? `el primo siguiente a 2 · ${m} = ${2 * m}` : 'el tamaño elegido'}. `
      + `Como m cambia, hay que recalcular h(k) de cada clave.${dead ? ' Las lápidas no se copian.' : ''}`
  );
  ctx.slots.forEach((slot, from) => {
    while (slot.keys.length) {
      const item = slot.keys.shift();
      const home = hash(item.value, size);
      const i = place(ctx.next, item, ctx.collision);
      let detail = '';
      if (i !== home) detail = ` La ${home} está ocupada: por sondeo lineal va a la ${i}.`;
      else if (ctx.next[i].keys.length > 1) detail = ' Va al final de la lista de esa casilla.';
      emit(ctx, `Casilla ${from}: ${hashText(item.value, size)}.${detail}`, {
        highlights: { [item.id]: 'new' }, slots: { [`${m}:${from}`]: 'active' }, markers: { 'h(k)': `${size}:${home}` }
      });
    }
  });
  ctx.slots = ctx.next;
  ctx.next = null;
  ctx.reserve = 0;
  emit(ctx, `La tabla nueva reemplaza a la anterior: α = ${n} / ${size} = ${formatFactor(n / size)}. Redimensionar costó O(n + m).${
    n / size > ctx.threshold ? ' Todavía supera el umbral: la próxima inserción vuelve a redimensionar.' : ''}`);
}

// ---------------------------------------------------------------------------
// Operaciones
// ---------------------------------------------------------------------------

function insert(ctx, item) {
  const { value, id } = item;
  const m = ctx.slots.length;
  if (ctx.collision === 'chaining') {
    const { i, found } = searchChain(ctx, value);
    if (found !== -1) return false;
    const { keys } = ctx.slots[i];
    const last = keys.at(-1);
    keys.push(item);
    emit(
      ctx,
      last
        ? `${value} no está: la agregamos al final de la lista, después de ${last.value}.`
        : `La casilla ${i} pasa a apuntar al nodo nuevo, con ${value}.`,
      { highlights: { [id]: 'new' }, markers: { 'h(k)': `${m}:${i}` } }
    );
    return true;
  }
  const { found, free, tombstone } = probe(ctx, value);
  if (found !== -1) return false;
  ctx.slots[free] = { keys: [item], deleted: false };
  emit(
    ctx,
    tombstone
      ? `${value} no está: la guardamos en la casilla ${free}, la primera lápida que encontramos.`
      : `Guardamos ${value} en la casilla ${free}.`,
    { highlights: { [id]: 'new' }, markers: { 'h(k)': `${m}:${hash(value, m)}`, i: `${m}:${free}` } }
  );
  return true;
}

function remove(ctx, value) {
  const m = ctx.slots.length;
  if (ctx.collision === 'chaining') {
    const { i, found } = searchChain(ctx, value);
    if (found === -1) return false;
    const { keys } = ctx.slots[i];
    const prev = keys[found - 1];
    const next = keys[found + 1]?.value ?? 'NULL';
    emit(
      ctx,
      prev
        ? `El siguiente de ${prev.value} pasa a ser ${next} y se libera el nodo de ${value}.`
        : `Es el primero de la lista: la casilla ${i} pasa a apuntar a ${next} y se libera el nodo de ${value}.`,
      { highlights: { [keys[found].id]: 'removing', ...(prev ? { [prev.id]: 'active' } : {}) }, markers: { 'h(k)': `${m}:${i}` } }
    );
    keys.splice(found, 1);
    emit(ctx, `${value} eliminada de la casilla ${i}.`);
    return true;
  }
  const { found } = probe(ctx, value);
  if (found === -1) return false;
  ctx.slots[found] = { keys: [], deleted: true };
  emit(ctx, `Eliminamos ${value} y dejamos una lápida en la casilla ${found}: si quedara vacía, cortaría el sondeo de las claves que siguen.`, {
    slots: { [`${m}:${found}`]: 'removing' }, markers: { i: `${m}:${found}` }
  });
  return true;
}

/** Operaciones: insert, search, remove y clear. */
export function runHashOperation({ nodes, config, op, params = {} }) {
  const ctx = createContext(nodes, config, params);
  const fail = (error) => ({ ok: false, error });
  const done = (mutates, label, outParams = {}) => ({
    ok: true, nodes: cloneTable(ctx.slots), steps: ctx.steps, mutates, label, params: outParams
  });
  if (op === 'clear') {
    const had = ctx.slots.length !== INITIAL_SIZE || ctx.slots.some((s) => s.keys.length || s.deleted);
    ctx.slots = createTable();
    emit(ctx, had ? `Tabla vaciada: vuelve a ${INITIAL_SIZE} casillas.` : 'La tabla ya estaba vacía.');
    return done(had, 'Vaciar tabla');
  }
  if (!['insert', 'search', 'remove'].includes(op)) return fail('Operación desconocida.');
  const parsed = parseNodeValue(params.value, 'int');
  if (!parsed.ok) return parsed;
  // −0 es 0.
  const value = parsed.value + 0;

  if (op === 'insert') {
    const present = tableKeys(ctx.slots).some((k) => k.value === value);
    const n = tableKeys(ctx.slots).length + 1;
    const m = ctx.slots.length;
    const grows = !present && n / m > ctx.threshold;
    if (!present && n > MAX_HASH_KEYS) return fail(`Límite máximo alcanzado (${MAX_HASH_KEYS} claves).`);
    if (!insert(ctx, { id: createNodeId(), value })) {
      emit(ctx, `${value} ya está en la tabla: no se inserta otra vez.`);
      return done(false, `Insertar: ${value}`);
    }
    const { size, threshold } = ctx;
    if (grows) resize(ctx, size);
    // El umbral y el tamaño quedan en la entrada: al repetirla redimensiona
    // igual que antes.
    return done(true, `Insertar: ${value}${grows ? ` (m pasa de ${m} a ${size})` : ''}`, {
      value, threshold, ...(grows ? { size } : {})
    });
  }

  if (op === 'search') {
    const linear = ctx.collision === 'linear';
    const res = linear ? probe(ctx, value) : searchChain(ctx, value);
    const cost = linear
      ? plural(res.probes, 'casilla probada', 'casillas probadas')
      : plural(res.comparisons, 'comparación', 'comparaciones');
    const m = ctx.slots.length;
    const i = linear ? res.found : res.i;
    const item = res.found === -1 ? null : ctx.slots[i].keys[linear ? 0 : res.found];
    emit(ctx, `${value} ${item ? `está en la casilla ${i}` : 'no está en la tabla'}: ${cost}.`, {
      highlights: item ? { [item.id]: 'found' } : {}, markers: { 'h(k)': `${m}:${hash(value, m)}` }
    });
    return done(false, `Buscar: ${value}`);
  }

  if (!remove(ctx, value)) {
    emit(ctx, `${value} no está en la tabla: no hay nada que eliminar.`);
    return done(false, `Eliminar: ${value}`);
  }
  return done(true, `Eliminar: ${value}`, { value });
}

export function buildIdleHashStep(nodes, config) {
  const ctx = createContext(nodes, config);
  const n = tableKeys(ctx.slots).length;
  emit(ctx, `Tabla hash con ${methodOf(ctx.collision).label.toLowerCase()}: ${n ? plural(n, 'clave', 'claves') : 'vacía'}, h(k) = k mod ${ctx.slots.length}.`);
  return ctx.steps[0];
}

/** Las mismas claves en una tabla nueva, con el método y el umbral de config. */
export function rebuildTable(nodes, config) {
  const { collision, threshold } = normalizeHashConfig(config);
  const keys = tableKeys(nodes);
  let size = nodes?.length || INITIAL_SIZE;
  while (keys.length / size > threshold) size = suggestedSize(size);
  const slots = createTable(size);
  for (const key of keys) place(slots, { ...key }, collision);
  return slots;
}

/** Tabla de ejemplo, con colisiones. */
export function sampleTable(config) {
  const slots = createTable(7);
  for (const value of [10, 24, 5, 12]) place(slots, { id: createNodeId(), value }, normalizeHashConfig(config).collision);
  return slots;
}

/** Datos de una clave, para mostrar al elegirla con un clic. */
export function keyInfo(step, id) {
  for (const slots of [step.nodes, step.next]) {
    const i = (slots || []).findIndex((s) => s.keys.some((k) => k.id === id));
    if (i === -1) continue;
    const { value } = slots[i].keys.find((k) => k.id === id);
    const m = slots.length;
    const away = (i - hash(value, m) + m) % m;
    return `${hashText(value, m)}. ${away ? `Por sondeo lineal quedó en la casilla ${i}, a ${plural(away, 'lugar', 'lugares')} de la suya.` : `Está en su casilla, la ${i}.`}`;
  }
  return '';
}
