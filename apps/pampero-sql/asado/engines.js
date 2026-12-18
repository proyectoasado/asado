'use strict';

// Bases de práctica y versión de su motor.
//
// - publicSettings(): lo que ve cualquiera en /api/settings. El upstream
//   informa servidor, base y usuario de cada conexión; asado no los muestra
//   (son datos internos de la instalación): de cada conexión quedan el motor
//   y su versión.
// - databases(): el detalle para la administración (estado del sistema),
//   con servidor, base física y usuario, nunca la contraseña.

const path = require('path');
const { Client } = require('pg');

const ENGINE_LABELS = { postgresql: 'PostgreSQL', mysql: 'MySQL', sqlserver: 'SQL Server' };
const CACHE_OK_MS = 10 * 60 * 1000;
const CACHE_ERROR_MS = 60 * 1000;

function upstreamLib(upstreamDir) {
  return require(path.join(upstreamDir, 'lib', 'databases.js'));
}

// Consulta la versión del servidor con una conexión corta (solo PostgreSQL,
// el único motor que usa asado; para otros, sin versión).
async function queryServerVersion(platform, connection) {
  if (platform !== 'postgresql') return null;
  const client = new Client({
    host: connection.host,
    port: Number(connection.port) || 5432,
    user: connection.user,
    password: connection.password,
    database: connection.database,
    ssl: connection.ssl === false || connection.ssl === 'false' ? false : { rejectUnauthorized: false },
    connectionTimeoutMillis: 3000
  });
  await client.connect();
  try {
    const { rows } = await client.query('SHOW server_version');
    // "16.6 (Debian 16.6-1.pgdg120+1)" -> "16.6"
    return String(rows[0].server_version || '').split(' ')[0] || null;
  } finally {
    await client.end().catch(() => null);
  }
}

function createEngines({ upstreamDir, env = process.env, queryVersion = queryServerVersion } = {}) {
  const cache = new Map();

  // Conexiones configuradas: "plataforma:base" -> datos de conexión.
  function connections() {
    const lib = upstreamLib(upstreamDir);
    const config = lib.loadDatabaseConfig(env.DATABASES_CONFIG);
    const result = [];
    for (const [key, platforms] of Object.entries(lib.platformsByDatabase(config))) {
      for (const platform of platforms) {
        let connection = null;
        let error = '';
        try {
          connection = lib.resolveConnection(config, platform, key, env, { includePassword: true });
        } catch (err) {
          error = err.message;
        }
        result.push({ key, platform, connection, error });
      }
    }
    return result;
  }

  async function version(platform, key, connection) {
    const id = `${platform}:${key}`;
    const cached = cache.get(id);
    if (cached && cached.until > Date.now()) return cached.value;
    let value;
    try {
      value = { version: await queryVersion(platform, connection), error: '' };
    } catch (err) {
      value = { version: null, error: err.message };
    }
    cache.set(id, { value, until: Date.now() + (value.error ? CACHE_ERROR_MS : CACHE_OK_MS) });
    return value;
  }

  async function databases() {
    return Promise.all(connections().map(async ({ key, platform, connection, error }) => {
      const info = connection ? await version(platform, key, connection) : { version: null, error };
      return {
        name: key,
        platform,
        engine: ENGINE_LABELS[platform] || platform,
        version: info.version,
        ok: Boolean(connection) && !info.error,
        error: info.error,
        host: connection ? connection.host : null,
        database: connection ? connection.database : null,
        user: connection ? connection.user : null
      };
    }));
  }

  // /api/settings del upstream, sin servidor ni usuario.
  async function publicSettings(data) {
    const detail = await databases();
    const connectionsOut = {};
    for (const db of detail) {
      connectionsOut[`${db.platform}:${db.name}`] = db.ok
        ? { engine: db.engine, version: db.version }
        : { engine: db.engine, version: null, error: 'Base no disponible.' };
    }
    return {
      readOnlyMode: data.readOnlyMode,
      queryTimeoutMs: data.queryTimeoutMs,
      maxResultRows: data.maxResultRows,
      defaultDatabase: data.defaultDatabase,
      databases: data.databases,
      connections: connectionsOut
    };
  }

  return { databases, publicSettings };
}

module.exports = { createEngines, queryServerVersion, ENGINE_LABELS };
