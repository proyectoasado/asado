// Historial de consultas. Con cuenta se guarda en el servidor (D15); como
// invitado, en este navegador, con la misma clave y formato que el upstream
// ({ sql, platform, database, success, ts }, 25 entradas, sin duplicados).
import { ref } from 'vue';
import { pamperoApi } from './api';

const HISTORY_KEY = 'websql_query_history';
const HISTORY_MAX = 25;

function loadLocal() {
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function useHistory(isGuest) {
  const history = ref([]);
  const error = ref('');

  async function load() {
    error.value = '';
    if (isGuest()) {
      history.value = loadLocal();
      return;
    }
    try {
      history.value = (await pamperoApi.get('/api/history')).history || [];
    } catch (err) {
      error.value = err.message;
    }
  }

  async function save(sql, platform, success, database) {
    const trimmed = String(sql || '').trim();
    if (!trimmed) return;
    if (isGuest()) {
      let items = loadLocal().filter((item) => !(item.sql === trimmed && item.platform === platform
        && item.database === database));
      items.unshift({ sql: trimmed, platform, database, success, ts: Date.now() });
      items = items.slice(0, HISTORY_MAX);
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(items));
      } catch {
        // localStorage lleno o deshabilitado: el historial es opcional
      }
      history.value = items;
      return;
    }
    try {
      history.value = (await pamperoApi.post('/api/history', { sql: trimmed, platform, database, success })).history || [];
    } catch (err) {
      error.value = err.message;
    }
  }

  async function clear() {
    if (isGuest()) {
      localStorage.removeItem(HISTORY_KEY);
      history.value = [];
      return;
    }
    try {
      history.value = (await pamperoApi.delete('/api/history')).history || [];
    } catch (err) {
      error.value = err.message;
    }
  }

  return { history, error, load, save, clear };
}
