<template>
  <!-- Selector de apps de asado: inicio y funciones generales (Soporte), apps
       habilitadas y administración. -->
  <div v-if="authStore.isLoggedIn && !authStore.isGuest" ref="root" class="app-switcher">
    <button class="app-switcher-btn" title="Apps de asado" :aria-expanded="open" @click.stop="open = !open">
      <span class="grid-icon" aria-hidden="true">
        <i v-for="n in 9" :key="n"></i>
      </span>
      <span class="sr-only">Apps de asado</span>
    </button>
    <div v-if="open" class="app-switcher-menu" role="menu">
      <router-link to="/" class="app-switcher-item" role="menuitem" @click="open = false">
        <img :src="asadoIcon" alt="" class="app-switcher-icon">
        <span>Inicio</span>
      </router-link>
      <router-link
        v-for="app in platformFeatures"
        :key="app.id"
        :to="app.path"
        class="app-switcher-item"
        role="menuitem"
        @click="open = false"
      >
        <span class="app-switcher-emoji" aria-hidden="true">{{ APP_ICONS[app.id] || '▫️' }}</span>
        <span>{{ app.name }}</span>
      </router-link>
      <div v-if="userApps.length" class="app-switcher-group">Tus apps</div>
      <router-link
        v-for="app in userApps"
        :key="app.id"
        :to="app.path"
        class="app-switcher-item"
        role="menuitem"
        @click="open = false"
      >
        <span class="app-switcher-emoji" aria-hidden="true">{{ APP_ICONS[app.id] || '▫️' }}</span>
        <span>{{ app.name }}</span>
      </router-link>
      <template v-if="authStore.isAdmin || authStore.panelApps.length">
        <div class="app-switcher-group">Administración</div>
        <router-link v-if="authStore.isAdmin" to="/admin" class="app-switcher-item" role="menuitem" @click="open = false">
          <span class="app-switcher-emoji" aria-hidden="true">⚙️</span><span>asado</span>
        </router-link>
        <router-link
          v-for="app in authStore.panelApps"
          :key="`admin-${app.id}`"
          :to="app.admin_path"
          class="app-switcher-item"
          role="menuitem"
          @click="open = false"
        >
          <span class="app-switcher-emoji" aria-hidden="true">⚙️</span><span>{{ app.name }}</span>
        </router-link>
      </template>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useAuthStore } from '@/shared/stores/auth';
import asadoIcon from '@/assets/brand/asado-icon.png';

// Ícono de cada app en el selector y el lanzador.
const APP_ICONS = { ide: '💻', 'pampero-sql': '🗄️', 'visualizador-ae': '🧩', soporte: '🛟' };

const authStore = useAuthStore();
const open = ref(false);
// Soporte y otras funciones generales van junto a "Inicio"; el resto, en "Tus apps".
const platformFeatures = computed(() => authStore.enabledApps.filter(app => app.platform_feature));
const userApps = computed(() => authStore.enabledApps.filter(app => !app.platform_feature));
const root = ref(null);

function onDocumentClick(event) {
  if (root.value && !root.value.contains(event.target)) open.value = false;
}
function onKey(event) {
  if (event.key === 'Escape') open.value = false;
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
.app-switcher {
  position: relative;
}

.app-switcher-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 8px;
  border: 1px solid var(--border-color);
  background: var(--bg-dark);
  cursor: pointer;
}

.app-switcher-btn:hover {
  border-color: var(--accent);
}

.grid-icon {
  display: grid;
  grid-template-columns: repeat(3, 4px);
  gap: 3px;
}

.grid-icon i {
  width: 4px;
  height: 4px;
  border-radius: 1px;
  background-color: var(--text-muted);
}

.app-switcher-btn:hover .grid-icon i {
  background-color: var(--accent);
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}

.app-switcher-menu {
  position: absolute;
  right: 0;
  top: calc(100% + 6px);
  z-index: 1200;
  min-width: 230px;
  padding: 6px;
  border-radius: 8px;
  background-color: var(--bg-darker);
  border: 1px solid var(--border-color);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35);
}

.app-switcher-group {
  padding: 8px 10px 4px;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--text-muted);
}

.app-switcher-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 6px;
  color: var(--text-main);
  text-decoration: none;
  font-size: 13.5px;
}

.app-switcher-item:hover,
.app-switcher-item.router-link-exact-active {
  background-color: var(--bg-panel);
}

.app-switcher-icon {
  width: 20px;
  height: 20px;
}

.app-switcher-emoji {
  width: 20px;
  text-align: center;
}
</style>
