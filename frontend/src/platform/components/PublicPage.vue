<template>
  <!-- Marco de las páginas públicas (novedades, soporte, enlaces por mail) -->
  <div class="public-page">
    <PlatformHeader />
    <main class="public-main" :style="{ maxWidth: width }">
      <slot></slot>
    </main>
  </div>
</template>

<script setup>
import PlatformHeader from '@/platform/components/PlatformHeader.vue';

defineProps({
  width: { type: String, default: '880px' }
});
</script>

<style scoped>
.public-page {
  height: 100vh;
  overflow-y: auto;
  background-color: var(--bg-darkest);
  color: var(--text-main);
}









.public-main {
  margin: 0 auto;
  padding: 28px 16px 48px;
}

</style>
