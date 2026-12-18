// Cliente HTTP para la API de C23 IDE
import { useSystemStore } from '@/shared/stores/system';

// 503 con overloaded = la API está sobrecargada; 502/504 (de Nginx) = la API
// no responde. En ambos casos se muestra el aviso general.
function notifySystemState(status, data) {
  try {
    if (status === 503 && data && data.overloaded) {
      useSystemStore().show('overloaded', data.error);
    } else if (status === 502 || status === 504 || (status === 503 && !(data && data.error))) {
      useSystemStore().show('unavailable', 'Esperá unos segundos y volvé a intentar. Si sigue igual, avisale al administrador.');
    }
  } catch {
    // Sin Pinia activo (no debería pasar) no se muestra el aviso.
  }
}

export class ApiError extends Error {
  constructor(status, message, data = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function apiRequest(endpoint, options = {}) {
  const url = endpoint.startsWith('/') ? endpoint : `/api/${endpoint}`;
  
  const headers = {
    'Accept': 'application/json',
    ...(options.headers || {})
  };

  if (options.body && !(options.body instanceof FormData) && typeof options.body === 'object') {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(options.body);
  }

  const response = await fetch(url, {
    credentials: 'include',
    ...options,
    headers
  });

  let data;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      data = await response.json();
    } catch {
      data = {};
    }
  } else {
    data = await response.text();
  }

  if (!response.ok) {
    notifySystemState(response.status, data);
    const errorMsg = (data && data.error) ? data.error : (typeof data === 'string' && data ? data : `Error HTTP ${response.status}`);
    throw new ApiError(response.status, errorMsg, data);
  }

  return data;
}

export const api = {
  get: (endpoint, options) => apiRequest(endpoint, { ...options, method: 'GET' }),
  post: (endpoint, body, options) => apiRequest(endpoint, { ...options, method: 'POST', body }),
  put: (endpoint, body, options) => apiRequest(endpoint, { ...options, method: 'PUT', body }),
  patch: (endpoint, body, options) => apiRequest(endpoint, { ...options, method: 'PATCH', body }),
  delete: (endpoint, body, options) => apiRequest(endpoint, { ...options, method: 'DELETE', body })
};
