import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_HEAP_NODES,
  buildIdleHeapStep,
  isHeap,
  normalizeTopKConfig,
  rebuildHeap,
  runHeapOperation,
  runTopKOperation,
  sampleHeap
} from './heapEngine.js';

const items = (values) => values.map((value, i) => ({ id: `e${i}`, value }));
const values = (nodes) => nodes.map((n) => n.value);
const run = (nodes, kind, op, value) => runHeapOperation({ nodes, config: { kind }, op, params: { value } });
const topk = (list, k, order) => runTopKOperation({ nodes: items(list), config: { k, order }, op: 'topk' });
const grow = (kind, list) => list.reduce((nodes, v) => run(nodes, kind, 'insert', v).nodes, []);

function randomizer(seed) {
  let s = seed;
  return (n) => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return Math.floor((s / 2147483648) * n);
  };
}

describe('motor del heap', () => {
  test('insertar: va al final y sube, con las fórmulas de índices desde 0', () => {
    const nodes = grow('min', [10, 20, 30]);
    const res = run(nodes, 'min', 'insert', '5');
    assert.deepEqual(values(res.nodes), [5, 10, 30, 20]);
    const m = res.steps.map((s) => s.message);
    assert.match(m[0], /^A\[3\] = 5/);
    assert.match(m[1], /Padre de \[3\]: \(3 − 1\) \/\/ 2 = 1\. 5 es menor que 20/);
    assert.deepEqual(res.params, { value: 5 });
  });

  test('extraer: la última clave pasa a la raíz y baja por el hijo que corresponde', () => {
    const res = run(items([5, 10, 30, 20]), 'min', 'extract');
    assert.deepEqual(values(res.nodes), [10, 20, 30]);
    assert.equal(res.label, 'Extraer mínimo: 5');
    assert.ok(res.steps.some((s) => /Hijos de \[0\]: 2·0 \+ 1 = 1 y 2·0 \+ 2 = 2\. El menor es 10/.test(s.message)));
    assert.equal(res.steps.at(-1).out.value, 5);
    // Recién movida a la raíz, 20 no es el mínimo: el contador no lo afirma.
    assert.deepEqual(res.steps[1].stats[1], { label: 'Raíz A[0]', value: 20 });
    assert.deepEqual(values(run(items([50, 40, 45]), 'max', 'extract').nodes), [45, 40]);
    assert.deepEqual(run(items([7]), 'min', 'extract').nodes, []);
  });

  test('buscar el extremo no modifica; vacío y límite avisan', () => {
    const peek = run(items([50, 40, 45]), 'max', 'peek');
    assert.equal(peek.mutates, false);
    assert.match(peek.steps[0].message, /máximo es A\[0\] = 50/);
    assert.match(run([], 'min', 'extract').error, /vacío/);
    assert.match(run([], 'min', 'peek').error, /vacío/);
    assert.equal(run([], 'min', 'insert', 'x').ok, false);
    const full = items(Array.from({ length: MAX_HEAP_NODES }, (_, i) => i));
    assert.match(run(full, 'min', 'insert', 1).error, /Límite/);
    assert.equal(run(full, 'min', 'clear').mutates, true);
    assert.equal(run([], 'min', 'clear').mutates, false);
    assert.match(buildIdleHeapStep([], {}).message, /vacío/);
  });

  test('operaciones al azar con repetidos: siempre heap, y extrae en orden', () => {
    for (const kind of ['min', 'max']) {
      const rand = randomizer(11);
      let nodes = [];
      let model = [];
      for (let i = 0; i < 600; i += 1) {
        if (nodes.length < MAX_HEAP_NODES && (rand(5) < 3 || !nodes.length)) {
          const v = rand(20);
          nodes = run(nodes, kind, 'insert', v).nodes;
          model.push(v);
        } else {
          const res = run(nodes, kind, 'extract');
          model.sort((a, b) => (kind === 'min' ? a - b : b - a));
          assert.equal(res.steps.at(-1).out.value, model.shift());
          nodes = res.nodes;
        }
        assert.ok(isHeap(nodes, kind));
        assert.deepEqual(values(nodes).sort((a, b) => a - b), [...model].sort((a, b) => a - b));
        assert.equal(new Set(nodes.map((n) => n.id)).size, nodes.length);
      }
    }
  });

  test('cambiar de min a max conserva las claves', () => {
    const min = sampleHeap('min');
    assert.ok(isHeap(min, 'min'));
    const max = rebuildHeap(min, 'max');
    assert.ok(isHeap(max, 'max'));
    assert.deepEqual(values(max).sort(), values(min).sort());
  });
});

describe('top-k', () => {
  test('k mayores con min-heap y k menores con max-heap', () => {
    const list = [12, 45, 7, 33, 45, 2, 19, 60];
    const largest = topk(list, 3, 'largest');
    assert.equal(largest.mutates, false);
    assert.deepEqual(values(largest.steps.at(-1).heap).sort(), [45, 45, 60]);
    assert.equal(largest.steps[0].kind, 'min');
    assert.match(largest.steps.at(-1).message, /3 claves mayores son 60, 45, 45\./);
    const smallest = topk(list, 2, 'smallest');
    assert.equal(smallest.steps[0].kind, 'max');
    assert.match(smallest.steps.at(-1).message, /2 claves menores son 2, 7\./);
  });

  test('coincide con ordenar, y el heap nunca pasa de k', () => {
    const rand = randomizer(3);
    for (let round = 0; round < 60; round += 1) {
      const list = Array.from({ length: 5 + rand(20) }, () => rand(30));
      const k = 1 + rand(5);
      const { steps } = topk(list, k, 'largest');
      assert.deepEqual(
        values(steps.at(-1).heap).sort((a, b) => b - a),
        [...list].sort((a, b) => b - a).slice(0, k)
      );
      assert.ok(steps.every((s) => s.heap.length <= k));
    }
  });

  test('entrada más corta que k, edición de la entrada y k inválido', () => {
    assert.match(topk([1, 2], 3, 'largest').error, /al menos k = 3/);
    const pushed = runTopKOperation({ nodes: items([1]), config: {}, op: 'push', params: { value: '9' } });
    assert.deepEqual(values(pushed.nodes), [1, 9]);
    assert.deepEqual(values(pushed.steps[0].input.items), [1, 9]);
    assert.equal(runTopKOperation({ nodes: [], config: {}, op: 'sort' }).ok, false);
    assert.equal(normalizeTopKConfig({ k: 99 }).k, 3);
  });
});
