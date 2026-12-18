<template>
  <section class="admin-section">
    <div class="section-header">
      <div>
        <h3>{{ config.title }}</h3>
        <p class="section-subtitle">{{ config.subtitle }}</p>
      </div>
    </div>

    <LogViewer
      :key="kind"
      :endpoint="`admin/logs/${kind}`"
      :columns="config.columns"
      :filters="config.filters"
      :clickable="Boolean(config.detail)"
      :initial-values="initialFilters"
      @select="openDetail"
    />

    <!-- Detalle de una ejecución: código y salida se piden aparte -->
    <AppModal v-model="showExecution" title="Detalle de la ejecución" max-width="820px">
      <LoadingSpinner v-if="loadingDetail" text="Cargando..." />
      <p v-else-if="detailError" class="admin-message error">{{ detailError }}</p>
      <template v-else-if="execution">
        <dl class="detail-grid">
          <dt>Fecha</dt><dd>{{ formatDate(execution.created_at) }} → {{ formatDate(execution.finished_at) }}</dd>
          <dt>Usuario</dt>
          <dd>
            {{ execution.username }}
            <span class="role-badge" :class="`role-${execution.role}`">{{ roleLabel(execution.role) }}</span>
          </dd>
          <template v-if="execution.role === 'guest'">
            <dt>Cupón / dispositivo</dt><dd>{{ execution.guest_code || '—' }} · <span class="cell-mono">{{ execution.device_id || '—' }}</span></dd>
          </template>
          <dt>Archivo</dt><dd class="cell-mono">{{ execution.file_path }}</dd>
          <dt>Compilación</dt>
          <dd>
            <span class="status-pill" :class="compilerStatus(execution).cls">{{ compilerStatus(execution).label }}</span>
            {{ execution.error_count }} {{ execution.error_count === 1 ? 'error' : 'errores' }} ·
            {{ execution.warning_count }} {{ execution.warning_count === 1 ? 'advertencia' : 'advertencias' }}
          </dd>
          <dt>Ejecución</dt>
          <dd>
            <span class="status-pill" :class="runResult(execution).cls">{{ runResult(execution).label }}</span>
            <span v-if="execution.duration_ms !== null"> · {{ formatDuration(execution.duration_ms) }}</span>
          </dd>
          <dt>IP</dt><dd class="cell-mono">{{ execution.ip || '—' }}</dd>
        </dl>
        <h5>Código compilado</h5>
        <pre class="code-pre">{{ execution.source_code || '(vacío)' }}</pre>
        <h5>Salida del compilador</h5>
        <pre class="code-pre code-output"><span
          v-for="(line, i) in outputLines"
          :key="i"
          :class="line.cls"
        >{{ line.text }}
</span></pre>
      </template>
    </AppModal>

    <!-- Detalle genérico (acciones e inicios de sesión) -->
    <AppModal v-model="showGeneric" :title="genericTitle" max-width="620px">
      <dl v-if="selected" class="detail-grid">
        <template v-for="row in genericRows" :key="row.label">
          <dt>{{ row.label }}</dt>
          <dd :class="row.cls">{{ row.value }}</dd>
        </template>
      </dl>
      <template v-if="selected && kind === 'actions' && hasDetails">
        <h5>Datos de la acción</h5>
        <pre class="code-pre code-output">{{ JSON.stringify(selected.details, null, 2) }}</pre>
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
import {
  ACTION_CATEGORIES,
  COMPILER_STATUS,
  actionLabel,
  formatDate,
  formatDuration,
  roleLabel,
  runResult
} from '@/shared/utils/adminFormat';

const props = defineProps({
  // logins | actions | executions | guest-executions | password-resets
  kind: { type: String, required: true },
  initialFilters: { type: Object, default: () => ({}) }
});

const ROLE_OPTIONS = [
  { value: '', label: 'Todos' },
  { value: 'student', label: 'Estudiantes' },
  { value: 'teacher', label: 'Docentes' },
  { value: 'admin', label: 'Administradores' }
];
const DATE_FILTERS = [
  { key: 'from', label: 'Desde', type: 'date' },
  { key: 'to', label: 'Hasta', type: 'date' }
];
const STATUS_OPTIONS = [
  { value: '', label: 'Todas' },
  { value: 'ok', label: 'Compiló' },
  { value: 'error', label: 'Error de compilación' },
  { value: 'timeout', label: 'Compilación excedida' },
  { value: 'aborted', label: 'Cortada al compilar' },
  { value: 'failed', label: 'Falla del servidor' }
];
const END_OPTIONS = [
  { value: '', label: 'Todos' },
  { value: 'finished', label: 'Finalizó' },
  { value: 'exit_error', label: 'Código de salida ≠ 0' },
  { value: 'stopped_by_user', label: 'Detenido' },
  { value: 'timeout', label: 'Tiempo excedido' },
  { value: 'output_limit', label: 'Salida excesiva' },
  { value: 'disconnected', label: 'Desconectado' }
];

const role = (key = 'role') => (item) => ({ text: roleLabel(item[key]), cls: `role-badge role-${item[key] || 'system'}` });
const date = (key) => (item) => ({ text: formatDate(item[key]) });
const compilerStatus = (item) => COMPILER_STATUS[item.compiler_status] || { label: item.compiler_status, cls: 'status-muted' };
const executionColumns = (guests) => [
  { key: 'created_at', label: 'Fecha', render: date('created_at'), cellClass: 'cell-nowrap' },
  guests
    ? { key: 'guest_code', label: 'Cupón', render: (i) => ({ text: i.guest_code || '—', cls: 'cell-mono' }) }
    : { key: 'username', label: 'Usuario' },
  guests
    ? { key: 'device_id', label: 'Dispositivo', render: (i) => ({ text: i.device_id || '—', title: i.device_id }), cellClass: 'cell-truncate cell-mono' }
    : { key: 'role', label: 'Rol', render: role() },
  { key: 'file_path', label: 'Archivo', cellClass: 'cell-truncate cell-mono', render: (i) => ({ text: i.file_path, title: i.file_path }) },
  {
    key: 'compiler_status',
    label: 'Compilación',
    render: (i) => {
      const s = compilerStatus(i);
      const counts = i.error_count || i.warning_count ? ` (${i.error_count}E/${i.warning_count}W)` : '';
      return { text: s.label + counts, cls: `status-pill ${s.cls}` };
    }
  },
  { key: 'end_reason', label: 'Ejecución', render: (i) => { const r = runResult(i); return { text: r.label, cls: `status-pill ${r.cls}` }; } },
  { key: 'duration_ms', label: 'Duración', render: (i) => formatDuration(i.duration_ms), cellClass: 'cell-nowrap' },
  { key: 'ip', label: 'IP', cellClass: 'cell-mono' }
];

const CONFIGS = {
  logins: {
    title: 'Inicios de sesión',
    subtitle: 'Intentos de ingreso exitosos y fallidos, con IP y navegador. Los fallidos con usuario entre paréntesis son registros o cupones inválidos.',
    detail: 'generic',
    filters: [
      { key: 'q', label: 'Buscar', type: 'search', placeholder: 'Usuario, IP o navegador' },
      { key: 'role', label: 'Rol', type: 'select', options: [...ROLE_OPTIONS, { value: 'guest', label: 'Invitados' }] },
      { key: 'success', label: 'Resultado', type: 'select', options: [
        { value: '', label: 'Todos' }, { value: 'ok', label: 'Exitosos' }, { value: 'fail', label: 'Fallidos' }
      ] },
      ...DATE_FILTERS
    ],
    columns: [
      { key: 'login_at', label: 'Fecha', render: date('login_at'), cellClass: 'cell-nowrap' },
      { key: 'username', label: 'Usuario' },
      { key: 'role', label: 'Rol', render: (i) => (i.role ? role()(i) : '—') },
      { key: 'success', label: 'Resultado', render: (i) => ({ text: i.success ? 'Exitoso' : 'Fallido', cls: `status-pill ${i.success ? 'status-ok' : 'status-error'}` }) },
      { key: 'ip', label: 'IP', cellClass: 'cell-mono' },
      { key: 'user_agent_desc', label: 'Navegador', render: (i) => ({ text: i.user_agent_desc || '—', title: i.user_agent }) }
    ]
  },
  actions: {
    title: 'Acciones',
    subtitle: 'Qué hizo cada usuario: administración, sesión y cuenta, archivos (sin los guardados) y acciones de docentes.',
    detail: 'generic',
    filters: [
      { key: 'q', label: 'Buscar', type: 'search', placeholder: 'Usuario, objetivo o IP' },
      { key: 'action', label: 'Tipo de acción', type: 'select', options: [{ value: '', label: 'Todas' }, ...ACTION_CATEGORIES] },
      { key: 'role', label: 'Rol de quien la hizo', type: 'select', options: [...ROLE_OPTIONS, { value: 'guest', label: 'Invitados' }, { value: 'system', label: 'Sistema / consola' }] },
      ...DATE_FILTERS
    ],
    columns: [
      { key: 'created_at', label: 'Fecha', render: date('created_at'), cellClass: 'cell-nowrap' },
      { key: 'actor_username', label: 'Usuario' },
      { key: 'actor_role', label: 'Rol', render: role('actor_role') },
      { key: 'action', label: 'Acción', render: (i) => ({ text: actionLabel(i.action), title: i.action }) },
      { key: 'target', label: 'Sobre', cellClass: 'cell-truncate', render: (i) => ({ text: i.target || '—', title: i.target }) },
      { key: 'ip', label: 'IP', cellClass: 'cell-mono' }
    ]
  },
  executions: {
    title: 'Ejecuciones de usuarios',
    subtitle: 'Compilaciones y ejecuciones de estudiantes, docentes y administradores. Hacé clic en una fila para ver el código y la salida de gcc.',
    detail: 'execution',
    filters: [
      { key: 'q', label: 'Buscar', type: 'search', placeholder: 'Usuario, archivo o IP' },
      { key: 'role', label: 'Rol', type: 'select', options: ROLE_OPTIONS },
      { key: 'status', label: 'Compilación', type: 'select', options: STATUS_OPTIONS },
      { key: 'end_reason', label: 'Ejecución', type: 'select', options: END_OPTIONS },
      ...DATE_FILTERS
    ],
    columns: executionColumns(false)
  },
  'guest-executions': {
    title: 'Ejecuciones de invitados',
    subtitle: 'Compilaciones y ejecuciones hechas con cupones de invitado. Hacé clic en una fila para ver el código y la salida de gcc.',
    detail: 'execution',
    filters: [
      { key: 'q', label: 'Buscar', type: 'search', placeholder: 'Cupón, dispositivo, archivo o IP' },
      { key: 'status', label: 'Compilación', type: 'select', options: STATUS_OPTIONS },
      { key: 'end_reason', label: 'Ejecución', type: 'select', options: END_OPTIONS },
      ...DATE_FILTERS
    ],
    columns: executionColumns(true)
  },
  'password-resets': {
    title: 'Restablecimientos de clave',
    subtitle: 'Contraseñas cambiadas por otra persona: administradores, admins de una app (desde su panel), docentes (a alumnos de sus cursos) o la consola del servidor.',
    detail: null,
    filters: [
      { key: 'q', label: 'Buscar', type: 'search', placeholder: 'Usuario afectado, responsable o IP' },
      { key: 'role', label: 'Hecho por', type: 'select', options: [
        { value: '', label: 'Todos' }, { value: 'admin', label: 'Administradores' },
        { value: 'app_admin', label: 'Admins de una app' },
        { value: 'teacher', label: 'Docentes' }, { value: 'consola', label: 'Consola' }
      ] },
      ...DATE_FILTERS
    ],
    columns: [
      { key: 'created_at', label: 'Fecha', render: date('created_at'), cellClass: 'cell-nowrap' },
      { key: 'target_username', label: 'Usuario afectado' },
      { key: 'actor_username', label: 'Realizado por' },
      { key: 'actor_role', label: 'Rol', render: role('actor_role') },
      { key: 'course', label: 'Curso' },
      { key: 'ip', label: 'IP', cellClass: 'cell-mono' }
    ]
  }
};

const config = computed(() => CONFIGS[props.kind] || CONFIGS.actions);

// Detalle
const showExecution = ref(false);
const showGeneric = ref(false);
const loadingDetail = ref(false);
const detailError = ref('');
const execution = ref(null);
const selected = ref(null);

const outputLines = computed(() => {
  const text = execution.value?.compiler_output || 'Sin mensajes del compilador.';
  return text.split('\n').map(line => ({
    text: line,
    cls: /\berror:/.test(line) ? 'line-error' : /\bwarning:/.test(line) ? 'line-warning' : /\bnote:/.test(line) ? 'line-note' : ''
  }));
});

const hasDetails = computed(() => selected.value?.details && Object.keys(selected.value.details).length > 0);

const genericTitle = computed(() => (props.kind === 'logins' ? 'Detalle del inicio de sesión' : 'Detalle de la acción'));

const genericRows = computed(() => {
  const s = selected.value;
  if (!s) return [];
  if (props.kind === 'logins') {
    return [
      { label: 'Fecha', value: formatDate(s.login_at) },
      { label: 'Usuario', value: s.username },
      { label: 'Rol', value: s.role ? roleLabel(s.role) : '—' },
      { label: 'Resultado', value: s.success ? 'Exitoso' : 'Fallido' },
      { label: 'IP', value: s.ip || '—', cls: 'cell-mono' },
      { label: 'Navegador', value: s.user_agent_desc || '—' },
      { label: 'User-Agent', value: s.user_agent || '—', cls: 'cell-mono' }
    ];
  }
  return [
    { label: 'Fecha', value: formatDate(s.created_at) },
    { label: 'Usuario', value: `${s.actor_username} (${roleLabel(s.actor_role)})` },
    { label: 'Acción', value: `${actionLabel(s.action)} · ${s.action}` },
    { label: 'Sobre', value: s.target || '—' },
    { label: 'IP', value: s.ip || '—', cls: 'cell-mono' },
    { label: 'Navegador', value: s.user_agent_desc || '—' }
  ];
});

async function openDetail(item) {
  if (config.value.detail === 'execution') {
    execution.value = null;
    detailError.value = '';
    loadingDetail.value = true;
    showExecution.value = true;
    try {
      const data = await api.get(`ide/admin/executions/${item.id}`);
      execution.value = data.execution;
    } catch (err) {
      detailError.value = err.message || 'No se pudo cargar la ejecución.';
    } finally {
      loadingDetail.value = false;
    }
  } else if (config.value.detail === 'generic') {
    selected.value = item;
    showGeneric.value = true;
  }
}
</script>
