// Escena de las tablas hash. Con encadenamiento, las casillas van en columna y
// cada lista sale hacia la derecha; con sondeo lineal, en fila. Durante una
// redimensión se ven las dos tablas. Un modelo por paso (layoutHashStep) y
// primitivas de dibujo con cuadros intermedios (renderHashFrame), igual que
// listScene.js.

import { boxItems, curveItems, union } from './graphScene.js';
import { badgeItems, badgeWidth, contentBounds, easeInOut, textWidth } from './listScene.js';
import { tableKeys } from './hashEngine.js';

const PAD = 24;
const VALUE_FONT = 14;
const SMALL_FONT = 11;
const BADGE_H = 20;
const CELL_H = 36;
// Encadenamiento.
const ROW_H = 26;
const ROW_STEP = 30;
const SLOT_W = 34;
const LINK_W = 24;
const NULL_W = 40;
const TITLE_H = 26;
const MARK_W = 64;
// Una tabla más larga sigue en otra columna, para que se lea sin achicarla.
const MAX_ROWS = 19;
const MAX_COLS = 37;
const LINE_STEP = CELL_H + 22 + 2 * (BADGE_H + 3) + 10;
// Separación entre la tabla anterior y la nueva.
const TABLE_GAP = 70;

const lerp = (a, b, t) => a + (b - a) * t;
const lerpPoint = (p, q, t) => ({ x: lerp(p.x, q.x, t), y: lerp(p.y, q.y, t) });

function describe(step) {
  const content = (s) => (s.deleted ? 'lápida' : s.keys.map((k) => k.value).join(' → ') || 'vacía');
  const text = (slots) => `${slots.length} casillas. ${slots.map((s, i) => `${i}: ${content(s)}`).join('; ')}.`;
  const method = step.collision === 'linear' ? 'sondeo lineal' : 'encadenamiento';
  return `Tabla hash con ${method}, ${text(step.nodes)}${step.next ? ` Tabla nueva, ${text(step.next)}` : ''}`;
}

/** Modelo de un paso de la tabla (ver hashEngine.js). */
export function layoutHashStep(step) {
  const { highlights, markers, collision } = step;
  const linear = collision === 'linear';
  const tables = [step.nodes, step.next].filter(Boolean);
  const keys = tables.flatMap(tableKeys);
  const keyW = Math.ceil(Math.max(46, ...keys.map((k) => textWidth(k.value, VALUE_FONT) + 16)));
  const model = {
    // Claves: nodos de las listas o contenido de las casillas.
    nodes: {},
    slots: {},
    links: {},
    texts: {},
    badges: {},
    layout: null,
    focus: null,
    description: describe(step)
  };
  let right = 0;
  let bottom = 0;
  let focus = null;

  const title = (m, x, y) => {
    model.texts[`title:${m}`] = { x, y, text: `${tables.length > 1 && m === tables[1].length ? 'Tabla nueva, ' : ''}m = ${m}`, align: 'left' };
  };
  // Marcas de cada casilla, en orden: h(k) y, en el sondeo, i.
  const marksOf = (at) => Object.keys(markers).filter((name) => markers[name] === at);

  tables.forEach((slots, t) => {
    const m = slots.length;
    if (linear) {
      const y0 = t === 0 ? 0 : bottom + TITLE_H + 22;
      title(m, 0, y0 - 14);
      slots.forEach((slot, i) => {
        const at = `${m}:${i}`;
        const x = (i % MAX_COLS) * keyW;
        const y = y0 + Math.floor(i / MAX_COLS) * LINE_STEP;
        model.slots[at] = {
          x, y, w: keyW, h: CELL_H, r: 0, state: step.slots[at] || null, fill: 'cellFill',
          text: slot.deleted ? 'lápida' : '', muted: true, size: SMALL_FONT, dash: slot.deleted ? [4, 3] : undefined
        };
        model.texts[at] = { x: x + keyW / 2, y: y + CELL_H + 11, text: String(i) };
        for (const key of slot.keys) {
          model.nodes[key.id] = { x, y, w: keyW, h: CELL_H, r: 0, text: key.value, state: highlights[key.id] || null };
        }
        marksOf(at).forEach((name, row) => {
          const text = `↑ ${name}`;
          const w = badgeWidth(text);
          model.badges[name] = {
            x: x + keyW / 2 - w / 2, y: y + CELL_H + 22 + row * (BADGE_H + 3), w, text, style: name === 'i' ? 'curr' : 'prev'
          };
          focus = { x: x + keyW / 2, y };
        });
      });
      right = Math.max(right, Math.min(m, MAX_COLS) * keyW);
      bottom = y0 + Math.floor((m - 1) / MAX_COLS) * LINE_STEP + CELL_H + 22 + 2 * (BADGE_H + 3);
      return;
    }
    const longest = Math.max(step.reserve, ...slots.map((s) => s.keys.length));
    const x0 = t === 0 ? 0 : right + TABLE_GAP + MARK_W;
    const listW = longest ? longest * (LINK_W + keyW) + LINK_W + NULL_W : 0;
    const columnStep = SLOT_W + listW + TABLE_GAP + MARK_W;
    title(m, x0, -14);
    slots.forEach((slot, i) => {
      const at = `${m}:${i}`;
      const slotX = x0 + Math.floor(i / MAX_ROWS) * columnStep;
      const y = (i % MAX_ROWS) * ROW_STEP;
      const cy = y + ROW_H / 2;
      const empty = !slot.keys.length;
      model.slots[at] = {
        x: slotX, y, w: SLOT_W, h: ROW_H, r: 0, state: step.slots[at] || null, fill: 'cellFill',
        // Una casilla con lista guarda un puntero; vacía, NULL (una barra).
        text: empty ? '∅' : '•', muted: empty, size: VALUE_FONT
      };
      model.texts[at] = { x: slotX - 12, y: cy, text: String(i) };
      let x = slotX + SLOT_W;
      let from = at;
      const link = () => {
        // La clave del enlace es su origen: al reenlazar, la flecha se corre.
        model.links[from] = { a: { x: x + 2, y: cy }, b: { x: x + LINK_W - 1, y: cy } };
        x += LINK_W;
      };
      for (const key of slot.keys) {
        link();
        model.nodes[key.id] = { x, y, w: keyW, h: ROW_H, r: 5, text: key.value, state: highlights[key.id] || null };
        x += keyW;
        from = key.id;
      }
      if (!empty) {
        link();
        model.slots[`${at}:null`] = {
          x, y: cy - 9, w: NULL_W, h: 18, r: 5, text: 'NULL', muted: true, fill: 'cellFill', dash: [4, 3], state: null, size: SMALL_FONT
        };
      }
      marksOf(at).forEach((name) => {
        const text = `${name} →`;
        const w = badgeWidth(text);
        model.badges[name] = { x: slotX - 26 - w, y: cy - BADGE_H / 2, w, text, style: 'prev' };
        focus = { x: slotX, y: cy };
      });
    });
    right = x0 + Math.floor((m - 1) / MAX_ROWS) * columnStep + SLOT_W + listW;
    bottom = Math.max(bottom, Math.min(m, MAX_ROWS) * ROW_STEP);
  });

  // Lugar para las marcas a la izquierda de la columna.
  const left = linear ? 0 : -26 - MARK_W;
  const width = Math.max(right, linear ? 0 : SLOT_W + 2 * (LINK_W + keyW) + LINK_W + NULL_W);
  model.layout = { x: left - PAD, y: -TITLE_H - PAD, w: width - left + 2 * PAD, h: bottom + TITLE_H + 2 * PAD };
  model.focus = focus || { x: 0, y: 0 };
  return model;
}

/** Modelo sin las marcas del paso y con la clave id destacada (o ninguna). */
export function selectKey(model, id) {
  const mark = (group, state) => Object.fromEntries(Object.entries(group).map(([k, b]) => [k, { ...b, state: state(k) }]));
  return {
    ...model,
    nodes: mark(model.nodes, (k) => (k === id ? 'selected' : null)),
    slots: mark(model.slots, () => null)
  };
}

/** Primitivas del cuadro entre el modelo a (t = 0) y el b (t = 1). */
export function renderHashFrame(a, b, t = 1) {
  const items = [];
  const from = a || b;
  const e = a ? easeInOut(t) : 1;
  const fade = (inA, inB) => (inA && inB ? 1 : inB ? e : 1 - e);
  const between = (p, q) => (p && q ? { ...q, x: lerp(p.x, q.x, e), y: lerp(p.y, q.y, e), w: lerp(p.w, q.w, e) } : q || p);
  const marked = ([, p, q]) => Number(Boolean((q || p).state));
  // Las marcadas al final, para que las vecinas no tapen su borde.
  const boxes = (group) => union(from[group], b[group])
    .sort((p, q) => marked(p) - marked(q))
    .forEach(([, p, q]) => boxItems(items, between(p, q), fade(p, q)));

  boxes('slots');
  for (const [, la, lb] of union(from.links, b.links)) {
    const l = la && lb ? { a: lerpPoint(la.a, lb.a, e), b: lerpPoint(la.b, lb.b, e) } : lb || la;
    curveItems(items, { ...l, c: lerpPoint(l.a, l.b, 0.5) }, { stroke: 'edge', lw: 1.5, head: true, alpha: fade(la, lb) });
  }
  boxes('nodes');
  for (const [, ta, tb] of union(from.texts, b.texts)) {
    const text = between(ta, tb);
    items.push({
      type: 'text', x: text.x, y: text.y, text: text.text, fill: 'muted', size: SMALL_FONT, weight: 400,
      align: text.align || 'center', alpha: fade(ta, tb)
    });
  }
  for (const [, ba, bb] of union(from.badges, b.badges)) badgeItems(items, between(ba, bb), fade(ba, bb));
  return items.filter((it) => (it.alpha ?? 1) > 0.001);
}

/** Escena quieta de un paso (para las pruebas). */
export function buildHashScene(step) {
  const model = layoutHashStep(step);
  const items = renderHashFrame(null, model);
  return { items, layout: model.layout, content: contentBounds(items), description: model.description, model };
}
