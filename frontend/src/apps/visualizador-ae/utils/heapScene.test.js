import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { buildIdleHeapStep, runHeapOperation, runTopKOperation } from './heapEngine.js';
import { buildHeapScene, layoutHeapStep, renderHeapFrame } from './heapScene.js';
import { elementAt, withSelection } from './selection.js';

const items = (values) => values.map((value, i) => ({ id: `e${i}`, value }));
const texts = (list) => list.filter((it) => it.type === 'text').map((it) => it.text);
const topk = () => runTopKOperation({ nodes: items([12, 45, 7, 33, 60, 2]), config: { k: 3 }, op: 'topk' }).steps;

describe('escena del heap', () => {
  test('cada clave está en el árbol y, abajo, en el arreglo', () => {
    const scene = buildHeapScene(buildIdleHeapStep(items([3, 8, 12, 35, 50]), { kind: 'min' }));
    const { nodes, cells } = scene.model;
    const t = texts(scene.items);
    for (const v of ['3', '8', '12', '35', '50']) assert.equal(t.filter((x) => x === v).length, 2, v);
    assert.equal(scene.items.filter((it) => it.type === 'line').length, 4);
    const treeBottom = Math.max(...Object.values(nodes).map((n) => n.y + n.h));
    assert.ok(Object.values(cells).every((c) => c.y > treeBottom));
    // Hijos de [0], uno a cada lado; [3] y [4] cuelgan de [1].
    assert.ok(nodes.e1.x < nodes.e0.x && nodes.e0.x < nodes.e2.x);
    assert.ok(nodes.e3.x < nodes.e1.x && nodes.e1.x < nodes.e4.x && nodes.e4.x < nodes.e0.x);
    assert.match(scene.description, /Min-heap con arreglo \[3, 8, 12, 35, 50\]/);
  });

  test('nada se superpone en ningún paso y todo entra en el encuadre', () => {
    const overlap = (p, q) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
    let nodes = [];
    const all = [...topk()];
    const go = (op, value) => {
      const res = runHeapOperation({ nodes, config: { kind: 'min' }, op, params: { value } });
      all.push(...res.steps);
      nodes = res.nodes;
    };
    [50, 20, 80, 10, 30, 25, 90, 85, 5].forEach((v) => go('insert', v));
    for (let i = 0; i < 9; i += 1) go('extract');
    for (const step of all) {
      const m = layoutHeapStep(step);
      const boxes = [m.nodes, m.cells, m.inputCells, m.badges].flatMap((g) => Object.values(g)).map((b) => ({ h: 20, ...b }));
      boxes.forEach((p, i) => boxes.slice(i + 1).forEach((q) => assert.ok(!overlap(p, q), step.message)));
      for (const p of boxes) {
        assert.ok(p.x >= m.layout.x && p.x + p.w <= m.layout.x + m.layout.w, step.message);
        assert.ok(p.y >= m.layout.y && p.y + p.h <= m.layout.y + m.layout.h, step.message);
      }
    }
    for (let i = 1; i < all.length; i += 1) {
      for (const it of renderHeapFrame(layoutHeapStep(all[i - 1]), layoutHeapStep(all[i]), 0.5)) {
        for (const v of Object.values(it)) assert.ok(!Number.isNaN(v));
      }
    }
  });

  test('elegir una clave la destaca a la vez en el árbol, el arreglo y la entrada', () => {
    const glows = (m) => renderHeapFrame(null, m).filter((it) => /Glow$/.test(it.stroke || '')).map((it) => it.stroke);
    const model = layoutHeapStep(topk().at(-1));
    assert.deepEqual(glows(withSelection(model, null)), []);
    for (const group of [model.nodes, model.cells, model.inputCells]) {
      for (const [id, box] of Object.entries(group)) assert.equal(elementAt(model, box.x + 5, box.y + 5), id);
    }
    assert.deepEqual(glows(withSelection(model, 'e4')), Array(3).fill('selectedGlow'));
  });
});
