<template>
  <section class="panel ops-panel" aria-label="Configuración y operaciones del grafo">
    <div class="ops-row config-row">
      <div class="config-group">
        <span class="group-label">Aristas</span>
        <div class="segmented" role="group" aria-label="Dirección de las aristas">
          <button
            v-for="opt in DIRECTED"
            :key="opt.label"
            type="button"
            class="seg-btn"
            :class="{ active: directed === opt.value }"
            :aria-pressed="directed === opt.value"
            :title="opt.description"
            @click="$emit('change-config', { directed: opt.value })"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>
      <div class="config-group">
        <span class="group-label">Pesos</span>
        <div class="segmented" role="group" aria-label="Pesos de las aristas">
          <button
            v-for="opt in WEIGHTED"
            :key="opt.label"
            type="button"
            class="seg-btn"
            :class="{ active: weighted === opt.value }"
            :aria-pressed="weighted === opt.value"
            :title="opt.description"
            @click="$emit('change-config', { weighted: opt.value })"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>
      <div class="config-group">
        <span class="group-label">Representación</span>
        <div class="segmented" role="group" aria-label="Representación del grafo">
          <button
            v-for="opt in VIEWS"
            :key="opt.label"
            type="button"
            class="seg-btn"
            :class="{ active: view === opt.value }"
            :aria-pressed="view === opt.value"
            :title="opt.description"
            @click="$emit('change-config', { view: opt.value })"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>
      <div class="op-buttons-group">
        <span class="group-label">Acciones</span>
        <div class="btn-row">
          <button type="button" class="btn btn-secondary btn-sm" @click="$emit('sample')">✨ Ejemplo</button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="labels.length < 2"
            title="Repartir los vértices en círculo"
            @click="$emit('arrange')"
          >
            ◯ Acomodar
          </button>
          <button type="button" class="btn btn-secondary btn-sm" :disabled="!labels.length" @click="$emit('operate', { op: 'clear' })">
            🧹 Vaciar
          </button>
        </div>
      </div>
    </div>

    <div class="ops-row inputs-row">
      <fieldset class="op-box">
        <legend>Vértice</legend>
        <div class="btn-row">
          <input
            v-model="vertex"
            type="text"
            class="form-input small-field"
            :maxlength="LABEL_MAX_LENGTH"
            placeholder="Ej: A"
            aria-label="Etiqueta del vértice"
            @keydown.enter.prevent="addVertex"
          >
          <button type="button" class="btn btn-primary btn-sm" @click="addVertex">➕ Agregar</button>
          <button
            type="button"
            class="btn btn-danger btn-sm"
            :disabled="!labels.length"
            @click="$emit('operate', { op: 'removeVertex', value: vertex })"
          >
            Eliminar
          </button>
        </div>
      </fieldset>

      <fieldset class="op-box">
        <legend>Desde – hasta</legend>
        <div class="btn-row">
          <select v-model="from" class="form-input" aria-label="Desde" :disabled="!labels.length">
            <option v-for="l in labels" :key="l" :value="l">{{ l }}</option>
          </select>
          <span class="arrow" aria-hidden="true">{{ directed ? '→' : '–' }}</span>
          <select v-model="to" class="form-input" aria-label="Hasta" :disabled="!labels.length">
            <option value="">(ninguno)</option>
            <option v-for="l in labels" :key="l" :value="l">{{ l }}</option>
          </select>
          <input
            v-if="weighted"
            v-model="weight"
            type="number"
            class="form-input small-field"
            placeholder="Peso"
            aria-label="Peso de la arista"
            @keydown.enter.prevent="run('addEdge')"
          >
          <button type="button" class="btn btn-primary btn-sm" :disabled="!to" @click="run('addEdge')">➕ Arista</button>
          <button type="button" class="btn btn-danger btn-sm" :disabled="!to" @click="run('removeEdge')">Eliminar arista</button>
        </div>
      </fieldset>

      <fieldset class="op-box">
        <legend>Recorrer desde {{ from || '…' }}</legend>
        <div class="btn-row">
          <button type="button" class="btn btn-secondary btn-sm" :disabled="!from" title="Recorrido en anchura, con una cola" @click="run('bfs')">
            BFS
          </button>
          <button type="button" class="btn btn-secondary btn-sm" :disabled="!from" title="Recorrido en profundidad, recursivo" @click="run('dfs')">
            DFS
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="!from || !to"
            title="Camino con menos aristas entre Desde y Hasta, con BFS"
            @click="run('path')"
          >
            Camino{{ to ? ` a ${to}` : '' }}
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="!from || !weighted"
            :title="weighted ? 'Caminos mínimos desde el origen; con Hasta, muestra ese camino' : 'Necesita un grafo ponderado'"
            @click="run('dijkstra')"
          >
            Dijkstra{{ to && weighted ? ` a ${to}` : '' }}
          </button>
        </div>
      </fieldset>
    </div>

    <p v-if="error" class="op-error" role="alert">{{ error }}</p>
  </section>
</template>

<script setup>
import { ref, watch } from 'vue';
import { LABEL_MAX_LENGTH } from '../utils/graphEngine';

const props = defineProps({
  directed: { type: Boolean, required: true },
  weighted: { type: Boolean, required: true },
  view: { type: String, required: true },
  // Etiquetas de los vértices, para elegir Desde y Hasta.
  labels: { type: Array, default: () => [] },
  error: { type: String, default: '' }
});

const emit = defineEmits(['operate', 'change-config', 'sample', 'arrange']);

const DIRECTED = [
  { value: false, label: 'No dirigido', description: 'Cada arista vale en los dos sentidos.' },
  { value: true, label: 'Dirigido', description: 'Cada arista va de un vértice a otro.' }
];
const WEIGHTED = [
  { value: false, label: 'Sin pesos', description: 'Todas las aristas valen lo mismo.' },
  { value: true, label: 'Ponderado', description: 'Cada arista tiene un peso.' }
];
const VIEWS = [
  { value: 'lists', label: 'Listas de adyacencia', description: 'Con esta representación se animan los algoritmos.' },
  { value: 'matrix', label: 'Matriz', description: 'El mismo grafo como matriz de adyacencia.' }
];

const vertex = ref('');
const from = ref('');
const to = ref('');
const weight = ref('');

// Si se elimina un vértice elegido, la elección vuelve al valor inicial.
watch(
  () => props.labels.join(' '),
  () => {
    if (!props.labels.includes(from.value)) from.value = props.labels[0] || '';
    if (!props.labels.includes(to.value)) to.value = '';
  },
  { immediate: true }
);

function addVertex() {
  emit('operate', { op: 'addVertex', value: vertex.value });
}

function run(op) {
  emit('operate', { op, from: from.value, to: to.value, weight: weight.value });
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
  width: 78px;
}

.btn-row select.form-input {
  width: auto;
  min-width: 64px;
}

.arrow {
  align-self: center;
  color: var(--text-muted);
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
