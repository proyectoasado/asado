import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_TREE_NODES,
  buildIdleTreeStep,
  buildTree,
  isBalanced,
  rebuildAsAvl,
  runTreeOperation,
  sampleTree,
  toPreorder
} from './treeEngine.js';

const run = (nodes, structureType, op, params, config = { valueType: 'int' }) =>
  runTreeOperation({ nodes, structureType, config, op, params });
const values = (nodes) => nodes.map((n) => n.value);

function grow(structureType, list) {
  return list.reduce((nodes, value) => {
    const res = run(nodes, structureType, 'insert', { value });
    assert.equal(res.ok, true);
    return res.nodes;
  }, []);
}

const output = (res) => res.steps.at(-1).stats[0].value;

// Generador determinista, para que un fallo se pueda repetir.
function randomizer(seed) {
  let s = seed;
  return (n) => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return Math.floor((s / 2147483648) * n);
  };
}

describe('motor de árboles ABB y AVL', () => {
  test('ABB: la forma depende del orden de inserción y sobrevive al guardado', () => {
    const nodes = grow('bst', [50, 30, 70, 20, 40, 60, 80]);
    assert.deepEqual(values(nodes), [50, 30, 20, 40, 70, 60, 80]);
    assert.deepEqual(toPreorder(buildTree(nodes)), nodes);
    const chain = grow('bst', [1, 2, 3, 4]);
    assert.match(buildIdleTreeStep(chain, 'bst').message, /altura 3/);
  });

  test('recorridos', () => {
    const nodes = grow('bst', [50, 30, 70, 20, 40, 60, 80]);
    const expected = {
      inorder: '20, 30, 40, 50, 60, 70, 80',
      preorder: '50, 30, 20, 40, 70, 60, 80',
      postorder: '20, 40, 30, 60, 80, 70, 50',
      levelorder: '50, 30, 70, 20, 40, 60, 80'
    };
    for (const [order, out] of Object.entries(expected)) {
      const res = run(nodes, 'bst', 'traverse', { order });
      assert.equal(output(res), out);
      assert.equal(res.mutates, false);
    }
    const third = run(nodes, 'bst', 'traverse', { order: 'inorder' }).steps[2];
    assert.deepEqual(third.stats[1], { label: 'Pila de llamadas', value: '50 → 30 → 40' });
    assert.equal(run(nodes, 'bst', 'traverse', { order: 'otro' }).ok, false);
  });

  test('un valor repetido no se inserta', () => {
    const nodes = grow('avl', [2, 1, 3]);
    const res = run(nodes, 'avl', 'insert', { value: '3' });
    assert.equal(res.ok, true);
    assert.equal(res.mutates, false);
    assert.deepEqual(res.nodes, nodes);
    assert.match(res.steps.at(-1).message, /ya está/);
  });

  test('ABB: eliminar hoja, con un hijo, la raíz y un valor ausente', () => {
    const nodes = grow('bst', [50, 30, 70, 20, 60, 65]);
    assert.deepEqual(values(run(nodes, 'bst', 'remove', { value: 20 }).nodes), [50, 30, 70, 60, 65]);
    assert.deepEqual(values(run(nodes, 'bst', 'remove', { value: 70 }).nodes), [50, 30, 20, 60, 65]);
    const absent = run(nodes, 'bst', 'remove', { value: 99 });
    assert.equal(absent.mutates, false);
    assert.deepEqual(absent.nodes, nodes);
    const last = run(grow('bst', [1]), 'bst', 'remove', { value: 1 });
    assert.deepEqual(last.nodes, []);
    assert.deepEqual(values(run(grow('bst', [1, 2]), 'bst', 'remove', { value: 1 }).nodes), [2]);
  });

  test('ABB: con dos hijos, el reemplazo es el elegido y queda en el historial', () => {
    const nodes = grow('bst', [50, 30, 70, 20, 40, 60, 80, 65]);
    const next = run(nodes, 'bst', 'remove', { value: 50 });
    assert.deepEqual(values(next.nodes), [60, 30, 20, 40, 70, 65, 80]);
    assert.deepEqual(next.params, { value: 50, replacement: 'successor' });
    const prev = run(nodes, 'bst', 'remove', { value: 50 }, { valueType: 'int', replacement: 'predecessor' });
    assert.deepEqual(values(prev.nodes), [40, 30, 20, 70, 60, 65, 80]);
    // Al repetirla manda lo guardado, no la opción actual.
    const replay = run(nodes, 'bst', 'remove', prev.params);
    assert.deepEqual(values(replay.nodes), values(prev.nodes));
  });

  test('AVL: FE = altura izquierda − altura derecha, con hojas de altura 0', () => {
    const byValue = (list) => Object.fromEntries(
      buildIdleTreeStep(grow('avl', list), 'avl').nodes.map((n) => [n.value, [n.h, n.fe]])
    );
    assert.deepEqual(byValue([2, 1]), { 2: [1, 1], 1: [0, 0] });
    assert.deepEqual(byValue([1, 2]), { 1: [1, -1], 2: [0, 0] });
    const { steps } = run(grow('avl', [3, 2]), 'avl', 'insert', { value: 1 });
    const messages = steps.map((s) => s.message);
    assert.ok(messages.some((m) => m.endsWith('altura 2, FE = altura izq − altura der = 1 − (−1) = +2.')));
  });

  test('AVL: los cuatro casos de rotación', () => {
    const cases = [
      [[3, 2, 1], 'izquierda-izquierda', 1],
      [[1, 2, 3], 'derecha-derecha', 1],
      [[3, 1, 2], 'izquierda-derecha', 2],
      [[1, 3, 2], 'derecha-izquierda', 2]
    ];
    for (const [list, name, rotations] of cases) {
      const res = run(grow('avl', list.slice(0, 2)), 'avl', 'insert', { value: list[2] });
      assert.deepEqual(values(res.nodes), [2, 1, 3], name);
      assert.ok(res.steps.some((s) => s.message.includes(`caso ${name}`)), name);
      assert.equal(res.steps.filter((s) => /^Rotación simple/.test(s.message)).length, rotations, name);
    }
  });

  test('AVL: eliminar rebalancea, también con el hijo en FE 0', () => {
    const nodes = grow('avl', [2, 1, 4, 3, 5]);
    const res = run(nodes, 'avl', 'remove', { value: 1 });
    assert.deepEqual(values(res.nodes), [4, 2, 3, 5]);
    assert.equal(res.steps.filter((s) => /^Rotación simple/.test(s.message)).length, 1);
  });

  test('AVL: durante la rotación los nodos no se mueven hasta reasignar los punteros', () => {
    const { steps } = run(grow('avl', [1, 2]), 'avl', 'insert', { value: 3 });
    const k = steps.findIndex((s) => /^Rotación simple/.test(s.message));
    const places = (s) => s.nodes.map((n) => [n.id, n.col, n.depth]);
    for (const i of [1, 2, 3]) assert.deepEqual(places(steps[k + i]), places(steps[k]));
    assert.notDeepEqual(places(steps[k + 4]), places(steps[k]));
    assert.deepEqual(steps[k + 2].edges.filter((x) => x.changed).length, 1);
  });

  test('operaciones al azar: siempre ordenado, balanceado y con alturas correctas', () => {
    for (const type of ['bst', 'avl']) {
      for (const replacement of ['successor', 'predecessor']) {
        const rand = randomizer(7);
        const model = new Set();
        let nodes = [];
        for (let i = 0; i < 600; i += 1) {
          const value = rand(50);
          const op = rand(2) ? 'insert' : 'remove';
          const res = run(nodes, type, op, { value }, { valueType: 'int', replacement });
          assert.equal(res.mutates, op === 'insert' ? !model.has(value) : model.has(value));
          if (op === 'insert') model.add(value);
          else model.delete(value);
          nodes = res.nodes;
          const sorted = [...model].sort((a, b) => a - b);
          const last = res.steps.at(-1);
          assert.deepEqual(values([...last.nodes].sort((a, b) => a.col - b.col)), sorted);
          if (type === 'avl') {
            assert.ok(isBalanced(nodes));
            // Las alturas del último paso coinciden con las recalculadas.
            const fresh = buildTree(nodes).nodes;
            for (const n of last.nodes) {
              assert.equal(n.h, fresh.get(n.id).h);
              assert.equal(n.fe, fresh.get(n.id).fe);
            }
          }
        }
      }
    }
  });

  test('pasar de ABB a AVL conserva los valores y balancea', () => {
    const chain = grow('bst', [1, 2, 3, 4, 5, 6, 7]);
    assert.equal(isBalanced(chain), false);
    const avl = rebuildAsAvl(chain);
    assert.deepEqual(values(avl), [4, 2, 1, 3, 6, 5, 7]);
    assert.deepEqual(new Set(avl.map((n) => n.id)), new Set(chain.map((n) => n.id)));
  });

  test('límite de nodos, valores inválidos, vaciar y ejemplos', () => {
    const full = grow('avl', Array.from({ length: MAX_TREE_NODES }, (_, i) => i));
    assert.match(run(full, 'avl', 'insert', { value: 999 }).error, /Límite/);
    assert.equal(run(full, 'avl', 'insert', { value: 5 }).mutates, false);
    assert.equal(run([], 'bst', 'insert', { value: 'x' }).ok, false);
    assert.equal(run([], 'bst', 'nada', {}).ok, false);
    const cleared = run(full, 'avl', 'clear', {});
    assert.equal(cleared.mutates, true);
    assert.deepEqual(cleared.nodes, []);
    assert.equal(run([], 'bst', 'clear', {}).mutates, false);
    for (const type of ['int', 'text']) {
      assert.equal(sampleTree(type).length, 7);
      assert.ok(isBalanced(sampleTree(type)));
    }
  });
});
