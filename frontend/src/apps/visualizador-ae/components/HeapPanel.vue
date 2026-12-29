<template>
  <section class="panel ops-panel" aria-label="Configuración y operaciones del heap">
    <div class="ops-row config-row">
      <div class="config-group">
        <span class="group-label">Cola de prioridad</span>
        <div class="segmented" role="group" aria-label="Tipo de heap">
          <button
            v-for="opt in HEAP_KINDS"
            :key="opt.id"
            type="button"
            class="seg-btn"
            :class="{ active: kind === opt.id }"
            :aria-pressed="kind === opt.id"
            :title="opt.description"
            @click="$emit('change-kind', opt.id)"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>
    </div>

    <div class="ops-row inputs-row">
      <div class="input-field value-field">
        <label for="heap-value">Clave</label>
        <input
          id="heap-value"
          v-model="valueInput"
          type="number"
          class="form-input"
          placeholder="Ej: 42"
          @keydown.enter.prevent="$emit('operate', { op: 'insert', value: valueInput })"
        >
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-primary btn-sm" @click="$emit('operate', { op: 'insert', value: valueInput })">
          ➕ Insertar
        </button>
        <button type="button" class="btn btn-danger btn-sm" :disabled="!count" @click="$emit('operate', { op: 'extract' })">
          Extraer {{ extreme }}
        </button>
        <button type="button" class="btn btn-secondary btn-sm" :disabled="!count" @click="$emit('operate', { op: 'peek' })">
          🔍 Buscar {{ extreme }}
        </button>
        <button type="button" class="btn btn-secondary btn-sm" @click="$emit('sample')">✨ Ejemplo</button>
        <button type="button" class="btn btn-secondary btn-sm" :disabled="!count" @click="$emit('operate', { op: 'clear' })">
          🧹 Vaciar
        </button>
      </div>
    </div>

    <p v-if="error" class="op-error" role="alert">{{ error }}</p>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue';
import { HEAP_KINDS } from '../utils/heapEngine';

const props = defineProps({
  kind: { type: String, required: true },
  count: { type: Number, default: 0 },
  error: { type: String, default: '' }
});

defineEmits(['operate', 'change-kind', 'sample']);

const valueInput = ref('');
const extreme = computed(() => (props.kind === 'max' ? 'máximo' : 'mínimo'));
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
