'use strict';

// Pruebas del servidor de asado para Pampero SQL: firma del gateway, rutas
// permitidas y reglas del historial (node --test).

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const gateway = require('../gateway');
const { createApp, isAllowed } = require('../server');

const SECRET = 'secreto-de-prueba';

// App de reemplazo del upstream: devuelve lo que recibió.
function fakeUpstream() {
  const app = express();
  app.use(express.json());
  app.all('*', (req, res) => res.json({ path: req.path, body: req.body, asado: req.asado }));
  return app;
}

function signedHeaders({ method, path, body = '', user = { id: 42, username: 'estudiante1', role: 'student' }, now }) {
  const timestamp = String(Math.floor(now ?? Date.now() / 1000));
  const fields = {
    method,
    path,
    timestamp,
    requestId: 'req-1',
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

let server;
let baseUrl;

async function call(method, path, { body, user, headers, now, sign = true } = {}) {
  const text = body === undefined ? '' : JSON.stringify(body);
  const all = { 'Content-Type': 'application/json', ...(sign ? signedHeaders({ method, path, body: text, user, now }) : {}), ...headers };
  const res = await fetch(baseUrl + path, { method, headers: all, body: text || undefined });
  return { status: res.status, data: await res.json() };
}

describe('servidor de asado para Pampero SQL', () => {
  before(async () => {
    server = createApp({ secret: SECRET, upstream: fakeUpstream() }).listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => server.close());

  test('misma firma que la implementación de Python (api/backend/platform/gateway.py)', () => {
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
    assert.equal((await call('GET', '/api/settings', { sign: false })).status, 401);
    const forged = { 'X-Asado-Role': 'admin' };
    assert.equal((await call('GET', '/api/settings', { headers: forged })).status, 401);
    assert.equal((await call('GET', '/api/settings', { now: Date.now() / 1000 - 120 })).status, 401);
    const headers = signedHeaders({ method: 'POST', path: '/api/query', body: '{"query":"SELECT 1"}' });
    const res = await fetch(baseUrl + '/api/query', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: '{"query":"DROP TABLE x"}'
    });
    assert.equal(res.status, 401);
  });

  test('las rutas permitidas llegan al upstream con el cuerpo y la identidad', async () => {
    const { status, data } = await call('POST', '/api/query', { body: { platform: 'postgresql', query: 'SELECT 1' } });
    assert.equal(status, 200);
    assert.deepEqual(data.body, { platform: 'postgresql', query: 'SELECT 1' });
    assert.equal(data.asado.username, 'estudiante1');
    assert.equal(data.asado.userId, 42);
    assert.equal(data.asado.guest, false);
    assert.equal((await call('GET', '/api/schema?platform=postgresql&database=pampero')).status, 200);
    assert.equal((await call('POST', '/api/exercises/bbdd1-u4/3/check', { body: {} })).status, 200);
  });

  test('la interfaz original, el panel y las estadísticas no se sirven', async () => {
    for (const path of ['/', '/index.html', '/admin.html', '/app.js', '/api/stats', '/vendor/monaco/vs/loader.js']) {
      assert.equal((await call('GET', path)).status, 404, path);
    }
    assert.equal((await call('DELETE', '/api/query')).status, 404);
    assert.equal(isAllowed('GET', '/api/exercises'), true);
    assert.equal(isAllowed('GET', '/api/exercises/x/1/check'), false);
  });

  test('versión y contrato', async () => {
    const { status, data } = await call('GET', '/version', { user: {} });
    assert.equal(status, 200);
    assert.equal(data.contract, '1');
    assert.match(data.upstream, /^websql@[0-9a-f]{7}$/);
  });

  test('historial: los invitados lo guardan en el navegador; sin base, 503', async () => {
    const guest = await call('GET', '/api/history', { user: { id: 7, username: 'guest_x', role: 'guest' } });
    assert.equal(guest.status, 403);
    assert.equal((await call('GET', '/api/history')).status, 503);
  });
});

describe('bases de práctica: lo que se muestra a cada uno', () => {
  const path = require('path');
  const { createEngines } = require('../engines');
  let srv;
  let url;

  // Upstream que responde /api/settings como el original (con servidor y usuario).
  function settingsUpstream() {
    const app = express();
    app.get('/api/settings', (_req, res) => res.json({
      readOnlyMode: true,
      sqlServerDiagnosticsEnabled: false,
      queryTimeoutMs: 15000,
      maxResultRows: 500,
      defaultDatabase: 'pampero',
      databases: { pampero: ['postgresql'] },
      connections: { 'postgresql:pampero': { host: 'sqllab-pg', database: 'pampero', user: 'pampero_lector' } }
    }));
    return app;
  }

  before(async () => {
    const engines = createEngines({
      upstreamDir: path.join(__dirname, '..', '..', 'api'),
      env: {
        DATABASES_CONFIG: path.join(__dirname, '..', 'databases.json'),
        POSTGRES_HOST: 'sqllab-pg', POSTGRES_USER: 'pampero_lector', POSTGRES_PASSWORD: 'secreta'
      },
      queryVersion: async () => '16.6'
    });
    srv = createApp({ secret: SECRET, upstream: settingsUpstream(), engines }).listen(0);
    await new Promise((resolve) => srv.once('listening', resolve));
    url = `http://127.0.0.1:${srv.address().port}`;
  });
  after(() => srv.close());

  async function get(p, user) {
    const res = await fetch(url + p, { headers: signedHeaders({ method: 'GET', path: p, user }) });
    return { status: res.status, data: await res.json() };
  }

  test('/api/settings: motor y versión, sin servidor ni usuario', async () => {
    const { status, data } = await get('/api/settings');
    assert.equal(status, 200);
    assert.deepEqual(data.connections, { 'postgresql:pampero': { engine: 'PostgreSQL', version: '16.6' } });
    const text = JSON.stringify(data);
    assert.ok(!text.includes('sqllab-pg') && !text.includes('pampero_lector') && !text.includes('secreta'), text);
  });

  test('/version: el detalle de las bases solo para el sistema y la administración', async () => {
    const student = await get('/version');
    assert.equal(student.data.databases, undefined);
    for (const role of ['system', 'admin']) {
      const { data } = await get('/version', role === 'system' ? { role: 'system' } : { id: 1, username: 'admin', role: 'admin' });
      assert.equal(data.databases.length, 1);
      const [db] = data.databases;
      assert.equal(db.name, 'pampero');
      assert.equal(db.version, '16.6');
      assert.equal(db.host, 'sqllab-pg');
      assert.equal(db.user, 'pampero_lector');
      assert.ok(!JSON.stringify(data).includes('secreta'));
    }
  });
});
