<template>
  <div ref="wrapRef" class="editor-wrap" :class="{ 'editor-fill': fill }">
    <div id="query-editor" ref="containerRef"></div>
  </div>
</template>

<script setup>
// Editor SQL de Pampero SQL: Monaco (el mismo editor que el upstream y que el
// IDE de asado) con el autocompletado del upstream: columnas después de
// "tabla." o "alias.", columnas de las tablas en uso, tablas y palabras clave.
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import { extractTablesInScope, getKeywordsForPlatform, quoteIdentifier } from '../utils/sql';

self.MonacoEnvironment = {
  getWorker() {
    return new EditorWorker();
  }
};

const EDITOR_HEIGHT_KEY = 'websql_editor_height';

const props = defineProps({
  dark: { type: Boolean, default: false },
  fontSize: { type: Number, default: 14 },
  // Ocupar todo el alto del panel (la vista de asado). Si no, el alto
  // se ajusta arrastrando el borde inferior y se recuerda.
  fill: { type: Boolean, default: false },
  // Devuelve { platform, schema } de la conexión actual (schema puede ser null).
  context: { type: Function, required: true },
  // Pide el esquema si todavía no llegó (para que las sugerencias lo tengan).
  requestSchema: { type: Function, default: () => {} }
});
const emit = defineEmits(['run']);

const wrapRef = ref(null);
const containerRef = ref(null);
let editor = null;
let resizeObserver = null;

// El proveedor de sugerencias es global para el lenguaje "sql": se registra
// una vez y consulta el contexto del editor que esté montado.
let activeContext = null;
let providerRegistered = false;

function registerCompletionProvider() {
  if (providerRegistered) return;
  providerRegistered = true;
  monaco.languages.registerCompletionItemProvider('sql', {
    triggerCharacters: [' ', '.', '('],
    provideCompletionItems(model, position) {
      if (!activeContext) return { suggestions: [] };
      const { platform, schema } = activeContext.context();
      const wordInfo = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: wordInfo.startColumn,
        endColumn: wordInfo.endColumn
      };
      const lineText = model.getValueInRange({
        startLineNumber: position.lineNumber, startColumn: 1,
        endLineNumber: position.lineNumber, endColumn: position.column
      });
      const fullSql = model.getValue();
      const suggestions = [];
      const KW = monaco.languages.CompletionItemKind;
      const SNIPPET_RULE = monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet;

      // Si el esquema todavía no llegó, se vuelve a pedir para las próximas.
      if (!schema) activeContext.requestSchema();
      const tables = schema ? schema.tables : [];

      // Columnas después de "alias." o "tabla."
      const dotMatch = lineText.match(/(\w+)\.\w*$/);
      if (dotMatch) {
        const prefix = dotMatch[1].toLowerCase();
        const tablesInScope = extractTablesInScope(fullSql, tables);
        const tableObj = tablesInScope.get(prefix) || tables.find((t) => t.name.toLowerCase() === prefix);
        if (tableObj) {
          for (const col of tableObj.columns) {
            const quoted = quoteIdentifier(col.name, platform);
            suggestions.push({
              label: col.name,
              kind: KW.Field,
              insertText: quoted,
              detail: col.type + (quoted !== col.name ? '  [ ]' : ''),
              documentation: `${tableObj.name}.${col.name}`,
              sortText: `0_${col.name}`,
              range
            });
          }
        }
        return { suggestions };
      }

      // Columnas de las tablas en uso (FROM/JOIN ya escritos)
      const tablesInScope = extractTablesInScope(fullSql, tables);
      const seenColumns = new Set();
      for (const tableObj of tablesInScope.values()) {
        for (const col of tableObj.columns) {
          if (seenColumns.has(col.name)) continue;
          seenColumns.add(col.name);
          const quoted = quoteIdentifier(col.name, platform);
          suggestions.push({
            label: col.name,
            kind: KW.Field,
            insertText: quoted,
            detail: `${tableObj.name} · ${col.type}` + (quoted !== col.name ? '  [ ]' : ''),
            documentation: `${tableObj.name}.${col.name}`,
            sortText: `1_${col.name}`,
            range
          });
        }
      }

      // Todas las tablas
      for (const table of tables) {
        const quoted = quoteIdentifier(table.name, platform);
        suggestions.push({
          label: table.name,
          kind: KW.Class,
          insertText: quoted,
          detail: (table.schema || 'tabla') + (quoted !== table.name ? '  [ ]' : ''),
          documentation: `${table.schema ? table.schema + '.' : ''}${table.name}`,
          sortText: `2_${table.name}`,
          range
        });
      }

      // Palabras clave y funciones
      for (const kw of getKeywordsForPlatform(platform)) {
        suggestions.push({
          label: kw.label,
          kind: kw.snippet ? KW.Function : KW.Keyword,
          insertText: kw.snippet || kw.label,
          insertTextRules: kw.snippet ? SNIPPET_RULE : undefined,
          detail: kw.detail || '',
          sortText: `3_${kw.label}`,
          range
        });
      }
      return { suggestions };
    }
  });
}

// Como en SSMS: con texto seleccionado se ejecuta solo eso.
function getQueryToRun() {
  if (!editor) return '';
  const selection = editor.getSelection();
  const model = editor.getModel();
  if (selection && model && !selection.isEmpty()) return model.getValueInRange(selection);
  return editor.getValue();
}

function setValue(text) {
  if (!editor) return;
  editor.setValue(text);
  editor.focus();
}

function insert(text) {
  if (!editor) return;
  editor.trigger('keyboard', 'type', { text });
  editor.focus();
}

function focus() {
  editor?.focus();
}

defineExpose({ getQueryToRun, setValue, insert, focus });

onMounted(() => {
  applyStoredHeight();

  editor = monaco.editor.create(containerRef.value, {
    value: 'SELECT 1 AS ok;',
    language: 'sql',
    theme: props.dark ? 'vs-dark' : 'vs',
    minimap: { enabled: false },
    fontSize: props.fontSize,
    fontFamily: "'Cascadia Code', Consolas, 'Courier New', monospace",
    lineNumbers: 'on',
    automaticLayout: true,
    scrollBeyondLastLine: false,
    wordWrap: 'off',
    tabSize: 2,
    suggestOnTriggerCharacters: true,
    quickSuggestions: { other: true, comments: false, strings: false },
    suggestSelection: 'first',
    acceptSuggestionOnEnter: 'smart',
    padding: { top: 10, bottom: 10 },
    renderLineHighlight: 'line',
    scrollbar: { verticalScrollbarSize: 6, horizontalScrollbarSize: 6 },
    fixedOverflowWidgets: true
  });
  editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => emit('run'));

  activeContext = { context: props.context, requestSchema: props.requestSchema };
  registerCompletionProvider();

  // El alto del editor se ajusta arrastrando el borde inferior y se recuerda.
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver((entries) => {
      if (props.fill) return;
      for (const entry of entries) {
        const height = Math.round(entry.contentRect.height);
        if (height >= 180) {
          try {
            localStorage.setItem(EDITOR_HEIGHT_KEY, String(height));
          } catch {
            // preferencia opcional
          }
        }
      }
    });
    resizeObserver.observe(wrapRef.value);
  }
});

function applyStoredHeight() {
  if (!wrapRef.value) return;
  if (props.fill) {
    wrapRef.value.style.height = '';
    return;
  }
  const stored = parseInt(localStorage.getItem(EDITOR_HEIGHT_KEY), 10);
  wrapRef.value.style.height = Number.isFinite(stored) && stored >= 180 ? `${stored}px` : '';
}

watch(() => props.fill, applyStoredHeight);
watch(() => props.dark, (dark) => monaco.editor.setTheme(dark ? 'vs-dark' : 'vs'));
watch(() => props.fontSize, (size) => editor?.updateOptions({ fontSize: size }));

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  if (activeContext?.context === props.context) activeContext = null;
  editor?.dispose();
  editor = null;
});
</script>
