// Motor puro del heap binario como cola de prioridad y de top-k, su
// aplicación. Igual que los otros motores: genera los pasos de la animación y
// el estado resultante, sin depender de Vue ni del DOM.
//
// El heap se guarda como el arreglo de claves { id, value }, con índices de 0
// a n−1: los hijos de i están en 2i+1 y 2i+2 y su padre, en (i−1) // 2. El
// árbol casi completo es otra forma de ver ese mismo arreglo.

import { cloneNodes, createNodeId, parseNodeValue } from './linkedListEngine.js';
import { runArrayOperation } from './sortingEngine.js';

export const HEAP_STRUCTURE = 'heap';
export const TOPK_STRUCTURE = 'top_k';

// Los mismos límites valida el backend (apps/visualizador-ae/workspaces.js).
export const MAX_HEAP_NODES = 31;
export const MAX_K = 15;

export const HEAP_KINDS = [
  { id: 'min', label: 'Min-heap', description: 'Cada clave es menor o igual que las de sus hijos: la raíz es el mínimo.' },
  { id: 'max', label: 'Max-heap', description: 'Cada clave es mayor o igual que las de sus hijos: la raíz es el máximo.' }
];

export const TOPK_ORDERS = [
  { id: 'largest', label: 'k mayores', description: 'Con un min-heap de tamaño k: la raíz es la menor de las elegidas.' },
  { id: 'smallest', label: 'k menores', description: 'Con un max-heap de tamaño k: la raíz es la mayor de las elegidas.' }
];

export const DEFAULT_HEAP_CONFIG = { valueType: 'int', kind: 'min' };
export const DEFAULT_TOPK_CONFIG = { valueType: 'int', k: 3, order: 'largest' };

export function normalizeHeapConfig(cfg) {
  return { valueType: 'int', kind: cfg?.kind === 'max' ? 'max' : 'min' };
}

export function normalizeTopKConfig(cfg) {
  const k = Number(cfg?.k);
  return {
    valueType: 'int',
    k: Number.isInteger(k) && k >= 1 && k <= MAX_K ? k : DEFAULT_TOPK_CONFIG.k,
    order: cfg?.order === 'smallest' ? 'smallest' : 'largest'
  };
}

const parentOf = (i) => Math.floor((i - 1) / 2);
// ¿La clave a va más arriba que b? Con claves iguales no hace falta moverlas.
const goesAbove = (kind, a, b) => (kind === 'max' ? a > b : a < b);
const extremeName = (kind) => (kind === 'max' ? 'máximo' : 'mínimo');
const comparative = (kind) => (kind === 'max' ? 'mayor' : 'menor');
const plural = (n) => `${n} clave${n === 1 ? '' : 's'}`;

export function isHeap(list, kind) {
  return (list || []).every((n, i) => i === 0 || !goesAbove(kind, n.value, list[parentOf(i)].value));
}

// ---------------------------------------------------------------------------
// Pasos
// ---------------------------------------------------------------------------

function createContext(heap, kind, topk = null) {
  return { heap: cloneNodes(heap), kind, topk, out: null, steps: [] };
}

/**
 * Agrega un paso con el estado actual.
 * markers: nombre -> índice del arreglo (i, padre, hijo).
 * edge: índice del hijo cuyo enlace con el padre se está comparando.
 * swap: [idQueBaja, idQueSube] cuando el paso es un intercambio.
 */
function emit(ctx, message, { highlights = {}, markers = {}, edge = null, swap = null } = {}) {
  const { heap, topk } = ctx;
  // La raíz no se llama mínimo ni máximo: en medio de una operación puede
  // haber ahí una clave que todavía tiene que bajar.
  const stats = [
    topk
      ? { label: 'Procesados', value: `${topk.done} / ${topk.input.length}` }
      : { label: 'n', value: heap.length },
    { label: 'Raíz A[0]', value: heap[0]?.value ?? '—' }
  ];
  ctx.steps.push({
    // Elementos del archivo: el heap o, en top-k, el arreglo de entrada.
    nodes: cloneNodes(topk ? topk.input : heap),
    heap: cloneNodes(heap),
    kind: ctx.kind,
    // Lugares que se dibujan aunque estén vacíos.
    capacity: topk ? topk.k : Math.max(heap.length, 1),
    input: topk
      ? { items: cloneNodes(topk.input), cursor: topk.cursor, k: topk.k }
      : null,
    // Clave ya extraída, fuera de la estructura.
    out: ctx.out ? { ...ctx.out } : null,
    message,
    highlights: { ...highlights },
    markers: { ...markers },
    edge,
    swap,
    stats
  });
}

function swapKeys(ctx, up, down) {
  const { heap } = ctx;
  [heap[up], heap[down]] = [heap[down], heap[up]];
}

function siftUp(ctx, start) {
  const { heap, kind } = ctx;
  let i = start;
  while (i > 0) {
    const p = parentOf(i);
    const key = heap[i];
    const parent = heap[p];
    const move = goesAbove(kind, key.value, parent.value);
    emit(
      ctx,
      `Padre de [${i}]: (${i} − 1) // 2 = ${p}. ${key.value} ${move ? '' : 'no '}es ${comparative(kind)} que ${parent.value}: `
        + (move ? 'hay que intercambiarlas.' : 'queda en su lugar.'),
      { highlights: { [key.id]: 'active', [parent.id]: move ? 'min' : 'found' }, markers: { i, padre: p }, edge: i }
    );
    if (!move) return;
    swapKeys(ctx, p, i);
    emit(ctx, `Intercambiamos A[${i}] y A[${p}]: ${key.value} sube y ${parent.value} baja.`, {
      highlights: { [key.id]: 'new' }, markers: { i: p }, edge: i, swap: [parent.id, key.id]
    });
    i = p;
  }
  if (start > 0) {
    emit(ctx, `${heap[0].value} llegó a la raíz: no tiene padre con quien comparar.`, {
      highlights: { [heap[0].id]: 'found' }, markers: { i: 0 }
    });
  }
}

function siftDown(ctx) {
  const { heap, kind } = ctx;
  const n = heap.length;
  let i = 0;
  for (;;) {
    const l = 2 * i + 1;
    const r = l + 1;
    const key = heap[i];
    if (l >= n) {
      emit(ctx, `2·${i} + 1 = ${l} está fuera del arreglo (n = ${n}): [${i}] es una hoja y ${key.value} queda ahí.`, {
        highlights: { [key.id]: 'found' }, markers: { i }
      });
      return;
    }
    const best = r < n && goesAbove(kind, heap[r].value, heap[l].value) ? r : l;
    const child = heap[best];
    const children = r < n
      ? `Hijos de [${i}]: 2·${i} + 1 = ${l} y 2·${i} + 2 = ${r}. El ${comparative(kind)} es ${child.value}.`
      : `[${i}] tiene un solo hijo: 2·${i} + 1 = ${l}, con ${child.value}.`;
    const move = goesAbove(kind, child.value, key.value);
    emit(
      ctx,
      `${children} ${child.value} ${move ? '' : 'no '}es ${comparative(kind)} que ${key.value}: `
        + (move ? 'hay que intercambiarlas.' : `${key.value} queda en su lugar.`),
      { highlights: { [key.id]: move ? 'active' : 'found', [child.id]: 'min' }, markers: { i, hijo: best }, edge: best }
    );
    if (!move) return;
    swapKeys(ctx, i, best);
    emit(ctx, `Intercambiamos A[${i}] y A[${best}]: ${key.value} baja y ${child.value} sube.`, {
      highlights: { [key.id]: 'new' }, markers: { i: best }, edge: best, swap: [key.id, child.id]
    });
    i = best;
  }
}

function append(ctx, item) {
  const i = ctx.heap.length;
  ctx.heap.push({ id: item.id, value: item.value });
  emit(
    ctx,
    i === 0
      ? `A[0] = ${item.value}: es la única clave, en la raíz.`
      : `A[${i}] = ${item.value}: la clave nueva va al final del arreglo, el primer lugar libre del último nivel.`,
    { highlights: { [item.id]: 'new' }, markers: { i } }
  );
  siftUp(ctx, i);
}

function extract(ctx) {
  const { heap, kind } = ctx;
  const root = heap[0];
  const name = extremeName(kind);
  emit(ctx, `El ${name} está siempre en la raíz: A[0] = ${root.value}. Lo extraemos.`, {
    highlights: { [root.id]: 'removing' }, markers: { i: 0 }
  });
  const last = heap.pop();
  ctx.out = { ...root, label: kind === 'max' ? 'máx' : 'mín' };
  if (last.id === root.id) {
    emit(ctx, `Era la única clave: ${root.value} sale y el heap queda vacío.`);
    return;
  }
  heap[0] = last;
  emit(
    ctx,
    `A[0] = A[${heap.length}]: la última clave, ${last.value}, pasa a la raíz y n baja a ${heap.length}.`,
    { highlights: { [last.id]: 'new' }, markers: { i: 0 } }
  );
  siftDown(ctx);
  emit(ctx, `Extraído el ${name}, ${root.value}. Ahora el ${name} es ${heap[0].value}.`);
}

// ---------------------------------------------------------------------------
// Heap (cola de prioridad)
// ---------------------------------------------------------------------------

/** Las mismas claves reordenadas como heap (de la mitad del arreglo a la raíz). */
export function rebuildHeap(list, kind) {
  const heap = cloneNodes(list);
  for (let start = parentOf(heap.length - 1); start >= 0; start -= 1) {
    let i = start;
    for (;;) {
      let best = i;
      for (const c of [2 * i + 1, 2 * i + 2]) {
        if (c < heap.length && goesAbove(kind, heap[c].value, heap[best].value)) best = c;
      }
      if (best === i) break;
      [heap[i], heap[best]] = [heap[best], heap[i]];
      i = best;
    }
  }
  return heap;
}

/** Heap de ejemplo. */
export function sampleHeap(kind) {
  return rebuildHeap([20, 35, 12, 8, 50, 3, 27].map((value) => ({ id: createNodeId(), value })), kind);
}

/** Operaciones del heap: insert, extract, peek y clear. */
export function runHeapOperation({ nodes, config, op, params = {} }) {
  const { kind } = normalizeHeapConfig(config);
  const ctx = createContext(nodes, kind);
  const name = extremeName(kind);
  const done = (mutates, label, outParams = {}) => ({
    ok: true, nodes: cloneNodes(ctx.heap), steps: ctx.steps, mutates, label, params: outParams
  });

  if (op === 'insert') {
    const parsed = parseNodeValue(params.value, 'int');
    if (!parsed.ok) return parsed;
    if (ctx.heap.length >= MAX_HEAP_NODES) {
      return { ok: false, error: `Límite máximo alcanzado (${MAX_HEAP_NODES} claves).` };
    }
    const item = { id: createNodeId(), value: parsed.value };
    append(ctx, item);
    emit(ctx, `${item.value} insertado. El ${name} es ${ctx.heap[0].value}.`, { highlights: { [item.id]: 'new' } });
    return done(true, `Insertar: ${item.value}`, { value: item.value });
  }
  if (op === 'extract' || op === 'peek') {
    if (!ctx.heap.length) return { ok: false, error: `El heap está vacío: no hay ${name}.` };
    const root = ctx.heap[0];
    if (op === 'extract') {
      extract(ctx);
      return done(true, `Extraer ${name}: ${root.value}`);
    }
    emit(ctx, `El ${name} es A[0] = ${root.value}: está siempre en la raíz, no hace falta recorrer (O(1)).`, {
      highlights: { [root.id]: 'found' }, markers: { i: 0 }
    });
    return done(false, `Buscar ${name}`);
  }
  if (op === 'clear') {
    const had = ctx.heap.length > 0;
    ctx.heap = [];
    emit(ctx, had ? 'Heap vaciado: n = 0.' : 'El heap ya estaba vacío.');
    return done(had, 'Vaciar heap');
  }
  return { ok: false, error: 'Operación desconocida.' };
}

export function buildIdleHeapStep(nodes, config) {
  const { kind } = normalizeHeapConfig(config);
  const ctx = createContext(nodes, kind);
  const { label } = HEAP_KINDS.find((k) => k.id === kind);
  const n = ctx.heap.length;
  emit(ctx, n ? `${label} con ${plural(n)}. El ${extremeName(kind)} es ${ctx.heap[0].value}.` : `${label} vacío (n = 0).`);
  return ctx.steps[0];
}

// ---------------------------------------------------------------------------
// Top-k: las k claves mayores (o menores) de un arreglo, con un heap de tamaño k
// ---------------------------------------------------------------------------

function createTopKContext(nodes, config) {
  const { k, order } = normalizeTopKConfig(config);
  return createContext([], order === 'largest' ? 'min' : 'max', {
    input: cloneNodes(nodes), k, order, cursor: null, done: 0
  });
}

function runTopK(ctx) {
  const { topk, heap, kind } = ctx;
  const { input, k } = topk;
  const wanted = topk.order === 'largest' ? 'mayores' : 'menores';
  const root = comparative(kind);
  emit(ctx, `Buscamos las ${k} claves ${wanted} con un ${kind}-heap de tamaño ${k}: en la raíz queda la ${root} de las elegidas.`);
  input.forEach((item, i) => {
    topk.cursor = i;
    if (heap.length < k) {
      emit(ctx, `Entrada [${i}] = ${item.value}: el heap tiene ${heap.length} de ${k}, se inserta.`);
      append(ctx, item);
    } else {
      const top = heap[0];
      // Entra si le gana a la raíz, la peor de las elegidas.
      const enters = goesAbove(kind, top.value, item.value);
      const versus = topk.order === 'largest' ? 'mayor' : 'menor';
      emit(
        ctx,
        `Entrada [${i}] = ${item.value}: ${enters ? '' : 'no '}es ${versus} que la raíz, ${top.value}. `
          + (enters ? 'La reemplaza.' : 'Se descarta.'),
        { highlights: { [top.id]: enters ? 'removing' : 'found' }, markers: { i: 0 } }
      );
      if (enters) {
        heap[0] = { id: item.id, value: item.value };
        emit(ctx, `A[0] = ${item.value}: sale ${top.value} y hay que restaurar el heap.`, {
          highlights: { [item.id]: 'new' }, markers: { i: 0 }
        });
        siftDown(ctx);
      }
    }
    topk.done = i + 1;
  });
  topk.cursor = null;
  const result = heap.map((n) => n.value).sort((a, b) => (topk.order === 'largest' ? b - a : a - b));
  emit(ctx, `Las ${k} claves ${wanted} son ${result.join(', ')}. Cada entrada costó a lo sumo O(log k): en total, O(n log k).`, {
    highlights: Object.fromEntries(heap.map((n) => [n.id, 'found']))
  });
}

/**
 * Operaciones de un archivo top-k: "topk" recorre la entrada; las demás
 * (push, removeAt, generate, clear) son las del arreglo y cambian la entrada.
 */
export function runTopKOperation({ nodes, config, op, params = {} }) {
  if (op === 'topk') {
    const ctx = createTopKContext(nodes, config);
    if (ctx.topk.input.length < ctx.topk.k) {
      return { ok: false, error: `La entrada tiene que tener al menos k = ${ctx.topk.k} claves.` };
    }
    runTopK(ctx);
    return { ok: true, nodes: cloneNodes(nodes), steps: ctx.steps, mutates: false, label: 'Buscar top-k', params: {} };
  }
  if (!['push', 'removeAt', 'generate', 'clear'].includes(op)) return { ok: false, error: 'Operación desconocida.' };
  const res = runArrayOperation({ nodes, config: {}, op, params });
  if (!res.ok) return res;
  return { ...res, steps: [{ ...buildIdleTopKStep(res.nodes, config), message: res.steps.at(-1).message }] };
}

export function buildIdleTopKStep(nodes, config) {
  const ctx = createTopKContext(nodes, config);
  const { input, k, order } = ctx.topk;
  const n = input.length;
  emit(ctx, n
    ? `Entrada de ${plural(n)}, para buscar las ${k} ${order === 'largest' ? 'mayores' : 'menores'}.`
    : 'Entrada vacía.');
  return ctx.steps[0];
}
