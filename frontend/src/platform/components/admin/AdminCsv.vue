<template>
  <section class="admin-section">
    <div class="section-header">
      <div>
        <h3>Carga masiva de estudiantes (CSV)</h3>
        <p class="section-subtitle">
          Subí un archivo CSV con dos columnas: <code>email,curso_nombre_corto</code>
          (cabecera opcional; separador coma o punto y coma). Por ejemplo:
          <code>ana.perez@ejemplo.com,prog1</code>. Los estudiantes deben estar registrados
          y los cursos deben existir previamente. Tamaño máximo: 1 MB.
        </p>
      </div>
    </div>

    <form class="inline-form" @submit.prevent="upload">
      <input ref="fileInput" type="file" class="form-control" accept=".csv,text/csv" @change="onFile" />
      <button type="submit" class="btn btn-primary btn-sm" :disabled="!file || uploading">
        {{ uploading ? 'Procesando...' : 'Subir CSV' }}
      </button>
    </form>

    <p v-if="error" class="admin-message error">{{ error }}</p>

    <div v-if="result" class="admin-message" :class="result.errors.length ? 'error' : 'success'">
      Filas procesadas: <strong>{{ result.processed }}</strong> ·
      inscriptos: <strong>{{ result.enrolled }}</strong> ·
      ya estaban inscriptos: <strong>{{ result.already }}</strong> ·
      con errores: <strong>{{ result.errors.length }}</strong>
      <ul v-if="result.errors.length">
        <li v-for="e in result.errors" :key="`${e.line}-${e.message}`">Línea {{ e.line }}: {{ e.message }}</li>
      </ul>
    </div>
  </section>
</template>

<script setup>
import { ref } from 'vue';
import { api } from '@/shared/utils/api';

const MAX_BYTES = 1024 * 1024;

const fileInput = ref(null);
const file = ref(null);
const uploading = ref(false);
const error = ref('');
const result = ref(null);

function onFile(event) {
  file.value = event.target.files?.[0] || null;
  error.value = '';
  result.value = null;
}

// El CSV viaja como texto dentro del JSON (igual que en el frontend
// anterior); el backend valida fila por fila y no corta el lote por una mala.
async function upload() {
  if (!file.value) return;
  if (file.value.size > MAX_BYTES) {
    error.value = 'El archivo supera el tamaño máximo de 1 MB.';
    return;
  }
  uploading.value = true;
  error.value = '';
  result.value = null;
  try {
    const text = await file.value.text();
    const data = await api.post('admin/courses/csv', { csv: text });
    result.value = { processed: 0, enrolled: 0, already: 0, errors: [], ...data };
    if (fileInput.value) fileInput.value.value = '';
    file.value = null;
  } catch (err) {
    error.value = err.message || 'No se pudo procesar el CSV.';
  } finally {
    uploading.value = false;
  }
}
</script>
