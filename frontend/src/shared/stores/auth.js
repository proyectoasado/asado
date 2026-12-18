import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { api } from '@/shared/utils/api';
import { useGuestStore } from '@/apps/ide/stores/guest';

export const useAuthStore = defineStore('auth', () => {
  const user = ref(null);
  const config = ref({
    turnstile_site_key: '',
    captcha_provider: 'none',
    max_open_files: 5,
    max_file_size_kb: 512,
    allow_registration: true
  });
  const isLoading = ref(true);
  const authError = ref('');
  // Catálogo de apps de asado (GET /api/apps): cada una con `enabled` para el
  // usuario actual. Sin sesión trae el catálogo público.
  const apps = ref([]);
  // Si la cuenta está en algún curso: sin cursos no se muestra "Mis cursos".
  const hasCourses = ref(false);

  const isLoggedIn = computed(() => Boolean(user.value));
  const isGuest = computed(() => user.value?.role === 'guest');
  const isAdmin = computed(() => user.value?.role === 'admin');
  // Paneles de administración de apps que ve la cuenta (los admins de asado,
  // todos; los admins de una app y los docentes, los que les correspondan).
  const panelApps = computed(() => apps.value.filter(app => app.admin_path && app.id !== 'soporte'));
  const isTeacher = computed(() => user.value?.role === 'teacher');
  const isStudent = computed(() => user.value?.role === 'student');
  const enabledApps = computed(() => apps.value.filter(a => a.enabled));
  // Identifica la cuenta con sesión (null sin sesión). Las apps la observan
  // para descartar lo del usuario anterior al salir o al entrar con otra
  // cuenta, aunque su vista no esté abierta en ese momento.
  const accountKey = computed(() => (user.value
    ? `${user.value.role}:${user.value.id ?? ''}:${user.value.username ?? ''}`
    : null));

  // Un invitado entra a una sola app (la de su código de invitado).
  const GUEST_HOMES = {
    ide: '/ide-c23',
    'pampero-sql': '/pampero-sql',
    'visualizador-ae': '/visualizador-ae'
  };
  const guestApp = computed(() => (isGuest.value ? (user.value?.guest_app || 'ide') : null));
  const guestHome = computed(() => GUEST_HOMES[guestApp.value] || '/ide-c23');

  function hasApp(id) {
    return apps.value.some(a => a.id === id && a.enabled);
  }

  async function fetchApps() {
    try {
      const data = await api.get('apps');
      apps.value = data.apps || [];
      hasCourses.value = Boolean(data.has_courses);
    } catch {
      apps.value = [];
      hasCourses.value = false;
    }
  }

  async function fetchConfig() {
    try {
      const data = await api.get('config');
      config.value = { ...config.value, ...data };
    } catch (e) {
      console.error('[auth] Error al cargar configuración pública:', e);
    }
  }

  async function checkAuth() {
    isLoading.value = true;
    authError.value = '';
    try {
      await fetchConfig();
      const data = await api.get('auth/me');
      user.value = data.user || null;
      if (user.value?.role === 'guest') {
        const guestStore = useGuestStore();
        guestStore.initDevice();
        guestStore.setCode(user.value.guest_code);
        // Tiempo y ejecuciones restantes los calcula el servidor: refrescar
        // o abrir otra pestaña no los reinicia.
        guestStore.applyInfo(data.guest_info);
      }
    } catch {
      user.value = null;
    } finally {
      await fetchApps();
      isLoading.value = false;
    }
    return user.value;
  }

  async function login(username, password, turnstileToken = '') {
    authError.value = '';
    const body = { username, password };
    if (turnstileToken) {
      body.captcha = turnstileToken;
    }
    const data = await api.post('auth/login', body);
    user.value = data.user;
    await fetchApps();
    return data;
  }

  async function register(username, email, password, registrationCode, turnstileToken = '') {
    authError.value = '';
    const body = {
      username,
      email,
      password,
      registration_code: registrationCode
    };
    if (turnstileToken) {
      body.captcha = turnstileToken;
    }
    const data = await api.post('auth/register', body);
    // Con mails activos la cuenta queda pendiente de confirmar el email y
    // no se inicia sesión (verification_required).
    user.value = data.user || null;
    await fetchApps();
    return data;
  }

  async function claimGuestCode(code, turnstileToken = '', app = 'ide') {
    authError.value = '';
    const guestStore = useGuestStore();
    const deviceId = guestStore.initDevice();

    // Si este navegador ya usó el código, se manda la copia local de los
    // archivos: la API la usa solo si el invitado anterior ya se purgó.
    // (Solo el IDE tiene archivos.)
    const localFiles = app === 'ide' ? guestStore.getLocalFiles(code) : null;
    const body = {
      guest_code: code.trim(),
      device_id: deviceId,
      // Los códigos de invitado son de cada app.
      app
    };
    if (localFiles?.length) body.local_files = localFiles;
    if (turnstileToken) {
      body.captcha = turnstileToken;
    }

    let data;
    try {
      data = await api.post('auth/guest-login', body);
    } catch (err) {
      // Sin ejecuciones disponibles ya no se puede volver a entrar: la copia
      // local de ese código deja de servir.
      if (/Ya usaste/.test(err.message || '')) guestStore.forgetLocalFiles(code);
      throw err;
    }
    user.value = data.user;
    guestStore.setCode(data.user.guest_code);
    guestStore.applyInfo(data.guest_info);
    await fetchApps();
    return data;
  }

  async function logout() {
    try {
      await api.post('auth/logout');
    } catch (e) {
      console.warn('[auth] Error en logout:', e);
    } finally {
      user.value = null;
      const guestStore = useGuestStore();
      guestStore.endSession();
      await fetchApps();
    }
  }

  return {
    user,
    config,
    isLoading,
    authError,
    isLoggedIn,
    accountKey,
    isGuest,
    guestApp,
    guestHome,
    isAdmin,
    panelApps,
    isTeacher,
    isStudent,
    fetchConfig,
    checkAuth,
    apps,
    enabledApps,
    hasApp,
    fetchApps,
    hasCourses,
    login,
    register,
    claimGuestCode,
    logout
  };
});
