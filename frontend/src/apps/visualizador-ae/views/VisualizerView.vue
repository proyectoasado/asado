<template>
  <div class="vis-page">
    <PlatformHeader
      app-name="Visualizador Algoritmos y Estructuras"
      :app-subtitle="SUBTITLES[sceneKind]"
    >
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

    <div class="vis-shell">
      <!-- Invitado: tiempo y guardados disponibles -->
      <div v-if="authStore.isGuest && enabled" class="guest-strip">
        <span><strong>Sesión de invitado</strong></span>
        <span>⏱️ Tiempo restante: <strong>{{ guestStore.formattedTimeLeft }}</strong></span>
        <span>💾 Guardados disponibles: <strong>{{ guestStore.remainingExecutions }} / {{ guestStore.maxExecutions }}</strong></span>
        <span class="guest-strip-note">Tus cambios se respaldan en este navegador durante la sesión.</span>
        <button type="button" class="btn btn-secondary btn-xs" @click="exitGuest">Cerrar sesión</button>
      </div>

      <!-- Sin sesión -->
      <section v-if="!authStore.isLoggedIn" class="panel welcome-panel">
        <p v-if="authStore.isLoading" class="muted">Cargando...</p>
        <template v-else>
          <h2>Ingresá para empezar</h2>
          <p class="welcome-copy">
            Visualizador Algoritmos y Estructuras es una app de asado. Entrá con tu cuenta (tiene que tener la app
            habilitada) o probala como invitado con un código.
          </p>
          <div class="welcome-actions">
            <button type="button" class="btn btn-primary" @click="showLogin = true">
              Ingresar con tu cuenta de asado
            </button>
            <button type="button" class="btn btn-guest" @click="showGuest = true">
              🎟️ Acceso Invitado
            </button>
            <button
              v-if="authStore.config.allow_registration"
              type="button"
              class="btn btn-secondary"
              @click="showRegister = true"
            >
              Crear cuenta
            </button>
          </div>
        </template>
      </section>

      <!-- Cuenta sin la app habilitada -->
      <section v-else-if="!enabled" class="panel welcome-panel">
        <h2>Tu cuenta todavía no tiene Visualizador Algoritmos y Estructuras</h2>
        <AppCodeForm label="Si tu materia te dio un código para esta app, ingresalo acá:" />
        <p class="welcome-copy">¿No tenés código? Consultá a tu docente o escribinos desde Soporte.</p>
      </section>

      <!-- Área de trabajo -->
      <div v-else class="workspace-grid">
        <WorkspacesSidebar
          :workspaces="workspaces"
          :active-id="activeId"
          :dirty="dirty"
          :loading="loadingList"
          :saving="saving"
          :busy="loadingList || saving"
          @create="createWorkspace"
          @select="openWorkspace"
          @save="saveCurrent"
          @rename="renameWorkspace"
          @remove="deleteWorkspace"
          @export="exportCurrent"
          @import="importWorkspace"
        />

        <main class="main-column">
          <div v-if="statusBanner" class="status-banner" :class="statusBanner.kind" role="status">
            <span>{{ statusBanner.text }}</span>
            <button type="button" class="banner-close" aria-label="Cerrar aviso" @click="statusBanner = null">✕</button>
          </div>

          <SortPanel
            v-if="isArray"
            :algorithm="config.algorithm"
            :early-exit="config.earlyExit"
            :order="config.order"
            :count="nodes.length"
            :values="nodes.map((n) => n.value)"
            :error="opError"
            @operate="handleOperation"
            @change-config="changeSortConfig"
          />
          <TreePanel
            v-else-if="isTree"
            :structure-type="structureType"
            :value-type="config.valueType"
            :replacement="config.replacement"
            :node-count="nodes.length"
            :error="opError"
            @operate="handleOperation"
            @change-structure="changeTreeStructure"
            @change-value-type="changeTreeValueType"
            @change-config="changeTreeConfig"
            @sample="loadSample"
          />
          <HeapPanel
            v-else-if="sceneKind === 'heap'"
            :kind="config.kind"
            :count="nodes.length"
            :error="opError"
            @operate="handleOperation"
            @change-kind="changeHeapKind"
            @sample="loadSample"
          />
          <TopKPanel
            v-else-if="sceneKind === 'topk'"
            :k="config.k"
            :order="config.order"
            :count="nodes.length"
            :error="opError"
            @operate="handleOperation"
            @change-config="changeTopKConfig"
          />
          <GraphPanel
            v-else-if="sceneKind === 'graph'"
            :directed="config.directed"
            :weighted="config.weighted"
            :view="config.view"
            :labels="nodes.map((n) => n.value)"
            :error="opError"
            @operate="handleOperation"
            @change-config="changeGraphConfig"
            @arrange="moveVertices(circlePositions(nodes))"
            @sample="loadSample"
          />
          <HashPanel
            v-else-if="sceneKind === 'hash'"
            :collision="config.collision"
            :threshold="config.threshold"
            :size="nodes.length"
            :resize-to="config.resizeTo"
            :count="countItems(nodes)"
            :error="opError"
            @operate="handleOperation"
            @change-config="changeHashConfig"
            @sample="loadSample"
          />
          <OperationsPanel
            v-else
            :structure-type="structureType"
            :value-type="config.valueType"
            :has-tail="config.hasTail"
            :node-count="nodes.length"
            :error="opError"
            @operate="handleOperation"
            @change-structure="changeStructure"
            @change-value-type="changeValueType"
            @toggle-tail="toggleTail"
            @sample="loadSample"
          />

          <StructureCanvas
            :kind="sceneKind"
            :step="currentStep"
            :structure-type="structureType"
            :has-tail="config.hasTail"
            :step-index="stepIndex"
            :total-steps="steps.length"
            :playing="playing"
            :speed="speed"
            :file-name="activeName"
            :empty-hint="emptyHint"
            :stats="stats"
            @seek="seekStep"
            @move-element="({ id, x, y }) => moveVertices({ [id]: { x, y } })"
            @toggle-play="togglePlay"
            @update:speed="speed = $event"
          />

          <HistoryPanel
            :history="history"
            :can-redo="redoStack.length > 0"
            :unit="UNITS[sceneKind] || 'nodos'"
            :count-of="(list) => countItems(list)"
            @undo="undo"
            @redo="redo"
            @replay-one="replayOne"
            @replay-all="replayAll"
          />
        </main>
      </div>
    </div>

    <LoginModal v-model="showLogin" />
    <RegisterModal v-model="showRegister" />
    <GuestModal
      v-model="showGuest"
      app="visualizador-ae"
      app-name="Visualizador Algoritmos y Estructuras"
    />
    <AboutModal v-model="showAbout" />
    <ConfirmDialog ref="dialog" />
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import PlatformHeader from '@/platform/components/PlatformHeader.vue';
import LoginModal from '@/platform/components/LoginModal.vue';
import RegisterModal from '@/platform/components/RegisterModal.vue';
import AboutModal from '@/platform/components/AboutModal.vue';
import GuestModal from '@/apps/ide/components/GuestModal.vue';
import ConfirmDialog from '@/shared/components/ConfirmDialog.vue';
import AppCodeForm from '@/shared/components/AppCodeForm.vue';
import { useAuthStore } from '@/shared/stores/auth';
import { usePreferencesStore } from '@/shared/stores/preferences';
import { useGuestStore } from '@/apps/ide/stores/guest';

import WorkspacesSidebar from '../components/WorkspacesSidebar.vue';
import OperationsPanel from '../components/OperationsPanel.vue';
import StructureCanvas from '../components/StructureCanvas.vue';
import SortPanel from '../components/SortPanel.vue';
import TreePanel from '../components/TreePanel.vue';
import HeapPanel from '../components/HeapPanel.vue';
import TopKPanel from '../components/TopKPanel.vue';
import GraphPanel from '../components/GraphPanel.vue';
import HashPanel from '../components/HashPanel.vue';
import HistoryPanel from '../components/HistoryPanel.vue';
import { visualizerApi } from '../utils/api';
import { loadGuestSnapshot, saveGuestSnapshot } from '../utils/guestStorage';
import {
  buildIdleStep,
  cloneNodes,
  createNodeId,
  parseNodeValue,
  runOperation
} from '../utils/linkedListEngine';
import {
  ARRAY_STRUCTURE,
  buildIdleArrayStep,
  normalizeSortConfig,
  runArrayOperation
} from '../utils/sortingEngine';
import {
  buildIdleTreeStep,
  isBalanced,
  isTreeStructure,
  normalizeTreeConfig,
  rebuildAsAvl,
  runTreeOperation,
  sampleTree
} from '../utils/treeEngine';
import {
  HEAP_STRUCTURE,
  TOPK_STRUCTURE,
  buildIdleHeapStep,
  buildIdleTopKStep,
  normalizeHeapConfig,
  normalizeTopKConfig,
  rebuildHeap,
  runHeapOperation,
  runTopKOperation,
  sampleHeap
} from '../utils/heapEngine';
import {
  GRAPH_STRUCTURE,
  buildIdleGraphStep,
  circlePositions,
  cloneGraph,
  convertGraph,
  edgeCount,
  normalizeGraphConfig,
  runGraphOperation,
  sampleGraph
} from '../utils/graphEngine';
import {
  HASH_STRUCTURE,
  buildIdleHashStep,
  cloneTable,
  normalizeHashConfig,
  rebuildTable,
  runHashOperation,
  sampleTable,
  tableKeys
} from '../utils/hashEngine';

const authStore = useAuthStore();
const prefs = usePreferencesStore();
const guestStore = useGuestStore();
const router = useRouter();

const dark = computed(() => prefs.theme !== 'light');
const enabled = computed(() => authStore.hasApp('visualizador-ae'));

const showLogin = ref(false);
const showRegister = ref(false);
const showGuest = ref(false);
const showAbout = ref(false);
// Confirmaciones y pedido del nombre al guardar (ver ConfirmDialog.vue).
const dialog = ref(null);

// Estado del archivo/sesión activo
const workspaces = ref([]);
const activeId = ref(null);
const activeName = ref('Lista sin título');
const structureType = ref('singly_linked');
const config = ref({ valueType: 'int', hasTail: true });
const nodes = ref([]);
const history = ref([]);
const redoStack = ref([]);
const dirty = ref(false);

const loadingList = ref(false);
const saving = ref(false);
const opError = ref('');
const statusBanner = ref(null);

// Qué se está viendo según el tipo de archivo: define el panel, el dibujo y el
// motor de las operaciones.
const SUBTITLES = {
  list: 'Listas enlazadas', array: 'Ordenamiento', tree: 'Árboles', heap: 'Heap', topk: 'Top-k', graph: 'Grafos',
  hash: 'Tablas hash'
};
const UNITS = { array: 'elementos', heap: 'claves', topk: 'claves', graph: 'vértices', hash: 'claves' };
const EMPTY_HINTS = {
  array: 'Arreglo vacío. Agregá valores o generá un arreglo desde el panel.',
  tree: 'Árbol vacío. Insertá un valor para crear la raíz.',
  heap: 'Heap vacío. Insertá una clave para empezar.',
  topk: 'Entrada vacía. Agregá claves o generá una entrada al azar desde el panel.',
  graph: 'Grafo vacío. Agregá vértices desde el panel.'
};
const sceneKind = computed(() => {
  if (structureType.value === ARRAY_STRUCTURE) return 'array';
  if (structureType.value === HEAP_STRUCTURE) return 'heap';
  if (structureType.value === TOPK_STRUCTURE) return 'topk';
  if (structureType.value === GRAPH_STRUCTURE) return 'graph';
  if (structureType.value === HASH_STRUCTURE) return 'hash';
  return isTreeStructure(structureType.value) ? 'tree' : 'list';
});
const isArray = computed(() => sceneKind.value === 'array');
const isTree = computed(() => sceneKind.value === 'tree');

// Copia de los nodos del archivo abierto. Los vértices de un grafo tienen
// además su posición y su lista de adyacencia; en una tabla hash son sus casillas.
function cloneState(list) {
  if (sceneKind.value === 'hash') return cloneTable(list);
  return sceneKind.value === 'graph' ? cloneGraph(list) : cloneNodes(list);
}
// Elementos de un estado: en una tabla hash, sus claves y no sus casillas.
function countItems(list, type = structureType.value) {
  return (type === HASH_STRUCTURE ? tableKeys(list) : list || []).length;
}
// Sin valor, el visor muestra el texto de las listas.
const emptyHint = computed(() => EMPTY_HINTS[sceneKind.value]);

function normalizeConfig(type, cfg) {
  if (type === ARRAY_STRUCTURE) return normalizeSortConfig(cfg);
  if (isTreeStructure(type)) return normalizeTreeConfig(cfg);
  if (type === HEAP_STRUCTURE) return normalizeHeapConfig(cfg);
  if (type === TOPK_STRUCTURE) return normalizeTopKConfig(cfg);
  if (type === GRAPH_STRUCTURE) return normalizeGraphConfig(cfg);
  if (type === HASH_STRUCTURE) return normalizeHashConfig(cfg);
  return { valueType: cfg?.valueType === 'text' ? 'text' : 'int', hasTail: Boolean(cfg?.hasTail) };
}

// Paso quieto con el estado actual, según el tipo de archivo.
function idleStep(list = nodes.value) {
  if (isArray.value) return buildIdleArrayStep(list);
  if (isTree.value) return buildIdleTreeStep(list, structureType.value);
  if (sceneKind.value === 'heap') return buildIdleHeapStep(list, config.value);
  if (sceneKind.value === 'topk') return buildIdleTopKStep(list, config.value);
  if (sceneKind.value === 'graph') return buildIdleGraphStep(list, config.value);
  if (sceneKind.value === 'hash') return buildIdleHashStep(list, config.value);
  return buildIdleStep(list, structureType.value, config.value);
}

// Motor de animación
const steps = ref([buildIdleStep([], 'singly_linked', { valueType: 'int', hasTail: true })]);
const stepIndex = ref(0);
const playing = ref(false);
const speed = ref(1);
let animTimer = null;

const currentStep = computed(() => steps.value[stepIndex.value] || idleStep());

// Contadores del ordenamiento en curso, o los datos que trae el paso
// (salida de un recorrido, estado del heap), sobre el visor.
const stats = computed(() => {
  const step = currentStep.value;
  if (step?.stats) return step.stats;
  if (!isArray.value || !step?.algorithm || !step.counters) return [];
  const out = [{ label: 'Comparaciones', value: step.counters.comparisons }];
  if (step.algorithm === 'insertion') out.push({ label: 'Desplazamientos', value: step.counters.shifts });
  else out.push({ label: 'Intercambios', value: step.counters.swaps });
  if (step.vars && 'intercambio' in step.vars) {
    out.push({ label: 'intercambio', value: step.vars.intercambio ? 'true' : 'false' });
  }
  return out;
});

function setBanner(text, kind = 'info') {
  statusBanner.value = { text, kind };
}

function stopPlayback() {
  playing.value = false;
  if (animTimer) {
    clearTimeout(animTimer);
    animTimer = null;
  }
}

function scheduleNextFrame() {
  if (!playing.value) return;
  if (stepIndex.value >= steps.value.length - 1) {
    playing.value = false;
    return;
  }
  // Cada paso dura 900 ms a 1x: la mitad es la transición del visor y el
  // resto deja leer el mensaje. A 0.25x, 3,6 s.
  const delay = Math.max(180, Math.round(900 / speed.value));
  animTimer = setTimeout(() => {
    stepIndex.value += 1;
    scheduleNextFrame();
  }, delay);
}

function playSequence(newSteps) {
  stopPlayback();
  steps.value = newSteps.length ? newSteps : [idleStep()];
  stepIndex.value = 0;
  if (steps.value.length > 1) {
    playing.value = true;
    scheduleNextFrame();
  }
}

function seekStep(idx) {
  stopPlayback();
  stepIndex.value = Math.max(0, Math.min(idx, steps.value.length - 1));
}

function togglePlay() {
  if (playing.value) {
    stopPlayback();
    return;
  }
  if (stepIndex.value >= steps.value.length - 1) {
    stepIndex.value = 0;
  }
  playing.value = true;
  scheduleNextFrame();
}

function resetIdleView() {
  stopPlayback();
  steps.value = [idleStep()];
  stepIndex.value = 0;
}

function syncGuestBackup() {
  if (!authStore.isGuest || !guestStore.guestCode) return;
  const cached = workspaces.value.map((w) => {
    if (w.id === activeId.value) {
      return {
        name: activeName.value,
        structure_type: structureType.value,
        config: { ...config.value },
        state: { nodes: cloneState(nodes.value) },
        history: history.value
      };
    }
    return w._full || w;
  });
  if (!activeId.value && (nodes.value.length || history.value.length)) {
    cached.unshift({
      name: activeName.value,
      structure_type: structureType.value,
      config: { ...config.value },
      state: { nodes: cloneState(nodes.value) },
      history: history.value
    });
  }
  saveGuestSnapshot(guestStore.guestCode, cached);
}

function applyWorkspaceDetail(ws) {
  activeId.value = ws.id;
  activeName.value = ws.name;
  structureType.value = ws.structure_type;
  config.value = normalizeConfig(ws.structure_type, ws.config);
  nodes.value = cloneState(ws.state?.nodes || []);
  history.value = Array.isArray(ws.history) ? ws.history : [];
  redoStack.value = [];
  dirty.value = false;
  opError.value = '';
  resetIdleView();
}

function resetLocalSession() {
  stopPlayback();
  workspaces.value = [];
  activeId.value = null;
  activeName.value = 'Lista sin título';
  structureType.value = 'singly_linked';
  config.value = { valueType: 'int', hasTail: true };
  nodes.value = [];
  history.value = [];
  redoStack.value = [];
  dirty.value = false;
  opError.value = '';
  statusBanner.value = null;
  resetIdleView();
}

async function fetchWorkspaces() {
  if (!authStore.isLoggedIn || !enabled.value) return;
  loadingList.value = true;
  try {
    let list = (await visualizerApi.get('/api/workspaces')).workspaces || [];
    if (!list.length && authStore.isGuest && guestStore.guestCode) {
      const backup = loadGuestSnapshot(guestStore.guestCode);
      if (backup.length) {
        const res = await visualizerApi.post('/api/workspaces/restore', { workspaces: backup });
        list = res.workspaces || [];
        if (res.restored > 0) {
          setBanner(`Se restauraron ${res.restored} archivo(s) de tu sesión previa en este navegador.`);
        }
      }
    }
    workspaces.value = list;
    if (list.length && !activeId.value) {
      await openWorkspace(list[0].id);
    }
  } catch (err) {
    setBanner(err.message || 'No se pudieron cargar los archivos.', 'error');
  } finally {
    loadingList.value = false;
  }
}

// Antes de dejar el archivo abierto: si tiene cambios sin guardar, se pueden
// guardar o descartar. Devuelve false si se cancela o no se pudieron guardar.
async function leaveCurrent() {
  if (!dirty.value) return true;
  const res = await dialog.value.ask({
    title: 'Cambios sin guardar',
    message: `"${activeName.value}" tiene cambios sin guardar. Si continuás sin guardarlos, se pierden.`,
    confirmText: 'Guardar y continuar',
    altText: 'Descartar cambios'
  });
  if (!res) return false;
  if (res === 'alt') return true;
  await saveCurrent();
  return !dirty.value;
}

async function openWorkspace(id) {
  if (activeId.value !== id && !(await leaveCurrent())) return;
  try {
    const data = await visualizerApi.get(`/api/workspaces/${id}`);
    applyWorkspaceDetail(data.workspace);
    const idx = workspaces.value.findIndex((w) => w.id === id);
    if (idx !== -1) workspaces.value[idx]._full = data.workspace;
  } catch (err) {
    setBanner(err.message || 'No se pudo abrir el archivo.', 'error');
  }
}

function buildPayload(nameOverride) {
  return {
    name: (nameOverride || activeName.value || 'Lista sin título').trim(),
    structure_type: structureType.value,
    config: { ...config.value },
    state: { nodes: cloneState(nodes.value) },
    history: history.value
  };
}

function consumeGuestSaveSuccess() {
  if (authStore.isGuest && guestStore.remainingExecutions > 0) {
    guestStore.remainingExecutions -= 1;
  }
}

async function createWorkspace({ name, structure_type, config: cfg }) {
  if (!(await leaveCurrent())) return;
  saving.value = true;
  opError.value = '';
  try {
    const data = await visualizerApi.post('/api/workspaces', {
      name,
      structure_type,
      config: cfg,
      state: { nodes: [] },
      history: []
    });
    consumeGuestSaveSuccess();
    const created = data.workspace;
    workspaces.value.unshift({
      id: created.id,
      name: created.name,
      structure_type: created.structure_type,
      config: created.config,
      node_count: 0,
      op_count: 0,
      created_at: created.created_at,
      updated_at: created.updated_at,
      _full: created
    });
    applyWorkspaceDetail(created);
    syncGuestBackup();
    setBanner(`Archivo "${created.name}" creado.`);
  } catch (err) {
    if (err.data?.guest_limit) guestStore.remainingExecutions = 0;
    setBanner(err.message || 'No se pudo crear el archivo.', 'error');
  } finally {
    saving.value = false;
  }
}

async function saveCurrent() {
  if (!authStore.isLoggedIn || !enabled.value || saving.value) return;
  let targetName = activeName.value;
  if (!activeId.value) {
    const prompted = await dialog.value.ask({
      title: 'Guardar archivo', message: 'Nombre para guardar este archivo:', confirmText: 'Guardar', input: activeName.value || 'Mi lista'
    });
    if (!prompted) return;
    targetName = prompted.slice(0, 120);
  }
  saving.value = true;
  try {
    let saved;
    if (activeId.value) {
      const data = await visualizerApi.put(`/api/workspaces/${activeId.value}`, buildPayload(targetName));
      saved = data.workspace;
    } else {
      const data = await visualizerApi.post('/api/workspaces', buildPayload(targetName));
      saved = data.workspace;
    }
    consumeGuestSaveSuccess();
    const summary = {
      id: saved.id,
      name: saved.name,
      structure_type: saved.structure_type,
      config: saved.config,
      node_count: countItems(saved.state?.nodes, saved.structure_type),
      op_count: saved.history?.length || 0,
      created_at: saved.created_at,
      updated_at: saved.updated_at,
      _full: saved
    };
    const idx = workspaces.value.findIndex((w) => w.id === saved.id);
    if (idx === -1) workspaces.value.unshift(summary);
    else workspaces.value.splice(idx, 1, summary);
    activeId.value = saved.id;
    activeName.value = saved.name;
    dirty.value = false;
    syncGuestBackup();
    setBanner(`Guardado "${saved.name}".`);
  } catch (err) {
    if (err.data?.guest_limit) guestStore.remainingExecutions = 0;
    setBanner(err.message || 'No se pudo guardar el archivo.', 'error');
  } finally {
    saving.value = false;
  }
}

async function renameWorkspace({ id, name }) {
  try {
    let detail;
    if (id === activeId.value) {
      detail = buildPayload(name);
    } else {
      const existing = await visualizerApi.get(`/api/workspaces/${id}`);
      detail = { ...existing.workspace, name };
    }
    const data = await visualizerApi.put(`/api/workspaces/${id}`, detail);
    consumeGuestSaveSuccess();
    const saved = data.workspace;
    const idx = workspaces.value.findIndex((w) => w.id === id);
    if (idx !== -1) {
      workspaces.value[idx].name = saved.name;
      workspaces.value[idx].updated_at = saved.updated_at;
      workspaces.value[idx]._full = saved;
    }
    if (id === activeId.value) activeName.value = saved.name;
    syncGuestBackup();
  } catch (err) {
    if (err.data?.guest_limit) guestStore.remainingExecutions = 0;
    setBanner(err.message || 'No se pudo renombrar el archivo.', 'error');
  }
}

async function deleteWorkspace(ws) {
  const ok = await dialog.value.ask({
    title: 'Eliminar archivo',
    message: `¿Querés eliminar "${ws.name}"? No se puede deshacer.`,
    confirmText: 'Eliminar',
    danger: true
  });
  if (!ok) return;
  try {
    await visualizerApi.delete(`/api/workspaces/${ws.id}`);
    workspaces.value = workspaces.value.filter((w) => w.id !== ws.id);
    if (activeId.value === ws.id) {
      activeId.value = null;
      // Los cambios sin guardar eran del archivo eliminado.
      dirty.value = false;
      if (workspaces.value.length) {
        await openWorkspace(workspaces.value[0].id);
      } else {
        nodes.value = [];
        history.value = [];
        redoStack.value = [];
        resetIdleView();
      }
    }
    syncGuestBackup();
  } catch (err) {
    setBanner(err.message || 'No se pudo eliminar el archivo.', 'error');
  }
}

function exportCurrent() {
  const payload = buildPayload();
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${payload.name.replace(/[^\w.-]+/g, '_') || 'lista'}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

async function importWorkspace(parsed) {
  if (!parsed || typeof parsed !== 'object') {
    setBanner('El archivo JSON seleccionado no es válido.', 'error');
    return;
  }
  if (!(await leaveCurrent())) return;
  try {
    const data = await visualizerApi.post('/api/workspaces', {
      name: String(parsed.name || 'Importado').slice(0, 120),
      structure_type: parsed.structure_type || 'singly_linked',
      config: parsed.config || { valueType: 'int', hasTail: true },
      state: parsed.state || { nodes: [] },
      history: Array.isArray(parsed.history) ? parsed.history : []
    });
    consumeGuestSaveSuccess();
    const created = data.workspace;
    workspaces.value.unshift({
      id: created.id,
      name: created.name,
      structure_type: created.structure_type,
      config: created.config,
      node_count: countItems(created.state?.nodes, created.structure_type),
      op_count: created.history?.length || 0,
      created_at: created.created_at,
      updated_at: created.updated_at,
      _full: created
    });
    applyWorkspaceDetail(created);
    syncGuestBackup();
    setBanner(`Archivo "${created.name}" importado.`);
  } catch (err) {
    if (err.data?.guest_limit) guestStore.remainingExecutions = 0;
    setBanner(err.message || 'No se pudo importar el archivo.', 'error');
  }
}

// Ejecuta la operación con el motor del tipo de archivo abierto.
const ENGINES = {
  list: runOperation, array: runArrayOperation, tree: runTreeOperation, heap: runHeapOperation, topk: runTopKOperation,
  graph: runGraphOperation, hash: runHashOperation
};

function execute(list, op, params) {
  return ENGINES[sceneKind.value]({
    nodes: list, structureType: structureType.value, config: config.value, op, params
  });
}

function handleOperation({ op, ...input }) {
  opError.value = '';
  const before = cloneState(nodes.value);
  let params = input;
  if (op === 'sort') {
    params = { algorithm: config.value.algorithm, earlyExit: config.value.earlyExit, order: config.value.order };
  }
  const res = execute(before, op, params);
  if (!res.ok) {
    opError.value = res.error;
    return;
  }
  if (res.mutates) {
    // El tamaño elegido vale para una redimensión: después se vuelve a sugerir.
    if (sceneKind.value === 'hash' && res.nodes.length !== nodes.value.length) {
      config.value = { ...config.value, resizeTo: null };
    }
    nodes.value = cloneState(res.nodes);
    history.value = [
      ...history.value,
      {
        id: createNodeId(),
        op,
        label: res.label,
        params: res.params || {},
        before,
        after: cloneState(res.nodes),
        ts: Date.now()
      }
    ];
    redoStack.value = [];
    dirty.value = true;
    syncGuestBackup();
  }
  playSequence(res.steps);
}

function changeSortConfig(patch) {
  config.value = normalizeSortConfig({ ...config.value, ...patch });
  dirty.value = true;
  opError.value = '';
  syncGuestBackup();
}

function confirmChange(title, message, confirmText = 'Cambiar') {
  return dialog.value.ask({ title, message, confirmText });
}

// Pasar de min-heap a max-heap reordena las claves, y las operaciones del
// historial dejan de valer.
async function changeHeapKind(kind) {
  if (config.value.kind === kind) return;
  if (nodes.value.length > 1 || history.value.length || redoStack.value.length) {
    const ok = await confirmChange(
      'Cambiar el tipo de heap',
      'Al cambiar entre min-heap y max-heap las claves se reordenan y se borra el historial de operaciones. ¿Querés cambiarlo?'
    );
    if (!ok) return;
  }
  nodes.value = rebuildHeap(nodes.value, kind);
  history.value = [];
  redoStack.value = [];
  config.value = normalizeHeapConfig({ kind });
  dirty.value = true;
  opError.value = '';
  syncGuestBackup();
  resetIdleView();
}

// Cambiar la dirección o los pesos convierte el grafo; el historial es de
// operaciones del tipo anterior y empieza de nuevo.
async function changeGraphConfig(patch) {
  const next = normalizeGraphConfig({ ...config.value, ...patch });
  const { directed, weighted } = config.value;
  const converts = next.directed !== directed || next.weighted !== weighted;
  if (!converts && next.view === config.value.view) return;
  if (converts) {
    const hasEdges = edgeCount(nodes.value, directed) > 0;
    const losses = [];
    if (history.value.length || redoStack.value.length) losses.push('se borra el historial de operaciones');
    if (hasEdges && directed && !next.directed) losses.push('cada arista pasa a valer en los dos sentidos');
    if (hasEdges && weighted && !next.weighted) losses.push('se pierden los pesos');
    if (losses.length && !(await confirmChange('Cambiar el tipo de grafo', `Al cambiar el tipo de grafo ${losses.join(' y ')}. ¿Querés cambiarlo?`))) return;
    nodes.value = convertGraph(nodes.value, next);
    history.value = [];
    redoStack.value = [];
  }
  config.value = next;
  dirty.value = true;
  opError.value = '';
  syncGuestBackup();
  resetIdleView();
}

// Cambiar cómo se resuelven las colisiones vuelve a ubicar las claves y el
// historial empieza de nuevo. El umbral y el tamaño valen desde la próxima inserción.
async function changeHashConfig(patch) {
  const changes = patch.collision && patch.collision !== config.value.collision;
  if (patch.collision && !changes) return;
  if (changes) {
    if (countItems(nodes.value) || history.value.length || redoStack.value.length) {
      const ok = await confirmChange(
        'Cambiar la resolución de colisiones',
        'Al cambiar la resolución de colisiones las claves se vuelven a ubicar y se borra el historial de operaciones. ¿Querés cambiarla?'
      );
      if (!ok) return;
    }
    // Cada método empieza con su umbral.
    config.value = normalizeHashConfig(patch);
    nodes.value = rebuildTable(nodes.value, config.value);
    history.value = [];
    redoStack.value = [];
  } else {
    config.value = normalizeHashConfig({ ...config.value, ...patch });
  }
  dirty.value = true;
  opError.value = '';
  syncGuestBackup();
  resetIdleView();
}

// Mueve vértices en el dibujo: { id: { x, y } }. La posición no es una
// operación del grafo: se cambia también en el historial y en los pasos en
// pantalla, para que deshacer o reproducir no los devuelva a su lugar anterior.
function moveVertices(positions) {
  const move = (list) => (list || []).map((n) => (positions[n.id] ? { ...n, ...positions[n.id] } : n));
  const moveEntry = (entry) => ({ ...entry, before: move(entry.before), after: move(entry.after) });
  nodes.value = move(nodes.value);
  history.value = history.value.map(moveEntry);
  redoStack.value = redoStack.value.map(moveEntry);
  steps.value = steps.value.map((step) => ({ ...step, nodes: move(step.nodes) }));
  dirty.value = true;
  syncGuestBackup();
}

function changeTopKConfig(patch) {
  config.value = normalizeTopKConfig({ ...config.value, ...patch });
  dirty.value = true;
  opError.value = '';
  syncGuestBackup();
  resetIdleView();
}

function changeTreeConfig(patch) {
  config.value = normalizeTreeConfig({ ...config.value, ...patch });
  dirty.value = true;
  opError.value = '';
  syncGuestBackup();
}

// Las operaciones del historial dependen del tipo de árbol (en un AVL
// incluyen rotaciones): al cambiarlo se conservan los nodos y el historial
// empieza de nuevo.
async function changeTreeStructure(nextType) {
  if (structureType.value === nextType) return;
  const rebuild = nextType === 'avl' && !isBalanced(nodes.value);
  if (rebuild || history.value.length || redoStack.value.length) {
    const ok = await confirmChange(
      'Cambiar el tipo de árbol',
      `Al cambiar el tipo de árbol se borra el historial de operaciones${
        rebuild ? ' y los nodos se reordenan para que quede balanceado' : ''
      }. ¿Querés cambiarlo?`
    );
    if (!ok) return;
  }
  if (rebuild) nodes.value = rebuildAsAvl(nodes.value);
  history.value = [];
  redoStack.value = [];
  opError.value = '';
  changeStructure(nextType);
}

// Enteros y textos se ordenan distinto ("10" va antes que "9"), así que la
// forma del árbol no se puede conservar.
async function changeTreeValueType(nextValueType) {
  if (config.value.valueType === nextValueType) return;
  if (nodes.value.length || history.value.length || redoStack.value.length) {
    const ok = await confirmChange(
      'Cambiar el tipo de dato',
      'Los enteros y los textos se ordenan distinto: para cambiar el tipo de dato hay que vaciar el árbol y su historial. ¿Querés hacerlo?'
    );
    if (!ok) return;
  }
  nodes.value = [];
  history.value = [];
  redoStack.value = [];
  changeTreeConfig({ valueType: nextValueType });
  resetIdleView();
}

function changeStructure(nextType) {
  if (structureType.value === nextType) return;
  structureType.value = nextType;
  dirty.value = true;
  syncGuestBackup();
  resetIdleView();
}

function convertSnapshot(snapshot, nextValueType) {
  const list = Array.isArray(snapshot) ? snapshot : [];
  const out = [];
  for (const n of list) {
    const parsed = parseNodeValue(n.value, nextValueType);
    if (!parsed.ok) return null;
    out.push({ id: n.id, value: parsed.value });
  }
  return out;
}

function convertHistoryEntries(entries, nextValueType) {
  const out = [];
  for (const entry of entries || []) {
    const before = convertSnapshot(entry.before || [], nextValueType);
    const after = convertSnapshot(entry.after || [], nextValueType);
    if (!before || !after) continue;
    const params = { ...(entry.params || {}) };
    if (params.value !== undefined) {
      const parsed = parseNodeValue(params.value, nextValueType);
      if (!parsed.ok) continue;
      params.value = parsed.value;
    }
    out.push({ ...entry, params, before, after });
  }
  return out;
}

async function changeValueType(nextValueType) {
  if (config.value.valueType === nextValueType) return;
  if (nodes.value.length) {
    const converted = convertSnapshot(nodes.value, nextValueType);
    if (!converted) {
      const ok = await confirmChange(
        'Cambiar el tipo de dato',
        'Hay nodos incompatibles con el nuevo tipo de dato. ¿Querés vaciar la lista para cambiar el tipo?'
      );
      if (!ok) return;
      nodes.value = [];
      history.value = [];
      redoStack.value = [];
    } else {
      nodes.value = converted;
      history.value = convertHistoryEntries(history.value, nextValueType);
      redoStack.value = convertHistoryEntries(redoStack.value, nextValueType);
    }
  } else {
    history.value = convertHistoryEntries(history.value, nextValueType);
    redoStack.value = convertHistoryEntries(redoStack.value, nextValueType);
  }
  config.value = { ...config.value, valueType: nextValueType };
  dirty.value = true;
  opError.value = '';
  syncGuestBackup();
  resetIdleView();
}

function toggleTail() {
  config.value = { ...config.value, hasTail: !config.value.hasTail };
  dirty.value = true;
  syncGuestBackup();
  resetIdleView();
}

function loadSample() {
  opError.value = '';
  const listValues = config.value.valueType === 'text' ? ['nodoA', 'nodoB', 'nodoC', 'nodoD'] : [10, 25, 42, 7];
  const before = cloneState(nodes.value);
  let sampleNodes;
  if (isTree.value) sampleNodes = sampleTree(config.value.valueType);
  else if (sceneKind.value === 'heap') sampleNodes = sampleHeap(config.value.kind);
  else if (sceneKind.value === 'graph') sampleNodes = sampleGraph(config.value);
  else if (sceneKind.value === 'hash') sampleNodes = sampleTable(config.value);
  else sampleNodes = listValues.map((v) => ({ id: createNodeId(), value: v }));
  const values = (sceneKind.value === 'hash' ? tableKeys(sampleNodes) : sampleNodes).map((n) => n.value);
  nodes.value = sampleNodes;
  history.value = [
    ...history.value,
    {
      id: createNodeId(),
      op: 'sample',
      label: `Cargar ejemplo (${values.join(', ')})`,
      params: {},
      before,
      after: cloneState(sampleNodes),
      ts: Date.now()
    }
  ];
  redoStack.value = [];
  dirty.value = true;
  syncGuestBackup();
  resetIdleView();
}

function undo() {
  if (!history.value.length) return;
  const last = history.value[history.value.length - 1];
  history.value = history.value.slice(0, -1);
  redoStack.value = [...redoStack.value, last];
  nodes.value = cloneState(last.before || []);
  dirty.value = true;
  syncGuestBackup();
  resetIdleView();
}

function redo() {
  if (!redoStack.value.length) return;
  const next = redoStack.value[redoStack.value.length - 1];
  redoStack.value = redoStack.value.slice(0, -1);
  history.value = [...history.value, next];
  nodes.value = cloneState(next.after || []);
  dirty.value = true;
  syncGuestBackup();
  resetIdleView();
}

// Pasos para volver a animar una entrada del historial.
function replaySteps(entry) {
  // La edición de un arreglo (o de la entrada de top-k) y los ejemplos no se
  // repiten: se muestra cómo quedó.
  const editsArray = (isArray.value && entry.op !== 'sort') || sceneKind.value === 'topk';
  if (editsArray || entry.op === 'sample') return [idleStep(entry.after || [])];
  const res = execute(entry.before || [], entry.op, entry.params || {});
  return res.ok && res.steps ? res.steps : [];
}

function replayOne(idx) {
  const entry = history.value[idx];
  if (!entry) return;
  const list = replaySteps(entry);
  if (list.length) playSequence(list);
}

function replayAll() {
  if (!history.value.length) return;
  const allSteps = history.value.flatMap((entry) => replaySteps(entry));
  if (allSteps.length) playSequence(allSteps);
}

async function exitGuest() {
  await authStore.logout();
  router.push('/');
}

function onKeyDown(event) {
  if (dialog.value?.isOpen()) return;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault();
    saveCurrent();
    return;
  }
  const tag = event.target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !event.shiftKey) {
    event.preventDefault();
    undo();
  }
}

watch(
  [() => authStore.accountKey, enabled],
  ([key, isEnabled], [prevKey]) => {
    if (!key || (prevKey && key !== prevKey)) {
      resetLocalSession();
    }
    if (key && isEnabled) {
      fetchWorkspaces();
    }
  },
  { immediate: true }
);

onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
});

onBeforeUnmount(() => {
  stopPlayback();
  window.removeEventListener('keydown', onKeyDown);
});
</script>

<style scoped>
.vis-page {
  display: flex;
  flex-direction: column;
  height: 100vh;
  overflow: hidden;
  background-color: var(--bg-dark);
  color: var(--text-main);
}

.vis-shell {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 12px 16px;
  gap: 10px;
  overflow: hidden;
}

.guest-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 14px;
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid var(--border-color);
  background-color: var(--bg-darker);
  font-size: 13px;
}

.guest-strip-note {
  color: var(--text-muted);
  margin-left: auto;
}

.welcome-panel {
  max-width: 620px;
  margin: 36px auto;
  padding: 26px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.welcome-copy {
  color: var(--text-muted);
  font-size: 14px;
  line-height: 1.55;
}

.welcome-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.panel {
  background-color: var(--bg-darker);
  border: 1px solid var(--border-color);
  border-radius: 10px;
}

.workspace-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 270px 1fr;
  gap: 12px;
  overflow: hidden;
}

.main-column {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.status-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 12px;
  border-radius: 7px;
  font-size: 13px;
  border: 1px solid var(--border-color);
  background-color: var(--bg-panel);
}

.status-banner.error {
  border-color: var(--danger);
  background-color: rgba(239, 68, 68, 0.14);
}

.banner-close {
  background: none;
  border: none;
  color: inherit;
  cursor: pointer;
}

.btn-xs {
  padding: 4px 8px;
  font-size: 12px;
}

.muted {
  color: var(--text-muted);
}

@media (max-width: 900px) {
  .workspace-grid {
    grid-template-columns: 1fr;
    grid-template-rows: 220px 1fr;
  }
}
</style>
