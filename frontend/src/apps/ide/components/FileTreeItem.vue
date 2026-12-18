<template>
  <!-- No usar la clase "tree-node": style.css (heredado del frontend anterior)
       la define global como display: flex en fila y ponía los hijos al costado
       de la carpeta en lugar de debajo. -->
  <div class="tree-item">
    <div
      class="tree-row"
      :class="{
        active: !node.is_folder && !filesStore.activeIsShared && node.path === filesStore.activePath,
        'is-folder': node.is_folder,
        'drag-over': isDragOver,
        dragging: draggedPath === node.path
      }"
      :style="{ paddingLeft: `${depth * 14 + 10}px` }"
      draggable="true"
      @click="handleClick"
      @dragstart="handleDragStart"
      @dragend="handleDragEnd"
      @dragover="handleDragOver"
      @dragleave="isDragOver = false"
      @drop="handleDrop"
    >
      <span v-if="node.is_folder" class="folder-arrow">
        {{ isOpen ? '▼' : '▶' }}
      </span>
      <span class="tree-icon">{{ getIcon() }}</span>
      <span class="tree-name" :title="node.path">{{ node.name }}</span>
      <span
        v-if="isSharedFile"
        class="tree-shared-mark"
        :title="sharedTitle"
      >🔗</span>

      <!-- Acciones en hover -->
      <div class="tree-actions">
        <button
          v-if="node.is_folder"
          class="tree-btn"
          title="Nuevo archivo en esta carpeta"
          @click.stop="$emit('create-in', node.path)"
        >
          +
        </button>
        <button
          v-if="canShare"
          class="tree-btn"
          :class="{ 'shared-active': isSharedFile }"
          :title="shareButtonTitle"
          @click.stop="handleShare"
        >
          {{ isSharedFile && !manyCourses ? '🚫' : '📤' }}
        </button>
        <button
          class="tree-btn"
          title="Renombrar"
          @click.stop="$emit('rename', node)"
        >
          ✏️
        </button>
        <button
          class="tree-btn btn-delete"
          title="Eliminar"
          @click.stop="$emit('delete', node)"
        >
          🗑️
        </button>
      </div>
    </div>

    <!-- Hijos si es carpeta abierta -->
    <div v-if="node.is_folder && isOpen && node.children?.length" class="tree-children">
      <FileTreeItem
        v-for="child in node.children"
        :key="child.path"
        :node="child"
        :depth="depth + 1"
        @create-in="$emit('create-in', $event)"
        @rename="$emit('rename', $event)"
        @delete="$emit('delete', $event)"
        @move="$emit('move', $event)"
      />
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useAuthStore } from '@/shared/stores/auth';
import { useFilesStore } from '@/apps/ide/stores/files';
import { useCoursesStore } from '@/apps/ide/stores/courses';
import { draggedPath, canDropInto } from '@/apps/ide/composables/treeDrag';

const props = defineProps({
  node: { type: Object, required: true },
  depth: { type: Number, default: 0 }
});

const emit = defineEmits(['create-in', 'rename', 'delete', 'move']);

const authStore = useAuthStore();
const filesStore = useFilesStore();
const coursesStore = useCoursesStore();
const isOpen = ref(true);
const isDragOver = ref(false);
let expandTimer = null;

// Drag & drop como en el frontend anterior: cualquier nodo se arrastra y solo
// las carpetas aceptan el drop. Soltar sobre un archivo lo mueve a la carpeta
// de ese archivo, que es lo que espera quien apunta "al lado de" otro archivo.
function dropTarget() {
  return props.node.is_folder
    ? props.node.path
    : props.node.path.split('/').slice(0, -1).join('/');
}

function handleDragStart(event) {
  draggedPath.value = props.node.path;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', props.node.path);
}

function handleDragEnd() {
  draggedPath.value = '';
  isDragOver.value = false;
}

function handleDragOver(event) {
  if (!canDropInto(dropTarget())) return;
  event.preventDefault();
  event.stopPropagation();
  event.dataTransfer.dropEffect = 'move';
  isDragOver.value = true;

  // Una carpeta cerrada se abre si el arrastre se queda encima un momento.
  if (props.node.is_folder && !isOpen.value && !expandTimer) {
    expandTimer = setTimeout(() => {
      if (isDragOver.value) isOpen.value = true;
      expandTimer = null;
    }, 600);
  }
}

function handleDrop(event) {
  const source = draggedPath.value;
  const target = dropTarget();
  isDragOver.value = false;
  if (!canDropInto(target, source)) return;
  event.preventDefault();
  event.stopPropagation();
  draggedPath.value = '';
  emit('move', { source, target });
}

function handleClick() {
  if (props.node.is_folder) {
    isOpen.value = !isOpen.value;
  } else {
    try {
      filesStore.openFile(props.node.path);
    } catch (err) {
      alert(err.message);
    }
  }
}

// Solo comparten los estudiantes con algún curso activo, y solo archivos (no
// carpetas). Sin curso no se muestra nada sobre compartir.
const canShare = computed(() => coursesStore.hasCourses && authStore.isStudent && !props.node.is_folder);
const isSharedFile = computed(() => canShare.value && coursesStore.isShared(props.node.path));
// Con varios cursos el botón abre la ventana para elegir con cuáles.
const manyCourses = computed(() => coursesStore.studentCourses.length > 1);
const sharedTitle = computed(() => {
  const names = coursesStore.courseNames(props.node.path);
  return names.length ? `Compartido con los docentes de ${names.join(', ')}` : 'Compartido con los docentes';
});
const shareButtonTitle = computed(() => {
  if (manyCourses.value) return 'Elegir con qué cursos compartir';
  return isSharedFile.value ? 'Dejar de compartir con los docentes del curso' : 'Compartir con los docentes del curso';
});

async function handleShare() {
  try {
    await coursesStore.toggleShare(props.node.path);
  } catch (err) {
    alert(err.message || 'No se pudo actualizar el archivo compartido.');
  }
}

function getIcon() {
  if (props.node.is_folder) return isOpen.value ? '📂' : '📁';
  if (props.node.path.endsWith('.c')) return '📄';
  if (props.node.path.endsWith('.h')) return '📋';
  return '📝';
}
</script>

<style scoped>
.tree-item {
  display: block;
}

.tree-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-top: 4px;
  padding-bottom: 4px;
  padding-right: 8px;
  font-size: 13px;
  color: var(--text-muted);
  cursor: pointer;
  user-select: none;
  border-radius: 4px;
  position: relative;
}

.tree-row.drag-over {
  background-color: color-mix(in srgb, var(--accent) 30%, transparent);
  outline: 1px dashed var(--accent);
}

.tree-row.dragging {
  opacity: 0.5;
}

.tree-row:hover {
  background-color: var(--bg-panel);
  color: var(--text-main);
}

/* Mismo resaltado que el frontend anterior; #fff era ilegible en tema claro. */
.tree-row.active {
  background-color: color-mix(in srgb, var(--accent) 15%, transparent);
  box-shadow: inset 2px 0 0 var(--accent);
  color: var(--accent);
  font-weight: 500;
}

.folder-arrow {
  font-size: 9px;
  color: var(--text-muted);
  width: 12px;
}

.tree-icon {
  font-size: 14px;
}

.tree-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tree-shared-mark {
  font-size: 11px;
  flex-shrink: 0;
}

.tree-row:hover .tree-shared-mark {
  display: none;
}

.tree-actions {
  display: none;
  align-items: center;
  gap: 4px;
}

.tree-row:hover .tree-actions {
  display: flex;
}

.tree-btn {
  background: none;
  border: none;
  color: var(--text-muted);
  font-size: 12px;
  cursor: pointer;
  padding: 2px 4px;
  border-radius: 3px;
}

.tree-btn:hover {
  background-color: var(--bg-dark);
  color: var(--text-main);
}

.btn-delete:hover {
  color: var(--danger);
}
</style>
