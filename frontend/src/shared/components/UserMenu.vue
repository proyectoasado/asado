<template>
  <!-- Menú de la cuenta de asado (barra de la plataforma y de las
       administraciones): Mis cursos, cambiar contraseña, tema, Acerca de y
       cerrar sesión. -->
  <div ref="menuRoot" class="user-menu">
    <button class="user-menu-btn" :aria-expanded="menuOpen" @click.stop="menuOpen = !menuOpen">
      <span aria-hidden="true">👤</span>
      <span class="user-menu-name">{{ authStore.user.username }}</span>
      <span aria-hidden="true">▾</span>
    </button>
    <div v-if="menuOpen" class="user-menu-list" role="menu">
      <router-link
        v-if="authStore.hasCourses"
        to="/cursos"
        class="user-menu-item"
        role="menuitem"
        @click="menuOpen = false"
      >🎓 Mis cursos</router-link>
      <!-- Dentro de una app, la barra deja estos enlaces en el menú. -->
      <template v-if="withLinks">
        <router-link to="/novedades" class="user-menu-item" role="menuitem" @click="menuOpen = false">
          📰 Novedades
        </router-link>
        <router-link :to="supportLink" class="user-menu-item" role="menuitem" @click="menuOpen = false">
          🛟 Soporte
        </router-link>
      </template>
      <button v-if="!authStore.isGuest" class="user-menu-item" role="menuitem" @click="changePassword">
        🔑 Cambiar contraseña
      </button>
      <button class="user-menu-item" role="menuitem" @click="toggleTheme">
        {{ prefs.theme === 'dark' ? '☀️ Tema claro' : '🌙 Tema oscuro' }}
      </button>
      <button class="user-menu-item" role="menuitem" @click="about">ℹ️ Acerca de</button>
      <button class="user-menu-item danger" role="menuitem" @click="logout">🚪 Cerrar sesión</button>
    </div>
    <AboutModal v-model="showAbout" />
    <ChangePasswordModal v-model="showChangePassword" />
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '@/shared/stores/auth';
import { usePreferencesStore } from '@/shared/stores/preferences';
import AboutModal from '@/platform/components/AboutModal.vue';
import ChangePasswordModal from '@/platform/components/ChangePasswordModal.vue';

defineProps({
  // Sumar Novedades y Soporte (barra de una app, que no los muestra aparte).
  withLinks: { type: Boolean, default: false }
});

const authStore = useAuthStore();
const prefs = usePreferencesStore();
const router = useRouter();
const route = useRoute();

// Desde Pampero SQL o el Visualizador, Soporte abre una consulta sobre esa app.
const SUPPORT_CATEGORY = { '/pampero-sql': 'pampero', '/visualizador-ae': 'visualizador' };
const supportLink = computed(() => {
  const prefix = Object.keys(SUPPORT_CATEGORY).find((p) => route.path.startsWith(p));
  return prefix ? `/soporte?categoria=${SUPPORT_CATEGORY[prefix]}` : '/soporte';
});
const menuOpen = ref(false);
const menuRoot = ref(null);
const showAbout = ref(false);
const showChangePassword = ref(false);

function toggleTheme() {
  prefs.toggleTheme();
  menuOpen.value = false;
}

function about() {
  menuOpen.value = false;
  showAbout.value = true;
}

function changePassword() {
  menuOpen.value = false;
  showChangePassword.value = true;
}

async function logout() {
  menuOpen.value = false;
  await authStore.logout();
  router.push('/');
}

function onDocumentClick(event) {
  if (menuRoot.value && !menuRoot.value.contains(event.target)) menuOpen.value = false;
}
function onKey(event) {
  if (event.key === 'Escape') menuOpen.value = false;
}
onMounted(() => {
  document.addEventListener('click', onDocumentClick);
  document.addEventListener('keydown', onKey);
});
onBeforeUnmount(() => {
  document.removeEventListener('click', onDocumentClick);
  document.removeEventListener('keydown', onKey);
});
</script>

<style scoped>
.user-menu {
  position: relative;
}

.user-menu-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid var(--border-color);
  background: var(--bg-dark);
  color: var(--text-main);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}

.user-menu-btn:hover {
  border-color: var(--accent);
}

.user-menu-list {
  position: absolute;
  right: 0;
  top: calc(100% + 6px);
  z-index: 1200;
  min-width: 190px;
  padding: 6px;
  border-radius: 8px;
  background-color: var(--bg-darker);
  border: 1px solid var(--border-color);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35);
}

.user-menu-item {
  display: block;
  width: 100%;
  padding: 8px 10px;
  border: none;
  border-radius: 6px;
  background: none;
  color: var(--text-main);
  font: inherit;
  font-size: 13.5px;
  text-align: left;
  cursor: pointer;
  text-decoration: none;
  box-sizing: border-box;
}

.user-menu-item:hover {
  background-color: var(--bg-panel);
}

.user-menu-item.danger {
  color: var(--danger);
}

@media (max-width: 560px) {
  .user-menu-name {
    display: none;
  }
}
</style>
