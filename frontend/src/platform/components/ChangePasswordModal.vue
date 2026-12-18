<template>
  <!-- Cambio de la propia contraseña (POST /api/auth/password). Pide la
       actual: una sesión abierta en otra computadora no alcanza para
       cambiarla. Al guardar se cierran las demás sesiones de la cuenta. -->
  <AppModal
    :model-value="modelValue"
    title="🔑 Cambiar contraseña"
    max-width="440px"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <div v-if="done" class="change-done">
      <p>✅ {{ done }}</p>
      <p class="form-hint">Se cerraron las sesiones abiertas en otros navegadores o dispositivos.</p>
      <div class="modal-footer-custom">
        <button type="button" class="btn btn-primary" @click="$emit('update:modelValue', false)">Listo</button>
      </div>
    </div>

    <form v-else @submit.prevent="submit">
      <!-- Campo oculto con el usuario: permite que el gestor de contraseñas
           del navegador asocie la clave nueva a la cuenta. -->
      <input type="text" name="username" :value="authStore.user?.username" autocomplete="username" hidden readonly />

      <div class="form-group">
        <label for="chg-current">Contraseña actual</label>
        <input
          id="chg-current"
          v-model="current"
          type="password"
          class="form-input"
          autocomplete="current-password"
          required
        />
      </div>

      <PasswordFields
        v-model:password="password"
        v-model:confirm="confirm"
        v-model:valid="valid"
        :username="authStore.user?.username || ''"
        :email="authStore.user?.email || ''"
        label="Contraseña nueva"
        id-prefix="chg"
      />

      <div v-if="error" class="alert-error" role="alert">{{ error }}</div>

      <div class="modal-footer-custom">
        <button type="button" class="btn btn-secondary" @click="$emit('update:modelValue', false)">Cancelar</button>
        <button type="submit" class="btn btn-primary" :disabled="saving || !current || !valid || current === password">
          <span v-if="saving" class="spinner spinner-sm"></span>
          <span v-else>Cambiar contraseña</span>
        </button>
      </div>
      <p v-if="current && password && current === password" class="form-hint">
        La contraseña nueva tiene que ser distinta de la actual.
      </p>
    </form>
  </AppModal>
</template>

<script setup>
import { ref, watch } from 'vue';
import AppModal from '@/shared/components/AppModal.vue';
import PasswordFields from '@/shared/components/PasswordFields.vue';
import { useAuthStore } from '@/shared/stores/auth';
import { api } from '@/shared/utils/api';

const props = defineProps({
  modelValue: { type: Boolean, default: false }
});
defineEmits(['update:modelValue']);

const authStore = useAuthStore();
const current = ref('');
const password = ref('');
const confirm = ref('');
const valid = ref(false);
const saving = ref(false);
const error = ref('');
const done = ref('');

// Cada vez que se abre, el formulario empieza vacío: las contraseñas no
// quedan en memoria después de cerrarlo.
watch(() => props.modelValue, open => {
  if (!open) return;
  current.value = '';
  password.value = '';
  confirm.value = '';
  error.value = '';
  done.value = '';
});

async function submit() {
  saving.value = true;
  error.value = '';
  try {
    const data = await api.post('auth/password', {
      current_password: current.value,
      new_password: password.value
    });
    done.value = data.message || 'Contraseña actualizada.';
    current.value = '';
    password.value = '';
    confirm.value = '';
  } catch (err) {
    error.value = err.message || 'No se pudo cambiar la contraseña.';
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.alert-error {
  background: rgba(239, 68, 68, 0.15);
  border-left: 3px solid var(--danger);
  color: var(--danger);
  padding: 8px 12px;
  border-radius: 4px;
  font-size: 13px;
  margin-bottom: 12px;
}

.change-done p {
  font-size: 14px;
  line-height: 1.6;
  margin: 0 0 8px;
}

.modal-footer-custom {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 14px;
}
</style>
