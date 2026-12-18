<template>
  <!-- Línea de marca discreta: el IDE es una herramienta del proyecto asado. -->
  <p class="asado-note">
    <img :src="asadoIcon" alt="" class="asado-note-icon">
    <span><slot>IDE Online C23 es una app de <strong>asado</strong>, Ambiente de Software para Aprender a Desarrollar Online.</slot></span>
  </p>
</template>

<script setup>
import asadoIcon from '@/assets/brand/asado-icon.png';
</script>

<style scoped>
.asado-note {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 14px;
  padding: 8px 10px;
  border-radius: 6px;
  background-color: var(--bg-darkest);
  border-left: 3px solid var(--brand-flame);
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-muted);
}

.asado-note-icon {
  width: 22px;
  height: 22px;
  flex-shrink: 0;
}

.asado-note strong {
  color: var(--text-main);
}
</style>
