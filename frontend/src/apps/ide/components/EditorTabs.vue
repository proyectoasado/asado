<template>
  <div class="tabs-bar">
    <!-- Con la lista de archivos oculta, este botón la vuelve a mostrar -->
    <button
      v-if="!prefs.sidebarVisible"
      class="btn-tool btn-show-sidebar"
      title="Mostrar la lista de archivos"
      @click="prefs.sidebarVisible = true"
    >
      📁 »
    </button>
    <div class="tabs-scroll">
      <div
        v-for="tab in filesStore.openTabs"
        :key="tab.key"
        class="tab-item"
        :class="{ active: tab.key === filesStore.activeKey, 'shared-tab': tab.shared }"
        @click="filesStore.activeKey = tab.key"
      >
        <span class="tab-icon">{{ getFileIcon(tab.path) }}</span>
        <span class="tab-title" :title="tabTitle(tab)">{{ getFileName(tab.path) }}</span>
        <span
          v-if="tab.shared"
          class="tab-shared"
          :title="`Compartido por ${tab.shared.studentUsername} (${tab.shared.courseName}) — solo lectura`"
        >🔒 {{ tab.shared.studentUsername }}</span>
        <span v-if="tab.isDirty" class="tab-dirty" title="Cambios sin guardar">●</span>
        <button class="tab-close" title="Cerrar pestaña" @click.stop="handleClose(tab)">
          &times;
        </button>
      </div>
    </div>

    <!-- Barra de estado de las pestañas: formateo y chequeo de sintaxis -->
    <div class="tabs-status">
      <button
        class="btn-tool btn-format"
        :disabled="!filesStore.activeTab || filesStore.activeIsShared"
        title="Formatear el archivo actual (Shift+Alt+F)"
        @click="$emit('format')"
      >
        🧹 Formatear
      </button>
      <span
        v-if="syntaxText"
        class="syntax-badge"
        :class="`syntax-${syntaxState}`"
        :title="syntaxStatus.message || syntaxText"
      >
        {{ syntaxText }}
      </span>
      <span class="tabs-lang">ISO C23 + utilidades.h</span>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { useFilesStore } from '@/apps/ide/stores/files';
import { usePreferencesStore } from '@/shared/stores/preferences';

const props = defineProps({
  syntaxStatus: {
    type: Object,
    default: () => ({ state: 'idle', count: 0, message: '' })
  }
});

defineEmits(['format']);

const filesStore = useFilesStore();
const prefs = usePreferencesStore();

const syntaxState = computed(() => props.syntaxStatus?.state || 'idle');
const syntaxText = computed(() => {
  const status = props.syntaxStatus || {};
  switch (status.state) {
    case 'disabled':
      return 'Sintaxis desactivada';
    case 'loading':
      return '⏳ Verificando...';
    case 'ok':
      return '✓ Sintaxis OK';
    case 'error': {
      const count = status.count || 0;
      return `✗ ${count} error${count === 1 ? '' : 'es'} de sintaxis`;
    }
    case 'unavailable':
      return '⚠ Verificador no disponible';
    default:
      return '';
  }
});

function getFileName(path) {
  const parts = path.split('/');
  return parts[parts.length - 1];
}

function tabTitle(tab) {
  return tab.shared ? `${tab.path} — ${tab.shared.studentUsername} (solo lectura)` : tab.path;
}

function getFileIcon(path) {
  if (path.endsWith('.c')) return '📄';
  if (path.endsWith('.h')) return '📋';
  return '📝';
}

function handleClose(tab) {
  if (tab.isDirty && !prefs.autoSave) {
    if (!confirm(`El archivo "${tab.path}" tiene cambios sin guardar. ¿Cerrar de todos modos?`)) {
      return;
    }
  }
  filesStore.closeTab(tab.key);
}
</script>

<style scoped>
.tabs-bar {
  display: flex;
  align-items: stretch;
  background-color: var(--bg-darkest);
  border-bottom: 1px solid var(--border-color);
  min-height: 36px;
  flex-shrink: 0;
}

.btn-show-sidebar {
  flex-shrink: 0;
  padding: 0 10px;
  border-right: 1px solid var(--border-color);
  border-radius: 0;
}

.tabs-scroll {
  display: flex;
  align-items: stretch;
  gap: 1px;
  overflow-x: auto;
  overflow-y: hidden;
  flex: 1;
  min-width: 0;
  scrollbar-width: thin;
}

.tab-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 14px;
  background-color: var(--bg-darker);
  color: var(--text-muted);
  font-size: 13px;
  border-right: 1px solid var(--border-color);
  cursor: pointer;
  user-select: none;
  transition: background-color 0.1s ease;
  white-space: nowrap;
}

.tab-item:hover {
  background-color: var(--bg-dark);
  color: var(--text-main);
}

.tab-item.active {
  background-color: var(--bg-dark);
  color: var(--text-main);
  border-bottom: 2px solid var(--accent);
}

.tab-icon {
  font-size: 14px;
}

.tab-dirty {
  color: var(--warning);
  font-size: 10px;
}

.tab-shared {
  font-size: 11px;
  color: var(--warning);
}

.tab-item.shared-tab .tab-title {
  font-style: italic;
}

.tab-close {
  background: none;
  border: none;
  color: var(--text-muted);
  font-size: 14px;
  padding: 0 4px;
  border-radius: 4px;
  cursor: pointer;
  line-height: 1;
}

.tab-close:hover {
  background-color: rgba(239, 68, 68, 0.2);
  color: var(--danger);
}

/* En tema claro la pestaña activa debe ser la más clara, no la inactiva. */
:global(body.light-theme) .tab-item {
  background-color: #f2efea;
}

:global(body.light-theme) .tab-item.active {
  background-color: #ffffff;
}

.tabs-status {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 10px;
  border-left: 1px solid var(--border-color);
  flex-shrink: 0;
  white-space: nowrap;
}

.btn-format {
  font-size: 11px;
  padding: 2px 8px;
}

.btn-format:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.syntax-badge {
  font-size: 11px;
  font-weight: 500;
}

.syntax-ok {
  color: var(--success);
}

.syntax-error {
  color: var(--danger);
}

.syntax-loading,
.syntax-unavailable {
  color: var(--warning);
}

.syntax-disabled,
.syntax-idle {
  color: var(--text-muted);
}

.tabs-lang {
  font-size: 11px;
  color: var(--text-muted);
  opacity: 0.8;
}
</style>
