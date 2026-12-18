<template>
  <section class="admin-section">
    <div class="section-header">
      <div>
        <h3>Estado del sistema</h3>
        <p class="section-subtitle">
          Uso actual frente a cada límite, rechazos por sobrecarga y aislamiento del sandbox.
          <template v-if="data">Versión {{ data.version }} · API activa hace {{ formatUptime(data.uptime_seconds) }}.</template>
        </p>
      </div>
      <div class="table-actions">
        <label class="auto-refresh">
          <input v-model="autoRefresh" type="checkbox"> Actualizar cada 5 s
        </label>
        <button class="btn btn-secondary btn-sm" :disabled="loading" @click="load">🔄 Actualizar</button>
      </div>
    </div>

    <p v-if="error" class="admin-message error">{{ error }}</p>

    <template v-if="data">
      <div class="level-box" :class="`level-${data.level}`">
        <strong>{{ LEVELS[data.level] }}</strong>
        <ul v-if="data.warnings.length">
          <li v-for="w in data.warnings" :key="w">{{ w }}</li>
        </ul>
        <span v-else>Todo dentro de los límites.</span>
      </div>

      <div class="metrics-grid">
        <div v-for="card in cards" :key="card.title" class="metric-card">
          <div class="metric-title">{{ card.title }}</div>
          <div class="metric-value">{{ card.value }}</div>
          <div v-if="card.ratio !== null" class="meter" :title="`${Math.round(card.ratio * 100)} %`">
            <div class="meter-fill" :class="meterClass(card.ratio)" :style="{ width: `${Math.min(100, card.ratio * 100)}%` }"></div>
          </div>
          <div class="metric-detail">{{ card.detail }}</div>
        </div>
      </div>

      <div class="detail-columns">
        <div class="detail-block">
          <h5>Sandbox</h5>
          <dl class="detail-grid">
            <dt>Usuario aislado por alumno</dt>
            <dd><span class="status-pill" :class="data.sandbox.uid_isolation ? 'status-ok' : 'status-warn'">
              {{ data.sandbox.uid_isolation ? 'Activo' : 'Inactivo (desarrollo)' }}</span></dd>
            <dt>Sin red (seccomp)</dt>
            <dd>
              <span class="status-pill" :class="data.sandbox.network_filter ? 'status-ok' : 'status-error'">
                {{ data.sandbox.network_filter ? 'Activo' : 'Inactivo' }}</span>
              <span v-if="data.sandbox.network_filter_error" class="text-muted"> · {{ data.sandbox.network_filter_error }}</span>
            </dd>
            <dt>Tiempo por programa</dt><dd>{{ data.limits.run_timeout }} s (CPU {{ data.limits.run_cpu_seconds }} s)</dd>
            <dt>Memoria por programa</dt><dd>{{ data.limits.run_memory_mb }} MB · invitados {{ data.limits.guest_memory_mb }} MB</dd>
            <dt>Procesos por alumno</dt><dd>{{ data.limits.run_max_processes }}</dd>
            <dt>Tiempo de compilación</dt><dd>{{ data.limits.compile_timeout }} s</dd>
          </dl>
        </div>

        <div class="detail-block">
          <h5>Rechazos por sobrecarga (desde el arranque)</h5>
          <dl class="detail-grid">
            <dt>Programas vivos al límite</dt><dd>{{ data.overloads.runs }}</dd>
            <dt>Cola de compilación vencida</dt><dd>{{ data.overloads.compile_queue }}</dd>
            <dt>Sin conexiones a la base</dt><dd>{{ data.overloads.db_pool }}</dd>
            <dt>Demasiadas pestañas</dt><dd>{{ data.overloads.websockets }}</dd>
            <dt>Último</dt><dd>{{ data.overloads.last_at ? formatDate(new Date(data.overloads.last_at * 1000).toISOString()) : 'Ninguno' }}</dd>
          </dl>
        </div>

        <!-- Apps con backend propio, detrás del gateway -->
        <div v-if="data.app_backends?.length" class="detail-block">
          <h5>Aplicaciones con servicio propio</h5>
          <dl class="detail-grid">
            <template v-for="backend in data.app_backends" :key="backend.id">
              <dt>{{ backend.name }}</dt>
              <dd>
                <span class="status-pill" :class="backend.ok ? 'status-ok' : 'status-error'">
                  {{ backend.ok ? 'Responde' : 'No responde' }}</span>
                <span v-if="backend.version" class="text-muted">
                  · versión {{ backend.version }}<template v-if="backend.upstream"> (basada en {{ backend.upstream }})</template>
                </span>
                <span v-if="backend.error" class="text-muted"> · {{ backend.error }}</span>
                <ul v-if="backend.databases?.length" class="backend-dbs">
                  <li v-for="db in backend.databases" :key="`${db.platform}:${db.name}`">
                    <span class="status-pill" :class="db.ok ? 'status-ok' : 'status-error'">{{ db.ok ? 'OK' : 'Sin conexión' }}</span>
                    Base <strong>{{ db.name }}</strong> · {{ db.engine }} {{ db.version || '' }}
                    <span class="text-muted">
                      · servidor {{ db.host || '—' }} · base {{ db.database || '—' }} · usuario {{ db.user || '—' }}
                      <template v-if="db.error"> · {{ db.error }}</template>
                    </span>
                  </li>
                </ul>
              </dd>
            </template>
          </dl>
        </div>
      </div>
    </template>
    <LoadingSpinner v-else-if="loading" text="Cargando..." />
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { api } from '@/shared/utils/api';
import LoadingSpinner from '@/shared/components/LoadingSpinner.vue';
import { formatDate } from '@/shared/utils/adminFormat';

const LEVELS = {
  normal: '✅ Normal',
  exigido: '⚠️ Exigido',
  sobrecargado: '🔥 Sobrecargado'
};

const data = ref(null);
const loading = ref(false);
const error = ref('');
const autoRefresh = ref(true);
let timer = null;

function bytes(n) {
  if (n === null || n === undefined) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let value = n;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value.toFixed(value >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
}

function ratio(used, limit) {
  return used !== null && used !== undefined && limit ? used / limit : null;
}

function formatUptime(seconds) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
}

function meterClass(r) {
  if (r >= 0.85) return 'meter-high';
  if (r >= 0.6) return 'meter-mid';
  return 'meter-low';
}

const cards = computed(() => {
  if (!data.value) return [];
  const m = data.value.metrics;
  const h = m.host;
  const list = [
    {
      title: 'Programas vivos',
      value: `${m.runs.active} / ${m.runs.limit}`,
      ratio: ratio(m.runs.active, m.runs.limit),
      detail: `${m.runs.running} ejecutando o esperando entrada · ${m.runs.compiling} compilando`
    },
    {
      title: 'Compilaciones',
      value: `${m.compiles.active} / ${m.compiles.limit}`,
      ratio: ratio(m.compiles.active, m.compiles.limit),
      detail: `${m.compiles.queued} en cola (espera máx. ${m.compiles.queue_timeout} s)`
    },
    {
      title: 'Terminales abiertas',
      value: String(m.websockets.connections),
      ratio: null,
      detail: `${m.websockets.users} usuario(s) · máx. ${m.websockets.per_user_limit} por usuario · ping ${m.websockets.ping_seconds} s`
    },
    {
      title: 'Conexiones de la API a la base',
      value: `${m.db_pool.in_use} / ${m.db_pool.limit}`,
      ratio: ratio(m.db_pool.in_use, m.db_pool.limit),
      detail: `espera máx. ${m.db_pool.timeout} s · ${m.db_pool.threads} hilos`
    },
    {
      title: 'PostgreSQL',
      value: m.database.error ? 'Error' : `${m.database.connections} / ${m.database.max_connections}`,
      ratio: m.database.error ? null : ratio(m.database.connections, m.database.max_connections),
      detail: m.database.error || `conexiones · base de ${bytes(m.database.size)}`
    },
    {
      title: 'Memoria del contenedor',
      value: `${bytes(h.memory.used)} / ${h.memory.limit ? bytes(h.memory.limit) : 'sin límite'}`,
      ratio: ratio(h.memory.used, h.memory.limit),
      detail: `proceso de la API: ${bytes(h.api_rss)}`
    },
    {
      title: 'CPU',
      value: `${h.cpus} núcleo(s) para la API`,
      ratio: h.load[0] !== null ? ratio(h.load[0], h.host_cpus) : null,
      detail: h.load[0] !== null
        ? `carga del equipo (${h.host_cpus} núcleos): ${h.load.map(v => v.toFixed(2)).join(' · ')} (1, 5 y 15 min)`
        : '—'
    },
    {
      title: 'Procesos del contenedor',
      value: `${h.pids.current ?? '—'} / ${h.pids.limit ?? 'sin límite'}`,
      ratio: ratio(h.pids.current, h.pids.limit),
      detail: 'API, compilaciones y programas'
    },
    {
      title: '/tmp (compilación y ejecución)',
      value: h.tmp ? `${bytes(h.tmp.used)} / ${bytes(h.tmp.total)}` : '—',
      ratio: h.tmp ? ratio(h.tmp.used, h.tmp.total) : null,
      detail: 'en memoria'
    }
  ];
  if (m.redis) {
    list.push({
      title: 'Redis (sesiones)',
      value: m.redis.error ? 'Error' : bytes(m.redis.used_memory),
      ratio: m.redis.error ? null : ratio(m.redis.used_memory, m.redis.max_memory),
      detail: m.redis.error || `${m.redis.clients} cliente(s) · máx. ${m.redis.max_memory ? bytes(m.redis.max_memory) : 'sin límite'}`
    });
  }
  return list;
});

async function load() {
  loading.value = true;
  try {
    data.value = await api.get('admin/system');
    error.value = '';
  } catch (err) {
    error.value = err.message || 'No se pudo consultar el estado del sistema.';
  } finally {
    loading.value = false;
  }
}

function schedule() {
  if (timer) clearInterval(timer);
  timer = autoRefresh.value ? setInterval(load, 5000) : null;
}

watch(autoRefresh, schedule);
onMounted(() => {
  load();
  schedule();
});
onBeforeUnmount(() => {
  if (timer) clearInterval(timer);
});
</script>

<style scoped>
.backend-dbs {
  list-style: none;
  margin: 6px 0 0;
  padding: 0;
  font-size: 12.5px;
}

.backend-dbs li {
  margin-top: 4px;
}

.auto-refresh {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  color: var(--text-muted);
}

.level-box {
  border-radius: 8px;
  padding: 12px 14px;
  margin-bottom: 16px;
  border: 1px solid var(--border-color);
  font-size: 13.5px;
}

.level-box ul {
  margin: 6px 0 0;
  padding-left: 18px;
}

.level-box strong {
  display: block;
  font-size: 15px;
  margin-bottom: 2px;
}

.level-normal {
  border-color: rgba(16, 185, 129, 0.5);
  background-color: rgba(16, 185, 129, 0.08);
}

.level-exigido {
  border-color: rgba(245, 158, 11, 0.6);
  background-color: rgba(245, 158, 11, 0.08);
}

.level-sobrecargado {
  border-color: rgba(239, 68, 68, 0.6);
  background-color: rgba(239, 68, 68, 0.1);
}

.metrics-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 12px;
  margin-bottom: 16px;
}

.metric-card {
  border: 1px solid var(--border-color);
  border-radius: 8px;
  padding: 12px;
  background-color: var(--bg-dark);
}

.metric-title {
  font-size: 12px;
  color: var(--text-muted);
  margin-bottom: 4px;
}

.metric-value {
  font-size: 20px;
  font-weight: 600;
  margin-bottom: 8px;
  font-variant-numeric: tabular-nums;
}

.meter {
  height: 6px;
  border-radius: 3px;
  background-color: var(--bg-panel);
  overflow: hidden;
  margin-bottom: 8px;
}

.meter-fill {
  height: 100%;
  border-radius: 3px;
}

.meter-low { background-color: var(--success); }
.meter-mid { background-color: var(--warning); }
.meter-high { background-color: var(--danger); }

.metric-detail {
  font-size: 12px;
  color: var(--text-muted);
  line-height: 1.4;
}

.detail-columns {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr));
  gap: 12px;
}
</style>
