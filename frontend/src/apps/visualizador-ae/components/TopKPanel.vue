<template>
  <section class="panel ops-panel" aria-label="Configuración y entrada de top-k">
    <div class="ops-row config-row">
      <div class="config-group">
        <span class="group-label">Buscar</span>
        <div class="segmented" role="group" aria-label="Claves que se buscan">
          <button
            v-for="opt in TOPK_ORDERS"
            :key="opt.id"
            type="button"
            class="seg-btn"
            :class="{ active: order === opt.id }"
            :aria-pressed="order === opt.id"
            :title="opt.description"
            @click="$emit('change-config', { order: opt.id })"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>
      <div class="input-field small-field">
        <label for="topk-k">k (1 a {{ MAX_K }})</label>
        <input id="topk-k" type="number" min="1" :max="MAX_K" class="form-input" :value="k" @change="onK">
      </div>
      <button
        type="button"
        class="btn btn-primary btn-sm"
        :disabled="count < k"
        :title="count < k ? 'La entrada tiene que tener al menos k claves' : 'Recorrer la entrada paso a paso'"
        @click="$emit('operate', { op: 'topk' })"
      >
        ▶ Buscar top-k
      </button>
    </div>

    <div class="ops-row inputs-row">
      <div class="input-field value-field">
        <label for="topk-value">Clave</label>
        <input
          id="topk-value"
          v-model="valueInput"
          type="number"
          class="form-input"
          placeholder="Ej: 42"
          @keydown.enter.prevent="push"
        >
      </div>
      <div class="op-buttons-group">
        <span class="group-label">Entrada ({{ count }} de {{ MAX_ARRAY_ELEMENTS }})</span>
        <div class="btn-row">
          <button type="button" class="btn btn-primary btn-sm" :disabled="count >= MAX_ARRAY_ELEMENTS" @click="push">
            ➕ Agregar al final
          </button>
          <button
            type="button"
            class="btn btn-danger btn-sm"
            :disabled="!count"
            @click="$emit('operate', { op: 'removeAt', index: count - 1 })"
          >
            Quitar la última
          </button>
        </div>
      </div>
      <div class="input-field small-field">
        <label for="topk-size">Tamaño</label>
        <input id="topk-size" v-model.number="sizeInput" type="number" min="2" :max="MAX_ARRAY_ELEMENTS" class="form-input">
      </div>
      <div class="btn-row">
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          title="Reemplaza la entrada actual; se puede deshacer"
          @click="$emit('operate', { op: 'generate', kind: 'random', size: sizeInput })"
        >
          🎲 Generar al azar
        </button>
        <button type="button" class="btn btn-secondary btn-sm" :disabled="!count" @click="$emit('operate', { op: 'clear' })">
          🧹 Vaciar
        </button>
      </div>
    </div>

    <p v-if="error" class="op-error" role="alert">{{ error }}</p>
  </section>
</template>

<script setup>
import { ref } from 'vue';
import { MAX_K, TOPK_ORDERS } from '../utils/heapEngine';
import { DEFAULT_GENERATE_SIZE, MAX_ARRAY_ELEMENTS } from '../utils/sortingEngine';

const props = defineProps({
  k: { type: Number, required: true },
  order: { type: String, required: true },
  count: { type: Number, default: 0 },
  error: { type: String, default: '' }
});

const emit = defineEmits(['operate', 'change-config']);

const valueInput = ref('');
const sizeInput = ref(DEFAULT_GENERATE_SIZE);

function push() {
  emit('operate', { op: 'push', value: valueInput.value });
}

function onK(event) {
  const next = Math.min(MAX_K, Math.max(1, Math.trunc(Number(event.target.value)) || props.k));
  event.target.value = next;
  if (next !== props.k) emit('change-config', { k: next });
}
</script>

<style scoped>
.ops-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
}

.ops-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 14px;
}

.config-row {
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border-color);
}

.config-group,
.op-buttons-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.group-label {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-muted);
}

.segmented {
  display: inline-flex;
  border: 1px solid var(--border-color);
  border-radius: 7px;
  overflow: hidden;
  background-color: var(--bg-darkest);
}

.seg-btn {
  padding: 5px 10px;
  border: none;
  background: transparent;
  color: var(--text-muted);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}

.seg-btn:hover {
  color: var(--text-main);
}

.seg-btn.active {
  background-color: var(--accent);
  color: var(--accent-contrast);
}

.input-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.input-field label {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-muted);
}

.small-field {
  width: 90px;
}

.value-field {
  width: 130px;
}

.form-input {
  padding: 6px 9px;
  border-radius: 6px;
  border: 1px solid var(--border-color);
  background-color: var(--bg-darkest);
  color: var(--text-main);
  font-size: 13.5px;
  font-family: var(--font-mono);
}

.btn-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.btn-danger {
  background-color: rgba(239, 68, 68, 0.16);
  border: 1px solid rgba(239, 68, 68, 0.45);
  color: var(--text-main);
}

.btn-danger:hover:not(:disabled) {
  background-color: rgba(239, 68, 68, 0.28);
}

.btn-danger:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.op-error {
  font-size: 12.5px;
  color: #fca5a5;
  background-color: rgba(239, 68, 68, 0.14);
  border-left: 3px solid var(--danger);
  padding: 6px 10px;
  border-radius: 4px;
}

:global(body.light-theme) .op-error {
  color: #991b1b;
}
</style>
