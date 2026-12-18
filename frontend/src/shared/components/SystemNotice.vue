<template>
  <Transition name="notice">
    <div v-if="system.notice" class="system-notice" :class="system.notice.kind" role="alert">
      <span class="notice-icon" aria-hidden="true">{{ system.notice.kind === 'overloaded' ? '⏳' : '⚠️' }}</span>
      <div class="notice-text">
        <strong>{{ system.notice.kind === 'overloaded' ? 'Sistema sobrecargado' : 'El servidor no responde' }}</strong>
        <span>{{ system.notice.message }}</span>
      </div>
      <button class="notice-close" title="Cerrar aviso" @click="system.dismiss">×</button>
    </div>
  </Transition>
</template>

<script setup>
import { useSystemStore } from '@/shared/stores/system';

const system = useSystemStore();
</script>

<style scoped>
.system-notice {
  position: fixed;
  top: 12px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 3000;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: min(560px, calc(100vw - 32px));
  padding: 12px 14px;
  border-radius: 8px;
  background-color: var(--bg-darker);
  border: 1px solid var(--warning);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  color: var(--text-main);
  font-size: 13px;
}

.system-notice.unavailable {
  border-color: var(--danger);
}

.notice-icon {
  font-size: 18px;
  line-height: 1.2;
}

.notice-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  line-height: 1.45;
}

.notice-close {
  background: none;
  border: none;
  color: var(--text-muted);
  font-size: 18px;
  cursor: pointer;
  line-height: 1;
}

.notice-enter-active,
.notice-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.notice-enter-from,
.notice-leave-to {
  opacity: 0;
  transform: translate(-50%, -8px);
}
</style>
