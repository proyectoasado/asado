<template>
  <AppModal
    :model-value="modelValue"
    :title="modalTitle"
    max-width="400px"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <form @submit.prevent="handleSubmit">
      <div class="form-group">
        <label for="new-item-name">
          {{ isFolder ? 'Nombre de la carpeta:' : 'Nombre del archivo:' }}
        </label>
        <input
          id="new-item-name"
          v-model="name"
          type="text"
          class="form-control"
          :placeholder="isFolder ? 'tp1' : 'ejercicio1'"
          required
          autofocus
        />
      </div>

      <div v-if="!isFolder" class="form-group">
        <label for="new-item-type">Tipo de archivo:</label>
        <select id="new-item-type" v-model="extension" class="form-control">
          <option value=".c">Código fuente C (.c)</option>
          <option value=".h">Archivo de encabezado (.h)</option>
        </select>
      </div>

      <p v-if="!isFolder && finalName && !errorMessage" class="parent-hint">
        {{ isRename ? 'Quedará como:' : 'Se creará:' }} <code>{{ finalName }}</code>
      </p>
      <p v-if="errorMessage" class="error-hint">{{ errorMessage }}</p>

      <p v-if="targetFolder" class="parent-hint">
        {{ isRename ? 'En la carpeta:' : 'Se creará dentro de:' }} <code>{{ targetFolder }}</code>
      </p>

      <div class="modal-footer-custom">
        <button type="button" class="btn btn-secondary" @click="$emit('update:modelValue', false)">
          Cancelar
        </button>
        <button type="submit" class="btn btn-primary" :disabled="!name.trim() || Boolean(errorMessage)">
          {{ isRename ? 'Renombrar' : 'Crear' }}
        </button>
      </div>
    </form>
  </AppModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import AppModal from '@/shared/components/AppModal.vue';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  isFolder: { type: Boolean, default: false },
  parentPath: { type: String, default: '' },
  // Ruta del archivo o carpeta a renombrar. Si viene, el modal funciona en
  // modo "Renombrar" con las mismas reglas que al crear (.c/.h, sin doble
  // extensión) y el nombre actual precargado.
  renameFrom: { type: String, default: '' }
});

const emit = defineEmits(['update:modelValue', 'create', 'rename']);

const isRename = computed(() => Boolean(props.renameFrom));
const modalTitle = computed(() => {
  if (isRename.value) return props.isFolder ? 'Renombrar Carpeta' : 'Renombrar Archivo';
  return props.isFolder ? 'Nueva Carpeta' : 'Nuevo Archivo';
});
// Al renombrar el elemento queda en su carpeta actual.
const targetFolder = computed(() => (
  isRename.value ? props.renameFrom.split('/').slice(0, -1).join('/') : props.parentPath
));

const name = ref('');
const extension = ref('.c');

const EXTENSION_RE = /\.(c|h)$/i;

watch(() => props.modelValue, (isOpen) => {
  if (!isOpen) return;
  extension.value = '.c';
  name.value = '';
  if (isRename.value) {
    const current = props.renameFrom.split('/').pop();
    const match = current.match(EXTENSION_RE);
    // Se precarga el nombre sin extensión y el combo con la extensión actual.
    // Un archivo heredado con otra extensión (p. ej. "notas.txt") se precarga
    // completo: el usuario tiene que elegir un nombre válido para .c/.h.
    if (!props.isFolder && match) {
      extension.value = `.${match[1].toLowerCase()}`;
      name.value = current.replace(EXTENSION_RE, '');
    } else {
      name.value = current;
    }
  }
}, { immediate: true });

// Si el usuario escribe ".c" o ".h" a mano, el combo se sincroniza con esa
// extensión y no se agrega otra (nada de "main.c.c").
watch(name, (value) => {
  const match = value.trim().match(EXTENSION_RE);
  if (match) extension.value = `.${match[1].toLowerCase()}`;
});

const baseName = computed(() => name.value.trim().replace(EXTENSION_RE, ''));

const finalName = computed(() => {
  if (props.isFolder) return name.value.trim();
  return baseName.value ? `${baseName.value}${extension.value}` : '';
});

const errorMessage = computed(() => {
  const value = name.value.trim();
  if (!value) return '';
  if (value.includes('/') || value.includes('\\')) return 'El nombre no puede contener "/" ni "\\".';
  if (value === '.' || value === '..') return 'Nombre inválido.';
  if (props.isFolder) return '';
  if (!baseName.value) return 'Falta el nombre del archivo.';
  // Solo se admiten fuentes C y encabezados: otra extensión escrita a mano
  // (por ejemplo "notas.txt") no se convierte en "notas.txt.c".
  if (/\.[^.]+$/.test(baseName.value)) {
    return isRename.value
      ? 'Solo se admiten archivos .c o .h: quitá la extensión y elegí el tipo en la lista.'
      : 'Solo se pueden crear archivos .c o .h: elegí el tipo en la lista.';
  }
  return '';
});

function handleSubmit() {
  if (errorMessage.value) return;
  const cleanName = finalName.value;
  if (!cleanName) return;

  const fullPath = targetFolder.value ? `${targetFolder.value}/${cleanName}` : cleanName;
  if (isRename.value) {
    if (fullPath !== props.renameFrom) {
      emit('rename', { oldPath: props.renameFrom, newPath: fullPath });
    }
  } else {
    emit('create', { path: fullPath, isFolder: props.isFolder });
  }
  emit('update:modelValue', false);
}
</script>

<style scoped>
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

.error-hint {
  font-size: 12px;
  color: var(--danger);
  margin-top: 8px;
}

.form-group + .form-group {
  margin-top: 12px;
}

.parent-hint {
  font-size: 11px;
  color: var(--text-muted);
  margin-top: 8px;
}

.modal-footer-custom {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 14px;
}
</style>
