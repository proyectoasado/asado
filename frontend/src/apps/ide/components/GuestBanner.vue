<template>
  <div v-if="authStore.isGuest" class="guest-banner">
    <div class="guest-banner-info">
      <span class="guest-badge">Sesión de Invitado</span>
      <span>⏱️ Tiempo restante: <strong>{{ guestStore.formattedTimeLeft }}</strong></span>
      <span>⚡ Ejecuciones disponibles: <strong>{{ guestStore.remainingExecutions }} / {{ guestStore.maxExecutions }}</strong></span>
      <span class="guest-limits-hint">(Límites: máx 1000 líneas | 16 MB RAM)</span>
    </div>
    <div class="guest-banner-actions">
      <button class="btn btn-secondary btn-sm" title="Descargar archivos antes de salir" @click="filesStore.downloadZip">
        ⬇️ Descargar ZIP
      </button>
      <button class="btn btn-danger btn-sm" @click="handleExit">
        Cerrar sesión
      </button>
    </div>
  </div>
</template>

<script setup>
import { watch } from 'vue';
import { useAuthStore } from '@/shared/stores/auth';
import { useGuestStore } from '@/apps/ide/stores/guest';
import { useFilesStore } from '@/apps/ide/stores/files';

const authStore = useAuthStore();
const guestStore = useGuestStore();
const filesStore = useFilesStore();

// Al vencer el tiempo el servidor ya no acepta la sesión: se avisa y se
// vuelve a la pantalla de inicio en vez de dejar el IDE con errores 401.
watch(() => guestStore.remainingSeconds, async (seconds, before) => {
  if (!authStore.isGuest || seconds > 0 || !(before > 0)) return;
  alert(`Tu sesión de invitado de ${guestStore.sessionHours} horas terminó. `
    + 'Si te quedan ejecuciones, podés volver a entrar con el mismo código desde este navegador y recuperar tus archivos.');
  await authStore.logout();
});

async function handleExit() {
  if (confirm('¿Cerrar sesión de invitado? Podés volver a entrar con el mismo código desde este navegador '
    + 'mientras te queden ejecuciones; para conservar tus archivos en otro lado, descargalos en ZIP.')) {
    await authStore.logout();
  }
}
</script>

<style scoped>
.guest-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: linear-gradient(90deg, #1d4670, var(--brand-blue-deep));
  color: #eff6ff;
  padding: 6px 16px;
  font-size: 13px;
  border-bottom: 1px solid var(--brand-blue);
  z-index: 100;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);
}

.guest-banner-info {
  display: flex;
  align-items: center;
  gap: 16px;
}

.guest-limits-hint {
  color: #bfdbfe;
  font-size: 11px;
}

.guest-banner-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
</style>
