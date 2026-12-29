// Escena de la lista enlazada para el canvas del visor y las descargas.
//
// Dos etapas, sin depender del DOM:
// 1. layoutStep: de un paso del motor a un modelo con la posición de cada
//    nodo, los enlaces (next/prev), los punteros (head, tail, curr, prev) y
//    los NULL.
// 2. renderFrame: del modelo a primitivas de dibujo (rectángulos, líneas,
//    trayectos y textos). Con dos modelos y una fracción t dibuja un cuadro
//    intermedio: los nodos y punteros se desplazan, la punta de una flecha
//    reasignada se mueve de su destino viejo al nuevo y las flechas nuevas
//    crecen desde su origen.
//
// Los colores son claves de la paleta (makePalette); se resuelven al dibujar,
// así el dibujo sigue al tema elegido.

import { defaultLinks } from './linkedListEngine.js';

// Medidas en unidades de la escena (1 = 1 px con zoom 100 %).
const PAD = 24;
export const NODE_H = 46;
const PTR_CELL_W = 44;
const EDGE_GAP = 58;
const BADGE_H = 20;
const BADGE_FONT = 11;
const VALUE_FONT = 14;
const SMALL_FONT = 11;
const PTR_FONT = 10.5;
// Ancho aproximado de un carácter de la fuente monoespaciada, relativo al tamaño.
const CHAR_W = 0.62;
// Desplazamiento vertical de las flechas next (arriba) y prev (abajo) en la doble.
const DOUBLE_OFFSET = 7;

// Franjas verticales. La de arriba se reserva siempre para el nodo "nuevo",
// así la lista no salta de lugar cuando aparece o desaparece entre pasos. La
// de abajo (nodo desenlazado antes de liberarlo) se suma solo cuando hace falta.
const FLOAT_BADGE_Y = 0;
const FLOAT_BOX_Y = BADGE_H + 6;
const TOP_BADGES_Y = FLOAT_BOX_Y + NODE_H + 24;
const INDEX_Y = TOP_BADGES_Y + BADGE_H + 10;
const BOX_Y = INDEX_Y + 10;
const MID_Y = BOX_Y + NODE_H / 2;
const BOTTOM_BADGES_Y = BOX_Y + NODE_H + 8;
const LOOP_Y = BOX_Y + NODE_H + 36;
const DROP_Y = BOX_Y + NODE_H + 66;
const DROP_BADGES_Y = DROP_Y + NODE_H + 8;

const HIGHLIGHT_STATES = { new: 'new', active: 'active', found: 'found', removing: 'removing' };
const POINTER_NAMES = ['head', 'curr', 'prev', 'tail'];

export function textWidth(text, size) {
  return String(text).length * size * CHAR_W;
}

export function badgeWidth(text) {
  return Math.ceil(textWidth(text, BADGE_FONT) + 16);
}

function nullWidth() {
  return Math.ceil(textWidth('NULL', SMALL_FONT) + 16);
}

const lerp = (a, b, t) => a + (b - a) * t;
const lerpPoint = (p, q, t) => ({ x: lerp(p.x, q.x, t), y: lerp(p.y, q.y, t) });

/** Aceleración y frenado suaves (para la fracción de la animación). */
export function easeInOut(t) {
  const c = Math.min(1, Math.max(0, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

// ---------------------------------------------------------------------------
// 1. Modelo de un paso
// ---------------------------------------------------------------------------

function resolvePointer(value, rowIds) {
  if (typeof value === 'string') return value;
  if (Number.isInteger(value) && value >= 0 && value < rowIds.length) return rowIds[value];
  return null;
}

// Etiquetas centradas en cx, una al lado de la otra.
function placeBadges(target, cx, y, labels) {
  const widths = labels.map(([, text]) => badgeWidth(text));
  const total = widths.reduce((a, b) => a + b, 0) + 4 * (labels.length - 1);
  let x = cx - total / 2;
  labels.forEach(([key, text, style], i) => {
    target[key] = { x, y, w: widths[i], text, style };
    x += widths[i] + 4;
  });
}

/**
 * Modelo de un paso: dónde está cada cosa. Lo usan renderFrame y la
 * animación entre pasos.
 */
export function layoutStep(step, { structureType, hasTail }) {
  const isDoubly = structureType === 'doubly_linked';
  const isCircular = structureType === 'circular_singly_linked';
  const rowNodes = step?.nodes || [];
  const floating = step?.floatingNode || null;
  const detached = step?.detachedNode || null;
  const highlights = step?.highlights || {};
  const pointers = step?.pointers || {};
  const rowIds = rowNodes.map((n) => n.id);

  const values = [...rowNodes, floating, detached].filter(Boolean).map((n) => String(n.value));
  const longest = values.reduce((m, v) => Math.max(m, v.length), 1);
  const dataW = Math.max(64, Math.ceil(longest * VALUE_FONT * CHAR_W + 22));
  const boxW = dataW + PTR_CELL_W + (isDoubly ? PTR_CELL_W : 0);

  const model = {
    isDoubly,
    isCircular,
    boxW,
    dataW,
    nodes: {},
    links: {},
    nulls: {},
    badges: {},
    labels: {},
    emptyRows: null,
    layout: null,
    description: describe(rowNodes, structureType, hasTail)
  };

  let x = PAD;
  const nullCandidates = {};

  if (!rowNodes.length && !detached) {
    // Lista vacía sin centinela: head (y tail) apuntan a NULL.
    const rows = [['head', 'head']];
    if (hasTail) rows.push(['tail', 'tail']);
    model.emptyRows = rows.map(([text, style], i) => ({
      text, style, cy: MID_Y + (i - (rows.length - 1) / 2) * 32
    }));
    x = PAD + badgeWidth('head') + 46 + nullWidth();
    if (floating) {
      model.nodes[floating.id] = {
        id: floating.id, value: floating.value, x: PAD, y: FLOAT_BOX_Y, place: 'above',
        state: HIGHLIGHT_STATES[highlights[floating.id]] || 'new'
      };
      x = Math.max(x, PAD + boxW);
    }
  } else {
    // Hueco en la fila: donde va el nodo nuevo o de donde salió el desenlazado.
    let gap = null;
    if (floating) gap = Number.isInteger(floating.targetIndex) ? floating.targetIndex : rowIds.length;
    else if (detached) gap = Number.isInteger(detached.index) ? detached.index : rowIds.length;
    if (gap !== null) gap = Math.min(Math.max(gap, 0), rowIds.length);
    const slots = rowIds.slice();
    if (gap !== null) slots.splice(gap, 0, null);

    if (isDoubly) {
      nullCandidates.left = { x, cy: MID_Y + DOUBLE_OFFSET, w: nullWidth() };
      x += nullWidth() + 46;
    } else if (isCircular) {
      x += 46;
    }
    const slotX = [];
    slots.forEach((id, k) => {
      slotX.push(x);
      if (id) {
        const node = rowNodes[rowIds.indexOf(id)];
        model.nodes[id] = {
          id, value: node.value, x, y: BOX_Y, place: 'row', index: rowIds.indexOf(id),
          state: HIGHLIGHT_STATES[highlights[id]] || null
        };
      }
      x += boxW;
      if (k < slots.length - 1) x += EDGE_GAP;
    });
    if (!isCircular) {
      x += 42;
      nullCandidates.right = { x, cy: MID_Y + (isDoubly ? -DOUBLE_OFFSET : 0), w: nullWidth() };
      x += nullWidth();
    } else {
      x += 50;
    }
    const gapX = gap !== null ? slotX[gap] : PAD;
    if (floating) {
      model.nodes[floating.id] = {
        id: floating.id, value: floating.value, x: gapX, y: FLOAT_BOX_Y, place: 'above',
        state: HIGHLIGHT_STATES[highlights[floating.id]] || 'new'
      };
    }
    if (detached) {
      model.nodes[detached.id] = {
        id: detached.id, value: detached.value, x: gapX, y: DROP_Y, place: 'below',
        state: HIGHLIGHT_STATES[highlights[detached.id]] || 'removing'
      };
    }
  }

  // Enlaces: los del paso o, si no trae, los que surgen del orden de la fila.
  const links = step?.links || defaultLinks(rowIds, structureType).map((l) => {
    const hl = step?.linkHighlight;
    const changed = Boolean(hl && l.kind === 'next' && rowIds[hl.from] === l.from);
    return { ...l, changed };
  });
  for (const l of links) {
    const src = model.nodes[l.from];
    if (!src) continue;
    if (l.kind === 'prev' && !isDoubly) continue;
    let to = l.to;
    if (to === null || to === undefined) {
      // A NULL solo se dibuja desde la fila (un nodo suelto con NULL no lleva flecha).
      const side = l.kind === 'next' ? 'right' : 'left';
      if (src.place !== 'row' || !nullCandidates[side]) continue;
      model.nulls[side] = nullCandidates[side];
      to = `NULL:${side}`;
    } else if (!model.nodes[to]) {
      continue;
    }
    const key = `${l.from}:${l.kind}`;
    model.links[key] = { key, from: l.from, kind: l.kind, to, changed: Boolean(l.changed) };
  }

  // Punteros y etiquetas de cada nodo.
  const perNode = {};
  const add = (id, entry) => {
    (perNode[id] = perNode[id] || []).push(entry);
  };
  if (floating && model.nodes[floating.id]) add(floating.id, ['nuevo', floating.label || 'nuevo', 'new', 'top']);
  for (const name of POINTER_NAMES) {
    const id = resolvePointer(pointers[name], rowIds);
    if (!id || !model.nodes[id]) continue;
    if (name === 'tail' && !hasTail) continue;
    add(id, [name, name, name, name === 'tail' ? 'bottom' : 'top']);
  }
  for (const [id, entries] of Object.entries(perNode)) {
    const node = model.nodes[id];
    const cx = node.x + boxW / 2;
    // Fuera de la fila todas van del mismo lado: arriba el nuevo, abajo el desenlazado.
    const side = (e) => (node.place === 'above' ? 'top' : node.place === 'below' ? 'bottom' : e[3]);
    const top = entries.filter((e) => side(e) === 'top').map(([k, t, s]) => [k, k === 'nuevo' ? t : `${t} ↓`, s]);
    const bottom = entries.filter((e) => side(e) === 'bottom').map(([k, t, s]) => [k, `↑ ${t}`, s]);
    const topY = node.place === 'above' ? FLOAT_BADGE_Y : TOP_BADGES_Y;
    const bottomY = node.place === 'below' ? DROP_BADGES_Y : BOTTOM_BADGES_Y;
    if (top.length) placeBadges(model.badges, cx, topY, top);
    if (bottom.length) placeBadges(model.badges, cx, bottomY, bottom);
  }
  for (const node of Object.values(model.nodes)) {
    if (node.place === 'row') {
      model.labels[node.id] = { x: node.x + boxW / 2, y: INDEX_Y, text: `[${node.index}]` };
    }
  }

  let bottom = isCircular ? LOOP_Y + 18 : BOTTOM_BADGES_Y + BADGE_H;
  if (detached) bottom = DROP_BADGES_Y + BADGE_H;
  model.layout = { x: 0, y: -PAD, w: x + PAD, h: bottom + 2 * PAD };
  return model;
}

function describe(nodes, structureType, hasTail) {
  if (!nodes.length) return `Lista vacía: head = NULL${hasTail ? ', tail = NULL' : ''}.`;
  const values = nodes.map((n) => String(n.value));
  const end = structureType === 'circular_singly_linked' ? 'vuelve a head' : 'NULL';
  return `Lista: head → ${values.join(' → ')} → ${end}.`;
}

/** Área reservada intermedia entre dos modelos (para encuadrar durante la animación). */
export function lerpLayout(a, b, t) {
  if (!a) return b.layout;
  const e = easeInOut(t);
  return {
    x: lerp(a.layout.x, b.layout.x, e),
    y: lerp(a.layout.y, b.layout.y, e),
    w: lerp(a.layout.w, b.layout.w, e),
    h: lerp(a.layout.h, b.layout.h, e)
  };
}

// ---------------------------------------------------------------------------
// 2. Primitivas de dibujo
// ---------------------------------------------------------------------------

export function badgeItems(items, b, alpha) {
  items.push({
    type: 'rect', x: b.x, y: b.y, w: b.w, h: BADGE_H, r: BADGE_H / 2,
    fill: `${b.style}Fill`, stroke: `${b.style}Stroke`, lw: 1, alpha
  });
  items.push({
    type: 'text', x: b.x + b.w / 2, y: b.y + BADGE_H / 2, text: b.text,
    fill: `${b.style}Text`, size: BADGE_FONT, weight: 700, align: 'center', alpha
  });
}

function nullItems(items, n, alpha) {
  const h = 22;
  items.push({
    type: 'rect', x: n.x, y: n.cy - h / 2, w: n.w, h, r: 6,
    fill: 'cellFill', stroke: 'border', lw: 1, dash: [4, 3], alpha
  });
  items.push({
    type: 'text', x: n.x + n.w / 2, y: n.cy, text: 'NULL',
    fill: 'muted', size: SMALL_FONT, weight: 700, align: 'center', alpha
  });
}

// Flecha recta en cualquier dirección: línea y punta triangular.
export function arrowItems(items, x1, y1, x2, y2, { stroke = 'edge', lw = 2, dash = null, alpha = 1 } = {}) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 2) return;
  const ux = (x2 - x1) / len;
  const uy = (y2 - y1) / len;
  const head = Math.min(7, len);
  const bx = x2 - ux * head;
  const by = y2 - uy * head;
  items.push({ type: 'line', x1, y1, x2: bx, y2: by, stroke, lw, dash, alpha });
  items.push({
    type: 'poly',
    points: [[bx - uy * 4.5, by + ux * 4.5], [x2, y2], [bx + uy * 4.5, by - ux * 4.5]],
    fill: stroke,
    alpha
  });
}

function nodeItems(items, node, { isDoubly, dataW, boxW, alpha }) {
  const { x, y, state } = node;
  const w = boxW;
  if (state) {
    // Halo del estado (nuevo, activo, encontrado, eliminándose).
    items.push({
      type: 'rect', x: x - 3, y: y - 3, w: w + 6, h: NODE_H + 6, r: 11,
      fill: null, stroke: `${state}Glow`, lw: 4, alpha
    });
  }
  const border = state ? `${state}Stroke` : 'border';
  items.push({ type: 'rect', x, y, w, h: NODE_H, r: 8, fill: 'nodeFill', stroke: border, lw: 2, alpha });
  let cx = x;
  const ptrCell = (label) => {
    items.push({ type: 'rect', x: cx + 1, y: y + 1, w: PTR_CELL_W - 2, h: NODE_H - 2, r: 0, fill: 'cellFill', alpha });
    items.push({
      type: 'text', x: cx + PTR_CELL_W / 2, y: y + NODE_H / 2, text: label,
      fill: 'muted', size: PTR_FONT, weight: 400, align: 'center', alpha
    });
    cx += PTR_CELL_W;
  };
  const separator = () => {
    items.push({ type: 'line', x1: cx, y1: y + 1, x2: cx, y2: y + NODE_H - 1, stroke: 'border', lw: 1, alpha });
  };
  if (isDoubly) {
    ptrCell('prev');
    separator();
  }
  const cellW = w - PTR_CELL_W - (isDoubly ? PTR_CELL_W : 0);
  items.push({
    type: 'text', x: cx + cellW / 2, y: y + NODE_H / 2, text: String(node.value),
    fill: 'text', size: VALUE_FONT, weight: 700, align: 'center', alpha
  });
  cx += cellW;
  separator();
  ptrCell('next');
  // El borde va de nuevo encima, para que las celdas no lo tapen.
  items.push({ type: 'rect', x, y, w, h: NODE_H, r: 8, fill: null, stroke: border, lw: 2, alpha });
  void dataW;
}

// Geometría de un enlace con las posiciones del cuadro: una recta o, si next
// vuelve hacia la izquierda (la circular), un lazo por debajo de la fila. Si
// es recta o lazo lo decide el modelo del paso al que pertenece el enlace
// (ref), no el cuadro intermedio: así un nodo que se desliza no convierte una
// flecha en lazo a mitad de camino.
function linkGeometry(link, pos, nulls, boxW, isDoubly, ref) {
  const src = pos[link.from];
  if (!src) return null;
  const off = isDoubly ? DOUBLE_OFFSET : 0;
  if (link.kind === 'next') {
    const sx = src.x + boxW;
    const sy = src.y + NODE_H / 2 - off;
    let tx;
    let ty;
    let target = null;
    if (link.to.startsWith('NULL:')) {
      const nl = nulls[link.to.slice(5)];
      if (!nl) return null;
      tx = nl.x;
      ty = nl.cy;
    } else {
      target = pos[link.to];
      if (!target) return null;
      tx = target.x;
      ty = target.y + NODE_H / 2 - off;
    }
    const refSrc = ref.nodes[link.from];
    const refTarget = ref.nodes[link.to];
    const isLoop = refSrc && refTarget ? refTarget.x < refSrc.x + ref.boxW - 1 : Boolean(target && tx < sx - 1);
    if (target && isLoop) {
      const outside = Math.abs(src.y - BOX_Y) > 1 || Math.abs(target.y - BOX_Y) > 1;
      const depth = LOOP_Y + (outside ? 14 : 0);
      return {
        type: 'loop',
        commands: [
          ['M', sx + 2, sy],
          ['L', sx + 14, sy],
          ['C', sx + 34, sy, sx + 34, depth, sx + 14, depth],
          ['L', tx - 14, depth],
          ['C', tx - 34, depth, tx - 34, ty, tx - 14, ty],
          ['L', tx - 7, ty]
        ],
        tip: { x: tx, y: ty }
      };
    }
    return { type: 'line', a: { x: sx + 2, y: sy }, b: { x: tx - 2, y: ty } };
  }
  // prev: sale por la izquierda hacia el borde derecho del destino.
  const sx = src.x;
  const sy = src.y + NODE_H / 2 + off;
  let tx;
  let ty;
  if (link.to.startsWith('NULL:')) {
    const nl = nulls[link.to.slice(5)];
    if (!nl) return null;
    tx = nl.x + nl.w;
    ty = nl.cy;
  } else {
    const target = pos[link.to];
    if (!target) return null;
    tx = target.x + boxW;
    ty = target.y + NODE_H / 2 + off;
  }
  return { type: 'line', a: { x: sx - 2, y: sy }, b: { x: tx + 2, y: ty } };
}

function linkStyle(link, alpha) {
  if (link.changed) return { stroke: 'edgeHighlight', lw: 2.6, alpha };
  return { stroke: link.kind === 'prev' ? 'edgePrev' : 'edge', lw: 2, alpha };
}

function geometryItems(items, geom, style) {
  if (!geom) return;
  if (geom.type === 'line') {
    arrowItems(items, geom.a.x, geom.a.y, geom.b.x, geom.b.y, style);
    return;
  }
  const stroke = style.stroke === 'edgeHighlight' ? 'edgeHighlight' : 'loop';
  items.push({ type: 'path', stroke, lw: style.lw, dash: [5, 4], commands: geom.commands, alpha: style.alpha });
  const { x, y } = geom.tip;
  items.push({ type: 'poly', points: [[x - 7, y - 4.5], [x, y], [x - 7, y + 4.5]], fill: stroke, alpha: style.alpha });
}

// Une dos diccionarios por clave: [clave, deA, deB].
function union(a, b) {
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  return [...keys].map((k) => [k, a?.[k], b?.[k]]);
}

export function emptyItems(items, rows, alpha) {
  for (const row of rows) {
    const w = badgeWidth(row.text);
    badgeItems(items, { x: PAD, y: row.cy - BADGE_H / 2, w, text: row.text, style: row.style }, alpha);
    arrowItems(items, PAD + w + 6, row.cy, PAD + w + 40, row.cy, { alpha });
    nullItems(items, { x: PAD + w + 46, cy: row.cy, w: nullWidth() }, alpha);
  }
}

/**
 * Primitivas del cuadro entre el modelo a (t = 0) y el b (t = 1). Sin a,
 * dibuja b quieto.
 */
export function renderFrame(a, b, t = 1) {
  const items = [];
  const from = a || b;
  const e = a ? easeInOut(t) : 1;
  const boxW = lerp(from.boxW, b.boxW, e);
  const { isDoubly } = b;

  // Lista vacía (head = NULL): aparece o desaparece con un fundido.
  if (from.emptyRows && b.emptyRows) emptyItems(items, b.emptyRows, 1);
  else {
    if (from.emptyRows) emptyItems(items, from.emptyRows, 1 - e);
    if (b.emptyRows) emptyItems(items, b.emptyRows, e);
  }

  // Posiciones del cuadro.
  const pos = {};
  const nodeAlpha = {};
  for (const [id, na, nb] of union(from.nodes, b.nodes)) {
    if (na && nb) {
      pos[id] = { ...nb, ...lerpPoint(na, nb, e) };
      nodeAlpha[id] = 1;
    } else {
      pos[id] = { ...(nb || na) };
      nodeAlpha[id] = nb ? e : 1 - e;
    }
  }
  const nulls = {};
  const nullAlpha = {};
  for (const [k, na, nb] of union(from.nulls, b.nulls)) {
    nulls[k] = na && nb ? { ...nb, x: lerp(na.x, nb.x, e), cy: lerp(na.cy, nb.cy, e) } : { ...(nb || na) };
    nullAlpha[k] = na && nb ? 1 : nb ? e : 1 - e;
  }

  for (const [k, n] of Object.entries(nulls)) nullItems(items, n, nullAlpha[k]);

  // Enlaces. Si un enlace cambia de destino, su punta viaja del viejo al nuevo.
  for (const [, la, lb] of union(from.links, b.links)) {
    if (la && lb) {
      const gb = linkGeometry(lb, pos, nulls, boxW, isDoubly, b);
      if (la.to === lb.to) {
        geometryItems(items, gb, linkStyle(lb, 1));
        continue;
      }
      const ga = linkGeometry(la, pos, nulls, boxW, isDoubly, from);
      if (ga?.type === 'line' && gb?.type === 'line') {
        geometryItems(items, { type: 'line', a: gb.a, b: lerpPoint(ga.b, gb.b, e) }, linkStyle(lb, 1));
      } else {
        geometryItems(items, ga, linkStyle(la, 1 - e));
        geometryItems(items, gb, linkStyle(lb, e));
      }
    } else if (lb) {
      // Enlace nuevo: la flecha crece desde su origen.
      const gb = linkGeometry(lb, pos, nulls, boxW, isDoubly, b);
      if (gb?.type === 'line' && a) {
        geometryItems(items, { type: 'line', a: gb.a, b: lerpPoint(gb.a, gb.b, e) }, linkStyle(lb, 1));
      } else {
        geometryItems(items, gb, linkStyle(lb, e));
      }
    } else {
      geometryItems(items, linkGeometry(la, pos, nulls, boxW, isDoubly, from), linkStyle(la, 1 - e));
    }
  }

  // Nodos.
  for (const [id, node] of Object.entries(pos)) {
    nodeItems(items, node, { isDoubly, dataW: b.dataW, boxW, alpha: nodeAlpha[id] });
  }

  // Índices y punteros (head, tail, curr, prev): se desplazan entre nodos.
  for (const [, la, lb] of union(from.labels, b.labels)) {
    const l = la && lb ? { ...lb, ...lerpPoint(la, lb, e) } : lb || la;
    const alpha = la && lb ? 1 : lb ? e : 1 - e;
    items.push({ type: 'text', x: l.x, y: l.y, text: l.text, fill: 'muted', size: SMALL_FONT, weight: 400, align: 'center', alpha });
  }
  for (const [, ba, bb] of union(from.badges, b.badges)) {
    const badge = ba && bb ? { ...bb, ...lerpPoint(ba, bb, e), w: lerp(ba.w, bb.w, e) } : bb || ba;
    badgeItems(items, badge, ba && bb ? 1 : bb ? e : 1 - e);
  }

  // Lo que ya no se ve no se exporta.
  return items.filter((it) => (it.alpha ?? 1) > 0.001);
}

/**
 * Escena quieta de un paso.
 * @returns {{ items: Array, layout: {x,y,w,h}, content: {x,y,w,h}, description: string, model: object }}
 *   layout: área reservada (para encuadrar la vista);
 *   content: área ocupada por el dibujo (para exportar sin márgenes de más).
 */
export function buildListScene(step, opts) {
  const model = layoutStep(step, opts);
  const items = renderFrame(null, model);
  return { items, layout: model.layout, content: contentBounds(items), description: model.description, model };
}

// Rectángulo que ocupa el dibujo, con un margen chico.
export function contentBounds(items, margin = 8) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (x, y) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };
  for (const it of items) {
    if (it.type === 'rect') {
      const half = (it.lw || 0) / 2;
      add(it.x - half, it.y - half);
      add(it.x + it.w + half, it.y + it.h + half);
    } else if (it.type === 'line') {
      add(it.x1, it.y1);
      add(it.x2, it.y2);
    } else if (it.type === 'poly') {
      it.points.forEach(([px, py]) => add(px, py));
    } else if (it.type === 'path') {
      // Los puntos de control de las curvas acotan la curva.
      it.commands.forEach((c) => {
        for (let i = 1; i < c.length; i += 2) add(c[i], c[i + 1]);
      });
    } else if (it.type === 'text') {
      const w = textWidth(it.text, it.size);
      const left = it.align === 'center' ? it.x - w / 2 : it.x;
      add(left, it.y - it.size * 0.7);
      add(left + w, it.y + it.size * 0.7);
    }
  }
  if (minX === Infinity) return { x: 0, y: 0, w: 1, h: 1 };
  return {
    x: Math.floor(minX - margin),
    y: Math.floor(minY - margin),
    w: Math.ceil(maxX - minX + 2 * margin),
    h: Math.ceil(maxY - minY + 2 * margin)
  };
}

// ---------------------------------------------------------------------------
// Paleta
// ---------------------------------------------------------------------------

/**
 * Colores de la escena a partir de las variables CSS del tema.
 * @param {(name: string) => string} cssVar devuelve el valor de una variable (--text-main, ...)
 * @param {boolean} light tema claro
 */
export function makePalette(cssVar, light) {
  const v = (name, fallback) => (cssVar(name) || '').trim() || fallback;
  const success = v('--success', '#10b981');
  const warning = v('--warning', '#f59e0b');
  const danger = v('--danger', '#ef4444');
  const blue = v('--brand-blue', '#78aad9');
  return {
    text: v('--text-main', '#f7f4f0'),
    muted: v('--text-muted', '#a9a49c'),
    border: v('--border-color', '#3a3a3a'),
    nodeFill: v('--bg-dark', '#1e1e1e'),
    cellFill: v('--bg-panel', '#2a2a2a'),
    edge: v('--text-muted', '#a9a49c'),
    edgePrev: v('--accent', '#78aad9'),
    edgeHighlight: success,
    loop: blue,
    headFill: 'rgba(120, 170, 217, 0.22)',
    headStroke: blue,
    headText: v('--accent', '#78aad9'),
    tailFill: 'rgba(233, 88, 10, 0.18)',
    tailStroke: v('--brand-flame', '#e9580a'),
    tailText: light ? '#c2410c' : '#fb923c',
    currFill: 'rgba(245, 158, 11, 0.2)',
    currStroke: warning,
    currText: light ? '#92400e' : '#fbbf24',
    prevFill: 'rgba(168, 85, 247, 0.2)',
    prevStroke: '#a855f7',
    prevText: light ? '#6b21a8' : '#d8b4fe',
    newFill: 'rgba(16, 185, 129, 0.22)',
    newStroke: success,
    newText: light ? '#065f46' : '#34d399',
    newGlow: 'rgba(16, 185, 129, 0.25)',
    activeStroke: warning,
    activeGlow: 'rgba(245, 158, 11, 0.25)',
    foundStroke: success,
    foundGlow: 'rgba(16, 185, 129, 0.3)',
    removingStroke: danger,
    removingGlow: 'rgba(239, 68, 68, 0.28)',
    // Elemento elegido con un clic (selection.js).
    selectedStroke: v('--accent', '#78aad9'),
    selectedGlow: 'rgba(120, 170, 217, 0.4)',
    barSelected: v('--accent', '#78aad9'),
    // Ordenamiento (arrayScene.js).
    minStroke: '#a855f7',
    minGlow: 'rgba(168, 85, 247, 0.3)',
    keyStroke: v('--brand-flame', '#e9580a'),
    keyGlow: 'rgba(233, 88, 10, 0.28)',
    sortedFill: 'rgba(16, 185, 129, 0.16)',
    partialFill: 'rgba(120, 170, 217, 0.16)',
    barFill: 'rgba(120, 170, 217, 0.55)',
    barActive: 'rgba(245, 158, 11, 0.75)',
    barSwap: 'rgba(16, 185, 129, 0.75)',
    barMin: 'rgba(168, 85, 247, 0.7)',
    barKey: 'rgba(233, 88, 10, 0.7)',
    barSorted: 'rgba(16, 185, 129, 0.45)'
  };
}

// Variables de cada tema que usa la escena, para descargar la imagen con los
// colores de un tema distinto del que está activo. Copia de
// src/assets/style.css (:root y body.light-theme); listScene.test.js
// verifica que coincidan.
export const THEME_VARS = {
  dark: {
    '--brand-blue': '#78aad9',
    '--brand-flame': '#e9580a',
    '--bg-dark': '#1e1e1e',
    '--bg-panel': '#2a2a2a',
    '--border-color': '#3a3a3a',
    '--text-main': '#f7f4f0',
    '--text-muted': '#a9a49c',
    '--accent': '#78aad9',
    '--success': '#10b981',
    '--danger': '#ef4444',
    '--warning': '#f59e0b'
  },
  light: {
    '--brand-blue': '#78aad9',
    '--brand-flame': '#e9580a',
    '--bg-dark': '#faf8f5',
    '--bg-panel': '#e9e5de',
    '--border-color': '#d6d0c6',
    '--text-main': '#1e1e1e',
    '--text-muted': '#57524b',
    '--accent': '#2c6aa3',
    '--success': '#15803d',
    '--danger': '#b91c1c',
    '--warning': '#b45309'
  }
};

/** Paleta de un tema concreto ('light' o 'dark'), sin depender del DOM. */
export function themePalette(theme) {
  const vars = THEME_VARS[theme === 'light' ? 'light' : 'dark'];
  return makePalette((name) => vars[name] || '', theme === 'light');
}

// ---------------------------------------------------------------------------
// Dibujo en canvas
// ---------------------------------------------------------------------------

function canvasFont(it, fontFamily) {
  return `${it.weight || 400} ${it.size}px ${fontFamily}`;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r || 0, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Dibuja la escena en un contexto 2D ya transformado (zoom y desplazamiento). */
export function drawScene(ctx, scene, palette, fontFamily) {
  const color = (key) => (key ? palette[key] || key : null);
  for (const it of scene.items) {
    ctx.setLineDash(it.dash || []);
    ctx.globalAlpha = it.alpha ?? 1;
    if (it.type === 'rect') {
      roundRectPath(ctx, it.x, it.y, it.w, it.h, it.r);
      if (it.fill) {
        ctx.fillStyle = color(it.fill);
        ctx.fill();
      }
      if (it.stroke) {
        ctx.strokeStyle = color(it.stroke);
        ctx.lineWidth = it.lw || 1;
        ctx.stroke();
      }
    } else if (it.type === 'line') {
      ctx.beginPath();
      ctx.moveTo(it.x1, it.y1);
      ctx.lineTo(it.x2, it.y2);
      ctx.strokeStyle = color(it.stroke);
      ctx.lineWidth = it.lw || 1;
      ctx.stroke();
    } else if (it.type === 'poly') {
      ctx.beginPath();
      it.points.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.closePath();
      ctx.fillStyle = color(it.fill);
      ctx.fill();
    } else if (it.type === 'path') {
      ctx.beginPath();
      for (const [cmd, ...a] of it.commands) {
        if (cmd === 'M') ctx.moveTo(a[0], a[1]);
        else if (cmd === 'L') ctx.lineTo(a[0], a[1]);
        else if (cmd === 'C') ctx.bezierCurveTo(a[0], a[1], a[2], a[3], a[4], a[5]);
      }
      ctx.strokeStyle = color(it.stroke);
      ctx.lineWidth = it.lw || 1;
      ctx.stroke();
    } else if (it.type === 'text') {
      ctx.font = canvasFont(it, fontFamily);
      ctx.fillStyle = color(it.fill);
      ctx.textAlign = it.align === 'center' ? 'center' : 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(it.text, it.x, it.y);
    }
  }
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------------------
// Exportación a SVG
// ---------------------------------------------------------------------------

function escapeXml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const num = (n) => String(Math.round(n * 100) / 100);

// rgba() se escribe como color + opacidad, que entienden todos los editores de SVG.
function paint(attr, value) {
  if (!value) return `${attr}="none"`;
  const m = /^rgba\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/.exec(value);
  if (m) return `${attr}="rgb(${m[1]},${m[2]},${m[3]})" ${attr}-opacity="${m[4]}"`;
  return `${attr}="${escapeXml(value)}"`;
}

/** SVG independiente, sin fondo (transparente), recortado al contenido. */
export function sceneToSvg(scene, palette, fontFamily, bounds = scene.content) {
  const color = (key) => (key ? palette[key] || key : null);
  const out = [];
  const family = escapeXml(String(fontFamily).replace(/"/g, "'"));
  for (const it of scene.items) {
    const dash = (it.dash ? ` stroke-dasharray="${it.dash.join(' ')}"` : '')
      + ((it.alpha ?? 1) < 1 ? ` opacity="${num(it.alpha)}"` : '');
    if (it.type === 'rect') {
      const stroke = it.stroke ? ` ${paint('stroke', color(it.stroke))} stroke-width="${num(it.lw || 1)}"` : '';
      out.push(
        `<rect x="${num(it.x)}" y="${num(it.y)}" width="${num(it.w)}" height="${num(it.h)}" rx="${num(it.r || 0)}" `
        + `${paint('fill', color(it.fill))}${stroke}${dash}/>`
      );
    } else if (it.type === 'line') {
      out.push(
        `<line x1="${num(it.x1)}" y1="${num(it.y1)}" x2="${num(it.x2)}" y2="${num(it.y2)}" `
        + `${paint('stroke', color(it.stroke))} stroke-width="${num(it.lw || 1)}"${dash}/>`
      );
    } else if (it.type === 'poly') {
      const pts = it.points.map(([px, py]) => `${num(px)},${num(py)}`).join(' ');
      out.push(`<polygon points="${pts}" ${paint('fill', color(it.fill))}${dash}/>`);
    } else if (it.type === 'path') {
      const d = it.commands.map(([cmd, ...a]) => `${cmd} ${a.map(num).join(' ')}`).join(' ');
      out.push(
        `<path d="${d}" fill="none" ${paint('stroke', color(it.stroke))} stroke-width="${num(it.lw || 1)}"${dash}/>`
      );
    } else if (it.type === 'text') {
      const anchor = it.align === 'center' ? 'middle' : 'start';
      out.push(
        `<text x="${num(it.x)}" y="${num(it.y)}" font-size="${num(it.size)}" font-weight="${it.weight || 400}" `
        + `text-anchor="${anchor}" dominant-baseline="central" ${paint('fill', color(it.fill))}${dash}>${escapeXml(it.text)}</text>`
      );
    }
  }
  const { x, y, w, h } = bounds;
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n'
    + `<svg xmlns="http://www.w3.org/2000/svg" width="${num(w)}" height="${num(h)}" `
    + `viewBox="${num(x)} ${num(y)} ${num(w)} ${num(h)}" font-family="${family}">\n`
    + `<title>${escapeXml(scene.description || '')}</title>\n`
    + out.join('\n')
    + '\n</svg>\n'
  );
}
