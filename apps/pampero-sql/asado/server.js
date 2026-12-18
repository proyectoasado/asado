'use strict';

// Servidor de Pampero SQL dentro de asado. Monta la app del upstream (websql,
// de Jorge Insfran) sin cambiarla, detrás de:
//
// - la verificación de la identidad firmada por el gateway de asado: todo lo
//   que no venga firmado se rechaza (docs/GATEWAY_APPS.md);
// - una lista de rutas permitidas: no se sirven la interfaz original
//   (public/), el panel admin.html ni /api/stats (el frontend y la
//   administración son de asado);
// - GET /version y el historial de cada cuenta (/api/history);
// - /api/settings sin servidor ni usuario de las bases (engines.js).

const path = require('path');
const express = require('express');
const { Pool } = require('pg');

const gateway = require('./gateway');
const { createHistoryRouter } = require('./history');
const { createEngines } = require('./engines');
const versionInfo = require('./version.json');

// La configuración de bases es la de asado (solo PostgreSQL, D6), salvo que
// se indique otra. Se fija antes de cargar el upstream, que la lee al importar.
process.env.DATABASES_CONFIG = process.env.DATABASES_CONFIG || path.join(__dirname, 'databases.json');
// Registro de consultas del upstream (IP y texto de cada consulta) apagado
// hasta decidir qué se guarda y quién lo ve (P8).
process.env.QUERY_STATS_LOG_PATH = process.env.QUERY_STATS_LOG_PATH || '/dev/null';

const UPSTREAM_DIR = process.env.PAMPERO_UPSTREAM_DIR || path.join(__dirname, '..', 'api');

// Rutas del upstream que se exponen (método y expresión de la ruta).
const ALLOWED_UPSTREAM_ROUTES = [
  ['GET', /^\/health$/],
  ['GET', /^\/api\/settings$/],
  ['GET', /^\/api\/schema$/],
  ['GET', /^\/api\/exercises$/],
  ['POST', /^\/api\/query$/],
  ['POST', /^\/api\/exercises\/[^/]+\/[^/]+\/check$/]
];

function isAllowed(method, urlPath) {
  return ALLOWED_UPSTREAM_ROUTES.some(([m, re]) => m === method && re.test(urlPath));
}

// Quiénes ven el detalle de las bases (servidor, base física y usuario): el
// estado del sistema de asado y la administración.
const DETAIL_ROLES = new Set(['system', 'admin']);

function createApp({
  secret = process.env.APP_GATEWAY_SECRET || '', historyPool = null, upstream = null, engines = null
} = {}) {
  const upstreamApp = upstream || require(path.join(UPSTREAM_DIR, 'server.js')).app;
  const app = express();
  app.disable('x-powered-by');

  // Cuerpo crudo: la firma incluye su SHA-256. Después se interpreta el JSON
  // acá (el express.json del upstream ve req._body y no lo vuelve a leer).
  app.use(express.raw({ type: () => true, limit: '1mb' }));

  app.use((req, res, next) => {
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const identity = gateway.verify(secret, { method: req.method, path: req.originalUrl, headers: req.headers, body });
    if (!identity) {
      return res.status(401).json({ error: 'Petición sin la firma del gateway de asado.' });
    }
    req.asado = identity;
    if (body.length && String(req.headers['content-type'] || '').includes('application/json')) {
      try {
        req.body = JSON.parse(body.toString('utf8'));
      } catch (_error) {
        return res.status(400).json({ error: 'JSON inválido.' });
      }
    } else {
      req.body = {};
    }
    return next();
  });

  app.get('/version', async (req, res, next) => {
    if (!engines || !DETAIL_ROLES.has(req.asado.role)) return res.json(versionInfo);
    try {
      return res.json({ ...versionInfo, databases: await engines.databases() });
    } catch (error) {
      return next(error);
    }
  });

  // La respuesta del upstream se filtra antes de enviarla.
  app.get('/api/settings', (_req, res, next) => {
    if (!engines) return next();
    const send = res.json.bind(res);
    res.json = (data) => {
      engines.publicSettings(data).then((out) => send(out), (error) => next(error));
      return res;
    };
    return next();
  });
  app.use('/api/history', createHistoryRouter(historyPool));

  app.use((req, res, next) => {
    if (!isAllowed(req.method, req.path)) {
      return res.status(404).json({ error: 'Ruta inexistente.' });
    }
    return next();
  });
  app.use(upstreamApp);

  // eslint-disable-next-line no-unused-vars
  app.use((error, _req, res, _next) => {
    console.error(`[pampero-sql] ${error.message}`);
    res.status(500).json({ error: 'Error interno de Pampero SQL.' });
  });
  return app;
}

if (require.main === module) {
  if (!process.env.APP_GATEWAY_SECRET) {
    console.error('Falta APP_GATEWAY_SECRET: sin él no se acepta ninguna petición.');
    process.exit(1);
  }
  const historyPool = process.env.PAMPERO_SQL_APP_DATABASE_URL
    ? new Pool({ connectionString: process.env.PAMPERO_SQL_APP_DATABASE_URL, max: 5 })
    : null;
  if (!historyPool) console.warn('Sin PAMPERO_SQL_APP_DATABASE_URL: el historial de las cuentas no está disponible.');
  const upstreamModule = require(path.join(UPSTREAM_DIR, 'server.js'));
  const port = Number(process.env.PORT || 3000);
  const engines = createEngines({ upstreamDir: UPSTREAM_DIR });
  createApp({ historyPool, upstream: upstreamModule.app, engines }).listen(port, () => {
    console.log(`Pampero SQL ${versionInfo.version} (${versionInfo.upstream}) escuchando en el puerto ${port}`);
  });
  ['SIGTERM', 'SIGINT'].forEach((signal) => {
    process.on(signal, async () => {
      await upstreamModule.closePools().catch(() => null);
      if (historyPool) await historyPool.end().catch(() => null);
      process.exit(0);
    });
  });
}

module.exports = { createApp, isAllowed, ALLOWED_UPSTREAM_ROUTES };
