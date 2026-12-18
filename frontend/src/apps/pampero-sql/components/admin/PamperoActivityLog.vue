<template>
  <!-- Registro de consultas y verificaciones de Pampero SQL (lo escribe el
       gateway de asado). De cada resultado se guarda la cantidad de filas,
       nunca las filas. -->
  <section class="admin-section">
    <div class="section-header">
      <div>
        <h3>{{ title }}</h3>
        <p class="section-subtitle">{{ subtitle }}</p>
      </div>
    </div>

    <p v-if="userFilter" class="user-filter">
      Actividad de <strong>{{ userFilter.username }}</strong>
      <button type="button" class="btn btn-secondary btn-sm" @click="$emit('clear-user')">✕ Ver todos</button>
    </p>

    <LogViewer
      :key="`${scope}-${userFilter?.id || ''}`"
      :endpoint="`app-admin/${app}/activity`"
      :fixed-params="fixedParams"
      :columns="columns"
      :filters="filters"
      clickable
      @select="openDetail"
    />

    <AppModal v-model="showDetail" :title="detail?.action === 'check' ? 'Verificación de ejercicio' : 'Consulta'" max-width="760px">
      <LoadingSpinner v-if="loadingDetail" text="Cargando..." />
      <p v-else-if="detailError" class="admin-message error">{{ detailError }}</p>
      <template v-else-if="detail">
        <dl class="detail-grid">
          <dt>Fecha</dt><dd>{{ formatDate(detail.created_at) }}</dd>
          <template v-if="detail.role === 'guest'">
            <dt>Código de invitado</dt><dd class="cell-mono">{{ detail.guest_code || '—' }}</dd>
          </template>
          <template v-else>
            <dt>Usuario</dt>
            <dd>
              {{ detail.username }}
              <span class="role-badge" :class="`role-${detail.role}`">{{ roleLabel(detail.role) }}</span>
            </dd>
          </template>
          <template v-if="detail.action === 'check'">
            <dt>Ejercicio</dt><dd>Guía <code>{{ detail.guide }}</code>, ejercicio {{ detail.exercise }}</dd>
          </template>
          <dt>Resultado</dt>
          <dd><span class="status-pill" :class="outcome(detail).cls">{{ outcome(detail).label }}</span></dd>
          <dt>Filas</dt><dd>{{ detail.row_count ?? '—' }}</dd>
          <dt>Tiempo</dt><dd>{{ formatDuration(detail.duration_ms) }}</dd>
          <dt>IP</dt><dd class="cell-mono">{{ detail.ip || '—' }}</dd>
          <dt>Dispositivo</dt><dd class="cell-mono">{{ detail.device_id || '—' }}</dd>
        </dl>
        <h5>SQL</h5>
        <pre class="code-pre">{{ detail.input || '(vacío)' }}</pre>
        <template v-if="detail.error">
          <h5>Error</h5>
          <pre class="code-pre code-output">{{ detail.error }}</pre>
        </template>
      </template>
    </AppModal>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue';
import { api } from '@/shared/utils/api';
import AppModal from '@/shared/components/AppModal.vue';
import LoadingSpinner from '@/shared/components/LoadingSpinner.vue';
import LogViewer from '@/shared/components/LogViewer.vue';
import { formatDate, formatDuration, roleLabel } from '@/shared/utils/adminFormat';

const props = defineProps({
  app: { type: String, default: 'pampero-sql' },
  // users | guests
  scope: { type: String, default: 'users' },
  // admin | teacher (los docentes ven solo a sus estudiantes)
  level: { type: String, default: 'admin' },
  // { id, username }: solo la actividad de esa cuenta.
  userFilter: { type: Object, default: null }
});
defineEmits(['clear-user']);

const guests = computed(() => props.scope === 'guests');

const title = computed(() => {
  if (guests.value) return 'Consultas de invitados';
  return props.level === 'teacher' ? 'Consultas de mis estudiantes' : 'Consultas de usuarios';
});
const subtitle = computed(() => (guests.value
  ? 'Consultas y verificaciones hechas con códigos de invitado. Hacé clic en una fila para ver el SQL completo.'
  : props.level === 'teacher'
    ? 'Consultas y verificaciones de los estudiantes de tus cursos activos. Hacé clic en una fila para ver el SQL completo.'
    : 'Consultas y verificaciones de estudiantes, docentes y administradores. Hacé clic en una fila para ver el SQL completo.'));

const fixedParams = computed(() => ({
  scope: props.scope,
  ...(props.userFilter ? { user_id: props.userFilter.id } : {})
}));

function outcome(item) {
  if (item.action === 'check' && item.success) {
    return item.correct
      ? { label: 'Correcto', cls: 'status-ok' }
      : { label: 'Incorrecto', cls: 'status-warn' };
  }
  return item.success ? { label: 'OK', cls: 'status-ok' } : { label: 'Error', cls: 'status-error' };
}

const date = (item) => ({ text: formatDate(item.created_at) });

const columns = computed(() => [
  { key: 'created_at', label: 'Fecha', render: date, cellClass: 'cell-nowrap' },
  guests.value
    ? { key: 'guest_code', label: 'Código', render: (i) => ({ text: i.guest_code || '—', cls: 'cell-mono' }) }
    : { key: 'username', label: 'Usuario' },
  {
    key: 'action',
    label: 'Tipo',
    render: (i) => (i.action === 'check' ? `Verificación ${i.guide}/${i.exercise}` : 'Consulta'),
    cellClass: 'cell-nowrap'
  },
  { key: 'input', label: 'SQL', cellClass: 'cell-truncate cell-mono', render: (i) => ({ text: i.input || '—', title: i.input }) },
  { key: 'success', label: 'Resultado', render: (i) => { const o = outcome(i); return { text: o.label, cls: `status-pill ${o.cls}` }; } },
  { key: 'row_count', label: 'Filas', render: (i) => i.row_count ?? '—' },
  { key: 'duration_ms', label: 'Tiempo', render: (i) => formatDuration(i.duration_ms), cellClass: 'cell-nowrap' },
  { key: 'ip', label: 'IP', cellClass: 'cell-mono' },
  { key: 'device_id', label: 'Dispositivo', cellClass: 'cell-truncate cell-mono', render: (i) => ({ text: i.device_id || '—', title: i.device_id }) }
]);

const filters = computed(() => [
  {
    key: 'q',
    label: 'Buscar',
    type: 'search',
    placeholder: guests.value ? 'Código, dispositivo, IP o SQL' : 'Usuario, dispositivo, IP o SQL'
  },
  ...(guests.value || props.level === 'teacher' ? [] : [{
    key: 'role',
    label: 'Rol',
    type: 'select',
    options: [
      { value: '', label: 'Todos' },
      { value: 'student', label: 'Estudiantes' },
      { value: 'teacher', label: 'Docentes' },
      { value: 'admin', label: 'Administradores' }
    ]
  }]),
  {
    key: 'action',
    label: 'Tipo',
    type: 'select',
    options: [{ value: '', label: 'Todos' }, { value: 'query', label: 'Consultas' }, { value: 'check', label: 'Verificaciones' }]
  },
  {
    key: 'result',
    label: 'Resultado',
    type: 'select',
    options: [
      { value: '', label: 'Todos' },
      { value: 'ok', label: 'OK' },
      { value: 'error', label: 'Con error' },
      { value: 'correct', label: 'Ejercicio correcto' },
      { value: 'incorrect', label: 'Ejercicio incorrecto' }
    ]
  },
  { key: 'from', label: 'Desde', type: 'date' },
  { key: 'to', label: 'Hasta', type: 'date' }
]);

const showDetail = ref(false);
const loadingDetail = ref(false);
const detailError = ref('');
const detail = ref(null);

async function openDetail(item) {
  detail.value = null;
  detailError.value = '';
  loadingDetail.value = true;
  showDetail.value = true;
  try {
    detail.value = (await api.get(`app-admin/${props.app}/activity/${item.id}`)).item;
  } catch (err) {
    detailError.value = err.message || 'No se pudo cargar el registro.';
  } finally {
    loadingDetail.value = false;
  }
}
</script>

<style scoped>
.user-filter {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}
</style>
