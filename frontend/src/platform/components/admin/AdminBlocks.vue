<template>
  <section class="admin-section">
    <div class="section-header">
      <div>
        <h3>Bloqueos</h3>
        <p class="section-subtitle">
          Usuarios, IPs y dispositivos de invitados sin acceso. Quien queda bloqueado ve un aviso
          genérico con el enlace al formulario de soporte.
        </p>
      </div>
      <button class="btn btn-danger btn-sm" @click="openForm()">+ Nuevo bloqueo</button>
    </div>

    <p v-if="message" class="admin-message success">{{ message }}</p>

    <LogViewer
      ref="viewer"
      endpoint="admin/blocks"
      :columns="columns"
      :filters="filters"
      clickable
      empty-text="No hay bloqueos con esos filtros."
      @select="selected = $event"
    />

    <AppModal :model-value="Boolean(selected)" title="Bloqueo" max-width="560px"
              @update:model-value="selected = null">
      <template v-if="selected">
        <dl class="detail-grid">
          <dt>Tipo</dt><dd>{{ KIND_LABELS[selected.kind] }}</dd>
          <dt>Bloqueado</dt><dd class="cell-mono">{{ target(selected) }}</dd>
          <dt>Motivo</dt><dd>{{ selected.reason || '—' }}</dd>
          <dt>Creado</dt><dd>{{ formatDate(selected.created_at) }} por {{ selected.created_by }}</dd>
          <dt>Vence</dt><dd>{{ selected.expires_at ? formatDate(selected.expires_at) : 'Indefinido' }}</dd>
          <dt>Estado</dt><dd><span class="status-pill" :class="state(selected).cls">{{ state(selected).label }}</span></dd>
          <template v-if="selected.revoked_at">
            <dt>Levantado</dt><dd>{{ formatDate(selected.revoked_at) }} por {{ selected.revoked_by }}</dd>
          </template>
        </dl>
        <p v-if="revokeError" class="admin-message error">{{ revokeError }}</p>
        <div class="modal-footer-custom">
          <button class="btn btn-secondary" @click="selected = null">Cerrar</button>
          <button v-if="selected.active" class="btn btn-primary" :disabled="revoking" @click="revoke">
            Levantar bloqueo
          </button>
        </div>
      </template>
    </AppModal>

    <BlockFormModal v-model="showForm" :prefill="prefill" @created="onCreated" />
  </section>
</template>

<script setup>
import { ref } from 'vue';
import { api } from '@/shared/utils/api';
import AppModal from '@/shared/components/AppModal.vue';
import LogViewer from '@/shared/components/LogViewer.vue';
import BlockFormModal from '@/platform/components/admin/BlockFormModal.vue';
import { formatDate } from '@/shared/utils/adminFormat';

const props = defineProps({
  // Datos para abrir el formulario al llegar (desde Usuarios o un ticket).
  initialBlock: { type: Object, default: null }
});

const KIND_LABELS = { user: 'Usuario', ip: 'IP', device: 'Dispositivo de invitado' };

function target(b) {
  return b.kind === 'user' ? `${b.label} (id ${b.value})` : b.value;
}

function state(b) {
  if (b.active) return { label: 'Activo', cls: 'status-error' };
  if (b.revoked_at) return { label: 'Levantado', cls: 'status-muted' };
  return { label: 'Vencido', cls: 'status-muted' };
}

const columns = [
  { key: 'created_at', label: 'Fecha', cellClass: 'cell-nowrap', render: b => formatDate(b.created_at) },
  { key: 'kind', label: 'Tipo', render: b => KIND_LABELS[b.kind] },
  { key: 'value', label: 'Bloqueado', cellClass: 'cell-mono', render: b => target(b) },
  { key: 'reason', label: 'Motivo', cellClass: 'cell-truncate', render: b => ({ text: b.reason || '—', title: b.reason }) },
  { key: 'expires_at', label: 'Vence', cellClass: 'cell-nowrap', render: b => (b.expires_at ? formatDate(b.expires_at) : 'Indefinido') },
  { key: 'state', label: 'Estado', render: b => ({ text: state(b).label, cls: `status-pill ${state(b).cls}` }) },
  { key: 'created_by', label: 'Por' }
];

const filters = [
  { key: 'q', label: 'Buscar', type: 'search', placeholder: 'Usuario, IP, dispositivo o motivo...' },
  {
    key: 'status', label: 'Estado', type: 'select', default: 'active',
    options: [
      { value: 'active', label: 'Activos' },
      { value: 'inactive', label: 'Levantados o vencidos' },
      { value: 'all', label: 'Todos' }
    ]
  },
  {
    key: 'kind', label: 'Tipo', type: 'select',
    options: [{ value: '', label: 'Todos' }, ...Object.entries(KIND_LABELS).map(([value, label]) => ({ value, label }))]
  }
];

const viewer = ref(null);
const selected = ref(null);
const showForm = ref(false);
const prefill = ref({});
const message = ref('');
const revoking = ref(false);
const revokeError = ref('');

function openForm(data = {}) {
  prefill.value = data;
  showForm.value = true;
}

function onCreated(data) {
  message.value = `Bloqueo creado${data.sessions_closed ? `; se cerraron ${data.sessions_closed} sesión(es)` : ''}.`;
  viewer.value?.reload(1);
}

async function revoke() {
  revoking.value = true;
  revokeError.value = '';
  try {
    await api.delete(`admin/blocks?id=${selected.value.id}`);
    message.value = 'Bloqueo levantado.';
    selected.value = null;
    viewer.value?.reload();
  } catch (err) {
    revokeError.value = err.message;
  } finally {
    revoking.value = false;
  }
}

if (props.initialBlock) openForm(props.initialBlock);
</script>
