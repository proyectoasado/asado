<template>
  <section class="admin-section">
    <div class="section-header">
      <div>
        <h3>Códigos de invitado</h3>
        <p class="section-subtitle">
          Permiten usar una aplicación sin crear una cuenta. Cada código es de una aplicación y se usa una vez
          por dispositivo, hasta la cantidad de usos indicada. En el IDE Online C23 la sesión de invitado dura
          {{ sessionHours }} horas y permite hasta {{ maxExecutions }} ejecuciones.
        </p>
      </div>
      <button class="btn btn-primary btn-sm" :disabled="!guestApps.length" @click="openNew">+ Nuevo código de invitado</button>
    </div>

    <p v-if="message.text" class="admin-message" :class="message.type">{{ message.text }}</p>

    <div class="admin-table-scroll">
      <table class="admin-table">
        <thead>
          <tr><th>Código</th><th>Aplicación</th><th>Usos</th><th>Creado</th><th>Vigencia</th><th>Acciones</th></tr>
        </thead>
        <tbody>
          <tr v-for="gc in codes" :key="gc.id">
            <td>
              <strong class="guest-code-badge">{{ gc.code }}</strong>
              <div v-if="gc.description" class="section-subtitle">{{ gc.description }}</div>
            </td>
            <td>{{ appName(gc.app) }}</td>
            <td><strong>{{ gc.used_count || 0 }}</strong> / {{ gc.max_uses }} dispositivos</td>
            <td class="cell-nowrap">{{ formatDate(gc.created_at) }}</td>
            <td class="cell-nowrap">{{ gc.expires_at ? `Hasta el ${formatDay(gc.expires_at)}` : 'Permanente' }}</td>
            <td>
              <div class="table-actions">
                <router-link
                  v-if="gc.app === 'ide'"
                  class="btn btn-secondary btn-sm"
                  title="Ver las ejecuciones hechas con este código"
                  :to="{ path: '/ide-c23/admin', query: { seccion: 'log_guest_executions', q: gc.code } }"
                >
                  Ejecuciones
                </router-link>
                <button class="btn btn-danger btn-sm" @click="revoke(gc)">Revocar</button>
              </div>
            </td>
          </tr>
          <tr v-if="codes.length === 0">
            <td colspan="6" class="cell-empty">No hay códigos de invitado. Creá uno con el botón superior.</td>
          </tr>
        </tbody>
      </table>
    </div>

    <AppModal v-model="showNew" title="Nuevo código de invitado" max-width="460px">
      <form @submit.prevent="create">
        <div class="form-group mb-3">
          <label for="gc-app">Aplicación:</label>
          <select id="gc-app" v-model="form.app" class="form-control" required>
            <option v-for="app in guestApps" :key="app.id" :value="app.id">{{ app.name }}</option>
          </select>
        </div>
        <div class="form-group mb-3">
          <label for="gc-code">Código:</label>
          <input id="gc-code" v-model="form.code" class="form-control" placeholder="Ej: CLASE-DEMO-100" required />
        </div>
        <div class="form-group mb-3">
          <label for="gc-desc">Descripción (opcional):</label>
          <input id="gc-desc" v-model="form.description" class="form-control" placeholder="Ej: Taller abierto de sábado" />
        </div>
        <div class="form-group mb-3">
          <label for="gc-max">Cantidad de usos (dispositivos):</label>
          <input id="gc-max" v-model.number="form.max_uses" type="number" min="1" max="10000" class="form-control" required />
        </div>
        <div class="form-group mb-3">
          <label>Vigencia:</label>
          <div class="radio-row">
            <label><input v-model="form.permanent" type="radio" :value="true"> Permanente</label>
            <label><input v-model="form.permanent" type="radio" :value="false"> Hasta una fecha</label>
          </div>
          <input v-if="!form.permanent" v-model="form.expires_at" type="date" class="form-control" :min="today" required />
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
import { formatDate } from '@/shared/utils/adminFormat';

defineProps({
  sessionHours: { type: Number, default: 4 },
  maxExecutions: { type: Number, default: 200 }
});

const apps = ref([]);
const codes = ref([]);
const message = ref({ text: '', type: '' });
const showNew = ref(false);
const formError = ref('');
const today = new Date().toISOString().slice(0, 10);
const form = ref({});

// Solo las apps que admiten invitados (por ahora, el IDE Online C23).
const guestApps = computed(() => apps.value.filter(app => app.guest));

function appName(id) {
  return apps.value.find(app => app.id === id)?.name || id;
}

function formatDay(value) {
  const [y, m, d] = value.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

async function load() {
  try {
    const [appsData, codesData] = await Promise.all([api.get('admin/apps'), api.get('admin/guest-codes')]);
    apps.value = appsData.apps || [];
    codes.value = codesData.guest_codes || [];
  } catch (err) {
    message.value = { text: err.message || 'No se pudieron cargar los códigos.', type: 'error' };
  }
}

function openNew() {
  form.value = { app: guestApps.value[0]?.id || '', code: '', description: '', max_uses: 100, permanent: true, expires_at: '' };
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
    await api.post('admin/guest-codes', body);
    showNew.value = false;
    message.value = { text: `Código "${body.code.toUpperCase()}" creado para ${appName(body.app)}.`, type: 'success' };
    await load();
  } catch (err) {
    formError.value = err.message || 'Error al crear el código de invitado.';
  }
}

async function revoke(gc) {
  if (!confirm(`¿Revocar el código "${gc.code}"? Nadie más podrá ingresar con él.`)) return;
  try {
    await api.delete(`admin/guest-codes?id=${gc.id}`);
    message.value = { text: `Código "${gc.code}" revocado.`, type: 'success' };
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
