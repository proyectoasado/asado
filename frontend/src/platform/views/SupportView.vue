<template>
  <!-- App Soporte de asado. Con sesión (y la app habilitada): las consultas
       propias con sus respuestas y una nueva. Sin sesión: el formulario
       público, que sirve también a quien quedó bloqueado. -->
  <PublicPage width="720px">
    <h1>Soporte</h1>
    <p class="page-intro">
      ¿No podés ingresar, tenés un problema con tu cuenta o una consulta? Escribinos y te
      respondemos por email.
    </p>

    <div v-if="isApp" class="support-tabs" role="tablist">
      <button role="tab" :aria-selected="tab === 'mias'" :class="{ active: tab === 'mias' }" @click="tab = 'mias'">
        Mis consultas<span v-if="tickets.length"> ({{ tickets.length }})</span>
      </button>
      <button role="tab" :aria-selected="tab === 'nueva'" :class="{ active: tab === 'nueva' }" @click="tab = 'nueva'">
        Nueva consulta
      </button>
    </div>

    <section v-if="isApp && tab === 'mias'" class="my-tickets">
      <p v-if="loadingTickets" class="muted">Cargando...</p>
      <p v-else-if="ticketsError" class="admin-message error">{{ ticketsError }}</p>
      <p v-else-if="!tickets.length" class="muted">
        Todavía no hiciste consultas. <button type="button" class="link-plain" @click="tab = 'nueva'">Escribinos</button>.
      </p>
      <article v-for="t in tickets" :key="t.id" class="ticket">
        <header class="ticket-head">
          <strong>#{{ t.id }} · {{ t.subject }}</strong>
          <span class="status-chip" :class="t.status">{{ t.status === 'resuelto' ? 'Resuelta' : 'Abierta' }}</span>
        </header>
        <div class="ticket-meta">{{ CATEGORY_LABELS[t.category] }} · {{ formatDate(t.created_at) }}</div>
        <p class="ticket-text">{{ t.message }}</p>
        <div v-for="r in t.reply_list" :key="r.id" class="ticket-reply">
          <div class="ticket-meta">Respuesta de {{ r.admin }} · {{ formatDate(r.created_at) }}</div>
          <p class="ticket-text">{{ r.message }}</p>
        </div>
        <p v-if="!t.reply_list.length" class="ticket-meta">Todavía sin respuesta. Te avisamos por email.</p>
      </article>
    </section>

    <div v-else-if="sentMessage" class="admin-message success sent-box">
      <p>{{ sentMessage }}</p>
      <div class="sent-actions">
        <router-link to="/" class="btn btn-primary btn-sm">Volver al inicio</router-link>
        <button class="btn btn-secondary btn-sm" @click="resetForm">Enviar otra consulta</button>
      </div>
    </div>

    <form v-else class="support-form" @submit.prevent="submit">
      <div class="form-group">
        <label for="support-category">Tipo de consulta</label>
        <select id="support-category" v-model="form.category" class="form-select" required>
          <option v-for="c in CATEGORIES" :key="c.value" :value="c.value">{{ c.label }}</option>
        </select>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="support-name">Nombre</label>
          <input id="support-name" v-model="form.name" class="form-input" maxlength="128" required autocomplete="name">
        </div>
        <div class="form-group">
          <label for="support-email">Email para responderte</label>
          <input id="support-email" v-model="form.email" type="email" class="form-input" maxlength="254" required autocomplete="email">
        </div>
      </div>
      <div v-if="form.category === 'bloqueo' || form.category === 'cuenta'" class="form-group">
        <label for="support-account">Usuario o email de tu cuenta (opcional)</label>
        <input id="support-account" v-model="form.account" class="form-input" maxlength="128"
               placeholder="Con el que intentás ingresar; si sos invitado, el código">
      </div>
      <div class="form-group">
        <label for="support-subject">Asunto</label>
        <input id="support-subject" v-model="form.subject" class="form-input" maxlength="200" required>
      </div>
      <div class="form-group">
        <label for="support-message">Mensaje</label>
        <textarea
          id="support-message"
          v-model="form.message"
          class="form-input support-textarea"
          :maxlength="MAX_MESSAGE"
          rows="7"
          required
          :placeholder="placeholder"
        ></textarea>
        <span class="char-count">{{ form.message.length }} / {{ MAX_MESSAGE }}</span>
      </div>

      <CaptchaWidget ref="turnstile" />

      <p v-if="error" class="admin-message error">{{ error }}</p>

      <div class="form-actions">
        <button type="submit" class="btn btn-primary" :disabled="sending">
          {{ sending ? 'Enviando...' : 'Enviar consulta' }}
        </button>
      </div>
    </form>
  </PublicPage>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { formatDate } from '@/shared/utils/adminFormat';
import { useRoute } from 'vue-router';
import { api } from '@/shared/utils/api';
import { useAuthStore } from '@/shared/stores/auth';
import { useGuestStore } from '@/apps/ide/stores/guest';
import PublicPage from '@/platform/components/PublicPage.vue';
import CaptchaWidget from '@/shared/components/CaptchaWidget.vue';

const CATEGORIES = [
  { value: 'bloqueo', label: 'No puedo ingresar / acceso bloqueado' },
  { value: 'cuenta', label: 'Problema con mi cuenta' },
  { value: 'consulta', label: 'Consulta sobre el IDE Online C23' },
  { value: 'pampero', label: 'Consulta sobre Pampero SQL' },
  { value: 'visualizador', label: 'Consulta sobre el Visualizador Algoritmos y Estructuras' },
  { value: 'otro', label: 'Otro' }
];
const MAX_MESSAGE = 5000;

const route = useRoute();
const authStore = useAuthStore();
const guestStore = useGuestStore();
const turnstile = ref(null);
const sending = ref(false);
const error = ref('');
const sentMessage = ref('');

// Modo app: cuenta de asado con Soporte habilitado.
const isApp = computed(() => authStore.isLoggedIn && !authStore.isGuest && authStore.hasApp('soporte'));
const tab = ref(route.query.categoria ? 'nueva' : 'mias');
const tickets = ref([]);
const loadingTickets = ref(false);
const ticketsError = ref('');
const CATEGORY_LABELS = Object.fromEntries(CATEGORIES.map(c => [c.value, c.label]));

async function loadTickets() {
  if (!isApp.value) return;
  loadingTickets.value = true;
  ticketsError.value = '';
  try {
    tickets.value = (await api.get('support/mine')).tickets || [];
  } catch (err) {
    ticketsError.value = err.message || 'No se pudieron cargar tus consultas.';
  } finally {
    loadingTickets.value = false;
  }
}

onMounted(loadTickets);

function initialForm() {
  const category = CATEGORIES.some(c => c.value === route.query.categoria) ? route.query.categoria : 'consulta';
  const user = authStore.user && authStore.user.role !== 'guest' ? authStore.user : null;
  return {
    category,
    name: user?.username || '',
    email: user?.email || '',
    subject: category === 'bloqueo' ? 'No puedo ingresar' : '',
    account: user?.username || '',
    message: ''
  };
}

const form = reactive(initialForm());

const placeholder = computed(() => (form.category === 'bloqueo'
  ? 'Contanos con qué usuario o código de invitado intentaste entrar y qué mensaje viste.'
  : 'Contanos tu consulta con el mayor detalle posible.'));

async function submit() {
  sending.value = true;
  error.value = '';
  try {
    const data = await api.post('support', {
      ...form,
      // El dispositivo ayuda a revisar bloqueos de invitados.
      device_id: guestStore.initDevice(),
      captcha: turnstile.value?.getToken() || ''
    });
    sentMessage.value = data.message;
    loadTickets();
  } catch (err) {
    error.value = err.message || 'No se pudo enviar la consulta.';
    turnstile.value?.reset();
  } finally {
    sending.value = false;
  }
}

function resetForm() {
  Object.assign(form, initialForm(), { subject: '', category: 'consulta' });
  sentMessage.value = '';
}
</script>

<style scoped>
h1 {
  font-size: 26px;
  font-weight: 600;
  margin-bottom: 8px;
}

.page-intro {
  color: var(--text-muted);
  line-height: 1.6;
  margin-bottom: 20px;
}

.support-form {
  border: 1px solid var(--border-color);
  border-radius: 10px;
  background-color: var(--bg-dark);
  padding: 20px;
}

.form-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr));
  gap: 0 14px;
}

.support-textarea {
  resize: vertical;
  min-height: 140px;
  font-family: inherit;
  line-height: 1.5;
}

.char-count {
  display: block;
  text-align: right;
  font-size: 11px;
  color: var(--text-muted);
  margin-top: 4px;
}

.form-actions {
  display: flex;
  justify-content: flex-end;
}

.sent-box p {
  margin-bottom: 12px;
  font-size: 14px;
}

.sent-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.sent-actions a {
  text-decoration: none;
}

.support-tabs {
  display: flex;
  gap: 4px;
  margin-bottom: 16px;
  border-bottom: 1px solid var(--border-color);
}

.support-tabs button {
  padding: 8px 14px;
  background: none;
  border: none;
  border-bottom: 2px solid transparent;
  font: inherit;
  font-size: 14px;
  color: var(--text-muted);
  cursor: pointer;
}

.support-tabs button.active {
  color: var(--accent);
  border-bottom-color: var(--accent);
  font-weight: 600;
}

.my-tickets {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.muted {
  color: var(--text-muted);
}

.link-plain {
  background: none;
  border: none;
  padding: 0;
  font: inherit;
  color: var(--accent);
  cursor: pointer;
  text-decoration: underline;
}

.ticket {
  border: 1px solid var(--border-color);
  border-radius: 10px;
  background-color: var(--bg-dark);
  padding: 14px 16px;
}

.ticket-head {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  align-items: baseline;
}

.status-chip {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 10px;
  background-color: color-mix(in srgb, var(--warning) 18%, transparent);
  color: var(--warning);
  white-space: nowrap;
}

.status-chip.resuelto {
  background-color: color-mix(in srgb, var(--success) 18%, transparent);
  color: var(--success);
}

.ticket-meta {
  font-size: 12px;
  color: var(--text-muted);
  margin: 4px 0;
}

.ticket-text {
  white-space: pre-wrap;
  font-size: 13.5px;
  line-height: 1.55;
}

.ticket-reply {
  margin-top: 10px;
  padding: 10px 12px;
  border-left: 3px solid var(--accent);
  background-color: var(--bg-darkest);
  border-radius: 0 6px 6px 0;
}
</style>
