import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { layoutArrayStep, renderArrayFrame } from './arrayScene.js';
import { runOperation } from './linkedListEngine.js';
import { layoutStep, renderFrame } from './listScene.js';
import { elementAt, withSelection } from './selection.js';
import { runArrayOperation, runSort } from './sortingEngine.js';
import { runTreeOperation } from './treeEngine.js';
import { layoutTreeStep, renderTreeFrame } from './treeScene.js';

const items = (...values) => values.map((value, i) => ({ id: `e${i}`, value }));
const list = { structureType: 'singly_linked', hasTail: true };

// Último paso de una inserción en cada estructura: el nuevo queda marcado.
const CASES = {
  lista: {
    model: layoutStep(runOperation({
      nodes: items(1, 2), structureType: list.structureType, config: { valueType: 'int', hasTail: true }, op: 'append', params: { value: 3 }
    }).steps.at(-1), list),
    render: renderFrame
  },
  árbol: {
    model: layoutTreeStep(runTreeOperation({
      nodes: items(2, 1), structureType: 'avl', config: {}, op: 'insert', params: { value: 3 }
    }).steps.at(-1)),
    render: renderTreeFrame
  },
  arreglo: {
    model: layoutArrayStep(runArrayOperation({
      nodes: items(1, 2), config: { valueType: 'int' }, op: 'push', params: { value: 3 }
    }).steps.at(-1)),
    render: renderArrayFrame
  }
};

const glows = (model, render) => render(null, model).filter((it) => /Glow$/.test(it.stroke || '')).map((it) => it.stroke);

describe('selección en el visor', () => {
  for (const [name, { model, render }] of Object.entries(CASES)) {
    test(`${name}: quitar las marcas o destacar un solo elemento`, () => {
      assert.equal(glows(model, render).length, 1);
      const clean = withSelection(model, null);
      assert.deepEqual(glows(clean, render), []);
      assert.deepEqual(clean.layout, model.layout);
      assert.deepEqual(glows(withSelection(model, 'e0'), render), ['selectedGlow']);
      // El modelo original no se modifica.
      assert.equal(glows(model, render).length, 1);
    });

    test(`${name}: cada elemento se encuentra por su posición`, () => {
      const drawn = model.cells || model.nodes;
      assert.equal(Object.keys(drawn).length, 3);
      for (const [id, n] of Object.entries(drawn)) assert.equal(elementAt(model, n.x + 5, n.y + 5), id);
      assert.equal(elementAt(model, -50, -50), null);
    });
  }

  test('arreglo ordenado: sin marcas tampoco quedan los colores de ordenado', () => {
    const model = layoutArrayStep(runSort({ nodes: items(2, 1), algorithm: 'bubble' }).steps.at(-1));
    const fills = (m) => renderArrayFrame(null, m).map((it) => it.fill);
    assert.ok(fills(model).includes('sortedFill'));
    assert.ok(!fills(withSelection(model, null)).some((f) => f === 'sortedFill' || f === 'barSorted'));
  });

  test('enlaces recién cambiados: sin marcas se dibujan como los demás', () => {
    const { steps } = runOperation({
      nodes: items(1, 2), structureType: list.structureType, config: { valueType: 'int', hasTail: true }, op: 'append', params: { value: 3 }
    });
    const model = layoutStep(steps.find((s) => s.links?.some((l) => l.changed)), list);
    const strokes = (m) => renderFrame(null, m).map((it) => it.stroke);
    assert.ok(strokes(model).includes('edgeHighlight'));
    assert.ok(!strokes(withSelection(model, null)).includes('edgeHighlight'));
  });
});
