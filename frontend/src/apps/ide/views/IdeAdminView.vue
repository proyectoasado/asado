<template>
  <!-- Administración de la app IDE Online C23: bitácoras de ejecuciones.
       Las cuentas, los cursos y los códigos (de acceso y de invitado) se
       administran en asado. -->
  <AdminShell
    title="Administración del IDE"
    tag="IDE Online C23"
    :menu="MENU"
    :current="current"
    :links="[
      { to: '/ide-c23', label: '💻 Ir al IDE' },
      { to: '/admin', label: '⚙️ Administración de asado' }
    ]"
    @select="go"
  >
    <AdminLogs
      v-if="LOG_KINDS[current]"
      :key="`${current}-${logFiltersKey}`"
      :kind="LOG_KINDS[current]"
      :initial-filters="logFilters"
    />
  </AdminShell>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AdminShell from '@/shared/components/AdminShell.vue';
import AdminLogs from '@/shared/components/AdminLogs.vue';

const MENU = [
  {
    title: 'Bitácoras',
    items: [
      { id: 'log_executions', icon: '▶️', label: 'Ejecuciones de usuarios' },
      { id: 'log_guest_executions', icon: '⚡', label: 'Ejecuciones de invitados' }
    ]
  }
];

const LOG_KINDS = {
  log_executions: 'executions',
  log_guest_executions: 'guest-executions'
};

const VALID = new Set(MENU.flatMap(g => g.items.map(i => i.id)));

const route = useRoute();
const router = useRouter();

// Los códigos de invitado y los cursos pasaron a la administración de asado.
if (['guest_codes', 'courses', 'csv'].includes(route.query.seccion)) {
  router.replace({ path: '/admin', query: { seccion: route.query.seccion } });
}

const current = computed(() => (VALID.has(route.query.seccion) ? route.query.seccion : 'log_executions'));

// ?q= filtra la bitácora al llegar (p. ej., las ejecuciones de un código de
// invitado desde la administración de asado).
const logFilters = ref(typeof route.query.q === 'string' ? { q: route.query.q } : {});
const logFiltersKey = ref(0);

function go(id, filters = {}) {
  logFilters.value = filters;
  logFiltersKey.value++;
  router.replace({ query: { ...route.query, seccion: id } });
}
</script>
