// Escena de los árboles (ABB y AVL): un modelo por paso (layoutTreeStep) y
// primitivas de dibujo con cuadros intermedios (renderTreeFrame), igual que
// listScene.js.
//
// La columna de cada nodo es su posición en el inorden, así que leído de
// izquierda a derecha el árbol está ordenado, y en una rotación los nodos
// solo suben o bajan.

import { NODE_H, arrowItems, badgeItems, badgeWidth, contentBounds, easeInOut, emptyItems, textWidth } from './listScene.js';

const PAD = 24;
const COL_GAP = 10;
const LEVEL_H = 88;
const VALUE_FONT = 14;
const SMALL_FONT = 10;
const BADGE_H = 20;
// Franja de arriba para el nodo nuevo; se reserva siempre para que el árbol
// no salte de lugar entre pasos.
const FLOAT_Y = BADGE_H + 6;
const TREE_Y = FLOAT_Y + NODE_H + 24;

const BADGE_STYLES = { raíz: 'head', curr: 'curr', reemp: 'prev', p: 'curr', q: 'new' };

const lerp = (a, b, t) => a + (b - a) * t;
const lerpPoint = (p, q, t) => ({ x: lerp(p.x, q.x, t), y: lerp(p.y, q.y, t) });

function balanceText(n) {
  return `h${n.h} FE${n.fe > 0 ? '+' : n.fe < 0 ? '−' : ''}${Math.abs(n.fe)}`;
}

function describe(step) {
  if (!step.nodes.length) return 'Árbol vacío.';
  const sorted = [...step.nodes].sort((a, b) => a.col - b.col).map((n) => n.value);
  const root = step.nodes.find((n) => n.id === step.pointers?.raíz);
  const height = Math.max(...step.nodes.map((n) => n.depth));
  return `${step.showBalance ? 'Árbol AVL' : 'Árbol binario de búsqueda'} con raíz ${root?.value ?? 'NULL'}, `
    + `altura ${height} y valores en inorden: ${sorted.join(', ')}.`;
}

/** Modelo de un paso del árbol (ver treeEngine.js). */
export function layoutTreeStep(step) {
  const { nodes, edges = [], pointers = {}, highlights = {}, floatingNode: floating, showBalance } = step;
  const shown = [...nodes, ...(floating ? [floating] : [])];
  const texts = shown.map((n) => textWidth(n.value, VALUE_FONT) + 20);
  if (showBalance) texts.push(textWidth('h9 FE+9', SMALL_FONT) + 14);
  const nodeW = Math.ceil(Math.max(48, ...texts));
  const colW = nodeW + COL_GAP;

  const model = {
    nodeW,
    nodes: {},
    edges: {},
    badges: {},
    emptyRows: nodes.length ? null : [{ text: 'raíz', style: 'head', cy: TREE_Y + NODE_H / 2 }],
    layout: null,
    // Punto que se mantiene a la vista cuando el árbol no entra completo.
    focus: null,
    description: describe(step)
  };

  for (const n of nodes) {
    model.nodes[n.id] = {
      x: PAD + n.col * colW,
      y: TREE_Y + n.depth * LEVEL_H,
      value: n.value,
      state: highlights[n.id] || null,
      detail: showBalance ? balanceText(n) : null
    };
  }

  for (const e of edges) {
    const from = model.nodes[e.from];
    const to = model.nodes[e.to];
    if (!from || !to) continue;
    const down = to.y > from.y;
    model.edges[`${e.from}:${e.side}`] = {
      a: { x: from.x + nodeW * (e.side === 'left' ? 0.28 : 0.72), y: down ? from.y + NODE_H : from.y },
      b: { x: to.x + nodeW / 2, y: down ? to.y - 2 : to.y + NODE_H + 2 },
      changed: Boolean(e.changed)
    };
  }

  // Punteros a la derecha del nodo, uno debajo del otro. A ese costado no hay
  // otro nodo: entre dos del mismo nivel siempre queda al menos una columna.
  const byNode = {};
  for (const [name, id] of Object.entries(pointers)) {
    if (model.nodes[id]) (byNode[id] = byNode[id] || []).push(name);
  }
  for (const [id, names] of Object.entries(byNode)) {
    const n = model.nodes[id];
    names.forEach((name, i) => {
      model.badges[name] = {
        x: n.x + nodeW + 5,
        y: n.y + NODE_H / 2 - (names.length * (BADGE_H + 2)) / 2 + i * (BADGE_H + 2),
        w: badgeWidth(name),
        text: name,
        style: BADGE_STYLES[name] || 'head'
      };
    });
  }

  if (floating) {
    const x = model.nodes[floating.over]?.x ?? PAD;
    model.nodes[floating.id] = { x, y: FLOAT_Y, value: floating.value, state: 'new', detail: null };
    const w = badgeWidth('nuevo');
    model.badges.nuevo = { x: x + nodeW / 2 - w / 2, y: 0, w, text: 'nuevo', style: 'new' };
  }

  const cols = nodes.reduce((m, n) => Math.max(m, n.col + 1), 1);
  const levels = nodes.reduce((m, n) => Math.max(m, n.depth + 1), 1);
  model.layout = {
    x: 0,
    y: -PAD,
    // Lugar para los punteros del último nodo o para "raíz → NULL".
    w: PAD * 2 + Math.max(cols * colW + badgeWidth('reemp'), 150),
    h: PAD * 2 + TREE_Y + (levels - 1) * LEVEL_H + NODE_H
  };
  const focused = model.nodes[pointers.reemp || pointers.p || pointers.curr || pointers.raíz];
  model.focus = focused
    ? { x: focused.x + nodeW / 2, y: focused.y + NODE_H / 2 }
    : { x: model.layout.w / 2, y: TREE_Y };
  return model;
}

export function treeNodeItems(items, n, w, alpha) {
  const { x, y } = n;
  if (n.state) {
    items.push({
      type: 'rect', x: x - 3, y: y - 3, w: w + 6, h: NODE_H + 6, r: 15,
      fill: null, stroke: `${n.state}Glow`, lw: 4, alpha
    });
  }
  items.push({
    type: 'rect', x, y, w, h: NODE_H, r: 12,
    fill: 'nodeFill', stroke: n.state ? `${n.state}Stroke` : 'border', lw: 2, alpha
  });
  items.push({
    type: 'text', x: x + w / 2, y: y + (n.detail ? 17 : NODE_H / 2), text: String(n.value),
    fill: 'text', size: VALUE_FONT, weight: 700, align: 'center', alpha
  });
  if (n.detail) {
    items.push({
      type: 'text', x: x + w / 2, y: y + 34, text: n.detail,
      fill: 'muted', size: SMALL_FONT, weight: 400, align: 'center', alpha
    });
  }
}

function union(a, b) {
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  return [...keys].map((k) => [k, a?.[k], b?.[k]]);
}

/** Primitivas del cuadro entre el modelo a (t = 0) y el b (t = 1). */
export function renderTreeFrame(a, b, t = 1) {
  const items = [];
  const from = a || b;
  const e = a ? easeInOut(t) : 1;
  const nodeW = lerp(from.nodeW, b.nodeW, e);
  const fade = (inA, inB) => (inA && inB ? 1 : inB ? e : 1 - e);

  if (from.emptyRows || b.emptyRows) {
    emptyItems(items, b.emptyRows || from.emptyRows, fade(from.emptyRows, b.emptyRows));
  }

  // Los extremos de cada flecha se interpolan igual que los nodos: la flecha
  // los acompaña y, si cambia de destino, la punta viaja al nuevo.
  for (const [, ea, eb] of union(from.edges, b.edges)) {
    const edge = eb || ea;
    // Enlace nuevo: la flecha crece desde su origen.
    const p = ea && eb ? lerpPoint(ea.a, eb.a, e) : edge.a;
    const q = ea && eb ? lerpPoint(ea.b, eb.b, e) : eb ? lerpPoint(eb.a, eb.b, e) : ea.b;
    arrowItems(items, p.x, p.y, q.x, q.y, {
      stroke: edge.changed ? 'edgeHighlight' : 'edge',
      lw: edge.changed ? 2.6 : 2,
      alpha: fade(ea, eb)
    });
  }

  for (const [, na, nb] of union(from.nodes, b.nodes)) {
    const n = na && nb ? { ...nb, ...lerpPoint(na, nb, e) } : nb || na;
    treeNodeItems(items, n, nodeW, fade(na, nb));
  }

  for (const [, ba, bb] of union(from.badges, b.badges)) {
    const badge = ba && bb ? { ...bb, ...lerpPoint(ba, bb, e) } : bb || ba;
    badgeItems(items, badge, fade(ba, bb));
  }
  return items.filter((it) => (it.alpha ?? 1) > 0.001);
}

/** Escena quieta de un paso (para las pruebas). */
export function buildTreeScene(step) {
  const model = layoutTreeStep(step);
  const items = renderTreeFrame(null, model);
  return { items, layout: model.layout, content: contentBounds(items), description: model.description, model };
}
