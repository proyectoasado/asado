<template>
  <section class="admin-section">
    <div class="section-header">
      <div>
        <h3>Gestión de Usuarios</h3>
        <p class="section-subtitle">Alta, modificación de datos y rol, restablecimiento de clave e historial de ingresos.</p>
      </div>
      <button class="btn btn-primary btn-sm" @click="openCreateUser">+ Nuevo Usuario</button>
    </div>

    <p v-if="message.text" class="admin-message" :class="message.type">{{ message.text }}</p>

    <form class="filter-controls" @submit.prevent="fetchUsers">
      <label class="filter-field">
        <span>Buscar</span>
        <input v-model="searchQuery" type="search" class="form-control filter-search" placeholder="Nombre o correo..." />
      </label>
      <label class="filter-field">
        <span>Rol</span>
        <select v-model="roleFilter" class="form-control" @change="fetchUsers">
          <option value="todos">Todos los roles</option>
          <option value="student">Estudiantes</option>
          <option value="teacher">Docentes</option>
          <option value="admin">Administradores</option>
          <option value="guest">Invitados</option>
        </select>
      </label>
      <button type="submit" class="btn btn-secondary btn-sm">Buscar</button>
    </form>

    <div v-if="loading" class="loading-state">
      <LoadingSpinner text="Cargando usuarios..." />
    </div>

    <div v-else class="admin-table-scroll">
      <table class="admin-table">
        <thead>
          <tr>
            <th>ID</th>
            <th>Usuario</th>
            <th>Email</th>
            <th>Rol</th>
            <th>Apps</th>
            <th>Cursos</th>
            <th>Último login</th>
            <th>Acciones</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="u in users" :key="u.id">
            <td>#{{ u.id }}</td>
            <td>
              <strong>{{ u.username }}</strong>
              <span v-if="u.block" class="status-pill status-error" :title="blockTitle(u.block)">Bloqueado</span>
            </td>
            <td>
              {{ u.email }}
              <span v-if="!u.email_verified" class="status-pill status-warn" title="Se registró y todavía no confirmó su email">
                Sin confirmar
              </span>
            </td>
            <td><span class="role-badge" :class="`role-${u.role}`">{{ roleLabel(u.role) }}</span></td>
            <td>
              <template v-if="u.role === 'guest'">IDE (invitado)</template>
              <template v-else-if="u.role === 'admin'">Todas</template>
              <template v-else>
                {{ appNames(u.apps) }}
                <div v-if="u.admin_apps?.length" class="section-subtitle">
                  Administra: {{ appNames(u.admin_apps) }}
                </div>
              </template>
            </td>
            <td>{{ (u.courses || []).join(', ') || '—' }}</td>
            <td class="cell-nowrap">{{ u.last_login ? formatDate(u.last_login) : 'Nunca' }}</td>
            <td>
              <div class="table-actions">
                <!-- Los invitados son cuentas efímeras: no se modifican ni se
                     les cambia la clave desde acá. -->
                <template v-if="u.role !== 'guest'">
                  <button class="btn btn-secondary btn-sm" title="Modificar nombre de usuario, email o rol" @click="openEditUser(u)">
                    Modificar
                  </button>
                  <button class="btn btn-secondary btn-sm" title="Restablecer contraseña del usuario" @click="openResetPassword(u)">
                    Restablecer clave
                  </button>
                </template>
                <button class="btn btn-secondary btn-sm" title="Ver historial de logins" @click="openLoginHistory(u)">
                  Historial logins
                </button>
                <template v-if="u.role !== 'admin'">
                  <button v-if="u.block" class="btn btn-secondary btn-sm" title="Levantar el bloqueo" @click="unblockUser(u)">
                    Desbloquear
                  </button>
                  <button v-else class="btn btn-danger btn-sm" title="Bloquear el acceso de este usuario" @click="openBlockUser(u)">
                    Bloquear
                  </button>
                </template>
              </div>
            </td>
          </tr>
          <tr v-if="users.length === 0">
            <td colspan="8" class="cell-empty">No se encontraron usuarios</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Alta / Modificación (POST / PUT /api/admin/users) -->
    <AppModal
      v-model="showUserModal"
      :title="userForm.id ? '✏️ Modificar usuario' : '➕ Nuevo usuario'"
      max-width="440px"
    >
      <form autocomplete="off" @submit.prevent="submitUser">
        <div class="form-group mb-3">
          <label for="admin-user-username">Nombre de usuario:</label>
          <input id="admin-user-username" v-model.trim="userForm.username" class="form-control" placeholder="Ej: alumno3" required />
        </div>
        <div class="form-group mb-3">
          <label for="admin-user-email">Correo electrónico:</label>
          <input id="admin-user-email" v-model.trim="userForm.email" type="email" class="form-control" required />
        </div>
        <div v-if="!userForm.id" class="form-group mb-3">
          <label for="admin-user-password">Contraseña inicial:</label>
          <input
            id="admin-user-password"
            v-model="userForm.password"
            type="password"
            class="form-control"
            autocomplete="new-password"
            maxlength="128"
            required
          />
          <small class="text-muted">El servidor aplica la política de contraseñas (largo mínimo, sin usuario ni email).</small>
        </div>
        <div class="form-group mb-3">
          <label for="admin-user-role">Rol:</label>
          <select id="admin-user-role" v-model="userForm.role" class="form-control">
            <option value="student">Estudiante</option>
            <option value="teacher">Docente</option>
            <option value="admin">Administrador</option>
          </select>
        </div>
        <fieldset v-if="userForm.id && userForm.role !== 'admin'" class="form-group mb-3 apps-fieldset">
          <legend>Apps de asado habilitadas:</legend>
          <label v-for="app in appCatalog" :key="app.id" class="app-check">
            <input type="checkbox" :checked="userForm.apps.includes(app.id)" @change="toggleApp(app.id, $event.target.checked)">
            {{ app.name }}
          </label>
          <small class="text-muted">Se aplica al instante. Los administradores acceden a todas.</small>
        </fieldset>
        <!-- Administradores de una app: entran a su panel sin ser admins de asado. -->
        <fieldset
          v-if="userForm.id && ['student', 'teacher'].includes(userForm.role) && panelApps.length"
          class="form-group mb-3 apps-fieldset"
        >
          <legend>Administra el panel de:</legend>
          <label v-for="app in panelApps" :key="app.id" class="app-check">
            <input
              type="checkbox"
              :checked="userForm.admin_apps.includes(app.id)"
              @change="toggleAppAdmin(app.id, $event.target.checked)"
            >
            {{ app.name }}
          </label>
          <small class="text-muted">
            Ve la actividad, los usuarios y los códigos de acceso de esa app, sin acceso a la administración de asado.
          </small>
        </fieldset>
        <!-- Alta: ninguna app nace habilitada salvo las que se tilden acá
             (Soporte la recibe toda cuenta). -->
        <fieldset v-else-if="!userForm.id && userForm.role !== 'admin'" class="form-group mb-3 apps-fieldset">
          <legend>Apps con las que nace la cuenta:</legend>
          <label v-for="app in accountApps" :key="app.id" class="app-check">
            <input v-model="userForm.apps" type="checkbox" :value="app.id">
            {{ app.name }}
          </label>
          <small class="text-muted">Si no tildás ninguna, la persona la habilita después con un código de acceso.</small>
        </fieldset>
        <p v-if="userForm.id" class="section-subtitle">
          ℹ️ Si cambiás entre rol estudiante y docente se desasociará de cursos y archivos compartidos correspondientes.
        </p>
        <p v-if="userFormError" class="admin-message error">{{ userFormError }}</p>
        <div class="modal-footer-custom">
          <button type="button" class="btn btn-secondary" @click="showUserModal = false">Cancelar</button>
          <button type="submit" class="btn btn-primary" :disabled="savingUser">
            {{ userForm.id ? 'Guardar cambios' : 'Crear usuario' }}
          </button>
        </div>
      </form>
    </AppModal>

    <!-- Restablecer contraseña (POST /api/admin/users/reset-password) -->
    <AppModal v-model="showResetModal" title="🔑 Restablecer contraseña" max-width="440px">
      <form autocomplete="off" @submit.prevent="submitResetPassword">
        <p class="mb-3">Ingresá la nueva contraseña para <strong>{{ resetTarget?.username }}</strong>:</p>
        <div class="form-group mb-3">
          <input v-model="resetPassword" type="password" class="form-control" autocomplete="new-password" maxlength="128" required />
          <small class="text-muted">Se cerrarán todas las sesiones abiertas de ese usuario.</small>
        </div>
        <p v-if="resetError" class="admin-message error">{{ resetError }}</p>
        <div class="modal-footer-custom">
          <button type="button" class="btn btn-secondary" @click="showResetModal = false">Cancelar</button>
          <button type="submit" class="btn btn-primary" :disabled="savingReset || !resetPassword">Restablecer</button>
        </div>
      </form>
    </AppModal>

    <!-- Historial de logins (GET /api/admin/users/login-history) -->
    <AppModal v-model="showHistoryModal" :title="`🕘 Historial de logins: ${historyUser?.username || ''}`" max-width="650px">
      <LoadingSpinner v-if="loadingHistory" text="Cargando historial..." />
      <p v-else-if="historyError" class="admin-message error">{{ historyError }}</p>
      <div v-else class="admin-table-scroll">
        <table class="admin-table">
          <thead>
            <tr><th>Fecha</th><th>Resultado</th><th>IP</th><th>Navegador / SO</th></tr>
          </thead>
          <tbody>
            <tr v-for="h in historyList" :key="h.id">
              <td class="cell-nowrap">{{ formatDate(h.login_at) }}</td>
              <td>
                <span class="status-pill" :class="h.success ? 'status-ok' : 'status-error'">
                  {{ h.success ? 'Exitoso' : 'Fallido' }}
                </span>
              </td>
              <td class="cell-mono">{{ h.ip }}</td>
              <td :title="h.user_agent">{{ h.user_agent_desc || h.user_agent || '—' }}</td>
            </tr>
            <tr v-if="historyList.length === 0">
              <td colspan="4" class="cell-empty">Sin registros de login.</td>
            </tr>
          </tbody>
        </table>
      </div>
    </AppModal>
      <BlockFormModal v-model="showBlockForm" :prefill="blockPrefill" @created="onBlocked" />
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { api } from '@/shared/utils/api';
import AppModal from '@/shared/components/AppModal.vue';
import LoadingSpinner from '@/shared/components/LoadingSpinner.vue';
import BlockFormModal from '@/platform/components/admin/BlockFormModal.vue';
import { formatDate, roleLabel } from '@/shared/utils/adminFormat';

const emit = defineEmits(['changed']);

const users = ref([]);
const loading = ref(false);
const searchQuery = ref('');
const roleFilter = ref('todos');
const message = ref({ text: '', type: '' });

// Bloqueos desde el listado.
const showBlockForm = ref(false);
const blockPrefill = ref({});

function blockTitle(block) {
  const until = block.expires_at ? `hasta ${formatDate(block.expires_at)}` : 'indefinido';
  return `Bloqueado ${until}${block.reason ? ` · ${block.reason}` : ''}`;
}

function openBlockUser(user) {
  blockPrefill.value = { kind: 'user', value: user.username };
  showBlockForm.value = true;
}

function onBlocked(data) {
  message.value = {
    text: `Usuario bloqueado${data.sessions_closed ? `; se cerraron ${data.sessions_closed} sesión(es)` : ''}.`,
    type: 'success'
  };
  fetchUsers();
}

async function unblockUser(user) {
  if (!confirm(`¿Levantar el bloqueo de ${user.username}?`)) return;
  try {
    await api.delete(`admin/blocks?id=${user.block.id}`);
    message.value = { text: `Se levantó el bloqueo de ${user.username}.`, type: 'success' };
    fetchUsers();
  } catch (err) {
    message.value = { text: err.message, type: 'error' };
  }
}

const showUserModal = ref(false);
const savingUser = ref(false);
const userFormError = ref('');
const emptyUserForm = () => ({ id: null, username: '', email: '', password: '', role: 'student', apps: [], admin_apps: [] });
const userForm = ref(emptyUserForm());

const showResetModal = ref(false);
const resetTarget = ref(null);
const resetPassword = ref('');
const resetError = ref('');
const savingReset = ref(false);

const showHistoryModal = ref(false);
const historyUser = ref(null);
const historyList = ref([]);
const loadingHistory = ref(false);
const historyError = ref('');

onMounted(() => {
  loadAppCatalog();
  fetchUsers();
});

async function fetchUsers() {
  loading.value = true;
  try {
    const data = await api.get(
      `admin/users?q=${encodeURIComponent(searchQuery.value)}&role=${roleFilter.value}&filtered=1`
    );
    users.value = data.users || [];
  } catch (err) {
    message.value = { text: err.message || 'No se pudo cargar la lista de usuarios.', type: 'error' };
  } finally {
    loading.value = false;
  }
}

// Catálogo de apps de asado (para las casillas de cada usuario).
const appCatalog = ref([]);
// Las que se habilitan por cuenta (Soporte es de la plataforma: la tiene toda cuenta).
const accountApps = computed(() => appCatalog.value.filter(a => !a.platform_feature));
// Las que tienen panel propio con administradores (por ahora, Pampero SQL).
const panelApps = computed(() => appCatalog.value.filter(a => a.app_admins));

function appNames(ids = []) {
  const names = appCatalog.value.filter(a => ids.includes(a.id)).map(a => a.name);
  return names.length ? names.join(', ') : 'Ninguna';
}

async function loadAppCatalog() {
  try {
    appCatalog.value = (await api.get('apps')).apps || [];
  } catch {
    appCatalog.value = [];
  }
}

async function toggleApp(app, enabled) {
  const form = userForm.value;
  try {
    const data = await api.put('admin/users/apps', { user_id: form.id, app, enabled });
    form.apps = data.apps;
    const row = users.value.find(u => u.id === form.id);
    if (row) row.apps = data.apps;
  } catch (err) {
    userFormError.value = err.message || 'No se pudo cambiar la app.';
  }
}

async function toggleAppAdmin(app, admin) {
  const form = userForm.value;
  try {
    const data = await api.put('admin/users/app-admins', { user_id: form.id, app, admin });
    form.admin_apps = data.admin_apps;
    const row = users.value.find(u => u.id === form.id);
    if (row) row.admin_apps = data.admin_apps;
  } catch (err) {
    userFormError.value = err.message || 'No se pudo cambiar la administración de la app.';
  }
}

function openCreateUser() {
  userForm.value = emptyUserForm();
  userFormError.value = '';
  showUserModal.value = true;
}

function openEditUser(user) {
  userForm.value = {
    id: user.id, username: user.username, email: user.email, password: '',
    role: user.role || 'student', apps: [...(user.apps || [])], admin_apps: [...(user.admin_apps || [])]
  };
  userFormError.value = '';
  showUserModal.value = true;
}

// El backend valida formato, unicidad, rol permitido, política de contraseña
// y que no quede el sistema sin administradores; acá solo se muestra su
// mensaje de error dentro del modal.
async function submitUser() {
  const form = userForm.value;
  if (!form.username || !form.email || (!form.id && !form.password)) {
    userFormError.value = form.id ? 'Completá usuario, email y rol.' : 'Completá usuario, email y contraseña inicial.';
    return;
  }
  savingUser.value = true;
  userFormError.value = '';
  try {
    const data = form.id
      ? await api.put('admin/users', { id: form.id, username: form.username, email: form.email, role: form.role })
      : await api.post('admin/users', {
        username: form.username,
        email: form.email,
        password: form.password,
        role: form.role,
        apps: form.role === 'admin' ? [] : form.apps
      });
    showUserModal.value = false;
    const name = data.user?.username || form.username;
    message.value = {
      text: form.id
        ? `Usuario "${name}" actualizado.`
        : `Usuario "${name}" creado como ${roleLabel(data.user?.role || form.role).toLowerCase()}.`,
      type: 'success'
    };
    await fetchUsers();
    // Un cambio de rol puede desasociarlo de cursos.
    emit('changed');
  } catch (err) {
    userFormError.value = err.message || 'No se pudo guardar el usuario.';
  } finally {
    savingUser.value = false;
  }
}

function openResetPassword(user) {
  resetTarget.value = user;
  resetPassword.value = '';
  resetError.value = '';
  showResetModal.value = true;
}

async function submitResetPassword() {
  if (!resetTarget.value || !resetPassword.value) return;
  savingReset.value = true;
  resetError.value = '';
  try {
    const data = await api.post('admin/users/reset-password', {
      user_id: resetTarget.value.id,
      new_password: resetPassword.value
    });
    showResetModal.value = false;
    message.value = { text: data.message || `Contraseña de ${resetTarget.value.username} restablecida.`, type: 'success' };
  } catch (err) {
    resetError.value = err.message || 'No se pudo restablecer la contraseña.';
  } finally {
    savingReset.value = false;
    resetPassword.value = '';
  }
}

async function openLoginHistory(user) {
  historyUser.value = user;
  historyList.value = [];
  historyError.value = '';
  loadingHistory.value = true;
  showHistoryModal.value = true;
  try {
    const data = await api.get(`admin/users/login-history?user_id=${user.id}`);
    historyList.value = data.history || [];
  } catch (err) {
    historyError.value = err.message || 'No se pudo cargar el historial.';
  } finally {
    loadingHistory.value = false;
  }
}
</script>

<style scoped>
.apps-fieldset {
  border: 1px solid var(--border-color);
  border-radius: 6px;
  padding: 8px 12px 10px;
}

.apps-fieldset legend {
  font-size: 12px;
  padding: 0 4px;
}

.app-check {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-right: 16px;
  font-size: 13px;
}
</style>
