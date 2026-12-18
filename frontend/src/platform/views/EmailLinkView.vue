<template>
  <!-- Destino de los enlaces enviados por mail: /verificar?token=... y
       /restablecer?token=... -->
  <PublicPage width="480px">
    <div class="link-card">
      <template v-if="mode === 'verify'">
        <h1>Confirmar email</h1>
        <p v-if="loading" class="muted">Confirmando...</p>
        <p v-else-if="error" class="admin-message error">{{ error }}</p>
        <template v-else>
          <p class="admin-message success">{{ message }}</p>
          <router-link to="/?ingresar=1" class="btn btn-primary link-btn">Iniciar sesión</router-link>
        </template>
      </template>

      <template v-else>
        <h1>Nueva contraseña</h1>
        <p v-if="loading" class="muted">Verificando el enlace...</p>
        <p v-else-if="error && !username" class="admin-message error">{{ error }}</p>
        <template v-else-if="done">
          <p class="admin-message success">{{ message }}</p>
          <router-link to="/?ingresar=1" class="btn btn-primary link-btn">Iniciar sesión</router-link>
        </template>
        <form v-else @submit.prevent="submitReset">
          <p class="muted">
            Elegí una contraseña nueva para <strong>{{ username }}</strong>. {{ policyText }}
          </p>
          <div class="form-group">
            <label for="reset-password">Nueva contraseña</label>
            <input id="reset-password" v-model="password" type="password" class="form-input"
                   autocomplete="new-password" maxlength="128" required>
          </div>
          <div class="form-group">
            <label for="reset-password-confirm">Repetir contraseña</label>
            <input id="reset-password-confirm" v-model="confirm" type="password" class="form-input"
                   autocomplete="new-password" maxlength="128" required>
          </div>
          <p v-if="error" class="admin-message error">{{ error }}</p>
          <button type="submit" class="btn btn-primary" :disabled="saving || !password">
            {{ saving ? 'Guardando...' : 'Cambiar contraseña' }}
          </button>
        </form>
      </template>
    </div>
  </PublicPage>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { api } from '@/shared/utils/api';
import { useAuthStore } from '@/shared/stores/auth';
import PublicPage from '@/platform/components/PublicPage.vue';

const props = defineProps({
  mode: { type: String, required: true } // 'verify' | 'reset'
});

const route = useRoute();
const authStore = useAuthStore();
const token = String(route.query.token || '');

const loading = ref(true);
const error = ref('');
const message = ref('');
const username = ref('');
const password = ref('');
const confirm = ref('');
const saving = ref(false);
const done = ref(false);

const policyText = computed(() => {
  const min = authStore.config.password_policy?.min_length || 8;
  return `Mínimo ${min} caracteres, con al menos una letra y un número o símbolo.`;
});

onMounted(async () => {
  if (!token) {
    error.value = 'Falta el código del enlace. Abrí el enlace completo que te llegó por mail.';
    loading.value = false;
    return;
  }
  try {
    if (props.mode === 'verify') {
      message.value = (await api.post('auth/verify-email', { token })).message;
    } else {
      username.value = (await api.get(`auth/reset-password?token=${encodeURIComponent(token)}`)).username;
    }
  } catch (err) {
    error.value = err.message;
  } finally {
    loading.value = false;
  }
});

async function submitReset() {
  error.value = '';
  if (password.value !== confirm.value) {
    error.value = 'La contraseña y su confirmación no coinciden.';
    return;
  }
  saving.value = true;
  try {
    message.value = (await api.post('auth/reset-password', { token, new_password: password.value })).message;
    done.value = true;
  } catch (err) {
    error.value = err.message;
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.link-card {
  border: 1px solid var(--border-color);
  border-radius: 10px;
  background-color: var(--bg-dark);
  padding: 24px;
}

h1 {
  font-size: 22px;
  font-weight: 600;
  margin-bottom: 14px;
}

.muted {
  color: var(--text-muted);
  font-size: 13.5px;
  line-height: 1.6;
  margin-bottom: 14px;
}

.link-btn {
  text-decoration: none;
}
</style>
