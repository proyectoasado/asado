<template>
  <!-- Logo de asado con su bajada; usa la variante del tema activo. -->
  <img
    class="asado-logo"
    :src="prefs.theme === 'light' ? logoLight : logoDark"
    alt="asado — Ambiente de Software para Aprender a Desarrollar Online"
    :style="{ width }"
    draggable="false"
  >
</template>

<script setup>
import { usePreferencesStore } from '@/shared/stores/preferences';
import logoLight from '@/assets/brand/asado-logo-light.png';
import logoDark from '@/assets/brand/asado-logo-dark.png';

defineProps({
  width: { type: String, default: '240px' }
});

const prefs = usePreferencesStore();
</script>

<style scoped>
.asado-logo {
  display: block;
  max-width: 100%;
  height: auto;
  user-select: none;
}
</style>
