<template>
  <div class="spinner-container" :class="{ 'spinner-overlay': overlay }">
    <div class="spinner" :class="sizeClass"></div>
    <span v-if="text" class="spinner-text">{{ text }}</span>
  </div>
</template>

<script setup>
import { computed } from 'vue';

const props = defineProps({
  text: { type: String, default: '' },
  size: { type: String, default: 'md' }, // 'sm' | 'md' | 'lg'
  overlay: { type: Boolean, default: false }
});

const sizeClass = computed(() => {
  if (props.size === 'sm') return 'spinner-sm';
  if (props.size === 'lg') return 'spinner-lg';
  return '';
});
</script>

<style scoped>
.spinner-container {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.spinner-overlay {
  position: absolute;
  inset: 0;
  background: rgba(18, 18, 20, 0.75);
  backdrop-filter: blur(2px);
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  z-index: 1000;
}

.spinner-text {
  font-size: 13px;
  color: var(--text-muted);
}
</style>
