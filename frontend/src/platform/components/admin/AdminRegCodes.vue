<template>
  <section class="admin-section">
    <div class="section-header">
      <div>
        <h3>Registro y códigos</h3>
        <p class="section-subtitle">Cómo se crean las cuentas de asado y los códigos de registro (no se borran: se desactivan).</p>
      </div>
      <button class="btn btn-primary btn-sm" @click="openNew">+ Nuevo código de registro</button>
    </div>

    <p v-if="message.text" class="admin-message" :class="message.type">{{ message.text }}</p>

    <!-- Cómo se registra la gente en asado -->
    <div class="detail-block registration-settings">
      <label class="setting-row">
        <input type="checkbox" :checked="requiresCode" :disabled="savingSetting" @change="saveRequiresCode($event.target.checked)">
        <span>
          <strong>Exigir un código de registro para crear una cuenta</strong>
          <span class="section-subtitle">
            {{ requiresCode
              ? 'Solo se registra quien tiene un código vigente (por ejemplo, uno general para toda la institución). Para limitar cada aplicación a una materia, usá Acceso a aplicaciones.'
              : 'Cualquiera puede crear su cuenta; si ingresa un código, igual se valida y se descuenta.' }}
          </span>
        </span>
      </label>
      <p class="section-subtitle email-note">
        Verificación de email:
        <strong>{{ authStore.config.mail_enabled ? 'activa' : 'inactiva' }}</strong>
        {{ authStore.config.mail_enabled
          ? '(las cuentas nuevas confirman su email antes de ingresar).'
          : '(se activa sola al configurar el envío de mails en el servidor).' }}
      </p>
    </div>

    <div class="admin-table-scroll">
      <table class="admin-table">
        <thead>
          <tr><th>Código</th><th>Usos / Límite</th><th>Vencimiento</th><th>Estado</th><th>Acciones</th></tr>
        </thead>
        <tbody>
          <tr v-for="rc in codes" :key="rc.id">
            <td>
              <code>{{ rc.code }}</code>
              <div v-if="rc.description" class="section-subtitle">{{ rc.description }}</div>
            </td>
            <td>{{ rc.uses }} / {{ rc.max_uses ?? '∞' }}</td>
            <td class="cell-nowrap">{{ rc.expires_at ? formatDate(rc.expires_at) : 'Sin vencimiento' }}</td>
            <td>
              <span class="status-pill" :class="rc.active ? 'status-ok' : 'status-error'">
                {{ rc.active ? 'Activo' : 'Inactivo' }}
              </span>
            </td>
            <td>
              <button class="btn btn-sm" :class="rc.active ? 'btn-danger' : 'btn-secondary'" @click="toggle(rc)">
                {{ rc.active ? 'Desactivar' : 'Activar' }}
              </button>
            </td>
          </tr>
          <tr v-if="codes.length === 0">
            <td colspan="5" class="cell-empty">No hay códigos de registro: nadie puede registrarse por su cuenta.</td>
          </tr>
        </tbody>
      </table>
    </div>

    <AppModal v-model="showNew" title="Nuevo código de registro" max-width="440px">
      <form @submit.prevent="create">
        <div class="form-group mb-3">
          <label>Código (6 a 64 caracteres, sin espacios):</label>
          <input v-model="form.code" class="form-control" placeholder="Ej: UNIV-2027" required />
        </div>
        <div class="form-group mb-3">
          <label>Descripción (opcional):</label>
          <input v-model="form.description" class="form-control" placeholder="Ej: Ingresantes 2027" />
        </div>
        <div class="form-group mb-3">
          <label>Límite de usos (vacío = sin límite):</label>
          <input v-model.number="form.max_uses" type="number" min="1" class="form-control" />
        </div>
        <div class="form-group mb-3">
          <label>Vence (opcional):</label>
          <input v-model="form.expires_at" type="date" class="form-control" />
        </div>
        <p v-if="formError" class="admin-message error">{{ formError }}</p>
        <div class="modal-footer-custom">
          <button type="button" class="btn btn-secondary" @click="showNew = false">Cancelar</button>
          <button type="submit" class="btn btn-primary">Crear Código</button>
        </div>
      </form>
    </AppModal>
  </section>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { api } from '@/shared/utils/api';
import AppModal from '@/shared/components/AppModal.vue';
import { formatDate } from '@/shared/utils/adminFormat';
import { useAuthStore } from '@/shared/stores/auth';

const codes = ref([]);
const message = ref({ text: '', type: '' });
const showNew = ref(false);
const formError = ref('');
const empty = () => ({ code: '', description: '', max_uses: '', expires_at: '' });
const form = ref(empty());

const authStore = useAuthStore();
const requiresCode = ref(true);
const savingSetting = ref(false);

async function loadSettings() {
  try {
    requiresCode.value = (await api.get('admin/settings')).settings.registration_requires_code;
  } catch {
    // Se conserva el valor por defecto; el error se ve al guardar.
  }
}

async function saveRequiresCode(value) {
  savingSetting.value = true;
  try {
    const data = await api.put('admin/settings', { registration_requires_code: value });
    requiresCode.value = data.settings.registration_requires_code;
    authStore.config.registration_requires_code = requiresCode.value;
    message.value = {
      text: value ? 'Registrarse vuelve a exigir un código.' : 'El registro ya no exige código.',
      type: 'success'
    };
  } catch (err) {
    message.value = { text: err.message || 'No se pudo guardar el ajuste.', type: 'error' };
  } finally {
    savingSetting.value = false;
  }
}

onMounted(() => {
  fetchCodes();
  loadSettings();
});

async function fetchCodes() {
  try {
    const data = await api.get('admin/registration-codes');
    codes.value = data.codes || [];
  } catch (err) {
    message.value = { text: err.message || 'No se pudieron cargar los códigos.', type: 'error' };
  }
}

function openNew() {
  form.value = empty();
  formError.value = '';
  showNew.value = true;
}

async function create() {
  formError.value = '';
  try {
    await api.post('admin/registration-codes', form.value);
    showNew.value = false;
    message.value = { text: `Código "${form.value.code}" creado.`, type: 'success' };
    await fetchCodes();
  } catch (err) {
    formError.value = err.message || 'Error al crear el código de registro.';
  }
}

async function toggle(rc) {
  const action = rc.active ? 'Desactivar' : 'Activar';
  if (!confirm(`¿${action} el código "${rc.code}"?`)) return;
  try {
    await api.patch('admin/registration-codes', { code: rc.code, active: !rc.active });
    message.value = { text: `Código "${rc.code}" ${rc.active ? 'desactivado' : 'activado'}.`, type: 'success' };
    await fetchCodes();
  } catch (err) {
    message.value = { text: err.message, type: 'error' };
  }
}
</script>

<style scoped>
.registration-settings {
  margin-bottom: 16px;
}

.setting-row {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  cursor: pointer;
}

.setting-row input {
  margin-top: 3px;
}

.setting-row .section-subtitle {
  display: block;
  margin-top: 2px;
}

.email-note {
  margin-top: 10px;
}
</style>
