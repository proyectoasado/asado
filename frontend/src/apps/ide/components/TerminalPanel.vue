<template>
  <div class="terminal-panel">
    <div class="panel-header terminal-header">
      <div class="terminal-header-title">
        <span class="terminal-icon">❯_</span>
        <span class="terminal-title-text">Terminal</span>
        <span v-if="terminalStore.runningFile" class="terminal-file-badge">
          {{ terminalStore.runningFile }}
        </span>
        <span class="terminal-status-badge" :class="statusClass">
          {{ terminalStore.statusText }}
        </span>
        <span v-if="terminalStore.errorsCount > 0" class="badge-error">
          {{ terminalStore.errorsCount }} errores
        </span>
        <span v-if="terminalStore.warningsCount > 0" class="badge-warning">
          {{ terminalStore.warningsCount }} warnings
        </span>
      </div>

      <div class="terminal-header-actions">
        <button class="btn-tool" title="Enviar Ctrl+C (SIGINT) al programa" @click="terminalStore.interrupt">
          ⛔ Ctrl+C
        </button>
        <button class="btn-tool" title="Limpiar salida" @click="clear">
          🧹 Limpiar
        </button>
        <button class="btn-tool" title="Alternar panel (derecha / abajo)" @click="prefs.toggleTerminalLayout">
          ◫
        </button>
      </div>
    </div>

    <div ref="terminalContainer" class="terminal-body"></div>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, computed, watch } from 'vue';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { filtrarTeclaTerminal } from '@/apps/ide/utils/teclasTerminal';
import { useTerminalStore } from '@/apps/ide/stores/terminal';
import { usePreferencesStore } from '@/shared/stores/preferences';

// Temas de xterm con alto contraste. Se cambian desde el menú de usuario.
const DARK_THEME = {
  background: '#121212',
  foreground: '#ece8e2',
  cursor: '#78aad9',
  selectionBackground: '#78aad940',
  black: '#18181b',
  red: '#ef4444',
  green: '#10b981',
  yellow: '#f59e0b',
  blue: '#3b82f6',
  magenta: '#a855f7',
  cyan: '#06b6d4',
  white: '#f4f4f5',
  brightBlack: '#52525b',
  brightRed: '#f87171',
  brightGreen: '#34d399',
  brightYellow: '#fbbf24',
  brightBlue: '#60a5fa',
  brightMagenta: '#c084fc',
  brightCyan: '#22d3ee',
  brightWhite: '#ffffff'
};

const LIGHT_THEME = {
  background: '#ffffff',
  foreground: '#1e1e1e',
  cursor: '#2c6aa3',
  cursorAccent: '#ffffff',
  selectionBackground: '#cfe0f1',
  selectionForeground: '#1e1e1e',
  black: '#0f172a',
  red: '#b91c1c',
  green: '#15803d',
  yellow: '#b45309',
  blue: '#1d4ed8',
  magenta: '#7e22ce',
  cyan: '#0e7490',
  white: '#64748b',
  brightBlack: '#475569',
  brightRed: '#b91c1c',
  brightGreen: '#15803d',
  brightYellow: '#b45309',
  brightBlue: '#1d4ed8',
  brightMagenta: '#7e22ce',
  brightCyan: '#0e7490',
  brightWhite: '#334155'
};

const terminalStore = useTerminalStore();
const prefs = usePreferencesStore();
const terminalContainer = ref(null);

let term = null;
let fitAddon = null;
let resizeObserver = null;

const statusClass = computed(() => {
  if (terminalStore.status === 'running') return 'badge-success';
  if (terminalStore.status === 'compiling') return 'badge-warning';
  return 'badge-muted';
});

function themeForXterm() {
  return prefs.theme === 'light' ? LIGHT_THEME : DARK_THEME;
}

function initTerminal() {
  if (!terminalContainer.value) return;

  term = new Terminal({
    // Sin programa corriendo el cursor queda oculto y quieto (ver
    // applyCursorState): un cursor parpadeando hacía creer que el programa
    // seguía esperando entrada.
    cursorBlink: false,
    cursorInactiveStyle: 'none',
    // xterm mide los caracteres con esta fuente: no acepta variables CSS.
    fontFamily: "'Fira Code', 'Cascadia Code', Consolas, Menlo, monospace",
    fontSize: 13,
    theme: themeForXterm(),
    convertEol: true
  });

  fitAddon = new FitAddon();
  term.loadAddon(fitAddon);

  term.open(terminalContainer.value);
  handleResize();

  // Tildes con tecla muerta: evita enviar dos veces la letra.
  term.attachCustomKeyEventHandler((ev) => filtrarTeclaTerminal(ev));

  // Enviar teclas a la PTY
  term.onData((data) => {
    terminalStore.sendInput(data);
  });

  // Recibir datos de la PTY
  terminalStore.setOnData((data) => {
    term.write(data);
  });
  terminalStore.setOnClear(() => {
    term.reset();
    applyCursorState();
  });

  term.writeln("\x1b[36;1m[IDE Online C23]\x1b[0m Presioná \x1b[32;1m'Ejecutar'\x1b[0m o \x1b[33;1mCtrl+Enter\x1b[0m para compilar.");
  applyCursorState();

  // El panel cambia de tamaño por muchas causas además de la ventana: mover la
  // terminal derecha/abajo, ocultarla/mostrarla o el banner de invitado. Un
  // ResizeObserver sobre el contenedor cubre todos los casos.
  resizeObserver = new ResizeObserver(() => handleResize());
  resizeObserver.observe(terminalContainer.value);
}

// Cursor visible y parpadeando solo mientras el programa corre (puede leer
// de stdin); al terminar o con error de compilación se oculta (DECTCEM).
function applyCursorState() {
  if (!term) return;
  const running = terminalStore.status === 'running';
  term.options.cursorBlink = running;
  term.write(running ? '\x1b[?25h' : '\x1b[?25l');
}

watch(() => terminalStore.status, applyCursorState);

let resizeFrame = 0;
function handleResize() {
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => {
    const el = terminalContainer.value;
    if (!fitAddon || !term || !el) return;
    // Con el panel oculto (display: none) el tamaño es 0 y fit() calcularía
    // dimensiones inválidas: se espera a que vuelva a ser visible.
    if (el.clientWidth === 0 || el.clientHeight === 0) return;
    fitAddon.fit();
    terminalStore.resize(term.cols, term.rows);
  });
}

function clear() {
  if (term) {
    term.clear();
    applyCursorState();
  }
}

// El tema de xterm es independiente del CSS: hay que actualizarlo a mano.
watch(() => prefs.theme, () => {
  if (term) term.options.theme = themeForXterm();
});

onMounted(() => {
  initTerminal();
  terminalStore.connect();
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  cancelAnimationFrame(resizeFrame);
  if (term) term.dispose();
});
</script>

<style scoped>
.terminal-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  background-color: var(--bg-darker);
  overflow: hidden;
}

.terminal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 6px 12px;
  background-color: var(--bg-dark);
  border-bottom: 1px solid var(--border-color);
  font-size: 12px;
}

.terminal-header-title {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
}

/* Con la terminal a la derecha el panel es angosto: los botones no se parten
   en dos líneas y los badges del título ceden espacio. */
.terminal-header-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  white-space: nowrap;
}

.terminal-body {
  flex: 1;
  padding: 4px;
  background-color: var(--bg-darker);
  overflow: hidden;
}

.terminal-icon {
  font-family: var(--font-mono);
  color: var(--accent);
  font-weight: bold;
}

.terminal-file-badge {
  background-color: var(--bg-panel);
  padding: 2px 6px;
  border-radius: 4px;
  font-family: var(--font-mono);
  color: var(--text-main);
}

.terminal-status-badge {
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 11px;
}

.badge-success {
  background-color: rgba(16, 185, 129, 0.2);
  color: var(--success);
}

.badge-warning {
  background-color: rgba(245, 158, 11, 0.2);
  color: var(--warning);
}

.badge-error {
  background-color: rgba(239, 68, 68, 0.2);
  color: var(--danger);
}

.badge-muted {
  background-color: var(--bg-panel);
  color: var(--text-muted);
}
</style>
