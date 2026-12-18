// Cliente de la API de Pampero SQL, a través del gateway de asado
// (/api/apps/pampero-sql/...). No usa el aviso general de "la API no
// responde": acá un 504 es, casi siempre, una consulta que superó el tiempo
// máximo, y se muestra como error de la consulta.

import { useGuestStore } from '@/apps/ide/stores/guest';

const BASE = '/api/apps/pampero-sql';

export class PamperoError extends Error {
  constructor(status, data) {
    super((data && data.error) || `Error HTTP ${status}`);
    this.status = status;
    this.hint = data && data.hint;
    this.data = data || {};
  }
}

async function request(method, path, body) {
  // El dispositivo (el mismo identificador del navegador que usan los
  // invitados) queda en el registro de actividad del panel de la app.
  const headers = { Accept: 'application/json', 'X-Device-Id': useGuestStore().initDevice() };
  const options = { method, credentials: 'include', headers };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(BASE + path, options);
  } catch {
    throw new PamperoError(0, { error: 'No hay conexión con el servidor. Revisá tu conexión y volvé a intentar.' });
  }
  let data = {};
  try {
    data = await response.json();
  } catch {
    data = {};
  }
  if (!response.ok) throw new PamperoError(response.status, data);
  return data;
}

export const pamperoApi = {
  get: (path) => request('GET', path),
  post: (path, body) => request('POST', path, body ?? {}),
  delete: (path) => request('DELETE', path)
};
