<template>
  <!--
    Divisor arrastrable entre dos paneles. No conoce los paneles: informa el
    desplazamiento del mouse desde el inicio del arrastre y quien lo usa
    calcula y limita el tamaño. Doble clic: tamaño original. Con el foco,
    las flechas mueven el divisor (Shift: pasos más grandes).
  -->
  <div
    class="panel-resizer"
    :class="[`panel-resizer-${axis}`, { dragging }]"
    role="separator"
    tabindex="0"
    :aria-orientation="axis === 'x' ? 'vertical' : 'horizontal'"
    :aria-label="label"
    :title="`${label} (doble clic: tamaño original)`"
    @pointerdown="onDown"
    @pointermove="onMove"
    @pointerup="onUp"
    @pointercancel="onUp"
    @dblclick="$emit('reset')"
    @keydown="onKey"
  ></div>
</template>

<script setup>
import { ref } from 'vue';

const props = defineProps({
  // 'x': divisor vertical que se arrastra de izquierda a derecha;
  // 'y': divisor horizontal que se arrastra de arriba abajo.
  axis: { type: String, default: 'x' },
  label: { type: String, default: 'Redimensionar' }
});

const emit = defineEmits(['start', 'drag', 'end', 'reset', 'step']);

const dragging = ref(false);
let startPos = 0;

function pos(e) {
  return props.axis === 'x' ? e.clientX : e.clientY;
}

function onDown(e) {
  if (e.button !== 0) return;
  dragging.value = true;
  startPos = pos(e);
  // Con la captura se siguen recibiendo eventos aunque el mouse salga del
  // divisor (por ejemplo, sobre Monaco o la terminal).
  try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* sin captura */ }
  document.body.classList.add(`is-resizing-${props.axis}`);
  emit('start');
  e.preventDefault();
}

function onMove(e) {
  if (!dragging.value) return;
  emit('drag', pos(e) - startPos);
  e.preventDefault();
}

function onUp(e) {
  if (!dragging.value) return;
  dragging.value = false;
  try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ya liberada */ }
  document.body.classList.remove(`is-resizing-${props.axis}`);
  emit('end');
}

function onKey(e) {
  const keys = props.axis === 'x' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
  const index = keys.indexOf(e.key);
  if (index === -1) return;
  e.preventDefault();
  const step = e.shiftKey ? 48 : 12;
  emit('step', index === 0 ? -step : step);
}
</script>

<style scoped>
.panel-resizer {
  position: relative;
  z-index: 5;
  background-color: var(--border-color);
  transition: background-color 0.15s ease;
  touch-action: none;
}

.panel-resizer-x {
  cursor: col-resize;
}

.panel-resizer-y {
  cursor: row-resize;
}

/* Zona de agarre más ancha que la línea visible. */
.panel-resizer::after {
  content: '';
  position: absolute;
  inset: 0;
}

.panel-resizer-x::after {
  left: -4px;
  right: -4px;
}

.panel-resizer-y::after {
  top: -4px;
  bottom: -4px;
}

.panel-resizer:hover,
.panel-resizer:focus-visible,
.panel-resizer.dragging {
  background-color: var(--accent);
  outline: none;
}
</style>

<style>
/* Durante el arrastre: el cursor no cambia al pasar sobre otros paneles y no
   se selecciona texto. */
body.is-resizing-x,
body.is-resizing-x * {
  cursor: col-resize !important;
  user-select: none !important;
}

body.is-resizing-y,
body.is-resizing-y * {
  cursor: row-resize !important;
  user-select: none !important;
}
</style>
