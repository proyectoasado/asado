<template>
  <!-- Barra de la plataforma asado: marca, navegación, apps y cuenta. Dentro
       de una app muestra el nombre de la app (con el ícono de asado, como el
       IDE) y sus botones propios (slot "actions"). -->
  <header class="platform-header">
    <component
      :is="brandIsLink ? 'router-link' : 'div'"
      v-bind="brandIsLink ? { to: '/' } : {}"
      class="platform-brand"
      :title="appName ? `${appName} — una app de asado` : 'asado — Ambiente de Software para Aprender a Desarrollar Online'"
    >
      <img :src="asadoIcon" alt="asado" class="platform-brand-icon">
      <span v-if="appName" class="platform-brand-name app-name">{{ appName }}</span>
      <span v-else class="platform-brand-name">asado</span>
      <span v-if="appSubtitle" class="platform-brand-subtitle">{{ appSubtitle }}</span>
    </component>
    <nav class="platform-nav">
      <slot name="actions" />
      <!-- Dentro de una app, con cuenta, van en el menú de usuario. -->
      <template v-if="!linksInMenu">
        <router-link to="/novedades" class="nav-link">Novedades</router-link>
        <router-link to="/soporte" class="nav-link">Soporte</router-link>
      </template>

      <!-- Sin sesión, en las páginas de la plataforma: enlace al código. -->
      <a
        v-if="sourceUrl"
        :href="sourceUrl"
        class="nav-source"
        target="_blank"
        rel="noopener"
        title="Código fuente"
        aria-label="Código fuente"
      >
        <GitHubIcon />
        <span>Código fuente</span>
      </a>

      <template v-if="!authStore.isLoggedIn">
        <router-link :to="{ path: '/', query: { ingresar: 1 } }" class="btn btn-secondary btn-sm">Ingresar</router-link>
        <router-link
          v-if="authStore.config.allow_registration"
          :to="{ path: '/', query: { registro: 1 } }"
          class="btn btn-primary btn-sm cta"
        >
          Crear cuenta
        </router-link>
      </template>
      <router-link
        v-else-if="authStore.isGuest && route.path !== authStore.guestHome"
        :to="authStore.guestHome"
        class="btn btn-primary btn-sm cta"
      >
        Volver a {{ guestAppName }}
      </router-link>
      <template v-else-if="!authStore.isGuest">
        <AppSwitcher />
        <UserMenu :with-links="linksInMenu" />
      </template>
    </nav>
  </header>
</template>

<script setup>
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useAuthStore } from '@/shared/stores/auth';
import AppSwitcher from '@/shared/components/AppSwitcher.vue';
import UserMenu from '@/shared/components/UserMenu.vue';
import GitHubIcon from '@/shared/components/brand/GitHubIcon.vue';
import asadoIcon from '@/assets/brand/asado-icon.png';

const props = defineProps({
  // Nombre de la app en la que se está (vacío: páginas de la plataforma).
  appName: { type: String, default: '' },
  // Subtítulo de la app, al lado del nombre (por ejemplo, "Laboratorio de consultas").
  appSubtitle: { type: String, default: '' }
});

const authStore = useAuthStore();
const route = useRoute();
const guestAppName = computed(
  () => authStore.apps.find((a) => a.id === authStore.guestApp)?.name || 'tu app'
);
// Un invitado no tiene inicio de asado: la marca no es un enlace.
const brandIsLink = computed(() => !(props.appName && authStore.isGuest));
const sourceUrl = computed(
  () => (!props.appName && !authStore.isLoggedIn && authStore.config.source_code_url) || ''
);
// Con cuenta y dentro de una app, Novedades y Soporte van en el menú de usuario.
const linksInMenu = computed(() => Boolean(props.appName) && authStore.isLoggedIn && !authStore.isGuest);
</script>

<style scoped>
.platform-header {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 16px;
  background-color: var(--bg-darker);
  border-bottom: 1px solid var(--border-color);
}

/* Línea de marca de asado bajo la barra. */
.platform-header::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 2px;
  background: linear-gradient(90deg, var(--brand-blue) 0, var(--brand-blue) 70%, var(--brand-flame) 100%);
  opacity: 0.85;
}

.platform-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  text-decoration: none;
  color: var(--text-main);
}

.platform-brand-icon {
  width: 28px;
  height: 28px;
}

.platform-brand-name {
  font-size: 19px;
  font-weight: 700;
  letter-spacing: -0.01em;
}

.platform-brand-name.app-name {
  font-size: 16px;
  font-weight: 600;
}

.platform-brand-subtitle {
  margin-left: 4px;
  padding-left: 10px;
  border-left: 1px solid var(--border-color);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-muted);
}

@media (max-width: 720px) {
  .platform-brand-subtitle {
    display: none;
  }
}

.platform-nav {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 13px;
}

.nav-link {
  color: var(--text-muted);
  text-decoration: none;
}

.nav-link:hover,
.nav-link.router-link-active {
  color: var(--accent);
}

.nav-source {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-main);
  text-decoration: none;
}

.nav-source:hover {
  color: var(--accent);
}

.platform-nav .btn {
  text-decoration: none;
}

@media (max-width: 560px) {
  .nav-link,
  .nav-source span {
    display: none;
  }
}
</style>
