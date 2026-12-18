<template>
  <!-- Vista docente: curso → estudiante → archivos compartidos (solo lectura) -->
  <div class="shared-tree">
    <div v-if="coursesStore.sharedLoading" class="shared-empty">
      <LoadingSpinner text="Cargando archivos compartidos..." size="sm" />
    </div>
    <p v-else-if="coursesStore.sharedError" class="shared-empty shared-error">
      {{ coursesStore.sharedError }}
    </p>
    <p v-else-if="!coursesStore.sharedCourses.length" class="shared-empty">
      Todavía no hay archivos compartidos por los estudiantes de tus cursos.
    </p>

    <template v-else>
      <div v-for="course in coursesStore.sharedCourses" :key="course.id" class="shared-course">
        <div class="shared-course-header" :title="course.name">
          <span class="shared-course-title">{{ course.name }}</span>
          <span class="course-short-badge">{{ course.short_name }}</span>
          <span v-if="course.archived" class="course-archived-badge" title="Curso archivado: solo consulta">archivado</span>
        </div>

        <div v-for="student in course.students" :key="student.id" class="shared-student">
          <button
            class="shared-student-header"
            :aria-expanded="!collapsed.has(studentKey(course, student))"
            @click="toggleStudent(course, student)"
          >
            <span class="folder-arrow">{{ collapsed.has(studentKey(course, student)) ? '▶' : '▼' }}</span>
            <span class="shared-student-name">👤 {{ student.username }}</span>
            <span class="shared-file-count">{{ student.files.length }}</span>
          </button>

          <template v-if="!collapsed.has(studentKey(course, student))">
            <div
              v-for="file in student.files"
              :key="file.path"
              class="shared-file-node"
              :class="{ active: filesStore.activeKey === filesStore.sharedKey(student.id, file.path) }"
              :title="`${file.path} — de ${student.username}, solo lectura. Actualizado: ${formatDate(file.updated_at)}`"
              @click="open(course, student, file.path)"
            >
              <span class="tree-icon">{{ file.path.endsWith('.h') ? '📋' : '📄' }}</span>
              <span class="shared-file-path">{{ file.path }}</span>
              <span class="shared-lock">🔒</span>
            </div>
          </template>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { useFilesStore } from '@/apps/ide/stores/files';
import { useCoursesStore } from '@/apps/ide/stores/courses';
import { formatDate } from '@/shared/utils/adminFormat';
import LoadingSpinner from '@/shared/components/LoadingSpinner.vue';

const filesStore = useFilesStore();
const coursesStore = useCoursesStore();

// Estudiantes colapsados (por defecto todos abiertos).
const collapsed = ref(new Set());

function studentKey(course, student) {
  return `${course.id}:${student.id}`;
}

function toggleStudent(course, student) {
  const key = studentKey(course, student);
  const next = new Set(collapsed.value);
  if (next.has(key)) next.delete(key); else next.add(key);
  collapsed.value = next;
}

async function open(course, student, path) {
  try {
    await filesStore.openSharedFile(course, student, path);
  } catch (err) {
    alert(err.message || 'No se pudo abrir el archivo compartido.');
    // Si dejó de estar compartido, la lista quedó vieja.
    if (err.status === 404) coursesStore.loadSharedFiles();
  }
}
</script>

<style scoped>
.shared-tree {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.shared-empty {
  padding: 20px 12px;
  text-align: center;
  color: var(--text-muted);
  font-size: 13px;
}

.shared-error {
  color: var(--danger);
}

.shared-course-header {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-main);
  border-bottom: 1px solid var(--border-color);
}

.shared-course-title {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.course-short-badge {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 8px;
  background-color: color-mix(in srgb, var(--accent) 15%, transparent);
  color: var(--accent);
  flex-shrink: 0;
}

.shared-student-header {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 4px 8px 4px 10px;
  background: none;
  border: none;
  border-radius: 4px;
  font: inherit;
  font-size: 13px;
  color: var(--text-main);
  cursor: pointer;
  text-align: left;
}

.shared-student-header:hover {
  background-color: var(--bg-panel);
}

.folder-arrow {
  font-size: 9px;
  width: 12px;
  color: var(--text-muted);
}

.shared-student-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.shared-file-count {
  font-size: 11px;
  color: var(--text-muted);
}

.shared-file-node {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px 4px 34px;
  font-size: 13px;
  color: var(--text-muted);
  border-radius: 4px;
  cursor: pointer;
}

.shared-file-node:hover {
  background-color: var(--bg-panel);
  color: var(--text-main);
}

.shared-file-node.active {
  background-color: color-mix(in srgb, var(--accent) 15%, transparent);
  box-shadow: inset 2px 0 0 var(--accent);
  color: var(--accent);
}

.shared-file-path {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.shared-lock {
  font-size: 11px;
}

.course-archived-badge {
  font-size: 10.5px;
  padding: 0 6px;
  border-radius: 8px;
  background-color: color-mix(in srgb, var(--text-muted) 18%, transparent);
  color: var(--text-muted);
}
</style>
