// Escena de grafos: el dibujo a la izquierda y, a la derecha, las listas de
// adyacencia (con la tabla del algoritmo) o la matriz. Un modelo por paso
// (layoutGraphStep) y primitivas de dibujo con cuadros intermedios
// (renderGraphFrame), igual que listScene.js.

import { contentBounds, easeInOut, textWidth } from './listScene.js';

export const VERTEX_R = 22;
const PAD = 24;
const ROW_H = 30;
const ROW_STEP = 36;
const LABEL_W = 40;
const ENTRY_W = 36;
const WEIGHT_W = 36;
const LINK_W = 20;
const CELL_W = 40;
const HEADER_H = 24;
// Ancho mínimo reservado al dibujo: las listas no se corren con cada vértice.
const GRAPH_W = 420;
const GRAPH_GAP = 56;
const VALUE_FONT = 14;
const SMALL_FONT = 11;
// Separación de las curvas cuando hay arcos en los dos sentidos.
const BEND = 26;

const COLUMN_W = { descubierto: 84, visitado: 68, distancia: 70, d: 48, anterior: 66 };
const EDGE_COLORS = {
  active: 'edgeHighlight', tree: 'loop', path: 'foundStroke', removing: 'removingStroke', out: 'edgeHighlight', in: 'minStroke'
};

const lerp = (a, b, t) => a + (b - a) * t;
const lerpPoint = (p, q, t) => ({ x: lerp(p.x, q.x, t), y: lerp(p.y, q.y, t) });

function describe(step) {
  if (!step.nodes.length) return 'Grafo vacío.';
  const label = (id) => step.nodes.find((n) => n.id === id)?.value;
  const lists = step.nodes.map((n) => `${n.value}: ${n.adj.map((e) => label(e.to) + (step.weighted ? ` (${e.w})` : '')).join(', ') || 'vacía'}`);
  return `Grafo ${step.directed ? 'dirigido' : 'no dirigido'}${step.weighted ? ' ponderado' : ''}. Listas de adyacencia: ${lists.join('; ')}.`;
}

// Extremos sobre el borde de los círculos y punto de control de la curva.
function edgeGeometry(p, q, bend, headGap) {
  const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
  const nx = -(q.y - p.y) / len;
  const ny = (q.x - p.x) / len;
  const c = { x: (p.x + q.x) / 2 + nx * bend * 2, y: (p.y + q.y) / 2 + ny * bend * 2 };
  const border = (from, gap) => {
    const l = Math.hypot(c.x - from.x, c.y - from.y) || 1;
    return { x: from.x + ((c.x - from.x) / l) * (VERTEX_R + gap), y: from.y + ((c.y - from.y) / l) * (VERTEX_R + gap) };
  };
  return { a: border(p, 0), b: border(q, headGap), c };
}

/**
 * Modelo de un paso del grafo (ver graphEngine.js).
 * moved: { id, x, y } del vértice que se está arrastrando.
 */
export function layoutGraphStep(step, moved = null) {
  const { highlights = {}, edges: marks = {}, entry = null, table = null, directed, weighted } = step;
  const vertices = step.nodes.map((n) => (moved?.id === n.id ? { ...n, x: moved.x, y: moved.y } : n));
  const byId = new Map(vertices.map((n) => [n.id, n]));
  const model = {
    nodes: {}, cells: {}, boxes: {}, edges: {}, links: {}, texts: {},
    directed,
    layout: null,
    description: describe(step)
  };

  // --- Dibujo ---
  for (const n of vertices) {
    model.nodes[n.id] = {
      x: n.x - VERTEX_R, y: n.y - VERTEX_R, w: 2 * VERTEX_R, h: 2 * VERTEX_R, r: VERTEX_R,
      text: n.value, state: highlights[n.id] || null
    };
  }
  vertices.forEach((n, i) => {
    for (const e of n.adj) {
      const target = byId.get(e.to);
      const back = target.adj.some((x) => x.to === n.id);
      // No dirigido: una sola línea por arista, la del primero de los dos.
      if (!directed && vertices.indexOf(target) < i) continue;
      const key = `${n.id}:${e.to}`;
      const reverse = `${e.to}:${n.id}`;
      const g = edgeGeometry(n, target, directed && back ? BEND / 2 : 0, directed ? 2 : 0);
      model.edges[key] = { ...g, from: n.id, to: e.to, state: marks[key] || (!directed && marks[reverse]) || null };
      if (weighted) {
        const w = textWidth(e.w, SMALL_FONT) + 8;
        const mx = (g.a.x + 2 * g.c.x + g.b.x) / 4;
        const my = (g.a.y + 2 * g.c.y + g.b.y) / 4;
        model.boxes[`w:${key}`] = {
          x: mx - w / 2, y: my - 9, w, h: 18, r: 5, text: String(e.w), fill: 'cellFill', stroke: null, size: SMALL_FONT, state: null
        };
      }
    }
  });

  // --- Listas o matriz ---
  const right = Math.max(GRAPH_W, ...vertices.map((n) => n.x)) + VERTEX_R;
  // Las listas quedan a una altura fija; si un vértice sube, no lo siguen.
  const top = -VERTEX_R;
  const x0 = right + GRAPH_GAP;
  const y0 = top + HEADER_H;
  const rowY = (i) => y0 + i * ROW_STEP;
  let width = 0;
  const title = (key, x, text) => {
    model.texts[`t:${key}`] = { x, y: top + 8, text };
  };

  vertices.forEach((n, i) => {
    model.cells[n.id] = {
      x: x0, y: rowY(i), w: LABEL_W, h: ROW_H, r: 6, text: n.value, state: highlights[n.id] || null
    };
  });

  if (step.view === 'matrix') {
    vertices.forEach((n, i) => {
      vertices.forEach((m, j) => {
        const e = n.adj.find((x) => x.to === m.id);
        const key = `${n.id}:${m.id}`;
        let text = '0';
        if (e) text = String(e.w);
        else if (weighted && i !== j) text = '∞';
        model.boxes[`e:${key}`] = {
          x: x0 + LABEL_W + 8 + j * CELL_W, y: rowY(i), w: CELL_W, h: ROW_H, r: 0, text, muted: !e,
          state: entry === key ? 'active' : null, from: n.id, linked: Boolean(e)
        };
      });
      title(`m:${n.id}`, x0 + LABEL_W + 8 + (i + 0.5) * CELL_W, n.value);
    });
    width = LABEL_W + 8 + vertices.length * CELL_W;
  } else {
    let x = x0 + LABEL_W;
    for (const col of table || []) {
      x += 6;
      const w = COLUMN_W[col.title];
      vertices.forEach((n, i) => {
        model.boxes[`c:${col.title}:${n.id}`] = {
          x, y: rowY(i), w, h: ROW_H, r: 0, text: col.values[n.id], fill: 'cellFill', state: col.marks[n.id] || null, size: 13
        };
      });
      title(col.title, x + w / 2, col.title);
      x += w;
    }
    if (vertices.length) title('lists', x + LINK_W + 40, 'adyacentes');
    vertices.forEach((n, i) => {
      const cy = rowY(i) + ROW_H / 2;
      let cx = x;
      n.adj.forEach((e) => {
        const key = `${n.id}:${e.to}`;
        const state = entry === key ? 'active' : null;
        model.links[key] = { a: { x: cx + 2, y: cy }, b: { x: cx + LINK_W - 1, y: cy } };
        cx += LINK_W;
        model.boxes[`e:${key}`] = {
          x: cx, y: rowY(i), w: ENTRY_W, h: ROW_H, r: 0, text: byId.get(e.to).value, state, from: n.id, linked: true
        };
        cx += ENTRY_W;
        if (weighted) {
          model.boxes[`p:${key}`] = {
            x: cx, y: rowY(i), w: WEIGHT_W, h: ROW_H, r: 0, text: String(e.w), fill: 'cellFill', state, from: n.id, linked: true, size: 12
          };
          cx += WEIGHT_W;
        }
      });
      model.links[`${n.id}:NULL`] = { a: { x: cx + 2, y: cy }, b: { x: cx + LINK_W - 1, y: cy } };
      cx += LINK_W;
      model.boxes[`n:${n.id}`] = {
        x: cx, y: cy - 10, w: 42, h: 20, r: 5, text: 'NULL', fill: 'cellFill', muted: true, dash: [4, 3], state: null, size: SMALL_FONT
      };
      width = Math.max(width, cx + 42 - x0);
    });
  }

  const bottom = Math.max(280, ...vertices.map((n) => n.y)) + VERTEX_R;
  const left = Math.min(0, ...vertices.map((n) => n.x)) - VERTEX_R;
  const upper = Math.min(0, ...vertices.map((n) => n.y)) - VERTEX_R;
  model.layout = {
    x: left - PAD,
    y: upper - PAD,
    w: (vertices.length ? x0 + width : right) - left + 2 * PAD,
    h: Math.max(bottom, rowY(vertices.length)) - upper + 2 * PAD
  };
  return model;
}

/** Vértice del dibujo en el punto (x, y), o null. */
export function vertexAt(model, x, y) {
  const hit = Object.entries(model.nodes)
    .reverse()
    .find(([, n]) => Math.hypot(x - n.x - VERTEX_R, y - n.y - VERTEX_R) <= VERTEX_R);
  return hit ? hit[0] : null;
}

/**
 * Modelo sin las marcas del paso y con el vértice id destacado junto con sus
 * adyacentes, sus aristas y su lista. En un dirigido, los que llegan a él van
 * con otro color.
 */
export function selectVertex(model, id) {
  const out = { ...model, nodes: {}, cells: {}, boxes: {}, edges: {} };
  const states = {};
  for (const [key, e] of Object.entries(model.edges)) {
    let state = null;
    if (id !== null && (e.from === id || e.to === id)) {
      const incoming = model.directed && e.to === id;
      state = incoming ? 'in' : 'out';
      const other = e.from === id ? e.to : e.from;
      // Si hay arcos en los dos sentidos, gana el de salida.
      if (states[other] !== 'found') states[other] = incoming ? 'min' : 'found';
    }
    out.edges[key] = { ...e, state };
  }
  if (id !== null) states[id] = 'selected';
  for (const group of ['nodes', 'cells']) {
    for (const [key, n] of Object.entries(model[group])) out[group][key] = { ...n, state: states[key] || null };
  }
  for (const [key, b] of Object.entries(model.boxes)) {
    out.boxes[key] = { ...b, state: b.linked && b.from === id ? 'found' : null };
  }
  return out;
}

export function boxItems(items, b, alpha) {
  if (b.state) {
    items.push({
      type: 'rect', x: b.x - 2, y: b.y - 2, w: b.w + 4, h: b.h + 4, r: b.r + 2,
      fill: null, stroke: `${b.state}Glow`, lw: 4, alpha
    });
  }
  const stroke = b.stroke === null ? null : b.state ? `${b.state}Stroke` : 'border';
  items.push({
    type: 'rect', x: b.x, y: b.y, w: b.w, h: b.h, r: b.r, fill: b.fill || 'nodeFill', stroke, lw: b.state ? 2 : 1.5, dash: b.dash, alpha
  });
  items.push({
    type: 'text', x: b.x + b.w / 2, y: b.y + b.h / 2, text: String(b.text),
    fill: b.muted ? 'muted' : 'text', size: b.size || VALUE_FONT, weight: b.muted ? 400 : 700, align: 'center', alpha
  });
}

// Curva cuadrática de a a b con control c, con punta si es dirigida.
export function curveItems(items, { a, b, c }, { stroke, lw, head, alpha }) {
  const len = Math.hypot(b.x - c.x, b.y - c.y) || 1;
  const ux = (b.x - c.x) / len;
  const uy = (b.y - c.y) / len;
  const size = head ? 9 : 0;
  const end = { x: b.x - ux * size, y: b.y - uy * size };
  const toward = (p) => [p.x + (2 / 3) * (c.x - p.x), p.y + (2 / 3) * (c.y - p.y)];
  items.push({
    type: 'path', stroke, lw, alpha, commands: [['M', a.x, a.y], ['C', ...toward(a), ...toward(end), end.x, end.y]]
  });
  if (head) {
    items.push({
      type: 'poly', fill: stroke, alpha,
      points: [[end.x - uy * 5, end.y + ux * 5], [b.x, b.y], [end.x + uy * 5, end.y - ux * 5]]
    });
  }
}

export function union(a, b) {
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  return [...keys].map((k) => [k, a?.[k], b?.[k]]);
}

/** Primitivas del cuadro entre el modelo a (t = 0) y el b (t = 1). */
export function renderGraphFrame(a, b, t = 1) {
  const items = [];
  const from = a || b;
  const e = a ? easeInOut(t) : 1;
  const fade = (inA, inB) => (inA && inB ? 1 : inB ? e : 1 - e);
  const between = (p, q) => (p && q ? { ...q, x: lerp(p.x, q.x, e), y: lerp(p.y, q.y, e), w: lerp(p.w, q.w, e) } : q || p);
  const curve = (p, q) => (p && q
    ? { a: lerpPoint(p.a, q.a, e), b: lerpPoint(p.b, q.b, e), c: lerpPoint(p.c, q.c, e) }
    : q || p);

  // Las aristas marcadas van encima de las demás.
  const edges = union(from.edges, b.edges).sort(([, pa, pb], [, qa, qb]) => Number(Boolean((pb || pa).state)) - Number(Boolean((qb || qa).state)));
  for (const [, ea, eb] of edges) {
    const { state } = eb || ea;
    curveItems(items, curve(ea, eb), {
      stroke: EDGE_COLORS[state] || 'edge', lw: state ? 3 : 2, head: b.directed, alpha: fade(ea, eb)
    });
  }
  for (const [, la, lb] of union(from.links, b.links)) {
    const l = la && lb ? { a: lerpPoint(la.a, lb.a, e), b: lerpPoint(la.b, lb.b, e) } : lb || la;
    const mid = { x: (l.a.x + l.b.x) / 2, y: (l.a.y + l.b.y) / 2 };
    curveItems(items, { ...l, c: mid }, { stroke: 'edge', lw: 1.5, head: true, alpha: fade(la, lb) });
  }
  // Las marcadas al final, para que las vecinas no tapen su borde.
  const boxes = [...union(from.boxes, b.boxes), ...union(from.cells, b.cells), ...union(from.nodes, b.nodes)];
  boxes.sort(([, pa, pb], [, qa, qb]) => Number(Boolean((pb || pa).state)) - Number(Boolean((qb || qa).state)));
  for (const [, ba, bb] of boxes) boxItems(items, between(ba, bb), fade(ba, bb));
  for (const [, ta, tb] of union(from.texts, b.texts)) {
    const text = ta && tb ? { ...tb, ...lerpPoint(ta, tb, e) } : tb || ta;
    items.push({
      type: 'text', x: text.x, y: text.y, text: text.text, fill: 'muted', size: SMALL_FONT, weight: 400, align: 'center', alpha: fade(ta, tb)
    });
  }
  return items.filter((it) => (it.alpha ?? 1) > 0.001);
}

/** Escena quieta de un paso (para las pruebas). */
export function buildGraphScene(step) {
  const model = layoutGraphStep(step);
  const items = renderGraphFrame(null, model);
  return { items, layout: model.layout, content: contentBounds(items), description: model.description, model };
}
