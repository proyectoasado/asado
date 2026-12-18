<template>
  <!-- Cuentas con Pampero SQL habilitada. Para los docentes, sus estudiantes
       con la app (de sus cursos activos). Clic en una fila: acciones. -->
  <section class="admin-section">
    <div class="section-header">
      <div>
        <h3>{{ level === 'teacher' ? 'Mis estudiantes' : 'Usuarios con la app' }}</h3>
        <p class="section-subtitle">
          {{ level === 'teacher'
            ? 'Estudiantes de tus cursos activos que tienen Pampero SQL habilitado. Hacé clic en una fila para ver su actividad o restablecer su contraseña.'
            : 'Cuentas que tienen Pampero SQL habilitado, con el código con que la habilitaron. Hacé clic en una fila para ver su actividad, restablecer su contraseña o quitarle el acceso.' }}
        </p>
      </div>
    </div>

    <p v-if="message.text" class="admin-message" :class="message.type">{{ message.text }}</p>

    <LogViewer
      :key="reloadKey"
      :endpoint="`app-admin/${app}/users`"
      :columns="columns"
      :filters="filters"
      clickable
      empty-text="No hay cuentas con esos filtros."
      @select="openUser"
    />

    <AppModal v-model="showUser" :title="selected?.username || ''" max-width="480px">
      <template v-if="selected">
        <dl class="detail-grid">
          <dt>Email</dt><dd>{{ selected.email }}</dd>
          <dt>Rol</dt>
          <dd><span class="role-badge" :class="`role-${selected.role}`">{{ roleLabel(selected.role) }}</span></dd>
          <dt>Habilitada</dt><dd>{{ formatDate(selected.enabled_at) }}</dd>
          <dt>Código</dt><dd class="cell-mono">{{ selected.access_code || '— (desde la administración)' }}</dd>
          <dt>Actividad</dt>
          <dd>{{ selected.activity_count }} registros · última: {{ formatDate(selected.last_activity) }}</dd>
        </dl>

        <div class="user-actions">
          <button type="button" class="btn btn-primary btn-sm" @click="showActivity">📋 Ver su actividad</button>
          <button v-if="canReset(selected)" type="button" class="btn btn-secondary btn-sm" @click="startReset">
            🔑 Restablecer contraseña
          </button>
          <button v-if="level === 'admin'" type="button" class="btn btn-danger btn-sm" @click="removeAccess">
            Quitar Pampero SQL
          </button>
        </div>

        <form v-if="resetting" class="reset-form" autocomplete="off" @submit.prevent="submitReset">
          <label for="panel-new-password">Nueva contraseña para {{ selected.username }}</label>
          <input
            id="panel-new-password"
            v-model="newPassword"
            type="password"
            class="form-control"
            autocomplete="new-password"
            maxlength="128"
            required
          >
          <label for="panel-new-password-2">Repetir contraseña</label>
          <input
            id="panel-new-password-2"
            v-model="newPassword2"
            type="password"
            class="form-control"
            autocomplete="new-password"
            maxlength="128"
            required
          >
          <small class="text-muted">Se cierran las sesiones abiertas de la cuenta. Queda registrado quién la cambió.</small>
          <p v-if="resetError" class="admin-message error">{{ resetError }}</p>
          <div class="modal-footer-custom">
            <button type="button" class="btn btn-secondary btn-sm" @click="resetting = false">Cancelar</button>
            <button type="submit" class="btn btn-primary btn-sm" :disabled="sending">Guardar contraseña</button>
          </div>
        </form>
      </template>
    </AppModal>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue';
import { api } from '@/shared/utils/api';
import AppModal from '@/shared/components/AppModal.vue';
import LogViewer from '@/shared/components/LogViewer.vue';
import { formatDate, roleLabel } from '@/shared/utils/adminFormat';
import { useAuthStore } from '@/shared/stores/auth';

const props = defineProps({
  app: { type: String, default: 'pampero-sql' },
  level: { type: String, default: 'admin' }
});
const emit = defineEmits(['show-activity']);

const authStore = useAuthStore();
const message = ref({ text: '', type: '' });
const reloadKey = ref(0);
const showUser = ref(false);
const selected = ref(null);
const resetting = ref(false);
const newPassword = ref('');
const newPassword2 = ref('');
const resetError = ref('');
const sending = ref(false);

const columns = [
  { key: 'username', label: 'Usuario' },
  { key: 'email', label: 'Email', cellClass: 'cell-truncate' },
  { key: 'role', label: 'Rol', render: (i) => ({ text: roleLabel(i.role), cls: `role-badge role-${i.role}` }) },
  { key: 'access_code', label: 'Código', cellClass: 'cell-mono', render: (i) => i.access_code || '—' },
  { key: 'enabled_at', label: 'Habilitada', render: (i) => formatDate(i.enabled_at), cellClass: 'cell-nowrap' },
  { key: 'activity_count', label: 'Registros' },
  { key: 'last_activity', label: 'Última actividad', render: (i) => formatDate(i.last_activity), cellClass: 'cell-nowrap' }
];

const filters = computed(() => [
  { key: 'q', label: 'Buscar', type: 'search', placeholder: 'Usuario o email' },
  ...(props.level === 'teacher' ? [] : [{
    key: 'role',
    label: 'Rol',
    type: 'select',
    options: [
      { value: '', label: 'Todos' },
      { value: 'student', label: 'Estudiantes' },
      { value: 'teacher', label: 'Docentes' },
      { value: 'admin', label: 'Administradores' }
    ]
  }])
]);

// Los docentes, a sus estudiantes; la administración de la app, a
// estudiantes y docentes (nunca a administradores ni a sí misma).
function canReset(user) {
  if (props.level === 'teacher') return user.role === 'student';
  return ['student', 'teacher'].includes(user.role) && user.id !== authStore.user?.id;
}

function openUser(user) {
  selected.value = user;
  resetting.value = false;
  showUser.value = true;
}

function showActivity() {
  showUser.value = false;
  emit('show-activity', { id: selected.value.id, username: selected.value.username });
}

function startReset() {
  newPassword.value = '';
  newPassword2.value = '';
  resetError.value = '';
  resetting.value = true;
}

async function submitReset() {
  resetError.value = '';
  if (newPassword.value !== newPassword2.value) {
    resetError.value = 'Las contraseñas no coinciden.';
    return;
  }
  sending.value = true;
  try {
    const data = await api.post(`app-admin/${props.app}/users/${selected.value.id}/password`,
      { new_password: newPassword.value });
    showUser.value = false;
    message.value = { text: data.message, type: 'success' };
  } catch (err) {
    resetError.value = err.message || 'No se pudo cambiar la contraseña.';
  } finally {
    sending.value = false;
  }
}

async function removeAccess() {
  const user = selected.value;
  if (!confirm(`¿Quitarle Pampero SQL a ${user.username}? Va a poder volver a habilitarla con un código de acceso.`)) return;
  try {
    const data = await api.delete(`app-admin/${props.app}/users/${user.id}/app`);
    showUser.value = false;
    message.value = { text: data.message, type: 'success' };
    reloadKey.value++;
  } catch (err) {
    message.value = { text: err.message || 'No se pudo quitar el acceso.', type: 'error' };
  }
}
</script>

<style scoped>
.user-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 14px;
}

.reset-form {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 16px;
}
</style>
