import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { makePalette, sceneToSvg } from './listScene.js';
import { buildIdleTreeStep, runTreeOperation, sampleTree } from './treeEngine.js';
import { buildTreeScene, layoutTreeStep, renderTreeFrame } from './treeScene.js';

const texts = (items) => items.filter((it) => it.type === 'text').map((it) => it.text);

describe('escena de árboles', () => {
  test('dibuja valores, enlaces y raíz; el AVL suma altura y FE', () => {
    const nodes = sampleTree('int');
    const bst = buildTreeScene(buildIdleTreeStep(nodes, 'bst'));
    const t = texts(bst.items);
    for (const v of ['20', '30', '40', '50', '60', '70', '80', 'raíz']) assert.ok(t.includes(v), v);
    assert.equal(bst.items.filter((it) => it.type === 'line').length, 6);
    assert.match(bst.description, /raíz 50, altura 2 .*20, 30, 40, 50, 60, 70, 80/);
    assert.ok(!t.some((x) => x.includes('FE')));
    const avl = buildTreeScene(buildIdleTreeStep(nodes, 'avl'));
    assert.ok(texts(avl.items).includes('h2 FE0'));
    assert.ok(sceneToSvg(avl, makePalette(() => '', false), 'monospace').includes('h2 FE0'));
  });

  test('árbol vacío: raíz a NULL', () => {
    const t = texts(buildTreeScene(buildIdleTreeStep([], 'bst')).items);
    assert.deepEqual(t, ['raíz', 'NULL']);
  });

  test('nodos y punteros no se superponen en ningún paso', () => {
    let nodes = [];
    const overlap = (p, q) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
    const check = (steps) => steps.forEach((step) => {
      const m = layoutTreeStep(step);
      const boxes = Object.values(m.nodes).map((n) => ({ x: n.x, y: n.y, w: m.nodeW, h: 46 }));
      const badges = Object.values(m.badges).map((b) => ({ ...b, h: 20 }));
      const all = [...boxes, ...badges];
      all.forEach((p, i) => all.slice(i + 1).forEach((q) => assert.ok(!overlap(p, q), step.message)));
      for (const p of all) assert.ok(p.x + p.w <= m.layout.x + m.layout.w, step.message);
    });
    const go = (op, value) => {
      const res = runTreeOperation({ nodes, structureType: 'avl', config: {}, op, params: { value } });
      check(res.steps);
      nodes = res.nodes;
    };
    [50, 20, 80, 10, 30, 25, 90, 85, 5, 1, 60, 55, 70].forEach((v) => go('insert', v));
    [20, 50, 90, 1].forEach((v) => go('remove', v));
  });

  test('cuadros intermedios sin valores inválidos', () => {
    const { steps } = runTreeOperation({
      nodes: sampleTree('int'), structureType: 'avl', config: {}, op: 'remove', params: { value: 50 }
    });
    for (let i = 1; i < steps.length; i += 1) {
      const a = layoutTreeStep(steps[i - 1]);
      const b = layoutTreeStep(steps[i]);
      for (const t of [0, 0.5, 1]) {
        for (const it of renderTreeFrame(a, b, t)) {
          for (const v of Object.values(it)) assert.ok(!Number.isNaN(v));
        }
      }
    }
  });
});
