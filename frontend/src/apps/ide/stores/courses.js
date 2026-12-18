import { defineStore } from 'pinia';
import { ref, computed, watch } from 'vue';
import { api } from '@/shared/utils/api';
import { useAuthStore } from '@/shared/stores/auth';

// Cursos y archivos compartidos entre estudiantes y docentes.
//
// - Estudiante: sus cursos activos (con cuál comparte cada archivo), las
//   rutas que compartió (ícono 🔗 en el árbol) y el botón para compartir o
//   dejar de compartir. Con varios cursos elige en una ventana
//   (ShareCoursesModal); con uno solo, comparte directo.
// - Docente: sus cursos y los archivos que le compartieron, agrupados por
//   curso → estudiante → archivo, en la vista "Compartidos" del panel lateral.
//
// La API decide qué ve cada uno; acá solo se guarda lo que devolvió.
export const useCoursesStore = defineStore('courses', () => {
  const authStore = useAuthStore();

  const studentCourses = ref([]);
  // ruta → ids de los cursos con los que está compartida.
  const sharedPaths = ref(new Map());
  // Archivo para el que el estudiante elige cursos (ShareCoursesModal).
  const shareTarget = ref(null);

  const teacherCourses = ref([]);
  const sharedCourses = ref([]);
  const sharedLoading = ref(false);
  const sharedError = ref('');

  // 'workspace' (archivos propios) o 'shared' (solo docentes con cursos).
  const sidebarView = ref('workspace');

  const canViewShared = computed(() => authStore.isTeacher && teacherCourses.value.length > 0);

  // Todo lo relacionado con cursos (menú "Mis cursos", compartir con
  // docentes, vista "Compartidos") se muestra solo a quien está asociado a
  // un curso: sin curso, la interfaz no menciona el tema para que no parezca
  // obligatorio tener uno.
  const hasCourses = computed(() => (
    (authStore.isStudent && studentCourses.value.length > 0) ||
    (authStore.isTeacher && teacherCourses.value.length > 0)
  ));
  const sharedCount = computed(() => sharedCourses.value
    .reduce((total, course) => total + course.students
      .reduce((n, student) => n + (student.files || []).length, 0), 0));

  function isShared(path) {
    return (sharedPaths.value.get(path) || []).length > 0;
  }

  function sharedCourseIds(path) {
    return sharedPaths.value.get(path) || [];
  }

  function courseNames(path) {
    const ids = new Set(sharedCourseIds(path));
    return studentCourses.value.filter(c => ids.has(c.id)).map(c => c.name);
  }

  async function loadStudentShares() {
    if (!authStore.isStudent) return;
    try {
      const data = await api.get('shared-files');
      studentCourses.value = data.courses || [];
      sharedPaths.value = new Map((data.files || []).map(item => [item.path, item.course_ids || []]));
    } catch (err) {
      // El árbol sigue funcionando; solo pierde la marca de compartido.
      console.warn('[courses] No se pudo consultar los archivos compartidos:', err);
    }
  }

  function setShared(path, ids) {
    const next = new Map(sharedPaths.value);
    if (ids.length) next.set(path, ids); else next.delete(path);
    sharedPaths.value = next;
  }

  // Botón del árbol: con un solo curso comparte o deja de compartir directo;
  // con varios, abre la ventana para elegir.
  async function toggleShare(path) {
    if (studentCourses.value.length > 1) {
      shareTarget.value = path;
      return null;
    }
    const course = studentCourses.value[0];
    if (isShared(path)) {
      await api.post('shared-files', { path, action: 'unshare' });
      setShared(path, []);
      return null;
    }
    const data = await api.post('shared-files', { path, action: 'share', course_id: course?.id });
    setShared(path, [data.course.id]);
    return data;
  }

  // Ventana de cursos: aplica las diferencias entre lo compartido y lo
  // elegido. El estado local se actualiza con lo que confirmó la API.
  async function applyShare(path, courseIds) {
    const wanted = new Set(courseIds);
    const current = new Set(sharedCourseIds(path));
    const result = new Set(current);
    try {
      for (const id of wanted) {
        if (current.has(id)) continue;
        await api.post('shared-files', { path, action: 'share', course_id: id });
        result.add(id);
      }
      for (const id of current) {
        if (wanted.has(id)) continue;
        await api.post('shared-files', { path, action: 'unshare', course_id: id });
        result.delete(id);
      }
    } finally {
      setShared(path, [...result]);
    }
  }

  async function loadSharedFiles() {
    if (!authStore.isTeacher) return;
    sharedLoading.value = true;
    sharedError.value = '';
    try {
      const data = await api.get('shared-files');
      sharedCourses.value = data.courses || [];
    } catch (err) {
      sharedError.value = err.message || 'No se pudieron cargar los archivos compartidos.';
    } finally {
      sharedLoading.value = false;
    }
  }

  async function loadTeacherCourses() {
    try {
      const data = await api.get('courses/mine');
      teacherCourses.value = data.courses || [];
    } catch {
      teacherCourses.value = [];
    }
  }

  // Se llama al iniciar sesión (o al recargar con sesión activa).
  async function init() {
    reset();
    if (authStore.isStudent) {
      await loadStudentShares();
    } else if (authStore.isTeacher) {
      await loadTeacherCourses();
    }
  }

  function setSidebarView(view) {
    sidebarView.value = view === 'shared' && canViewShared.value ? 'shared' : 'workspace';
    if (sidebarView.value === 'shared') loadSharedFiles();
  }

  function reset() {
    studentCourses.value = [];
    sharedPaths.value = new Map();
    shareTarget.value = null;
    teacherCourses.value = [];
    sharedCourses.value = [];
    sharedError.value = '';
    sidebarView.value = 'workspace';
  }
  // Al salir o al entrar con otra cuenta se descarta lo del usuario anterior,
  // aunque la vista del IDE no esté abierta (por ejemplo, si se sale desde el
  // inicio). Antes lo hacía solo la vista del IDE.
  watch(() => authStore.accountKey, (key, prev) => {
    if (prev && key !== prev) reset();
  });


  return {
    studentCourses,
    sharedPaths,
    shareTarget,
    teacherCourses,
    sharedCourses,
    sharedLoading,
    sharedError,
    sidebarView,
    canViewShared,
    hasCourses,
    sharedCount,
    isShared,
    sharedCourseIds,
    courseNames,
    loadStudentShares,
    toggleShare,
    applyShare,
    loadSharedFiles,
    loadTeacherCourses,
    init,
    setSidebarView,
    reset
  };
});
