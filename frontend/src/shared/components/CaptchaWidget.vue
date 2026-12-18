<template>
  <!-- Captcha de los formularios públicos. Con ALTCHA (por defecto) el
       desafío lo genera y verifica nuestra API: sin terceros ni rastreo, y se
       resuelve solo al cargar. Con Turnstile se usa el widget de Cloudflare.
       Sin captcha configurado no muestra nada y getToken() devuelve ''. -->
  <div v-if="provider === 'altcha'" class="captcha-box">
    <altcha-widget
      ref="altchaEl"
      challenge="/api/captcha/challenge"
      auto="onload"
      language="es-419"
      hidefooter
      @statechange="onAltchaState"
    ></altcha-widget>
  </div>
  <div v-else-if="provider === 'turnstile'" ref="container" class="captcha-box"></div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useAuthStore } from '@/shared/stores/auth';
import { usePreferencesStore } from '@/shared/stores/preferences';

const authStore = useAuthStore();
const prefs = usePreferencesStore();
const provider = computed(() => authStore.config.captcha_provider || 'none');
const container = ref(null);
const altchaEl = ref(null);
const altchaPayload = ref('');
let widgetId = null;
let retryTimer = null;

function onAltchaState(event) {
  altchaPayload.value = event.detail?.state === 'verified' ? event.detail.payload || '' : '';
}

// El widget de ALTCHA (MIT) se carga solo si hace falta, empaquetado con el
// frontend; el de Turnstile viene del script de Cloudflare.
async function loadAltcha() {
  await import('altcha');
  await import('altcha/i18n/es-419');
}

function renderTurnstile(attempt = 0) {
  const siteKey = authStore.config.turnstile_site_key;
  if (!siteKey || !container.value || widgetId !== null) return;
  if (!window.turnstile) {
    if (attempt < 50) retryTimer = setTimeout(() => renderTurnstile(attempt + 1), 200);
    return;
  }
  widgetId = window.turnstile.render(container.value, {
    sitekey: siteKey,
    theme: prefs.theme === 'light' ? 'light' : 'dark'
  });
}

function ensureTurnstileScript() {
  if (document.querySelector('script[data-turnstile]')) return;
  const script = document.createElement('script');
  script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  script.async = true;
  script.dataset.turnstile = '1';
  document.head.appendChild(script);
}

function getToken() {
  if (provider.value === 'altcha') return altchaPayload.value;
  if (provider.value === 'turnstile' && widgetId !== null && window.turnstile) {
    return window.turnstile.getResponse(widgetId) || '';
  }
  return '';
}

function reset() {
  if (provider.value === 'altcha') {
    altchaPayload.value = '';
    altchaEl.value?.reset?.();
    altchaEl.value?.verify?.();
  } else if (widgetId !== null && window.turnstile) {
    window.turnstile.reset(widgetId);
  }
}

onMounted(async () => {
  if (provider.value === 'altcha') {
    await loadAltcha();
  } else if (provider.value === 'turnstile') {
    ensureTurnstileScript();
    renderTurnstile();
  }
});

onBeforeUnmount(() => {
  if (retryTimer) clearTimeout(retryTimer);
  if (widgetId !== null && window.turnstile) window.turnstile.remove(widgetId);
});

defineExpose({ getToken, reset });
</script>

<style scoped>
.captcha-box {
  display: flex;
  justify-content: center;
  margin-bottom: 12px;
}

/* Colores del widget de ALTCHA alineados con el tema. */
.captcha-box :deep(altcha-widget) {
  --altcha-color-base: var(--bg-darkest);
  --altcha-color-base-content: var(--text-main);
  --altcha-border-color: var(--border-color);
  --altcha-color-primary: var(--accent);
  --altcha-color-primary-content: var(--accent-contrast);
  --altcha-max-width: 100%;
}
</style>
