<template>
  <div class="home-page">
    <PlatformHeader />

    <main class="home-main" :class="{ wide: !authStore.isLoggedIn }">
      <!-- Sin sesión: presentación de asado, ingreso y apps disponibles -->
      <template v-if="!authStore.isLoggedIn">
        <section class="home-hero">
          <AsadoLogo width="340px" class="home-logo" />
          <h1>{{ SITE.heading }}</h1>
          <p>
            <template v-for="(part, i) in introParts" :key="i"><strong v-if="part.bold">{{ part.text }}</strong><template v-else>{{ part.text }}</template></template>
          </p>
          <p v-for="text in SITE.paragraphs.slice(1)" :key="text">{{ text }}</p>
        </section>

        <!-- Cómo empezar: pedir el código gratuito y crear la cuenta con él.
             Sin email de contacto, o si registrarse no exige código, queda
             solo la creación de la cuenta. -->
        <section v-if="authStore.config.allow_registration" class="join" aria-labelledby="join-title">
          <template v-if="canRequestCode">
            <h2 id="join-title">Usá asado gratis</h2>
            <p class="join-lead">
              Las aplicaciones no tienen costo ni límites de uso. Para crear tu cuenta necesitás un código de registro, que también es gratuito.
            </p>
            <ol class="join-steps">
              <li>
                <span class="join-number" aria-hidden="true">1</span>
                <div>
                  <h3>Pedí tus códigos gratuitos</h3>
                  <p>
                    Contanos en <a :href="codeRequestLink(contactEmail)">{{ contactEmail }}</a> qué aplicaciones querés
                    usar y te mandamos el código de registro y los de esas aplicaciones.
                  </p>
                  <a class="btn btn-primary" :href="codeRequestLink(contactEmail)">✉️ Pedir códigos gratis</a>
                </div>
              </li>
              <li>
                <span class="join-number" aria-hidden="true">2</span>
                <div>
                  <h3>Creá tu cuenta</h3>
                  <p>Registrate con el código de registro que recibiste, o con el que te dio tu docente o institución.</p>
                  <button class="btn btn-secondary" @click="showRegister = true">Ya tengo un código: crear cuenta</button>
                </div>
              </li>
            </ol>
          </template>
          <template v-else>
            <h2 id="join-title">Creá tu cuenta</h2>
            <p class="join-lead">
              {{ requiresCode
                ? 'Para registrarte necesitás el código que te da tu docente o institución.'
                : 'Una sola cuenta sirve para todas las aplicaciones de asado.' }}
            </p>
            <button class="btn btn-primary" @click="showRegister = true">
              {{ requiresCode ? 'Ya tengo un código: crear cuenta' : 'Crear cuenta' }}
            </button>
          </template>
        </section>

        <section class="home-apps" aria-labelledby="apps-title">
          <h2 id="apps-title">Aplicaciones disponibles</h2>
          <!-- Una tarjeta por fila: captura, presentación y funciones -->
          <article
            v-for="app in publicApps"
            :key="app.id"
            class="showcase"
            :style="{ '--app-color': APP_COLORS[app.id] || 'var(--brand-blue)' }"
          >
            <div class="showcase-top">
              <img
                v-if="screenshot(app.id)"
                class="showcase-shot"
                :src="screenshot(app.id)"
                :alt="APP_PAGES[app.id]?.alt || ''"
                width="1280"
                height="800"
              >
              <div class="showcase-body">
                <h3><span aria-hidden="true">{{ APP_ICONS[app.id] || '▫️' }}</span> {{ app.name }}</h3>
                <p class="showcase-tagline">{{ APP_PAGES[app.id]?.tagline || app.description }}</p>
                <p v-if="APP_PAGES[app.id]" class="showcase-intro">{{ APP_PAGES[app.id].intro }}</p>
                <ul v-if="APP_PAGES[app.id]" class="showcase-tags" aria-label="Temas">
                  <li v-for="tag in APP_PAGES[app.id].tags" :key="tag">{{ tag }}</li>
                </ul>
                <div class="app-card-actions">
                  <button class="btn btn-primary" @click="openApp(app)">Entrar con tu cuenta</button>
                  <button v-if="app.guest" class="btn btn-secondary" @click="openGuest(app)">
                    🎟️ Entrar como invitado
                  </button>
                </div>
              </div>
            </div>
            <ul v-if="APP_PAGES[app.id]" class="showcase-features">
              <li v-for="feature in APP_PAGES[app.id].features" :key="feature.title">
                <strong>{{ feature.title }}</strong>
                <span>{{ feature.text }}</span>
              </li>
            </ul>
          </article>
        </section>

        <section v-if="sourceUrl" class="home-source" aria-labelledby="source-title">
          <h2 id="source-title">{{ SITE.selfHost.title }}</h2>
          <div class="source-card">
            <p>{{ SITE.selfHost.text }}</p>
            <div class="app-card-actions">
              <a class="btn btn-primary btn-sm" :href="sourceUrl" target="_blank" rel="noopener">
                <GitHubIcon /> Ver el código fuente
              </a>
              <a class="btn btn-secondary btn-sm" :href="installUrl" target="_blank" rel="noopener">
                Instrucciones de instalación
              </a>
            </div>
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
import { usePreferencesStore } from '@/shared/stores/preferences';
import { APP_PAGES, SITE } from '@/platform/data/apps';
import { codeRequestLink } from '@/platform/utils/registrationCode';
import PlatformHeader from '@/platform/components/PlatformHeader.vue';
import LoginModal from '@/platform/components/LoginModal.vue';
import RegisterModal from '@/platform/components/RegisterModal.vue';
import AboutModal from '@/platform/components/AboutModal.vue';
import GuestModal from '@/apps/ide/components/GuestModal.vue';
import AsadoLogo from '@/shared/components/brand/AsadoLogo.vue';
import GitHubIcon from '@/shared/components/brand/GitHubIcon.vue';
import AppCodeForm from '@/shared/components/AppCodeForm.vue';

const APP_ICONS = { ide: '💻', 'pampero-sql': '🗄️', 'visualizador-ae': '🧩', soporte: '🛟' };

// Qué hay en el panel de administración de cada app.
const ADMIN_DESCRIPTIONS = {
  ide: 'Ejecuciones de usuarios e invitados.',
  'pampero-sql': 'Consultas y verificaciones, usuarios con la app y códigos de acceso.'
};

// Color de cada tarjeta de la portada pública.
const APP_COLORS = { ide: '#2c6aa3', 'pampero-sql': '#0d9488', 'visualizador-ae': '#e9580a' };

// Capturas de cada app (assets/apps/<app>-light.webp y -dark.webp).
const SCREENSHOTS = import.meta.glob('@/assets/apps/*.webp', { eager: true, import: 'default', query: '?url' });
const screenshot = id => SCREENSHOTS[`/src/assets/apps/${id}-${prefs.theme}.webp`];

const authStore = useAuthStore();
const prefs = usePreferencesStore();
const route = useRoute();
const router = useRouter();
const showLogin = ref(false);
const showRegister = ref(false);
const showGuest = ref(false);
// Email para pedir códigos de registro (REGISTRATION_CONTACT_EMAIL).
const contactEmail = computed(() => authStore.config.registration_contact_email || '');
const requiresCode = computed(() => authStore.config.registration_requires_code !== false);
const canRequestCode = computed(() => requiresCode.value && Boolean(contactEmail.value));
// Código fuente de esta instalación (SOURCE_CODE_URL) y la sección del README
// que explica cómo instalarlo.
const sourceUrl = computed(() => authStore.config.source_code_url || '');
const installUrl = computed(() => `${sourceUrl.value}#-instalación-con-docker-recomendado`);
// Primer párrafo, con las iniciales de asado resaltadas.
const [introStart, introEnd] = SITE.paragraphs[0].split(SITE.fullName);
const introParts = [
  { text: introStart },
  ...SITE.fullName.split(/([A-Z])/).filter(Boolean).map(text => ({ text, bold: /^[A-Z]$/.test(text) })),
  { text: introEnd }
];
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

.home-main.wide {
  max-width: 1120px;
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

.home-hero p strong {
  color: var(--text-main);
}

.home-welcome {
  margin-bottom: 24px;
}

.home-welcome p {
  margin: 0;
}

.join {
  margin-bottom: 44px;
  padding: 26px 28px 28px;
  border: 1px solid color-mix(in srgb, var(--accent) 45%, var(--border-color));
  border-radius: 16px;
  background: linear-gradient(135deg, color-mix(in srgb, var(--accent) 14%, var(--bg-darker)), var(--bg-darker) 70%);
  text-align: center;
}

.join h2 {
  margin-bottom: 6px;
  color: var(--text-main);
  font-size: 23px;
  font-weight: 700;
  letter-spacing: normal;
  text-transform: none;
}

.join-lead {
  margin-bottom: 20px;
  color: var(--text-muted);
  line-height: 1.6;
}

.join-steps {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr));
  gap: 16px;
  list-style: none;
  text-align: left;
}

.join-steps li {
  display: flex;
  gap: 14px;
  padding: 18px;
  border: 1px solid var(--border-color);
  border-radius: 12px;
  background-color: var(--bg-dark);
}

.join-steps li > div {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  min-width: 0;
}

.join-number {
  display: grid;
  flex: none;
  place-items: center;
  width: 30px;
  height: 30px;
  border: 2px solid var(--accent);
  border-radius: 50%;
  font-weight: 700;
}

.join-steps h3 {
  font-size: 17px;
  font-weight: 600;
  line-height: 30px;
}

.join-steps p {
  flex: 1;
  margin: 4px 0 14px;
  color: var(--text-muted);
  font-size: 14px;
  line-height: 1.55;
}

.join-steps p a {
  color: var(--accent);
  font-weight: 600;
  overflow-wrap: anywhere;
}

.join .btn {
  text-decoration: none;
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

.showcase {
  overflow: hidden;
  border: 1px solid var(--border-color);
  border-top: 4px solid var(--app-color);
  border-radius: 16px;
  background-color: var(--bg-darker);
  box-shadow: 0 10px 30px rgb(0 0 0 / 8%);
}

.showcase + .showcase {
  margin-top: 28px;
}

.showcase-top {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
  align-items: center;
  gap: 32px;
  padding: 28px;
  background: linear-gradient(135deg, color-mix(in srgb, var(--app-color) 16%, transparent), transparent 65%);
}

/* Se alterna el lado de la captura. */
.showcase:nth-of-type(even) .showcase-top {
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr);
}

.showcase:nth-of-type(even) .showcase-shot {
  order: 1;
}

.showcase-shot {
  display: block;
  width: 100%;
  height: auto;
  border: 1px solid var(--border-color);
  border-radius: 10px;
  box-shadow: 0 14px 34px rgb(0 0 0 / 22%);
}

.showcase h3 {
  font-size: 23px;
  font-weight: 700;
  line-height: 1.25;
}

.showcase-tagline {
  margin-top: 8px;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.4;
}

.showcase-intro {
  margin-top: 10px;
  color: var(--text-muted);
  font-size: 14.5px;
  line-height: 1.6;
}

.showcase-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 14px 0 20px;
  list-style: none;
}

.showcase-tags li {
  padding: 3px 10px;
  border: 1px solid color-mix(in srgb, var(--app-color) 45%, transparent);
  border-radius: 999px;
  background-color: color-mix(in srgb, var(--app-color) 12%, transparent);
  font-size: 12px;
  font-weight: 600;
}

.showcase-features {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 18px 28px;
  padding: 22px 28px 26px;
  border-top: 1px solid var(--border-color);
  list-style: none;
}

.showcase-features li {
  padding-left: 12px;
  border-left: 3px solid var(--app-color);
  font-size: 13.5px;
  line-height: 1.5;
}

.showcase-features strong {
  display: block;
  font-size: 14px;
}

.showcase-features span {
  color: var(--text-muted);
}

@media (max-width: 820px) {
  .showcase .showcase-top,
  .showcase:nth-of-type(even) .showcase-top {
    grid-template-columns: minmax(0, 1fr);
    gap: 20px;
    padding: 18px;
  }

  .showcase:nth-of-type(even) .showcase-shot {
    order: 0;
  }

  .showcase-features {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
    padding: 18px;
  }
}

.home-source {
  margin-top: 36px;
}

.source-card {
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

.source-card p {
  flex: 1 1 360px;
  margin: 0;
  line-height: 1.6;
}

.source-card .btn {
  text-decoration: none;
}

.app-card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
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
