import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_HASH_KEYS, buildIdleHashStep, cloneTable, createTable, hash, keyInfo, normalizeHashConfig, rebuildTable, runHashOperation,
  sampleTable, suggestedSize, tableKeys
} from './hashEngine.js';

const LINEAR = { collision: 'linear' };
const run = (nodes, config, op, value, params = {}) => runHashOperation({ nodes, config, op, params: { value, ...params } });
function build(values, config, nodes = createTable(7)) {
  return values.reduce((table, v) => {
    const res = run(table, config, 'insert', v);
    assert.equal(res.ok, true, res.error);
    return res.nodes;
  }, nodes);
}
const view = (nodes) => nodes.map((s) => (s.deleted ? '†' : s.keys.map((k) => k.value).join(',')));
const messages = (res) => res.steps.map((s) => s.message);
const stat = (step, label) => step.stats.find((s) => s.label.startsWith(label));

// Toda clave tiene que ser alcanzable desde h(k).
function checkTable(nodes, collision) {
  const m = nodes.length;
  nodes.forEach((slot, i) => {
    if (collision === 'linear') assert.ok(slot.keys.length <= 1 && !(slot.deleted && slot.keys.length));
    for (const { value } of slot.keys) {
      if (collision === 'chaining') assert.equal(hash(value, m), i);
      else for (let j = hash(value, m); j !== i; j = (j + 1) % m) assert.ok(nodes[j].deleted || nodes[j].keys.length);
    }
  });
}

describe('tabla hash', () => {
  test('configuración y función de hash', () => {
    assert.deepEqual(normalizeHashConfig({}), { valueType: 'int', collision: 'chaining', threshold: 1, resizeTo: null });
    assert.deepEqual(normalizeHashConfig({ collision: 'linear', threshold: 2 }), { valueType: 'int', collision: 'linear', threshold: 0.7, resizeTo: null });
    for (const bad of [3, 101, 5.5, '20']) assert.equal(normalizeHashConfig({ resizeTo: bad }).resizeTo, null);
    assert.equal(normalizeHashConfig({ threshold: 2.5 }).threshold, 2.5);
    assert.equal(hash(10, 7), 3);
    assert.equal(hash(-3, 7), 4);
    assert.ok(Object.is(hash(-7, 7), 0));
    // Un archivo recién creado empieza con una tabla vacía de 3.
    assert.equal(cloneTable([]).length, 3);
    // Se sugiere el primo siguiente a 2m, sin pasar del máximo.
    assert.deepEqual([3, 7, 17, 37, 20, 60, 97].map(suggestedSize), [7, 17, 37, 79, 41, 97, 100]);
  });

  test('encadenamiento: insertar al final, buscar y eliminar', () => {
    const table = build([10, 24, 3, 5], {});
    assert.deepEqual(view(table), ['', '', '', '10,24,3', '', '5', '']);
    const again = run(table, {}, 'insert', 24);
    assert.equal(again.mutates, false);
    assert.match(messages(again).at(-1), /ya está/);
    assert.match(messages(run(table, {}, 'search', 3)).at(-1), /está en la casilla 3: 3 comparaciones/);
    assert.match(messages(run(table, {}, 'search', 17)).at(-1), /no está en la tabla: 3 comparaciones/);
    assert.match(messages(run(table, {}, 'search', 0)).at(-1), /0 comparaciones/);
    const middle = run(table, {}, 'remove', 24);
    assert.deepEqual(view(middle.nodes)[3], '10,3');
    assert.ok(messages(middle).some((m) => /El siguiente de 10 pasa a ser 3/.test(m)));
    const first = run(middle.nodes, {}, 'remove', 10);
    assert.ok(messages(first).some((m) => /la casilla 3 pasa a apuntar a 3/.test(m)));
    assert.ok(first.nodes.every((s) => !s.deleted));
    assert.equal(run(table, {}, 'remove', 99).mutates, false);
  });

  test('sondeo lineal: colisiones, vuelta al principio y lápidas', () => {
    let table = build([6, 13, 20], LINEAR);
    assert.deepEqual(view(table), ['13', '20', '', '', '', '', '6']);
    table = run(table, LINEAR, 'remove', 13).nodes;
    assert.deepEqual(view(table), ['†', '20', '', '', '', '', '6']);
    // La búsqueda no corta en la lápida, y sí en la vacía.
    const found = run(table, LINEAR, 'search', 20);
    assert.ok(messages(found).some((m) => /lápida/.test(m)));
    assert.match(messages(found).at(-1), /está en la casilla 1: 3 casillas probadas/);
    assert.match(messages(run(table, LINEAR, 'search', 27)).at(-1), /no está en la tabla: 4 casillas/);
    // Las lápidas no cuentan en α.
    assert.equal(stat(found.steps[0], 'Factor').value, '2 / 7 = 0,29');
    assert.equal(stat(found.steps[0], 'Lápidas').value, 1);
    // Antes de reusar la lápida se sigue buscando: la clave puede estar después.
    assert.equal(run(table, LINEAR, 'insert', 20).mutates, false);
    const reused = run(table, LINEAR, 'insert', 27);
    assert.deepEqual(view(reused.nodes), ['27', '20', '', '', '', '', '6']);
    assert.match(messages(reused).at(-1), /la primera lápida/);
  });

  test('sin casillas vacías, el sondeo termina después de m intentos', () => {
    let table = createTable(7);
    for (let v = 0; v < 7; v += 1) table = run(run(table, LINEAR, 'insert', v).nodes, LINEAR, 'remove', v).nodes;
    assert.deepEqual(view(table), Array(7).fill('†'));
    assert.match(messages(run(table, LINEAR, 'search', 3)).at(-1), /no está en la tabla: 7 casillas/);
    assert.deepEqual(view(run(table, LINEAR, 'insert', 3).nodes)[3], '3');
  });

  test('redimensiona al superar el umbral, al próximo primo y sin lápidas', () => {
    let table = build([1, 2, 3, 4, 5], LINEAR);
    // 5 / 7 = 0,71 supera 0,7.
    assert.equal(table.length, 17);
    table = build([1, 2, 3, 4], LINEAR);
    assert.equal(table.length, 7);
    table = run(table, LINEAR, 'remove', 1).nodes;
    table = build([9], LINEAR, table);
    const res = run(table, LINEAR, 'insert', 20);
    assert.equal(res.nodes.length, 17);
    assert.ok(res.nodes.every((s) => !s.deleted));
    assert.equal(res.label, 'Insertar: 20 (m pasa de 7 a 17)');
    assert.deepEqual(res.params, { value: 20, threshold: 0.7, size: 17 });
    assert.ok(res.steps.some((s) => stat(s, 'Factor').alert));
    assert.equal(stat(res.steps.at(-1), 'Factor').alert, false);
    // Mientras se reubican, ninguna clave se pierde.
    for (const s of res.steps.filter((x) => x.next)) assert.equal(tableKeys(s.nodes).length + tableKeys(s.next).length, 5);

    // Encadenamiento: con umbral 1 entran 7 y la octava redimensiona.
    const seven = build([0, 7, 14, 21, 28, 35, 42], {});
    assert.equal(seven.length, 7);
    assert.equal(run(seven, {}, 'insert', 49).nodes.length, 17);
    // Al repetir una entrada vale el umbral que tenía, no el actual.
    assert.equal(run(seven, { threshold: 1 }, 'insert', 49, { threshold: 2 }).nodes.length, 7);
    // Repetir una clave no redimensiona aunque el umbral haya bajado.
    assert.equal(run(seven, { threshold: 0.5 }, 'insert', 7).nodes.length, 7);
    assert.equal(run(seven, { threshold: 0.5 }, 'insert', 1).nodes.length, 17);
  });

  test('redimensiona al tamaño elegido, si es mayor que el actual', () => {
    const seven = build([0, 1, 2, 3, 4, 5, 6], {});
    const res = run(seven, { resizeTo: 20 }, 'insert', 27);
    assert.equal(res.nodes.length, 20);
    assert.ok(messages(res).some((m) => /tabla de 20 casillas, el tamaño elegido/.test(m)));
    assert.deepEqual(res.params, { value: 27, threshold: 1, size: 20 });
    // Al repetir la entrada vale su tamaño, no el elegido después.
    assert.equal(run(seven, { resizeTo: 50 }, 'insert', 27, res.params).nodes.length, 20);
    // Un tamaño que no supera el actual no se usa.
    for (const bad of [5, 7, 101]) assert.equal(run(seven, { resizeTo: bad }, 'insert', 27).nodes.length, 17);
    // Una casilla más alcanza, aunque siga superando el umbral; la próxima vuelve a crecer.
    const full = build([0, 1], LINEAR, createTable());
    const tight = run(full, { ...LINEAR, resizeTo: 4 }, 'insert', 2);
    assert.equal(tight.nodes.length, 4);
    assert.match(messages(tight).at(-1), /Todavía supera el umbral/);
    assert.equal(run(tight.nodes, LINEAR, 'insert', 3).nodes.length, 11);
    // Desde 3, con los tamaños sugeridos.
    let table = createTable();
    const sizes = new Set();
    for (let v = 0; v < 30; v += 1) { table = run(table, { collision: 'linear', threshold: 0.5 }, 'insert', v).nodes; sizes.add(table.length); }
    assert.deepEqual([...sizes], [3, 7, 17, 37, 79]);
  });

  test('límites y errores', () => {
    for (const bad of ['', 'x', '1.5', null]) assert.equal(run(createTable(), {}, 'insert', bad).ok, false);
    assert.equal(run(createTable(), {}, 'nada', 1).ok, false);
    const full = build(Array.from({ length: MAX_HASH_KEYS }, (_, i) => i), {});
    assert.match(run(full, {}, 'insert', 99).error, /Límite máximo/);
    assert.equal(run(full, {}, 'insert', 3).ok, true);
    const table = build([1], {});
    assert.equal(run(table, {}, 'clear').nodes.length, 3);
    assert.equal(run(createTable(), {}, 'clear').mutates, false);
  });

  test('ejemplo, cambio de método y datos de una clave', () => {
    assert.deepEqual(view(sampleTable({})), ['', '', '', '10,24', '', '5,12', '']);
    const linear = sampleTable(LINEAR);
    assert.deepEqual(view(linear), ['', '', '', '10', '24', '5', '12']);
    assert.deepEqual(view(rebuildTable(linear, {})), view(sampleTable({})));
    const many = build(Array.from({ length: 30 }, (_, i) => i * 7), {});
    checkTable(rebuildTable(many, LINEAR), 'linear');
    const step = buildIdleHashStep(linear, LINEAR);
    assert.equal(keyInfo(step, linear[4].keys[0].id), 'h(24) = 24 mod 7 = 3. Por sondeo lineal quedó en la casilla 4, a 1 lugar de la suya.');
    assert.match(keyInfo(step, linear[3].keys[0].id), /Está en su casilla, la 3/);
    assert.match(step.message, /sondeo lineal: 4 claves/);
  });

  test('operaciones al azar contra un Set', () => {
    let seed = 7;
    const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
    for (const collision of ['chaining', 'linear']) {
      for (let round = 0; round < 20; round += 1) {
        let table = createTable();
        const expected = new Set();
        for (let i = 0; i < 80; i += 1) {
          const value = random(60) - 20;
          const op = ['insert', 'insert', 'remove', 'search'][random(4)];
          const res = run(table, { collision }, op, value);
          if (!res.ok) { assert.ok(expected.size === MAX_HASH_KEYS, res.error); continue; }
          const had = expected.has(value);
          if (op === 'insert') { assert.equal(res.mutates, !had); expected.add(value); }
          if (op === 'remove') { assert.equal(res.mutates, had); expected.delete(value); }
          if (op === 'search') assert.equal(/ está en la casilla/.test(messages(res).at(-1)), had);
          table = res.nodes;
          checkTable(table, collision);
          assert.deepEqual(tableKeys(table).map((k) => k.value).sort((a, b) => a - b), [...expected].sort((a, b) => a - b));
          assert.ok(tableKeys(table).length / table.length <= normalizeHashConfig({ collision }).threshold);
        }
      }
    }
  });
});
