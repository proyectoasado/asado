<template>
  <AppModal
    :model-value="modelValue"
    title="🎟️ Acceso de Invitado"
    max-width="460px"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <form @submit.prevent="handleSubmit">
      <AsadoNote>
        El acceso de invitado es solo para {{ appName }}, una app de <strong>asado</strong>, y no crea una cuenta.
      </AsadoNote>
      <p class="guest-modal-desc">
        Ingresa un código de promoción o cupón de invitado para probar {{ isIde ? 'el IDE' : appName }} de forma inmediata.
      </p>

      <div v-if="isIde" class="guest-perks">
        <div class="perk-item">⏱️ Sesiones de <strong>{{ sessionHours }} horas</strong></div>
        <div class="perk-item">⚡ <strong>{{ maxExecutions }} ejecuciones</strong> de código C23 por código y dispositivo</div>
        <div class="perk-item">🔁 Podés volver a entrar con el mismo código mientras te queden ejecuciones</div>
        <div class="perk-item">💾 Autoguardado, copia en este navegador y descarga en ZIP</div>
      </div>
      <div v-else class="guest-perks">
        <div class="perk-item">⏱️ Sesiones de <strong>{{ sessionHours }} horas</strong></div>
        <div class="perk-item">⚡ <strong>{{ appLimit.max_uses }} {{ appLimit.label }}</strong> por código y dispositivo</div>
        <div class="perk-item">🔁 Podés volver a entrar con el mismo código mientras te queden {{ appLimit.label }}</div>
        <div v-if="app === 'visualizador-ae'" class="perk-item">
          💾 Tus archivos se guardan durante la sesión y conservan copia local en este navegador
        </div>
        <div v-else class="perk-item">🕘 El historial de consultas queda solo en este navegador</div>
      </div>

      <div class="form-group">
        <label for="guest-code-input">Código de Invitado</label>
        <input
          id="guest-code-input"
          v-model="code"
          type="text"
          class="form-control"
          placeholder="Ej: DEMO2026, PROMO-ALUMNOS..."
          required
          autofocus
        />
      </div>

      <!-- Captcha (ALTCHA o Turnstile, según la configuración) -->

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
        <button type="submit" class="btn btn-primary" :disabled="loading || !code.trim()">
          <span v-if="loading" class="spinner spinner-sm"></span>
          <span v-else>{{ isIde ? 'Ingresar al IDE' : `Ingresar a ${appName}` }}</span>
        </button>
      </div>
    </form>
  </AppModal>
</template>

<script setup>
import { computed, ref, onMounted, watch } from 'vue';
import AppModal from '@/shared/components/AppModal.vue';
import CaptchaWidget from '@/shared/components/CaptchaWidget.vue';
import AsadoNote from '@/shared/components/brand/AsadoNote.vue';
import { useAuthStore } from '@/shared/stores/auth';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  // App a la que se entra como invitado (el código tiene que ser de esa app).
  app: { type: String, default: 'ide' },
  appName: { type: String, default: 'IDE Online C23' }
});

const emit = defineEmits(['update:modelValue', 'success']);

const authStore = useAuthStore();
const sessionHours = computed(() => authStore.config.guest_session_hours || 4);
const maxExecutions = computed(() => authStore.config.guest_max_executions || 200);
const isIde = computed(() => props.app === 'ide');
const appLimit = computed(() => authStore.config.guest_limits?.[props.app] || { max_uses: '', label: 'usos' });
const code = ref('');
const loading = ref(false);
const errorMessage = ref('');
const errorBlocked = ref(false);
const captchaRef = ref(null);


watch(() => props.modelValue, (isOpen) => {
  if (isOpen) {
    errorMessage.value = '';
    errorBlocked.value = false;
  }
});

async function handleSubmit() {
  loading.value = true;
  errorMessage.value = '';

  const turnstileToken = captchaRef.value?.getToken() || '';

  try {
    await authStore.claimGuestCode(code.value, turnstileToken, props.app);
    emit('update:modelValue', false);
    emit('success');
  } catch (err) {
    errorMessage.value = err.message || 'Código inválido o agotado.';
    errorBlocked.value = Boolean(err.data?.blocked);
    captchaRef.value?.reset();
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.alert-link {
  display: block;
  margin-top: 6px;
  color: var(--accent);
}

.guest-modal-desc {
  font-size: 13px;
  color: var(--text-muted);
  margin-bottom: 14px;
  line-height: 1.5;
}

.guest-perks {
  background: var(--bg-darkest);
  border: 1px solid var(--border-color);
  padding: 10px 14px;
  border-radius: 6px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 16px;
  font-size: 12px;
  color: var(--text-main);
}

.form-group {
  margin-bottom: 16px;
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
  padding: 9px 12px;
  background-color: var(--bg-darkest);
  border: 1px solid var(--border-color);
  border-radius: 6px;
  color: var(--text-main);
  font-size: 14px;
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
  margin-bottom: 14px;
}

.modal-footer-custom {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 10px;
}
</style>
