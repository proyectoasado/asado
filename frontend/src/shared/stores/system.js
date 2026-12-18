import { defineStore } from 'pinia';
import { ref } from 'vue';

// Aviso general de estado del servidor (sobrecarga o sin respuesta). Lo
// disparan las respuestas 503/502/504 de la API y el mensaje "overloaded"
// del WebSocket; se oculta solo después de unos segundos.
const VISIBLE_MS = 20000;

export const useSystemStore = defineStore('system', () => {
  const notice = ref(null); // { kind: 'overloaded' | 'unavailable', message }
  let timer = null;

  function show(kind, message) {
    notice.value = { kind, message };
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { notice.value = null; }, VISIBLE_MS);
  }

  function dismiss() {
    if (timer) clearTimeout(timer);
    notice.value = null;
  }

  return { notice, show, dismiss };
});
