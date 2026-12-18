import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildIdleStep,
  defaultLinks,
  parseNodeValue,
  runOperation
} from './linkedListEngine.js';

describe('motor de listas enlazadas sin centinela', () => {
  test('validación de enteros y texto hasta 6 caracteres', () => {
    assert.deepEqual(parseNodeValue('42', 'int'), { ok: true, value: 42 });
    assert.deepEqual(parseNodeValue('-7', 'int'), { ok: true, value: -7 });
    assert.equal(parseNodeValue('3.5', 'int').ok, false);
    assert.equal(parseNodeValue('abc', 'int').ok, false);

    assert.deepEqual(parseNodeValue(' nodo1 ', 'text'), { ok: true, value: 'nodo1' });
    assert.deepEqual(parseNodeValue('abcdef', 'text'), { ok: true, value: 'abcdef' });
    assert.equal(parseNodeValue('', 'text').ok, false);
    assert.equal(parseNodeValue('abcdefg', 'text').ok, false);
  });

  test('lista simple con y sin tail: inserciones y eliminaciones', () => {
    let nodes = [];
    const cfgNoTail = { valueType: 'int', hasTail: false };
    const cfgTail = { valueType: 'int', hasTail: true };

    let res = runOperation({ nodes, structureType: 'singly_linked', config: cfgNoTail, op: 'append', params: { value: 10 } });
    assert.equal(res.ok, true);
    nodes = res.nodes;

    res = runOperation({ nodes, structureType: 'singly_linked', config: cfgNoTail, op: 'append', params: { value: 20 } });
    nodes = res.nodes;
    res = runOperation({ nodes, structureType: 'singly_linked', config: cfgNoTail, op: 'append', params: { value: 25 } });
    nodes = res.nodes;
    // Sin tail recorre desde head (crear + 2 de recorrido + curr->next = nuevo + queda último).
    assert.equal(res.steps.length, 5);

    res = runOperation({ nodes, structureType: 'singly_linked', config: cfgTail, op: 'append', params: { value: 30 } });
    nodes = res.nodes;
    // Con tail accede directo al final en O(1)
    // (crear + usar tail + tail->next = nuevo + tail = nuevo + queda último).
    assert.equal(res.steps.length, 5);
    assert.deepEqual(nodes.map((n) => n.value), [10, 20, 25, 30]);

    res = runOperation({ nodes, structureType: 'singly_linked', config: cfgTail, op: 'insertAt', params: { index: 1, value: 15 } });
    nodes = res.nodes;
    assert.deepEqual(nodes.map((n) => n.value), [10, 15, 20, 25, 30]);

    res = runOperation({ nodes, structureType: 'singly_linked', config: cfgTail, op: 'removeValue', params: { value: 20 } });
    nodes = res.nodes;
    assert.equal(res.mutates, true);
    assert.deepEqual(nodes.map((n) => n.value), [10, 15, 25, 30]);

    res = runOperation({ nodes, structureType: 'singly_linked', config: cfgTail, op: 'removeValue', params: { value: 999 } });
    assert.equal(res.mutates, false);
    assert.equal(res.foundIndex, -1);
  });

  test('lista doblemente enlazada: con tail elimina el último en O(1)', () => {
    const cfgTail = { valueType: 'text', hasTail: true };
    let nodes = [];
    for (const v of ['uno', 'dos', 'tres']) {
      nodes = runOperation({ nodes, structureType: 'doubly_linked', config: cfgTail, op: 'append', params: { value: v } }).nodes;
    }
    const res = runOperation({ nodes, structureType: 'doubly_linked', config: cfgTail, op: 'removeLast' });
    assert.equal(res.ok, true);
    // Acceso por tail + prev->next = NULL + tail = prev + free.
    assert.equal(res.steps.length, 4);
    assert.deepEqual(res.nodes.map((n) => n.value), ['uno', 'dos']);
  });

  test('lista circular simple: sin tail recorre hasta el último en prepend y removeFirst', () => {
    const cfgNoTail = { valueType: 'int', hasTail: false };
    let nodes = [];
    for (const v of [1, 2, 3]) {
      nodes = runOperation({ nodes, structureType: 'circular_singly_linked', config: cfgNoTail, op: 'append', params: { value: v } }).nodes;
    }
    const prep = runOperation({ nodes, structureType: 'circular_singly_linked', config: cfgNoTail, op: 'prepend', params: { value: 0 } });
    assert.deepEqual(prep.nodes.map((n) => n.value), [0, 1, 2, 3]);
    assert.ok(prep.steps.length >= 5);

    const rem = runOperation({ nodes: prep.nodes, structureType: 'circular_singly_linked', config: cfgNoTail, op: 'removeFirst' });
    assert.deepEqual(rem.nodes.map((n) => n.value), [1, 2, 3]);

    const idle = buildIdleStep([], 'circular_singly_linked', { valueType: 'int', hasTail: true });
    assert.match(idle.message, /head = NULL/);
    assert.match(idle.message, /tail = NULL/);
  });

  test('reasignación de punteros: un enlace por paso hasta la lista final', () => {
    const key = (l) => `${l.from}:${l.kind}`;
    const cases = [];
    for (const structureType of ['singly_linked', 'doubly_linked', 'circular_singly_linked']) {
      for (const hasTail of [false, true]) {
        const config = { valueType: 'int', hasTail };
        const nodes = [1, 2, 3, 4].map((value, i) => ({ id: `n${i}`, value }));
        for (const [op, params] of [
          ['prepend', { value: 9 }],
          ['append', { value: 9 }],
          ['insertAt', { index: 2, value: 9 }],
          ['removeFirst', {}],
          ['removeLast', {}],
          ['removeAt', { index: 1 }],
          ['removeValue', { value: 3 }]
        ]) {
          cases.push({ structureType, hasTail, config, nodes, op, params });
        }
      }
    }
    for (const c of cases) {
      const res = runOperation(c);
      const name = `${c.structureType} tail=${c.hasTail} ${c.op}`;
      assert.ok(res.ok, name);
      const withLinks = res.steps.filter((s) => s.links);
      assert.ok(withLinks.length >= 2, name);
      // Cada paso cambia a lo sumo un enlace (salvo el último, que acomoda la lista).
      for (const s of withLinks.slice(0, -1)) {
        assert.ok(s.links.filter((l) => l.changed).length <= 1, name);
      }
      // El último paso muestra la lista resultante con sus enlaces normales.
      const last = res.steps[res.steps.length - 1];
      const expected = defaultLinks(res.nodes.map((x) => x.id), c.structureType);
      assert.deepEqual(
        Object.fromEntries(last.links.map((l) => [key(l), l.to])),
        Object.fromEntries(expected.map((l) => [key(l), l.to])),
        name
      );
      assert.equal(last.floatingNode, null, name);
      assert.equal(last.detachedNode, null, name);
      // Antes del último paso, los enlaces de la lista ya son los finales
      // (el último paso solo baja el nodo nuevo o libera el eliminado).
      const before = withLinks[withLinks.length - 2];
      const finalMap = Object.fromEntries(expected.map((l) => [key(l), l.to]));
      for (const l of before.links) {
        if (key(l) in finalMap) assert.equal(l.to, finalMap[key(l)], `${name} ${key(l)}`);
      }
    }
  });

  test('inserción en el medio de una doble: orden de las asignaciones', () => {
    const nodes = [1, 2, 3].map((value, i) => ({ id: `n${i}`, value }));
    const res = runOperation({
      nodes,
      structureType: 'doubly_linked',
      config: { valueType: 'int', hasTail: false },
      op: 'insertAt',
      params: { index: 1, value: 9 }
    });
    const msgs = res.steps.map((s) => s.message.split(':')[0]);
    const order = ['nuevo->next = curr->next', 'nuevo->prev = curr', 'curr->next->prev = nuevo', 'curr->next = nuevo'];
    assert.deepEqual(msgs.filter((m) => order.includes(m)), order);
  });
});
