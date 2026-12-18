<template>
  <header class="app-header">
    <div class="header-left">
      <component
        :is="authStore.isGuest ? 'div' : 'router-link'"
        v-bind="authStore.isGuest ? {} : { to: '/' }"
        class="app-logo"
        :title="authStore.isGuest ? 'IDE Online C23 — una app de asado' : 'Ir al inicio de asado'"
      >
        <img :src="asadoIcon" alt="asado" class="logo-icon">
        <span class="logo-text">IDE Online <strong>C23</strong></span>
      </component>

      <!-- Acciones de ejecución y guardado -->
      <div v-if="authStore.isLoggedIn" class="header-actions">
        <div ref="runMenuRef" class="split-btn-container">
          <button
            class="btn btn-primary btn-run"
            :disabled="runDisabled"
            :title="runTitle"
            @click="handleRun"
          >
            <span v-if="isBusy" class="spinner spinner-sm"></span>
            <span v-else>▶</span>
            <span>
              {{ runsDraft ? 'Ejecutar borrador de' : 'Ejecutar' }}
              <strong v-if="filesStore.activeTab">{{ getActiveFileName() }}</strong>
              <template v-if="filesStore.activeIsShared"> (compartido)</template>
            </span>
          </button>
          <!-- Solo tiene sentido elegir versión cuando hay un borrador sin
               guardar: con autoguardado, Ejecutar siempre guarda antes. -->
          <button
            v-if="runsDraft"
            class="btn btn-primary btn-arrow"
            title="Opciones de ejecución"
            @click.stop="toggleRunMenu"
          >
            ▾
          </button>
          <div v-if="runMenuOpen" class="dropdown-menu dropdown-right open">
            <button class="dropdown-item" @click="handleRunDraft">
              ▶ Ejecutar borrador en pantalla
            </button>
            <button class="dropdown-item" @click="handleRunSaved">
              ▶ Ejecutar última versión guardada
            </button>
          </div>
        </div>

        <!-- Detener vive en el encabezado principal, como en el frontend anterior -->
        <button
          class="btn btn-danger"
          :disabled="!isBusy"
          title="Detener la ejecución"
          @click="terminalStore.stop"
        >
          ⏹ Detener
        </button>

        <button
          v-if="!authStore.isGuest"
          class="btn btn-secondary"
          :disabled="!filesStore.activePath || filesStore.activeIsShared"
          :title="filesStore.activeIsShared ? 'Los archivos compartidos por estudiantes son de solo lectura' : 'Guardar (Ctrl + S)'"
          @click="handleSave"
        >
          💾 Guardar
        </button>

        <label v-if="!authStore.isGuest" class="checkbox-label" title="Autoguardado periódico">
          <input
            type="checkbox"
            v-model="prefs.autoSave"
          >
          <span>Autoguardado</span>
        </label>
        <span v-else class="autosave-guest-badge" title="Autoguardado forzoso cada 5 segundos">
          Autoguardado ✓ (5s)
        </span>
      </div>
    </div>

    <div class="header-right">
      <button class="btn btn-tool" title="Ayuda y documentación de C23" @click="$emit('open-help')">
        ❓ Ayuda
      </button>

      <AppSwitcher />

      <!-- Usuario autenticado -->
      <div v-if="authStore.isLoggedIn" ref="userMenuRef" class="dropdown-container user-menu-wrapper">
        <button class="btn-user-menu" title="Menú de usuario y configuración" @click.stop="toggleUserMenu">
          <span>👤</span>
          <span class="user-name">{{ authStore.user.username }}</span>
          <span class="user-caret">▾</span>
        </button>

        <div v-if="userMenuOpen" class="dropdown-menu dropdown-right open">
          <div class="dropdown-header">
            Usuario: <strong>{{ authStore.user.username }}</strong>
            <span class="role-badge" :data-role="authStore.user.role">{{ getRoleLabel() }}</span>
          </div>

          <router-link v-if="!authStore.isGuest" to="/" class="dropdown-item" @click="closeMenus">
            🏠 Inicio
          </router-link>
          <template v-if="authStore.isAdmin">
            <router-link to="/ide-c23/admin" class="dropdown-item" @click="closeMenus">
              ⚙️ Administración del IDE
            </router-link>
            <router-link to="/admin" class="dropdown-item" @click="closeMenus">
              ⚙️ Administración de asado
            </router-link>
          </template>
          <router-link
            v-if="authStore.hasCourses"
            to="/cursos"
            class="dropdown-item"
            @click="closeMenus"
          >
            🎓 Mis cursos
          </router-link>
          <button class="dropdown-item" @click="openHelp">
            📖 Guía utilidades.h
          </button>
          <router-link to="/soporte" class="dropdown-item" @click="closeMenus">
            🛟 Soporte
          </router-link>
          <button class="dropdown-item" @click="openAbout">
            ℹ️ Acerca de
          </button>
          <button v-if="!authStore.isGuest" class="dropdown-item" @click="openChangePassword">
            🔑 Cambiar contraseña
          </button>

          <div class="dropdown-divider"></div>

          <button
            class="dropdown-item dropdown-item-toggle"
            :class="{ 'is-on': prefs.theme === 'dark' }"
            role="menuitemcheckbox"
            :aria-checked="prefs.theme === 'dark'"
            title="Alternar entre tema claro y oscuro"
            @click="prefs.toggleTheme"
          >
            <span class="menu-item-label">
              <span>{{ prefs.theme === 'dark' ? '🌙' : '☀️' }}</span>
              <span>{{ prefs.theme === 'dark' ? 'Tema oscuro' : 'Tema claro' }}</span>
            </span>
            <span class="menu-switch" aria-hidden="true"></span>
          </button>

          <button
            class="dropdown-item dropdown-item-toggle"
            :class="{ 'is-on': prefs.terminalLayout === 'right' }"
            role="menuitemcheckbox"
            :aria-checked="prefs.terminalLayout === 'right'"
            title="Terminal a la derecha o abajo"
            @click="prefs.toggleTerminalLayout"
          >
            <span class="menu-item-label">
              <span>◫</span>
              <span>Terminal a la derecha</span>
            </span>
            <span class="menu-switch" aria-hidden="true"></span>
          </button>

          <button
            class="dropdown-item dropdown-item-toggle"
            :class="{ 'is-on': prefs.sidebarVisible }"
            role="menuitemcheckbox"
            :aria-checked="prefs.sidebarVisible"
            title="Mostrar u ocultar la lista de archivos"
            @click="prefs.toggleSidebar"
          >
            <span class="menu-item-label">
              <span>📁</span>
              <span>Mostrar archivos</span>
            </span>
            <span class="menu-switch" aria-hidden="true"></span>
          </button>

          <button
            class="dropdown-item dropdown-item-toggle"
            :class="{ 'is-on': prefs.terminalVisible }"
            role="menuitemcheckbox"
            :aria-checked="prefs.terminalVisible"
            title="Mostrar u ocultar la terminal"
            @click="prefs.toggleTerminalVisibility"
          >
            <span class="menu-item-label">
              <span>◰</span>
              <span>Mostrar terminal</span>
            </span>
            <span class="menu-switch" aria-hidden="true"></span>
          </button>

          <button
            class="dropdown-item dropdown-item-toggle"
            :class="{ 'is-on': prefs.syntaxCheckEnabled }"
            role="menuitemcheckbox"
            :aria-checked="prefs.syntaxCheckEnabled"
            title="Activar o desactivar el chequeo de sintaxis"
            @click="prefs.toggleSyntaxCheck"
          >
            <span class="menu-item-label">
              <span>🔎</span>
              <span>Chequeo de sintaxis</span>
            </span>
            <span class="menu-switch" aria-hidden="true"></span>
          </button>

          <button class="dropdown-item" title="Alternar K&R / Allman" @click="prefs.toggleFormatStyle">
            <span>🧹</span>
            <span>Estilo de formateo: {{ formatStyleLabel }}</span>
          </button>

          <button
            class="dropdown-item"
            title="Vuelve a crear la carpeta templates/ con los ejemplos actuales; tus otros archivos no se tocan"
            @click="handleRestoreTemplates"
          >
            <span>📋</span>
            <span>Restaurar plantillas</span>
          </button>

          <div class="dropdown-divider"></div>

          <button class="dropdown-item text-danger" @click="handleLogout">
            🚪 Cerrar sesión
          </button>
          <router-link to="/novedades" class="dropdown-version" title="Novedades y versiones" @click="closeMenus">
            IDE Online C23 {{ versionLabel(authStore.config.version) }} · Novedades
          </router-link>
        </div>
      </div>

      <!-- Usuario NO autenticado -->
      <div v-else class="auth-buttons">
        <button class="btn btn-guest" @click="$emit('open-guest-modal')">
          🎟️ Acceso Invitado
        </button>
        <button class="btn btn-primary" @click="$emit('open-login-modal')">
          Iniciar Sesión
        </button>
        <button
          v-if="authStore.config.allow_registration"
          class="btn btn-secondary"
          @click="$emit('open-register-modal')"
        >
          Registrarse
        </button>
      </div>
    </div>
    <ChangePasswordModal v-model="showChangePassword" />
  </header>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useAuthStore } from '@/shared/stores/auth';
import { useFilesStore } from '@/apps/ide/stores/files';
import { useTerminalStore } from '@/apps/ide/stores/terminal';
import { usePreferencesStore } from '@/shared/stores/preferences';
import { versionLabel } from '@/shared/utils/version';
import asadoIcon from '@/assets/brand/asado-icon.png';
import { useRouter } from 'vue-router';
import AppSwitcher from '@/shared/components/AppSwitcher.vue';
import ChangePasswordModal from '@/platform/components/ChangePasswordModal.vue';

const emit = defineEmits(['open-help', 'open-about', 'open-login-modal', 'open-register-modal', 'open-guest-modal']);

const authStore = useAuthStore();
const router = useRouter();
const filesStore = useFilesStore();
const terminalStore = useTerminalStore();
const prefs = usePreferencesStore();

const userMenuRef = ref(null);
const runMenuRef = ref(null);
const userMenuOpen = ref(false);
const showChangePassword = ref(false);
const runMenuOpen = ref(false);

const isBusy = computed(() => terminalStore.status === 'compiling' || terminalStore.status === 'running');
const hasUnsavedChanges = computed(() => filesStore.openTabs.some(tab => tab.isDirty));
// Sin autoguardado y con el archivo activo modificado, Ejecutar compila el
// borrador en pantalla (sin guardarlo) y el botón lo indica.
const runsDraft = computed(() => !prefs.autoSave && !filesStore.activeIsShared && Boolean(filesStore.activeTab?.isDirty));
const runDisabled = computed(() => !filesStore.activePath || isBusy.value);
const formatStyleLabel = computed(() => (prefs.formatStyle === 'allman' ? 'Allman' : 'K&R'));
const runTitle = computed(() => {
  if (isBusy.value) return 'Hay una ejecución en curso';
  if (!filesStore.activePath) return 'No hay ningún archivo abierto';
  if (filesStore.activeIsShared) {
    const shared = filesStore.activeTab.shared;
    return `Compilar y ejecutar el archivo que compartió ${shared.studentUsername}, tal como lo guardó (Ctrl + Enter)`;
  }
  if (runsDraft.value) {
    return 'Compilar y ejecutar el borrador en pantalla, sin guardarlo (Ctrl + Enter)';
  }
  if (prefs.autoSave && hasUnsavedChanges.value) {
    return 'Guardar los cambios, compilar y ejecutar (Ctrl + Enter)';
  }
  return 'Compilar y ejecutar (Ctrl + Enter)';
});

function getActiveFileName() {
  if (!filesStore.activePath) return '';
  const parts = filesStore.activePath.split('/');
  return parts[parts.length - 1];
}

function getRoleLabel() {
  if (authStore.isAdmin) return 'Admin';
  if (authStore.isTeacher) return 'Docente';
  if (authStore.isGuest) return 'Invitado';
  return 'Estudiante';
}

async function handleRestoreTemplates() {
  closeMenus();
  if (!confirm('¿Restaurar la carpeta templates/ con los ejemplos actuales? Se reemplazan las plantillas; tus otros archivos no se tocan.')) return;
  try {
    await filesStore.restoreTemplates();
  } catch (err) {
    alert(err.message || 'No se pudieron restaurar las plantillas.');
  }
}

function closeMenus() {
  userMenuOpen.value = false;
  runMenuOpen.value = false;
}

function toggleUserMenu() {
  runMenuOpen.value = false;
  userMenuOpen.value = !userMenuOpen.value;
}

function toggleRunMenu() {
  userMenuOpen.value = false;
  runMenuOpen.value = !runMenuOpen.value;
}

function openAbout() {
  closeMenus();
  emit('open-about');
}

function openChangePassword() {
  closeMenus();
  showChangePassword.value = true;
}

function openHelp() {
  closeMenus();
  emit('open-help');
}

function handleDocumentClick(event) {
  if (userMenuRef.value && userMenuRef.value.contains(event.target)) return;
  if (runMenuRef.value && runMenuRef.value.contains(event.target)) return;
  closeMenus();
}

function handleKeydown(event) {
  if (event.key === 'Escape') {
    closeMenus();
    return;
  }

  // Ctrl/Cmd + Enter ejecuta, igual que en el frontend anterior. Se ignora
  // dentro de modales para no disparar una ejecución desde un formulario.
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    if (!authStore.isLoggedIn) return;
    if (event.target?.closest?.('.modal-overlay')) return;
    event.preventDefault();
    event.stopPropagation();
    handleRun();
  }
}

onMounted(() => {
  document.addEventListener('click', handleDocumentClick);
  // Fase de captura: Monaco consume Ctrl+Enter ("insertar línea debajo") y
  // corta la propagación, así que en burbujeo el atajo nunca llegaba.
  document.addEventListener('keydown', handleKeydown, true);
});

onBeforeUnmount(() => {
  document.removeEventListener('click', handleDocumentClick);
  document.removeEventListener('keydown', handleKeydown, true);
});

// Como en el frontend anterior: solo se adjuntan los borradores sin guardar
// (para que los #include compilen con el contenido en pantalla) y nunca al
// pedir la versión guardada, donde gcc debe leer exactamente lo persistido.
function collectBuffers(useSavedVersion) {
  const dirtyBuffers = {};
  if (useSavedVersion) return dirtyBuffers;
  for (const tab of filesStore.openTabs) {
    if (tab.isDirty && !tab.shared) dirtyBuffers[tab.path] = tab.content;
  }
  return dirtyBuffers;
}

async function runFile({ useSavedVersion = false, saveFirst = null } = {}) {
  if (!filesStore.activePath) return;

  // Archivo compartido (docente): se compila lo que el estudiante tiene
  // guardado, con sus archivos y su usuario de sandbox. No se guarda nada
  // ni se envían borradores; la API verifica que el docente tenga permiso.
  if (filesStore.activeIsShared) {
    prefs.terminalVisible = true;
    terminalStore.run(filesStore.activePath, '', false, {}, {
      autoSave: false,
      useSavedVersion: true,
      sharedStudentId: filesStore.activeTab.shared.studentId,
      sharedStudentName: filesStore.activeTab.shared.studentUsername
    });
    closeMenus();
    return;
  }

  // Con autoguardado activo se guardan los cambios pendientes y se compila lo
  // guardado; con autoguardado desactivado se compila el borrador en
  // pantalla sin persistirlo.
  const shouldSave = saveFirst !== null ? saveFirst : (prefs.autoSave && !useSavedVersion);
  const isDraft = !useSavedVersion && !shouldSave && Boolean(filesStore.activeTab?.isDirty);
  if (shouldSave) {
    try {
      await filesStore.saveAllDirtyTabs();
    } catch (err) {
      alert(err.message || 'Error al guardar antes de ejecutar.');
      return;
    }
  }

  // Como en el frontend anterior: si la terminal estaba oculta, se muestra al
  // ejecutar para que la salida y la entrada del programa sean visibles.
  prefs.terminalVisible = true;

  terminalStore.run(
    filesStore.activePath,
    filesStore.activeTab?.content ?? '',
    isDraft,
    collectBuffers(useSavedVersion),
    {
      autoSave: prefs.autoSave && !useSavedVersion,
      useSavedVersion
    }
  );
  closeMenus();
}

function handleRun() {
  if (runDisabled.value) return;
  runFile();
}

function handleRunDraft() {
  if (runDisabled.value) return;
  runFile({ useSavedVersion: false, saveFirst: false });
}

function handleRunSaved() {
  if (runDisabled.value) return;
  runFile({ useSavedVersion: true, saveFirst: false });
}

async function handleSave() {
  if (filesStore.activeTab && !filesStore.activeIsShared) {
    try {
      await filesStore.saveFile(filesStore.activeTab.path, filesStore.activeTab.content);
    } catch (err) {
      alert(err.message);
    }
  }
}

async function handleLogout() {
  closeMenus();
  if (confirm('¿Cerrar sesión?')) {
    const wasGuest = authStore.isGuest;
    await authStore.logout();
    // Las cuentas vuelven al inicio de asado; los invitados, a la entrada del IDE.
    if (!wasGuest) router.push('/');
  }
}
</script>

<style scoped>
.app-header {
  position: relative;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 16px;
  background-color: var(--bg-darker);
  border-bottom: 1px solid var(--border-color);
  user-select: none;
}

/* Línea de marca de asado: el azul del ">" con un toque de la llama. */
.app-header::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 2px;
  background: linear-gradient(90deg, var(--brand-blue) 0, var(--brand-blue) 70%, var(--brand-flame) 100%);
  opacity: 0.85;
  pointer-events: none;
}

.header-left,
.header-right {
  display: flex;
  align-items: center;
  gap: 12px;
}

.app-logo {
  text-decoration: none;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;
  font-weight: 600;
  color: var(--text-main);
  margin-right: 12px;
}

.logo-icon {
  width: 26px;
  height: 26px;
  display: block;
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.btn-run {
  background-color: var(--success);
  color: #fff;
  border-color: var(--success);
  font-weight: 600;
}

.btn-run:hover:not(:disabled) {
  background-color: #059669;
}

.btn-guest {
  background: linear-gradient(90deg, #255c8e, var(--brand-blue-deep));
  color: #fff;
  border: none;
  font-weight: 500;
}

.btn-guest:hover:not(:disabled) {
  background: linear-gradient(90deg, #1d4670, #255c8e);
}

.user-menu-wrapper {
  display: flex;
  align-items: center;
}

.user-caret {
  font-size: 10px;
}

.checkbox-label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-muted);
  cursor: pointer;
}

.autosave-guest-badge {
  font-size: 11px;
  color: var(--success);
  background: rgba(16, 185, 129, 0.15);
  padding: 3px 8px;
  border-radius: 10px;
}

.auth-buttons {
  display: flex;
  gap: 8px;
}

.dropdown-version:hover {
  color: var(--accent);
}

.dropdown-version {
  display: block;
  text-decoration: none;
  padding: 6px 14px 4px;
  font-size: 11px;
  color: var(--text-muted);
  border-top: 1px solid var(--border-color);
  margin-top: 4px;
}

/* El nombre del archivo en el botón Ejecutar no debe desbordar el encabezado */
.btn-run strong {
  display: inline-block;
  max-width: 190px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: bottom;
}

/* En pantallas angostas la bienvenida ya ofrece ingresar, registrarse y el
   acceso de invitado: la barra solo muestra la marca y la ayuda. */
@media (max-width: 640px) {
  .auth-buttons {
    display: none;
  }

  .logo-text {
    white-space: nowrap;
  }
}
</style>
