<template>
  <aside class="panel side-panel">
    <div class="side-header">
      <h2 class="side-title">Archivos</h2>
      <div class="side-header-actions">
        <button
          type="button"
          class="btn-icon"
          title="Importar JSON"
          @click="fileInput?.click()"
        >
          📥
        </button>
        <button
          type="button"
          class="btn btn-primary btn-xs"
          @click="openCreate = !openCreate"
        >
          {{ openCreate ? 'Cerrar' : '+ Nuevo' }}
        </button>
      </div>
      <input
        ref="fileInput"
        type="file"
        accept="application/json,.json"
        class="sr-only"
        @change="onImportFile"
      >
    </div>

    <form v-if="openCreate" class="new-file-form" @submit.prevent="submitCreate">
      <label class="field-label" for="new-ws-name">Nombre del archivo</label>
      <input
        id="new-ws-name"
        v-model="newName"
        type="text"
        class="form-input"
        maxlength="120"
        placeholder="Ej: TP2 Lista doble"
        required
      >
      <label class="field-label" for="new-ws-type">Tipo de archivo</label>
      <select id="new-ws-type" v-model="newType" class="form-input">
        <optgroup label="Listas enlazadas (sin centinela)">
          <option v-for="opt in STRUCTURE_OPTIONS" :key="opt.id" :value="opt.id">
            {{ opt.label }}
          </option>
        </optgroup>
        <optgroup label="Árboles">
          <option v-for="opt in TREE_OPTIONS" :key="opt.id" :value="opt.id">
            {{ opt.label }}
          </option>
        </optgroup>
        <optgroup label="Heap">
          <option :value="HEAP_STRUCTURE">Heap (cola de prioridad)</option>
        </optgroup>
        <optgroup label="Tablas hash">
          <option :value="HASH_STRUCTURE">Tabla hash (encadenamiento o sondeo lineal)</option>
        </optgroup>
        <optgroup label="Grafos">
          <option :value="GRAPH_STRUCTURE">Grafo (listas de adyacencia)</option>
        </optgroup>
        <optgroup label="Algoritmos">
          <option :value="ARRAY_STRUCTURE">Arreglo de enteros (ordenamiento)</option>
          <option :value="TOPK_STRUCTURE">Top-k con un heap</option>
        </optgroup>
      </select>
      <div v-if="!FIXED_VALUE_TYPE.includes(newType)" class="new-file-row">
        <div>
          <label class="field-label" for="new-ws-val">Datos</label>
          <select id="new-ws-val" v-model="newValueType" class="form-input">
            <option value="int">Enteros</option>
            <option value="text">Texto (≤ 6)</option>
          </select>
        </div>
        <label v-if="!isTreeStructure(newType)" class="check-inline">
          <input v-model="newHasTail" type="checkbox">
          <span>Con <code>tail</code></span>
        </label>
      </div>
      <div class="new-file-actions">
        <button type="submit" class="btn btn-primary btn-sm" :disabled="busy || !newName.trim()">
          Crear
        </button>
      </div>
    </form>

    <div class="ws-toolbar">
      <button
        type="button"
        class="btn btn-primary btn-sm ws-save-btn"
        :disabled="busy || (!dirty && Boolean(activeId))"
        :title="activeId ? 'Guardar cambios (Ctrl+S)' : 'Guardar como archivo nuevo (Ctrl+S)'"
        @click="$emit('save')"
      >
        {{ saving ? 'Guardando...' : (dirty ? '💾 Guardar *' : '💾 Guardado') }}
      </button>
      <button
        v-if="activeId"
        type="button"
        class="btn btn-secondary btn-sm"
        title="Exportar este archivo a JSON"
        @click="$emit('export')"
      >
        📤
      </button>
    </div>

    <p v-if="loading" class="side-empty">Cargando archivos...</p>
    <p v-else-if="!workspaces.length" class="side-empty">
      Todavía no tenés archivos guardados. Creá uno nuevo o guardá la sesión actual.
    </p>
    <ul v-else class="ws-list">
      <li
        v-for="ws in workspaces"
        :key="ws.id"
        class="ws-item"
        :class="{ active: ws.id === activeId }"
      >
        <div v-if="renamingId === ws.id" class="ws-rename">
          <input
            v-model="renameText"
            type="text"
            class="form-input"
            maxlength="120"
            @keydown.enter.prevent="confirmRename(ws.id)"
            @keydown.esc.prevent="renamingId = null"
          >
          <button type="button" class="btn btn-primary btn-xs" @click="confirmRename(ws.id)">✓</button>
          <button type="button" class="btn btn-secondary btn-xs" @click="renamingId = null">✕</button>
        </div>
        <template v-else>
          <button type="button" class="ws-select" @click="$emit('select', ws.id)">
            <span class="ws-name">{{ ws.name }}</span>
            <span class="ws-meta">
              <template v-if="ws.structure_type === ARRAY_STRUCTURE">
                Arreglo · {{ ws.node_count }} elemento{{ ws.node_count === 1 ? '' : 's' }}
              </template>
              <template v-else-if="isTreeStructure(ws.structure_type)">
                {{ shortLabel(ws.structure_type) }} · {{ ws.config?.valueType === 'text' ? 'Texto' : 'Enteros' }} ·
                {{ ws.node_count }} nodo{{ ws.node_count === 1 ? '' : 's' }}
              </template>
              <template v-else-if="ws.structure_type === HEAP_STRUCTURE">
                {{ ws.config?.kind === 'max' ? 'Max-heap' : 'Min-heap' }} · {{ ws.node_count }} clave{{ ws.node_count === 1 ? '' : 's' }}
              </template>
              <template v-else-if="ws.structure_type === TOPK_STRUCTURE">
                Top-k · k = {{ ws.config?.k }} · {{ ws.node_count }} clave{{ ws.node_count === 1 ? '' : 's' }}
              </template>
              <template v-else-if="ws.structure_type === GRAPH_STRUCTURE">
                Grafo · {{ ws.config?.directed ? 'dirigido' : 'no dirigido' }}{{ ws.config?.weighted ? ', ponderado' : '' }} ·
                {{ ws.node_count }} vértice{{ ws.node_count === 1 ? '' : 's' }}
              </template>
              <template v-else-if="ws.structure_type === HASH_STRUCTURE">
                Hash · {{ ws.config?.collision === 'linear' ? 'sondeo lineal' : 'encadenamiento' }} ·
                {{ ws.node_count }} clave{{ ws.node_count === 1 ? '' : 's' }}
              </template>
              <template v-else>
                {{ shortLabel(ws.structure_type) }} · {{ ws.config?.valueType === 'text' ? 'Texto' : 'Enteros' }} ·
                {{ ws.config?.hasTail ? 'con tail' : 'sin tail' }} · {{ ws.node_count }} nodo{{ ws.node_count === 1 ? '' : 's' }}
              </template>
            </span>
          </button>
          <div class="ws-item-actions">
            <button
              type="button"
              class="btn-icon"
              title="Renombrar"
              @click="startRename(ws)"
            >
              ✏️
            </button>
            <button
              type="button"
              class="btn-icon"
              title="Eliminar"
              @click="$emit('remove', ws)"
            >
              🗑️
            </button>
          </div>
        </template>
      </li>
    </ul>
  </aside>
</template>

<script setup>
import { ref } from 'vue';
import { STRUCTURE_OPTIONS } from '../utils/linkedListEngine';
import { ARRAY_STRUCTURE, DEFAULT_SORT_CONFIG } from '../utils/sortingEngine';
import { DEFAULT_GRAPH_CONFIG, GRAPH_STRUCTURE } from '../utils/graphEngine';
import { DEFAULT_HASH_CONFIG, HASH_STRUCTURE } from '../utils/hashEngine';
import { DEFAULT_HEAP_CONFIG, DEFAULT_TOPK_CONFIG, HEAP_STRUCTURE, TOPK_STRUCTURE } from '../utils/heapEngine';
import { DEFAULT_TREE_CONFIG, TREE_OPTIONS, isTreeStructure } from '../utils/treeEngine';

defineProps({
  workspaces: { type: Array, default: () => [] },
  activeId: { type: Number, default: null },
  dirty: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  saving: { type: Boolean, default: false },
  busy: { type: Boolean, default: false }
});

const emit = defineEmits(['create', 'select', 'save', 'rename', 'remove', 'export', 'import']);

// Tipos con un solo tipo de dato posible: al crearlos no se elige.
const FIXED_VALUE_TYPE = [ARRAY_STRUCTURE, HEAP_STRUCTURE, TOPK_STRUCTURE, GRAPH_STRUCTURE, HASH_STRUCTURE];

const openCreate = ref(false);
const newName = ref('');
const newType = ref('singly_linked');
const newValueType = ref('int');
const newHasTail = ref(true);

const renamingId = ref(null);
const renameText = ref('');
const fileInput = ref(null);

function shortLabel(type) {
  return [...STRUCTURE_OPTIONS, ...TREE_OPTIONS].find((s) => s.id === type)?.shortLabel || type;
}

function newConfig() {
  if (newType.value === ARRAY_STRUCTURE) return { ...DEFAULT_SORT_CONFIG };
  if (newType.value === HEAP_STRUCTURE) return { ...DEFAULT_HEAP_CONFIG };
  if (newType.value === TOPK_STRUCTURE) return { ...DEFAULT_TOPK_CONFIG };
  if (newType.value === GRAPH_STRUCTURE) return { ...DEFAULT_GRAPH_CONFIG };
  if (newType.value === HASH_STRUCTURE) return { ...DEFAULT_HASH_CONFIG };
  if (isTreeStructure(newType.value)) return { ...DEFAULT_TREE_CONFIG, valueType: newValueType.value };
  return { valueType: newValueType.value, hasTail: newHasTail.value };
}

function submitCreate() {
  const name = newName.value.trim();
  if (!name) return;
  emit('create', {
    name,
    structure_type: newType.value,
    config: newConfig()
  });
  newName.value = '';
  openCreate.value = false;
}

function startRename(ws) {
  renamingId.value = ws.id;
  renameText.value = ws.name;
}

function confirmRename(id) {
  const trimmed = renameText.value.trim();
  if (trimmed) emit('rename', { id, name: trimmed });
  renamingId.value = null;
}

function onImportFile(event) {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || '{}'));
      emit('import', parsed);
    } catch {
      emit('import', null);
    }
  };
  reader.readAsText(file);
}
</script>

<style scoped>
.side-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  min-height: 0;
  overflow: hidden;
}

.side-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.side-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--text-main);
}

.side-header-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.new-file-form {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
  border-radius: 8px;
  background-color: var(--bg-darkest);
  border: 1px solid var(--border-color);
}

.new-file-row {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 8px;
}

.new-file-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 2px;
}

.field-label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-muted);
}

.form-input {
  width: 100%;
  padding: 6px 8px;
  border-radius: 6px;
  border: 1px solid var(--border-color);
  background-color: var(--bg-dark);
  color: var(--text-main);
  font-size: 13px;
}

.check-inline {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  color: var(--text-main);
  padding-bottom: 6px;
  cursor: pointer;
}

.ws-toolbar {
  display: flex;
  gap: 6px;
}

.ws-save-btn {
  flex: 1;
}

.ws-list {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
  overflow-y: auto;
  flex: 1;
  min-height: 0;
  padding-right: 2px;
}

.ws-item {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 8px;
  border-radius: 7px;
  border: 1px solid var(--border-color);
  background-color: var(--bg-darkest);
}

.ws-item.active {
  border-color: var(--accent);
  background-color: var(--bg-panel);
}

.ws-select {
  flex: 1;
  min-width: 0;
  text-align: left;
  background: none;
  border: none;
  color: inherit;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.ws-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-main);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ws-meta {
  font-size: 11px;
  color: var(--text-muted);
}

.ws-item-actions {
  display: flex;
  align-items: center;
  gap: 2px;
}

.ws-rename {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
}

.btn-icon {
  background: none;
  border: 1px solid transparent;
  border-radius: 5px;
  padding: 3px 5px;
  cursor: pointer;
  color: var(--text-muted);
  font-size: 13px;
}

.btn-icon:hover {
  border-color: var(--border-color);
  background-color: var(--bg-panel);
  color: var(--text-main);
}

.btn-xs {
  padding: 4px 8px;
  font-size: 12px;
}

.side-empty {
  font-size: 12.5px;
  color: var(--text-muted);
  line-height: 1.45;
  padding: 6px 2px;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
</style>
