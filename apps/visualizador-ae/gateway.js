'use strict';

// Verificación de la identidad que firma el gateway de asado (contrato 1,
// docs/GATEWAY_APPS.md). Es el mismo algoritmo que
// api/backend/platform/gateway.py: si cambia uno, cambia el otro.

const crypto = require('crypto');

const CONTRACT = '1';
const MAX_SKEW_SECONDS = 60;

function canonical({ method, path, timestamp, requestId, userId, username, role, guest, body }) {
  return [
    CONTRACT,
    String(method).toUpperCase(),
    path,
    timestamp,
    requestId,
    userId,
    username,
    role,
    guest,
    crypto.createHash('sha256').update(body || Buffer.alloc(0)).digest('hex')
  ].join('\n');
}

function sign(secret, fields) {
  return 'v1=' + crypto.createHmac('sha256', secret).update(canonical(fields), 'utf8').digest('hex');
}

// Devuelve la identidad si la petición viene firmada por el gateway, o null.
function verify(secret, { method, path, headers, body, now = Date.now() / 1000 }) {
  if (!secret) return null;
  const get = (name) => {
    const value = headers[name.toLowerCase()];
    return typeof value === 'string' ? value : '';
  };
  if (get('X-Asado-Contract') !== CONTRACT) return null;
  const timestamp = get('X-Asado-Timestamp');
  if (!/^\d+$/.test(timestamp) || Math.abs(now - Number(timestamp)) > MAX_SKEW_SECONDS) return null;
  const fields = {
    method,
    path,
    timestamp,
    requestId: get('X-Asado-Request-Id'),
    userId: get('X-Asado-User-Id'),
    username: get('X-Asado-User'),
    role: get('X-Asado-Role'),
    guest: get('X-Asado-Guest'),
    body
  };
  const expected = Buffer.from(sign(secret, fields));
  const received = Buffer.from(get('X-Asado-Signature'));
  if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) return null;
  return {
    userId: fields.userId ? Number(fields.userId) : null,
    username: fields.username,
    role: fields.role,
    guest: fields.guest === '1',
    requestId: fields.requestId
  };
}

module.exports = { CONTRACT, canonical, sign, verify };
