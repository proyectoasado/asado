<template>
  <div class="editor-wrapper">
    <div ref="editorContainer" class="editor-container"></div>
    <div v-if="!filesStore.activeTab" class="editor-empty-state">
      <div class="empty-message">
        <p>No hay ningún archivo abierto</p>
        <span class="empty-hint">Selecciona un archivo del árbol para comenzar a programar en C23</span>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, watch } from 'vue';
import * as monaco from 'monaco-editor';
// Vite empaqueta el worker de Monaco como un chunk aparte. Sin este
// MonacoEnvironment, el editor intenta crearlo en el hilo principal y avisa
// "You must define a function MonacoEnvironment.getWorker".
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import { useFilesStore } from '@/apps/ide/stores/files';
import { usePreferencesStore } from '@/shared/stores/preferences';
import { checkSyntax, initSyntaxChecker, isSyntaxCheckerReady } from '@/apps/ide/utils/syntaxChecker';
import { formatCode } from '@/apps/ide/utils/formatter';

self.MonacoEnvironment = {
  getWorker() {
    return new EditorWorker();
  }
};

const props = defineProps({
  theme: { type: String, default: 'vs-dark' },
  readOnly: { type: Boolean, default: false }
});

const emit = defineEmits(['save', 'syntax-status']);

const editorContainer = ref(null);
let editorInstance = null;
let currentModel = null;
let syntaxCheckTimeout = null;
let syntaxRequestId = 0;
let syntaxInitFailed = false;

const filesStore = useFilesStore();
const prefs = usePreferencesStore();

function isCSource(path) {
  return /\.(c|h)$/i.test(path || '');
}

function emitSyntaxStatus(status) {
  emit('syntax-status', {
    state: status.state || 'idle',
    count: status.count || 0,
    message: status.message || ''
  });
}

function clearSyntaxMarkers() {
  if (currentModel) {
    monaco.editor.setModelMarkers(currentModel, 'c23-syntax', []);
  }
}

// Traduce los diagnósticos de Tree-sitter a markers de Monaco. Se clampean
// líneas y columnas porque el análisis puede terminar con un buffer distinto
// al que se está mostrando.
function toMarkers(diagnostics, model) {
  const lineCount = model.getLineCount();
  return diagnostics.map((diagnostic) => {
    const startLine = Math.min(Math.max(diagnostic.line, 1), lineCount);
    const endLine = Math.min(Math.max(diagnostic.endLine ?? startLine, startLine), lineCount);
    const startMaxColumn = model.getLineMaxColumn(startLine);
    const endMaxColumn = model.getLineMaxColumn(endLine);
    let startColumn = Math.min(Math.max(diagnostic.column, 1), startMaxColumn);
    let endColumn = Math.min(Math.max(diagnostic.endColumn ?? startColumn, 1), endMaxColumn);

    // Los nodos "missing" de Tree-sitter son de longitud cero: se marca el
    // carácter anterior para que el error sea visible.
    if (endLine === startLine && endColumn <= startColumn) {
      if (startColumn < startMaxColumn) {
        endColumn = startColumn + 1;
      } else if (startColumn > 1) {
        startColumn -= 1;
        endColumn = startColumn + 1;
      }
    }

    return {
      startLineNumber: startLine,
      startColumn,
      endLineNumber: endLine,
      endColumn,
      message: diagnostic.message,
      severity: monaco.MarkerSeverity.Error,
      source: 'Tree-sitter C'
    };
  });
}

async function runSyntaxCheck(code, requestId) {
  if (!prefs.syntaxCheckEnabled) {
    clearSyntaxMarkers();
    emitSyntaxStatus({ state: 'disabled', message: 'Chequeo de sintaxis desactivado.' });
    return;
  }

  if (!isCSource(filesStore.activePath) || !currentModel) {
    clearSyntaxMarkers();
    emitSyntaxStatus({ state: 'idle' });
    return;
  }

  if (!isSyntaxCheckerReady() && !syntaxInitFailed) {
    emitSyntaxStatus({ state: 'loading', message: 'Cargando verificador de sintaxis...' });
    try {
      await initSyntaxChecker();
    } catch {
      syntaxInitFailed = true;
    }
  }

  if (requestId !== syntaxRequestId || !prefs.syntaxCheckEnabled) return;

  if (syntaxInitFailed || !isSyntaxCheckerReady()) {
    clearSyntaxMarkers();
    emitSyntaxStatus({
      state: 'unavailable',
      message: 'No se pudo cargar el verificador de sintaxis (Tree-sitter).'
    });
    return;
  }

  const model = currentModel;
  if (!model) return;

  const diagnostics = checkSyntax(code);
  if (requestId !== syntaxRequestId || model !== currentModel) return;

  const markers = toMarkers(diagnostics, model);
  monaco.editor.setModelMarkers(model, 'c23-syntax', markers);
  emitSyntaxStatus(
    markers.length > 0
      ? {
          state: 'error',
          count: markers.length,
          message: `${markers.length} error${markers.length === 1 ? '' : 'es'} de sintaxis detectado${markers.length === 1 ? '' : 's'}.`
        }
      : { state: 'ok', count: 0, message: 'Sintaxis correcta.' }
  );
}

// Debounce del chequeo: cada programación invalida la anterior para que solo
// corra el último estado del buffer.
function triggerSyntaxCheck(code, delay = 400) {
  syntaxRequestId++;
  const requestId = syntaxRequestId;

  if (syntaxCheckTimeout) clearTimeout(syntaxCheckTimeout);

  if (!prefs.syntaxCheckEnabled) {
    clearSyntaxMarkers();
    emitSyntaxStatus({ state: 'disabled', message: 'Chequeo de sintaxis desactivado.' });
    return;
  }

  if (!isCSource(filesStore.activePath) || !currentModel) {
    clearSyntaxMarkers();
    emitSyntaxStatus({ state: 'idle' });
    return;
  }

  syntaxCheckTimeout = setTimeout(() => {
    runSyntaxCheck(code, requestId);
  }, delay);
}

async function formatDocument() {
  if (!editorInstance || props.readOnly) return;
  const model = editorInstance.getModel();
  if (!model) return;

  try {
    const formatted = await formatCode(model.getValue(), prefs.formatStyle);
    // Si mientras formateaba se cambió de pestaña, no se pisa el modelo nuevo.
    if (editorInstance.getModel() !== model) return;

    const previousPosition = editorInstance.getPosition();
    editorInstance.pushUndoStop();
    editorInstance.executeEdits('c23-formatter', [{
      range: model.getFullModelRange(),
      text: formatted,
      forceMoveMarkers: true
    }]);
    editorInstance.pushUndoStop();

    if (previousPosition) {
      const line = Math.min(previousPosition.lineNumber, model.getLineCount());
      editorInstance.setPosition({
        lineNumber: line,
        column: Math.min(previousPosition.column, model.getLineMaxColumn(line))
      });
    }
  } catch (err) {
    console.warn('[formatter] Error al formatear:', err);
  }
}

defineExpose({ formatDocument });

function setupMonaco() {
  if (!editorContainer.value) return;

  editorInstance = monaco.editor.create(editorContainer.value, {
    theme: props.theme,
    fontSize: 14,
    fontFamily: 'var(--font-mono)',
    tabSize: 4,
    insertSpaces: true,
    readOnly: props.readOnly,
    automaticLayout: true,
    minimap: { enabled: true },
    scrollBeyondLastLine: false,
    lineNumbers: 'on',
    renderWhitespace: 'selection',
    contextmenu: true
  });

  // Atajo Ctrl+S
  editorInstance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
    emit('save');
  });

  // Acción de formateo
  editorInstance.addAction({
    id: 'format-c23',
    label: 'Formatear documento C23',
    keybindings: [monaco.KeyMod.Shift | monaco.KeyMod.Alt | monaco.KeyCode.KeyF],
    run: () => formatDocument()
  });

  // Manejar cambios de texto
  editorInstance.onDidChangeModelContent(() => {
    if (!currentModel || !filesStore.activeKey) return;
    const value = editorInstance.getValue();
    filesStore.updateTabContent(filesStore.activeKey, value);
    triggerSyntaxCheck(value);
  });

  // Cargar archivo activo si ya existe
  if (filesStore.activeTab) {
    loadTabContent(filesStore.activeTab);
  } else {
    emitSyntaxStatus({ state: 'idle' });
  }
}

function loadTabContent(tab) {
  if (!editorInstance) return;

  // Monaco no trae un lenguaje "c": cpp es el más cercano (mismos comentarios,
  // tipos y palabras clave de C) y evita que el archivo quede sin resaltado.
  const language = isCSource(tab.path) ? 'cpp' : 'plaintext';

  // Si ya existía un modelo, destruirlo limpiamente
  if (currentModel) {
    currentModel.dispose();
  }

  currentModel = monaco.editor.createModel(tab.content, language);
  editorInstance.setModel(currentModel);
  triggerSyntaxCheck(tab.content, 0);
}

// Observar cambio de pestaña activa. Se mira la clave y no la ruta: un
// archivo compartido puede tener la misma ruta que uno propio.
watch(() => filesStore.activeKey, () => {
  if (filesStore.activeTab) {
    loadTabContent(filesStore.activeTab);
  } else if (currentModel) {
    currentModel.dispose();
    currentModel = null;
    editorInstance?.setModel(null);
    syntaxRequestId++;
    emitSyntaxStatus({ state: 'idle' });
  }
});

// Los archivos compartidos por estudiantes se abren en solo lectura.
watch(() => props.readOnly, (readOnly) => {
  editorInstance?.updateOptions({ readOnly });
});

// Observar cambio de tema (claro/oscuro) desde el menú de usuario
watch(() => props.theme, (newTheme) => {
  if (editorInstance) {
    monaco.editor.setTheme(newTheme);
  }
});

// Activar/desactivar el chequeo de sintaxis desde el menú de usuario
watch(() => prefs.syntaxCheckEnabled, (enabled) => {
  if (enabled) {
    triggerSyntaxCheck(currentModel?.getValue() ?? '', 0);
  } else {
    syntaxRequestId++;
    if (syntaxCheckTimeout) clearTimeout(syntaxCheckTimeout);
    clearSyntaxMarkers();
    emitSyntaxStatus({ state: 'disabled', message: 'Chequeo de sintaxis desactivado.' });
  }
});

onMounted(() => {
  setupMonaco();
  window.addEventListener('resize', handleResize);
});

function handleResize() {
  editorInstance?.layout();
}

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleResize);
  syntaxRequestId++;
  if (syntaxCheckTimeout) clearTimeout(syntaxCheckTimeout);
  if (currentModel) currentModel.dispose();
  if (editorInstance) editorInstance.dispose();
});
</script>

<style scoped>
.editor-wrapper {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  display: flex;
}

.editor-container {
  width: 100%;
  height: 100%;
}

.editor-empty-state {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: var(--bg-dark);
  color: var(--text-muted);
  text-align: center;
  pointer-events: none;
}

.empty-message p {
  font-size: 16px;
  font-weight: 500;
  margin-bottom: 6px;
  color: var(--text-main);
}

.empty-hint {
  font-size: 13px;
}
</style>
