import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { generateValues, runArrayOperation, runSort } from './sortingEngine.js';

const arr = (values) => values.map((value, i) => ({ id: `e${i}`, value }));
const values = (nodes) => nodes.map((n) => n.value);
// Generador pseudoaleatorio reproducible para las pruebas.
function seeded(seed) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

describe('motor de ordenamiento', () => {
  test('los tres algoritmos ordenan en ambos sentidos y conservan los elementos', () => {
    const rand = seeded(7);
    for (let round = 0; round < 25; round += 1) {
      const start = arr(generateValues('random', 2 + (round % 12), rand));
      for (const algorithm of ['selection', 'insertion', 'bubble']) {
        for (const order of ['asc', 'desc']) {
          for (const earlyExit of [true, false]) {
            const res = runSort({ nodes: start, algorithm, order, earlyExit });
            assert.ok(res.ok, res.error);
            const expected = values(start).sort((a, b) => (order === 'asc' ? a - b : b - a));
            assert.deepEqual(values(res.nodes), expected, `${algorithm} ${order}`);
            assert.deepEqual(res.nodes.map((n) => n.id).sort(), start.map((n) => n.id).sort());
            // Cada paso: cada elemento a lo sumo una vez, y la clave levantada fuera del arreglo.
            for (const step of res.steps) {
              const ids = step.items.filter(Boolean).map((x) => x.id);
              if (step.lifted) ids.push(step.lifted.id);
              assert.equal(new Set(ids).size, start.length, `${algorithm}: ${step.message}`);
              assert.equal(step.items.length, start.length);
            }
            const last = res.steps[res.steps.length - 1];
            assert.equal(last.sorted.length, start.length);
          }
        }
      }
    }
  });

  test('contadores: comparaciones de cada algoritmo y corte temprano de burbuja', () => {
    const n = 8;
    const sorted = arr([1, 2, 3, 4, 5, 6, 7, 8]);
    const reversed = arr([8, 7, 6, 5, 4, 3, 2, 1]);
    const last = (res) => res.steps[res.steps.length - 1].counters;
    const full = (n * (n - 1)) / 2;

    // Selección siempre compara n(n-1)/2 veces.
    assert.equal(last(runSort({ nodes: sorted, algorithm: 'selection' })).comparisons, full);
    assert.equal(last(runSort({ nodes: sorted, algorithm: 'selection' })).swaps, 0);
    // Inserción sobre un arreglo ordenado: n-1 comparaciones y ningún desplazamiento.
    assert.deepEqual(last(runSort({ nodes: sorted, algorithm: 'insertion' })), { comparisons: n - 1, swaps: 0, shifts: 0 });
    assert.equal(last(runSort({ nodes: reversed, algorithm: 'insertion' })).shifts, full);
    // Burbuja con corte temprano sobre un ordenado: una sola pasada.
    const early = runSort({ nodes: sorted, algorithm: 'bubble', earlyExit: true });
    assert.equal(last(early).comparisons, n - 1);
    assert.ok(early.steps.some((s) => /cortamos/.test(s.message)));
    // Sin corte temprano hace todas las pasadas.
    assert.equal(last(runSort({ nodes: sorted, algorithm: 'bubble', earlyExit: false })).comparisons, full);
    assert.equal(last(runSort({ nodes: reversed, algorithm: 'bubble', earlyExit: true })).swaps, full);
  });

  test('burbuja muestra la bandera intercambio solo con corte temprano', () => {
    const start = arr([3, 1, 2]);
    assert.ok(runSort({ nodes: start, algorithm: 'bubble', earlyExit: true }).steps.some((s) => s.vars?.intercambio === true));
    assert.ok(runSort({ nodes: start, algorithm: 'bubble', earlyExit: false }).steps.every((s) => s.vars === null));
  });

  test('inserción levanta la clave y deja un hueco que se mueve', () => {
    const res = runSort({ nodes: arr([5, 2]), algorithm: 'insertion' });
    const withKey = res.steps.filter((s) => s.lifted);
    assert.ok(withKey.length >= 2);
    assert.equal(withKey[0].lifted.value, 2);
    assert.equal(withKey[0].items[1], null);
    // Después de desplazar el 5, el hueco queda en 0.
    const shifted = withKey.find((s) => s.items[0] === null);
    assert.equal(shifted.lifted.at, 0);
  });

  test('edición del arreglo: agregar, insertar, modificar, eliminar, generar y límites', () => {
    let nodes = [];
    let res = runArrayOperation({ nodes, op: 'push', params: { value: '4' } });
    assert.ok(res.ok);
    nodes = res.nodes;
    res = runArrayOperation({ nodes, op: 'insertAt', params: { value: 9, index: 0 } });
    nodes = res.nodes;
    assert.deepEqual(values(nodes), [9, 4]);
    res = runArrayOperation({ nodes, op: 'setAt', params: { value: 1, index: 1 } });
    assert.equal(res.nodes[1].id, nodes[1].id);
    nodes = res.nodes;
    assert.deepEqual(values(nodes), [9, 1]);
    res = runArrayOperation({ nodes, op: 'removeAt', params: { index: 0 } });
    assert.deepEqual(values(res.nodes), [1]);
    assert.equal(runArrayOperation({ nodes, op: 'removeAt', params: { index: 5 } }).ok, false);
    assert.equal(runArrayOperation({ nodes, op: 'push', params: { value: 'abc' } }).ok, false);
    assert.equal(runArrayOperation({ nodes: arr([1]), op: 'sort', params: { algorithm: 'bubble' } }).ok, false);

    const full = runArrayOperation({ nodes: [], op: 'generate', params: { kind: 'random', size: 99 } });
    assert.equal(full.nodes.length, 30);
    assert.equal(runArrayOperation({ nodes: full.nodes, op: 'push', params: { value: 1 } }).ok, false);

    const rand = seeded(3);
    assert.deepEqual(generateValues('sorted', 6, rand), [...generateValues('sorted', 6, seeded(3))]);
    const rev = generateValues('reversed', 10, rand);
    assert.deepEqual(rev, [...rev].sort((a, b) => b - a));
    for (let k = 0; k < 200; k += 1) {
      const nearly = generateValues('nearly', 2 + (k % 29), rand);
      const misplaced = nearly.filter((v, i) => i > 0 && v < nearly[i - 1]).length;
      assert.ok(misplaced >= 1 && misplaced <= 2, nearly.join(','));
    }
  });
});
