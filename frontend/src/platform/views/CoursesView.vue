<template>
  <!-- "Mis cursos" de asado. El estudiante ve sus cursos con los docentes y
       se suma a uno con su código; el docente ve a sus estudiantes (con el
       último ingreso) y puede restablecerles la clave en los cursos activos.
       Los cursos archivados quedan aparte, en solo lectura. -->
  <PublicPage width="880px">
    <h1>Mis cursos</h1>

    <p v-if="!authStore.isLoggedIn" class="page-intro">
      Para ver tus cursos, <router-link to="/?ingresar=1">ingresá con tu cuenta de asado</router-link>.
    </p>
    <p v-else-if="!isMember" class="page-intro">
      Los cursos agrupan a docentes y estudiantes. Los administra la administración de asado.
      <router-link v-if="authStore.isAdmin" to="/admin?seccion=courses">Ir a los cursos</router-link>
    </p>

    <template v-else>
      <p class="page-intro">
        {{ isTeacher
          ? 'Tus cursos y sus estudiantes. En las aplicaciones vas a ver lo que te compartan.'
          : 'Tus cursos y sus docentes. En las aplicaciones podés compartir tu trabajo con ellos.' }}
      </p>

      <section v-if="!isTeacher" class="join-box" aria-labelledby="join-title">
        <h2 id="join-title">Sumarme a un curso</h2>
        <form class="join-form" @submit.prevent="join">
          <label for="course-code" class="sr-only">Código del curso</label>
          <input
            id="course-code"
            v-model="code"
            class="form-input"
            autocomplete="off"
            autocapitalize="characters"
            spellcheck="false"
            maxlength="64"
            placeholder="Código que te dio tu docente"
            required
          >
          <button type="submit" class="btn btn-primary" :disabled="joining || !code.trim()">
            {{ joining ? 'Verificando…' : 'Sumarme' }}
          </button>
        </form>
        <p v-if="joinMessage.text" class="admin-message" :class="joinMessage.type" role="status">{{ joinMessage.text }}</p>
      </section>

      <div v-if="loading" class="courses-loading">
        <LoadingSpinner text="Cargando cursos..." size="sm" />
      </div>
      <p v-else-if="error" class="admin-message error">{{ error }}</p>
      <p v-else-if="!courses.length" class="course-empty">
        {{ isTeacher
          ? 'No tenés cursos asociados. La administración de asado tiene que asignarte uno.'
          : 'Todavía no estás en ningún curso. Sumate con el código que te dio tu docente.' }}
      </p>

      <template v-else>
        <p v-if="message" class="admin-message success">{{ message }}</p>

        <div v-for="course in activeCourses" :key="course.id" class="course-card">
          <CourseHeader :course="course" />
          <template v-if="isTeacher">
            <StudentsTable :course="course" @reset="openReset" />
          </template>
          <TeachersList v-else :course="course" />
        </div>

        <details v-if="archivedCourses.length" class="archived-box">
          <summary>Cursos archivados ({{ archivedCourses.length }})</summary>
          <p class="course-hint">Solo lectura: se conservan para consulta.</p>
          <div v-for="course in archivedCourses" :key="course.id" class="course-card archived">
            <CourseHeader :course="course" />
            <StudentsTable v-if="isTeacher" :course="course" readonly />
            <TeachersList v-else :course="course" />
          </div>
        </details>
      </template>
    </template>

    <!-- Restablecer la contraseña de un estudiante (solo docentes) -->
    <AppModal v-model="resetOpen" title="🔑 Cambiar contraseña del estudiante" max-width="440px">
      <form autocomplete="off" @submit.prevent="submitReset">
        <p class="reset-target">
          Estudiante: <strong>{{ resetTarget?.username }}</strong> ({{ resetTarget?.email }})
        </p>
        <p class="admin-help">{{ policyText }} Se cerrarán las sesiones abiertas del estudiante.</p>
        <div class="form-group">
          <label for="teacher-student-password">Nueva contraseña</label>
          <input
            id="teacher-student-password"
            v-model="newPassword"
            type="password"
            class="form-input"
            autocomplete="new-password"
            maxlength="128"
            required
          >
        </div>
        <div class="form-group">
          <label for="teacher-student-password-confirm">Repetir contraseña</label>
          <input
            id="teacher-student-password-confirm"
            v-model="confirmPassword"
            type="password"
            class="form-input"
            autocomplete="new-password"
            maxlength="128"
            required
          >
        </div>
        <p v-if="resetError" class="admin-message error">{{ resetError }}</p>
        <div class="reset-actions">
          <button type="button" class="btn btn-secondary" @click="resetOpen = false">Cancelar</button>
          <button type="submit" class="btn btn-primary" :disabled="savingReset || !newPassword">
            Cambiar contraseña
          </button>
        </div>
      </form>
    </AppModal>
  </PublicPage>
</template>

<script setup>
import { computed, defineComponent, h, onMounted, ref, watch } from 'vue';
import { api } from '@/shared/utils/api';
import { useAuthStore } from '@/shared/stores/auth';
import { formatDate } from '@/shared/utils/adminFormat';
import AppModal from '@/shared/components/AppModal.vue';
import LoadingSpinner from '@/shared/components/LoadingSpinner.vue';
import PublicPage from '@/platform/components/PublicPage.vue';

const authStore = useAuthStore();

const isTeacher = computed(() => authStore.isTeacher);
const isMember = computed(() => authStore.isTeacher || authStore.isStudent);

const loading = ref(false);
const error = ref('');
const message = ref('');
const courses = ref([]);

const code = ref('');
const joining = ref(false);
const joinMessage = ref({ text: '', type: '' });

const resetOpen = ref(false);
const resetTarget = ref(null);
const newPassword = ref('');
const confirmPassword = ref('');
const resetError = ref('');
const savingReset = ref(false);

const activeCourses = computed(() => courses.value.filter(c => !c.archived));
const archivedCourses = computed(() => courses.value.filter(c => c.archived));

const policyText = computed(() => {
  const min = authStore.config.password_policy?.min_length || 8;
  return `Mínimo ${min} caracteres, con al menos una letra y un número o símbolo.`;
});

// --- Piezas de la tarjeta de un curso ---------------------------------
const CourseHeader = defineComponent({
  props: { course: { type: Object, required: true } },
  setup(props) {
    return () => h('div', { class: 'course-card-header' }, [
      h('span', { class: 'course-title' }, props.course.name),
      h('span', { class: 'course-period' }, `${props.course.year} · ${props.course.period_label}`),
      props.course.archived ? h('span', { class: 'course-archived-badge' }, 'Archivado') : null
    ]);
  }
});

const TeachersList = defineComponent({
  props: { course: { type: Object, required: true } },
  setup(props) {
    return () => {
      const teachers = props.course.teachers || [];
      return h('div', [
        h('div', { class: 'course-section-title' }, `Docentes (${teachers.length})`),
        teachers.length
          ? h('ul', { class: 'teacher-list' },
            teachers.map(t => h('li', { key: t.id }, `${t.username} — ${t.email}`)))
          : h('p', { class: 'course-empty' }, 'El curso todavía no tiene docentes asociados.')
      ]);
    };
  }
});

const StudentsTable = defineComponent({
  props: { course: { type: Object, required: true }, readonly: { type: Boolean, default: false } },
  emits: ['reset'],
  setup(props, { emit }) {
    return () => {
      const students = props.course.students || [];
      const header = ['Usuario', 'Email', 'Último ingreso'];
      if (!props.readonly) header.push('');
      return h('div', [
        h('div', { class: 'course-section-title' }, `Estudiantes (${students.length})`),
        students.length
          ? h('div', { class: 'admin-table-wrap' }, h('table', { class: 'table-files' }, [
            h('thead', h('tr', header.map(label => h('th', label)))),
            h('tbody', students.map(s => h('tr', { key: s.id }, [
              h('td', s.username),
              h('td', s.email),
              h('td', s.last_login ? formatDate(s.last_login) : 'Nunca'),
              props.readonly ? null : h('td', { class: 'cell-actions' }, h('button', {
                class: 'btn btn-secondary btn-sm',
                onClick: () => emit('reset', s)
              }, 'Cambiar contraseña'))
            ])))
          ]))
          : h('p', { class: 'course-empty' }, 'El curso todavía no tiene estudiantes.')
      ]);
    };
  }
});

// --- Datos -------------------------------------------------------------
async function load() {
  if (!isMember.value) return;
  loading.value = true;
  error.value = '';
  try {
    const data = await api.get('courses/mine');
    courses.value = (data.courses || []).map(c => ({
      ...c,
      students: c.students || [],
      teachers: c.teachers || []
    }));
  } catch (err) {
    error.value = err.message || 'No se pudieron cargar los cursos.';
  } finally {
    loading.value = false;
  }
}

onMounted(load);
// Si la sesión se resuelve después de montar (recarga de la página).
watch(() => authStore.user?.id, load);

async function join() {
  joining.value = true;
  joinMessage.value = { text: '', type: '' };
  try {
    const data = await api.post('courses/join', { code: code.value.trim() });
    joinMessage.value = { text: data.message, type: 'success' };
    code.value = '';
    await load();
    // Con el primer curso aparece "Mis cursos" en los menús.
    authStore.fetchApps();
  } catch (err) {
    joinMessage.value = { text: err.message || 'No se pudo verificar el código.', type: 'error' };
  } finally {
    joining.value = false;
  }
}

function openReset(student) {
  resetTarget.value = student;
  newPassword.value = '';
  confirmPassword.value = '';
  resetError.value = '';
  resetOpen.value = true;
}

async function submitReset() {
  if (newPassword.value !== confirmPassword.value) {
    resetError.value = 'La contraseña y su confirmación no coinciden.';
    return;
  }
  savingReset.value = true;
  resetError.value = '';
  try {
    // La API verifica que el estudiante sea de un curso activo del docente y
    // valida la política de contraseñas con los datos del estudiante.
    const data = await api.post('courses/student-password', {
      student_id: resetTarget.value.id,
      new_password: newPassword.value
    });
    resetOpen.value = false;
    message.value = data.message || 'Contraseña actualizada.';
  } catch (err) {
    resetError.value = err.message || 'No se pudo cambiar la contraseña.';
  } finally {
    savingReset.value = false;
  }
}
</script>

<style scoped>
.page-intro {
  color: var(--text-muted);
  margin-bottom: 18px;
}

.join-box {
  border: 1px solid var(--border-color);
  border-radius: 8px;
  padding: 14px 16px;
  margin-bottom: 20px;
  background-color: var(--bg-darker);
}

.join-box h2 {
  font-size: 15px;
  margin: 0 0 10px;
}

.join-form {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 8px;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.join-form input {
  flex: 1 1 220px;
  min-width: 0;
}

.courses-loading {
  padding: 20px;
  text-align: center;
}

.course-card {
  border: 1px solid var(--border-color);
  border-radius: 8px;
  padding: 12px 14px;
  margin-bottom: 12px;
  background-color: var(--bg-darker);
}

.course-card.archived {
  opacity: 0.85;
}

.archived-box {
  margin-top: 18px;
}

.archived-box summary {
  cursor: pointer;
  color: var(--text-muted);
  margin-bottom: 10px;
}

.course-hint,
.course-empty {
  color: var(--text-muted);
  font-size: 13px;
}

.reset-target {
  margin-bottom: 8px;
  font-size: 13px;
}

.reset-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

/* Piezas renderizadas con h(): no reciben el atributo de alcance. */
:deep(.course-card-header) {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}

:deep(.course-title) {
  font-weight: 600;
  color: var(--text-main);
}

:deep(.course-period) {
  font-size: 12px;
  color: var(--text-muted);
}

:deep(.course-archived-badge) {
  font-size: 11px;
  padding: 1px 8px;
  border-radius: 8px;
  background-color: color-mix(in srgb, var(--text-muted) 18%, transparent);
  color: var(--text-muted);
}

:deep(.course-section-title) {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  margin-bottom: 6px;
}

:deep(.teacher-list) {
  margin: 0;
  padding-left: 18px;
  font-size: 13px;
  color: var(--text-main);
}

:deep(.cell-actions) {
  text-align: right;
  white-space: nowrap;
}
</style>
