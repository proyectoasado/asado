<template>
  <section class="panel canvas-panel" :aria-label="PANEL_LABELS[kind] || PANEL_LABELS.list">
    <!-- Herramientas del visor: zoom y descarga. El dibujo no se edita (las
         operaciones se hacen desde el panel); un clic solo cambia qué
         elemento está destacado, en la vista y en la imagen descargada. -->
    <div class="view-toolbar">
      <div class="zoom-controls" role="group" aria-label="Zoom">
        <button type="button" class="btn btn-secondary btn-xs" title="Alejar (−)" aria-label="Alejar" @click="zoomBy(1 / ZOOM_STEP)">
          −
        </button>
        <span class="zoom-value" aria-live="polite">{{ Math.round(scale * 100) }}%</span>
        <button type="button" class="btn btn-secondary btn-xs" title="Acercar (+)" aria-label="Acercar" @click="zoomBy(ZOOM_STEP)">
          +
        </button>
        <button
          type="button"
          class="btn btn-secondary btn-xs"
          :class="{ 'is-on': autoFit }"
          title="Ajustar el dibujo a la vista (0)"
          @click="fitView"
        >
          Ajustar
        </button>
      </div>
      <span class="view-hint">{{ hint }}</span>
      <div class="export-controls" role="group" aria-label="Descargar imagen">
        <label class="export-colors">
          Colores
          <select v-model="exportColors" class="speed-select" title="Colores de la imagen descargada">
            <option value="auto">Tema actual</option>
            <option value="light">Claros</option>
            <option value="dark">Oscuros</option>
          </select>
        </label>
        <button type="button" class="btn btn-secondary btn-xs" title="Descargar como PNG con fondo transparente" @click="downloadPng">
          ⬇ PNG
        </button>
        <button type="button" class="btn btn-secondary btn-xs" title="Descargar como SVG con fondo transparente" @click="downloadSvg">
          ⬇ SVG
        </button>
      </div>
    </div>

    <!-- Contadores y variables del algoritmo (ordenamiento). -->
    <div v-if="stats.length" class="stats-strip" aria-live="polite">
      <span v-for="s in stats" :key="s.label" class="stat" :class="{ alert: s.alert }">
        {{ s.label }}: <strong>{{ s.value }}</strong>
      </span>
    </div>

    <div ref="stageEl" class="canvas-stage" :class="{ dragging, 'over-element': overElement }">
      <canvas
        ref="canvasEl"
        class="list-canvas"
        role="img"
        tabindex="0"
        :aria-label="scene.description"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="endDrag"
        @pointerleave="overElement = false"
        @keydown="onKeyDown"
      />
      <p v-if="!nodes.length && !step.floatingNode && !step.lifted" class="empty-hint">
        {{ emptyHint }}
      </p>
    </div>

    <!-- Barra de mensaje + controles de reproducción -->
    <div class="playback-bar">
      <div class="step-message" role="status">{{ selectionText || step.message }}</div>
      <div v-if="totalSteps > 1" class="playback-controls">
        <button type="button" class="btn btn-secondary btn-xs" title="Inicio" :disabled="stepIndex === 0" @click="$emit('seek', 0)">
          ⏮
        </button>
        <button type="button" class="btn btn-secondary btn-xs" title="Paso anterior" :disabled="stepIndex === 0" @click="$emit('seek', stepIndex - 1)">
          ◀
        </button>
        <button type="button" class="btn btn-primary btn-xs" @click="$emit('toggle-play')">
          {{ playing ? '⏸ Pausar' : '▶ Reproducir' }}
        </button>
        <button type="button" class="btn btn-secondary btn-xs" title="Paso siguiente" :disabled="stepIndex >= totalSteps - 1" @click="$emit('seek', stepIndex + 1)">
          ▶
        </button>
        <button type="button" class="btn btn-secondary btn-xs" title="Ir al final" :disabled="stepIndex >= totalSteps - 1" @click="$emit('seek', totalSteps - 1)">
          ⏭
        </button>
        <span class="step-counter">Paso {{ stepIndex + 1 }} / {{ totalSteps }}</span>
        <select
          :value="speed"
          aria-label="Velocidad de animación"
          class="speed-select"
          @change="$emit('update:speed', Number($event.target.value))"
        >
          <option :value="0.25">0.25x</option>
          <option :value="0.5">0.5x</option>
          <option :value="1">1x</option>
          <option :value="1.5">1.5x</option>
          <option :value="2">2x</option>
        </select>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { usePreferencesStore } from '@/shared/stores/preferences';
import {
  contentBounds,
  drawScene,
  easeInOut,
  layoutStep,
  lerpLayout,
  makePalette,
  renderFrame,
  sceneToSvg,
  themePalette
} from '../utils/listScene';
import { layoutArrayStep, renderArrayFrame } from '../utils/arrayScene';
import { elementAt, withSelection } from '../utils/selection';
import { clampPosition, vertexInfo } from '../utils/graphEngine';
import { VERTEX_R, layoutGraphStep, renderGraphFrame, selectVertex, vertexAt } from '../utils/graphScene';
import { keyInfo } from '../utils/hashEngine';
import { layoutHashStep, renderHashFrame, selectKey } from '../utils/hashScene';
import { layoutHeapStep, renderHeapFrame } from '../utils/heapScene';
import { layoutTreeStep, renderTreeFrame } from '../utils/treeScene';

const PANEL_LABELS = {
  list: 'Visualización de la lista',
  array: 'Visualización del arreglo',
  tree: 'Visualización del árbol',
  heap: 'Visualización del heap',
  topk: 'Visualización de top-k',
  graph: 'Visualización del grafo',
  hash: 'Visualización de la tabla hash'
};

const props = defineProps({
  // 'list' (listas enlazadas), 'array' (ordenamiento), 'tree' (árboles),
  // 'heap', 'topk', 'graph' o 'hash'.
  kind: { type: String, default: 'list' },
  step: { type: Object, required: true },
  structureType: { type: String, default: '' },
  hasTail: { type: Boolean, default: false },
  stepIndex: { type: Number, default: 0 },
  totalSteps: { type: Number, default: 1 },
  playing: { type: Boolean, default: false },
  speed: { type: Number, default: 1 },
  // Nombre del archivo abierto, para el nombre de la imagen descargada.
  fileName: { type: String, default: 'lista' },
  // Texto cuando no hay elementos.
  emptyHint: { type: String, default: 'Lista vacía sin centinela. Insertá un valor para crear el primer nodo.' },
  // [{ label, value, alert }] que se muestran sobre el dibujo (no se descargan).
  stats: { type: Array, default: () => [] }
});

// move-element: { id, x, y } al soltar un elemento arrastrado (vértices).
const emit = defineEmits(['seek', 'toggle-play', 'update:speed', 'move-element']);

const prefs = usePreferencesStore();

const ZOOM_STEP = 1.2;
const MIN_SCALE = 0.2;
const MAX_SCALE = 4;
// Escala máxima al ajustar: con pocos nodos no se agranda de más.
const FIT_MAX_SCALE = 1.25;
// Escala mínima al ajustar: con listas largas se prioriza que se lean los
// valores; el resto se ve moviendo la vista.
const FIT_MIN_SCALE = 0.45;
// Resolución de la imagen PNG respecto del 100 %.
const PNG_SCALE = 2;
// Duración de la transición entre pasos a velocidad 1x (ms). A 0.25x dura
// cuatro veces más.
const TRANSITION_MS = 450;

// Colores de la imagen descargada: los del tema activo, claros u oscuros
// (para pegarla sobre fondo blanco u oscuro). Se recuerda en el navegador.
const EXPORT_COLORS_KEY = 'visualizador-ae:colores-descarga';
const EXPORT_COLORS = ['auto', 'light', 'dark'];

function readExportColors() {
  try {
    const saved = localStorage.getItem(EXPORT_COLORS_KEY);
    return EXPORT_COLORS.includes(saved) ? saved : 'auto';
  } catch {
    return 'auto';
  }
}

const exportColors = ref(readExportColors());
watch(exportColors, (value) => {
  try {
    localStorage.setItem(EXPORT_COLORS_KEY, value);
  } catch {
    // Sin almacenamiento local: la elección vale solo para esta visita.
  }
});

const stageEl = ref(null);
const canvasEl = ref(null);
const scale = ref(1);
const offsetX = ref(0);
const offsetY = ref(0);
// Mientras está activo, la vista se reencuadra sola en cada paso. Se apaga
// al hacer zoom o mover la vista a mano, y se vuelve a prender con "Ajustar".
const autoFit = ref(true);
const dragging = ref(false);
// Después de acomodar un vértice la vista queda como estaba mientras todo el
// dibujo siga a la vista, para que no salte al soltarlo.
let keepView = false;
let dragStart = null;
let resizeObserver = null;

const nodes = computed(() => props.step.nodes || []);
// Vértice que se está arrastrando: { id, x, y }, o null.
const moving = shallowRef(null);
// Modelo del paso actual (posiciones, enlaces y punteros) y su dibujo quieto,
// que es lo que se descarga.
// Cada tipo de estructura tiene su modelo y su dibujo; la transición solo se
// anima entre dos modelos del mismo tipo.
const SCENES = {
  list: {
    layout: (step) => layoutStep(step, { structureType: props.structureType, hasTail: props.hasTail }),
    render: renderFrame
  },
  array: { layout: (step) => layoutArrayStep(step), render: renderArrayFrame },
  tree: { layout: (step) => layoutTreeStep(step), render: renderTreeFrame },
  heap: { layout: (step) => layoutHeapStep(step), render: renderHeapFrame },
  topk: { layout: (step) => layoutHeapStep(step), render: renderHeapFrame },
  graph: {
    layout: (step) => layoutGraphStep(step, moving.value),
    render: renderGraphFrame,
    // Al elegir un vértice se destacan también sus adyacentes y se informa su grado.
    select: selectVertex,
    describe: vertexInfo,
    // Elemento que se puede arrastrar en ese punto.
    grab: vertexAt
  },
  hash: { layout: (step) => layoutHashStep(step), render: renderHashFrame, select: selectKey, describe: keyInfo }
};
const adapter = computed(() => SCENES[props.kind] || SCENES.list);
// Elección hecha con un clic: { step, id }, con id null si se tocó afuera.
// Vale solo para el paso en que se hizo; en los demás se ven sus marcas.
const selection = shallowRef(null);
const overElement = ref(false);
const model = computed(() => {
  const base = { ...adapter.value.layout(props.step), kind: props.kind, moving: Boolean(moving.value) };
  if (selection.value?.step !== props.step) return base;
  return (adapter.value.select || withSelection)(base, selection.value.id);
});
// Datos del elemento elegido, en lugar del mensaje del paso.
const selectionText = computed(() => {
  const current = selection.value;
  if (current?.step !== props.step || current.id === null) return '';
  return adapter.value.describe?.(props.step, current.id) || '';
});
const hint = computed(() => (adapter.value.grab
  ? 'Rueda: zoom · Arrastrar un vértice: moverlo · Clic en un vértice: ver sus adyacentes · Clic afuera: quitar lo destacado'
  : 'Rueda: zoom · Arrastrar: mover · Clic en un elemento: destacarlo · Clic afuera: quitar lo destacado'));
const scene = computed(() => {
  const items = adapter.value.render(null, model.value);
  return { items, content: contentBounds(items), description: model.value.description };
});

// Transición entre el paso anterior y el actual: fromModel es el anterior y
// progress va de 0 a 1.
let fromModel = null;
let transitionStart = 0;
let transitionMs = 0;
let progress = 1;

function reducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

function startTransition(prev) {
  if (!prev || prev.kind !== model.value.kind || reducedMotion()) {
    fromModel = null;
    progress = 1;
    scheduleRender();
    return;
  }
  fromModel = prev;
  transitionStart = performance.now();
  transitionMs = TRANSITION_MS / (props.speed || 1);
  progress = 0;
  scheduleRender();
}

function cssVar(name) {
  return getComputedStyle(document.body).getPropertyValue(name);
}

function currentPalette() {
  return makePalette(cssVar, document.body.classList.contains('light-theme'));
}

function exportPalette() {
  return exportColors.value === 'auto' ? currentPalette() : themePalette(exportColors.value);
}

function fontFamily() {
  return cssVar('--font-mono').trim() || 'monospace';
}

function viewSize() {
  const el = stageEl.value;
  return el ? { w: el.clientWidth, h: el.clientHeight } : { w: 0, h: 0 };
}

function applyFit() {
  const { w, h } = viewSize();
  if (!w || !h) return;
  const box = lerpLayout(fromModel, model.value, progress);
  if (keepView) {
    const left = box.x * scale.value + offsetX.value;
    const top = box.y * scale.value + offsetY.value;
    // El margen del encuadre (24) puede quedar afuera.
    const slack = 24 * scale.value;
    if (left >= -slack && top >= -slack && left + box.w * scale.value <= w + slack && top + box.h * scale.value <= h + slack) return;
    keepView = false;
  }
  let s = Math.min(FIT_MAX_SCALE, w / box.w, h / box.h);
  s = Math.max(FIT_MIN_SCALE, s);
  scale.value = s;
  const focus = model.value.focus;
  if (focus) {
    // Dibujo que no entra completo: se sigue su punto de interés (en un
    // árbol, el nodo actual), sin pasarse de
    // los bordes del dibujo.
    const from = fromModel?.focus || focus;
    const k = fromModel ? easeInOut(progress) : 1;
    const place = (size, start, length, a, b) => {
      if (length * s <= size) return (size - length * s) / 2 - start * s;
      const centered = size / 2 - (a + (b - a) * k) * s;
      return Math.min(-start * s, Math.max(size - (start + length) * s, centered));
    };
    offsetX.value = place(w, box.x, box.w, from.x, focus.x);
    offsetY.value = place(h, box.y, box.h, from.y, focus.y);
    return;
  }
  // Si no entra a lo ancho, se muestra desde head (a la izquierda).
  offsetX.value = box.w * s <= w ? (w - box.w * s) / 2 - box.x * s : -box.x * s;
  offsetY.value = (h - box.h * s) / 2 - box.y * s;
}

function render() {
  const canvas = canvasEl.value;
  const { w, h } = viewSize();
  if (!canvas || !w || !h) return;
  if (fromModel) {
    progress = Math.min(1, (performance.now() - transitionStart) / transitionMs);
  }
  // Mientras se arrastra un vértice la vista queda quieta bajo el cursor.
  if (autoFit.value && !moving.value) applyFit();
  const dpr = window.devicePixelRatio || 1;
  const pw = Math.round(w * dpr);
  const ph = Math.round(h * dpr);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, pw, ph);
  ctx.setTransform(dpr * scale.value, 0, 0, dpr * scale.value, dpr * offsetX.value, dpr * offsetY.value);
  const items = fromModel ? adapter.value.render(fromModel, model.value, progress) : scene.value.items;
  drawScene(ctx, { items }, currentPalette(), fontFamily());
  if (fromModel) {
    if (progress < 1) scheduleRender();
    else fromModel = null;
  }
}

let frame = 0;
function scheduleRender() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    render();
  });
}

// --- Zoom y desplazamiento -------------------------------------------------

function zoomAt(factor, sx, sy) {
  const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale.value * factor));
  if (next === scale.value) return;
  // El punto bajo el cursor (sx, sy) queda fijo en pantalla.
  const wx = (sx - offsetX.value) / scale.value;
  const wy = (sy - offsetY.value) / scale.value;
  scale.value = next;
  offsetX.value = sx - wx * next;
  offsetY.value = sy - wy * next;
  autoFit.value = false;
  scheduleRender();
}

function zoomBy(factor) {
  const { w, h } = viewSize();
  zoomAt(factor, w / 2, h / 2);
}

function fitView() {
  keepView = false;
  autoFit.value = true;
  scheduleRender();
}

function onWheel(event) {
  event.preventDefault();
  const rect = canvasEl.value.getBoundingClientRect();
  // Con trackpad (y el gesto de pellizcar, que llega con ctrlKey) deltaY es
  // chico y continuo; con la rueda, saltos de ~100.
  const factor = Math.pow(1.0015, -event.deltaY * (event.ctrlKey ? 4 : 1));
  zoomAt(factor, event.clientX - rect.left, event.clientY - rect.top);
}

function onPointerDown(event) {
  if (event.button !== 0) return;
  canvasEl.value.setPointerCapture(event.pointerId);
  dragStart = { x: event.clientX, y: event.clientY, ox: offsetX.value, oy: offsetY.value, moved: false };
  const point = scenePoint(event);
  const id = adapter.value.grab?.(model.value, point.x, point.y) ?? null;
  if (id !== null) {
    // Distancia del cursor al centro del vértice, para que no salte al moverlo.
    const node = model.value.nodes[id];
    dragStart.grabbed = { id, dx: node.x + VERTEX_R - point.x, dy: node.y + VERTEX_R - point.y };
  }
  dragging.value = true;
}

// Punto de la escena bajo el cursor.
function scenePoint(event) {
  const rect = canvasEl.value.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left - offsetX.value) / scale.value,
    y: (event.clientY - rect.top - offsetY.value) / scale.value
  };
}

function elementUnder(event) {
  const { x, y } = scenePoint(event);
  return elementAt(model.value, x, y);
}

// Destaca solo ese elemento; con null, o si ya era el elegido, ninguno.
function select(id) {
  const current = selection.value?.step === props.step ? selection.value.id : null;
  selection.value = { step: props.step, id: id === current ? null : id };
}

function onPointerMove(event) {
  if (!dragStart) {
    overElement.value = elementUnder(event) !== null;
    return;
  }
  const dx = event.clientX - dragStart.x;
  const dy = event.clientY - dragStart.y;
  if (!dragStart.moved && Math.hypot(dx, dy) < 3) return;
  dragStart.moved = true;
  if (dragStart.grabbed) {
    const { id, dx: gx, dy: gy } = dragStart.grabbed;
    const point = scenePoint(event);
    moving.value = { id, ...clampPosition({ x: point.x + gx, y: point.y + gy }) };
    return;
  }
  autoFit.value = false;
  offsetX.value = dragStart.ox + dx;
  offsetY.value = dragStart.oy + dy;
  scheduleRender();
}

function onPointerUp(event) {
  if (dragStart && !dragStart.moved) select(elementUnder(event));
  endDrag(event);
}

function endDrag(event) {
  if (!dragStart) return;
  if (canvasEl.value.hasPointerCapture(event.pointerId)) {
    canvasEl.value.releasePointerCapture(event.pointerId);
  }
  dragStart = null;
  dragging.value = false;
  if (moving.value) dropElement();
}

// Suelta el vértice: avisa la posición nueva y, cuando el paso ya la tiene,
// deja de moverlo. Lo que estaba destacado sigue igual.
async function dropElement() {
  const kept = selection.value?.step === props.step ? selection.value : null;
  keepView = true;
  emit('move-element', { ...moving.value });
  await nextTick();
  if (kept) selection.value = { step: props.step, id: kept.id };
  moving.value = null;
}

function onKeyDown(event) {
  const pan = 40;
  const moves = { ArrowLeft: [pan, 0], ArrowRight: [-pan, 0], ArrowUp: [0, pan], ArrowDown: [0, -pan] };
  if (event.key === '+' || event.key === '=') zoomBy(ZOOM_STEP);
  else if (event.key === '-') zoomBy(1 / ZOOM_STEP);
  else if (event.key === '0') fitView();
  else if (event.key === 'Escape') select(null);
  else if (moves[event.key]) {
    offsetX.value += moves[event.key][0];
    offsetY.value += moves[event.key][1];
    autoFit.value = false;
    scheduleRender();
  } else return;
  event.preventDefault();
}

// --- Descargas ---------------------------------------------------------------

function baseName() {
  const clean = String(props.fileName || '').trim().replace(/[^\w.-]+/g, '_');
  const name = clean || 'lista';
  return props.totalSteps > 1 ? `${name}_paso${props.stepIndex + 1}` : name;
}

function triggerDownload(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// La imagen es todo el contenido (no solo lo visible), sin fondo.
function downloadPng() {
  const box = scene.value.content;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(box.w * PNG_SCALE);
  canvas.height = Math.ceil(box.h * PNG_SCALE);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(PNG_SCALE, 0, 0, PNG_SCALE, -box.x * PNG_SCALE, -box.y * PNG_SCALE);
  drawScene(ctx, scene.value, exportPalette(), fontFamily());
  canvas.toBlob((blob) => {
    if (blob) triggerDownload(blob, `${baseName()}.png`);
  }, 'image/png');
}

function downloadSvg() {
  const svg = sceneToSvg(scene.value, exportPalette(), fontFamily());
  triggerDownload(new Blob([svg], { type: 'image/svg+xml' }), `${baseName()}.svg`);
}

// --- Ciclo de vida -----------------------------------------------------------

// Al arrastrar un vértice el dibujo sigue al cursor, sin transición.
watch(model, (next, prev) => startTransition(moving.value || prev?.moving ? null : prev));
// Otro archivo: se encuadra de nuevo.
watch(() => [props.fileName, props.kind], () => { keepView = false; });
// El cambio de tema modifica las variables CSS del body: se redibuja después.
watch(
  () => prefs.theme,
  () => nextTick(scheduleRender)
);

onMounted(() => {
  canvasEl.value.addEventListener('wheel', onWheel, { passive: false });
  resizeObserver = new ResizeObserver(scheduleRender);
  resizeObserver.observe(stageEl.value);
  // Redibujar cuando termina de cargar la fuente monoespaciada.
  document.fonts?.ready?.then(scheduleRender);
  render();
});

onBeforeUnmount(() => {
  canvasEl.value?.removeEventListener('wheel', onWheel);
  resizeObserver?.disconnect();
  if (frame) cancelAnimationFrame(frame);
});
</script>

<style scoped>
.canvas-panel {
  display: flex;
  flex-direction: column;
  min-height: 290px;
  flex: 1;
  overflow: hidden;
}

.view-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--border-color);
  background-color: var(--bg-darker);
}

.zoom-controls,
.export-controls {
  display: flex;
  align-items: center;
  gap: 5px;
}

.export-colors {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--text-muted);
}

.zoom-value {
  min-width: 46px;
  text-align: center;
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--text-muted);
}

.btn-xs.is-on {
  border-color: var(--accent);
  color: var(--accent);
}

.view-hint {
  font-size: 11.5px;
  color: var(--text-muted);
}

.stats-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  padding: 5px 12px;
  border-bottom: 1px solid var(--border-color);
  background-color: var(--bg-darker);
  font-size: 12px;
  color: var(--text-muted);
}

.stat.alert,
.stat.alert strong {
  color: var(--danger);
}

.stat strong {
  font-family: var(--font-mono);
  color: var(--text-main);
}

.canvas-stage {
  position: relative;
  flex: 1;
  min-height: 210px;
  overflow: hidden;
  background-color: var(--bg-darkest);
  cursor: grab;
}

.canvas-stage.over-element {
  cursor: pointer;
}

.canvas-stage.dragging {
  cursor: grabbing;
}

.list-canvas {
  position: absolute;
  inset: 0;
  display: block;
  touch-action: none;
}

.list-canvas:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.empty-hint {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 14px;
  text-align: center;
  font-size: 13px;
  color: var(--text-muted);
  pointer-events: none;
}

.playback-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  border-top: 1px solid var(--border-color);
  background-color: var(--bg-darker);
}

.step-message {
  font-size: 13px;
  color: var(--text-main);
  font-weight: 500;
}

.playback-controls {
  display: flex;
  align-items: center;
  gap: 6px;
}

.step-counter {
  font-size: 12px;
  font-family: var(--font-mono);
  color: var(--text-muted);
  margin: 0 4px;
}

.speed-select {
  padding: 3px 6px;
  border-radius: 5px;
  border: 1px solid var(--border-color);
  background-color: var(--bg-darkest);
  color: var(--text-main);
  font-size: 12px;
}

.btn-xs {
  padding: 4px 8px;
  font-size: 12px;
}

</style>
