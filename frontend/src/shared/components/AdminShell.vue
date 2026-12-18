<template>
  <!-- Marco de los paneles de administración (de asado y de cada app):
       barra superior, menú lateral agrupado y el contenido de la sección. -->
  <div class="admin-view-fullscreen">
    <header class="admin-topbar">
      <div class="admin-topbar-left">
        <router-link to="/" title="Inicio de asado"><img :src="asadoIcon" alt="asado" class="admin-brand-icon"></router-link>
        <span class="admin-title">{{ title }}</span>
        <span class="admin-tag">{{ tag }} · {{ versionLabel(authStore.config.version) }}</span>
      </div>
      <div class="admin-topbar-right">
        <router-link v-for="link in links" :key="link.to" :to="link.to" class="btn btn-secondary btn-sm">
          {{ link.label }}
        </router-link>
        <AppSwitcher />
        <UserMenu />
      </div>
    </header>

    <div class="admin-layout">
      <nav class="admin-sidebar" :aria-label="`Secciones de ${title}`">
        <template v-for="group in menu" :key="group.title">
          <div class="admin-sidebar-group">{{ group.title }}</div>
          <button
            v-for="item in group.items"
            :key="item.id"
            class="admin-sidebar-item"
            :class="{ active: current === item.id }"
            :aria-current="current === item.id ? 'page' : undefined"
            @click="$emit('select', item.id)"
          >
            <span>{{ item.icon }}</span>
            <span>{{ item.label }}</span>
            <span v-if="badges[item.id] > 0" class="sidebar-badge">{{ badges[item.id] }}</span>
          </button>
        </template>
      </nav>

      <main class="admin-main-content">
        <slot></slot>
      </main>
    </div>
  </div>
</template>

<script setup>
import { useAuthStore } from '@/shared/stores/auth';
import { versionLabel } from '@/shared/utils/version';
import AppSwitcher from '@/shared/components/AppSwitcher.vue';
import UserMenu from '@/shared/components/UserMenu.vue';
import asadoIcon from '@/assets/brand/asado-icon.png';
import '@/assets/admin.css';

defineProps({
  title: { type: String, required: true },
  tag: { type: String, default: 'asado' },
  menu: { type: Array, required: true },
  current: { type: String, required: true },
  // Accesos rápidos en la barra (p. ej. a la otra administración o a la app).
  links: { type: Array, default: () => [] },
  badges: { type: Object, default: () => ({}) }
});
defineEmits(['select']);

const authStore = useAuthStore();
</script>
