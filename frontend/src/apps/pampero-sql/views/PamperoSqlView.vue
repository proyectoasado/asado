<template>
  <div class="pampero-page">
    <PlatformHeader app-name="Pampero SQL" app-subtitle="Laboratorio de consultas">
      <!-- Con cuenta, tema, Novedades, Soporte y "Acerca de" están en el menú
           de usuario; sin sesión o como invitado (sin menú), en la barra. -->
      <template #actions>
        <button
          v-if="!authStore.isLoggedIn || authStore.isGuest"
          class="btn btn-secondary btn-sm"
          type="button"
          :title="dark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'"
          aria-label="Cambiar tema"
          @click="prefs.toggleTheme()"
        >
          {{ dark ? '☀️' : '🌙' }}
        </button>
        <button
          v-if="!authStore.isLoggedIn || authStore.isGuest"
          class="btn btn-secondary btn-sm"
          type="button"
          @click="showAbout = true"
        >
          ℹ️ Acerca de
        </button>
      </template>
    </PlatformHeader>

    <div class="pampero-sql" :class="{ 'theme-dark': dark }">
      <main class="container">

        <!-- Invitado: tiempo y consultas que le quedan -->
        <div v-if="authStore.isGuest && enabled" class="guest-strip">
          <span><strong>Sesión de invitado</strong></span>
          <span>⏱️ Tiempo restante: <strong>{{ guestStore.formattedTimeLeft }}</strong></span>
          <span>⚡ Consultas disponibles: <strong>{{ guestStore.remainingExecutions }} / {{ guestStore.maxExecutions }}</strong></span>
          <span class="guest-strip-note">El historial queda solo en este navegador.</span>
          <button type="button" class="tool-btn" @click="exitGuest">Cerrar sesión</button>
        </div>

        <!-- Sin sesión -->
        <section v-if="!authStore.isLoggedIn" class="panel welcome-panel">
          <p v-if="authStore.isLoading" class="side-empty">Cargando...</p>
          <template v-else>
            <h2>Ingresá para empezar</h2>
            <p class="welcome-copy">
              Pampero SQL es una app de asado. Entrá con tu cuenta (tiene que tener la app habilitada) o probala
              como invitado con un código.
            </p>
            <div class="welcome-actions">
              <button type="button" class="primary-btn" @click="showLogin = true">Ingresar con tu cuenta de asado</button>
              <button type="button" class="tool-btn" @click="showGuest = true">🎟️ Acceso Invitado</button>
              <button
                v-if="authStore.config.allow_registration"
                type="button"
                class="tool-btn"
                @click="showRegister = true"
              >
                Crear cuenta
              </button>
            </div>
          </template>
        </section>

        <!-- Cuenta sin la app habilitada -->
        <section v-else-if="!enabled" class="panel welcome-panel">
          <h2>Tu cuenta todavía no tiene Pampero SQL</h2>
          <div class="asado-ui">
            <AppCodeForm label="Si tu materia te dio un código para Pampero SQL, ingresalo acá:" />
          </div>
          <p class="welcome-copy">¿No tenés código? Consultá a tu docente o escribinos desde Soporte.</p>
        </section>

        <!-- Laboratorio -->
        <div
          v-else
          ref="layoutRef"
          class="layout"
          :class="{ 'stack-below': layoutBelow }"
          :style="layoutStyle"
        >
          <aside class="panel side-panel">
            <div class="side-tabs" role="tablist">
              <button
                v-for="t in SIDE_TABS"
                :key="t.id"
                type="button"
                role="tab"
                class="side-tab"
                :class="{ active: tab === t.id }"
                :aria-selected="tab === t.id"
                @click="tab = t.id"
              >
                {{ t.label }}
              </button>
            </div>

            <!-- Esquema -->
            <div v-show="tab === 'schema'" class="side-content">
              <p v-if="!currentSchema" class="side-empty">Cargando esquema...</p>
              <p v-else-if="!schemaTables.length" class="side-empty">La base no tiene tablas.</p>
              <div v-for="table in schemaTables" v-else :key="table.qualified" class="tree-table">
                <button
                  type="button"
                  class="tree-table-head"
                  title="Clic: ver columnas · Doble clic: insertar en el editor"
                  @click="toggleTable(table.qualified)"
                  @dblclick="editorRef?.insert(table.qualified)"
                >
                  <span class="tree-caret">{{ openTables.has(table.qualified) ? '▾' : '▸' }}</span> {{ table.display }}
                </button>
                <div v-show="openTables.has(table.qualified)" class="tree-cols">
                  <button
                    v-for="col in table.columns"
                    :key="col.name"
                    type="button"
                    class="tree-col"
                    title="Clic: insertar en el editor"
                    @click="editorRef?.insert(quoteIdentifier(col.name, platform))"
                  >
                    {{ col.name }} <span class="tree-type">{{ col.type }}</span>
                  </button>
                </div>
              </div>
            </div>

            <!-- Ejercicios -->
            <div v-show="tab === 'exercises'" class="side-content">
              <p v-if="!activeGuide" class="side-empty">No hay ejercicios cargados.</p>
              <template v-else>
                <select v-if="guides.length > 1" v-model="activeGuideId" class="guide-select" aria-label="Guía de ejercicios">
                  <option v-for="g in guides" :key="g.id" :value="g.id">{{ g.nombre }}</option>
                </select>
                <p class="exercise-progress">
                  {{ verifiableCount > 0 ? `${doneCount}/${verifiableCount} resueltos` : 'Guía sin autocorrección' }}
                </p>
                <button
                  v-for="exercise in activeGuide.exercises"
                  :key="exercise.id"
                  type="button"
                  class="exercise-item"
                  :class="{
                    'exercise-done': isDone(exercise),
                    'exercise-active': activeExercise && activeExercise.id === exercise.id
                  }"
                  :title="exercise.enunciado"
                  @click="selectExercise(exercise)"
                >
                  <span class="exercise-item-head">
                    {{ isDone(exercise) ? '✔ ' : '' }}Ejercicio {{ exercise.id }}
                    <span class="exercise-badge" :class="`badge-${normalizeDifficulty(exercise.dificultad)}`">{{ exercise.dificultad }}</span>
                    <span v-if="exercise.verificable === false" class="exercise-badge badge-nocheck">sin autocorrección</span>
                  </span>
                  <span class="exercise-snippet">{{ snippet(exercise.enunciado, 90) }}</span>
                </button>
              </template>
            </div>

            <!-- Historial -->
            <div v-show="tab === 'history'" class="side-content">
              <p v-if="historyError" class="side-empty">{{ historyError }}</p>
              <p v-if="!history.length" class="side-empty">Todavía no ejecutaste consultas.</p>
              <template v-else>
                <button
                  v-for="item in history"
                  :key="`${item.ts}-${item.sql}`"
                  type="button"
                  class="history-item"
                  :class="{ 'history-failed': !item.success }"
                  :title="item.sql"
                  @click="loadFromHistory(item)"
                >
                  <span class="history-meta">
                    {{ item.platform }}{{ item.database && item.database !== defaultDatabase ? ` · ${item.database}` : '' }}
                    · {{ formatHistoryTime(item.ts) }}{{ item.success ? '' : ' · falló' }}
                  </span>
                  <span class="history-sql">{{ snippet(item.sql, 120) }}</span>
                </button>
                <button type="button" class="tool-btn history-clear" @click="clearHistory">Borrar historial</button>
              </template>
            </div>
            <div
              class="col-splitter"
              title="Arrastrá para ajustar el ancho del panel"
              @pointerdown="startDrag('side', $event)"
              @pointermove="drag"
              @pointerup="endDrag"
              @pointercancel="endDrag"
              @dblclick="resetWidth('side')"
            ></div>
          </aside>

          <section ref="editorPanelRef" class="panel editor-panel">
            <div class="field-row field-row-split">
              <div>
                <label for="platform">Plataforma</label>
                <select id="platform" v-model="platform" :disabled="platformOptions.length <= 1">
                  <option v-for="p in platformOptions" :key="p" :value="p">{{ PLATFORM_LABELS[p] || p }}</option>
                </select>
              </div>
              <div>
                <label for="database">Base de datos</label>
                <select id="database" v-model="database" :disabled="databaseOptions.length <= 1">
                  <option v-for="db in databaseOptions" :key="db" :value="db">{{ db }}</option>
                </select>
              </div>
            </div>

            <div class="badge-row">
              <p class="badge">{{ connectionInfo }}</p>
            </div>

            <div v-if="activeExercise" class="exercise-box">
              <div class="exercise-box-head">
                <strong>{{ exerciseTitle }}</strong>
                <button type="button" title="Cerrar ejercicio" @click="closeExercise">✕</button>
              </div>
              <p>{{ activeExercise.enunciado }}</p>
            </div>

            <div class="editor-head">
              <label>Consulta SQL</label>
              <div class="editor-tools">
                <button class="tool-btn" type="button" title="Reducir tamaño de fuente" @click="setFontSize(fontSize - 1)">A−</button>
                <span class="tool-label">{{ fontSize }}px</span>
                <button class="tool-btn" type="button" title="Aumentar tamaño de fuente" @click="setFontSize(fontSize + 1)">A+</button>
              </div>
            </div>
            <SqlEditor
              ref="editorRef"
              :dark="dark"
              :font-size="fontSize"
              fill
              :context="editorContext"
              :request-schema="() => prefetchSchema(platform, database)"
              @run="executeQuery"
            />

            <div class="actions-row">
              <button id="executeBtn" type="button" :disabled="running" @click="executeQuery">
                {{ running ? 'Ejecutando...' : 'Ejecutar consulta' }}
              </button>
              <button
                v-if="activeExercise && activeExercise.verificable !== false"
                id="verifyBtn"
                type="button"
                :disabled="verifying || !verifyAvailable"
                :title="verifyTitle"
                @click="verifyExercise"
              >
                {{ verifying ? 'Verificando...' : 'Verificar' }}
              </button>
              <p class="hint">Ctrl/Cmd + Enter · Con texto seleccionado, ejecuta solo la selección</p>
            </div>
            <div
              class="col-splitter"
              title="Arrastrá para ajustar el ancho del editor"
              @pointerdown="startDrag('editor', $event)"
              @pointermove="drag"
              @pointerup="endDrag"
              @pointercancel="endDrag"
              @dblclick="resetWidth('editor')"
            ></div>
          </section>

          <section class="panel result-panel">
            <div class="result-head">
              <div class="result-title">
                <h2>Resultado</h2>
                <button
                  class="tool-btn"
                  type="button"
                  :title="layoutBelow ? 'Mostrar los resultados a la derecha del editor' : 'Mostrar los resultados debajo del editor'"
                  @click="toggleLayout"
                >
                  {{ layoutBelow ? 'Resultados a la derecha ▸' : 'Resultados abajo ▾' }}
                </button>
              </div>
              <p class="meta">{{ result.meta }}</p>
            </div>
            <div v-if="result.verdict" id="verdict" :class="result.verdict.cls">
              <template v-if="result.verdict.cls === 'verdict-ok'">
                <strong>✔ ¡Correcto!</strong> Tu consulta devuelve el resultado esperado.
              </template>
              <template v-else-if="result.verdict.cls === 'verdict-fail'">
                <strong>✘ Todavía no.</strong>
                <ul><li v-for="(msg, i) in result.verdict.feedback" :key="i">{{ msg }}</li></ul>
              </template>
              <p v-for="(msg, i) in result.verdict.warnings" :key="`w${i}`" class="verdict-warning">⚠ {{ msg }}</p>
            </div>
            <pre v-if="result.error" class="error">{{ result.error }}</pre>
            <div v-if="result.hint" class="error-hint">💡 {{ result.hint }}</div>
            <div class="table-wrap">
              <p v-if="result.executed && !result.rows.length" class="table-empty">La consulta no devolvio filas.</p>
              <table v-else-if="result.rows.length">
                <thead><tr><th v-for="c in result.columns" :key="c">{{ c }}</th></tr></thead>
                <tbody>
                  <tr v-for="(row, i) in result.rows" :key="i">
                    <template v-for="c in result.columns" :key="c">
                      <td v-if="row[c] == null" class="null-value">NULL</td>
                      <td v-else>{{ row[c] }}</td>
                    </template>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </main>
    </div>

    <LoginModal v-model="showLogin" />
    <RegisterModal v-model="showRegister" />
    <GuestModal v-model="showGuest" app="pampero-sql" app-name="Pampero SQL" />
    <AboutModal v-model="showAbout" />
  </div>
</template>

<script setup>
// Pampero SQL en asado: la interfaz de public/index.html y public/app.js del
// upstream (websql@b712597, de Jorge Insfran), reescrita en Vue y conectada
// a su backend a través del gateway de asado. Se conservan su disposición,
// sus textos, el autocompletado, las preferencias guardadas (mismas claves
// de localStorage) y el formato del historial. Cambios de asado: ingreso con
// la cuenta o como invitado, historial en la cuenta (D15), tema de asado y
// solo los motores libres que ofrece el servidor (D6).
import { computed, onMounted, reactive, ref, watch } from 'vue';
import PlatformHeader from '@/platform/components/PlatformHeader.vue';
import LoginModal from '@/platform/components/LoginModal.vue';
import RegisterModal from '@/platform/components/RegisterModal.vue';
import GuestModal from '@/apps/ide/components/GuestModal.vue';
import AppCodeForm from '@/shared/components/AppCodeForm.vue';
import { useAuthStore } from '@/shared/stores/auth';
import { useGuestStore } from '@/apps/ide/stores/guest';
import { usePreferencesStore } from '@/shared/stores/preferences';
import { api } from '@/shared/utils/api';
import SqlEditor from '../components/SqlEditor.vue';
import AboutModal from '@/platform/components/AboutModal.vue';
import { pamperoApi } from '../utils/api';
import { useHistory } from '../utils/history';
import { normalizeDifficulty, quoteIdentifier, splitSqlStatements } from '../utils/sql';
import '../styles/pampero.css';

const APP_ID = 'pampero-sql';
const PLATFORM_LABELS = { sqlserver: 'SQL Server', mysql: 'MySQL', postgresql: 'PostgreSQL' };
const SIDE_TABS = [
  { id: 'schema', label: 'Esquema' },
  { id: 'exercises', label: 'Ejercicios' },
  { id: 'history', label: 'Historial' }
];
// Mismas claves que el upstream: las preferencias se conservan.
const KEYS = {
  font: 'websql_editor_font',
  layout: 'websql_layout',
  editorWidth: 'websql_editor_width',
  sideWidth: 'websql_side_width',
  done: 'websql_exercises_done',
  guide: 'websql_active_guide'
};
const FONT_MIN = 11;
const FONT_MAX = 26;
const EDITOR_WIDTH_MIN = 340;
const RESULT_WIDTH_MIN = 360;
const SIDE_WIDTH_MIN = 180;
const SIDE_WIDTH_MAX = 480;
const LEGACY_GUIDE_ID = 'bbdd1-u4';

const authStore = useAuthStore();
const guestStore = useGuestStore();
const prefs = usePreferencesStore();

const dark = computed(() => prefs.theme === 'dark');
const enabled = computed(() => (authStore.isGuest ? authStore.guestApp === APP_ID : authStore.hasApp(APP_ID)));

const showLogin = ref(false);
const showRegister = ref(false);
const showGuest = ref(false);
const showAbout = ref(false);

const editorRef = ref(null);
const layoutRef = ref(null);
const editorPanelRef = ref(null);

function readInt(key) {
  return parseInt(localStorage.getItem(key), 10);
}

function store(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, String(value));
  } catch {
    // preferencia opcional
  }
}

// ---------- Configuración del servidor: bases y conexiones ----------
const settings = reactive({ loaded: false, databases: {}, connections: {}, defaultDatabase: 'pampero' });
const platform = ref('postgresql');
const database = ref('pampero');
const defaultDatabase = computed(() => settings.defaultDatabase);

const databasesByPlatform = computed(() => {
  const result = {};
  for (const [db, platforms] of Object.entries(settings.databases)) {
    for (const p of platforms) (result[p] = result[p] || []).push(db);
  }
  return result;
});
const platformOptions = computed(() => {
  const available = Object.keys(databasesByPlatform.value);
  return available.length ? available : ['postgresql'];
});
const databaseOptions = computed(() => databasesByPlatform.value[platform.value] || [settings.defaultDatabase]);

watch(platformOptions, (options) => {
  if (!options.includes(platform.value)) platform.value = options[0];
});
watch(databaseOptions, (options) => {
  if (!options.includes(database.value)) {
    database.value = options.includes(settings.defaultDatabase) ? settings.defaultDatabase : options[0] || '';
  }
}, { immediate: true });

const connectionKey = computed(() => `${platform.value}:${database.value}`);
// Solo la base y el motor con su versión: el servidor y el usuario de la base
// de práctica no se muestran (el backend ya no los envía).
const connectionInfo = computed(() => {
  const info = settings.connections[connectionKey.value];
  if (!database.value) return '';
  const engine = info ? `${info.engine}${info.version ? ` ${info.version}` : ''}` : PLATFORM_LABELS[platform.value] || platform.value;
  return `Base: ${database.value} | ${engine}${info && info.error ? ` | ${info.error}` : ''}`;
});

async function loadSettings() {
  try {
    const data = await pamperoApi.get('/api/settings');
    settings.defaultDatabase = data.defaultDatabase || 'pampero';
    settings.databases = data.databases || {};
    settings.connections = data.connections || {};
    settings.loaded = true;
  } catch {
    settings.loaded = false;
  }
}

// ---------- Esquema ----------
const schemaCache = reactive({});
const schemaInFlight = {};

async function prefetchSchema(p, db) {
  const key = `${p}:${db}`;
  if (schemaCache[key]) return schemaCache[key];
  if (schemaInFlight[key]) return schemaInFlight[key];
  schemaInFlight[key] = (async () => {
    try {
      schemaCache[key] = await pamperoApi.get(`/api/schema?platform=${encodeURIComponent(p)}&database=${encodeURIComponent(db)}`);
      return schemaCache[key];
    } catch {
      // sin esquema no hay sugerencias de tablas, pero las palabras clave siguen
      return null;
    } finally {
      delete schemaInFlight[key];
    }
  })();
  return schemaInFlight[key];
}

const currentSchema = computed(() => schemaCache[connectionKey.value] || null);
const openTables = reactive(new Set());

// Las vistas quedan fuera del árbol pero siguen en el autocompletado.
const schemaTables = computed(() => {
  const data = currentSchema.value;
  if (!data) return [];
  const defaultSchemas = platform.value === 'sqlserver' ? ['dbo'] : platform.value === 'postgresql' ? ['public'] : [database.value];
  return data.tables.filter((t) => t.type !== 'view').map((t) => {
    const showSchema = t.schema && !defaultSchemas.includes(t.schema);
    return {
      ...t,
      display: showSchema ? `${t.schema}.${t.name}` : t.name,
      qualified: showSchema
        ? `${quoteIdentifier(t.schema, platform.value)}.${quoteIdentifier(t.name, platform.value)}`
        : quoteIdentifier(t.name, platform.value)
    };
  });
});

function toggleTable(key) {
  if (openTables.has(key)) openTables.delete(key);
  else openTables.add(key);
}

function editorContext() {
  return { platform: platform.value, schema: currentSchema.value };
}

watch(connectionKey, () => {
  if (enabled.value) prefetchSchema(platform.value, database.value);
});

// ---------- Ejercicios ----------
const tab = ref('schema');
const guides = ref([]);
const activeGuideId = ref(null);
const activeExercise = ref(null);
const exercisesDone = ref({});

function loadExercisesDone() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEYS.done) || '{}');
    if (!parsed || typeof parsed !== 'object') return {};
    // Migración del upstream: las claves numéricas son de antes de las guías.
    for (const key of Object.keys(parsed)) {
      if (/^\d+$/.test(key)) {
        parsed[`${LEGACY_GUIDE_ID}:${key}`] = parsed[key];
        delete parsed[key];
      }
    }
    return parsed;
  } catch {
    return {};
  }
}

const activeGuide = computed(() => guides.value.find((g) => g.id === activeGuideId.value) || null);
const isDone = (exercise) => Boolean(exercisesDone.value[`${activeGuideId.value}:${exercise.id}`]);
const doneCount = computed(() => (activeGuide.value?.exercises || []).filter(isDone).length);
const verifiableCount = computed(() => (activeGuide.value?.exercises || []).filter((e) => e.verificable !== false).length);

async function loadExercises() {
  try {
    const data = await pamperoApi.get('/api/exercises');
    guides.value = Array.isArray(data.guides) ? data.guides : [];
  } catch {
    guides.value = [];
  }
  const stored = localStorage.getItem(KEYS.guide);
  activeGuideId.value = guides.value.some((g) => g.id === stored) ? stored : guides.value[0]?.id || null;
}

watch(activeGuideId, (id, before) => {
  if (id) store(KEYS.guide, id);
  if (before) activeExercise.value = null;
});

function markExerciseDone(guideId, id) {
  exercisesDone.value = { ...exercisesDone.value, [`${guideId}:${id}`]: true };
  store(KEYS.done, JSON.stringify(exercisesDone.value));
}

const exerciseTitle = computed(() => {
  const exercise = activeExercise.value;
  if (!exercise) return '';
  const guideName = activeGuide.value && guides.value.length > 1 ? ` · ${activeGuide.value.nombre}` : '';
  return `Ejercicio ${exercise.id} · ${exercise.dificultad}${guideName}`;
});

function selectExercise(exercise) {
  activeExercise.value = exercise;
  editorRef.value?.focus();
}

function closeExercise() {
  activeExercise.value = null;
}

const guideDatabase = computed(() => activeGuide.value?.database || settings.defaultDatabase);
const verifySupported = computed(() => (activeExercise.value?.plataformas || []).includes(platform.value));
const verifyAvailable = computed(() => verifySupported.value && database.value === guideDatabase.value);
const verifyTitle = computed(() => {
  if (!verifySupported.value) return 'Este ejercicio no tiene solución cargada para la plataforma elegida';
  if (database.value !== guideDatabase.value) {
    return `Los ejercicios de esta guía usan la base ${guideDatabase.value}: cambiá la base para verificar`;
  }
  return 'Compara tu resultado con el esperado';
});

// ---------- Historial ----------
const { history, error: historyError, load: loadHistory, save: saveToHistory, clear: clearHistoryItems } =
  useHistory(() => authStore.isGuest);

function loadFromHistory(item) {
  if (platformOptions.value.includes(item.platform)) platform.value = item.platform;
  if (databaseOptions.value.includes(item.database)) database.value = item.database;
  editorRef.value?.setValue(item.sql);
}

async function clearHistory() {
  if (confirm('¿Borrar todo el historial de consultas?')) await clearHistoryItems();
}

function formatHistoryTime(ts) {
  const date = new Date(ts);
  const sameDay = date.toDateString() === new Date().toDateString();
  const time = date.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
  return sameDay ? time : `${date.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })} ${time}`;
}

function snippet(text, max) {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

// ---------- Ejecución y verificación ----------
const running = ref(false);
const verifying = ref(false);
const result = reactive({ meta: '', verdict: null, error: '', hint: '', columns: [], rows: [], executed: false });

function clearState() {
  Object.assign(result, { meta: '', verdict: null, error: '', hint: '', columns: [], rows: [], executed: false });
}

function showError(err) {
  result.error = err.message;
  result.hint = err.hint || '';
}

// Tiempo y consultas del invitado: los calcula el servidor.
async function refreshGuestInfo() {
  if (!authStore.isGuest) return;
  try {
    const me = await api.get('auth/me');
    guestStore.applyInfo(me.guest_info);
  } catch {
    // se actualiza en la próxima consulta
  }
}

async function executeQuery() {
  if (running.value) return;
  clearState();
  running.value = true;
  const queryText = editorRef.value?.getQueryToRun() || '';
  const p = platform.value;
  const db = database.value;
  try {
    if (splitSqlStatements(queryText).length !== 1) {
      throw new Error('Solo se permite ejecutar una consulta por vez.');
    }
    const data = await pamperoApi.post('/api/query', { platform: p, database: db, query: queryText });
    const timing = [`Tiempo total: ${data.durationMs} ms`];
    if (typeof data.connectMs === 'number') timing.push(`Conexión: ${data.connectMs} ms`);
    if (typeof data.queryMs === 'number') timing.push(`Consulta: ${data.queryMs} ms`);
    const rowsLabel = data.truncated
      ? `Filas: ${data.rowCount} (mostrando las primeras ${data.rows.length})`
      : `Filas: ${data.rowCount}`;
    result.meta = `Plataforma: ${data.platform} | Base: ${data.database} | ${rowsLabel} | ${timing.join(' | ')}`;
    if (data.advertencias?.length) result.verdict = { cls: 'verdict-warn', warnings: data.advertencias };
    result.columns = data.columns || [];
    result.rows = data.rows || [];
    result.executed = true;
    saveToHistory(queryText, p, true, db);
  } catch (err) {
    showError(err);
    if (!err.data?.guest_limit) saveToHistory(queryText, p, false, db);
  } finally {
    running.value = false;
    refreshGuestInfo();
  }
}

async function verifyExercise() {
  const exercise = activeExercise.value;
  if (!exercise || verifying.value) return;
  clearState();
  verifying.value = true;
  const queryText = editorRef.value?.getQueryToRun() || '';
  const p = platform.value;
  const guideId = activeGuideId.value;
  try {
    if (splitSqlStatements(queryText).length !== 1) {
      throw new Error('Solo se permite verificar una consulta por vez.');
    }
    const data = await pamperoApi.post(
      `/api/exercises/${encodeURIComponent(guideId)}/${encodeURIComponent(exercise.id)}/check`,
      { platform: p, query: queryText }
    );
    result.verdict = {
      cls: data.correcto ? 'verdict-ok' : 'verdict-fail',
      feedback: data.feedback || [],
      warnings: data.advertencias || []
    };
    const rowsLabel = data.truncated
      ? `Filas: ${data.rowCount} (mostrando las primeras ${data.rows.length})`
      : `Filas: ${data.rowCount}`;
    result.meta = `Ejercicio ${data.exerciseId} | Plataforma: ${data.platform} | ${rowsLabel} | Tiempo total: ${data.durationMs} ms`;
    result.columns = data.columns || [];
    result.rows = data.rows || [];
    result.executed = true;
    if (data.correcto) markExerciseDone(guideId, exercise.id);
    saveToHistory(queryText, p, true, guideDatabase.value);
  } catch (err) {
    showError(err);
    if (!err.data?.guest_limit) saveToHistory(queryText, p, false, guideDatabase.value);
  } finally {
    verifying.value = false;
    refreshGuestInfo();
  }
}

// ---------- Tamaño de fuente, disposición y divisores ----------
const fontSize = ref(14);

function setFontSize(size) {
  fontSize.value = Math.min(FONT_MAX, Math.max(FONT_MIN, size));
  store(KEYS.font, fontSize.value);
}

const layoutBelow = ref(false);
const sideWidth = ref(null);
const editorWidth = ref(null);

const layoutStyle = computed(() => ({
  ...(sideWidth.value ? { '--side-w': `${sideWidth.value}px` } : {}),
  ...(editorWidth.value ? { '--editor-w': `${editorWidth.value}px` } : {})
}));

function toggleLayout() {
  layoutBelow.value = !layoutBelow.value;
  store(KEYS.layout, layoutBelow.value ? 'below' : 'right');
}

function currentSideWidth() {
  return layoutRef.value?.querySelector('.side-panel')?.getBoundingClientRect().width || 250;
}

function maxEditorWidth() {
  const layoutWidth = layoutRef.value?.getBoundingClientRect().width || 0;
  return Math.max(EDITOR_WIDTH_MIN, layoutWidth - currentSideWidth() - 32 - RESULT_WIDTH_MIN);
}

function setSideWidth(px) {
  sideWidth.value = Math.min(SIDE_WIDTH_MAX, Math.max(SIDE_WIDTH_MIN, px));
}

function setEditorWidth(px) {
  editorWidth.value = Math.min(maxEditorWidth(), Math.max(EDITOR_WIDTH_MIN, px));
}

let dragging = null;

function startDrag(which, event) {
  dragging = {
    which,
    startX: event.clientX,
    startWidth: which === 'side' ? currentSideWidth() : editorPanelRef.value.getBoundingClientRect().width,
    el: event.currentTarget
  };
  dragging.el.classList.add('dragging');
  dragging.el.setPointerCapture(event.pointerId);
  event.preventDefault();
}

function drag(event) {
  if (!dragging) return;
  const width = dragging.startWidth + (event.clientX - dragging.startX);
  if (dragging.which === 'side') setSideWidth(width);
  else setEditorWidth(width);
}

function endDrag(event) {
  if (!dragging) return;
  dragging.el.classList.remove('dragging');
  try {
    dragging.el.releasePointerCapture(event.pointerId);
  } catch {
    // el puntero ya pudo soltarse
  }
  if (dragging.which === 'side') store(KEYS.sideWidth, Math.round(currentSideWidth()));
  else store(KEYS.editorWidth, Math.round(editorPanelRef.value.getBoundingClientRect().width));
  dragging = null;
}

// Doble clic en un divisor: volver al ancho por defecto.
function resetWidth(which) {
  if (which === 'side') {
    sideWidth.value = null;
    store(KEYS.sideWidth, null);
  } else {
    editorWidth.value = null;
    store(KEYS.editorWidth, null);
  }
}

// ---------- Inicio ----------
async function initLab() {
  await loadSettings();
  prefetchSchema(platform.value, database.value);
  loadExercises();
  loadHistory();
  refreshGuestInfo();
}

async function exitGuest() {
  if (confirm('¿Cerrar la sesión de invitado? Podés volver a entrar con el mismo código desde este navegador '
    + 'mientras te queden consultas.')) {
    await authStore.logout();
  }
}

watch(enabled, (isEnabled) => {
  if (isEnabled) initLab();
});

onMounted(() => {
  const storedFont = readInt(KEYS.font);
  if (Number.isFinite(storedFont)) fontSize.value = Math.min(FONT_MAX, Math.max(FONT_MIN, storedFont));
  layoutBelow.value = localStorage.getItem(KEYS.layout) === 'below';
  const storedSide = readInt(KEYS.sideWidth);
  if (Number.isFinite(storedSide)) setSideWidth(storedSide);
  const storedEditor = readInt(KEYS.editorWidth);
  if (Number.isFinite(storedEditor)) editorWidth.value = Math.max(EDITOR_WIDTH_MIN, storedEditor);
  exercisesDone.value = loadExercisesDone();
  if (enabled.value) initLab();
});
</script>

<style scoped>
/* La página ocupa la ventana: barra arriba y los paneles en el resto (ver
   "Pantalla completa" en pampero.css). */
.pampero-page {
  height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* En pantallas angostas los paneles se apilan y la página se desplaza (la
   raíz de asado tiene alto fijo, así que el desplazamiento es de la página). */
@media (max-width: 940px) {
  .pampero-page {
    overflow-y: auto;
  }

  .pampero-sql {
    flex: none;
  }
}

/* Agregados de asado sobre los estilos del upstream */
.guest-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 18px;
  margin-bottom: 12px;
  padding: 8px 14px;
  border: 1px solid var(--chip-border);
  border-radius: 12px;
  background: var(--chip-bg);
  color: var(--chip-ink);
  font-size: 0.85rem;
}

.guest-strip-note {
  color: var(--muted);
}

.guest-strip .tool-btn {
  margin-left: auto;
}

.welcome-panel {
  max-width: 640px;
}

.welcome-panel h2 {
  margin-bottom: 8px;
}

.welcome-copy {
  color: var(--ink-soft);
  font-size: 0.9rem;
}

.welcome-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 14px;
}

.primary-btn {
  border: 0;
  border-radius: 10px;
  padding: 10px 16px;
  background: var(--primary);
  color: var(--on-primary);
  font-weight: 700;
  cursor: pointer;
}

.primary-btn:hover {
  background: var(--primary-strong);
}

.history-clear {
  margin-top: 8px;
}
</style>
