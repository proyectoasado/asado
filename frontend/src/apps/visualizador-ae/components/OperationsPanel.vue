<template>
  <section class="panel ops-panel" aria-label="Configuración y operaciones">
    <div class="ops-row config-row">
      <div class="config-group">
        <span class="group-label">Lista (sin centinela)</span>
        <div class="segmented" role="group" aria-label="Tipo de lista">
          <button
            v-for="opt in STRUCTURE_OPTIONS"
            :key="opt.id"
            type="button"
            class="seg-btn"
            :class="{ active: structureType === opt.id }"
            :title="opt.description"
            @click="$emit('change-structure', opt.id)"
          >
            {{ opt.shortLabel }}
          </button>
        </div>
      </div>

      <div class="config-group">
        <span class="group-label">Dato del nodo</span>
        <div class="segmented" role="group" aria-label="Tipo de dato">
          <button
            type="button"
            class="seg-btn"
            :class="{ active: valueType === 'int' }"
            @click="$emit('change-value-type', 'int')"
          >
            Enteros
          </button>
          <button
            type="button"
            class="seg-btn"
            :class="{ active: valueType === 'text' }"
            @click="$emit('change-value-type', 'text')"
          >
            Texto (≤ 6)
          </button>
        </div>
      </div>

      <div class="config-group">
        <span class="group-label">Puntero final</span>
        <button
          type="button"
          class="toggle-pill"
          :class="{ active: hasTail }"
          :aria-pressed="hasTail"
          @click="$emit('toggle-tail')"
        >
          {{ hasTail ? 'Con tail ✓' : 'Sin tail' }}
        </button>
      </div>
    </div>

    <div class="ops-row inputs-row">
      <div class="input-field value-field">
        <label for="op-value">Valor</label>
        <input
          id="op-value"
          v-model="valueInput"
          :type="valueType === 'int' ? 'number' : 'text'"
          :maxlength="valueType === 'text' ? 6 : undefined"
          class="form-input"
          :placeholder="valueType === 'int' ? 'Ej: 42' : 'Ej: nodoA'"
          @keydown.enter.prevent="triggerOp('append')"
        >
      </div>

      <div class="input-field pos-field">
        <label for="op-index">Posición (0..{{ nodeCount }})</label>
        <input
          id="op-index"
          v-model.number="indexInput"
          type="number"
          min="0"
          :max="nodeCount"
          class="form-input"
          placeholder="0"
        >
      </div>

      <div class="op-buttons-group">
        <span class="group-label">Insertar</span>
        <div class="btn-row">
          <button type="button" class="btn btn-primary btn-sm" @click="triggerOp('prepend')">Al inicio</button>
          <button type="button" class="btn btn-primary btn-sm" @click="triggerOp('append')">Al final</button>
          <button type="button" class="btn btn-primary btn-sm" @click="triggerOp('insertAt')">En posición</button>
        </div>
      </div>

      <div class="op-buttons-group">
        <span class="group-label">Eliminar</span>
        <div class="btn-row">
          <button type="button" class="btn btn-danger btn-sm" :disabled="!nodeCount" @click="triggerOp('removeFirst')">
            Inicio
          </button>
          <button type="button" class="btn btn-danger btn-sm" :disabled="!nodeCount" @click="triggerOp('removeLast')">
            Final
          </button>
          <button type="button" class="btn btn-danger btn-sm" :disabled="!nodeCount" @click="triggerOp('removeAt')">
            Posición
          </button>
          <button type="button" class="btn btn-danger btn-sm" :disabled="!nodeCount" @click="triggerOp('removeValue')">
            Por valor
          </button>
        </div>
      </div>

      <div class="op-buttons-group">
        <span class="group-label">Consultar y acciones</span>
        <div class="btn-row">
          <button type="button" class="btn btn-secondary btn-sm" :disabled="!nodeCount" @click="triggerOp('search')">
            🔍 Buscar
          </button>
          <button type="button" class="btn btn-secondary btn-sm" :disabled="!nodeCount" @click="triggerOp('traverse')">
            ▶ Recorrer
          </button>
          <button type="button" class="btn btn-secondary btn-sm" @click="$emit('sample')">
            ✨ Ejemplo
          </button>
          <button type="button" class="btn btn-secondary btn-sm" :disabled="!nodeCount" @click="triggerOp('clear')">
            🧹 Vaciar
          </button>
        </div>
      </div>
    </div>

    <p v-if="error" class="op-error" role="alert">{{ error }}</p>
  </section>
</template>

<script setup>
import { ref } from 'vue';
import { STRUCTURE_OPTIONS } from '../utils/linkedListEngine';

defineProps({
  structureType: { type: String, required: true },
  valueType: { type: String, required: true },
  hasTail: { type: Boolean, required: true },
  nodeCount: { type: Number, default: 0 },
  error: { type: String, default: '' }
});

const emit = defineEmits(['operate', 'change-structure', 'change-value-type', 'toggle-tail', 'sample']);

const valueInput = ref('');
const indexInput = ref(0);

function triggerOp(op) {
  emit('operate', {
    op,
    value: valueInput.value,
    index: indexInput.value
  });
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

.toggle-pill {
  padding: 5px 12px;
  border-radius: 7px;
  border: 1px solid var(--border-color);
  background-color: var(--bg-darkest);
  color: var(--text-muted);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}

.toggle-pill.active {
  border-color: var(--accent);
  color: var(--accent);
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

.pos-field {
  width: 125px;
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
