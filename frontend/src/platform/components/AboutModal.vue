<template>
  <AppModal
    :model-value="modelValue"
    title="Acerca de"
    max-width="520px"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <div class="about">
      <AsadoLogo width="260px" class="about-logo" />
      <p>
        <strong>asado</strong> (Ambiente de Software para Aprender a Desarrollar Online) es una plataforma
        de software libre para que las instituciones educativas acompañen el aprendizaje en sus carreras
        de tecnología. Estudiantes y docentes tienen todo listo en el navegador, desde cualquier
        dispositivo, sin instalar ni configurar nada.
      </p>
      <p class="about-author">Autor: Maxi Castro.</p>

      <h4 class="about-section">Aplicaciones</h4>
      <div class="about-app">
        <img :src="asadoIcon" alt="" class="about-app-icon">
        <div>
          <div class="about-app-name">IDE Online C23 <span class="about-version">{{ versionLabel(authStore.config.version) }}</span></div>
          <div class="about-app-desc">
            Editor, compilador C23 y terminal interactiva, con cursos, archivos compartidos con docentes y
            acceso de invitados.
          </div>
          <div class="about-app-author">Autor: Maxi Castro.</div>
        </div>
      </div>
      <div class="about-app">
        <div class="about-app-icon about-app-emoji" aria-hidden="true">🗄️</div>
        <div>
          <div class="about-app-name">
            Pampero SQL <span v-if="pampero?.version" class="about-version">v{{ pampero.version }}</span>
          </div>
          <div class="about-app-desc">
            Laboratorio de consultas SQL sobre la base de ejemplo Pampero (una adaptación en español de
            Northwind), con ejercicios autocorregidos. Basado en
            <a href="https://github.com/jinsfran-edu/websql" target="_blank" rel="noopener">Pampero SQL Runner</a><template v-if="pampero?.upstream"> ({{ pampero.upstream }})</template>;
            base de datos:
            <a href="https://github.com/jinsfran-edu/pampero" target="_blank" rel="noopener">jinsfran-edu/pampero</a>.
          </div>
          <div class="about-app-author">Autor: Jorge Insfran.</div>
        </div>
      </div>
      <div class="about-app">
        <div class="about-app-icon about-app-emoji" aria-hidden="true">🧩</div>
        <div>
          <div class="about-app-name">
            Visualizador Algoritmos y Estructuras <span v-if="visualizador?.version" class="about-version">v{{ visualizador.version }}</span>
          </div>
          <div class="about-app-desc">
            Visualización interactiva paso a paso de estructuras de datos y algoritmos desde el navegador,
            con persistencia de archivos e historial de operaciones.
          </div>
          <div class="about-app-author">Autor: Maxi Castro.</div>
        </div>
      </div>
      <nav class="about-links">
        <router-link to="/novedades" @click="$emit('update:modelValue', false)">Novedades y versiones</router-link>
        <router-link to="/soporte" @click="$emit('update:modelValue', false)">Soporte</router-link>
        <a v-if="authStore.config.source_code_url" :href="authStore.config.source_code_url" target="_blank" rel="noopener">
          Código fuente
        </a>
      </nav>
      <p class="about-license">
        Software libre bajo la licencia
        <a href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noopener">GNU AGPL v3 o posterior</a>.
        "asado" y su logo son marcas del proyecto.
      </p>
    </div>
  </AppModal>
</template>

<script setup>
import { computed } from 'vue';
import AppModal from '@/shared/components/AppModal.vue';
import AsadoLogo from '@/shared/components/brand/AsadoLogo.vue';
import asadoIcon from '@/assets/brand/asado-icon.png';
import { useAuthStore } from '@/shared/stores/auth';
import { versionLabel } from '@/shared/utils/version';

defineProps({
  modelValue: { type: Boolean, default: false }
});
defineEmits(['update:modelValue']);

const authStore = useAuthStore();
const pampero = computed(() => authStore.apps.find((a) => a.id === 'pampero-sql'));
const visualizador = computed(() => authStore.apps.find((a) => a.id === 'visualizador-ae'));
</script>

<style scoped>
.about {
  font-size: 13.5px;
  line-height: 1.6;
  color: var(--text-main);
}

.about-logo {
  margin: 4px auto 16px;
}

.about p {
  color: var(--text-muted);
  margin-bottom: 16px;
}

.about-app {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  padding: 12px;
  border-radius: 8px;
  background-color: var(--bg-darkest);
  border: 1px solid var(--border-color);
  margin-bottom: 14px;
}

.about-app-icon {
  width: 40px;
  height: 40px;
  flex-shrink: 0;
}

.about-app-name {
  font-weight: 600;
}

.about-version {
  font-weight: 400;
  font-size: 12px;
  color: var(--text-muted);
  margin-left: 4px;
}

.about-author {
  margin: -8px 0 16px !important;
  font-size: 12.5px;
}

.about-section {
  margin: 0 0 10px;
  font-size: 13px;
  color: var(--text-muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.about-app-emoji {
  font-size: 30px;
  line-height: 40px;
  text-align: center;
}

.about-app-author {
  margin-top: 4px;
  font-size: 12px;
}

.about-app-desc a {
  color: var(--accent);
}

.about-app-desc {
  font-size: 12.5px;
  color: var(--text-muted);
}

.about-links {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  font-size: 13px;
}

.about-links a {
  color: var(--accent);
}

.about-license {
  margin: 14px 0 0 !important;
  font-size: 12px;
}

.about-license a {
  color: var(--accent);
}
</style>
