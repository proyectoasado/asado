<template>
  <!-- El estudiante que está en varios cursos elige con cuáles comparte un
       archivo: solo lo ven los docentes de esos cursos. -->
  <AppModal
    :model-value="Boolean(coursesStore.shareTarget)"
    title="📤 Compartir con docentes"
    max-width="440px"
    @update:model-value="close"
  >
    <form @submit.prevent="save">
      <p class="share-file">
        Archivo: <code>{{ coursesStore.shareTarget }}</code>
      </p>
      <p class="share-help">Elegí los cursos cuyos docentes van a poder ver el archivo.</p>
      <label v-for="course in coursesStore.studentCourses" :key="course.id" class="share-option">
        <input v-model="selected" type="checkbox" :value="course.id">
        <span>
          {{ course.name }}
          <small>{{ course.year }} · {{ course.period_label }}</small>
        </span>
      </label>
      <p v-if="error" class="admin-message error">{{ error }}</p>
      <div class="share-actions">
        <button type="button" class="btn btn-secondary" @click="close">Cancelar</button>
        <button type="submit" class="btn btn-primary" :disabled="saving">Guardar</button>
      </div>
    </form>
  </AppModal>
</template>

<script setup>
import { ref, watch } from 'vue';
import AppModal from '@/shared/components/AppModal.vue';
import { useCoursesStore } from '@/apps/ide/stores/courses';

const coursesStore = useCoursesStore();
const selected = ref([]);
const saving = ref(false);
const error = ref('');

// Al abrir, se marcan los cursos con los que ya está compartido.
watch(() => coursesStore.shareTarget, path => {
  if (!path) return;
  selected.value = [...coursesStore.sharedCourseIds(path)];
  error.value = '';
});

function close() {
  coursesStore.shareTarget = null;
}

async function save() {
  saving.value = true;
  error.value = '';
  try {
    await coursesStore.applyShare(coursesStore.shareTarget, selected.value);
    close();
  } catch (err) {
    error.value = err.message || 'No se pudo actualizar el archivo compartido.';
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.share-file {
  font-size: 13px;
  margin-bottom: 6px;
  word-break: break-all;
}

.share-help {
  color: var(--text-muted);
  font-size: 13px;
  margin-bottom: 10px;
}

.share-option {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 6px 0;
  font-size: 13.5px;
  cursor: pointer;
}

.share-option small {
  display: block;
  color: var(--text-muted);
  font-size: 12px;
}

.share-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 12px;
}
</style>
