// Utilidades del historial de operaciones (orden y fecha). Sin Vue ni DOM.

export const HISTORY_ORDERS = ['desc', 'asc'];

/**
 * Entradas del historial para mostrar, con su número original (1 = la más
 * antigua) y ordenadas por fecha. Las entradas sin fecha (archivos viejos o
 * importados) conservan su posición relativa: se ordenan por número.
 * @param {Array} history historial en orden cronológico (como se guarda)
 * @param {'asc'|'desc'} order
 */
export function orderedHistory(history, order = 'desc') {
  const rows = (history || []).map((entry, index) => ({
    entry,
    index,
    ts: Number.isFinite(Number(entry?.ts)) && Number(entry.ts) > 0 ? Number(entry.ts) : null
  }));
  rows.sort((a, b) => {
    const byTime = a.ts !== null && b.ts !== null ? a.ts - b.ts : 0;
    return byTime || a.index - b.index;
  });
  return order === 'asc' ? rows : rows.reverse();
}

const FORMATTER = new Intl.DateTimeFormat('es-AR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false
});

/** "13/12/2026 14:05:32" en la hora local, o "" si no hay fecha. */
export function formatTimestamp(ts) {
  if (ts === null || ts === undefined || !Number.isFinite(Number(ts))) return '';
  return FORMATTER.format(new Date(Number(ts))).replace(',', '');
}
