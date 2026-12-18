<template>
  <section class="panel ops-panel" aria-label="Algoritmo y operaciones del arreglo">
    <div class="ops-row config-row">
      <div class="config-group">
        <span class="group-label">Algoritmo</span>
        <div class="segmented" role="group" aria-label="Algoritmo de ordenamiento">
          <button
            v-for="alg in SORT_ALGORITHMS"
            :key="alg.id"
            type="button"
            class="seg-btn"
            :class="{ active: algorithm === alg.id }"
            :aria-pressed="algorithm === alg.id"
            :title="alg.description"
            @click="$emit('change-config', { algorithm: alg.id })"
          >
            {{ alg.label }}
          </button>
        </div>
      </div>

      <div class="config-group">
        <span class="group-label">Burbuja</span>
        <label class="check-pill" :class="{ disabled: algorithm !== 'bubble' }" title="Cortar cuando una pasada no hace intercambios">
          <input
            type="checkbox"
            :checked="earlyExit"
            :disabled="algorithm !== 'bubble'"
            @change="$emit('change-config', { earlyExit: $event.target.checked })"
          >
          <span>Corte temprano</span>
        </label>
      </div>

      <div class="config-group">
        <span class="group-label">Orden</span>
        <div class="segmented" role="group" aria-label="Sentido del orden">
          <button
            type="button"
            class="seg-btn"
            :class="{ active: order === 'asc' }"
            :aria-pressed="order === 'asc'"
            @click="$emit('change-config', { order: 'asc' })"
          >
            Ascendente
          </button>
          <button
            type="button"
            class="seg-btn"
            :class="{ active: order === 'desc' }"
            :aria-pressed="order === 'desc'"
            @click="$emit('change-config', { order: 'desc' })"
          >
            Descendente
          </button>
        </div>
      </div>

      <div class="config-group sort-action">
        <span class="group-label">&nbsp;</span>
        <button
          type="button"
          class="btn btn-primary btn-sm"
          :disabled="count < 2"
          :title="count < 2 ? 'Hacen falta al menos 2 elementos' : 'Ordenar el arreglo paso a paso'"
          @click="emitOp('sort')"
        >
          ▶ Ordenar
        </button>
      </div>
    </div>

    <div class="ops-row inputs-row">
      <!-- Cada grupo junta los campos que usa con sus acciones. -->
      <fieldset class="op-box">
        <legend>Agregar</legend>
        <div class="box-row">
          <div class="input-field value-field">
            <label for="sort-value">Valor</label>
            <input
              id="sort-value"
              v-model="valueInput"
              type="number"
              class="form-input"
              placeholder="Ej: 42"
              @keydown.enter.prevent="emitOp('push')"
            >
          </div>
          <button
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="count >= MAX_ARRAY_ELEMENTS"
            v-bind="hintOn('push')"
            @click="emitOp('push')"
          >
            ➕ Agregar al final
          </button>
        </div>
      </fieldset>

      <fieldset class="op-box">
        <legend>En una posición</legend>
        <div class="box-row">
          <div class="input-field pos-field">
            <label for="sort-index">Posición</label>
            <input
              id="sort-index"
              v-model.number="indexInput"
              type="number"
              min="0"
              :max="count"
              class="form-input"
              placeholder="0"
            >
          </div>
          <button
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="count >= MAX_ARRAY_ELEMENTS"
            v-bind="hintOn('insertAt')"
            @click="emitOp('insertAt')"
          >
            Insertar valor
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="!count"
            v-bind="hintOn('setAt')"
            @click="emitOp('setAt')"
          >
            ✎ Cambiar valor
          </button>
          <button
            type="button"
            class="btn btn-danger btn-sm"
            :disabled="!count"
            v-bind="hintOn('removeAt')"
            @click="emitOp('removeAt')"
          >
            ✕ Eliminar
          </button>
        </div>
      </fieldset>

      <fieldset class="op-box">
        <legend>Generar arreglo</legend>
        <div class="box-row">
          <div class="input-field size-field">
            <label for="sort-size">Tamaño</label>
            <input
              id="sort-size"
              v-model.number="sizeInput"
              type="number"
              min="2"
              :max="MAX_ARRAY_ELEMENTS"
              class="form-input"
            >
          </div>
          <button
            v-for="kind in GENERATE_KINDS"
            :key="kind.id"
            type="button"
            class="btn btn-secondary btn-sm"
            v-bind="hintOn('generate', kind)"
            @click="emitOp('generate', { kind: kind.id })"
          >
            {{ kind.label }}
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="!count"
            v-bind="hintOn('clear')"
            @click="emitOp('clear')"
          >
            🧹 Vaciar
          </button>
        </div>
      </fieldset>
    </div>

    <!-- Qué hace la acción señalada con los datos cargados. -->
    <p class="op-hint" aria-live="polite">{{ hintText }}</p>

    <p v-if="error" class="op-error" role="alert">{{ error }}</p>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue';
import {
  DEFAULT_GENERATE_SIZE,
  GENERATE_KINDS,
  MAX_ARRAY_ELEMENTS,
  SORT_ALGORITHMS
} from '../utils/sortingEngine';

const props = defineProps({
  algorithm: { type: String, required: true },
  earlyExit: { type: Boolean, default: true },
  order: { type: String, default: 'asc' },
  count: { type: Number, default: 0 },
  // Valores actuales del arreglo (para describir qué se cambia o elimina).
  values: { type: Array, default: () => [] },
  error: { type: String, default: '' }
});

const emit = defineEmits(['operate', 'change-config']);

const valueInput = ref('');
const indexInput = ref(0);
const sizeInput = ref(DEFAULT_GENERATE_SIZE);

// Acción señalada con el mouse o el teclado: { op, kind }.
const hint = ref(null);

function hintOn(op, kind = null) {
  return {
    onMouseenter: () => { hint.value = { op, kind }; },
    onMouseleave: () => { hint.value = null; },
    onFocus: () => { hint.value = { op, kind }; },
    onBlur: () => { hint.value = null; }
  };
}

const hintText = computed(() => {
  const n = props.count;
  const v = String(valueInput.value ?? '').trim();
  const idx = indexInput.value;
  const validIdx = (max) => Number.isInteger(idx) && idx >= 0 && idx <= max;
  const full = n >= MAX_ARRAY_ELEMENTS;
  const needValue = 'escribí primero un valor en el campo Valor.';
  switch (hint.value?.op) {
    case 'push':
      if (full) return `El arreglo ya tiene el máximo de ${MAX_ARRAY_ELEMENTS} elementos.`;
      return v ? `Agregar ${v} al final: arr[${n}] = ${v}.` : `Agregar al final: ${needValue}`;
    case 'insertAt':
      if (full) return `El arreglo ya tiene el máximo de ${MAX_ARRAY_ELEMENTS} elementos.`;
      if (!v) return `Insertar en una posición: ${needValue}`;
      if (!validIdx(n)) return `Insertar: la posición tiene que estar entre 0 y ${n}.`;
      return idx === n
        ? `Insertar ${v} en arr[${idx}]: queda al final.`
        : `Insertar ${v} en arr[${idx}]: los elementos desde [${idx}] se corren una posición a la derecha.`;
    case 'setAt':
      if (!v) return `Cambiar el valor de una posición: ${needValue}`;
      if (!validIdx(n - 1)) return `Cambiar: la posición tiene que estar entre 0 y ${n - 1}.`;
      return `Cambiar arr[${idx}] (hoy ${props.values[idx]}) por ${v}.`;
    case 'removeAt':
      if (!validIdx(n - 1)) return `Eliminar: la posición tiene que estar entre 0 y ${n - 1}.`;
      return idx === n - 1
        ? `Eliminar arr[${idx}] (${props.values[idx]}), el último elemento.`
        : `Eliminar arr[${idx}] (${props.values[idx]}): los elementos siguientes se corren una posición a la izquierda.`;
    case 'generate': {
      const size = Math.min(Math.max(Number(sizeInput.value) || 0, 2), MAX_ARRAY_ELEMENTS);
      return `Generar un arreglo ${hint.value.kind.label.toLowerCase()} de ${size} elementos entre 1 y 99 (reemplaza al actual; se puede deshacer).`;
    }
    case 'clear':
      return 'Vaciar el arreglo (se puede deshacer).';
    default:
      return `${n} de ${MAX_ARRAY_ELEMENTS} elementos. Pasá el mouse por una acción para ver qué hace con el valor y la posición.`;
  }
});

function emitOp(op, extra = {}) {
  emit('operate', {
    op,
    value: valueInput.value,
    index: indexInput.value,
    size: sizeInput.value,
    ...extra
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

.config-group {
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

.check-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 7px;
  border: 1px solid var(--border-color);
  background-color: var(--bg-darkest);
  color: var(--text-main);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}

.check-pill.disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.op-box {
  margin: 0;
  padding: 4px 10px 8px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  min-width: 0;
}

.op-box legend {
  padding: 0 5px;
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-muted);
}

.box-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 6px 8px;
}

.op-hint {
  min-height: 1.4em;
  font-size: 12.5px;
  color: var(--text-muted);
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
  width: 100px;
}

.pos-field {
  width: 80px;
}

.size-field {
  width: 80px;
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
