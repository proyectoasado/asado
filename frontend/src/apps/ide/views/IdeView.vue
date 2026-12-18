<template>
  <div class="ide-container">
    <!-- Banner superior si es invitado -->
    <GuestBanner />

    <!-- Barra de herramientas superior -->
    <Toolbar
      @open-help="showHelpModal = true"
      @open-about="showAboutModal = true"
      @open-login-modal="showLoginModal = true"
      @open-register-modal="showRegisterModal = true"
      @open-guest-modal="showGuestModal = true"
    />

    <!-- Sin sesión: pantalla de bienvenida en lugar del editor vacío -->
    <div v-if="!authStore.isLoggedIn" class="welcome-screen">
      <div v-if="authStore.isLoading" class="spinner"></div>
      <div v-else class="welcome-card">
        <AsadoLogo width="220px" class="welcome-brand" />
        <p class="welcome-presents">presenta</p>
        <h1>IDE Online <strong>C23</strong></h1>
        <p>Escribí, compilá y ejecutá programas en C23 desde el navegador.</p>
        <div class="welcome-actions">
          <button class="btn btn-primary" @click="showLoginModal = true">Ingresar con tu cuenta de asado</button>
          <button class="btn btn-guest" @click="showGuestModal = true">🎟️ Acceso Invitado</button>
          <button
            v-if="authStore.config.allow_registration"
            class="btn btn-secondary"
            @click="showRegisterModal = true"
          >
            Crear cuenta
          </button>
        </div>
        <div class="welcome-links">
          <router-link to="/">Inicio de asado</router-link>
          <span aria-hidden="true">·</span>
          <router-link to="/novedades">Versión {{ FRONTEND_VERSION }} · Novedades</router-link>
          <span aria-hidden="true">·</span>
          <router-link to="/soporte">¿Problemas para ingresar? Soporte</router-link>
          <span aria-hidden="true">·</span>
          <button type="button" class="link-plain" @click="showAboutModal = true">Acerca de</button>
        </div>
      </div>
    </div>

    <!-- Cuenta sin la app IDE habilitada -->
    <div v-else-if="!ideEnabled" class="welcome-screen">
      <div class="welcome-card">
        <h1>IDE Online <strong>C23</strong></h1>
        <p>Tu cuenta de asado todavía no tiene habilitado el IDE Online C23.</p>
        <AppCodeForm
          class="ide-app-code"
          label="Si tu materia te dio un código para el IDE Online C23, ingresalo acá:"
          @redeemed="initAfterRedeem = true"
        />
        <p class="ide-app-code-help">¿No tenés código? Consultá a tu docente o escribinos desde Soporte.</p>
        <div class="welcome-actions">
          <router-link to="/" class="btn btn-primary">Inicio de asado</router-link>
          <router-link to="/soporte" class="btn btn-secondary">Soporte</router-link>
        </div>
      </div>
    </div>

    <!-- Zona de trabajo principal: archivos | editor | terminal, con
         divisores arrastrables entre los paneles -->
    <div
      v-else
      ref="workspaceRef"
      class="ide-main-workspace"
      :class="{ 'layout-bottom': terminalBottom }"
      :style="workspaceGrid"
    >
      <!-- Árbol de archivos lateral -->
      <aside v-show="prefs.sidebarVisible" class="ide-sidebar">
        <FileTree
          @new-file="openNewItem(false)"
          @new-folder="openNewItem(true)"
          @create-in="openNewItem(false, $event)"
          @rename="handleRename"
          @delete="handleDelete"
          @move="handleMove"
          @hide="prefs.sidebarVisible = false"
        />
      </aside>
      <PanelResizer
        v-if="prefs.sidebarVisible"
        class="split-sidebar"
        axis="x"
        label="Ancho de la lista de archivos"
        @start="startResize('sidebar')"
        @drag="dragResize('sidebar', $event)"
        @step="stepResize('sidebar', $event)"
        @reset="resetSize('sidebar')"
      />

      <!-- Panel central: Editor Monaco -->
      <main class="ide-editor-section">
        <EditorTabs
          :syntax-status="syntaxStatus"
          @format="handleFormat"
        />
        <div class="editor-mount-point">
          <MonacoEditor
            ref="monacoRef"
            :theme="theme"
            :read-only="filesStore.activeIsShared"
            @save="handleSaveActive"
            @syntax-status="handleSyntaxStatus"
          />
        </div>
      </main>

      <!-- Panel de Terminal -->
      <PanelResizer
        v-if="prefs.terminalVisible"
        class="split-terminal"
        :axis="terminalBottom ? 'y' : 'x'"
        label="Tamaño de la terminal"
        @start="startResize(terminalKey)"
        @drag="dragResize(terminalKey, $event)"
        @step="stepResize(terminalKey, $event)"
        @reset="resetSize(terminalKey)"
      />
      <section v-show="prefs.terminalVisible" class="ide-terminal-section">
        <TerminalPanel />
      </section>
    </div>

    <!-- Modales -->
    <HelpModal v-model="showHelpModal" />
    <ShareCoursesModal />
    <AboutModal v-model="showAboutModal" />
    <GuestModal v-model="showGuestModal" @success="handleAuthSuccess" />
    <LoginModal v-model="showLoginModal" @success="handleAuthSuccess" />
    <RegisterModal v-model="showRegisterModal" @success="handleAuthSuccess" />
    <NewFileModal
      v-model="showNewItemModal"
      :is-folder="newItemIsFolder"
      :parent-path="newItemParentPath"
      :rename-from="renamePath"
      @create="handleCreateItem"
      @rename="handleRenameSubmit"
    />
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Toolbar from '@/apps/ide/components/Toolbar.vue';
import FileTree from '@/apps/ide/components/FileTree.vue';
import EditorTabs from '@/apps/ide/components/EditorTabs.vue';
import MonacoEditor from '@/apps/ide/components/MonacoEditor.vue';
import TerminalPanel from '@/apps/ide/components/TerminalPanel.vue';
import PanelResizer from '@/apps/ide/components/PanelResizer.vue';
import GuestBanner from '@/apps/ide/components/GuestBanner.vue';
import ShareCoursesModal from '@/apps/ide/components/ShareCoursesModal.vue';
import HelpModal from '@/apps/ide/components/HelpModal.vue';
import GuestModal from '@/apps/ide/components/GuestModal.vue';
import LoginModal from '@/platform/components/LoginModal.vue';
import RegisterModal from '@/platform/components/RegisterModal.vue';
import NewFileModal from '@/apps/ide/components/NewFileModal.vue';
import AboutModal from '@/platform/components/AboutModal.vue';
import AsadoLogo from '@/shared/components/brand/AsadoLogo.vue';
import { FRONTEND_VERSION } from '@/shared/utils/version';

import { useAuthStore } from '@/shared/stores/auth';
import AppCodeForm from '@/shared/components/AppCodeForm.vue';
import { useFilesStore } from '@/apps/ide/stores/files';
import { useCoursesStore } from '@/apps/ide/stores/courses';
import { useTerminalStore } from '@/apps/ide/stores/terminal';
import { usePreferencesStore } from '@/shared/stores/preferences';

const authStore = useAuthStore();
// Invitados: siempre. Cuentas: si tienen la app habilitada (admins, todas).
// Un invitado entra solo a la app de su código.
const ideEnabled = computed(() => (authStore.isGuest ? authStore.guestApp === 'ide' : authStore.hasApp('ide')));
const route = useRoute();
const router = useRouter();
const filesStore = useFilesStore();
const coursesStore = useCoursesStore();
const terminalStore = useTerminalStore();
const prefs = usePreferencesStore();

// Monaco tiene su propio tema ('vs' / 'vs-dark'); el resto de la interfaz se
// cambia con la clase light-theme del body desde el store de preferencias.
const theme = computed(() => (prefs.theme === 'light' ? 'vs' : 'vs-dark'));
const monacoRef = ref(null);
const syntaxStatus = ref({ state: 'idle', count: 0, message: '' });

// Estados de modales
const showHelpModal = ref(false);
const showAboutModal = ref(false);
const showGuestModal = ref(false);
const showLoginModal = ref(false);
const showRegisterModal = ref(false);
const showNewItemModal = ref(false);
const newItemIsFolder = ref(false);
const newItemParentPath = ref('');
const renamePath = ref('');

onMounted(async () => {
  // Los enlaces de los mails vuelven con ?ingresar=1 para abrir el login.
  if (route.query.ingresar && !authStore.isLoggedIn) {
    showLoginModal.value = true;
    router.replace({ query: {} });
  }
  if (authStore.isLoggedIn && ideEnabled.value) {
    await filesStore.fetchFiles();
    filesStore.startAutoSaveTimer();
    coursesStore.init();
  }
});

onBeforeUnmount(() => {
  filesStore.stopAutoSaveTimer();
  workspaceObserver?.disconnect();
});

// --- Paneles redimensionables ---
// Los tamaños elegidos se guardan en las preferencias (px); al dibujar se
// limitan al espacio disponible para que el editor nunca quede más chico que
// su mínimo, aunque se achique la ventana.
const GUTTER = 5;
const PANEL = {
  sidebar: { min: 180, max: 520, def: 250 },
  terminalWidth: { min: 240, def: 420 },
  terminalHeight: { min: 120, def: 260 }
};
const EDITOR_MIN = { width: 320, height: 160 };

const workspaceRef = ref(null);
const workspaceSize = ref({ width: 0, height: 0 });
let workspaceObserver = null;

watch(workspaceRef, (el) => {
  workspaceObserver?.disconnect();
  workspaceObserver = null;
  if (!el) return;
  workspaceObserver = new ResizeObserver(([entry]) => {
    workspaceSize.value = { width: entry.contentRect.width, height: entry.contentRect.height };
  });
  workspaceObserver.observe(el);
});

const terminalBottom = computed(() => prefs.terminalLayout === 'bottom');
const terminalKey = computed(() => (terminalBottom.value ? 'terminalHeight' : 'terminalWidth'));

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

// Tamaños efectivos: primero la terminal (respetando la lista de archivos en
// su mínimo y el editor), después la lista con lo que queda.
const effectiveSizes = computed(() => {
  const { width, height } = workspaceSize.value;
  const wanted = (key) => prefs.panelSizes[key] ?? PANEL[key].def;
  const sidebarOn = prefs.sidebarVisible;
  const terminalRight = prefs.terminalVisible && !terminalBottom.value;
  const sidebarMin = sidebarOn ? PANEL.sidebar.min + GUTTER : 0;

  let terminalWidth = wanted('terminalWidth');
  if (terminalRight && width) {
    terminalWidth = clamp(terminalWidth, PANEL.terminalWidth.min, width - sidebarMin - EDITOR_MIN.width - GUTTER);
  }
  let terminalHeight = wanted('terminalHeight');
  if (height) {
    terminalHeight = clamp(terminalHeight, PANEL.terminalHeight.min, height - EDITOR_MIN.height - GUTTER);
  }
  let sidebar = clamp(wanted('sidebar'), PANEL.sidebar.min, PANEL.sidebar.max);
  if (sidebarOn && width) {
    const used = EDITOR_MIN.width + GUTTER + (terminalRight ? terminalWidth + GUTTER : 0);
    sidebar = clamp(sidebar, PANEL.sidebar.min, Math.min(PANEL.sidebar.max, width - used));
  }
  return { sidebar, terminalWidth, terminalHeight };
});

// La grilla se arma según qué paneles están visibles y dónde va la terminal.
const workspaceGrid = computed(() => {
  const sizes = effectiveSizes.value;
  const columns = [];
  const top = [];
  if (prefs.sidebarVisible) {
    columns.push(`${sizes.sidebar}px`, `${GUTTER}px`);
    top.push('sidebar', 'split-sidebar');
  }
  columns.push('minmax(0, 1fr)');
  top.push('editor');

  if (!prefs.terminalVisible) {
    return { gridTemplateColumns: columns.join(' '), gridTemplateRows: 'minmax(0, 1fr)', gridTemplateAreas: `"${top.join(' ')}"` };
  }
  if (!terminalBottom.value) {
    columns.push(`${GUTTER}px`, `${sizes.terminalWidth}px`);
    top.push('split-terminal', 'terminal');
    return { gridTemplateColumns: columns.join(' '), gridTemplateRows: 'minmax(0, 1fr)', gridTemplateAreas: `"${top.join(' ')}"` };
  }
  const row = (last) => `"${[...top.slice(0, -1), last].join(' ')}"`;
  return {
    gridTemplateColumns: columns.join(' '),
    gridTemplateRows: `minmax(0, 1fr) ${GUTTER}px ${sizes.terminalHeight}px`,
    gridTemplateAreas: [row('editor'), row('split-terminal'), row('terminal')].join(' ')
  };
});

// Arrastre: el tamaño se calcula desde el que había al empezar. La lista de
// archivos crece hacia la derecha; la terminal, hacia la izquierda o arriba.
let resizeStart = 0;

function startResize(key) {
  const sizes = effectiveSizes.value;
  resizeStart = key === 'sidebar' ? sizes.sidebar : sizes[key];
}

function setSize(key, value) {
  prefs.panelSizes[key] = Math.round(Math.max(value, PANEL[key].min));
  // Se guarda ya limitado al espacio actual, para que un arrastre de más no
  // deje un tamaño que "reaparece" al agrandar la ventana.
  prefs.panelSizes[key] = effectiveSizes.value[key];
}

function dragResize(key, delta) {
  setSize(key, key === 'sidebar' ? resizeStart + delta : resizeStart - delta);
}

function stepResize(key, delta) {
  const current = effectiveSizes.value[key];
  setSize(key, key === 'sidebar' ? current + delta : current - delta);
}

function resetSize(key) {
  prefs.panelSizes[key] = null;
}

// Al salir (botón "Salir", sesión expirada o cierre 4401 del WebSocket) o al
// entrar con otra cuenta, los stores del IDE descartan los archivos, las
// pestañas y la terminal del usuario anterior por su cuenta (accountKey),
// también si se sale desde fuera del IDE.

// Al habilitar el IDE con un código, se carga el espacio de trabajo apenas
// la cuenta tiene la app (cuando se actualiza la lista de apps).
const initAfterRedeem = ref(false);
watch(ideEnabled, enabled => {
  if (enabled && initAfterRedeem.value) {
    initAfterRedeem.value = false;
    handleAuthSuccess();
  }
});

async function handleAuthSuccess() {
  if (!ideEnabled.value) return;
  await filesStore.fetchFiles();
  terminalStore.connect();
  filesStore.startAutoSaveTimer();
  coursesStore.init();
}

function openNewItem(isFolder, parentPath = '') {
  newItemIsFolder.value = isFolder;
  newItemParentPath.value = parentPath;
  renamePath.value = '';
  showNewItemModal.value = true;
}

async function handleCreateItem({ path, isFolder }) {
  try {
    await filesStore.createFile(path, isFolder);
  } catch (err) {
    alert(err.message || 'Error al crear.');
  }
}

// Renombrar usa el mismo modal que "Nuevo archivo": combo .c/.h, sin doble
// extensión y rechazo de otras extensiones.
function handleRename(node) {
  newItemIsFolder.value = Boolean(node.is_folder);
  newItemParentPath.value = '';
  renamePath.value = node.path;
  showNewItemModal.value = true;
}

async function handleRenameSubmit({ oldPath, newPath }) {
  try {
    await filesStore.renameFile(oldPath, newPath);
  } catch (err) {
    alert(err.message || 'Error al renombrar.');
  }
  // La API mueve también la marca de compartido a la ruta nueva.
  coursesStore.loadStudentShares();
}

async function handleMove({ source, target }) {
  try {
    await filesStore.moveItem(source, target);
  } catch (err) {
    alert(err.message || 'Error al mover.');
  }
  coursesStore.loadStudentShares();
}

async function handleDelete(node) {
  if (confirm(`¿Eliminar permanentemente "${node.path}"?`)) {
    try {
      await filesStore.deleteFile(node.path);
    } catch (err) {
      alert(err.message || 'Error al eliminar.');
    }
    coursesStore.loadStudentShares();
  }
}

async function handleSaveActive() {
  if (filesStore.activeTab && !filesStore.activeIsShared) {
    try {
      await filesStore.saveFile(filesStore.activeTab.path, filesStore.activeTab.content);
    } catch (err) {
      alert(err.message);
    }
  }
}

function handleFormat() {
  // El botón de la barra de pestañas y Shift+Alt+F aplican el formateador al
  // modelo activo de Monaco.
  monacoRef.value?.formatDocument();
}

function handleSyntaxStatus(status) {
  syntaxStatus.value = status;
}
</script>

<style scoped>
.ide-app-code {
  max-width: 420px;
  margin: 18px auto 6px;
}

.ide-app-code-help {
  font-size: 13px;
  color: var(--text-muted);
}

.ide-container {
  display: flex;
  flex-direction: column;
  height: 100vh;
  width: 100vw;
  background-color: var(--bg-darkest);
  overflow: hidden;
}

.welcome-screen {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.welcome-card {
  text-align: center;
  max-width: 480px;
  color: var(--text-main);
}

.welcome-card h1 {
  font-size: 28px;
  font-weight: 500;
  margin-bottom: 12px;
}

.welcome-card p {
  color: var(--text-muted);
  margin-bottom: 24px;
}

.welcome-actions a.btn {
  text-decoration: none;
}

.welcome-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  justify-content: center;
}

.welcome-links {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 6px 10px;
  margin-top: 20px;
  font-size: 13px;
  color: var(--text-muted);
}

.welcome-links a,
.link-plain {
  color: var(--text-muted);
}

.link-plain {
  background: none;
  border: none;
  padding: 0;
  font: inherit;
  cursor: pointer;
  text-decoration: underline;
}

.welcome-links a:hover,
.link-plain:hover {
  color: var(--accent);
}

.welcome-brand {
  margin: 0 auto 4px;
}

.welcome-presents {
  font-family: var(--font-mono);
  font-size: 12px;
  letter-spacing: 0.08em;
  color: var(--brand-flame) !important;
  margin-bottom: 6px !important;
}

.btn-guest {
  background: linear-gradient(90deg, #255c8e, var(--brand-blue-deep));
  color: #fff;
  border: none;
}

/*
 * Workspace en grid: columnas, filas y áreas se calculan en workspaceGrid
 * según los paneles visibles, la posición de la terminal y los tamaños
 * elegidos con los divisores. min-width/min-height: 0 permiten que Monaco y
 * xterm se achiquen.
 */
.ide-main-workspace {
  flex: 1;
  min-height: 0;
  display: grid;
  overflow: hidden;
}

.split-sidebar {
  grid-area: split-sidebar;
}

.split-terminal {
  grid-area: split-terminal;
}

.ide-sidebar {
  grid-area: sidebar;
  min-height: 0;
  overflow: hidden;
}

.ide-editor-section {
  grid-area: editor;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background-color: var(--bg-dark);
}

.editor-mount-point {
  flex: 1;
  min-height: 0;
  position: relative;
  overflow: hidden;
}

.ide-terminal-section {
  grid-area: terminal;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
</style>
