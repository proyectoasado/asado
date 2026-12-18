<template>
  <!-- Código de acceso de una aplicación (por ejemplo, el de una materia):
       habilita la app en la cuenta de asado. -->
  <form class="app-code-form" @submit.prevent="submit">
    <label :for="inputId" class="app-code-label">{{ label }}</label>
    <div class="app-code-row">
      <input
        :id="inputId"
        v-model="code"
        class="form-control"
        autocomplete="off"
        autocapitalize="characters"
        spellcheck="false"
        maxlength="64"
        :placeholder="placeholder"
        required
      >
      <button type="submit" class="btn btn-primary" :disabled="sending || !code.trim()">
        {{ sending ? 'Verificando…' : 'Agregar' }}
      </button>
    </div>
    <p v-if="message.text" class="app-code-message" :class="message.type" role="status">{{ message.text }}</p>
  </form>
</template>

<script setup>
import { ref } from 'vue';
import { api } from '@/shared/utils/api';
import { useAuthStore } from '@/shared/stores/auth';

defineProps({
  label: { type: String, default: '¿Te dieron un código (de una aplicación o de un curso)? Ingresalo acá.' },
  placeholder: { type: String, default: 'Código de la materia, aplicación o curso' }
});
const emit = defineEmits(['redeemed']);

const authStore = useAuthStore();
const inputId = `app-code-${Math.random().toString(36).slice(2, 8)}`;
const code = ref('');
const sending = ref(false);
const message = ref({ text: '', type: '' });

async function submit() {
  sending.value = true;
  message.value = { text: '', type: '' };
  try {
    const data = await api.post('apps/redeem', { code: code.value.trim() });
    message.value = { text: data.message, type: 'success' };
    code.value = '';
    // Se avisa antes de actualizar las apps: al habilitarse, la vista que
    // contiene este formulario puede reemplazarlo y ya no recibiría el evento.
    // (Un código de curso suma al curso: no habilita ninguna app.)
    if (data.kind !== 'course') emit('redeemed', data.app);
    await authStore.fetchApps();
  } catch (err) {
    message.value = { text: err.message || 'No se pudo verificar el código.', type: 'error' };
  } finally {
    sending.value = false;
  }
}
</script>

<style scoped>
.app-code-form {
  text-align: left;
}

.app-code-label {
  display: block;
  margin-bottom: 8px;
  font-size: 13.5px;
  color: var(--text-muted);
}

.app-code-row {
  display: flex;
  gap: 8px;
}

.app-code-row .form-control {
  flex: 1;
  min-width: 0;
  padding: 9px 12px;
  background-color: var(--bg-darkest);
  border: 1px solid var(--border-color);
  border-radius: 6px;
  color: var(--text-main);
  font-size: 14px;
  outline: none;
  text-transform: uppercase;
}

.app-code-row .form-control::placeholder {
  text-transform: none;
}

.app-code-row .form-control:focus {
  border-color: var(--accent);
}

.app-code-message {
  margin-top: 8px;
  font-size: 13px;
}

.app-code-message.success {
  color: var(--success);
}

.app-code-message.error {
  color: var(--danger);
}
</style>
