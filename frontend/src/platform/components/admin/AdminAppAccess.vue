<template>
  <section class="admin-section">
    <div class="section-header">
      <div>
        <h3>{{ fixedApp ? 'Códigos de acceso' : 'Acceso a aplicaciones' }}</h3>
        <p v-if="fixedApp" class="section-subtitle">
          Con uno de estos códigos, cada persona habilita {{ fixedApp.name }} en su cuenta desde el inicio
          (por ejemplo, un código por curso o por materia). Los mismos códigos se ven en la administración de asado.
        </p>
        <p v-else class="section-subtitle">
          Ninguna aplicación se habilita sola en las cuentas nuevas. Cada persona la habilita en su cuenta
          con un código de acceso —por ejemplo, uno por materia— o se la habilita un administrador desde
          “Usuarios, roles y apps”. El código de registro, en cambio, solo permite crear la cuenta.
        </p>
      </div>
      <button class="btn btn-primary btn-sm" :disabled="!codeApps.length" @click="openNew()">+ Nuevo código de acceso</button>
    </div>

    <p v-if="message.text" class="admin-message" :class="message.type">{{ message.text }}</p>


    <div class="admin-table-scroll">
      <table class="admin-table">
        <thead>
          <tr><th>Código</th><th v-if="!fixedApp">Aplicación</th><th>Usos / Límite</th><th>Vigencia</th><th>Estado</th><th>Acciones</th></tr>
        </thead>
        <tbody>
          <tr v-for="ac in codes" :key="ac.id">
            <td>
              <code>{{ ac.code }}</code>
              <div v-if="ac.description" class="section-subtitle">{{ ac.description }}</div>
            </td>
            <td v-if="!fixedApp">{{ appName(ac.app) }}</td>
            <td>{{ ac.uses }} / {{ ac.max_uses ?? '∞' }}</td>
            <td class="cell-nowrap">{{ ac.expires_at ? `Hasta el ${formatDay(ac.expires_at)}` : 'Permanente' }}</td>
            <td>
              <span class="status-pill" :class="statusClass(ac)">{{ statusLabel(ac) }}</span>
            </td>
            <td>
              <button class="btn btn-sm" :class="ac.active ? 'btn-danger' : 'btn-secondary'" @click="toggle(ac)">
                {{ ac.active ? 'Desactivar' : 'Activar' }}
              </button>
            </td>
          </tr>
          <tr v-if="codes.length === 0">
            <td :colspan="fixedApp ? 5 : 6" class="cell-empty">Todavía no hay códigos de acceso{{ fixedApp ? '' : ' a aplicaciones' }}.</td>
          </tr>
        </tbody>
      </table>
    </div>

    <AppModal v-model="showNew" title="Nuevo código de acceso" max-width="460px">
      <form @submit.prevent="create">
        <div v-if="!fixedApp" class="form-group mb-3">
          <label for="ac-app">Aplicación:</label>
          <select id="ac-app" v-model="form.app" class="form-control" :required="!fixedApp">
            <option v-for="app in codeApps" :key="app.id" :value="app.id">{{ app.name }}</option>
          </select>
        </div>
        <div class="form-group mb-3">
          <label for="ac-code">Código (6 a 64 caracteres, sin espacios):</label>
          <input id="ac-code" v-model="form.code" class="form-control" placeholder="Ej: PROG1-2027" required />
        </div>
        <div class="form-group mb-3">
          <label for="ac-desc">Descripción (opcional):</label>
          <input id="ac-desc" v-model="form.description" class="form-control" placeholder="Ej: Programación I, 1er año" />
        </div>
        <div class="form-group mb-3">
          <label>Vigencia:</label>
          <div class="radio-row">
            <label><input v-model="form.permanent" type="radio" :value="true"> Permanente</label>
            <label><input v-model="form.permanent" type="radio" :value="false"> Hasta una fecha</label>
          </div>
          <input v-if="!form.permanent" v-model="form.expires_at" type="date" class="form-control" :min="today" required />
        </div>
        <div class="form-group mb-3">
          <label for="ac-max">Límite de usos (vacío = sin límite):</label>
          <input id="ac-max" v-model.number="form.max_uses" type="number" min="1" class="form-control" />
        </div>
        <p v-if="formError" class="admin-message error">{{ formError }}</p>
        <div class="modal-footer-custom">
          <button type="button" class="btn btn-secondary" @click="showNew = false">Cancelar</button>
          <button type="submit" class="btn btn-primary">Crear código</button>
        </div>
      </form>
    </AppModal>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { api } from '@/shared/utils/api';
import AppModal from '@/shared/components/AppModal.vue';

const props = defineProps({
  // Panel de una app: solo sus códigos ({ id, name }), con su endpoint.
  fixedApp: { type: Object, default: null },
  endpoint: { type: String, default: 'admin/app-codes' }
});

const apps = ref([]);
const codes = ref([]);
const message = ref({ text: '', type: '' });
const showNew = ref(false);
const formError = ref('');
const today = new Date().toISOString().slice(0, 10);
const empty = () => ({ app: codeApps.value[0]?.id || '', code: '', description: '', permanent: true, expires_at: '', max_uses: '' });
const form = ref({});

// Soporte es una función general de la plataforma: no lleva códigos.
const codeApps = computed(() => (props.fixedApp
  ? [props.fixedApp]
  : apps.value.filter(app => !app.platform_feature)));

function appName(id) {
  return codeApps.value.find(app => app.id === id)?.name || apps.value.find(app => app.id === id)?.name || id;
}

function formatDay(value) {
  const [y, m, d] = value.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

function expired(ac) {
  return ac.expires_at && new Date(ac.expires_at.replace(' ', 'T')) < new Date();
}

function statusLabel(ac) {
  if (!ac.active) return 'Inactivo';
  if (expired(ac)) return 'Vencido';
  if (ac.max_uses != null && ac.uses >= ac.max_uses) return 'Agotado';
  return 'Vigente';
}

function statusClass(ac) {
  return statusLabel(ac) === 'Vigente' ? 'status-ok' : 'status-error';
}

async function load() {
  try {
    if (props.fixedApp) {
      codes.value = (await api.get(props.endpoint)).codes || [];
      return;
    }
    const [appsData, codesData] = await Promise.all([api.get('admin/apps'), api.get(props.endpoint)]);
    apps.value = appsData.apps || [];
    codes.value = codesData.codes || [];
  } catch (err) {
    message.value = { text: err.message || 'No se pudieron cargar las aplicaciones.', type: 'error' };
  }
}

function openNew() {
  form.value = empty();
  formError.value = '';
  showNew.value = true;
}

async function create() {
  formError.value = '';
  const body = {
    app: form.value.app,
    code: form.value.code,
    description: form.value.description,
    max_uses: form.value.max_uses,
    expires_at: form.value.permanent ? '' : form.value.expires_at
  };
  try {
    await api.post(props.endpoint, body);
    showNew.value = false;
    message.value = { text: `Código "${body.code.toUpperCase()}" creado para ${appName(body.app)}.`, type: 'success' };
    await load();
  } catch (err) {
    formError.value = err.message || 'Error al crear el código.';
  }
}

async function toggle(ac) {
  const action = ac.active ? 'Desactivar' : 'Activar';
  if (!confirm(`¿${action} el código "${ac.code}"?`)) return;
  try {
    await api.patch(props.endpoint, { id: ac.id, active: !ac.active });
    message.value = { text: `Código "${ac.code}" ${ac.active ? 'desactivado' : 'activado'}.`, type: 'success' };
    await load();
  } catch (err) {
    message.value = { text: err.message, type: 'error' };
  }
}

onMounted(load);
</script>

<style scoped>
.radio-row {
  display: flex;
  gap: 18px;
  margin-bottom: 8px;
}

.radio-row label {
  display: flex;
  gap: 6px;
  align-items: center;
  font-weight: normal;
}
</style>
