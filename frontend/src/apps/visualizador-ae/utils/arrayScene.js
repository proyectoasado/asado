// Escena del arreglo de ordenamiento: celdas con el valor e índice, una barra
// de altura proporcional sobre cada una y los índices del algoritmo (i, j,
// min/max, key). Igual que listScene.js: un modelo por paso (layoutArrayStep)
// y primitivas de dibujo, con cuadros intermedios entre dos pasos
// (renderArrayFrame) para animar intercambios y desplazamientos.

import { badgeItems, badgeWidth, contentBounds, easeInOut } from './listScene.js';

const PAD = 24;
export const CELL_H = 40;
const GAP = 8;
const VALUE_FONT = 14;
const SMALL_FONT = 11;
const BADGE_H = 20;
const MARKER_ROW = BADGE_H + 3;
// Hasta tres índices sobre la misma posición (i, j y min), uno debajo del otro.
const MARKER_ROWS = 3;
const BAR_TOP = MARKER_ROWS * MARKER_ROW + 8;
const BAR_MAX = 110;
const BAR_MIN = 6;
const CELL_Y = BAR_TOP + BAR_MAX + 6;
const INDEX_Y = CELL_Y + CELL_H + 12;
// Franja de abajo: la key de inserción mientras se corren los demás.
const LIFT_Y = INDEX_Y + 22;
const KEY_BADGE_Y = LIFT_Y + CELL_H + 8;
// Cuánto baja el elemento que va hacia la derecha en un intercambio.
const DIP = 52;

const MARKER_STYLES = { i: 'head', j: 'curr', min: 'prev', max: 'prev', key: 'tail' };
const MARKER_ORDER = ['i', 'j', 'min', 'max'];
const STATES = { compare: 'active', swap: 'new', min: 'min', key: 'key', selected: 'selected' };
const BAR_COLORS = { compare: 'barActive', swap: 'barSwap', min: 'barMin', key: 'barKey', selected: 'barSelected' };

const lerp = (a, b, t) => a + (b - a) * t;

function describe(values) {
  return values.length ? `Arreglo: [${values.join(', ')}].` : 'Arreglo vacío.';
}

/** Modelo de un paso del arreglo (ver sortingEngine.js). */
export function layoutArrayStep(step) {
  const items = step?.items || (step?.nodes || []).map((n) => ({ ...n }));
  const lifted = step?.lifted || null;
  const highlights = step?.highlights || {};
  const sorted = new Set(step?.sorted || []);
  const partial = step?.partial || null;

  const all = [...items.filter(Boolean), ...(lifted ? [lifted] : [])];
  const longest = all.reduce((m, x) => Math.max(m, String(x.value).length), 1);
  const cellW = Math.max(46, Math.ceil(longest * VALUE_FONT * 0.62 + 18));

  // Altura de las barras: proporcional al valor; con negativos, a la
  // distancia al mínimo.
  const vals = all.map((x) => Number(x.value));
  const max = vals.length ? Math.max(...vals) : 1;
  const min = vals.length ? Math.min(...vals) : 0;
  const barH = (v) => {
    if (min >= 0) return max > 0 ? BAR_MIN + (v / max) * (BAR_MAX - BAR_MIN) : BAR_MIN;
    return max > min ? BAR_MIN + ((v - min) / (max - min)) * (BAR_MAX - BAR_MIN) : BAR_MIN;
  };

  const model = {
    cellW,
    cells: {},
    indexLabels: {},
    badges: {},
    layout: null,
    description: describe(items.filter(Boolean).map((x) => x.value)),
    empty: !items.length
  };
  const slotX = (k) => PAD + k * (cellW + GAP);

  items.forEach((item, k) => {
    const x = slotX(k);
    model.indexLabels[k] = { x: x + cellW / 2, y: INDEX_Y, text: `[${k}]` };
    if (!item) return;
    let region = null;
    if (sorted.has(k)) region = 'sorted';
    else if (partial && k >= partial.from && k < partial.to) region = 'partial';
    model.cells[item.id] = {
      id: item.id, value: item.value, x, y: CELL_Y,
      state: highlights[item.id] || null, region, barH: barH(Number(item.value)), showBar: 1
    };
  });
  if (lifted) {
    model.cells[lifted.id] = {
      id: lifted.id, value: lifted.value, x: slotX(lifted.at ?? 0), y: LIFT_Y,
      state: highlights[lifted.id] || 'key', region: null, barH: barH(Number(lifted.value)), showBar: 0
    };
  }

  // Índices del algoritmo sobre su posición; la key, debajo de su celda.
  const perSlot = {};
  for (const name of MARKER_ORDER) {
    const k = step?.markers?.[name];
    if (!Number.isInteger(k) || k < 0 || k >= items.length) continue;
    (perSlot[k] = perSlot[k] || []).push(name);
  }
  for (const [k, names] of Object.entries(perSlot)) {
    const cx = slotX(Number(k)) + cellW / 2;
    names.forEach((name, row) => {
      const text = `${name} ↓`;
      const w = badgeWidth(text);
      // El de más abajo queda pegado a la barra.
      const y = (MARKER_ROWS - names.length + row) * MARKER_ROW;
      model.badges[name] = { x: cx - w / 2, y, w, text, style: MARKER_STYLES[name] };
    });
  }
  if (lifted) {
    const text = '↑ key';
    const w = badgeWidth(text);
    model.badges.key = { x: slotX(lifted.at ?? 0) + cellW / 2 - w / 2, y: KEY_BADGE_Y, w, text, style: 'tail' };
  }

  const width = Math.max(items.length, 1) * (cellW + GAP) - GAP;
  // La franja de la key se reserva durante toda la inserción (partial), así
  // la vista no cambia de tamaño en cada pasada.
  const bottom = lifted || partial ? KEY_BADGE_Y + BADGE_H : INDEX_Y + 10;
  model.layout = { x: 0, y: -PAD, w: width + 2 * PAD, h: bottom + 2 * PAD };
  return model;
}

function cellItems(items, c, cellW, alpha) {
  const { x, y } = c;
  const bar = c.barH;
  const barAlpha = alpha * c.showBar;
  if (barAlpha > 0.001) {
    const barColor = BAR_COLORS[c.state] || (c.region === 'sorted' ? 'barSorted' : 'barFill');
    items.push({
      type: 'rect', x: x + 5, y: y - 4 - bar, w: cellW - 10, h: bar, r: 3,
      fill: barColor, alpha: barAlpha
    });
  }
  const state = STATES[c.state];
  if (state) {
    items.push({
      type: 'rect', x: x - 3, y: y - 3, w: cellW + 6, h: CELL_H + 6, r: 9,
      fill: null, stroke: `${state}Glow`, lw: 4, alpha
    });
  }
  const fill = c.region === 'sorted' ? 'sortedFill' : c.region === 'partial' ? 'partialFill' : null;
  items.push({ type: 'rect', x, y, w: cellW, h: CELL_H, r: 6, fill: 'nodeFill', alpha });
  if (fill) items.push({ type: 'rect', x, y, w: cellW, h: CELL_H, r: 6, fill, alpha });
  items.push({
    type: 'rect', x, y, w: cellW, h: CELL_H, r: 6, fill: null,
    stroke: state ? `${state}Stroke` : c.region === 'sorted' ? 'foundStroke' : 'border', lw: 2, alpha
  });
  items.push({
    type: 'text', x: x + cellW / 2, y: y + CELL_H / 2, text: String(c.value),
    fill: 'text', size: VALUE_FONT, weight: 700, align: 'center', alpha
  });
}

function union(a, b) {
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  return [...keys].map((k) => [k, a?.[k], b?.[k]]);
}

/** Primitivas del cuadro entre el modelo a (t = 0) y el b (t = 1). */
export function renderArrayFrame(a, b, t = 1) {
  const items = [];
  const from = a || b;
  const e = a ? easeInOut(t) : 1;
  const cellW = lerp(from.cellW, b.cellW, e);

  for (const [, la, lb] of union(from.indexLabels, b.indexLabels)) {
    const l = lb || la;
    const alpha = la && lb ? 1 : lb ? e : 1 - e;
    items.push({ type: 'text', x: l.x, y: l.y, text: l.text, fill: 'muted', size: SMALL_FONT, weight: 400, align: 'center', alpha });
  }

  // Intercambio: dos elementos de la fila se cruzan. El que va a la derecha
  // pasa por abajo. En un desplazamiento (inserción) no hace falta: el lugar
  // de destino está libre y la key ocupa la franja de abajo.
  const inRow = (ca, cb) => Math.abs(ca.y - CELL_Y) < 1 && Math.abs(cb.y - CELL_Y) < 1;
  const pairs = union(from.cells, b.cells);
  const crossing = pairs.some(([, ca, cb]) => ca && cb && inRow(ca, cb) && ca.x - cb.x > 1);

  // Primero los que no se mueven, después los que se desplazan (quedan encima).
  const cells = pairs.map(([, ca, cb]) => {
    if (ca && cb) {
      const x = lerp(ca.x, cb.x, e);
      let y = lerp(ca.y, cb.y, e);
      const movingRight = cb.x - ca.x > 1 && inRow(ca, cb);
      if (movingRight && crossing) y += DIP * Math.sin(Math.PI * e);
      return {
        cell: {
          ...cb, x, y,
          barH: lerp(ca.barH, cb.barH, e),
          showBar: lerp(ca.showBar, cb.showBar, e)
        },
        alpha: 1,
        moving: Math.abs(cb.x - ca.x) > 1 || Math.abs(cb.y - ca.y) > 1
      };
    }
    return { cell: cb || ca, alpha: cb ? e : 1 - e, moving: false };
  });
  cells.sort((p, q) => Number(p.moving) - Number(q.moving));
  for (const { cell, alpha } of cells) cellItems(items, cell, cellW, alpha);

  for (const [, ba, bb] of union(from.badges, b.badges)) {
    const badge = ba && bb
      ? { ...bb, x: lerp(ba.x, bb.x, e), y: lerp(ba.y, bb.y, e), w: lerp(ba.w, bb.w, e) }
      : bb || ba;
    badgeItems(items, badge, ba && bb ? 1 : bb ? e : 1 - e);
  }
  return items.filter((it) => (it.alpha ?? 1) > 0.001);
}

/** Escena quieta de un paso (para las pruebas y las descargas). */
export function buildArrayScene(step) {
  const model = layoutArrayStep(step);
  const items = renderArrayFrame(null, model);
  return { items, layout: model.layout, content: contentBounds(items), description: model.description, model };
}

