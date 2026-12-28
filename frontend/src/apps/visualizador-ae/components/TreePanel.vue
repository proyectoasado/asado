<template>
  <section class="panel ops-panel" aria-label="Configuración y operaciones del árbol">
    <div class="ops-row config-row">
      <div class="config-group">
        <span class="group-label">Árbol</span>
        <div class="segmented" role="group" aria-label="Tipo de árbol">
          <button
            v-for="opt in TREE_OPTIONS"
            :key="opt.id"
            type="button"
            class="seg-btn"
            :class="{ active: structureType === opt.id }"
            :aria-pressed="structureType === opt.id"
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
            v-for="opt in VALUE_TYPES"
            :key="opt.id"
            type="button"
            class="seg-btn"
            :class="{ active: valueType === opt.id }"
            :aria-pressed="valueType === opt.id"
            :title="opt.description"
            @click="$emit('change-value-type', opt.id)"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>

      <div class="config-group">
        <span class="group-label">Al eliminar con dos hijos, reemplazar por</span>
        <div class="segmented" role="group" aria-label="Reemplazo al eliminar un nodo con dos hijos">
          <button
            v-for="opt in REPLACEMENTS"
            :key="opt.id"
            type="button"
            class="seg-btn"
            :class="{ active: replacement === opt.id }"
            :aria-pressed="replacement === opt.id"
            :title="opt.description"
            @click="$emit('change-config', { replacement: opt.id })"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>
    </div>

    <div class="ops-row inputs-row">
      <div class="input-field value-field">
        <label for="tree-value">Valor</label>
        <input
          id="tree-value"
          v-model="valueInput"
          :type="valueType === 'int' ? 'number' : 'text'"
          :maxlength="valueType === 'text' ? 6 : undefined"
          class="form-input"
          :placeholder="valueType === 'int' ? 'Ej: 42' : 'Ej: mate'"
          @keydown.enter.prevent="triggerOp('insert')"
        >
      </div>

      <div class="op-buttons-group">
        <span class="group-label">Con el valor</span>
        <div class="btn-row">
          <button type="button" class="btn btn-primary btn-sm" @click="triggerOp('insert')">➕ Insertar</button>
          <button type="button" class="btn btn-danger btn-sm" :disabled="!nodeCount" @click="triggerOp('remove')">
            Eliminar
          </button>
          <button type="button" class="btn btn-secondary btn-sm" :disabled="!nodeCount" @click="triggerOp('search')">
            🔍 Buscar
          </button>
        </div>
      </div>

      <div class="op-buttons-group">
        <span class="group-label">Recorrer</span>
        <div class="btn-row">
          <button
            v-for="t in TRAVERSALS"
            :key="t.id"
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="!nodeCount"
            :title="t.description"
            @click="$emit('operate', { op: 'traverse', order: t.id })"
          >
            {{ t.label }}
          </button>
        </div>
      </div>

      <div class="op-buttons-group">
        <span class="group-label">Acciones</span>
        <div class="btn-row">
          <button type="button" class="btn btn-secondary btn-sm" @click="$emit('sample')">✨ Ejemplo</button>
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
import { REPLACEMENTS, TRAVERSALS, TREE_OPTIONS } from '../utils/treeEngine';

defineProps({
  structureType: { type: String, required: true },
  valueType: { type: String, required: true },
  replacement: { type: String, required: true },
  nodeCount: { type: Number, default: 0 },
  error: { type: String, default: '' }
});

const emit = defineEmits(['operate', 'change-structure', 'change-value-type', 'change-config', 'sample']);

const VALUE_TYPES = [
  { id: 'int', label: 'Enteros', description: 'Se comparan como números.' },
  { id: 'text', label: 'Texto (≤ 6)', description: 'Se comparan como en strcmp: las mayúsculas van antes que las minúsculas.' }
];

const valueInput = ref('');

function triggerOp(op) {
  emit('operate', { op, value: valueInput.value });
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
