<template>
  <AppModal :model-value="Boolean(request)" :title="request?.title || ''" max-width="460px" @update:model-value="answer(null)">
    <form v-if="request" id="confirm-dialog-form" role="alertdialog" :aria-label="request.title" @submit.prevent="submit">
      <p class="confirm-message">{{ request.message }}</p>
      <input
        v-if="request.input !== undefined"
        ref="inputEl"
        v-model="text"
        type="text"
        class="form-input confirm-input"
        maxlength="120"
        :aria-label="request.message"
        required
      >
    </form>
    <template #footer>
      <button type="button" class="btn btn-secondary btn-sm" @click="answer(null)">Cancelar</button>
      <button v-if="request?.altText" type="button" class="btn btn-secondary btn-sm" @click="answer('alt')">
        {{ request.altText }}
      </button>
      <button
        ref="confirmEl"
        type="submit"
        form="confirm-dialog-form"
        class="btn btn-sm"
        :class="request?.danger ? 'confirm-danger' : 'btn-primary'"
      >
        {{ request?.confirmText || 'Aceptar' }}
      </button>
    </template>
  </AppModal>
</template>

<script setup>
// Confirmaciones y pedidos de un dato con el estilo de la plataforma, en lugar
// de window.confirm y window.prompt. Se usa con una referencia:
//   const res = await dialog.value.ask({ title, message, confirmText });
// Devuelve null si se cancela (también con Escape o un clic afuera), 'alt' con
// el botón alternativo y, al confirmar, true o el texto ingresado.
import { nextTick, onBeforeUnmount, ref } from 'vue';
import AppModal from './AppModal.vue';

// { title, message, confirmText, altText, danger, input }, o null si está cerrado.
const request = ref(null);
const text = ref('');
const inputEl = ref(null);
const confirmEl = ref(null);
let resolve = null;
let previousFocus = null;

async function ask(options) {
  answer(null);
  previousFocus = document.activeElement;
  request.value = options;
  text.value = options.input ?? '';
  const result = new Promise((done) => { resolve = done; });
  await nextTick();
  if (inputEl.value) inputEl.value.select();
  else confirmEl.value?.focus();
  return result;
}

function answer(value) {
  if (!resolve) return;
  const done = resolve;
  resolve = null;
  request.value = null;
  previousFocus?.focus?.();
  done(value);
}

function submit() {
  if (request.value.input === undefined) answer(true);
  else if (text.value.trim()) answer(text.value.trim());
}

onBeforeUnmount(() => answer(null));

defineExpose({ ask, isOpen: () => Boolean(request.value) });
</script>

<style scoped>
.confirm-message {
  font-size: 14px;
  line-height: 1.55;
  color: var(--text-main);
}

.confirm-input {
  width: 100%;
  margin-top: 12px;
}

.confirm-danger {
  background-color: var(--danger);
  color: #fff;
}
</style>
