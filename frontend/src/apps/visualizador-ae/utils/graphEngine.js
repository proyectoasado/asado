// Motor puro de grafos: edición, BFS, DFS, camino con menos aristas y
// Dijkstra. Igual que los otros motores: genera los pasos de la animación y el
// estado resultante, sin depender de Vue ni del DOM.
//
// El grafo se guarda con listas de adyacencia, dentro de cada vértice:
//   { id, value, x, y, adj: [{ to, w }] }
// value es la etiqueta y x, y, el centro en el dibujo. En un grafo no dirigido
// cada arista está en las dos listas. Sin pesos, w vale 1. Los algoritmos
// recorren siempre las listas; la matriz es solo otra forma de ver el grafo.

import { createNodeId } from './linkedListEngine.js';

export const GRAPH_STRUCTURE = 'graph';

// Los mismos límites valida el backend (apps/visualizador-ae/workspaces.js).
export const MAX_VERTICES = 15;
export const LABEL_MAX_LENGTH = 3;
export const WEIGHT_LIMIT = 999;
// Las coordenadas van de −POSITION_LIMIT a POSITION_LIMIT: en la práctica, el
// dibujo se puede extender para cualquier lado.
export const POSITION_LIMIT = 2000;

export const DEFAULT_GRAPH_CONFIG = { valueType: 'text', directed: false, weighted: false, view: 'lists' };

export function normalizeGraphConfig(cfg) {
  return {
    valueType: 'text',
    directed: Boolean(cfg?.directed),
    weighted: Boolean(cfg?.weighted),
    view: cfg?.view === 'matrix' ? 'matrix' : 'lists'
  };
}

export function cloneGraph(nodes) {
  return (nodes || []).map((n) => ({
    id: n.id, value: n.value, x: n.x, y: n.y, adj: (n.adj || []).map((e) => ({ to: e.to, w: e.w }))
  }));
}

export function clampPosition({ x, y }) {
  const clamp = (v) => Math.round(Math.min(POSITION_LIMIT, Math.max(-POSITION_LIMIT, v)));
  return { x: clamp(x), y: clamp(y) };
}

/** Cantidad de aristas (en un no dirigido, cada una se cuenta una vez). */
export function edgeCount(nodes, directed) {
  const arcs = nodes.reduce((sum, n) => sum + n.adj.length, 0);
  return directed ? arcs : arcs / 2;
}

// ---------------------------------------------------------------------------
// Posiciones
// ---------------------------------------------------------------------------

const CENTER = { x: 210, y: 140 };
const RADIUS = { x: 200, y: 135 };

function onEllipse(k, n) {
  const angle = -Math.PI / 2 + (2 * Math.PI * k) / n;
  return clampPosition({ x: CENTER.x + RADIUS.x * Math.cos(angle), y: CENTER.y + RADIUS.y * Math.sin(angle) });
}

/** id -> posición con los vértices repartidos en círculo, en su orden. */
export function circlePositions(nodes) {
  return Object.fromEntries(nodes.map((n, i) => [n.id, onEllipse(i, nodes.length)]));
}

// Lugar para un vértice nuevo: sobre el círculo mientras haya espacio y, si
// no, el punto de una grilla más alejado de los que ya están.
function freeSpot(nodes) {
  const room = (spot) => Math.min(...nodes.map((n) => Math.hypot(n.x - spot.x, n.y - spot.y)), Infinity);
  const farthest = (spots) => spots.reduce((best, spot) => (room(spot) > room(best) + 0.5 ? spot : best));
  const onCircle = farthest(Array.from({ length: 8 }, (_, k) => onEllipse(k, 8)));
  if (room(onCircle) >= 100) return onCircle;
  const grid = [];
  for (let y = 0; y <= 280; y += 70) for (let x = 0; x <= 420; x += 70) grid.push({ x, y });
  return farthest(grid);
}

// ---------------------------------------------------------------------------
// Pasos
// ---------------------------------------------------------------------------

function createContext(nodes, config) {
  const cfg = normalizeGraphConfig(config);
  const ctx = { ...cfg, nodes: cloneGraph(nodes), steps: [] };
  ctx.byId = (id) => ctx.nodes.find((n) => n.id === id);
  ctx.byLabel = (label) => ctx.nodes.find((n) => n.value === String(label ?? '').trim());
  ctx.name = (id) => ctx.byId(id).value;
  ctx.edgeName = (a, b) => `${a} ${ctx.directed ? '→' : '–'} ${b}`;
  return ctx;
}

/**
 * Agrega un paso con el estado actual.
 * highlights: idVértice -> estado. edges: "idOrigen:idDestino" -> 'active'
 * (se está mirando), 'tree' (llevó a descubrir un vértice), 'path' (camino) o
 * 'removing'. entry: "idOrigen:idDestino", el elemento de la lista que se mira.
 * table: columnas por vértice, [{ title, values: { id: texto }, marks: { id: estado } }].
 */
function emit(ctx, message, { highlights = {}, edges = {}, entry = null, table = null, stats = [], view = ctx.view } = {}) {
  ctx.steps.push({
    nodes: cloneGraph(ctx.nodes),
    directed: ctx.directed,
    weighted: ctx.weighted,
    view,
    message,
    highlights: { ...highlights },
    edges: { ...edges },
    entry,
    table,
    stats
  });
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const formatDistance = (d) => (d === Infinity ? '∞' : String(d));

function describe(ctx) {
  const kind = `${ctx.directed ? 'dirigido' : 'no dirigido'}${ctx.weighted ? ' y ponderado' : ''}`;
  const m = edgeCount(ctx.nodes, ctx.directed);
  return `Grafo ${kind}: |V| = ${ctx.nodes.length}, |E| = ${m}.`;
}

export function buildIdleGraphStep(nodes, config) {
  const ctx = createContext(nodes, config);
  emit(ctx, ctx.nodes.length ? describe(ctx) : 'Grafo vacío: |V| = 0, |E| = 0.');
  return ctx.steps[0];
}

/** Grado y adyacentes de un vértice, para mostrar al elegirlo. */
export function vertexInfo(step, id) {
  const vertex = step.nodes.find((n) => n.id === id);
  if (!vertex) return null;
  const label = (vid) => step.nodes.find((n) => n.id === vid).value;
  const out = vertex.adj.map((e) => label(e.to));
  if (!step.directed) {
    return `${vertex.value}: grado ${out.length}. ${out.length ? `Adyacentes: ${out.join(', ')}.` : 'Es un vértice aislado.'}`;
  }
  const into = step.nodes.filter((n) => n.adj.some((e) => e.to === id)).map((n) => n.value);
  return `${vertex.value}: grado de salida ${out.length}${out.length ? ` (hacia ${out.join(', ')}, en verde)` : ''}; `
    + `grado de entrada ${into.length}${into.length ? ` (desde ${into.join(', ')}, en violeta)` : ''}.`;
}

// ---------------------------------------------------------------------------
// Recorridos
// ---------------------------------------------------------------------------

// Estado común de los recorridos. columns: qué columnas lleva la tabla
// ('descubierto', 'visitado', 'distancia' o 'd', 'anterior').
function createSearch(ctx, columns) {
  const s = { discovered: new Set(), visited: new Set(), previous: {}, dist: {} };
  const yesNo = (set) => (id) => (set.has(id) ? 'sí' : 'no');
  const distance = (id) => formatDistance(s.dist[id] ?? Infinity);
  const cell = {
    descubierto: yesNo(s.discovered),
    visitado: yesNo(s.visited),
    distancia: distance,
    d: distance,
    anterior: (id) => (s.previous[id] ? ctx.name(s.previous[id]) : '–')
  };
  // marks: { columna: { idVértice: estado } }.
  s.table = (marks = {}) => columns.map((title) => ({
    title,
    values: Object.fromEntries(ctx.nodes.map((n) => [n.id, cell[title](n.id)])),
    marks: marks[title] || {}
  }));
  s.tree = () => Object.fromEntries(Object.entries(s.previous).map(([id, p]) => [`${p}:${id}`, 'tree']));
  s.done = () => Object.fromEntries([...s.visited].map((id) => [id, 'found']));
  s.output = () => ({ label: 'Visitados', value: [...s.visited].map(ctx.name).join(', ') || '—' });
  return s;
}

const listText = (ctx, vertex) => vertex.adj.map((e) => ctx.name(e.to)).join(', ') || 'vacía';

function notReached(ctx, reached) {
  const missing = ctx.nodes.filter((n) => !reached(n.id)).map((n) => n.value);
  return missing.length ? ` No se llega a: ${missing.join(', ')}.` : '';
}

// Reconstruye el camino con la tabla, del destino hacia el origen, un paso por
// vértice. summary recibe el camino ya armado y devuelve el mensaje final.
function rebuildPath(ctx, s, target, summary) {
  const path = [target.id];
  const show = (message, looking = null) => {
    const edges = {};
    for (let i = 1; i < path.length; i += 1) edges[`${path[i - 1]}:${path[i]}`] = 'path';
    const text = path.map(ctx.name).join(' → ');
    emit(ctx, message(text), {
      highlights: { ...Object.fromEntries(path.map((id) => [id, 'found'])), ...(looking ? { [looking]: 'active' } : {}) },
      edges,
      table: s.table({ anterior: { ...Object.fromEntries(path.map((id) => [id, 'found'])), ...(looking ? { [looking]: 'active' } : {}) } }),
      stats: [{ label: 'Camino', value: text }],
      view: 'lists'
    });
  };
  show(() => `Reconstruimos el camino con la tabla, de atrás hacia adelante: empezamos en ${target.value}.`, target.id);
  while (s.previous[path[0]]) {
    const curr = path[0];
    path.unshift(s.previous[curr]);
    show((text) => `El anterior de ${ctx.name(curr)} es ${ctx.name(path[0])}: ${text}.`, path[0]);
  }
  show((text) => `${ctx.name(path[0])} no tiene anterior, es el origen. ${summary(text, path)}`);
}

// BFS desde start, con una cola. Un vértice se descubre al entrar en la cola
// (así no se encola dos veces) y se visita al salir de ella. Con target anota
// además la distancia y el anterior de cada uno, corta al descubrirlo y
// reconstruye el camino.
function bfs(ctx, start, target = null) {
  const s = createSearch(ctx, ['descubierto', 'visitado', ...(target ? ['distancia', 'anterior'] : [])]);
  const queue = [start.id];
  let curr = null;
  s.discovered.add(start.id);
  s.dist[start.id] = 0;
  const show = (message, { entry = null, discovered = null, visited = null } = {}) => {
    const mark = (id) => (id ? { [id]: 'new' } : {});
    emit(ctx, message, {
      // Descubiertos (en la cola), violeta; visitados, verde; el actual, naranja.
      highlights: {
        ...s.done(),
        ...Object.fromEntries(queue.map((id) => [id, 'min'])),
        ...(curr ? { [curr.id]: 'active' } : {})
      },
      edges: { ...s.tree(), ...(entry ? { [entry]: 'active' } : {}) },
      entry,
      table: s.table({
        descubierto: mark(discovered), distancia: mark(discovered), anterior: mark(discovered), visitado: mark(visited)
      }),
      stats: [{ label: 'Cola', value: queue.map(ctx.name).join(', ') || 'vacía' }, s.output()],
      view: 'lists'
    });
  };

  show(
    `BFS desde ${start.value}: lo marcamos como descubierto y lo encolamos.${target ? ' Su distancia es 0 y no tiene anterior.' : ''}`,
    { discovered: start.id }
  );
  const summary = (text, path) => `Camino de ${start.value} a ${target.value}: ${text}, con ${plural(path.length - 1, 'arista')}, la menor cantidad posible.`;
  if (target && target.id === start.id) {
    rebuildPath(ctx, s, target, summary);
    return;
  }
  while (queue.length) {
    curr = ctx.byId(queue.shift());
    s.visited.add(curr.id);
    show(`Desencolamos ${curr.value} y lo visitamos (por ejemplo, lo mostramos). Recorremos su lista de adyacencia: ${listText(ctx, curr)}.`, {
      visited: curr.id
    });
    for (const { to } of curr.adj) {
      const entry = `${curr.id}:${to}`;
      if (s.discovered.has(to)) {
        show(`${ctx.name(to)} ya está descubierto: no se vuelve a encolar.`, { entry });
        continue;
      }
      s.discovered.add(to);
      s.previous[to] = curr.id;
      s.dist[to] = s.dist[curr.id] + 1;
      queue.push(to);
      show(
        `${ctx.name(to)} no está descubierto: lo marcamos y lo encolamos.`
          + (target ? ` Distancia = ${s.dist[curr.id]} + 1 = ${s.dist[to]}, anterior = ${curr.value}.` : ''),
        { entry, discovered: to }
      );
      if (target?.id === to) {
        rebuildPath(ctx, s, target, summary);
        return;
      }
    }
  }
  curr = null;
  show(target
    ? `La cola quedó vacía sin descubrir a ${target.value}: no hay camino desde ${start.value}.`
    : `La cola quedó vacía: BFS completo, O(V + E).${notReached(ctx, (id) => s.visited.has(id))}`);
}

function dfs(ctx, start) {
  const s = createSearch(ctx, ['visitado']);
  const stack = [];
  const show = (message, { entry = null, visited = null } = {}) => {
    const top = stack.at(-1);
    emit(ctx, message, {
      // En la pila de llamadas, violeta; terminados, verde; el actual, naranja.
      highlights: { ...s.done(), ...Object.fromEntries(stack.map((id) => [id, 'min'])), ...(top ? { [top]: 'active' } : {}) },
      edges: { ...s.tree(), ...(entry ? { [entry]: 'active' } : {}) },
      entry,
      table: s.table({ visitado: visited ? { [visited]: 'new' } : {} }),
      stats: [{ label: 'Pila de llamadas', value: stack.map(ctx.name).join(' → ') || 'vacía' }, s.output()],
      view: 'lists'
    });
  };
  const visit = (id) => {
    const vertex = ctx.byId(id);
    s.visited.add(id);
    stack.push(id);
    show(`DFS(${vertex.value}): lo marcamos como visitado y recorremos su lista de adyacencia: ${listText(ctx, vertex)}.`, { visited: id });
    for (const { to } of vertex.adj) {
      const entry = `${id}:${to}`;
      if (s.visited.has(to)) {
        show(`${ctx.name(to)} ya está visitado: seguimos con el próximo de la lista de ${vertex.value}.`, { entry });
        continue;
      }
      show(`${ctx.name(to)} no está visitado: llamamos a DFS(${ctx.name(to)}).`, { entry });
      s.previous[to] = id;
      visit(to);
    }
    stack.pop();
    show(stack.length
      ? `Terminó la lista de ${vertex.value}: volvemos a DFS(${ctx.name(stack.at(-1))}).`
      : `Terminó la lista de ${vertex.value}: DFS completo, O(V + E).${notReached(ctx, (v) => s.visited.has(v))}`);
  };
  visit(start.id);
}

// Dijkstra con búsqueda lineal del no visitado de menor distancia.
function dijkstra(ctx, start, target) {
  const s = createSearch(ctx, ['visitado', 'd', 'anterior']);
  let curr = null;
  const d = (id) => s.dist[id] ?? Infinity;
  const show = (message, { entry = null, marks = {}, updated = null } = {}) => emit(ctx, message, {
    highlights: { ...s.done(), ...(curr ? { [curr.id]: 'active' } : {}) },
    edges: { ...s.tree(), ...(entry ? { [entry]: 'active' } : {}) },
    entry,
    table: s.table({ d: marks, anterior: updated ? { [updated]: 'new' } : {} }),
    stats: [s.output()],
    view: 'lists'
  });

  s.dist[start.id] = 0;
  show(`Dijkstra desde ${start.value}: d[${start.value}] = 0 y las demás distancias, ∞.`, { marks: { [start.id]: 'new' } });
  for (;;) {
    curr = null;
    const pending = ctx.nodes.filter((n) => !s.visited.has(n.id));
    const best = pending.reduce((m, n) => (d(n.id) < (m ? d(m.id) : Infinity) ? n : m), null);
    if (!best) break;
    show(
      `Buscamos en la tabla el no visitado con menor d: ${pending.map((n) => `${n.value} = ${formatDistance(d(n.id))}`).join(', ')}. Es ${best.value}.`,
      { marks: { ...Object.fromEntries(pending.map((n) => [n.id, 'active'])), [best.id]: 'min' } }
    );
    curr = best;
    s.visited.add(best.id);
    show(`Visitamos ${best.value}: su distancia ${d(best.id)} ya es definitiva. Recorremos su lista: ${listText(ctx, best)}.`);
    for (const { to, w } of best.adj) {
      const entry = `${best.id}:${to}`;
      const name = ctx.name(to);
      if (s.visited.has(to)) {
        show(`${name} ya está visitado: seguimos con el próximo de la lista.`, { entry });
        continue;
      }
      const old = d(to);
      const candidate = d(best.id) + w;
      const sum = `d[${best.value}] + ${w} = ${d(best.id)} + ${w} = ${candidate}`;
      if (candidate < old) {
        s.dist[to] = candidate;
        s.previous[to] = best.id;
        show(`${name}: ${sum} es menor que ${formatDistance(old)}. Actualizamos d[${name}] = ${candidate} y anterior = ${best.value}.`, {
          entry, marks: { [to]: 'new' }, updated: to
        });
      } else {
        show(`${name}: ${sum} no es menor que ${formatDistance(old)}: no cambia.`, { entry, marks: { [to]: 'found' } });
      }
    }
  }
  show(
    `Dijkstra completo: O(V² + E) con búsqueda lineal.${notReached(ctx, (id) => d(id) < Infinity)}`
      + (target ? '' : ' Las aristas azules forman los caminos mínimos.')
  );
  if (!target) return;
  if (d(target.id) === Infinity) {
    show(`d[${target.value}] = ∞: no hay camino desde ${start.value}.`);
    return;
  }
  rebuildPath(ctx, s, target, (text) => `Camino mínimo de ${start.value} a ${target.value}: ${text}, con costo ${d(target.id)}.`);
}

// ---------------------------------------------------------------------------
// Edición
// ---------------------------------------------------------------------------

function parseWeight(raw) {
  const text = String(raw ?? '').trim();
  const w = Number(text);
  if (!/^-?\d+$/.test(text) || Math.abs(w) > WEIGHT_LIMIT) {
    return { ok: false, error: `Ingresá un peso entero entre −${WEIGHT_LIMIT} y ${WEIGHT_LIMIT}.` };
  }
  return { ok: true, value: w };
}

function addEdge(ctx, from, to, w) {
  const existing = from.adj.find((e) => e.to === to.id);
  const name = ctx.edgeName(from.value, to.value);
  const pairs = ctx.directed ? [[from, to]] : [[from, to], [to, from]];
  pairs.forEach(([a, b], i) => {
    if (existing) a.adj.find((e) => e.to === b.id).w = w;
    else a.adj.push({ to: b.id, w });
    let message;
    if (existing) message = `Cambiamos el peso de ${b.value} a ${w} en la lista de ${a.value}.`;
    else message = `Agregamos ${b.value}${ctx.weighted ? ` (peso ${w})` : ''} al final de la lista de ${a.value}.`;
    if (!ctx.directed && i === 1) message += ' En un grafo no dirigido, la arista está en las dos listas.';
    emit(ctx, `Arista ${name}: ${message}`, {
      highlights: { [from.id]: 'new', [to.id]: 'new' }, edges: { [`${a.id}:${b.id}`]: 'active' }, entry: `${a.id}:${b.id}`
    });
  });
}

function removeEdge(ctx, from, to) {
  const name = ctx.edgeName(from.value, to.value);
  const pairs = ctx.directed ? [[from, to]] : [[from, to], [to, from]];
  emit(ctx, `Buscamos la arista ${name}: ${to.value} está en la lista de ${from.value}${ctx.directed ? '' : ` y ${from.value}, en la de ${to.value}`}.`, {
    highlights: { [from.id]: 'active', [to.id]: 'active' },
    edges: { [`${from.id}:${to.id}`]: 'removing' },
    entry: `${from.id}:${to.id}`
  });
  for (const [a, b] of pairs) a.adj = a.adj.filter((e) => e.to !== b.id);
  emit(ctx, `Arista ${name} eliminada. ${describe(ctx)}`);
}

function removeVertex(ctx, vertex) {
  const edges = {};
  for (const n of ctx.nodes) {
    for (const e of n.adj) if (n === vertex || e.to === vertex.id) edges[`${n.id}:${e.to}`] = 'removing';
  }
  emit(ctx, `Para eliminar ${vertex.value} hay que quitar su lista y recorrer las demás para sacar sus aristas: O(V + E).`, {
    highlights: { [vertex.id]: 'removing' }, edges
  });
  ctx.nodes = ctx.nodes.filter((n) => n !== vertex);
  for (const n of ctx.nodes) n.adj = n.adj.filter((e) => e.to !== vertex.id);
  emit(ctx, `${vertex.value} eliminado. ${describe(ctx)}`);
}

/**
 * Operaciones: addVertex y removeVertex { value }, addEdge { from, to, weight },
 * removeEdge { from, to }, clear, bfs y dfs { from }, path { from, to } y
 * dijkstra { from, to opcional }. Los vértices se indican por su etiqueta.
 */
export function runGraphOperation({ nodes, config, op, params = {} }) {
  const ctx = createContext(nodes, config);
  const done = (mutates, label, outParams = {}) => ({
    ok: true, nodes: cloneGraph(ctx.nodes), steps: ctx.steps, mutates, label, params: outParams
  });
  const fail = (error) => ({ ok: false, error });

  if (op === 'clear') {
    const had = ctx.nodes.length > 0;
    ctx.nodes = [];
    emit(ctx, had ? 'Grafo vaciado: |V| = 0, |E| = 0.' : 'El grafo ya estaba vacío.');
    return done(had, 'Vaciar grafo');
  }

  if (op === 'addVertex' || op === 'removeVertex') {
    const value = String(params.value ?? '').trim();
    if (!value || value.length > LABEL_MAX_LENGTH) {
      return fail(`Ingresá un vértice de entre 1 y ${LABEL_MAX_LENGTH} caracteres.`);
    }
    const existing = ctx.byLabel(value);
    if (op === 'removeVertex') {
      if (!existing) return fail(`No existe el vértice ${value}.`);
      removeVertex(ctx, existing);
      return done(true, `Eliminar vértice ${value}`, { value });
    }
    if (existing) return fail(`El vértice ${value} ya existe.`);
    if (ctx.nodes.length >= MAX_VERTICES) return fail(`Límite máximo alcanzado (${MAX_VERTICES} vértices).`);
    const vertex = { id: createNodeId(), value, ...freeSpot(ctx.nodes), adj: [] };
    ctx.nodes.push(vertex);
    emit(ctx, `Vértice ${value} agregado, con su lista de adyacencia vacía. ${describe(ctx)}`, {
      highlights: { [vertex.id]: 'new' }
    });
    return done(true, `Agregar vértice ${value}`, { value });
  }

  if (!['addEdge', 'removeEdge', 'bfs', 'dfs', 'path', 'dijkstra'].includes(op)) return fail('Operación desconocida.');
  const from = ctx.byLabel(params.from);
  const to = ctx.byLabel(params.to);
  if (!from) return fail('Elegí el vértice de origen (Desde).');

  if (op === 'bfs' || op === 'dfs') {
    if (op === 'bfs') bfs(ctx, from);
    else dfs(ctx, from);
    return done(false, `${op.toUpperCase()} desde ${from.value}`);
  }
  if (op === 'dijkstra') {
    if (!ctx.weighted) return fail('Dijkstra necesita un grafo ponderado.');
    for (const n of ctx.nodes) {
      const negative = n.adj.find((e) => e.w < 0);
      if (negative) {
        return fail(`Dijkstra necesita pesos no negativos: ${ctx.edgeName(n.value, ctx.name(negative.to))} pesa ${negative.w}.`);
      }
    }
    dijkstra(ctx, from, to);
    return done(false, `Dijkstra desde ${from.value}`);
  }

  if (!to) return fail('Elegí el vértice de destino (Hasta).');
  if (op === 'path') {
    bfs(ctx, from, to);
    return done(false, `Camino de ${from.value} a ${to.value}`);
  }

  if (from === to) return fail('Una arista tiene que unir dos vértices distintos.');
  const name = ctx.edgeName(from.value, to.value);
  const existing = from.adj.find((e) => e.to === to.id);
  if (op === 'removeEdge') {
    if (!existing) return fail(`No existe la arista ${name}.`);
    removeEdge(ctx, from, to);
    return done(true, `Eliminar arista ${name}`, { from: from.value, to: to.value });
  }
  let w = 1;
  if (ctx.weighted) {
    const parsed = parseWeight(params.weight);
    if (!parsed.ok) return parsed;
    w = parsed.value;
  }
  if (existing && existing.w === w) return fail(`La arista ${name} ya existe${ctx.weighted ? ` con peso ${w}` : ''}.`);
  addEdge(ctx, from, to, w);
  return done(
    true,
    `${existing ? 'Cambiar peso de' : 'Agregar'} arista ${name}${ctx.weighted ? ` (${w})` : ''}`,
    { from: from.value, to: to.value, ...(ctx.weighted ? { weight: w } : {}) }
  );
}

/**
 * El mismo grafo con otra configuración: al pasar a no dirigido cada arco
 * queda como arista en las dos listas (con el primer peso si había dos); sin
 * pesos, todos valen 1.
 */
export function convertGraph(nodes, config) {
  const { directed, weighted } = normalizeGraphConfig(config);
  const out = cloneGraph(nodes);
  if (!weighted) for (const n of out) for (const e of n.adj) e.w = 1;
  if (!directed) {
    const byId = new Map(out.map((n) => [n.id, n]));
    for (const n of out) {
      for (const e of n.adj) {
        const other = byId.get(e.to);
        const back = other.adj.find((x) => x.to === n.id);
        if (back) back.w = e.w;
        else other.adj.push({ to: n.id, w: e.w });
      }
    }
  }
  return out;
}

const SAMPLE_VERTICES = { A: [0, 130], B: [130, 20], C: [130, 240], D: [290, 20], E: [290, 240], F: [420, 130] };
const SAMPLE_EDGES = [
  ['A', 'B', 4], ['A', 'C', 2], ['B', 'C', 1], ['B', 'D', 5], ['C', 'D', 8], ['C', 'E', 10], ['D', 'E', 2], ['D', 'F', 6], ['E', 'F', 3]
];

/** Grafo de ejemplo con la configuración indicada. */
export function sampleGraph(config) {
  const nodes = Object.entries(SAMPLE_VERTICES).map(([value, [x, y]]) => ({ id: createNodeId(), value, x, y, adj: [] }));
  const find = (label) => nodes.find((n) => n.value === label);
  for (const [a, b, w] of SAMPLE_EDGES) find(a).adj.push({ to: find(b).id, w });
  const out = convertGraph(nodes, config);
  // Listas en orden alfabético, para que los recorridos sean fáciles de seguir.
  const position = new Map(out.map((n, i) => [n.id, i]));
  for (const n of out) n.adj.sort((a, b) => position.get(a.to) - position.get(b.to));
  return out;
}
