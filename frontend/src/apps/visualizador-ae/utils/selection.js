// Selección de elementos en el visor, común a todas las estructuras.
// Trabaja sobre el modelo de un paso (layoutStep, layoutTreeStep,
// layoutHeapStep o layoutArrayStep), así la vista y las descargas muestran lo mismo.

import { CELL_H } from './arrayScene.js';
import { NODE_H } from './listScene.js';

// Grupos del modelo con elementos que se pueden elegir. Un mismo id puede
// estar en varios (en el heap, en el árbol y en el arreglo).
const GROUPS = ['nodes', 'cells', 'inputCells'];

// Rectángulo de un elemento: el propio o el común a todos los de su modelo.
// En el arreglo de ordenamiento incluye la barra.
function boxOf(model, item) {
  const bar = item.showBar ? item.barH + 4 : 0;
  return {
    x: item.x,
    y: item.y - bar,
    w: item.w ?? model.boxW ?? model.nodeW ?? model.cellW,
    h: (item.h ?? (model.cells ? CELL_H : NODE_H)) + bar
  };
}

/** Id del elemento en el punto (x, y) de la escena, o null si no hay ninguno. */
export function elementAt(model, x, y) {
  for (const group of GROUPS) {
    for (const [id, item] of Object.entries(model[group] || {})) {
      const b = boxOf(model, item);
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return id;
    }
  }
  return null;
}

const mapValues = (obj, fn) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, fn(v, k)]));

/**
 * Modelo sin las marcas del paso (último insertado, comparados, ordenados,
 * enlaces recién cambiados) y con el elemento id destacado; con id null, sin
 * ninguno. Las posiciones no cambian.
 */
export function withSelection(model, id) {
  const mark = (item, key) => ({ ...item, state: key === id ? 'selected' : null, region: null });
  const settle = (link) => ({ ...link, changed: false });
  const out = { ...model };
  for (const group of GROUPS) if (model[group]) out[group] = mapValues(model[group], mark);
  if (model.links) out.links = mapValues(model.links, settle);
  if (model.edges) out.edges = mapValues(model.edges, settle);
  return out;
}
