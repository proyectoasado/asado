// Motor puro de ordenamiento sobre un arreglo de enteros: genera los pasos de
// animación de los algoritmos cuadráticos (selección, inserción y burbuja,
// esta con o sin corte temprano) y las operaciones para editar el arreglo.
// No depende de Vue ni del DOM.
//
// Un paso tiene:
// - items: el arreglo por posición ({ id, value } o null: el hueco que deja la
//   clave levantada en inserción). Los id son estables, así el visor anima
//   cada elemento cuando cambia de lugar.
// - lifted: el elemento que se sacó del arreglo (la clave de inserción), con
//   la posición sobre la que está ({ id, value, at }).
// - markers: índices i, j, min (o max) y la clave.
// - highlights: estado de cada elemento por id (compare, swap, min, key).
// - sorted: posiciones ya en su lugar definitivo; partial: tramo ordenado
//   entre sí pero no definitivo (inserción).
// - counters: comparaciones, intercambios y desplazamientos acumulados.
// - vars: variables del algoritmo para mostrar (por ejemplo, intercambio).

import { cloneNodes, createNodeId, parseNodeValue } from './linkedListEngine.js';

export const ARRAY_STRUCTURE = 'array_sort';
export const MAX_ARRAY_ELEMENTS = 30;
export const DEFAULT_GENERATE_SIZE = 10;

export const SORT_ALGORITHMS = [
  {
    id: 'selection',
    label: 'Selección',
    description: 'En cada pasada busca el mínimo del tramo sin ordenar y lo lleva a su lugar con un intercambio.'
  },
  {
    id: 'insertion',
    label: 'Inserción',
    description: 'Toma cada elemento (key) y lo inserta en el tramo ya ordenado, desplazando los mayores a la derecha.'
  },
  {
    id: 'bubble',
    label: 'Burbuja',
    description: 'Compara pares vecinos y los intercambia si están en orden inverso; el mayor sube al final en cada pasada.'
  }
];

export const GENERATE_KINDS = [
  { id: 'random', label: 'Al azar' },
  { id: 'sorted', label: 'Ordenado' },
  { id: 'reversed', label: 'Invertido' },
  { id: 'nearly', label: 'Casi ordenado' }
];

export const DEFAULT_SORT_CONFIG = { valueType: 'int', algorithm: 'selection', earlyExit: true, order: 'asc' };

export function normalizeSortConfig(raw) {
  return {
    valueType: 'int',
    algorithm: SORT_ALGORITHMS.some((a) => a.id === raw?.algorithm) ? raw.algorithm : 'selection',
    earlyExit: raw?.earlyExit === undefined ? true : Boolean(raw.earlyExit),
    order: raw?.order === 'desc' ? 'desc' : 'asc'
  };
}

export function algorithmLabel(algorithm) {
  return SORT_ALGORITHMS.find((a) => a.id === algorithm)?.label || algorithm;
}

export function sortRunLabel({ algorithm, earlyExit, order }) {
  const extra = algorithm === 'bubble' ? (earlyExit ? ', con corte temprano' : ', sin corte temprano') : '';
  return `Ordenar: ${algorithmLabel(algorithm)}${extra} (${order === 'desc' ? 'descendente' : 'ascendente'})`;
}

function makeStep(items, {
  message,
  lifted = null,
  markers = {},
  highlights = {},
  sorted = [],
  partial = null,
  counters = { comparisons: 0, swaps: 0, shifts: 0 },
  vars = null
} = {}) {
  return {
    items: items.map((x) => (x ? { id: x.id, value: x.value } : null)),
    // Para el visor y las descargas: los elementos que están en el arreglo.
    nodes: items.filter(Boolean).map((x) => ({ id: x.id, value: x.value })),
    message,
    lifted: lifted ? { ...lifted } : null,
    markers: { ...markers },
    highlights: { ...highlights },
    sorted: [...sorted],
    partial: partial ? { ...partial } : null,
    counters: { ...counters },
    vars: vars ? { ...vars } : null
  };
}

export function buildIdleArrayStep(nodes, message) {
  const n = (nodes || []).length;
  return makeStep(cloneNodes(nodes), {
    message: message || (n ? `Arreglo de ${n} elemento${n === 1 ? '' : 's'}.` : 'Arreglo vacío.')
  });
}

const range = (from, to) => Array.from({ length: Math.max(0, to - from) }, (_, k) => from + k);

// ---------------------------------------------------------------------------
// Algoritmos
// ---------------------------------------------------------------------------

function selectionSort(start, order) {
  const arr = cloneNodes(start);
  const n = arr.length;
  const steps = [];
  const counters = { comparisons: 0, swaps: 0, shifts: 0 };
  const sorted = [];
  // "Va antes": el que buscamos en cada pasada (mínimo o máximo).
  const better = (a, b) => (order === 'desc' ? a > b : a < b);
  const pick = order === 'desc' ? 'max' : 'min';
  const push = (message, extra = {}) => steps.push(makeStep(arr, { message, sorted, counters, ...extra }));

  push(`Selección: en cada pasada buscamos el ${order === 'desc' ? 'máximo' : 'mínimo'} del tramo sin ordenar.`);
  for (let i = 0; i < n - 1; i += 1) {
    let m = i;
    push(`Pasada ${i + 1}: i = ${i}, ${pick} = i (arr[${pick}] = ${arr[m].value}).`, {
      markers: { i, [pick]: m },
      highlights: { [arr[m].id]: 'min' }
    });
    for (let j = i + 1; j < n; j += 1) {
      counters.comparisons += 1;
      const found = better(arr[j].value, arr[m].value);
      push(
        `Comparamos arr[j] = ${arr[j].value} con arr[${pick}] = ${arr[m].value}: `
          + (found ? `${arr[j].value} ${order === 'desc' ? '>' : '<'} ${arr[m].value}.` : 'no lo mejora.'),
        { markers: { i, j, [pick]: m }, highlights: { [arr[m].id]: 'min', [arr[j].id]: 'compare' } }
      );
      if (found) {
        m = j;
        push(`${pick} = j = ${j}: nuevo ${order === 'desc' ? 'máximo' : 'mínimo'} (${arr[m].value}).`, {
          markers: { i, j, [pick]: m },
          highlights: { [arr[m].id]: 'min' }
        });
      }
    }
    if (m !== i) {
      const a = arr[i];
      const b = arr[m];
      [arr[i], arr[m]] = [arr[m], arr[i]];
      counters.swaps += 1;
      sorted.push(i);
      push(`Intercambiamos arr[i] = ${a.value} con arr[${pick}] = ${b.value}: ${b.value} queda en la posición ${i}.`, {
        markers: { i, [pick]: m },
        highlights: { [a.id]: 'swap', [b.id]: 'swap' }
      });
    } else {
      sorted.push(i);
      push(`${pick} == i: arr[${i}] = ${arr[i].value} ya está en su lugar, no hace falta intercambiar.`, {
        markers: { i, [pick]: m }
      });
    }
  }
  if (n) sorted.push(n - 1);
  push(`Arreglo ordenado: ${counters.comparisons} comparaciones y ${counters.swaps} intercambios.`, {
    sorted: range(0, n)
  });
  return { nodes: arr, steps };
}

function insertionSort(start, order) {
  const items = cloneNodes(start);
  const n = items.length;
  const steps = [];
  const counters = { comparisons: 0, swaps: 0, shifts: 0 };
  // "Va después": arr[j] debe correrse a la derecha de key.
  const after = (a, b) => (order === 'desc' ? a < b : a > b);
  const push = (message, extra = {}) => steps.push(makeStep(items, { message, counters, ...extra }));

  push('Inserción: el tramo de la izquierda queda ordenado y cada key se inserta en él.', {
    partial: n ? { from: 0, to: 1 } : null
  });
  for (let i = 1; i < n; i += 1) {
    const key = items[i];
    items[i] = null;
    let gap = i;
    let j = i - 1;
    const lifted = () => ({ id: key.id, value: key.value, at: gap });
    push(`Pasada ${i}: key = arr[${i}] = ${key.value}; j = ${j}.`, {
      lifted: lifted(),
      markers: { i, j },
      highlights: { [key.id]: 'key' },
      partial: { from: 0, to: i }
    });
    while (j >= 0) {
      counters.comparisons += 1;
      const moves = after(items[j].value, key.value);
      push(
        `Comparamos arr[j] = ${items[j].value} con key = ${key.value}: `
          + (moves ? `${items[j].value} ${order === 'desc' ? '<' : '>'} ${key.value}, se corre a la derecha.` : 'se detiene.'),
        {
          lifted: lifted(),
          markers: { i, j },
          highlights: { [key.id]: 'key', [items[j].id]: 'compare' },
          partial: { from: 0, to: i }
        }
      );
      if (!moves) break;
      const moved = items[j];
      items[j + 1] = moved;
      items[j] = null;
      gap = j;
      counters.shifts += 1;
      push(`arr[${j + 1}] = arr[${j}]: ${moved.value} se desplaza una posición; j = ${j - 1}.`, {
        lifted: lifted(),
        markers: { i, j: j - 1 >= 0 ? j - 1 : undefined },
        highlights: { [key.id]: 'key', [moved.id]: 'swap' },
        partial: { from: 0, to: i + 1 }
      });
      j -= 1;
    }
    items[j + 1] = key;
    push(`arr[${j + 1}] = key: ${key.value} queda insertado en la posición ${j + 1}.`, {
      markers: { i },
      highlights: { [key.id]: 'swap' },
      partial: { from: 0, to: i + 1 }
    });
  }
  push(`Arreglo ordenado: ${counters.comparisons} comparaciones y ${counters.shifts} desplazamientos.`, {
    sorted: range(0, n)
  });
  return { nodes: items, steps };
}

function bubbleSort(start, order, earlyExit) {
  const arr = cloneNodes(start);
  const n = arr.length;
  const steps = [];
  const counters = { comparisons: 0, swaps: 0, shifts: 0 };
  const sorted = [];
  const after = (a, b) => (order === 'desc' ? a < b : a > b);
  const push = (message, extra = {}) => steps.push(makeStep(arr, { message, sorted, counters, ...extra }));

  push(
    `Burbuja${earlyExit ? ' con corte temprano' : ''}: comparamos pares vecinos y el ${order === 'desc' ? 'menor' : 'mayor'} `
      + 'avanza hasta el final en cada pasada.'
  );
  let i = 0;
  for (; i < n - 1; i += 1) {
    let swapped = false;
    const vars = () => (earlyExit ? { intercambio: swapped } : null);
    push(`Pasada ${i + 1}: i = ${i}${earlyExit ? '; intercambio = false' : ''}.`, { markers: { i }, vars: vars() });
    for (let j = 0; j < n - 1 - i; j += 1) {
      counters.comparisons += 1;
      const swap = after(arr[j].value, arr[j + 1].value);
      push(
        `Comparamos arr[j] = ${arr[j].value} con arr[j+1] = ${arr[j + 1].value}: `
          + (swap ? 'están en orden inverso.' : 'están en orden.'),
        { markers: { i, j }, highlights: { [arr[j].id]: 'compare', [arr[j + 1].id]: 'compare' }, vars: vars() }
      );
      if (swap) {
        const a = arr[j];
        const b = arr[j + 1];
        [arr[j], arr[j + 1]] = [b, a];
        counters.swaps += 1;
        swapped = true;
        push(
          `Intercambiamos ${a.value} y ${b.value}${earlyExit ? '; intercambio = true' : ''}.`,
          { markers: { i, j }, highlights: { [a.id]: 'swap', [b.id]: 'swap' }, vars: vars() }
        );
      }
    }
    sorted.push(n - 1 - i);
    if (earlyExit && !swapped) {
      push(
        `No hubo intercambios en la pasada ${i + 1}: el arreglo ya está ordenado y cortamos `
          + `(se ahorran ${n - 2 - i} pasada${n - 2 - i === 1 ? '' : 's'}).`,
        { markers: { i }, vars: vars(), sorted: range(0, n) }
      );
      break;
    }
    push(`Fin de la pasada ${i + 1}: arr[${n - 1 - i}] = ${arr[n - 1 - i].value} queda en su lugar.`, {
      markers: { i },
      vars: vars()
    });
  }
  push(`Arreglo ordenado: ${counters.comparisons} comparaciones y ${counters.swaps} intercambios.`, {
    sorted: range(0, n)
  });
  return { nodes: arr, steps };
}

/** Ejecuta un algoritmo de ordenamiento y devuelve sus pasos. */
export function runSort({ nodes, algorithm, earlyExit = true, order = 'asc' }) {
  const start = cloneNodes(nodes);
  if (start.length > MAX_ARRAY_ELEMENTS) {
    return { ok: false, error: `El arreglo admite como máximo ${MAX_ARRAY_ELEMENTS} elementos.` };
  }
  if (start.length < 2) {
    return { ok: false, error: 'Hacen falta al menos 2 elementos para ordenar.' };
  }
  const ord = order === 'desc' ? 'desc' : 'asc';
  let res;
  if (algorithm === 'selection') res = selectionSort(start, ord);
  else if (algorithm === 'insertion') res = insertionSort(start, ord);
  else if (algorithm === 'bubble') res = bubbleSort(start, ord, Boolean(earlyExit));
  else return { ok: false, error: 'Algoritmo desconocido.' };
  const params = { algorithm, order: ord, ...(algorithm === 'bubble' ? { earlyExit: Boolean(earlyExit) } : {}) };
  return {
    ok: true,
    mutates: true,
    nodes: res.nodes,
    // Cada paso sabe de qué algoritmo es (el visor elige qué contadores mostrar).
    steps: res.steps.map((step) => ({ ...step, algorithm })),
    params,
    label: sortRunLabel({ algorithm, earlyExit, order: ord })
  };
}

// ---------------------------------------------------------------------------
// Edición y generación del arreglo
// ---------------------------------------------------------------------------

function randomInt(min, max, rand) {
  return min + Math.floor(rand() * (max - min + 1));
}

/** Arreglo de size enteros entre 1 y 99 según el tipo (al azar, ordenado, ...). */
export function generateValues(kind, size, rand = Math.random) {
  const n = Math.min(Math.max(Number(size) || 0, 2), MAX_ARRAY_ELEMENTS);
  const values = Array.from({ length: n }, () => randomInt(1, 99, rand));
  if (kind === 'sorted' || kind === 'nearly') values.sort((a, b) => a - b);
  if (kind === 'reversed') values.sort((a, b) => b - a);
  if (kind === 'nearly') {
    // Uno o dos pares vecinos fuera de lugar: pares distintos, que no se
    // toquen y con valores diferentes (si no, el intercambio no se nota).
    let swaps = n >= 6 ? 2 : 1;
    const used = new Set();
    for (let tries = 0; swaps > 0 && tries < 50; tries += 1) {
      const p = randomInt(0, n - 2, rand);
      if (used.has(p) || used.has(p - 1) || used.has(p + 1) || values[p] === values[p + 1]) continue;
      [values[p], values[p + 1]] = [values[p + 1], values[p]];
      used.add(p);
      swaps -= 1;
    }
    if (!used.size) {
      // Todos los valores iguales: se fuerza una diferencia.
      if (values[1] >= 99) values[1] = 98;
      values[0] = values[1] + 1;
    }
  }
  return values;
}

function checkIndex(raw, max) {
  const idx = Number(raw);
  if (raw === '' || raw === null || raw === undefined || !Number.isInteger(idx)) {
    return { ok: false, error: 'Ingresá una posición entera válida.' };
  }
  if (idx < 0 || idx > max) return { ok: false, error: `Posición inválida (debe estar entre 0 y ${max}).` };
  return { ok: true, value: idx };
}

/**
 * Operaciones sobre el arreglo: push, insertAt, setAt, removeAt, generate,
 * clear y sort. Misma forma de resultado que runOperation de las listas.
 */
export function runArrayOperation({ nodes, config, op, params = {} }) {
  const current = cloneNodes(nodes);
  const n = current.length;
  const cfg = normalizeSortConfig(config);

  if (op === 'sort') {
    return runSort({
      nodes: current,
      algorithm: params.algorithm || cfg.algorithm,
      earlyExit: params.earlyExit ?? cfg.earlyExit,
      order: params.order || cfg.order
    });
  }

  if (op === 'push' || op === 'insertAt') {
    const parsed = parseNodeValue(params.value, 'int');
    if (!parsed.ok) return parsed;
    if (n >= MAX_ARRAY_ELEMENTS) {
      return { ok: false, error: `El arreglo admite como máximo ${MAX_ARRAY_ELEMENTS} elementos.` };
    }
    let index = n;
    if (op === 'insertAt') {
      const chk = checkIndex(params.index, n);
      if (!chk.ok) return chk;
      index = chk.value;
    }
    const item = { id: createNodeId(), value: parsed.value };
    const next = cloneNodes(current);
    next.splice(index, 0, item);
    return {
      ok: true,
      mutates: true,
      nodes: next,
      params: op === 'insertAt' ? { index, value: parsed.value } : { value: parsed.value },
      label: op === 'insertAt' ? `Insertar en [${index}]: ${parsed.value}` : `Agregar al final: ${parsed.value}`,
      steps: [makeStep(next, {
        message: index === n
          ? `arr[${index}] = ${parsed.value}: el arreglo pasa a tener ${n + 1} elementos.`
          : `Corremos los elementos desde la posición ${index} y guardamos ${parsed.value} en arr[${index}].`,
        highlights: { [item.id]: 'swap' }
      })]
    };
  }

  if (op === 'setAt') {
    const parsed = parseNodeValue(params.value, 'int');
    if (!parsed.ok) return parsed;
    if (!n) return { ok: false, error: 'El arreglo está vacío.' };
    const chk = checkIndex(params.index, n - 1);
    if (!chk.ok) return chk;
    const index = chk.value;
    const next = cloneNodes(current);
    const old = next[index].value;
    next[index] = { id: next[index].id, value: parsed.value };
    return {
      ok: true,
      mutates: true,
      nodes: next,
      params: { index, value: parsed.value },
      label: `Modificar [${index}]: ${parsed.value}`,
      steps: [makeStep(next, {
        message: `arr[${index}] = ${parsed.value} (antes ${old}).`,
        highlights: { [next[index].id]: 'swap' }
      })]
    };
  }

  if (op === 'removeAt') {
    if (!n) return { ok: false, error: 'El arreglo está vacío.' };
    const chk = checkIndex(params.index, n - 1);
    if (!chk.ok) return chk;
    const index = chk.value;
    const removed = current[index];
    const next = cloneNodes(current);
    next.splice(index, 1);
    return {
      ok: true,
      mutates: true,
      nodes: next,
      params: { index },
      label: `Eliminar [${index}]`,
      steps: [
        makeStep(current, {
          message: `Eliminamos arr[${index}] = ${removed.value}.`,
          highlights: { [removed.id]: 'compare' },
          markers: { i: index }
        }),
        makeStep(next, {
          message: index === n - 1
            ? `El arreglo pasa a tener ${n - 1} elementos.`
            : `Corremos una posición a la izquierda los elementos que estaban después de ${index}.`
        })
      ]
    };
  }

  if (op === 'generate') {
    const kind = GENERATE_KINDS.some((k) => k.id === params.kind) ? params.kind : 'random';
    const values = Array.isArray(params.values) ? params.values : generateValues(kind, params.size);
    const next = values.slice(0, MAX_ARRAY_ELEMENTS).map((value) => ({ id: createNodeId(), value }));
    const kindLabel = GENERATE_KINDS.find((k) => k.id === kind).label.toLowerCase();
    return {
      ok: true,
      mutates: true,
      nodes: next,
      params: { kind, size: next.length },
      label: `Generar ${kindLabel} (${next.length})`,
      steps: [makeStep(next, { message: `Arreglo ${kindLabel} de ${next.length} elementos: ${values.join(', ')}.` })]
    };
  }

  if (op === 'clear') {
    if (!n) return { ok: true, mutates: false, nodes: [], steps: [buildIdleArrayStep([], 'El arreglo ya estaba vacío.')] };
    return {
      ok: true,
      mutates: true,
      nodes: [],
      params: {},
      label: 'Vaciar arreglo',
      steps: [buildIdleArrayStep([], 'Arreglo vaciado.')]
    };
  }

  return { ok: false, error: 'Operación desconocida.' };
}
