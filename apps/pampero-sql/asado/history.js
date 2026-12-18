'use strict';

// Historial de consultas de cada cuenta (D15): mismo formato que el
// historial del navegador del upstream ({ sql, platform, database, success,
// ts }), las mismas 25 entradas y sin duplicados. Se guarda en la base propia
// de la app (pampero_sql_app); los invitados lo conservan en el navegador.

const express = require('express');

const HISTORY_MAX = 25;
const SQL_MAX_LENGTH = 20000;

function createHistoryRouter(pool) {
  const router = express.Router();

  router.use((req, res, next) => {
    if (req.asado.guest || !req.asado.userId) {
      return res.status(403).json({ error: 'Como invitado, el historial se guarda solo en este navegador.' });
    }
    if (!pool) {
      return res.status(503).json({ error: 'El historial no está disponible en este momento.' });
    }
    return next();
  });

  async function list(userId) {
    const { rows } = await pool.query(
      'SELECT sql, platform, database, success, created_at FROM query_history '
        + 'WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2',
      [userId, HISTORY_MAX]
    );
    return rows.map((row) => ({
      sql: row.sql,
      platform: row.platform,
      database: row.database,
      success: row.success,
      ts: row.created_at.getTime()
    }));
  }

  router.get('/', async (req, res, next) => {
    try {
      res.json({ history: await list(req.asado.userId) });
    } catch (error) {
      next(error);
    }
  });

  router.post('/', async (req, res, next) => {
    const { sql, platform, database, success } = req.body || {};
    const trimmed = typeof sql === 'string' ? sql.trim() : '';
    if (!trimmed || trimmed.length > SQL_MAX_LENGTH
        || typeof platform !== 'string' || platform.length > 16
        || typeof database !== 'string' || database.length > 64) {
      return res.status(400).json({ error: 'Entrada de historial inválida.' });
    }
    const userId = req.asado.userId;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Sin duplicados: la misma consulta, plataforma y base sube al principio.
      await client.query(
        'DELETE FROM query_history WHERE user_id = $1 AND sql = $2 AND platform = $3 AND database = $4',
        [userId, trimmed, platform, database]
      );
      await client.query(
        'INSERT INTO query_history (user_id, sql, platform, database, success) VALUES ($1, $2, $3, $4, $5)',
        [userId, trimmed, platform, database, success === true]
      );
      await client.query(
        'DELETE FROM query_history WHERE user_id = $1 AND id NOT IN ('
          + 'SELECT id FROM query_history WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2)',
        [userId, HISTORY_MAX]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => null);
      return next(error);
    } finally {
      client.release();
    }
    try {
      return res.json({ history: await list(userId) });
    } catch (error) {
      return next(error);
    }
  });

  router.delete('/', async (req, res, next) => {
    try {
      await pool.query('DELETE FROM query_history WHERE user_id = $1', [req.asado.userId]);
      res.json({ history: [] });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = { createHistoryRouter, HISTORY_MAX };
