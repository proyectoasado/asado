<template>
  <!-- Alta de un bloqueo. Se abre desde Bloqueos, Usuarios o un ticket con
       los datos ya cargados (prefill). -->
  <AppModal :model-value="modelValue" title="🚫 Nuevo bloqueo" max-width="480px"
            @update:model-value="$emit('update:modelValue', $event)">
    <form autocomplete="off" @submit.prevent="submit">
      <div class="form-group">
        <label for="block-kind">Qué bloquear</label>
        <select id="block-kind" v-model="form.kind" class="form-control">
          <option value="user">Usuario (cuenta)</option>
          <option value="ip">Dirección IP</option>
          <option value="device">Dispositivo de invitado</option>
        </select>
      </div>
      <div class="form-group">
        <label for="block-value">{{ VALUE_LABELS[form.kind] }}</label>
        <input id="block-value" v-model="form.value" class="form-control" maxlength="128" required
               :placeholder="VALUE_PLACEHOLDERS[form.kind]">
        <small class="text-muted">{{ VALUE_HELP[form.kind] }}</small>
      </div>
      <div class="form-group">
        <label for="block-reason">Motivo (interno, la persona no lo ve)</label>
        <textarea id="block-reason" v-model="form.reason" class="form-control" rows="3" maxlength="500"></textarea>
      </div>
      <div class="form-group">
        <label for="block-expires">Vence (opcional)</label>
        <input id="block-expires" v-model="form.expires_at" type="datetime-local" class="form-control">
        <small class="text-muted">Vacío = hasta que lo levantes a mano.</small>
      </div>
      <p v-if="error" class="admin-message error">{{ error }}</p>
      <div class="modal-footer-custom">
        <button type="button" class="btn btn-secondary" @click="$emit('update:modelValue', false)">Cancelar</button>
        <button type="submit" class="btn btn-danger" :disabled="saving || !form.value.trim()">Bloquear</button>
      </div>
    </form>
  </AppModal>
</template>

<script setup>
import { reactive, ref, watch } from 'vue';
import { api } from '@/shared/utils/api';
import AppModal from '@/shared/components/AppModal.vue';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  prefill: { type: Object, default: () => ({}) }
});
const emit = defineEmits(['update:modelValue', 'created']);

const VALUE_LABELS = { user: 'Usuario', ip: 'IP', device: 'Identificador del dispositivo' };
const VALUE_PLACEHOLDERS = { user: 'usuario o email', ip: 'ej.: 200.45.10.8', device: 'dev_...' };
const VALUE_HELP = {
  user: 'Se cierran sus sesiones abiertas. No se puede bloquear a un administrador.',
  ip: 'Alcanza a todos los que ingresen desde esa IP (en un laboratorio, a todo el aula), salvo administradores. Se aplica a los próximos ingresos.',
  device: 'Figura en las ejecuciones de invitados y en los tickets. Se cierran sus sesiones de invitado.'
};

const form = reactive({ kind: 'user', value: '', reason: '', expires_at: '' });
const saving = ref(false);
const error = ref('');

watch(() => props.modelValue, (open) => {
  if (!open) return;
  Object.assign(form, { kind: 'user', value: '', reason: '', expires_at: '' }, props.prefill);
  error.value = '';
});

async function submit() {
  saving.value = true;
  error.value = '';
  try {
    const data = await api.post('admin/blocks', { ...form, value: form.value.trim() });
    emit('created', data);
    emit('update:modelValue', false);
  } catch (err) {
    error.value = err.message || 'No se pudo crear el bloqueo.';
  } finally {
    saving.value = false;
  }
}
</script>
