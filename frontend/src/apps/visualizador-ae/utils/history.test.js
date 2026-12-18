import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { formatTimestamp, orderedHistory } from './history.js';

describe('historial de operaciones: orden por fecha', () => {
  const history = [
    { id: 'a', ts: Date.UTC(2026, 11, 13, 10, 0, 0) },
    { id: 'b', ts: Date.UTC(2026, 11, 13, 10, 5, 0) },
    { id: 'c', ts: Date.UTC(2026, 11, 13, 10, 1, 0) }
  ];

  test('ascendente y descendente, conservando el número original', () => {
    assert.deepEqual(orderedHistory(history, 'asc').map((r) => r.entry.id), ['a', 'c', 'b']);
    assert.deepEqual(orderedHistory(history, 'desc').map((r) => r.entry.id), ['b', 'c', 'a']);
    assert.deepEqual(orderedHistory(history, 'desc').map((r) => r.index), [1, 2, 0]);
  });

  test('entradas sin fecha conservan su posición', () => {
    const rows = orderedHistory([{ id: 'x' }, { id: 'y', ts: 'no' }], 'asc');
    assert.deepEqual(rows.map((r) => [r.entry.id, r.ts]), [['x', null], ['y', null]]);
    assert.equal(formatTimestamp(null), '');
  });

  test('formato dd/mm/aaaa hh:mm:ss', () => {
    assert.match(formatTimestamp(history[0].ts), /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}$/);
  });
});
