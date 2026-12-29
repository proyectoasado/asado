// Escena del heap: el árbol casi completo arriba y el mismo heap como arreglo
// abajo, con índices de 0 a n−1. En top-k suma, arriba de todo, el arreglo de
// entrada. Un modelo por paso (layoutHeapStep) y primitivas de dibujo con
// cuadros intermedios (renderHeapFrame), igual que listScene.js.
//
// Una clave aparece en el árbol y en el arreglo (y en la entrada) con el
// mismo id: se mueve, se marca y se selecciona a la vez en todos.

import { NODE_H, badgeItems, badgeWidth, contentBounds, easeInOut, textWidth } from './listScene.js';
import { treeNodeItems } from './treeScene.js';

const PAD = 24;
const LEVEL_H = 78;
const NODE_GAP = 12;
const CELL_H = 36;
const CELL_GAP = 4;
const VALUE_FONT = 14;
const SMALL_FONT = 11;
const BADGE_H = 20;
// Del borde de abajo de una celda a su índice y a la primera fila de marcas.
const INDEX_DY = CELL_H + 12;
const MARKS_DY = CELL_H + 24;
// La entrada de top-k y la clave extraída van arriba del árbol, que empieza
// en y = 0: así no lo corren de lugar cuando aparecen.
const INPUT_Y = -(MARKS_DY + BADGE_H + 34);
const OUT_Y = -(NODE_H + 22);
// Cuánto se aparta cada clave en un intercambio, para no superponerse.
const SWAP_OFFSET = 30;
const CELL_DIP = 22;

const MARKER_ROWS = { i: 0, padre: 1, hijo: 1 };
const MARKER_STYLES = { i: 'curr', padre: 'prev', hijo: 'prev' };

const lerp = (a, b, t) => a + (b - a) * t;

function describe(step) {
  const values = (list) => list.map((n) => n.value).join(', ');
  const heap = step.heap.length
    ? `${step.kind === 'max' ? 'Max-heap' : 'Min-heap'} con arreglo [${values(step.heap)}].`
    : 'Heap vacío.';
  return step.input ? `Entrada [${values(step.input.items)}], k = ${step.input.k}. ${heap}` : heap;
}

/** Modelo de un paso del heap (ver heapEngine.js). */
export function layoutHeapStep(step) {
  const { heap, highlights = {}, markers = {}, input, out, capacity } = step;
  const all = [...heap, ...(input?.items || []), ...(out ? [out] : [])];
  const longest = Math.max(0, ...all.map((n) => textWidth(n.value, VALUE_FONT)));
  const nodeW = Math.ceil(Math.max(48, longest + 20));
  const cellW = Math.ceil(Math.max(46, longest + 16));
  const cellStep = cellW + CELL_GAP;
  const levels = Math.floor(Math.log2(capacity)) + 1;

  // Todo se centra en x = 0.
  const treeW = 2 ** (levels - 1) * (nodeW + NODE_GAP);
  const arrayY = levels * LEVEL_H + 14;
  const treeSpot = (i) => {
    const depth = Math.floor(Math.log2(i + 1));
    const pos = i + 1 - 2 ** depth;
    return { x: ((pos + 0.5) / 2 ** depth - 0.5) * treeW - nodeW / 2, y: depth * LEVEL_H };
  };
  const rowX = (i, count) => (i - count / 2) * cellStep + CELL_GAP / 2;

  const model = {
    nodeW,
    nodes: {},
    cells: {},
    inputCells: {},
    // Lugares del árbol y del arreglo, ocupados o no.
    slots: {},
    edges: {},
    texts: {},
    badges: {},
    swap: step.swap,
    layout: null,
    focus: null,
    description: describe(step)
  };

  for (let i = 0; i < capacity; i += 1) {
    const spot = treeSpot(i);
    const x = rowX(i, capacity);
    model.slots[`t${i}`] = { ...spot, w: nodeW, h: NODE_H, r: 12 };
    model.slots[`a${i}`] = { x, y: arrayY, w: cellW, h: CELL_H, r: 6 };
    model.texts[`a${i}`] = { x: x + cellW / 2, y: arrayY + INDEX_DY, text: `[${i}]` };
    if (i > 0 && i < heap.length) {
      const p = treeSpot(Math.floor((i - 1) / 2));
      model.edges[i] = {
        a: { x: p.x + nodeW / 2, y: p.y + NODE_H },
        b: { x: spot.x + nodeW / 2, y: spot.y },
        changed: step.edge === i
      };
    }
  }
  heap.forEach((n, i) => {
    const state = highlights[n.id] || null;
    model.nodes[n.id] = { ...treeSpot(i), w: nodeW, h: NODE_H, value: n.value, state, detail: `[${i}]` };
    model.cells[n.id] = { x: rowX(i, capacity), y: arrayY, w: cellW, h: CELL_H, value: n.value, state };
  });
  const titleX = (count) => rowX(0, count);
  model.texts.array = { x: titleX(capacity), y: arrayY - 11, text: 'Arreglo', align: 'left' };

  for (const [name, i] of Object.entries(markers)) {
    if (!Number.isInteger(i) || i >= capacity) continue;
    const text = `↑ ${name}`;
    const w = badgeWidth(text);
    model.badges[name] = {
      x: rowX(i, capacity) + cellW / 2 - w / 2,
      y: arrayY + MARKS_DY + MARKER_ROWS[name] * (BADGE_H + 3),
      w,
      text,
      style: MARKER_STYLES[name]
    };
  }

  let top = 0;
  if (input) {
    const count = input.items.length;
    const chosen = new Set(heap.map((n) => n.id));
    input.items.forEach((n, i) => {
      const x = rowX(i, count);
      // En la entrada se marcan la clave que se procesa y las elegidas hasta ahora.
      const state = i === input.cursor ? 'active' : chosen.has(n.id) ? 'found' : null;
      model.inputCells[n.id] = { x, y: INPUT_Y, w: cellW, h: CELL_H, value: n.value, state };
      model.texts[`in${i}`] = { x: x + cellW / 2, y: INPUT_Y + INDEX_DY, text: `[${i}]` };
    });
    model.texts.input = { x: titleX(count), y: INPUT_Y - 11, text: `Entrada (k = ${input.k})`, align: 'left' };
    if (Number.isInteger(input.cursor)) {
      const text = '↑ entrada';
      const w = badgeWidth(text);
      model.badges.entrada = {
        x: rowX(input.cursor, count) + cellW / 2 - w / 2, y: INPUT_Y + MARKS_DY, w, text, style: 'head'
      };
    }
    top = INPUT_Y - 20;
  }
  if (out) {
    model.nodes[out.id] = { x: -nodeW / 2, y: OUT_Y, w: nodeW, h: NODE_H, value: out.value, state: 'found', detail: null };
    model.badges.out = {
      x: nodeW / 2 + 6, y: OUT_Y + NODE_H / 2 - BADGE_H / 2, w: badgeWidth(out.label), text: out.label, style: 'new'
    };
    top = OUT_Y;
  }

  const width = Math.max(treeW, cellStep * Math.max(capacity, input?.items.length || 0), 200);
  const bottom = arrayY + MARKS_DY + 2 * (BADGE_H + 3);
  model.layout = { x: -width / 2 - PAD, y: top - PAD, w: width + 2 * PAD, h: bottom - top + 2 * PAD };
  model.focus = { x: 0, y: (top + bottom) / 2 };
  return model;
}

function cellItems(items, c, alpha) {
  if (c.state) {
    items.push({
      type: 'rect', x: c.x - 2, y: c.y - 2, w: c.w + 4, h: c.h + 4, r: 8,
      fill: null, stroke: `${c.state}Glow`, lw: 4, alpha
    });
  }
  items.push({
    type: 'rect', x: c.x, y: c.y, w: c.w, h: c.h, r: 6,
    fill: 'nodeFill', stroke: c.state ? `${c.state}Stroke` : 'border', lw: 2, alpha
  });
  items.push({
    type: 'text', x: c.x + c.w / 2, y: c.y + c.h / 2, text: String(c.value),
    fill: 'text', size: VALUE_FONT, weight: 700, align: 'center', alpha
  });
}

function union(a, b) {
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  return [...keys].map((k) => [k, a?.[k], b?.[k]]);
}

/** Primitivas del cuadro entre el modelo a (t = 0) y el b (t = 1). */
export function renderHeapFrame(a, b, t = 1) {
  const items = [];
  const from = a || b;
  const e = a ? easeInOut(t) : 1;
  const bulge = Math.sin(Math.PI * e);
  const fade = (inA, inB) => (inA && inB ? 1 : inB ? e : 1 - e);
  const between = (p, q) => (p && q ? { ...q, x: lerp(p.x, q.x, e), y: lerp(p.y, q.y, e) } : q || p);

  for (const [, sa, sb] of union(from.slots, b.slots)) {
    items.push({
      type: 'rect', ...between(sa, sb), fill: null, stroke: 'border', lw: 1, dash: [4, 3], alpha: fade(sa, sb)
    });
  }
  // Los enlaces son líneas sin punta: en el heap no hay punteros, salen del índice.
  for (const [, ea, eb] of union(from.edges, b.edges)) {
    const edge = eb || ea;
    const p = between(ea?.a, eb?.a);
    const q = between(ea?.b, eb?.b);
    items.push({
      type: 'line', x1: p.x, y1: p.y, x2: q.x, y2: q.y,
      stroke: edge.changed ? 'edgeHighlight' : 'edge', lw: edge.changed ? 2.6 : 2, alpha: fade(ea, eb)
    });
  }
  // En un intercambio, la clave que baja se aparta a la izquierda (en el
  // arreglo, hacia abajo) y la que sube, a la derecha.
  const side = (id) => (a && b.swap ? (id === b.swap[0] ? -1 : id === b.swap[1] ? 1 : 0) : 0);
  for (const [id, na, nb] of union(from.nodes, b.nodes)) {
    const n = { ...between(na, nb) };
    n.x += side(id) * SWAP_OFFSET * bulge;
    treeNodeItems(items, n, b.nodeW, fade(na, nb));
  }
  for (const [, ca, cb] of union(from.inputCells, b.inputCells)) cellItems(items, between(ca, cb), fade(ca, cb));
  for (const [id, ca, cb] of union(from.cells, b.cells)) {
    const c = { ...between(ca, cb) };
    if (side(id) < 0) c.y += (CELL_H + CELL_DIP) * bulge;
    cellItems(items, c, fade(ca, cb));
  }
  for (const [, la, lb] of union(from.texts, b.texts)) {
    const l = between(la, lb);
    items.push({
      type: 'text', x: l.x, y: l.y, text: l.text, fill: 'muted', size: SMALL_FONT, weight: 400,
      align: l.align || 'center', alpha: fade(la, lb)
    });
  }
  for (const [, ba, bb] of union(from.badges, b.badges)) badgeItems(items, between(ba, bb), fade(ba, bb));
  return items.filter((it) => (it.alpha ?? 1) > 0.001);
}

/** Escena quieta de un paso (para las pruebas). */
export function buildHeapScene(step) {
  const model = layoutHeapStep(step);
  const items = renderHeapFrame(null, model);
  return { items, layout: model.layout, content: contentBounds(items), description: model.description, model };
}
