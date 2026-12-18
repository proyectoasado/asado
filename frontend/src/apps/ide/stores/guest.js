import { defineStore } from 'pinia';
import { ref, computed } from 'vue';

const DEVICE_ID_KEY = 'c23_device_uuid';
// Copia local de los archivos del invitado, una por código: si la sesión
// vence o se cierra, al volver a entrar con el mismo código en este navegador
// la API la restaura (mientras queden ejecuciones). La clave vieja, única para
// todos los códigos, se borra.
const GUEST_FILES_PREFIX = 'c23_guest_files:';
const LEGACY_GUEST_FILES_KEY = 'c23_guest_local_files';

function filesKey(code) {
  return GUEST_FILES_PREFIX + String(code || '').trim().toUpperCase();
}

export const useGuestStore = defineStore('guest', () => {
  const deviceId = ref('');
  // Valores reales: llegan del servidor en guest_info (login y /auth/me).
  const remainingSeconds = ref(0);
  const remainingExecutions = ref(0);
  const maxExecutions = ref(200);
  const sessionHours = ref(4);
  // Qué cuenta el cupo en la app del invitado ("ejecuciones", "consultas").
  const usageLabel = ref('ejecuciones');
  // Momento (reloj del navegador) en que vence la sesión. El contador se
  // recalcula contra esta marca: no se atrasa si la pestaña queda en segundo
  // plano y el navegador frena los setInterval.
  const expiresAt = ref(0);
  const guestCode = ref('');
  const timerInterval = ref(null);

  // Inicializar o recuperar Device ID
  function initDevice() {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = 'dev_' + (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15) + Date.now().toString(36));
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    deviceId.value = id;
    return id;
  }

  // Formato para mostrar tiempo hh:mm:ss
  const formattedTimeLeft = computed(() => {
    const s = Math.max(0, remainingSeconds.value);
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  });

  function startTimer(initialSeconds) {
    stopTimer();
    expiresAt.value = Date.now() + Math.max(0, initialSeconds) * 1000;
    const tick = () => {
      remainingSeconds.value = Math.max(0, Math.round((expiresAt.value - Date.now()) / 1000));
      if (remainingSeconds.value === 0) stopTimer();
    };
    tick();
    timerInterval.value = setInterval(tick, 1000);
  }

  function applyInfo(info) {
    if (!info) return;
    maxExecutions.value = info.max_executions ?? maxExecutions.value;
    sessionHours.value = info.session_hours ?? sessionHours.value;
    remainingExecutions.value = info.remaining_executions ?? 0;
    usageLabel.value = info.usage_label || usageLabel.value;
    startTimer(info.remaining_seconds ?? 0);
  }

  function stopTimer() {
    if (timerInterval.value) {
      clearInterval(timerInterval.value);
      timerInterval.value = null;
    }
  }

  function setCode(code) {
    guestCode.value = String(code || '').trim().toUpperCase();
  }

  // Almacenamiento local de archivos para invitados (solo ruta y contenido).
  function saveLocalFiles(files) {
    if (!guestCode.value) return;
    try {
      const snapshot = files.map(f => ({ path: f.path, content: f.content || '', is_folder: Boolean(f.is_folder) }));
      localStorage.setItem(filesKey(guestCode.value), JSON.stringify(snapshot));
      localStorage.removeItem(LEGACY_GUEST_FILES_KEY);
    } catch (e) {
      console.warn('[guest] No se pudo guardar en localStorage:', e);
    }
  }

  function getLocalFiles(code) {
    try {
      const raw = localStorage.getItem(filesKey(code));
      const files = raw ? JSON.parse(raw) : null;
      return Array.isArray(files) ? files : null;
    } catch {
      return null;
    }
  }

  function forgetLocalFiles(code) {
    try {
      localStorage.removeItem(filesKey(code));
    } catch {
      // Sin acceso a localStorage no hay nada que borrar.
    }
  }

  // Al salir se corta el reloj pero se conservan los archivos locales: sirven
  // para volver a entrar con el mismo código.
  function endSession() {
    stopTimer();
    guestCode.value = '';
    try {
      localStorage.removeItem('c23_guest_session');
    } catch {
      // Ídem.
    }
  }

  return {
    deviceId,
    remainingSeconds,
    remainingExecutions,
    maxExecutions,
    sessionHours,
    usageLabel,
    guestCode,
    formattedTimeLeft,
    initDevice,
    startTimer,
    stopTimer,
    applyInfo,
    saveLocalFiles,
    getLocalFiles,
    forgetLocalFiles,
    setCode,
    endSession
  };
});
