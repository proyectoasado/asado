<template>
  <AppModal
    :model-value="modelValue"
    title="Crear tu cuenta de asado"
    max-width="460px"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <div v-if="verificationMessage" class="verify-box">
      <p>📧 {{ verificationMessage }}</p>
      <div class="modal-footer-custom">
        <button type="button" class="btn btn-primary" @click="$emit('update:modelValue', false)">Entendido</button>
      </div>
    </div>

    <form v-else @submit.prevent="handleSubmit">
      <AsadoNote>
        Con tu cuenta de <strong>asado</strong> accedés a sus aplicaciones<template v-if="appNames">: {{ appNames }}</template>.
        Cada aplicación se habilita con el código que te dé tu docente o institución, y Soporte está siempre disponible.
      </AsadoNote>
      <div class="form-group">
        <label for="reg-username">Nombre de usuario</label>
        <input
          id="reg-username"
          v-model="username"
          type="text"
          class="form-control"
          autocomplete="username"
          placeholder="ej: juan_perez"
          required
        />
      </div>

      <div class="form-group">
        <label for="reg-email">Correo Electrónico</label>
        <input
          id="reg-email"
          v-model="email"
          type="email"
          class="form-control"
          autocomplete="email"
          placeholder="juan@ejemplo.com"
          required
        />
      </div>

      <div class="form-group">
        <label for="reg-code">
          Código de registro{{ requiresCode ? '' : ' (opcional)' }}
        </label>
        <input
          id="reg-code"
          v-model="regCode"
          type="text"
          class="form-control"
          :placeholder="requiresCode ? 'Código provisto por tu docente o institución' : 'Si te dieron uno, ingresalo'"
          :required="requiresCode"
        />
        <p v-if="requiresCode && contactEmail" class="code-help">
          ¿No tenés código? Es gratuito: <a :href="codeRequestLink(contactEmail)">pedilo a {{ contactEmail }}</a>.
        </p>
      </div>

      <PasswordFields
        v-model:password="password"
        v-model:confirm="passwordConfirm"
        v-model:valid="passwordValid"
        :username="username"
        :email="email"
        id-prefix="reg"
      />

      <CaptchaWidget v-if="modelValue" ref="captchaRef" />

      <div v-if="errorMessage" class="alert-error">
        {{ errorMessage }}
        <router-link
          v-if="errorBlocked"
          to="/soporte?categoria=bloqueo"
          class="alert-link"
          @click="$emit('update:modelValue', false)"
        >
          Escribir a soporte
        </router-link>
      </div>

      <div class="modal-footer-custom">
        <button type="button" class="btn btn-secondary" @click="$emit('update:modelValue', false)">
          Cancelar
        </button>
        <button type="submit" class="btn btn-primary" :disabled="loading || !username || !email || !passwordValid || (requiresCode && !regCode)">
          <span v-if="loading" class="spinner spinner-sm"></span>
          <span v-else>Registrarse</span>
        </button>
      </div>
    </form>
  </AppModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { codeRequestLink } from '@/platform/utils/registrationCode';
import AppModal from '@/shared/components/AppModal.vue';
import CaptchaWidget from '@/shared/components/CaptchaWidget.vue';
import AsadoNote from '@/shared/components/brand/AsadoNote.vue';
import PasswordFields from '@/shared/components/PasswordFields.vue';
import { useAuthStore } from '@/shared/stores/auth';

const props = defineProps({
  modelValue: { type: Boolean, default: false }
});

const emit = defineEmits(['update:modelValue', 'success']);

const authStore = useAuthStore();
const username = ref('');
const email = ref('');
const regCode = ref('');
// El panel de asado decide si registrarse exige un código.
const requiresCode = computed(() => authStore.config.registration_requires_code !== false);
const contactEmail = computed(() => authStore.config.registration_contact_email || '');
const password = ref('');
const passwordConfirm = ref('');
const passwordValid = ref(false);
// Aplicaciones del catálogo público (sin Soporte, que es de la plataforma):
// "IDE Online C23 y Pampero SQL".
const appNames = computed(() => {
  const names = authStore.apps.filter(app => !app.platform_feature).map(app => app.name);
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
});
const loading = ref(false);
const errorMessage = ref('');
const errorBlocked = ref(false);
const verificationMessage = ref('');
const captchaRef = ref(null);


watch(() => props.modelValue, (isOpen) => {
  if (isOpen) {
    errorMessage.value = '';
    errorBlocked.value = false;
    verificationMessage.value = '';
  }
});

async function handleSubmit() {
  loading.value = true;
  errorMessage.value = '';

  const turnstileToken = captchaRef.value?.getToken() || '';

  try {
    const data = await authStore.register(username.value, email.value, password.value, regCode.value, turnstileToken);
    if (data.verification_required) {
      verificationMessage.value = data.message;
      return;
    }
    emit('update:modelValue', false);
    emit('success');
  } catch (err) {
    errorMessage.value = err.message || 'Error al crear la cuenta.';
    errorBlocked.value = Boolean(err.data?.blocked);
    captchaRef.value?.reset();
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.form-group {
  margin-bottom: 12px;
}

.form-group label {
  display: block;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-muted);
  margin-bottom: 5px;
}

.form-control {
  width: 100%;
  padding: 8px 12px;
  background-color: var(--bg-darkest);
  border: 1px solid var(--border-color);
  border-radius: 6px;
  color: var(--text-main);
  font-size: 13px;
  outline: none;
}

.form-control:focus {
  border-color: var(--accent);
}

.code-help {
  margin-top: 6px;
  color: var(--text-muted);
  font-size: 12.5px;
  line-height: 1.5;
}

.code-help a {
  color: var(--accent);
  font-weight: 600;
}

.alert-error {
  background: rgba(239, 68, 68, 0.15);
  border-left: 3px solid var(--danger);
  color: #fca5a5;
  padding: 8px 12px;
  border-radius: 4px;
  font-size: 13px;
  margin-bottom: 12px;
}

.verify-box p {
  font-size: 14px;
  line-height: 1.6;
}

.alert-link {
  display: block;
  margin-top: 6px;
  color: var(--accent);
}

.modal-footer-custom {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 14px;
}
</style>
