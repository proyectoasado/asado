<template>
  <section class="admin-section">
    <div class="section-header">
      <div>
        <h3>Tickets de soporte</h3>
        <p class="section-subtitle">
          Consultas del formulario público. Respondé por mail y marcalas como resueltas.
          <template v-if="!mailEnabled">
            El envío de mails no está configurado: las respuestas se escriben desde tu correo.
          </template>
        </p>
      </div>
    </div>

    <LogViewer
      ref="viewer"
      endpoint="admin/support"
      :columns="columns"
      :filters="filters"
      clickable
      empty-text="No hay tickets con esos filtros."
      @select="open"
    />

    <AppModal :model-value="showDetail" :title="ticket ? `Ticket #${ticket.id}` : 'Ticket'" max-width="760px"
              @update:model-value="showDetail = $event">
      <LoadingSpinner v-if="loading" text="Cargando..." />
      <p v-else-if="loadError" class="admin-message error">{{ loadError }}</p>
      <template v-else-if="ticket">
        <dl class="detail-grid">
          <dt>Estado</dt>
          <dd>
            <span class="status-pill" :class="STATUS[ticket.status].cls">{{ STATUS[ticket.status].label }}</span>
            <span v-if="ticket.resolved_at" class="text-muted">
              · {{ formatDate(ticket.resolved_at) }} por {{ ticket.resolved_by }}
            </span>
          </dd>
          <dt>Tipo</dt><dd>{{ CATEGORY_LABELS[ticket.category] }}</dd>
          <dt>De</dt><dd>{{ ticket.name }} &lt;{{ ticket.email }}&gt;</dd>
          <dt>Usuario</dt><dd>{{ ticket.username || 'Sin sesión' }}</dd>
          <template v-if="ticket.account_hint && !ticket.username">
            <dt>Cuenta indicada</dt>
            <dd>
              {{ ticket.account_hint }}
              <span v-if="ticket.hint_user" class="text-muted">→ usuario {{ ticket.hint_user.username }}</span>
              <span v-else class="text-muted">(no coincide con ninguna cuenta)</span>
            </dd>
          </template>
          <dt>Fecha</dt><dd>{{ formatDate(ticket.created_at) }}</dd>
          <dt>IP</dt><dd class="cell-mono">{{ ticket.ip || '—' }}</dd>
          <dt>Dispositivo</dt><dd class="cell-mono">{{ ticket.device_id || '—' }}</dd>
          <dt>Navegador</dt><dd>{{ ticket.user_agent_desc || '—' }}</dd>
          <dt>Bloqueo</dt>
          <dd>
            <template v-if="ticket.active_block">
              <span class="status-pill status-error">Activo</span>
              {{ BLOCK_KIND_LABELS[ticket.active_block.kind] }}
              <span class="cell-mono">{{ ticket.active_block.label || ticket.active_block.value }}</span>
              <span v-if="ticket.active_block.reason" class="text-muted"> · {{ ticket.active_block.reason }}</span>
              <button class="btn btn-secondary btn-sm block-inline" :disabled="busy" @click="revokeBlock">
                Levantar bloqueo
              </button>
            </template>
            <template v-else>
              <span class="text-muted">Ninguno activo.</span>
              <span class="block-buttons">
                <button v-if="accountName" class="btn btn-secondary btn-sm" @click="openBlock('user', accountName)">Bloquear usuario</button>
                <button v-if="ticket.ip" class="btn btn-secondary btn-sm" @click="openBlock('ip', ticket.ip)">Bloquear IP</button>
                <button v-if="ticket.device_id" class="btn btn-secondary btn-sm" @click="openBlock('device', ticket.device_id)">Bloquear dispositivo</button>
              </span>
            </template>
          </dd>
        </dl>

        <h5>{{ ticket.subject }}</h5>
        <pre class="ticket-message">{{ ticket.message }}</pre>

        <template v-if="ticket.reply_list.length">
          <h5>Respuestas</h5>
          <div v-for="r in ticket.reply_list" :key="r.id" class="reply">
            <div class="reply-head">
              <strong>{{ r.admin }}</strong> · {{ formatDate(r.created_at) }}
              <span class="status-pill" :class="DELIVERY[r.delivery].cls">{{ DELIVERY[r.delivery].label }}</span>
            </div>
            <pre class="ticket-message">{{ r.message }}</pre>
          </div>
        </template>

        <h5>Responder a {{ ticket.email }}</h5>
        <textarea v-model="reply" class="form-control reply-box" rows="5" maxlength="10000"
                  placeholder="Escribí la respuesta..."></textarea>
        <p v-if="actionError" class="admin-message error">{{ actionError }}</p>
        <p v-if="actionMessage" class="admin-message success">{{ actionMessage }}</p>

        <div class="modal-footer-custom ticket-actions">
          <button v-if="ticket.status === 'abierto'" class="btn btn-secondary" :disabled="busy" @click="setStatus('resuelto')">
            Marcar resuelto
          </button>
          <button v-else class="btn btn-secondary" :disabled="busy" @click="setStatus('abierto')">Reabrir</button>
          <template v-if="mailEnabled">
            <button class="btn btn-secondary" :disabled="busy || !reply.trim()" @click="sendReply(false)">Enviar</button>
            <button class="btn btn-primary" :disabled="busy || !reply.trim()" @click="sendReply(true)">Enviar y resolver</button>
          </template>
          <template v-else>
            <a class="btn btn-secondary" :class="{ disabled: !reply.trim() }" :href="mailtoLink" @click="mailtoOpened = true">
              ✉️ Abrir en mi correo
            </a>
            <button class="btn btn-primary" :disabled="busy || !reply.trim() || !mailtoOpened"
                    title="Después de mandarla desde tu correo" @click="sendReply(true, true)">
              Registrar como enviada y resolver
            </button>
          </template>
        </div>
      </template>
    </AppModal>

    <BlockFormModal v-model="showBlockForm" :prefill="blockPrefill" @created="reloadTicket" />
  </section>
</template>

<script setup>
import { computed, ref } from 'vue';
import { api } from '@/shared/utils/api';
import AppModal from '@/shared/components/AppModal.vue';
import LoadingSpinner from '@/shared/components/LoadingSpinner.vue';
import LogViewer from '@/shared/components/LogViewer.vue';
import BlockFormModal from '@/platform/components/admin/BlockFormModal.vue';
import { formatDate } from '@/shared/utils/adminFormat';

const emit = defineEmits(['changed']);

const CATEGORY_LABELS = {
  bloqueo: 'Acceso bloqueado',
  cuenta: 'Cuenta',
  consulta: 'IDE Online C23',
  pampero: 'Pampero SQL',
  visualizador: 'Visualizador',
  otro: 'Otro'
};
const STATUS = {
  abierto: { label: 'Abierto', cls: 'status-warn' },
  resuelto: { label: 'Resuelto', cls: 'status-ok' }
};
const DELIVERY = {
  sent: { label: 'Enviada por mail', cls: 'status-ok' },
  failed: { label: 'No se pudo enviar', cls: 'status-error' },
  manual: { label: 'Enviada desde el correo del admin', cls: 'status-muted' }
};
const BLOCK_KIND_LABELS = { user: 'usuario', ip: 'IP', device: 'dispositivo' };

const columns = [
  { key: 'id', label: '#', render: t => `#${t.id}` },
  { key: 'created_at', label: 'Fecha', cellClass: 'cell-nowrap', render: t => formatDate(t.created_at) },
  { key: 'status', label: 'Estado', render: t => ({ text: STATUS[t.status].label, cls: `status-pill ${STATUS[t.status].cls}` }) },
  { key: 'category', label: 'Tipo', render: t => CATEGORY_LABELS[t.category] },
  { key: 'from', label: 'De', render: t => ({ text: t.name, title: t.email }) },
  { key: 'subject', label: 'Asunto', cellClass: 'cell-truncate', render: t => ({ text: t.subject, title: t.message }) },
  { key: 'replies', label: 'Resp.', render: t => String(t.replies) }
];

const filters = [
  { key: 'q', label: 'Buscar', type: 'search', placeholder: 'Nombre, email, asunto, usuario o IP...' },
  {
    key: 'status', label: 'Estado', type: 'select', default: 'abierto',
    options: [{ value: 'abierto', label: 'Abiertos' }, { value: 'resuelto', label: 'Resueltos' }, { value: '', label: 'Todos' }]
  },
  {
    key: 'category', label: 'Tipo', type: 'select',
    options: [{ value: '', label: 'Todos' }, ...Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label }))]
  },
  { key: 'from', label: 'Desde', type: 'date' },
  { key: 'to', label: 'Hasta', type: 'date' }
];

const viewer = ref(null);
const showDetail = ref(false);
const ticket = ref(null);
const mailEnabled = ref(true);
const loading = ref(false);
const loadError = ref('');
const reply = ref('');
const busy = ref(false);
const actionError = ref('');
const actionMessage = ref('');
const mailtoOpened = ref(false);
const showBlockForm = ref(false);
const blockPrefill = ref({});

// Cuenta del ticket: la de la sesión o la indicada en el formulario.
const accountName = computed(() => ticket.value?.username || ticket.value?.hint_user?.username || '');

const mailtoLink = computed(() => {
  if (!ticket.value) return '#';
  const subject = `Re: ${ticket.value.subject} (ticket #${ticket.value.id})`;
  return `mailto:${ticket.value.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(reply.value)}`;
});

async function load(id) {
  loading.value = true;
  loadError.value = '';
  try {
    const data = await api.get(`admin/support/${id}`);
    ticket.value = data.ticket;
    mailEnabled.value = data.mail_enabled;
  } catch (err) {
    loadError.value = err.message;
  } finally {
    loading.value = false;
  }
}

function open(item) {
  ticket.value = null;
  reply.value = '';
  actionError.value = '';
  actionMessage.value = '';
  mailtoOpened.value = false;
  showDetail.value = true;
  load(item.id);
}

function reloadTicket() {
  if (ticket.value) load(ticket.value.id);
}

function afterChange(updated, msg) {
  ticket.value = { ...ticket.value, ...updated };
  actionMessage.value = msg;
  viewer.value?.reload();
  emit('changed');
}

async function sendReply(resolve, manual = false) {
  busy.value = true;
  actionError.value = '';
  actionMessage.value = '';
  try {
    const data = await api.post(`admin/support/${ticket.value.id}`, { message: reply.value, resolve, manual });
    reply.value = '';
    mailtoOpened.value = false;
    afterChange(data.ticket, manual ? 'Respuesta registrada.' : 'Respuesta enviada.');
  } catch (err) {
    actionError.value = err.message;
    // Si falló el envío, la respuesta quedó registrada como no enviada.
    if (err.status === 502) reloadTicket();
  } finally {
    busy.value = false;
  }
}

async function setStatus(status) {
  busy.value = true;
  actionError.value = '';
  try {
    const data = await api.put(`admin/support/${ticket.value.id}`, { status });
    afterChange(data.ticket, status === 'resuelto' ? 'Ticket marcado como resuelto.' : 'Ticket reabierto.');
  } catch (err) {
    actionError.value = err.message;
  } finally {
    busy.value = false;
  }
}

function openBlock(kind, value) {
  blockPrefill.value = { kind, value, reason: `Ticket #${ticket.value.id}` };
  showBlockForm.value = true;
}

async function revokeBlock() {
  busy.value = true;
  actionError.value = '';
  try {
    await api.delete(`admin/blocks?id=${ticket.value.active_block.id}`);
    actionMessage.value = 'Bloqueo levantado.';
    reloadTicket();
  } catch (err) {
    actionError.value = err.message;
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.ticket-message {
  white-space: pre-wrap;
  word-break: break-word;
  font-family: inherit;
  font-size: 13.5px;
  line-height: 1.55;
  background-color: var(--bg-darkest);
  border: 1px solid var(--border-color);
  border-radius: 6px;
  padding: 10px 12px;
  margin: 6px 0 12px;
  max-height: 260px;
  overflow: auto;
}

.reply-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  color: var(--text-muted);
}

.reply-box {
  width: 100%;
  resize: vertical;
  font-family: inherit;
  margin: 6px 0 10px;
}

.block-buttons {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-left: 8px;
}

.block-inline {
  margin-left: 8px;
}

.ticket-actions {
  flex-wrap: wrap;
}

.ticket-actions a.btn {
  text-decoration: none;
}

.ticket-actions a.disabled {
  pointer-events: none;
  opacity: 0.5;
}
</style>
