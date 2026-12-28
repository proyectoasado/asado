import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_VERTICES,
  buildIdleGraphStep,
  circlePositions,
  convertGraph,
  edgeCount,
  runGraphOperation,
  sampleGraph,
  vertexInfo
} from './graphEngine.js';

const W = { directed: false, weighted: true };
const run = (nodes, config, op, params = {}) => runGraphOperation({ nodes, config, op, params });
const id = (nodes, label) => nodes.find((n) => n.value === label).id;
const lists = (nodes) => Object.fromEntries(
  nodes.map((n) => [n.value, n.adj.map((e) => nodes.find((m) => m.id === e.to).value).join('')])
);
const visits = (res) => res.steps.at(-1).stats.find((s) => s.label === 'Visitados').value;

function build(labels, edges, config) {
  let nodes = [];
  const go = (op, params) => {
    const res = run(nodes, config, op, params);
    assert.equal(res.ok, true, res.error);
    nodes = res.nodes;
  };
  for (const value of labels) go('addVertex', { value });
  for (const [from, to, weight] of edges) go('addEdge', { from, to, weight });
  return nodes;
}

function randomizer(seed) {
  let s = seed;
  return (n) => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return Math.floor((s / 2147483648) * n);
  };
}

describe('motor de grafos', () => {
  test('aristas: en un no dirigido van en las dos listas; en un dirigido, en una', () => {
    const und = build(['A', 'B', 'C'], [['A', 'B'], ['C', 'A']], {});
    assert.deepEqual(lists(und), { A: 'BC', B: 'A', C: 'A' });
    assert.equal(edgeCount(und, false), 2);
    const dir = build(['A', 'B', 'C'], [['A', 'B'], ['C', 'A']], { directed: true });
    assert.deepEqual(lists(dir), { A: 'B', B: '', C: 'A' });
    assert.match(buildIdleGraphStep(dir, { directed: true }).message, /dirigido: \|V\| = 3, \|E\| = 2/);
    assert.deepEqual(lists(run(und, {}, 'removeEdge', { from: 'B', to: 'A' }).nodes), { A: 'C', B: '', C: 'A' });
    assert.deepEqual(lists(run(und, {}, 'removeVertex', { value: 'A' }).nodes), { B: '', C: '' });
  });

  test('ediciones inválidas y cambio de peso', () => {
    const g = build(['A', 'B'], [['A', 'B', 4]], W);
    for (const [op, params] of [
      ['addVertex', { value: 'A' }], ['addVertex', { value: '' }], ['addVertex', { value: 'LARG' }],
      ['removeVertex', { value: 'Z' }], ['addEdge', { from: 'A', to: 'A', weight: 1 }],
      ['addEdge', { from: 'A', to: 'B', weight: 4 }], ['addEdge', { from: 'A', to: 'B', weight: '' }],
      ['addEdge', { from: 'A', to: 'B', weight: 1.5 }], ['addEdge', { from: 'A', to: '' }],
      ['bfs', {}], ['path', { from: 'A' }], ['nada', { from: 'A' }]
    ]) assert.equal(run(g, W, op, params).ok, false, op);
    const changed = run(g, W, 'addEdge', { from: 'B', to: 'A', weight: '7' });
    assert.deepEqual(changed.nodes.map((n) => n.adj.map((e) => e.w)), [[7], [7]]);
    assert.deepEqual(changed.params, { from: 'B', to: 'A', weight: 7 });
    const full = build(Array.from({ length: MAX_VERTICES }, (_, i) => String(i)), [], {});
    assert.match(run(full, {}, 'addVertex', { value: 'X' }).error, /Límite/);
  });

  test('los vértices nuevos no se superponen', () => {
    const g = build(Array.from({ length: MAX_VERTICES }, (_, i) => String(i)), [], {});
    const circle = circlePositions(g);
    for (const at of [(n) => n, (n) => circle[n.id]]) {
      g.forEach((p, i) => g.slice(i + 1).forEach((q) => {
        assert.ok(Math.hypot(at(p).x - at(q).x, at(p).y - at(q).y) > 44, `${p.value} y ${q.value}`);
      }));
    }
  });

  test('BFS y DFS siguen el orden de las listas y no modifican el grafo', () => {
    const g = sampleGraph({});
    const bfs = run(g, {}, 'bfs', { from: 'A' });
    assert.equal(visits(bfs), 'A, B, C, D, E, F');
    assert.equal(bfs.mutates, false);
    assert.deepEqual(bfs.nodes, g);
    assert.equal(visits(run(g, {}, 'dfs', { from: 'A' })), 'A, B, C, D, E, F');
    const tree = build(['A', 'B', 'C', 'D', 'E'], [['A', 'B'], ['A', 'C'], ['B', 'D'], ['C', 'E']], {});
    assert.equal(visits(run(tree, {}, 'bfs', { from: 'A' })), 'A, B, C, D, E');
    assert.equal(visits(run(tree, {}, 'dfs', { from: 'A' })), 'A, B, D, C, E');
  });

  test('BFS: se descubre al encolar y se visita al desencolar', () => {
    const g = build(['A', 'B', 'C'], [['A', 'B'], ['A', 'C'], ['B', 'C']], {});
    const { steps } = run(g, {}, 'bfs', { from: 'A' });
    const column = (step, title) => step.table.find((c) => c.title === title).values;
    const c = id(g, 'C');
    const enqueued = steps.find((s) => /^C no está descubierto/.test(s.message));
    assert.equal(column(enqueued, 'descubierto')[c], 'sí');
    assert.equal(column(enqueued, 'visitado')[c], 'no');
    assert.equal(column(steps.find((s) => /^Desencolamos C/.test(s.message)), 'visitado')[c], 'sí');
    assert.ok(steps.some((s) => /^C ya está descubierto: no se vuelve a encolar/.test(s.message)));
    // Cada vértice entra una sola vez en la cola.
    assert.equal(steps.filter((s) => /lo marcamos y lo encolamos/.test(s.message)).length, 2);
    // Distancia y anterior se anotan solo al buscar un camino.
    const titles = (op) => run(g, {}, op, { from: 'A', to: 'C' }).steps[0].table.map((t) => t.title);
    assert.deepEqual(titles('bfs'), ['descubierto', 'visitado']);
    assert.deepEqual(titles('path'), ['descubierto', 'visitado', 'distancia', 'anterior']);
    assert.deepEqual(titles('dfs'), ['visitado']);
  });

  test('el camino se reconstruye con la tabla, del destino al origen', () => {
    const g = build(['A', 'B', 'C', 'D'], [['A', 'B'], ['B', 'C'], ['C', 'D']], {});
    const { steps } = run(g, {}, 'path', { from: 'A', to: 'D' });
    const from = steps.findIndex((s) => /^Reconstruimos/.test(s.message));
    assert.deepEqual(steps.slice(from).map((s) => s.stats[0].value), ['D', 'C → D', 'B → C → D', 'A → B → C → D', 'A → B → C → D']);
    assert.match(steps[from + 1].message, /^El anterior de D es C/);
    const table = steps.at(-1).table;
    const row = (title) => g.map((n) => table.find((t) => t.title === title).values[n.id]);
    assert.deepEqual(row('distancia'), ['0', '1', '2', '3']);
    assert.deepEqual(row('anterior'), ['–', 'A', 'B', 'C']);
  });

  test('avisan a qué vértices no se llega', () => {
    const g = build(['A', 'B', 'C'], [['A', 'B']], { directed: true });
    assert.match(run(g, { directed: true }, 'bfs', { from: 'A' }).steps.at(-1).message, /No se llega a: C\./);
    assert.match(run(g, { directed: true }, 'dfs', { from: 'B' }).steps.at(-1).message, /No se llega a: A, C\./);
    assert.match(run(g, { directed: true }, 'path', { from: 'B', to: 'A' }).steps.at(-1).message, /no hay camino/);
  });

  test('camino con menos aristas, aunque pese más', () => {
    const g = build(['A', 'B', 'C'], [['A', 'B', 1], ['B', 'C', 1], ['A', 'C', 50]], W);
    const path = run(g, W, 'path', { from: 'A', to: 'C' }).steps.at(-1);
    assert.match(path.message, /A → C, con 1 arista,/);
    assert.deepEqual(Object.values(path.edges), ['path']);
    assert.match(run(g, W, 'dijkstra', { from: 'A', to: 'C' }).steps.at(-1).message, /A → B → C, con costo 2/);
    assert.match(run(g, W, 'path', { from: 'A', to: 'A' }).steps.at(-1).message, /0 aristas/);
  });

  test('Dijkstra: ejemplo conocido y requisitos', () => {
    const g = sampleGraph(W);
    const res = run(g, W, 'dijkstra', { from: 'A', to: 'F' });
    assert.match(res.steps.at(-1).message, /A → C → B → D → E → F, con costo 13/);
    const d = res.steps.at(-1).table.find((c) => c.title === 'd').values;
    assert.deepEqual(g.map((n) => d[n.id]), ['0', '3', '2', '8', '10', '13']);
    assert.match(run(g, {}, 'dijkstra', { from: 'A' }).error, /ponderado/);
    const negative = run(g, W, 'addEdge', { from: 'A', to: 'F', weight: -1 }).nodes;
    assert.match(run(negative, W, 'dijkstra', { from: 'A' }).error, /no negativos/);
  });

  test('Dijkstra y BFS coinciden con Floyd-Warshall en grafos al azar', () => {
    const rand = randomizer(5);
    for (let round = 0; round < 60; round += 1) {
      const directed = rand(2) === 1;
      const config = { directed, weighted: true };
      const n = 2 + rand(8);
      const labels = Array.from({ length: n }, (_, i) => String(i));
      const edges = [];
      const cost = labels.map((_, i) => labels.map((__, j) => (i === j ? 0 : Infinity)));
      const hops = cost.map((row) => [...row]);
      for (let i = 0; i < n; i += 1) {
        for (let j = 0; j < n; j += 1) {
          if (i === j || (!directed && j < i) || rand(3)) continue;
          const w = rand(10);
          edges.push([labels[i], labels[j], w]);
          cost[i][j] = w;
          hops[i][j] = 1;
          if (!directed) {
            cost[j][i] = w;
            hops[j][i] = 1;
          }
        }
      }
      for (const m of [cost, hops]) {
        for (let k = 0; k < n; k += 1) {
          for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) m[i][j] = Math.min(m[i][j], m[i][k] + m[k][j]);
        }
      }
      const g = build(labels, edges, config);
      const text = (d) => (d === Infinity ? '∞' : String(d));
      const d = run(g, config, 'dijkstra', { from: '0' }).steps.at(-1).table.find((c) => c.title === 'd').values;
      assert.deepEqual(g.map((v) => d[v.id]), cost[0].map(text));
      labels.forEach((to, j) => {
        const { message } = run(g, config, 'path', { from: '0', to }).steps.at(-1);
        if (hops[0][j] === Infinity) assert.match(message, /no hay camino/);
        else assert.ok(message.includes(`con ${hops[0][j]} arista`), message);
      });
      // DFS llega exactamente a los mismos vértices.
      const reached = visits(run(g, config, 'dfs', { from: '0' })).split(', ').sort();
      assert.deepEqual(reached, labels.filter((_, j) => cost[0][j] < Infinity).sort());
    }
  });

  test('grado y adyacentes', () => {
    const und = sampleGraph({});
    assert.equal(vertexInfo(buildIdleGraphStep(und, {}), id(und, 'B')), 'B: grado 3. Adyacentes: A, C, D.');
    const dir = sampleGraph({ directed: true });
    assert.match(
      vertexInfo(buildIdleGraphStep(dir, { directed: true }), id(dir, 'B')),
      /salida 2 \(hacia C, D, en verde\); grado de entrada 1 \(desde A, en violeta\)/
    );
    const alone = build(['A'], [], {});
    assert.match(vertexInfo(buildIdleGraphStep(alone, {}), alone[0].id), /grado 0\. Es un vértice aislado/);
  });

  test('cambiar el tipo de grafo', () => {
    const dir = build(['A', 'B', 'C'], [['A', 'B', 4], ['B', 'A', 9], ['C', 'A', 2]], { directed: true, weighted: true });
    const und = convertGraph(dir, W);
    assert.deepEqual(lists(und), { A: 'BC', B: 'A', C: 'A' });
    assert.deepEqual(und.map((n) => n.adj.map((e) => e.w)), [[4, 2], [4], [2]]);
    assert.ok(convertGraph(und, {}).every((n) => n.adj.every((e) => e.w === 1)));
  });
});
