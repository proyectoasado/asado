<template>
  <div id="app-root">
    <router-view v-slot="{ Component }">
      <Transition name="fade" mode="out-in">
        <component :is="Component" />
      </Transition>
    </router-view>
    <SystemNotice />
  </div>
</template>

<script setup>
import { watchEffect } from 'vue';
import { useRoute } from 'vue-router';
import SystemNotice from '@/shared/components/SystemNotice.vue';
import { useAuthStore } from '@/shared/stores/auth';

// Título de la pestaña: el de la app o sección (meta.title de la ruta). Puede
// ser una función de la sesión, para que cambie al ingresar o salir.
const route = useRoute();
const authStore = useAuthStore();
watchEffect(() => {
  const title = route.meta.title;
  document.title = (typeof title === 'function' ? title(authStore) : title) || 'asado';
});

// La sesión se verifica una sola vez en router.beforeEach (antes de montar la
// vista). Hacerlo también aquí duplicaba /api/config y /api/auth/me.
</script>

<style>
#app-root {
  width: 100vw;
  height: 100vh;
  overflow: hidden;
}
</style>
