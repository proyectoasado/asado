<template>
  <AppModal
    :model-value="modelValue"
    :title="TITLES[mode]"
    max-width="420px"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <AsadoNote v-if="mode === 'login'">
      Ingresás a <strong>asado</strong>. Con tu cuenta accedés a sus aplicaciones, como el IDE Online C23.
    </AsadoNote>

    <!-- Ingresar -->
    <form v-if="mode === 'login'" @submit.prevent="handleSubmit">
      <div class="form-group">
        <label for="login-username">Usuario o Correo</label>
        <input
          id="login-username"
          v-model="username"
          type="text"
          class="form-control"
          placeholder="usuario o email"
          required
          autofocus
        />
      </div>

      <div class="form-group">
        <label for="login-password">Contraseña</label>
        <input
          id="login-password"
          v-model="password"
          type="password"
          class="form-control"
          placeholder="••••••••"
          required
        />
        <button
          v-if="authStore.config.mail_enabled"
          type="button"
          class="link-button forgot-link"
          @click="switchMode('forgot')"
        >
          ¿Olvidaste tu contraseña?
        </button>
      </div>

      <CaptchaWidget :key="`login-${widgetKey}`" ref="turnstile" />

      <div v-if="errorMessage" class="alert-error">
        {{ errorMessage }}
        <div v-if="errorKind === 'blocked'" class="alert-action">
          <router-link to="/soporte?categoria=bloqueo" @click="$emit('update:modelValue', false)">
            Escribir a soporte
          </router-link>
        </div>
        <div v-else-if="errorKind === 'unverified'" class="alert-action">
          <button type="button" class="link-button" @click="switchMode('resend')">
            Enviarme otro enlace de confirmación
          </button>
        </div>
      </div>

      <div class="modal-footer-custom">
        <button type="button" class="btn btn-secondary" @click="$emit('update:modelValue', false)">
          Cancelar
        </button>
        <button type="submit" class="btn btn-primary" :disabled="loading || !username || !password">
          <span v-if="loading" class="spinner spinner-sm"></span>
          <span v-else>Entrar</span>
        </button>
      </div>
    </form>

    <!-- Pedir un enlace por mail: restablecer la clave o confirmar el email -->
    <form v-else @submit.prevent="requestLink">
      <p class="mode-help">
        {{ mode === 'forgot'
          ? 'Ingresá tu usuario o email y te mandamos un enlace para elegir una contraseña nueva.'
          : 'Ingresá tu usuario o email y te mandamos otro enlace para confirmar tu cuenta.' }}
      </p>
      <div class="form-group">
        <label for="link-identifier">Usuario o Correo</label>
        <input id="link-identifier" v-model="username" type="text" class="form-control" required />
      </div>

      <CaptchaWidget :key="`link-${widgetKey}`" ref="turnstile" />

      <div v-if="linkMessage" class="alert-success">{{ linkMessage }}</div>
      <div v-if="errorMessage" class="alert-error">{{ errorMessage }}</div>

      <div class="modal-footer-custom">
        <button type="button" class="btn btn-secondary" @click="switchMode('login')">
          Volver
        </button>
        <button type="submit" class="btn btn-primary" :disabled="loading || !username || Boolean(linkMessage)">
          <span v-if="loading" class="spinner spinner-sm"></span>
          <span v-else>Enviar enlace</span>
        </button>
      </div>
    </form>
  </AppModal>
</template>

<script setup>
import { ref, watch } from 'vue';
import { api } from '@/shared/utils/api';
import AppModal from '@/shared/components/AppModal.vue';
import AsadoNote from '@/shared/components/brand/AsadoNote.vue';
import CaptchaWidget from '@/shared/components/CaptchaWidget.vue';
import { useAuthStore } from '@/shared/stores/auth';

const props = defineProps({
  modelValue: { type: Boolean, default: false }
});

const emit = defineEmits(['update:modelValue', 'success']);

const TITLES = {
  login: 'Ingresar a asado',
  forgot: 'Restablecer contraseña',
  resend: 'Confirmar tu email'
};

const authStore = useAuthStore();
const mode = ref('login');
const username = ref('');
const password = ref('');
const loading = ref(false);
const errorMessage = ref('');
// '' | 'blocked' | 'unverified': agrega la acción que corresponde al error.
const errorKind = ref('');
const linkMessage = ref('');
const turnstile = ref(null);
// Cada vista monta su propio captcha (un token sirve una sola vez).
const widgetKey = ref(0);

function switchMode(next) {
  mode.value = next;
  errorMessage.value = '';
  errorKind.value = '';
  linkMessage.value = '';
  widgetKey.value++;
}

watch(() => props.modelValue, (isOpen) => {
  if (isOpen) switchMode('login');
});

async function handleSubmit() {
  loading.value = true;
  errorMessage.value = '';
  errorKind.value = '';

  try {
    await authStore.login(username.value, password.value, turnstile.value?.getToken() || '');
    emit('update:modelValue', false);
    emit('success');
  } catch (err) {
    errorMessage.value = err.message || 'Credenciales inválidas.';
    if (err.data?.blocked) errorKind.value = 'blocked';
    else if (err.data?.email_unverified) errorKind.value = 'unverified';
    turnstile.value?.reset();
  } finally {
    loading.value = false;
  }
}

async function requestLink() {
  loading.value = true;
  errorMessage.value = '';
  try {
    const endpoint = mode.value === 'forgot' ? 'auth/forgot-password' : 'auth/resend-verification';
    const data = await api.post(endpoint, {
      identifier: username.value.trim(),
      captcha: turnstile.value?.getToken() || ''
    });
    linkMessage.value = data.message;
  } catch (err) {
    errorMessage.value = err.message || 'No se pudo enviar el enlace.';
    turnstile.value?.reset();
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.form-group {
  margin-bottom: 14px;
}

.form-group label {
  display: block;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-muted);
  margin-bottom: 6px;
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

.alert-error {
  background: rgba(239, 68, 68, 0.15);
  border-left: 3px solid var(--danger);
  color: #fca5a5;
  padding: 8px 12px;
  border-radius: 4px;
  font-size: 13px;
  margin-bottom: 12px;
}

.alert-success {
  background: rgba(16, 185, 129, 0.12);
  border-left: 3px solid var(--success);
  color: var(--text-main);
  padding: 8px 12px;
  border-radius: 4px;
  font-size: 13px;
  margin-bottom: 12px;
  line-height: 1.5;
}

.alert-action {
  margin-top: 6px;
}

.alert-action a,
.link-button {
  color: var(--accent);
  font-size: 12.5px;
}

.link-button {
  background: none;
  border: none;
  padding: 0;
  cursor: pointer;
  text-decoration: underline;
}

.forgot-link {
  margin-top: 6px;
}

.mode-help {
  font-size: 13px;
  color: var(--text-muted);
  line-height: 1.5;
  margin-bottom: 14px;
}

.modal-footer-custom {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 14px;
}
</style>
