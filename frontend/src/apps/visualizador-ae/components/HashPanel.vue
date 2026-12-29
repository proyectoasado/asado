<template>
  <section class="panel ops-panel" aria-label="Configuración y operaciones de la tabla hash">
    <div class="ops-row">
      <div class="config-group">
        <span class="group-label">Colisiones</span>
        <div class="segmented" role="group" aria-label="Resolución de colisiones">
          <button
            v-for="opt in COLLISION_METHODS"
            :key="opt.id"
            type="button"
            class="seg-btn"
            :class="{ active: collision === opt.id }"
            :aria-pressed="collision === opt.id"
            :title="opt.description"
            @click="$emit('change-config', { collision: opt.id })"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>
      <div class="input-field small-field">
        <label for="hash-threshold">Umbral ({{ formatFactor(MIN_THRESHOLD) }} a {{ formatFactor(method.maxThreshold) }})</label>
        <input
          id="hash-threshold"
          type="number"
          class="form-input"
          step="0.05"
          :min="MIN_THRESHOLD"
          :max="method.maxThreshold"
          :value="threshold"
          title="Al insertar una clave, si el factor de carga supera el umbral la tabla se redimensiona"
          @change="onThreshold"
        >
      </div>
      <div class="input-field small-field">
        <label for="hash-size">Redimensionar a</label>
        <input
          id="hash-size"
          type="number"
          class="form-input"
          :min="size + 1"
          :max="MAX_SIZE"
          :value="target"
          :title="`Casillas de la tabla nueva cuando se supere el umbral. Sugerido: ${suggested}, el primo siguiente a 2 · ${size}`"
          @change="onSize"
        >
      </div>
      <button
        v-if="target !== suggested"
        type="button"
        class="btn btn-secondary btn-sm"
        :title="`Volver al tamaño sugerido, el primo siguiente a 2 · ${size}`"
        :aria-label="`Volver al tamaño sugerido, ${suggested}`"
        @click="setSize(null)"
      >
        ↺ {{ suggested }}
      </button>
      <div class="input-field value-field">
        <label for="hash-value">Clave</label>
        <input
          id="hash-value"
          v-model="valueInput"
          type="number"
          class="form-input"
          placeholder="Ej: 42"
          @keydown.enter.prevent="operate('insert')"
        >
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-primary btn-sm" @click="operate('insert')">➕ Insertar</button>
        <button type="button" class="btn btn-secondary btn-sm" @click="operate('search')">🔍 Buscar</button>
        <button type="button" class="btn btn-danger btn-sm" :disabled="!count" @click="operate('remove')">Eliminar</button>
        <button type="button" class="btn btn-secondary btn-sm" @click="$emit('sample')">✨ Ejemplo</button>
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          title="Quita las claves y las lápidas y vuelve al tamaño inicial"
          @click="$emit('operate', { op: 'clear' })"
        >
          🧹 Vaciar
        </button>
      </div>
    </div>

    <p v-if="sizeError || error" class="op-error" role="alert">{{ sizeError || error }}</p>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { COLLISION_METHODS, MAX_SIZE, MIN_THRESHOLD, formatFactor, suggestedSize, validSize, validThreshold } from '../utils/hashEngine';

const props = defineProps({
  collision: { type: String, required: true },
  threshold: { type: Number, required: true },
  // Casillas actuales y tamaño elegido para la próxima redimensión (null: el sugerido).
  size: { type: Number, required: true },
  resizeTo: { type: Number, default: null },
  count: { type: Number, default: 0 },
  error: { type: String, default: '' }
});

const emit = defineEmits(['operate', 'change-config', 'sample']);

const valueInput = ref('');
const method = computed(() => COLLISION_METHODS.find((c) => c.id === props.collision));

const suggested = computed(() => suggestedSize(props.size));
const target = computed(() => (validSize(props.resizeTo, props.size) ? props.resizeTo : suggested.value));
const sizeError = ref('');
watch(() => [props.size, props.resizeTo], () => { sizeError.value = ''; });

function setSize(size) {
  sizeError.value = '';
  emit('change-config', { resizeTo: size });
}

function onSize(event) {
  const size = Number(event.target.value);
  if (validSize(size, props.size)) {
    setSize(size === suggested.value ? null : size);
    return;
  }
  event.target.value = target.value;
  sizeError.value = `El tamaño nuevo tiene que ser un entero mayor que el actual (${props.size}) y de hasta ${MAX_SIZE} casillas. Se sugiere ${suggested.value}.`;
}

function operate(op) {
  sizeError.value = '';
  emit('operate', { op, value: valueInput.value });
}

function onThreshold(event) {
  const value = Number(event.target.value);
  if (validThreshold(value, props.collision)) emit('change-config', { threshold: value });
  else event.target.value = props.threshold;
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
  gap: 10px 14px;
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

.small-field {
  width: 118px;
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
