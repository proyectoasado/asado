'use strict';

// Pruebas del servidor de Visualizador Algoritmos y Estructuras: firma del
// gateway, validación de nodos/estructuras y CRUD de workspaces (node --test).

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');

const gateway = require('../gateway');
const { createApp } = require('../server');
const { validateWorkspacePayload } = require('../workspaces');

const SECRET = 'secreto-visualizador-prueba';

function signedHeaders({
  method,
  path,
  body = '',
  user = { id: 42, username: 'estudiante1', role: 'student' },
  now
}) {
  const timestamp = String(Math.floor(now ?? Date.now() / 1000));
  const fields = {
    method,
    path,
    timestamp,
    requestId: 'req-vis-1',
    userId: user.id ? String(user.id) : '',
    username: user.username || '',
    role: user.role || 'system',
    guest: user.role === 'guest' ? '1' : '0',
    body: Buffer.from(body)
  };
  return {
    'X-Asado-Contract': '1',
    'X-Asado-Request-Id': fields.requestId,
    'X-Asado-Timestamp': timestamp,
    'X-Asado-User-Id': fields.userId,
    'X-Asado-User': fields.username,
    'X-Asado-Role': fields.role,
    'X-Asado-Guest': fields.guest,
    'X-Asado-Signature': gateway.sign(SECRET, fields)
  };
}

// Pool en memoria para probar CRUD completo sin requerir PostgreSQL en esta etapa.
function createFakePool() {
  const rows = [];
  let seq = 1;

  function normalizeParams(sql, params) {
    if (sql.includes('SELECT 1')) return { rows: [{ '?column?': 1 }], rowCount: 1 };
    if (sql.includes('SHOW server_version')) return { rows: [{ server_version: '16.6' }], rowCount: 1 };
    if (sql.includes('SELECT COUNT(*)')) {
      const userId = params[0];
      return { rows: [{ total: rows.filter((r) => r.user_id === userId).length }], rowCount: 1 };
    }
    if (sql.includes('FROM workspaces WHERE user_id = $1 ORDER BY')) {
      const [userId, limit] = params;
      const list = rows
        .filter((r) => r.user_id === userId)
        .sort((a, b) => b.updated_at - a.updated_at || b.id - a.id)
        .slice(0, limit);
      return { rows: list, rowCount: list.length };
    }
    if (sql.startsWith('SELECT id, name, structure_type, config, state, history, created_at, updated_at FROM workspaces WHERE id = $1 AND user_id = $2')) {
      const [id, userId] = params;
      const found = rows.filter((r) => r.id === id && r.user_id === userId);
      return { rows: found, rowCount: found.length };
    }
    if (sql.startsWith('INSERT INTO workspaces')) {
      const [userId, name, structureType, cfg, st, hist] = params;
      const now = new Date();
      const row = {
        id: seq++,
        user_id: userId,
        name,
        structure_type: structureType,
        config: JSON.parse(cfg),
        state: JSON.parse(st),
        history: JSON.parse(hist),
        created_at: now,
        updated_at: now
      };
      rows.push(row);
      return { rows: [row], rowCount: 1 };
    }
    if (sql.startsWith('UPDATE workspaces SET')) {
      const [name, structureType, cfg, st, hist, id, userId] = params;
      const row = rows.find((r) => r.id === id && r.user_id === userId);
      if (!row) return { rows: [], rowCount: 0 };
      row.name = name;
      row.structure_type = structureType;
      row.config = JSON.parse(cfg);
      row.state = JSON.parse(st);
      row.history = JSON.parse(hist);
      row.updated_at = new Date();
      return { rows: [row], rowCount: 1 };
    }
    if (sql.startsWith('DELETE FROM workspaces')) {
      const [id, userId] = params;
      const idx = rows.findIndex((r) => r.id === id && r.user_id === userId);
      if (idx === -1) return { rows: [], rowCount: 0 };
      rows.splice(idx, 1);
      return { rows: [], rowCount: 1 };
    }
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
      return { rows: [], rowCount: 0 };
    }
    throw new Error(`Consulta no esperada en fakePool: ${sql}`);
  }

  return {
    query: async (sql, params = []) => normalizeParams(sql, params),
    connect: async () => ({
      query: async (sql, params = []) => normalizeParams(sql, params),
      release: () => {}
    })
  };
}

let server;
let baseUrl;

async function call(method, path, { body, user, headers, now, sign = true } = {}) {
  const text = body === undefined ? '' : JSON.stringify(body);
  const all = {
    'Content-Type': 'application/json',
    ...(sign ? signedHeaders({ method, path, body: text, user, now }) : {}),
    ...headers
  };
  const res = await fetch(baseUrl + path, { method, headers: all, body: text || undefined });
  return { status: res.status, data: await res.json() };
}

describe('servidor de Visualizador Algoritmos y Estructuras', () => {
  before(async () => {
    server = createApp({
      secret: SECRET,
      pool: createFakePool(),
      dbUrl: 'postgresql://visualizador_ae_app:clave@db:5432/visualizador_ae_app'
    }).listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => server.close());

  test('misma firma que el gateway de asado (contrato 1)', () => {
    const signature = gateway.sign('secreto-vector', {
      method: 'POST',
      path: '/api/query?x=1',
      timestamp: '1765123456',
      requestId: 'abc123',
      userId: '42',
      username: 'estudiante1',
      role: 'student',
      guest: '0',
      body: Buffer.from('{"query":"SELECT 1"}')
    });
    assert.equal(signature, 'v1=601ded20ab8f12b66507c685b259a9e3bcda14457678ee3fc8dfd87a8fb7c99a');
  });

  test('sin firma, con firma alterada o vieja: 401', async () => {
    assert.equal((await call('GET', '/health', { sign: false })).status, 401);
    assert.equal((await call('GET', '/api/workspaces', { headers: { 'X-Asado-Role': 'admin' } })).status, 401);
    assert.equal((await call('GET', '/api/workspaces', { now: Date.now() / 1000 - 120 })).status, 401);
  });

  test('validación de payloads (enteros, texto máx 6 chars y tipos de lista)', () => {
    assert.equal(validateWorkspacePayload({
      name: 'Lista 1',
      structure_type: 'singly_linked',
      config: { valueType: 'int', hasTail: true },
      state: { nodes: [{ id: '1', value: 10 }, { id: '2', value: -5 }] },
      history: [{
        op: 'append',
        label: 'Insertar al final: -5',
        params: { value: -5 },
        before: [{ id: '1', value: 10 }],
        after: [{ id: '1', value: 10 }, { id: '2', value: -5 }]
      }]
    }).ok, true);

    assert.equal(validateWorkspacePayload({
      name: 'Lista texto',
      structure_type: 'doubly_linked',
      config: { valueType: 'text', hasTail: false },
      state: { nodes: [{ id: '1', value: 'abcdef' }] }
    }).ok, true);

    assert.equal(validateWorkspacePayload({
      name: 'Lista texto con números',
      structure_type: 'doubly_linked',
      config: { valueType: 'text', hasTail: true },
      state: { nodes: [{ id: '1', value: 42 }, { id: '2', value: 'abc' }] },
      history: [{
        op: 'append',
        label: 'Insertar al final: 42',
        params: { value: 42 },
        before: [],
        after: [{ id: '1', value: 42 }]
      }]
    }).ok, true);

    assert.equal(validateWorkspacePayload({
      name: 'Texto largo',
      structure_type: 'circular_singly_linked',
      config: { valueType: 'text', hasTail: false },
      state: { nodes: [{ id: '1', value: 'abcdefg' }] }
    }).ok, false);

    assert.equal(validateWorkspacePayload({
      name: 'Entero inválido',
      structure_type: 'singly_linked',
      config: { valueType: 'int', hasTail: false },
      state: { nodes: [{ id: '1', value: 3.14 }] }
    }).ok, false);

    assert.equal(validateWorkspacePayload({
      name: 'Tipo inválido',
      structure_type: 'avl_tree',
      config: { valueType: 'int', hasTail: false }
    }).ok, false);
  });

  test('arreglo de ordenamiento: solo enteros, hasta 30 elementos y parámetros de cada ejecución', () => {
    const elems = (n) => Array.from({ length: n }, (_, i) => ({ id: `e${i}`, value: n - i }));
    const ok = validateWorkspacePayload({
      name: 'Burbuja',
      structure_type: 'array_sort',
      config: { valueType: 'int', algorithm: 'bubble', earlyExit: false, order: 'desc', hasTail: true },
      state: { nodes: elems(5) },
      history: [{
        op: 'sort',
        label: 'Burbuja',
        params: { algorithm: 'bubble', earlyExit: true, order: 'asc', extra: 'x' },
        before: elems(5),
        after: elems(5).reverse()
      }]
    });
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.value.config, { valueType: 'int', algorithm: 'bubble', earlyExit: false, order: 'desc' });
    assert.deepEqual(ok.value.history[0].params, { algorithm: 'bubble', earlyExit: true, order: 'asc' });

    // Opciones desconocidas: valores por defecto.
    const defaults = validateWorkspacePayload({
      name: 'Arreglo',
      structure_type: 'array_sort',
      config: { valueType: 'int', algorithm: 'quick', order: 'random' }
    });
    assert.deepEqual(defaults.value.config, { valueType: 'int', algorithm: 'selection', earlyExit: true, order: 'asc' });

    assert.equal(validateWorkspacePayload({
      name: 'Texto',
      structure_type: 'array_sort',
      config: { valueType: 'text' }
    }).ok, false);
    assert.equal(validateWorkspacePayload({
      name: 'Grande',
      structure_type: 'array_sort',
      config: { valueType: 'int' },
      state: { nodes: elems(31) }
    }).ok, false);
    assert.equal(validateWorkspacePayload({
      name: 'Justo',
      structure_type: 'array_sort',
      config: { valueType: 'int' },
      state: { nodes: elems(30) }
    }).ok, true);
  });

  test('árboles ABB y AVL: sin repetidos, hasta 63 nodos y el AVL balanceado', () => {
    const tree = (values) => values.map((value, i) => ({ id: `t${i}`, value }));
    const check = (structureType, nodes, extra = {}) => validateWorkspacePayload({
      name: 'Árbol',
      structure_type: structureType,
      config: { valueType: 'int' },
      state: { nodes },
      ...extra
    });
    const ok = check('avl', tree([50, 30, 70]), {
      config: { valueType: 'int', replacement: 'predecessor', hasTail: true },
      history: [{
        op: 'remove',
        label: 'Eliminar: 20',
        params: { value: 20, replacement: 'predecessor', extra: 'x' },
        before: tree([50, 30, 20, 70]),
        after: tree([50, 30, 70])
      }]
    });
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.value.config, { valueType: 'int', replacement: 'predecessor' });
    assert.deepEqual(ok.value.history[0].params, { value: 20, replacement: 'predecessor' });
    assert.equal(check('bst', [], { config: { valueType: 'text', replacement: 'otro' } }).value.config.replacement, 'successor');

    const range = (n) => Array.from({ length: n }, (_, i) => i);
    assert.equal(check('bst', tree(range(63))).ok, true);
    assert.equal(check('bst', tree(range(64))).ok, false);
    assert.equal(check('bst', tree([5, 3, 5])).ok, false);
    assert.equal(check('bst', tree([1, 2, 3])).ok, true);
    assert.equal(check('avl', tree([1, 2, 3])).ok, false);
    // También se validan los estados guardados en el historial.
    assert.equal(check('avl', [], {
      history: [{ op: 'clear', label: 'Vaciar', before: tree([1, 2, 3]), after: [] }]
    }).ok, false);
  });

  test('heap y top-k: claves enteras, propiedad de heap y límites', () => {
    const keys = (values) => values.map((value, i) => ({ id: `h${i}`, value }));
    const check = (structureType, config, values, history = []) => validateWorkspacePayload({
      name: 'Heap',
      structure_type: structureType,
      config: { valueType: 'int', ...config },
      state: { nodes: keys(values) },
      history
    });
    const ok = check('heap', { kind: 'max', hasTail: true }, [9, 9, 4], [
      { op: 'extract', label: 'Extraer máximo: 10', before: keys([10, 9, 4, 9]), after: keys([9, 9, 4]) }
    ]);
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.value.config, { valueType: 'int', kind: 'max' });
    assert.equal(check('heap', { kind: 'min' }, [9, 4]).ok, false);
    assert.equal(check('heap', { kind: 'otro' }, [4, 9]).value.config.kind, 'min');
    assert.equal(check('heap', { valueType: 'text' }, []).ok, false);
    const range = (n) => Array.from({ length: n }, (_, i) => i);
    assert.equal(check('heap', {}, range(31)).ok, true);
    assert.equal(check('heap', {}, range(32)).ok, false);
    assert.equal(check('heap', {}, [], [{ op: 'clear', label: 'Vaciar', before: keys([2, 1]), after: [] }]).ok, false);

    // La entrada de top-k no tiene orden.
    assert.deepEqual(check('top_k', { k: 5, order: 'smallest' }, [9, 1, 5]).value.config, { valueType: 'int', k: 5, order: 'smallest' });
    assert.deepEqual(check('top_k', { k: 99, order: 'x' }, []).value.config, { valueType: 'int', k: 3, order: 'largest' });
    assert.equal(check('top_k', {}, range(31)).ok, false);
  });

  test('tabla hash: cada clave en la casilla donde se la busca', () => {
    // 'x' es una lápida; el resto, las claves de cada casilla.
    const table = (cells, m = 7) => Array.from({ length: m }, (_, i) => ({
      keys: (Array.isArray(cells[i]) ? cells[i] : []).map((value) => ({ id: `k${value}`, value })), deleted: cells[i] === 'x'
    }));
    const check = (config, nodes, history = []) => validateWorkspacePayload({
      name: 'Hash', structure_type: 'hash_table', config: { valueType: 'int', ...config }, state: { nodes }, history
    });
    const linear = { collision: 'linear' };
    const chained = table({ 3: [10, 24], 4: [-3] });
    const ok = check({ threshold: 2, extra: 1 }, chained, [{
      op: 'insert', label: 'Insertar: 24', params: { value: 24, threshold: 2, size: 7, extra: 1 }, before: table({ 1: [10], 0: [-3] }, 3), after: chained
    }]);
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.value.config, { valueType: 'int', collision: 'chaining', threshold: 2, resizeTo: null });
    assert.deepEqual(ok.value.state.nodes, chained);
    assert.deepEqual(ok.value.history[0].params, { value: 24, threshold: 2, size: 7 });
    assert.deepEqual(check({ ...linear, threshold: 2 }, []).value.config, { valueType: 'int', collision: 'linear', threshold: 0.7, resizeTo: null });
    assert.equal(check({ resizeTo: 50 }, []).value.config.resizeTo, 50);
    assert.equal(check({ resizeTo: 101 }, []).value.config.resizeTo, null);

    // El sondeo pasa por lápidas y da la vuelta, pero no saltea vacías.
    assert.equal(check(linear, table({ 6: [6], 0: 'x', 1: [13] })).ok, true);
    assert.equal(check(linear, table({ 6: [6], 1: [13] })).ok, false);
    assert.equal(check(linear, chained).ok, false);
    assert.equal(check({}, table({ 3: [10], 4: [24] })).ok, false);
    assert.equal(check({}, table({ 0: 'x' })).ok, false);
    assert.equal(check({}, table({ 3: [10, 10] })).ok, false);
    assert.equal(check({}, table({}, 2)).ok, false);
    assert.equal(check({}, table({}, 101)).ok, false);
    assert.equal(check({}, table({}, 100)).ok, true);
    assert.equal(check({}, [null]).ok, false);
    assert.equal(check({}, table({ 0: Array.from({ length: 31 }, (_, i) => i * 7) })).ok, false);
    assert.equal(check({ valueType: 'text' }, []).ok, false);
    assert.equal(check({}, [], [{ op: 'clear', label: 'Vaciar', before: table({ 1: [10] }), after: [] }]).ok, false);
  });

  test('grafo: listas de adyacencia coherentes con el tipo', () => {
    const vertex = (id, adj = [], extra = {}) => ({ id, value: id.toUpperCase(), x: 10, y: 20, adj, ...extra });
    const check = (config, nodes, history = []) => validateWorkspacePayload({
      name: 'Grafo', structure_type: 'graph', config: { valueType: 'text', ...config }, state: { nodes }, history
    });
    const pair = [vertex('a', [{ to: 'b', w: 4, extra: 1 }], { x: -120, y: -35 }), vertex('b', [{ to: 'a', w: 4 }], { x: 5000, y: 'x' })];
    const ok = check({ weighted: true, view: 'matrix' }, pair, [{
      op: 'addEdge', label: 'Agregar arista A – B (4)', params: { from: 'A', to: 'B', weight: 4, extra: 1 },
      before: [vertex('a'), vertex('b')], after: pair
    }]);
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.value.config, { valueType: 'text', directed: false, weighted: true, view: 'matrix' });
    // Las posiciones pueden ser negativas: el dibujo se extiende para todos lados.
    assert.deepEqual([ok.value.state.nodes[0].x, ok.value.state.nodes[0].y], [-120, -35]);
    assert.deepEqual(ok.value.state.nodes[1], { id: 'b', value: 'B', x: 2000, y: 0, adj: [{ to: 'a', w: 4 }] });
    assert.deepEqual(ok.value.history[0].params, { from: 'A', to: 'B', weight: 4 });
    assert.deepEqual(ok.value.history[0].after, ok.value.state.nodes);
    // Sin pesos, todas valen 1.
    assert.equal(check({}, pair).value.state.nodes[0].adj[0].w, 1);

    const oneWay = [vertex('a', [{ to: 'b', w: 1 }]), vertex('b')];
    assert.equal(check({ directed: true }, oneWay).ok, true);
    const invalid = [
      oneWay,
      [vertex('a', [{ to: 'z', w: 1 }])],
      [vertex('a', [{ to: 'a', w: 1 }])],
      [vertex('a'), vertex('a')],
      [vertex('a'), vertex('b', [], { value: 'A' })],
      [vertex('a', [], { value: 'LARGO' })],
      [vertex('a', null, { adj: 'x' })],
      [null],
      Array.from({ length: 16 }, (_, i) => vertex(`v${i}`, [], { value: String(i) }))
    ];
    for (const nodes of invalid) assert.equal(check({}, nodes).ok, false);
    const repeated = [vertex('a', [{ to: 'b', w: 1 }, { to: 'b', w: 1 }]), vertex('b')];
    assert.equal(check({ directed: true }, repeated).ok, false);
    assert.equal(check({ directed: true, weighted: true }, [vertex('a', [{ to: 'b', w: 1000 }]), vertex('b')]).ok, false);
    assert.equal(check({}, [], [{ op: 'clear', label: 'Vaciar', before: oneWay, after: [] }]).ok, false);
  });

  test('CRUD de workspaces y aislamiento entre usuarios', async () => {
    const payload = {
      name: 'TP1 Listas',
      structure_type: 'doubly_linked',
      config: { valueType: 'text', hasTail: true },
      state: { nodes: [{ id: 'n1', value: 'nodo1' }] },
      history: [{ op: 'append', label: 'Insertar al final: nodo1', params: { value: 'nodo1' }, before: [], after: [{ id: 'n1', value: 'nodo1' }] }]
    };

    const created = await call('POST', '/api/workspaces', { body: payload });
    assert.equal(created.status, 201);
    const id = created.data.workspace.id;

    const list1 = await call('GET', '/api/workspaces');
    assert.equal(list1.status, 200);
    assert.equal(list1.data.workspaces.length, 1);
    assert.equal(list1.data.workspaces[0].node_count, 1);
    assert.equal(list1.data.workspaces[0].op_count, 1);

    // Otro usuario no puede ver, editar ni borrar este workspace.
    const otherUser = { id: 99, username: 'otro', role: 'student' };
    assert.equal((await call('GET', '/api/workspaces', { user: otherUser })).data.workspaces.length, 0);
    assert.equal((await call('GET', `/api/workspaces/${id}`, { user: otherUser })).status, 404);
    assert.equal((await call('PUT', `/api/workspaces/${id}`, { user: otherUser, body: payload })).status, 404);
    assert.equal((await call('DELETE', `/api/workspaces/${id}`, { user: otherUser })).status, 404);

    // El dueño puede actualizar y borrar.
    const updated = await call('PUT', `/api/workspaces/${id}`, {
      body: { ...payload, name: 'TP1 Actualizado', config: { valueType: 'text', hasTail: false } }
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.data.workspace.name, 'TP1 Actualizado');
    assert.equal(updated.data.workspace.config.hasTail, false);

    assert.equal((await call('DELETE', `/api/workspaces/${id}`)).status, 200);
    assert.equal((await call('GET', `/api/workspaces/${id}`)).status, 404);
  });

  test('restauración automática solo para invitados con lista vacía', async () => {
    const guestUser = { id: 77, username: 'guest_abc', role: 'guest' };
    const studentUser = { id: 42, username: 'estudiante1', role: 'student' };

    assert.equal((await call('POST', '/api/workspaces/restore', { user: studentUser, body: { workspaces: [] } })).status, 403);

    const restored = await call('POST', '/api/workspaces/restore', {
      user: guestUser,
      body: {
        workspaces: [{
          name: 'Sesión previa',
          structure_type: 'circular_singly_linked',
          config: { valueType: 'int', hasTail: true },
          state: { nodes: [{ id: 'a', value: 10 }] },
          history: []
        }]
      }
    });
    assert.equal(restored.status, 200);
    assert.equal(restored.data.restored, 1);

    // Segunda restauración cuando ya tiene archivos no duplica.
    const second = await call('POST', '/api/workspaces/restore', {
      user: guestUser,
      body: {
        workspaces: [{
          name: 'Otra',
          structure_type: 'singly_linked',
          config: { valueType: 'int', hasTail: false },
          state: { nodes: [] },
          history: []
        }]
      }
    });
    assert.equal(second.status, 200);
    assert.equal(second.data.restored, 0);
    assert.equal(second.data.workspaces.length, 1);
  });

  test('/version muestra detalles de base solo a system/admin', async () => {
    const student = await call('GET', '/version');
    assert.equal(student.status, 200);
    assert.equal(student.data.databases, undefined);

    const sys = await call('GET', '/version', { user: { role: 'system' } });
    assert.equal(sys.status, 200);
    assert.equal(sys.data.databases[0].ok, true);
    assert.equal(sys.data.databases[0].engine, 'PostgreSQL');
    assert.equal(sys.data.databases[0].version, '16.6');
  });
});
