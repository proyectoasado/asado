<template>
  <div class="file-tree-container">
    <!-- Docentes con cursos: alternar entre sus archivos y los compartidos -->
    <div v-if="coursesStore.canViewShared" class="tree-view-switch" role="tablist">
      <button
        role="tab"
        :aria-selected="!sharedView"
        :class="{ active: !sharedView }"
        @click="coursesStore.setSidebarView('workspace')"
      >
        Mis archivos
      </button>
      <button
        role="tab"
        :aria-selected="sharedView"
        :class="{ active: sharedView }"
        @click="coursesStore.setSidebarView('shared')"
      >
        Compartidos
      </button>
    </div>

    <div v-if="sharedView" class="file-tree-header">
      <span class="tree-header-title">COMPARTIDOS CONMIGO</span>
      <div class="tree-header-actions">
        <button class="btn-tool" title="Actualizar archivos compartidos" @click="coursesStore.loadSharedFiles">
          🔄
        </button>
        <button class="btn-tool" title="Ocultar la lista de archivos" @click="$emit('hide')">
          «
        </button>
      </div>
    </div>

    <div v-if="sharedView" class="file-tree-body">
      <SharedFilesTree />
    </div>

    <div v-if="!sharedView" class="file-tree-header">
      <span class="tree-header-title">ARCHIVOS</span>
      <div class="tree-header-actions">
        <button class="btn-tool" title="Nuevo archivo" @click="$emit('new-file')">
          +📄
        </button>
        <button class="btn-tool" title="Nueva carpeta" @click="$emit('new-folder')">
          +📁
        </button>
        <button class="btn-tool" title="Descargar proyecto en ZIP" @click="filesStore.downloadZip">
          ⬇️
        </button>
        <button class="btn-tool" title="Actualizar árbol" @click="refresh">
          🔄
        </button>
        <button class="btn-tool" title="Ocultar la lista de archivos" @click="$emit('hide')">
          «
        </button>
      </div>
    </div>

    <!-- Soltar en el espacio libre del árbol mueve el elemento a la raíz -->
    <div
      v-if="!sharedView"
      class="file-tree-body"
      :class="{ 'drag-over-root': rootDragOver }"
      @dragover="handleRootDragOver"
      @dragleave="handleRootDragLeave"
      @drop="handleRootDrop"
    >
      <div v-if="filesStore.isLoading" class="tree-loading">
        <LoadingSpinner text="Cargando..." size="sm" />
      </div>

      <div v-else-if="filesStore.fileTree.length === 0" class="tree-empty">
        <p>No hay archivos</p>
        <button class="btn btn-secondary btn-sm" @click="$emit('new-file')">
          Crear archivo
        </button>
      </div>

      <div v-else class="tree-items">
        <FileTreeItem
          v-for="node in filesStore.fileTree"
          :key="node.path"
          :node="node"
          :depth="0"
          @create-in="$emit('create-in', $event)"
          @rename="$emit('rename', $event)"
          @delete="$emit('delete', $event)"
          @move="$emit('move', $event)"
        />
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useFilesStore } from '@/apps/ide/stores/files';
import { useCoursesStore } from '@/apps/ide/stores/courses';
import SharedFilesTree from '@/apps/ide/components/SharedFilesTree.vue';
import { draggedPath, canDropInto } from '@/apps/ide/composables/treeDrag';
import FileTreeItem from '@/apps/ide/components/FileTreeItem.vue';
import LoadingSpinner from '@/shared/components/LoadingSpinner.vue';

const emit = defineEmits(['new-file', 'new-folder', 'create-in', 'rename', 'delete', 'move', 'hide']);

const filesStore = useFilesStore();
const coursesStore = useCoursesStore();
const rootDragOver = ref(false);
const sharedView = computed(() => coursesStore.sidebarView === 'shared');

// Recargar también trae qué archivos tiene compartidos el estudiante.
function refresh() {
  filesStore.fetchFiles();
  coursesStore.loadStudentShares();
}

// Los nodos cortan la propagación cuando aceptan el drop, así que estos
// handlers solo actúan sobre el espacio libre del árbol.
function handleRootDragOver(event) {
  if (!canDropInto('')) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  rootDragOver.value = true;
}

function handleRootDragLeave(event) {
  if (!event.currentTarget.contains(event.relatedTarget)) rootDragOver.value = false;
}

function handleRootDrop(event) {
  const source = draggedPath.value;
  rootDragOver.value = false;
  if (!canDropInto('', source)) return;
  event.preventDefault();
  draggedPath.value = '';
  emit('move', { source, target: '' });
}
</script>

<style scoped>
.file-tree-container {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  background-color: var(--bg-dark);
  user-select: none;
}

.file-tree-header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 4px 8px;
  padding: 8px 12px;
  background-color: var(--bg-darker);
  border-bottom: 1px solid var(--border-color);
}

.tree-view-switch {
  display: flex;
  gap: 2px;
  padding: 6px 8px 0;
  background-color: var(--bg-darker);
}

.tree-view-switch button {
  flex: 1;
  padding: 5px 6px;
  background: none;
  border: none;
  border-bottom: 2px solid transparent;
  font: inherit;
  font-size: 12px;
  color: var(--text-muted);
  cursor: pointer;
}

.tree-view-switch button:hover {
  color: var(--text-main);
}

.tree-view-switch button.active {
  color: var(--accent);
  border-bottom-color: var(--accent);
  font-weight: 600;
}

.tree-header-title {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.05em;
  color: var(--text-muted);
}

.tree-header-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.file-tree-body {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 6px 4px;
}

.file-tree-body.drag-over-root {
  background-color: color-mix(in srgb, var(--accent) 8%, transparent);
  outline: 1px dashed var(--accent);
  outline-offset: -2px;
}

.tree-loading,
.tree-empty {
  padding: 20px 12px;
  text-align: center;
  color: var(--text-muted);
  font-size: 13px;
}

.tree-empty p {
  margin-bottom: 8px;
}
</style>
