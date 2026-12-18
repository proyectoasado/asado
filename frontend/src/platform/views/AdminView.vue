<template>
  <!-- Administración de la plataforma asado: cuentas, registro, bloqueos,
       cursos, acceso a aplicaciones y códigos de invitado, soporte, estado del
       sistema y bitácoras de cuentas. La de cada app
       (por ejemplo, el IDE) tiene su propio panel. -->
  <AdminShell
    title="Administración de asado"
    tag="Plataforma"
    :menu="MENU"
    :current="current"
    :links="[{ to: '/ide-c23/admin', label: '⚙️ Administración del IDE' }]"
    :badges="{ support: openTickets }"
    @select="go"
  >
    <AdminUsers v-if="current === 'users'" />
    <AdminRegCodes v-else-if="current === 'reg_codes'" />
    <AdminAppAccess v-else-if="current === 'app_access'" />
    <AdminGuestCodes
      v-else-if="current === 'guest_codes'"
      :session-hours="authStore.config.guest_session_hours || 4"
      :max-executions="authStore.config.guest_max_executions || 200"
    />
    <AdminBlocks v-else-if="current === 'blocks'" />
    <AdminCourses v-else-if="current === 'courses'" />
    <AdminCsv v-else-if="current === 'csv'" />
    <AdminSupport v-else-if="current === 'support'" @changed="loadOpenTickets" />
    <AdminSystem v-else-if="current === 'system'" />
    <AdminLogs
      v-else-if="LOG_KINDS[current]"
      :key="`${current}-${logFiltersKey}`"
      :kind="LOG_KINDS[current]"
      :initial-filters="logFilters"
    />
  </AdminShell>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AdminShell from '@/shared/components/AdminShell.vue';
import AdminLogs from '@/shared/components/AdminLogs.vue';
import AdminUsers from '@/platform/components/admin/AdminUsers.vue';
import AdminRegCodes from '@/platform/components/admin/AdminRegCodes.vue';
import AdminAppAccess from '@/platform/components/admin/AdminAppAccess.vue';
import AdminGuestCodes from '@/platform/components/admin/AdminGuestCodes.vue';
import { useAuthStore } from '@/shared/stores/auth';
import AdminBlocks from '@/platform/components/admin/AdminBlocks.vue';
import AdminSupport from '@/platform/components/admin/AdminSupport.vue';
import AdminSystem from '@/platform/components/admin/AdminSystem.vue';
import AdminCourses from '@/platform/components/admin/AdminCourses.vue';
import AdminCsv from '@/platform/components/admin/AdminCsv.vue';
import { api } from '@/shared/utils/api';

const MENU = [
  {
    title: 'Cuentas',
    items: [
      { id: 'users', icon: '👥', label: 'Usuarios, roles y apps' },
      { id: 'reg_codes', icon: '🎟️', label: 'Registro y códigos' },
      { id: 'blocks', icon: '🚫', label: 'Bloqueos' }
    ]
  },
  {
    title: 'Cursos',
    items: [
      { id: 'courses', icon: '🏫', label: 'Cursos, docentes y códigos' },
      { id: 'csv', icon: '📥', label: 'Inscripción por CSV' }
    ]
  },
  {
    title: 'Aplicaciones',
    items: [
      { id: 'app_access', icon: '🔑', label: 'Acceso a aplicaciones' },
      { id: 'guest_codes', icon: '⚡', label: 'Códigos de invitado' }
    ]
  },
  {
    title: 'Soporte',
    items: [{ id: 'support', icon: '🛟', label: 'Tickets' }]
  },
  {
    title: 'Sistema',
    items: [{ id: 'system', icon: '📊', label: 'Estado del sistema' }]
  },
  {
    title: 'Bitácoras',
    items: [
      { id: 'log_logins', icon: '🔐', label: 'Inicios de sesión' },
      { id: 'log_actions', icon: '📝', label: 'Acciones' },
      { id: 'log_password_resets', icon: '🔑', label: 'Restablecimientos de clave' }
    ]
  }
];

// Sección del menú → tipo de bitácora en /api/admin/logs/<tipo>.
const LOG_KINDS = {
  log_logins: 'logins',
  log_actions: 'actions',
  log_password_resets: 'password-resets'
};

// Secciones que son de la administración del IDE (enlaces viejos).
const IDE_SECTIONS = new Set(['log_executions', 'log_guest_executions']);

const VALID = new Set(MENU.flatMap(g => g.items.map(i => i.id)));

const authStore = useAuthStore();
const route = useRoute();
const router = useRouter();

if (IDE_SECTIONS.has(route.query.seccion)) {
  router.replace({ path: '/ide-c23/admin', query: { seccion: route.query.seccion } });
}

// La sección vive en la URL (?seccion=...): refrescar o volver atrás
// conserva dónde estaba el administrador.
const current = computed(() => (VALID.has(route.query.seccion) ? route.query.seccion : 'users'));

const logFilters = ref({});
const logFiltersKey = ref(0);

function go(id, filters = {}) {
  logFilters.value = filters;
  logFiltersKey.value++;
  router.replace({ query: { ...route.query, seccion: id } });
}

// Tickets abiertos (contador del menú).
const openTickets = ref(0);

async function loadOpenTickets() {
  try {
    openTickets.value = (await api.get('admin/support?status=abierto&page_size=1')).open_count || 0;
  } catch {
    openTickets.value = 0;
  }
}

onMounted(loadOpenTickets);
</script>
