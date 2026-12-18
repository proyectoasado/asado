'use strict';

// Servidor de Visualizador Algoritmos y Estructuras detrás del gateway de
// asado (docs/GATEWAY_APPS.md).

const express = require('express');
const { Pool } = require('pg');

const gateway = require('./gateway');
const { createWorkspacesRouter } = require('./workspaces');
const versionInfo = require('./version.json');

const DETAIL_ROLES = new Set(['system', 'admin']);

function parseDbMeta(dbUrl) {
  if (!dbUrl) return { host: '', database: '', user: '' };
  try {
    const parsed = new URL(dbUrl);
    return {
      host: parsed.hostname || '',
      database: (parsed.pathname || '').replace(/^\//, ''),
      user: decodeURIComponent(parsed.username || '')
    };
  } catch {
    return { host: '', database: '', user: '' };
  }
}

function createApp({
  secret = process.env.APP_GATEWAY_SECRET || '',
  pool = null,
  dbUrl = process.env.VISUALIZADOR_AE_APP_DATABASE_URL || ''
} = {}) {
  const app = express();
  app.disable('x-powered-by');

  app.use(express.raw({ type: () => true, limit: '2mb' }));

  app.use((req, res, next) => {
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const identity = gateway.verify(secret, {
      method: req.method,
      path: req.originalUrl,
      headers: req.headers,
      body
    });
    if (!identity) {
      return res.status(401).json({ error: 'Petición sin la firma del gateway de asado.' });
    }
    req.asado = identity;
    if (body.length && String(req.headers['content-type'] || '').includes('application/json')) {
      try {
        req.body = JSON.parse(body.toString('utf8'));
      } catch {
        return res.status(400).json({ error: 'JSON inválido.' });
      }
    } else {
      req.body = {};
    }
    return next();
  });

  app.get('/health', async (_req, res) => {
    if (!pool) return res.json({ ok: true });
    try {
      await pool.query('SELECT 1');
      return res.json({ ok: true });
    } catch {
      return res.status(503).json({ ok: false, error: 'Base de datos no disponible.' });
    }
  });

  app.get('/version', async (req, res) => {
    if (!DETAIL_ROLES.has(req.asado.role) || !pool) {
      return res.json(versionInfo);
    }
    const meta = parseDbMeta(dbUrl);
    const dbStatus = {
      name: meta.database || 'visualizador_ae_app',
      engine: 'PostgreSQL',
      version: '',
      ok: false,
      error: '',
      host: meta.host,
      database: meta.database,
      user: meta.user
    };
    try {
      const { rows } = await pool.query('SHOW server_version');
      dbStatus.version = String(rows[0]?.server_version || '').split(' ')[0];
      dbStatus.ok = true;
    } catch (error) {
      dbStatus.error = error.message;
    }
    return res.json({ ...versionInfo, databases: [dbStatus] });
  });

  app.use('/api/workspaces', createWorkspacesRouter(pool));

  app.use((_req, res) => res.status(404).json({ error: 'Ruta inexistente.' }));

  // eslint-disable-next-line no-unused-vars
  app.use((error, _req, res, _next) => {
    console.error(`[visualizador-ae] ${error.message}`);
    res.status(500).json({ error: 'Error interno de Visualizador Algoritmos y Estructuras.' });
  });

  return app;
}

if (require.main === module) {
  if (!process.env.APP_GATEWAY_SECRET) {
    console.error('Falta APP_GATEWAY_SECRET: sin él no se acepta ninguna petición.');
    process.exit(1);
  }
  const dbUrl = process.env.VISUALIZADOR_AE_APP_DATABASE_URL || '';
  const pool = dbUrl ? new Pool({ connectionString: dbUrl, max: 10 }) : null;
  if (!pool) {
    console.warn('Sin VISUALIZADOR_AE_APP_DATABASE_URL: la persistencia no está disponible.');
  }
  const port = Number(process.env.PORT || 3000);
  const server = createApp({ pool, dbUrl }).listen(port, () => {
    console.log(`Visualizador Algoritmos y Estructuras ${versionInfo.version} escuchando en el puerto ${port}`);
  });
  ['SIGTERM', 'SIGINT'].forEach((signal) => {
    process.on(signal, async () => {
      server.close();
      if (pool) await pool.end().catch(() => null);
      process.exit(0);
    });
  });
}

module.exports = { createApp };
