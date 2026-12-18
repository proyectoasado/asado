<template>
  <section class="panel history-panel" aria-label="Historial de operaciones">
    <div class="history-head">
      <h3>Historial de operaciones ({{ history.length }})</h3>
      <div class="history-actions">
        <button
          type="button"
          class="btn btn-secondary btn-xs"
          :disabled="history.length < 2"
          :title="order === 'desc' ? 'Mostrar primero las más antiguas' : 'Mostrar primero las más recientes'"
          @click="toggleOrder"
        >
          {{ order === 'desc' ? '↓ Más recientes primero' : '↑ Más antiguas primero' }}
        </button>
        <button
          type="button"
          class="btn btn-secondary btn-xs"
          :disabled="!history.length"
          title="Deshacer última operación (Ctrl+Z)"
          @click="$emit('undo')"
        >
          ↶ Deshacer
        </button>
        <button
          type="button"
          class="btn btn-secondary btn-xs"
          :disabled="!canRedo"
          title="Rehacer operación"
          @click="$emit('redo')"
        >
          ↷ Rehacer
        </button>
        <button
          type="button"
          class="btn btn-secondary btn-xs"
          :disabled="!history.length"
          title="Reproducir paso a paso desde el inicio"
          @click="$emit('replay-all')"
        >
          ▶ Reproducir todo
        </button>
      </div>
    </div>

    <p v-if="!history.length" class="history-empty">
      Todavía no hay operaciones registradas. Cada cambio queda guardado acá.
    </p>
    <ol v-else class="history-list">
      <li v-for="row in rows" :key="row.entry.id || row.index" class="history-item">
        <span class="history-num">#{{ row.index + 1 }}</span>
        <time
          class="history-time"
          :datetime="row.ts ? new Date(row.ts).toISOString() : undefined"
        >{{ row.ts ? formatTimestamp(row.ts) : 'sin fecha' }}</time>
        <span class="history-label">{{ row.entry.label }}</span>
        <span class="history-count">{{ row.entry.after?.length ?? 0 }} {{ unit }}</span>
        <button
          type="button"
          class="btn btn-secondary btn-xs"
          title="Volver a animar esta operación"
          @click="$emit('replay-one', row.index)"
        >
          ▶
        </button>
      </li>
    </ol>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue';
import { HISTORY_ORDERS, formatTimestamp, orderedHistory } from '../utils/history';

const props = defineProps({
  history: { type: Array, default: () => [] },
  canRedo: { type: Boolean, default: false },
  // Cómo se llaman los elementos: nodos (listas) o elementos (arreglo).
  unit: { type: String, default: 'nodos' }
});

// El orden elegido se recuerda en este navegador.
const ORDER_KEY = 'visualizador-ae:orden-historial';

function readOrder() {
  try {
    const saved = localStorage.getItem(ORDER_KEY);
    return HISTORY_ORDERS.includes(saved) ? saved : 'desc';
  } catch {
    return 'desc';
  }
}

const order = ref(readOrder());
const rows = computed(() => orderedHistory(props.history, order.value));

function toggleOrder() {
  order.value = order.value === 'desc' ? 'asc' : 'desc';
  try {
    localStorage.setItem(ORDER_KEY, order.value);
  } catch {
    // Sin almacenamiento local: el orden vale solo para esta visita.
  }
}

defineEmits(['undo', 'redo', 'replay-one', 'replay-all']);
</script>

<style scoped>
.history-panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 14px;
  max-height: 195px;
  min-height: 110px;
}

.history-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.history-head h3 {
  font-size: 13px;
  font-weight: 700;
  color: var(--text-main);
}

.history-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.history-empty {
  font-size: 12.5px;
  color: var(--text-muted);
}

.history-list {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
  overflow-y: auto;
  flex: 1;
  min-height: 0;
}

.history-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 8px;
  border-radius: 6px;
  background-color: var(--bg-darkest);
  border: 1px solid var(--border-color);
  font-size: 12.5px;
}

.history-num {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-muted);
  min-width: 28px;
}

.history-time {
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--text-muted);
  white-space: nowrap;
}

.history-label {
  flex: 1;
  color: var(--text-main);
  font-weight: 500;
}

.history-count {
  font-size: 11.5px;
  color: var(--text-muted);
  font-family: var(--font-mono);
}

.btn-xs {
  padding: 3px 8px;
  font-size: 12px;
}
</style>
