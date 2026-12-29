<template>
  <div class="home-page">
    <PlatformHeader />

    <main class="home-main">
      <!-- Sin sesión: presentación de asado, ingreso y apps disponibles -->
      <template v-if="!authStore.isLoggedIn">
        <section class="home-hero">
          <AsadoLogo width="340px" class="home-logo" />
          <h1>Todo listo para practicar programación, desde el navegador</h1>
          <p>
            asado es una plataforma de software libre para que las instituciones educativas acompañen
            el aprendizaje en sus carreras de tecnología, y en particular de ciencias de la computación.
          </p>
          <p>
            Estudiantes y docentes trabajan desde cualquier dispositivo con un navegador: nadie tiene que
            instalar nada en su computadora ni configurar las PC del aula para cada clase.
          </p>
          <div class="home-actions">
            <button class="btn btn-primary" @click="showLogin = true">Ingresar</button>
            <button v-if="authStore.config.allow_registration" class="btn btn-secondary" @click="showRegister = true">
              Crear cuenta
            </button>
          </div>
        </section>

        <section class="home-apps" aria-labelledby="apps-title">
          <h2 id="apps-title">Aplicaciones disponibles</h2>
          <div class="app-grid">
            <article v-for="app in publicApps" :key="app.id" class="app-card">
              <div class="app-card-icon" aria-hidden="true">{{ APP_ICONS[app.id] || '▫️' }}</div>
              <h3>{{ app.name }}</h3>
              <p>{{ app.description }}</p>
              <ul v-if="APP_FEATURES[app.id]" class="app-features">
                <li v-for="feature in APP_FEATURES[app.id]" :key="feature">{{ feature }}</li>
              </ul>
              <div class="app-card-actions">
                <button class="btn btn-primary btn-sm" @click="openApp(app)">Ingresar con tu cuenta</button>
                <button v-if="app.guest" class="btn btn-guest btn-sm" @click="openGuest(app)">
                  🎟️ Entrar como invitado
                </button>
              </div>
            </article>
          </div>
        </section>

        <section v-if="contactEmail" class="home-request" aria-labelledby="request-title">
          <h2 id="request-title">Solicitá gratis un código de registro para uso gratuito e ilimitado</h2>
          <div class="request-card">
            <p>
              Para crear una cuenta y usar todas las aplicaciones sin límites, pedí tu código de registro
              por mail a <a :href="`mailto:${contactEmail}`">{{ contactEmail }}</a>.
            </p>
            <a class="btn btn-primary btn-sm" :href="`mailto:${contactEmail}?subject=Solicitud%20de%20c%C3%B3digo%20de%20registro`">
              ✉️ Solicitar un código
            </a>
          </div>
        </section>
      </template>

      <!-- Con sesión: lanzador de apps -->
      <template v-else>
        <section class="home-welcome">
          <h1>Hola, {{ authStore.user.username }}</h1>
          <p>Elegí con qué app querés trabajar.</p>
        </section>

        <section aria-labelledby="my-apps-title">
          <h2 id="my-apps-title" class="sr-only">Tus apps</h2>
          <p v-if="!myApps.length" class="home-empty">
            Todavía no tenés aplicaciones habilitadas. Si tu materia te dio un código, ingresalo acá abajo.
          </p>
          <div class="app-grid">
            <router-link v-for="app in myApps" :key="app.id" :to="app.path" class="app-card app-card-link">
              <div class="app-card-icon" aria-hidden="true">{{ APP_ICONS[app.id] || '▫️' }}</div>
              <h3>{{ app.name }}</h3>
              <p>{{ app.description }}</p>
              <span class="app-card-open">Abrir →</span>
            </router-link>
          </div>
          <AppCodeForm class="home-app-code" />
        </section>

        <section v-if="authStore.hasCourses" class="home-admin" aria-labelledby="courses-title">
          <h2 id="courses-title">Cursos</h2>
          <div class="app-grid">
            <router-link to="/cursos" class="app-card app-card-link compact">
              <div class="app-card-icon" aria-hidden="true">🎓</div>
              <h3>Mis cursos</h3>
              <p>{{ authStore.isTeacher
                ? 'Tus cursos y sus estudiantes.'
                : 'Tus cursos y sus docentes.' }}</p>
            </router-link>
          </div>
        </section>

        <section v-if="authStore.isAdmin || authStore.panelApps.length" class="home-admin" aria-labelledby="admin-title">
          <h2 id="admin-title">Administración</h2>
          <div class="app-grid">
            <router-link v-if="authStore.isAdmin" to="/admin" class="app-card app-card-link compact">
              <div class="app-card-icon" aria-hidden="true">⚙️</div>
              <h3>asado</h3>
              <p>Cuentas, cursos, apps de cada usuario, registro, bloqueos, soporte y estado del sistema.</p>
            </router-link>
            <router-link
              v-for="app in authStore.panelApps"
              :key="`admin-${app.id}`"
              :to="app.admin_path"
              class="app-card app-card-link compact"
            >
              <div class="app-card-icon" aria-hidden="true">⚙️</div>
              <h3>{{ app.name }}</h3>
              <p>{{ ADMIN_DESCRIPTIONS[app.id] || 'Administración de la aplicación.' }}</p>
            </router-link>
          </div>
        </section>
      </template>
    </main>

    <footer class="home-footer">
      <span>asado · Ambiente de Software para Aprender a Desarrollar Online</span>
      <nav>
        <router-link to="/novedades">Novedades</router-link>
        <router-link to="/soporte">Soporte</router-link>
        <button type="button" class="link-plain" @click="showAbout = true">Acerca de</button>
        <a v-if="authStore.config.source_code_url" :href="authStore.config.source_code_url" target="_blank" rel="noopener">
          Código fuente (AGPL)
        </a>
      </nav>
    </footer>

    <LoginModal v-model="showLogin" @success="afterLogin" />
    <RegisterModal v-model="showRegister" @success="afterLogin" />
    <!-- El código de invitado es de una app: se entra a la de la tarjeta elegida. -->
    <GuestModal
      v-model="showGuest"
      :app="guestApp.id"
      :app-name="guestApp.name"
      @success="router.push(guestApp.path)"
    />
    <AboutModal v-model="showAbout" />
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '@/shared/stores/auth';
import PlatformHeader from '@/platform/components/PlatformHeader.vue';
import LoginModal from '@/platform/components/LoginModal.vue';
import RegisterModal from '@/platform/components/RegisterModal.vue';
import AboutModal from '@/platform/components/AboutModal.vue';
import GuestModal from '@/apps/ide/components/GuestModal.vue';
import AsadoLogo from '@/shared/components/brand/AsadoLogo.vue';
import AppCodeForm from '@/shared/components/AppCodeForm.vue';

const APP_ICONS = { ide: '💻', 'pampero-sql': '🗄️', 'visualizador-ae': '🧩', soporte: '🛟' };

// Qué hay en el panel de administración de cada app.
const ADMIN_DESCRIPTIONS = {
  ide: 'Ejecuciones de usuarios e invitados.',
  'pampero-sql': 'Consultas y verificaciones, usuarios con la app y códigos de acceso.'
};

// Funciones principales de cada app, en las tarjetas de la portada pública.
const APP_FEATURES = {
  ide: [
    'Editor de C con chequeo de sintaxis, formateador y pestañas.',
    'Compilación en C23 y terminal interactiva para los programas que leen datos.',
    'utilidades.h para leer datos del teclado con validación.',
    'Archivos guardados en la cuenta y compartidos con los docentes del curso.'
  ],
  'pampero-sql': [
    'Consultas SQL sobre una base de ejemplo en español, en PostgreSQL.',
    'Tablas y columnas a la vista, con autocompletado.',
    'Guías de ejercicios con verificación automática.',
    'Historial de consultas guardado en la cuenta.'
  ],
  'visualizador-ae': [
    'Listas enlazadas simples, dobles y circulares, animadas paso a paso.',
    'Árboles binarios de búsqueda y AVL, con recorridos y rotaciones.',
    'Heap como cola de prioridad, visto como árbol y como arreglo, y top-k.',
    'Tablas hash con encadenamiento o sondeo lineal, factor de carga y redimensión.',
    'Grafos con listas de adyacencia: BFS, DFS y caminos mínimos con Dijkstra.',
    'Ordenamiento por selección, inserción y burbuja, con contadores.',
    'Reproducción con velocidades de 0.25x a 2x y descarga del dibujo en PNG o SVG.',
    'Estructuras e historial de operaciones guardados en la cuenta.'
  ]
};

const authStore = useAuthStore();
const route = useRoute();
const router = useRouter();
const showLogin = ref(false);
const showRegister = ref(false);
const showGuest = ref(false);
// Email para pedir códigos de registro (REGISTRATION_CONTACT_EMAIL).
const contactEmail = computed(() => authStore.config.registration_contact_email || '');
const guestApp = ref({ id: 'ide', name: 'IDE Online C23', path: '/ide-c23' });

function openGuest(app) {
  guestApp.value = { id: app.id, name: app.name, path: app.path };
  showGuest.value = true;
}
const showAbout = ref(false);
// En la portada pública solo se ofrecen las apps propiamente dichas; Soporte
// es una función general de la plataforma (está en el menú superior).
const publicApps = computed(() => authStore.apps.filter(app => !app.platform_feature));
// Lanzador de la cuenta: tampoco muestra Soporte, que para estudiantes y
// docentes es una función de la plataforma (menú superior y selector).
const myApps = computed(() => authStore.enabledApps.filter(app => !app.platform_feature));
// App a la que ir después de ingresar (desde una tarjeta o ?app=).
const pendingApp = ref('');

function openApp(app) {
  if (app.id === 'soporte') {
    router.push(app.path);
    return;
  }
  pendingApp.value = app.path;
  showLogin.value = true;
}

function afterLogin() {
  const target = pendingApp.value || (typeof route.query.volver === 'string' && route.query.volver.startsWith('/') ? route.query.volver : '');
  pendingApp.value = '';
  if (target) router.push(target);
  else router.replace({ query: {} });
}

// Enlaces de los mails y de la barra superior: ?ingresar=1 o ?registro=1.
// Se miran en cada cambio de la URL (la barra navega a "/" estando ya en "/"),
// no solo al montar la vista.
watch(
  () => [route.query.ingresar, route.query.registro],
  ([ingresar, registro]) => {
    if (authStore.isLoggedIn) return;
    if (ingresar) showLogin.value = true;
    else if (registro) showRegister.value = true;
  },
  { immediate: true }
);

// Al cerrar el modal se quita su parámetro de la URL; si quedara, el próximo
// clic en la barra no cambiaría la URL y el modal no se volvería a abrir.
function clearQuery(key) {
  if (!(key in route.query)) return;
  const query = { ...route.query };
  delete query[key];
  router.replace({ query });
}
watch(showLogin, open => { if (!open) clearQuery('ingresar'); });
watch(showRegister, open => { if (!open) clearQuery('registro'); });
</script>

<style scoped>
.home-page {
  height: 100vh;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  background-color: var(--bg-darkest);
  color: var(--text-main);
}

.home-main {
  flex: 1;
  width: 100%;
  max-width: 980px;
  margin: 0 auto;
  padding: 32px 16px 40px;
}

.home-empty {
  color: var(--text-muted);
  margin-bottom: 16px;
}

.home-app-code {
  max-width: 520px;
  margin-top: 28px;
}

.home-hero {
  text-align: center;
  margin-bottom: 40px;
}

.home-logo {
  margin: 8px auto 20px;
}

.home-hero h1,
.home-welcome h1 {
  font-size: 28px;
  font-weight: 600;
  margin-bottom: 10px;
}

.home-hero p,
.home-welcome p {
  color: var(--text-muted);
  max-width: 620px;
  margin: 0 auto 20px;
  line-height: 1.6;
}

.home-welcome {
  margin-bottom: 24px;
}

.home-welcome p {
  margin: 0;
}

.home-actions {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 10px;
}

h2 {
  font-size: 15px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--text-muted);
  margin-bottom: 12px;
}

.home-admin {
  margin-top: 32px;
}

.app-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));
  gap: 14px;
}

.app-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 18px;
  border-radius: 12px;
  border: 1px solid var(--border-color);
  background-color: var(--bg-dark);
  color: var(--text-main);
  text-decoration: none;
}

.app-card-link:hover {
  border-color: var(--accent);
}

.app-card-icon {
  font-size: 26px;
}

.app-card h3 {
  font-size: 17px;
  font-weight: 600;
}

.app-card p {
  color: var(--text-muted);
  font-size: 13.5px;
  line-height: 1.5;
  flex: 1;
}

.app-card.compact p {
  flex: none;
}

.app-card-open {
  color: var(--accent);
  font-size: 13px;
  font-weight: 600;
}

.app-features {
  margin: 0 0 4px;
  padding-left: 18px;
  color: var(--text-muted);
  font-size: 13px;
  line-height: 1.5;
}

.app-features li + li {
  margin-top: 3px;
}

.home-request {
  margin-top: 36px;
}

.request-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px 20px;
  padding: 18px;
  border-radius: 12px;
  border: 1px solid var(--border-color);
  background-color: var(--bg-dark);
}

.request-card p {
  flex: 1 1 360px;
  margin: 0;
  line-height: 1.6;
}

.request-card p a {
  color: var(--accent);
  font-weight: 600;
}

.app-card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.btn-guest {
  background: linear-gradient(90deg, #255c8e, var(--brand-blue-deep));
  color: #fff;
  border: none;
}

.home-footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px 16px;
  padding: 14px 16px;
  border-top: 1px solid var(--border-color);
  font-size: 12.5px;
  color: var(--text-muted);
}

.home-footer nav {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
}

.home-footer a,
.link-plain {
  color: var(--text-muted);
}

.link-plain {
  background: none;
  border: none;
  padding: 0;
  font: inherit;
  cursor: pointer;
  text-decoration: underline;
}

.home-footer a:hover,
.link-plain:hover {
  color: var(--accent);
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
</style>
