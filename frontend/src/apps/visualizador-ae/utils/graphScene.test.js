import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { buildIdleGraphStep, runGraphOperation, sampleGraph } from './graphEngine.js';
import { buildGraphScene, layoutGraphStep, renderGraphFrame, selectVertex, vertexAt } from './graphScene.js';
import { makePalette, sceneToSvg } from './listScene.js';
import { elementAt } from './selection.js';

const texts = (items) => items.filter((it) => it.type === 'text').map((it) => it.text);
const scene = (config) => {
  const nodes = sampleGraph(config);
  return { nodes, ...buildGraphScene(buildIdleGraphStep(nodes, config)) };
};

describe('escena de grafos', () => {
  test('dibujo y listas de adyacencia, con y sin dirección y pesos', () => {
    const und = scene({});
    assert.equal(Object.keys(und.model.edges).length, 9);
    assert.equal(Object.keys(und.model.boxes).filter((k) => k.startsWith('e:')).length, 18);
    assert.equal(texts(und.items).filter((x) => x === 'NULL').length, 6);
    const dir = scene({ directed: true, weighted: true });
    assert.equal(Object.keys(dir.model.edges).length, 9);
    assert.equal(Object.keys(dir.model.boxes).filter((k) => k.startsWith('e:')).length, 9);
    // Cada peso: sobre la arista y en la lista.
    assert.equal(texts(dir.items).filter((x) => x === '10').length, 2);
    assert.match(dir.description, /dirigido ponderado.*A: B \(4\), C \(2\)/);
    assert.ok(sceneToSvg(dir, makePalette(() => '', false), 'monospace').includes('adyacentes'));
  });

  test('matriz de adyacencia: 0 y 1, o pesos e infinito', () => {
    const row = (m, nodes, i) => nodes.map((n) => m.boxes[`e:${nodes[i].id}:${n.id}`].text).join(' ');
    const plain = scene({ view: 'matrix' });
    assert.equal(row(plain.model, plain.nodes, 0), '0 1 1 0 0 0');
    const weighted = scene({ view: 'matrix', weighted: true, directed: true });
    assert.equal(row(weighted.model, weighted.nodes, 1), '∞ 0 1 5 ∞ ∞');
  });

  test('los algoritmos se ven siempre sobre las listas', () => {
    const config = { view: 'matrix', weighted: true };
    const nodes = sampleGraph(config);
    for (const op of ['bfs', 'dfs', 'path', 'dijkstra']) {
      const { steps } = runGraphOperation({ nodes, config, op, params: { from: 'A', to: 'F' } });
      assert.ok(steps.every((s) => s.view === 'lists'), op);
      for (let i = 1; i < steps.length; i += 1) {
        for (const it of renderGraphFrame(layoutGraphStep(steps[i - 1]), layoutGraphStep(steps[i]), 0.5)) {
          for (const v of [...Object.values(it), ...(it.commands || []).flat(), ...(it.points || []).flat()]) {
            assert.ok(!Number.isNaN(v));
          }
        }
      }
    }
  });

  test('arcos en los dos sentidos: dos curvas separadas', () => {
    const nodes = [
      { id: 'a', value: 'A', x: 0, y: 0, adj: [{ to: 'b', w: 1 }] },
      { id: 'b', value: 'B', x: 200, y: 0, adj: [{ to: 'a', w: 2 }] }
    ];
    const { boxes } = layoutGraphStep(buildIdleGraphStep(nodes, { directed: true, weighted: true }));
    assert.ok(Math.abs(boxes['w:a:b'].y - boxes['w:b:a'].y) >= 18);
  });

  test('elegir un vértice destaca sus adyacentes; sin elección no queda ninguna marca', () => {
    const config = { directed: true };
    const nodes = sampleGraph(config);
    const [a, b, c, d] = nodes.map((n) => n.id);
    const { steps } = runGraphOperation({ nodes, config, op: 'bfs', params: { from: 'A' } });
    const model = layoutGraphStep(steps.at(-1));
    const picked = selectVertex(model, b);
    assert.deepEqual([a, b, c, d].map((id) => picked.nodes[id].state), ['min', 'selected', 'found', 'found']);
    assert.equal(picked.edges[`${a}:${b}`].state, 'in');
    const clean = renderGraphFrame(null, selectVertex(model, null));
    assert.ok(!clean.some((it) => /Glow$/.test(it.stroke || '') || ['edgeHighlight', 'loop'].includes(it.stroke)));
  });

  test('un vértice se encuentra en el dibujo y en la tabla, y se puede mover', () => {
    const nodes = sampleGraph({});
    const step = buildIdleGraphStep(nodes, {});
    const model = layoutGraphStep(step);
    for (const n of nodes) {
      assert.equal(vertexAt(model, n.x, n.y), n.id);
      const cell = model.cells[n.id];
      assert.equal(elementAt(model, cell.x + 5, cell.y + 5), n.id);
      assert.equal(vertexAt(model, cell.x + 5, cell.y + 5), null);
    }
    const moved = layoutGraphStep(step, { id: nodes[0].id, x: 200, y: 300 });
    assert.equal(vertexAt(moved, 200, 300), nodes[0].id);
    assert.equal(vertexAt(model, 200, 300), null);
    // Hacia la izquierda y hacia arriba no hay tope: el encuadre lo incluye y
    // las listas no se mueven.
    const outside = layoutGraphStep(step, { id: nodes[1].id, x: -300, y: -200 });
    assert.equal(vertexAt(outside, -300, -200), nodes[1].id);
    assert.ok(outside.layout.x < -322 && outside.layout.y < -222);
    assert.deepEqual(outside.cells[nodes[0].id], model.cells[nodes[0].id]);
  });
});
