<template>
  <!-- Cursos de asado: agrupan docentes y estudiantes (no habilitan apps).
       Cada curso tiene período lectivo, se archiva al terminar y puede tener
       códigos para que los estudiantes se sumen solos. -->
  <section class="admin-section">
    <!-- LISTADO -->
    <template v-if="!detail">
      <div class="section-header">
        <div>
          <h3>Cursos</h3>
          <p class="section-subtitle">
            Un curso agrupa docentes y estudiantes: cada docente acompaña a los estudiantes de sus cursos
            en las aplicaciones. No habilita aplicaciones. Un estudiante puede estar en varios cursos.
          </p>
        </div>
        <button class="btn btn-primary btn-sm" @click="openNewCourse">+ Nuevo curso</button>
      </div>

      <div class="course-filter" role="tablist">
        <button role="tab" :aria-selected="!showArchived" :class="{ active: !showArchived }" @click="showArchived = false">
          Activos ({{ activeCourses.length }})
        </button>
        <button role="tab" :aria-selected="showArchived" :class="{ active: showArchived }" @click="showArchived = true">
          Archivados ({{ archivedCourses.length }})
        </button>
      </div>

      <p v-if="message.text" class="admin-message" :class="message.type">{{ message.text }}</p>

      <LoadingSpinner v-if="loading" text="Cargando cursos..." />
      <p v-else-if="visibleCourses.length === 0" class="text-muted">
        {{ showArchived ? 'No hay cursos archivados.' : 'Todavía no hay cursos activos. Creá uno con “+ Nuevo curso”.' }}
      </p>
      <div v-else class="courses-grid">
        <div v-for="c in visibleCourses" :key="c.id" class="course-card">
          <div class="course-card-header">
            <h4>{{ c.name }}</h4>
            <span class="course-code">{{ c.short_name }}</span>
          </div>
          <div class="text-muted">📅 {{ c.year }} · {{ c.period_label }}</div>
          <div class="text-muted">👥 Estudiantes: <strong>{{ c.students_count || 0 }}</strong></div>
          <div>
            <span class="text-muted">Docentes: </span>
            <span v-if="!c.teachers || c.teachers.length === 0" class="text-muted">ninguno</span>
            <span v-for="t in c.teachers" v-else :key="t.id" class="teacher-pill">{{ t.username }}</span>
          </div>
          <div>
            <button class="btn btn-secondary btn-sm" @click="openDetail(c.id)">Ver detalle</button>
          </div>
        </div>
      </div>
    </template>

    <!-- DETALLE -->
    <template v-else>
      <div class="section-header">
        <div>
          <h3>
            {{ detail.name }} <span class="course-code">{{ detail.short_name }}</span>
            <span v-if="detail.archived" class="status-pill status-error">Archivado</span>
          </h3>
          <p class="section-subtitle">
            {{ detail.year }} · {{ detail.period_label }} ·
            {{ detail.students_count }} estudiantes · {{ detail.teachers.length }} docentes
          </p>
        </div>
        <div class="detail-actions">
          <button class="btn btn-secondary btn-sm" :disabled="busy" @click="openEdit">✏️ Editar</button>
          <button class="btn btn-secondary btn-sm" :disabled="busy" @click="toggleArchived">
            {{ detail.archived ? '📤 Desarchivar' : '🗄️ Archivar' }}
          </button>
          <button class="btn btn-secondary btn-sm" @click="closeDetail">⬅ Volver al listado</button>
        </div>
      </div>

      <p v-if="detail.archived" class="admin-message">
        Curso archivado: sus docentes lo consultan en solo lectura (no restablecen contraseñas), los
        estudiantes no comparten archivos nuevos con él, no recibe inscripciones y sus códigos no funcionan.
      </p>
      <p v-if="message.text" class="admin-message" :class="message.type">{{ message.text }}</p>

      <div class="detail-block">
        <h4>Docentes a cargo</h4>
        <div class="inline-form">
          <select v-model="teacherToAdd" class="form-control">
            <option value="">Elegí un docente...</option>
            <option v-for="t in availableTeachers" :key="t.id" :value="t.id">{{ t.username }} ({{ t.email }})</option>
          </select>
          <button class="btn btn-primary btn-sm" :disabled="!teacherToAdd || busy" @click="addTeacher">Asociar docente</button>
        </div>
        <span v-if="detail.teachers.length === 0" class="text-muted">No hay docentes asociados.</span>
        <span v-for="t in detail.teachers" :key="t.id" class="teacher-pill">
          {{ t.username }}
          <button class="pill-remove" :title="`Quitar a ${t.username} del curso`" :disabled="busy" @click="removeTeacher(t)">×</button>
        </span>
      </div>

      <div class="detail-block">
        <div class="section-header">
          <h4>Estudiantes</h4>
          <button class="btn btn-primary btn-sm" :disabled="detail.archived" @click="openEnroll">➕ Inscribir estudiante</button>
        </div>
        <div class="admin-table-scroll">
          <table class="admin-table">
            <thead>
              <tr><th>Usuario</th><th>Email</th><th>Se sumó</th><th>Último ingreso</th><th>Acciones</th></tr>
            </thead>
            <tbody>
              <tr v-for="s in detail.students" :key="s.id">
                <td><strong>{{ s.username }}</strong></td>
                <td>{{ s.email }}</td>
                <td>{{ s.joined_with_code ? 'Con código' : 'Por administración' }}</td>
                <td class="cell-nowrap">{{ s.last_login ? formatDate(s.last_login) : 'Nunca' }}</td>
                <td>
                  <button class="btn btn-danger btn-sm" :disabled="busy" @click="removeStudent(s)">Quitar del curso</button>
                </td>
              </tr>
              <tr v-if="detail.students.length === 0">
                <td colspan="5" class="cell-empty">No hay estudiantes en el curso.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="detail-block">
        <div class="section-header">
          <div>
            <h4>Códigos del curso</h4>
            <p class="section-subtitle">
              Con un código, el estudiante se suma solo al curso desde “Mis cursos”. Sin fecha, vence al
              terminar el período del curso.
            </p>
          </div>
          <button class="btn btn-primary btn-sm" :disabled="detail.archived" @click="openNewCode">+ Nuevo código</button>
        </div>
        <div class="admin-table-scroll">
          <table class="admin-table">
            <thead>
              <tr><th>Código</th><th>Usos / Límite</th><th>Vigencia</th><th>Estado</th><th>Acciones</th></tr>
            </thead>
            <tbody>
              <tr v-for="cc in detail.codes" :key="cc.id">
                <td>
                  <code>{{ cc.code }}</code>
                  <div v-if="cc.description" class="section-subtitle">{{ cc.description }}</div>
                </td>
                <td>{{ cc.uses }} / {{ cc.max_uses ?? '∞' }}</td>
                <td class="cell-nowrap">{{ cc.expires_at ? `Hasta el ${formatDay(cc.expires_at)}` : 'Permanente' }}</td>
                <td><span class="status-pill" :class="codeStatusClass(cc)">{{ codeStatus(cc) }}</span></td>
                <td>
                  <button class="btn btn-sm" :class="cc.active ? 'btn-danger' : 'btn-secondary'" :disabled="busy" @click="toggleCode(cc)">
                    {{ cc.active ? 'Desactivar' : 'Activar' }}
                  </button>
                </td>
              </tr>
              <tr v-if="detail.codes.length === 0">
                <td colspan="5" class="cell-empty">El curso no tiene códigos.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>

    <!-- Nuevo curso / editar curso -->
    <AppModal v-model="showCourseForm" :title="editing ? '✏️ Editar curso' : '🏫 Nuevo curso'" max-width="460px">
      <form @submit.prevent="saveCourse">
        <div class="form-group mb-3">
          <label for="course-name">Nombre del curso:</label>
          <input id="course-name" v-model.trim="courseForm.name" class="form-control" maxlength="128" placeholder="Ej: Programación I · Comisión K1" required />
        </div>
        <div v-if="!editing" class="form-group mb-3">
          <label for="course-short">Nombre corto:</label>
          <input id="course-short" v-model.trim="courseForm.short_name" class="form-control" maxlength="32" placeholder="Ej: prog1-2027-k1" required />
          <small class="text-muted">2 a 32 caracteres: minúsculas, números, guion o guion bajo. Es la clave de la carga CSV y no se puede cambiar.</small>
        </div>
        <div class="form-row-2">
          <div class="form-group mb-3">
            <label for="course-year">Año:</label>
            <input id="course-year" v-model.number="courseForm.year" type="number" min="2000" max="2100" class="form-control" required />
          </div>
          <div class="form-group mb-3">
            <label for="course-period">Período:</label>
            <select id="course-period" v-model="courseForm.period" class="form-control" required>
              <option v-for="p in periods" :key="p.id" :value="p.id">{{ p.label }}</option>
            </select>
          </div>
        </div>
        <p v-if="formError" class="admin-message error">{{ formError }}</p>
        <div class="modal-footer-custom">
          <button type="button" class="btn btn-secondary" @click="showCourseForm = false">Cancelar</button>
          <button type="submit" class="btn btn-primary" :disabled="busy">{{ editing ? 'Guardar' : 'Crear curso' }}</button>
        </div>
      </form>
    </AppModal>

    <!-- Inscribir estudiante -->
    <AppModal v-model="showEnroll" title="➕ Inscribir estudiante" max-width="480px">
      <LoadingSpinner v-if="loadingStudents" text="Cargando estudiantes..." />
      <form v-else @submit.prevent="enrollStudent">
        <p v-if="candidates.length === 0" class="text-muted">Todos los estudiantes ya están en este curso.</p>
        <template v-else>
          <div class="form-group mb-3">
            <label for="enroll-filter">Buscar:</label>
            <input id="enroll-filter" v-model="studentFilter" type="search" class="form-control" placeholder="Usuario o email" />
          </div>
          <div class="form-group mb-3">
            <label for="enroll-student">Estudiante (los que todavía no están en el curso):</label>
            <select id="enroll-student" v-model="studentToEnroll" class="form-control" size="8" required>
              <option v-for="s in filteredStudents" :key="s.id" :value="s.id">{{ s.username }} ({{ s.email }})</option>
            </select>
          </div>
        </template>
        <p v-if="formError" class="admin-message error">{{ formError }}</p>
        <div class="modal-footer-custom">
          <button type="button" class="btn btn-secondary" @click="showEnroll = false">Cancelar</button>
          <button type="submit" class="btn btn-primary" :disabled="!studentToEnroll || busy">Inscribir</button>
        </div>
      </form>
    </AppModal>

    <!-- Nuevo código de curso -->
    <AppModal v-model="showNewCode" title="🎟️ Nuevo código de curso" max-width="460px">
      <form @submit.prevent="createCode">
        <div class="form-group mb-3">
          <label for="cc-code">Código (6 a 64 caracteres, sin espacios):</label>
          <input id="cc-code" v-model="codeForm.code" class="form-control" placeholder="Ej: BD1-2027-K1" required />
        </div>
        <div class="form-group mb-3">
          <label for="cc-desc">Descripción (opcional):</label>
          <input id="cc-desc" v-model="codeForm.description" class="form-control" placeholder="Ej: Comisión de la mañana" />
        </div>
        <div class="form-group mb-3">
          <label>Vigencia:</label>
          <div class="radio-row">
            <label><input v-model="codeForm.periodEnd" type="radio" :value="true"> Hasta el fin del período</label>
            <label><input v-model="codeForm.periodEnd" type="radio" :value="false"> Hasta una fecha</label>
          </div>
          <input v-if="!codeForm.periodEnd" v-model="codeForm.expires_at" type="date" class="form-control" :min="today" required />
        </div>
        <div class="form-group mb-3">
          <label for="cc-max">Límite de usos (vacío = sin límite):</label>
          <input id="cc-max" v-model.number="codeForm.max_uses" type="number" min="1" class="form-control" />
        </div>
        <p v-if="formError" class="admin-message error">{{ formError }}</p>
        <div class="modal-footer-custom">
          <button type="button" class="btn btn-secondary" @click="showNewCode = false">Cancelar</button>
          <button type="submit" class="btn btn-primary" :disabled="busy">Crear código</button>
        </div>
      </form>
    </AppModal>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { api } from '@/shared/utils/api';
import AppModal from '@/shared/components/AppModal.vue';
import LoadingSpinner from '@/shared/components/LoadingSpinner.vue';
import { formatDate } from '@/shared/utils/adminFormat';

const courses = ref([]);
const periods = ref([]);
const loading = ref(false);
const message = ref({ text: '', type: '' });
const busy = ref(false);
const formError = ref('');
const showArchived = ref(false);
const today = new Date().toISOString().slice(0, 10);

const detail = ref(null);
const teachers = ref([]);
const teacherToAdd = ref('');

const showCourseForm = ref(false);
const editing = ref(false);
const courseForm = ref({});

const showEnroll = ref(false);
const loadingStudents = ref(false);
const candidates = ref([]);
const studentToEnroll = ref('');
const studentFilter = ref('');

const showNewCode = ref(false);
const codeForm = ref({});

const activeCourses = computed(() => courses.value.filter(c => !c.archived));
const archivedCourses = computed(() => courses.value.filter(c => c.archived));
const visibleCourses = computed(() => (showArchived.value ? archivedCourses.value : activeCourses.value));

const availableTeachers = computed(() => {
  const assigned = new Set((detail.value?.teachers || []).map(t => t.id));
  return teachers.value.filter(t => !assigned.has(t.id));
});

const filteredStudents = computed(() => {
  const q = studentFilter.value.trim().toLowerCase();
  if (!q) return candidates.value;
  return candidates.value.filter(s => `${s.username} ${s.email}`.toLowerCase().includes(q));
});

onMounted(fetchCourses);

function ok(text) { message.value = { text, type: 'success' }; }
function fail(err, fallback) { message.value = { text: err?.message || fallback, type: 'error' }; }

function formatDay(value) {
  const [y, m, d] = value.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

function codeStatus(cc) {
  if (!cc.active) return 'Inactivo';
  if (detail.value?.archived) return 'Curso archivado';
  if (cc.expires_at && new Date(cc.expires_at.replace(' ', 'T')) < new Date()) return 'Vencido';
  if (cc.max_uses != null && cc.uses >= cc.max_uses) return 'Agotado';
  return 'Vigente';
}

function codeStatusClass(cc) {
  return codeStatus(cc) === 'Vigente' ? 'status-ok' : 'status-error';
}

async function fetchCourses() {
  loading.value = true;
  try {
    const data = await api.get('admin/courses');
    courses.value = data.courses || [];
    periods.value = data.periods || [];
  } catch (err) {
    fail(err, 'No se pudo cargar la lista de cursos.');
  } finally {
    loading.value = false;
  }
}

function openNewCourse() {
  editing.value = false;
  courseForm.value = { name: '', short_name: '', year: new Date().getFullYear(), period: '1c' };
  formError.value = '';
  showCourseForm.value = true;
}

function openEdit() {
  editing.value = true;
  courseForm.value = { name: detail.value.name, year: detail.value.year, period: detail.value.period };
  formError.value = '';
  showCourseForm.value = true;
}

async function saveCourse() {
  busy.value = true;
  formError.value = '';
  try {
    if (editing.value) {
      await api.put('admin/courses', { id: detail.value.id, ...courseForm.value });
      ok('Curso actualizado.');
      await loadDetail(detail.value.id);
    } else {
      const data = await api.post('admin/courses', {
        ...courseForm.value,
        short_name: courseForm.value.short_name.toLowerCase()
      });
      ok(`Curso "${data.course?.name || courseForm.value.name}" creado.`);
      showArchived.value = false;
      await fetchCourses();
    }
    showCourseForm.value = false;
  } catch (err) {
    formError.value = err.message || 'No se pudo guardar el curso.';
  } finally {
    busy.value = false;
  }
}

async function toggleArchived() {
  const archive = !detail.value.archived;
  if (archive && !confirm(`¿Archivar ${detail.value.name}? Sus docentes lo verán en solo lectura y sus códigos dejarán de funcionar.`)) return;
  busy.value = true;
  try {
    await api.put('admin/courses', { id: detail.value.id, archived: archive });
    ok(archive ? 'Curso archivado.' : 'Curso activo otra vez.');
    await loadDetail(detail.value.id);
  } catch (err) {
    fail(err, 'No se pudo cambiar el estado del curso.');
  } finally {
    busy.value = false;
  }
}

async function loadDetail(courseId) {
  const data = await api.get(`admin/courses?course_id=${courseId}`);
  detail.value = data.course;
}

async function openDetail(courseId) {
  message.value = { text: '', type: '' };
  teacherToAdd.value = '';
  try {
    const [, teacherData] = await Promise.all([
      loadDetail(courseId),
      api.get('admin/users?role=teacher&filtered=1')
    ]);
    teachers.value = teacherData.users || [];
  } catch (err) {
    fail(err, 'No se pudo cargar el curso.');
  }
}

function closeDetail() {
  detail.value = null;
  message.value = { text: '', type: '' };
  fetchCourses();
}

// Envuelve una operación sobre el curso abierto: muestra el mensaje del
// backend y recarga el detalle.
async function mutate(request, fallback) {
  busy.value = true;
  try {
    const data = await request();
    ok(data.message || 'Cambios guardados.');
    await loadDetail(detail.value.id);
    return true;
  } catch (err) {
    fail(err, fallback);
    return false;
  } finally {
    busy.value = false;
  }
}

function addTeacher() {
  const courseId = detail.value.id;
  const userId = Number(teacherToAdd.value);
  mutate(() => api.post('admin/courses/teachers', { course_id: courseId, user_id: userId }), 'No se pudo asociar el docente.')
    .then(done => { if (done) teacherToAdd.value = ''; });
}

function removeTeacher(teacher) {
  if (!confirm(`¿Quitar a ${teacher.username} de ${detail.value.name}?`)) return;
  const courseId = detail.value.id;
  mutate(() => api.delete(`admin/courses/teachers?course_id=${courseId}&user_id=${teacher.id}`), 'No se pudo quitar el docente.');
}

function removeStudent(student) {
  if (!confirm(`¿Quitar a ${student.username} de ${detail.value.name}? También se dejará de compartir con este curso lo que haya compartido.`)) return;
  const courseId = detail.value.id;
  mutate(() => api.delete(`admin/courses/students?course_id=${courseId}&user_id=${student.id}`), 'No se pudo quitar al estudiante.');
}

async function openEnroll() {
  formError.value = '';
  studentToEnroll.value = '';
  studentFilter.value = '';
  showEnroll.value = true;
  loadingStudents.value = true;
  try {
    const data = await api.get(`admin/courses/students?course_id=${detail.value.id}`);
    candidates.value = data.students || [];
  } catch (err) {
    formError.value = err.message || 'No se pudo cargar la lista de estudiantes.';
  } finally {
    loadingStudents.value = false;
  }
}

async function enrollStudent() {
  formError.value = '';
  const courseId = detail.value.id;
  const userId = Number(studentToEnroll.value);
  const done = await mutate(
    () => api.post('admin/courses/students', { course_id: courseId, user_id: userId }),
    'No se pudo inscribir al estudiante.'
  );
  if (done) showEnroll.value = false;
  else formError.value = message.value.text;
}

function openNewCode() {
  codeForm.value = { code: '', description: '', periodEnd: true, expires_at: '', max_uses: '' };
  formError.value = '';
  showNewCode.value = true;
}

async function createCode() {
  busy.value = true;
  formError.value = '';
  try {
    const data = await api.post('admin/courses/codes', {
      course_id: detail.value.id,
      code: codeForm.value.code.trim(),
      description: codeForm.value.description,
      expires_at: codeForm.value.periodEnd ? '' : codeForm.value.expires_at,
      max_uses: codeForm.value.max_uses === '' ? null : codeForm.value.max_uses
    });
    detail.value = { ...detail.value, codes: data.codes };
    ok(data.message || 'Código creado.');
    showNewCode.value = false;
  } catch (err) {
    formError.value = err.message || 'No se pudo crear el código.';
  } finally {
    busy.value = false;
  }
}

async function toggleCode(cc) {
  busy.value = true;
  try {
    const data = await api.patch('admin/courses/codes', { id: cc.id, active: !cc.active });
    detail.value = { ...detail.value, codes: data.codes };
    ok(cc.active ? 'Código desactivado.' : 'Código activado.');
  } catch (err) {
    fail(err, 'No se pudo cambiar el código.');
  } finally {
    busy.value = false;
  }
}

defineExpose({ refresh: fetchCourses });
</script>

<style scoped>
.course-filter {
  display: flex;
  gap: 6px;
  margin-bottom: 14px;
}

.course-filter button {
  border: 1px solid var(--border-color);
  background: var(--bg-darker);
  color: var(--text-muted);
  border-radius: 6px;
  padding: 5px 12px;
  font-size: 13px;
  cursor: pointer;
}

.course-filter button.active {
  color: var(--text-main);
  border-color: var(--accent);
}

.detail-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.radio-row {
  display: flex;
  flex-wrap: wrap;
  gap: 18px;
  margin-bottom: 8px;
}

.radio-row label {
  display: flex;
  gap: 6px;
  align-items: center;
  font-weight: normal;
}

.form-row-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
</style>
