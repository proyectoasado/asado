import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { buildIdleHashStep, createTable, runHashOperation, sampleTable } from './hashEngine.js';
import { buildHashScene, layoutHashStep, renderHashFrame, selectKey } from './hashScene.js';
import { makePalette, sceneToSvg } from './listScene.js';
import { elementAt } from './selection.js';

const LINEAR = { collision: 'linear' };
const texts = (items) => items.filter((it) => it.type === 'text').map((it) => it.text);

describe('escena de tablas hash', () => {
  test('encadenamiento: casillas, listas y NULL', () => {
    const table = sampleTable({});
    const scene = buildHashScene(buildIdleHashStep(table, {}));
    const shown = texts(scene.items);
    assert.equal(shown.filter((x) => x === 'NULL').length, 2);
    assert.equal(shown.filter((x) => x === '∅').length, 5);
    // Un enlace por casilla ocupada y uno por nodo.
    assert.equal(Object.keys(scene.model.links).length, 6);
    assert.match(scene.description, /encadenamiento, 7 casillas.*3: 10 → 24/);
    assert.ok(sceneToSvg(scene, makePalette(() => '', false), 'monospace').includes('m = 7'));
  });

  test('sondeo lineal: lápidas, marcas y clic en una clave', () => {
    const { nodes } = runHashOperation({ nodes: sampleTable(LINEAR), config: LINEAR, op: 'remove', params: { value: 10 } });
    const { steps } = runHashOperation({ nodes, config: LINEAR, op: 'search', params: { value: 24 } });
    const scene = buildHashScene(steps[0]);
    assert.ok(texts(scene.items).includes('lápida'));
    assert.ok(texts(scene.items).includes('↑ i'));
    const { id } = nodes[4].keys[0];
    const box = scene.model.nodes[id];
    assert.equal(elementAt(scene.model, box.x + 5, box.y + 5), id);
    const selected = selectKey(scene.model, id);
    assert.equal(selected.nodes[id].state, 'selected');
    assert.ok(Object.values(selected.slots).every((s) => s.state === null));
  });

  test('redimensión: las dos tablas a la vez, sin superponerse ni salirse', () => {
    for (const [config, count, size] of [[{}, 8, 17], [LINEAR, 5, 17], [{}, 18, 37], [LINEAR, 12, 37], [{ resizeTo: 90 }, 4, 90], [{ ...LINEAR, resizeTo: 90 }, 3, 90]]) {
      let nodes = createTable();
      let res = null;
      for (let i = 0; i < count; i += 1) {
        res = runHashOperation({ nodes, config, op: 'insert', params: { value: i * 7 } });
        nodes = res.nodes;
      }
      assert.equal(nodes.length, size);
      const both = res.steps.filter((s) => s.next);
      assert.ok(both.length >= count);
      const spots = new Set();
      let prev = null;
      for (const step of res.steps) {
        const { model, content, layout } = buildHashScene(step);
        if (step.next) spots.add(`${model.slots[`${size}:0`].x},${model.slots[`${size}:0`].y}`);
        assert.ok(content.x >= layout.x && content.y >= layout.y, step.message);
        assert.ok(content.x + content.w <= layout.x + layout.w && content.y + content.h <= layout.y + layout.h, step.message);
        const boxes = Object.values(model.nodes);
        boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
          assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
        }));
        if (prev) assert.ok(renderHashFrame(prev, model, 0.5).every((it) => !Number.isNaN(it.x ?? 0)));
        prev = layoutHashStep(step);
      }
      // La tabla nueva no se mueve mientras se llena.
      assert.equal(spots.size, 1);
    }
  });
});
