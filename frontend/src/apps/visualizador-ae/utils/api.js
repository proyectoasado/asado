// Cliente de la API de Visualizador Algoritmos y Estructuras a través del
// gateway de asado (/api/apps/visualizador-ae/...).

const BASE = '/api/apps/visualizador-ae';

export class VisualizerApiError extends Error {
  constructor(status, data) {
    super((data && data.error) || `Error HTTP ${status}`);
    this.status = status;
    this.data = data || {};
  }
}

async function request(method, path, body) {
  const options = {
    method,
    credentials: 'include',
    headers: { Accept: 'application/json' }
  };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(BASE + path, options);
  } catch {
    throw new VisualizerApiError(0, {
      error: 'No hay conexión con el servidor. Revisá tu conexión y volvé a intentar.'
    });
  }
  let data = {};
  try {
    data = await response.json();
  } catch {
    data = {};
  }
  if (!response.ok) throw new VisualizerApiError(response.status, data);
  return data;
}

export const visualizerApi = {
  get: (path) => request('GET', path),
  post: (path, body) => request('POST', path, body ?? {}),
  put: (path, body) => request('PUT', path, body ?? {}),
  delete: (path) => request('DELETE', path)
};
