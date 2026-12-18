<template>
  <div class="log-viewer">
    <!-- Filtros: cualquier cambio vuelve a la página 1 y recarga -->
    <form class="filter-controls" @submit.prevent="reload(1)">
      <label v-for="f in filters" :key="f.key" class="filter-field">
        <span>{{ f.label }}</span>
        <input
          v-if="f.type === 'search'"
          v-model="values[f.key]"
          type="search"
          class="form-control filter-search"
          :placeholder="f.placeholder || 'Buscar...'"
        />
        <input
          v-else-if="f.type === 'date'"
          v-model="values[f.key]"
          type="date"
          class="form-control"
        />
        <select v-else v-model="values[f.key]" class="form-control">
          <option v-for="o in f.options" :key="o.value" :value="o.value">{{ o.label }}</option>
        </select>
      </label>
      <button type="button" class="btn btn-secondary btn-sm" title="Quitar filtros" @click="clearFilters">
        Limpiar
      </button>
      <button type="button" class="btn btn-secondary btn-sm" title="Volver a cargar" @click="reload()">
        🔄 Actualizar
      </button>
    </form>

    <p v-if="error" class="admin-message error">{{ error }}</p>

    <div class="admin-table-scroll">
      <table class="admin-table">
        <thead>
          <tr>
            <th v-for="c in columns" :key="c.key">{{ c.label }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="loading && items.length === 0">
            <td :colspan="columns.length" class="cell-empty">Cargando...</td>
          </tr>
          <tr v-else-if="items.length === 0">
            <td :colspan="columns.length" class="cell-empty">{{ emptyText }}</td>
          </tr>
          <tr
            v-for="item in items"
            v-else
            :key="item.id"
            :class="{ 'row-clickable': clickable }"
            :title="clickable ? 'Ver detalle' : ''"
            @click="clickable && $emit('select', item)"
          >
            <td v-for="c in columns" :key="c.key" :class="c.cellClass" :title="cell(c, item).title">
              <span :class="cell(c, item).cls">{{ cell(c, item).text }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="pager">
      <span>
        {{ total === 0 ? 'Sin registros' : `${firstRow}–${lastRow} de ${total} registros` }}
        <span v-if="loading"> · cargando...</span>
      </span>
      <div class="pager-controls">
        <label>
          Por página
          <select v-model.number="pageSize" class="form-control" @change="reload(1)">
            <option :value="25">25</option>
            <option :value="50">50</option>
            <option :value="100">100</option>
          </select>
        </label>
        <button class="btn btn-secondary btn-sm" :disabled="page <= 1 || loading" @click="reload(1)">«</button>
        <button class="btn btn-secondary btn-sm" :disabled="page <= 1 || loading" @click="reload(page - 1)">‹ Anterior</button>
        <span>Página {{ page }} de {{ totalPages }}</span>
        <button class="btn btn-secondary btn-sm" :disabled="page >= totalPages || loading" @click="reload(page + 1)">Siguiente ›</button>
        <button class="btn btn-secondary btn-sm" :disabled="page >= totalPages || loading" @click="reload(totalPages)">»</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { api } from '@/shared/utils/api';

// Tabla de bitácora genérica. Toda la paginación y el filtrado ocurren en el
// servidor: el componente solo arma la query y muestra la página pedida.
//
// columns: [{ key, label, render?(item) → string | { text, cls, title }, cellClass }]
// filters: [{ key, label, type: 'search' | 'select' | 'date', options?, placeholder? }]
const props = defineProps({
  endpoint: { type: String, required: true },
  columns: { type: Array, required: true },
  filters: { type: Array, default: () => [] },
  clickable: { type: Boolean, default: false },
  // Filtros con los que arranca (p. ej. el cupón al venir desde Códigos de
  // invitados). "Limpiar" vuelve a los valores vacíos.
  initialValues: { type: Object, default: () => ({}) },
  // Parámetros que van siempre y no se muestran como filtro (p. ej. scope).
  fixedParams: { type: Object, default: () => ({}) },
  emptyText: { type: String, default: 'No hay registros con esos filtros.' }
});

defineEmits(['select']);

function emptyValues() {
  return Object.fromEntries(props.filters.map(f => [f.key, f.default ?? '']));
}

const values = reactive({ ...emptyValues(), ...props.initialValues });
const items = ref([]);
const total = ref(0);
const page = ref(1);
const pageSize = ref(25);
const loading = ref(false);
const error = ref('');
let requestSeq = 0;
let debounceTimer = null;

const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)));
const firstRow = computed(() => (total.value === 0 ? 0 : (page.value - 1) * pageSize.value + 1));
const lastRow = computed(() => Math.min(total.value, page.value * pageSize.value));

function cell(column, item) {
  const value = column.render ? column.render(item) : item[column.key];
  if (value && typeof value === 'object') {
    return { text: value.text ?? '—', cls: value.cls || '', title: value.title || '' };
  }
  return { text: value === null || value === undefined || value === '' ? '—' : value, cls: '', title: '' };
}

async function reload(targetPage = page.value) {
  // Solo se aplica la respuesta más reciente: si el usuario cambia filtros
  // rápido, las respuestas viejas que lleguen tarde se descartan.
  const seq = ++requestSeq;
  loading.value = true;
  error.value = '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...props.fixedParams, ...values })) {
    if (value !== '' && value !== null && value !== undefined) params.set(key, value);
  }
  params.set('page', String(targetPage));
  params.set('page_size', String(pageSize.value));
  try {
    const data = await api.get(`${props.endpoint}?${params.toString()}`);
    if (seq !== requestSeq) return;
    items.value = data.items || [];
    total.value = data.total || 0;
    page.value = data.page || targetPage;
    // Si al filtrar la página actual quedó fuera de rango, ir a la última.
    if (items.value.length === 0 && total.value > 0 && page.value > 1) {
      reload(Math.max(1, Math.ceil(total.value / pageSize.value)));
    }
  } catch (err) {
    if (seq !== requestSeq) return;
    error.value = err.message || 'No se pudo cargar la bitácora.';
  } finally {
    if (seq === requestSeq) loading.value = false;
  }
}

function clearFilters() {
  Object.assign(values, emptyValues());
}

// Los selects y fechas recargan al instante; la búsqueda de texto espera a
// que el usuario deje de escribir.
watch(
  () => ({ ...values }),
  (now, before) => {
    const textChanged = props.filters.some(f => f.type === 'search' && now[f.key] !== before?.[f.key]);
    if (debounceTimer) clearTimeout(debounceTimer);
    if (textChanged) {
      debounceTimer = setTimeout(() => reload(1), 350);
    } else {
      reload(1);
    }
  }
);

// Cada bitácora monta su propia instancia (:key en el padre), así que basta
// con cargar la primera página al montar.
onMounted(() => reload(1));

onBeforeUnmount(() => {
  if (debounceTimer) clearTimeout(debounceTimer);
  requestSeq++;
});

defineExpose({ reload });
</script>
