'use strict';

// Healthcheck del contenedor: GET /health firmado como lo haría el gateway.
const gateway = require('./gateway');

const secret = process.env.APP_GATEWAY_SECRET || '';
const timestamp = String(Math.floor(Date.now() / 1000));
const fields = {
  method: 'GET', path: '/health', timestamp, requestId: 'healthcheck',
  userId: '', username: '', role: 'system', guest: '0', body: Buffer.alloc(0)
};
fetch(`http://127.0.0.1:${process.env.PORT || 3000}/health`, {
  headers: {
    'X-Asado-Contract': '1', 'X-Asado-Request-Id': 'healthcheck', 'X-Asado-Timestamp': timestamp,
    'X-Asado-User-Id': '', 'X-Asado-User': '', 'X-Asado-Role': 'system', 'X-Asado-Guest': '0',
    'X-Asado-Signature': gateway.sign(secret, fields)
  }
}).then((res) => process.exit(res.ok ? 0 : 1)).catch(() => process.exit(1));
