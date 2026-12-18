<template>
  <!-- Administración de Pampero SQL (/pampero-sql/admin). Entran los admins de
       asado, los admins de la app y los docentes con estudiantes que la usan
       (estos, solo con sus estudiantes). Las cuentas, los cursos y los
       códigos de registro siguen en la administración de asado. -->
  <AdminShell
    v-if="level"
    title="Administración de Pampero SQL"
    tag="Pampero SQL"
    :menu="menu"
    :current="current"
    :links="links"
    @select="go"
  >
    <PamperoActivityLog
      v-if="current === 'activity'"
      :level="level"
      :user-filter="userFilter"
      @clear-user="userFilter = null"
    />
    <PamperoActivityLog v-else-if="current === 'guest_activity'" scope="guests" :level="level" />
    <PamperoAppUsers v-else-if="current === 'users'" :level="level" @show-activity="showUserActivity" />
    <AdminAppAccess
      v-else-if="current === 'codes'"
      :fixed-app="{ id: 'pampero-sql', name: 'Pampero SQL' }"
      endpoint="app-admin/pampero-sql/codes"
    />
  </AdminShell>
  <div v-else class="panel-loading">
    <LoadingSpinner v-if="!error" text="Cargando..." />
    <p v-else class="admin-message error">{{ error }}</p>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '@/shared/utils/api';
import { useAuthStore } from '@/shared/stores/auth';
import AdminShell from '@/shared/components/AdminShell.vue';
import LoadingSpinner from '@/shared/components/LoadingSpinner.vue';
import AdminAppAccess from '@/platform/components/admin/AdminAppAccess.vue';
import PamperoActivityLog from '@/apps/pampero-sql/components/admin/PamperoActivityLog.vue';
import PamperoAppUsers from '@/apps/pampero-sql/components/admin/PamperoAppUsers.vue';

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();

// admin | teacher: lo decide el servidor.
const level = ref('');
const error = ref('');
const userFilter = ref(null);

const menu = computed(() => (level.value === 'teacher'
  ? [
      {
        title: 'Mis estudiantes',
        items: [
          { id: 'activity', icon: '📋', label: 'Consultas' },
          { id: 'users', icon: '🎓', label: 'Estudiantes' }
        ]
      }
    ]
  : [
      {
        title: 'Registro',
        items: [
          { id: 'activity', icon: '📋', label: 'Consultas de usuarios' },
          { id: 'guest_activity', icon: '🎟️', label: 'Consultas de invitados' }
        ]
      },
      {
        title: 'Acceso',
        items: [
          { id: 'users', icon: '👥', label: 'Usuarios con la app' },
          { id: 'codes', icon: '🔑', label: 'Códigos de acceso' }
        ]
      }
    ]));

const valid = computed(() => new Set(menu.value.flatMap(g => g.items.map(i => i.id))));
const current = computed(() => (valid.value.has(route.query.seccion) ? route.query.seccion : 'activity'));

const links = computed(() => [
  { to: '/pampero-sql', label: '🗄️ Ir a Pampero SQL' },
  ...(authStore.isAdmin ? [{ to: '/admin', label: '⚙️ Administración de asado' }] : [])
]);

function go(id) {
  if (id !== 'activity') userFilter.value = null;
  router.replace({ query: { ...route.query, seccion: id } });
}

function showUserActivity(user) {
  userFilter.value = user;
  router.replace({ query: { ...route.query, seccion: 'activity' } });
}

onMounted(async () => {
  try {
    level.value = (await api.get('app-admin/pampero-sql/me')).level;
  } catch (err) {
    error.value = err.message || 'No tenés acceso a la administración de Pampero SQL.';
  }
});
</script>

<style scoped>
.panel-loading {
  display: flex;
  justify-content: center;
  padding: 60px 16px;
}
</style>
