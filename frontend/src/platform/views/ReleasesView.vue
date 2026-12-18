<template>
  <!-- Página pública: historial de versiones y características -->
  <PublicPage>
    <h1>Novedades y versiones</h1>
    <p class="releases-intro">
      Qué cambió en cada versión de asado y de sus aplicaciones, como el IDE Online C23.
      Versión instalada: <strong>{{ FRONTEND_VERSION }}</strong>.
    </p>

    <nav v-if="RELEASES.length > 1" class="releases-index" aria-label="Versiones">
      <a v-for="release in RELEASES" :key="release.version" :href="`#v${release.version}`">
        v{{ release.version }}
      </a>
    </nav>

    <article
      v-for="release in RELEASES"
      :id="`v${release.version}`"
      :key="release.version"
      class="release"
    >
      <div class="release-head">
        <h2>Versión {{ release.version }}</h2>
        <span v-if="release.title" class="release-title">{{ release.title }}</span>
        <time :datetime="release.date" class="release-date">{{ formatReleaseDate(release.date) }}</time>
      </div>
      <p class="release-summary">{{ release.summary }}</p>

      <div class="release-sections">
        <section v-for="section in release.sections" :key="section.title" class="release-section">
          <h3><span aria-hidden="true">{{ section.icon }}</span> {{ section.title }}</h3>
          <ul>
            <li v-for="item in section.items" :key="item">{{ item }}</li>
          </ul>
        </section>
      </div>
    </article>
  </PublicPage>
</template>

<script setup>
import { RELEASES } from '@/platform/data/releases';
import PublicPage from '@/platform/components/PublicPage.vue';
import { FRONTEND_VERSION } from '@/shared/utils/version';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// "2026-11-21" → "21 de noviembre de 2026" (sin Date para no correr de día
// por la zona horaria).
function formatReleaseDate(iso) {
  const [year, month, day] = iso.split('-').map(Number);
  return `${day} de ${MONTHS[month - 1]} de ${year}`;
}
</script>

<style scoped>
h1 {
  font-size: 26px;
  font-weight: 600;
  margin-bottom: 8px;
}

.releases-intro {
  color: var(--text-muted);
  margin-bottom: 20px;
  line-height: 1.6;
}

.releases-index {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 20px;
}

.releases-index a {
  color: var(--accent);
  font-size: 13px;
}

.release {
  border: 1px solid var(--border-color);
  border-radius: 10px;
  background-color: var(--bg-dark);
  padding: 20px;
  margin-bottom: 20px;
}

.release-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px 12px;
  margin-bottom: 8px;
}

.release-head h2 {
  font-size: 20px;
  font-weight: 600;
}

.release-title {
  font-size: 12px;
  padding: 2px 10px;
  border-radius: 10px;
  background-color: color-mix(in srgb, var(--accent) 15%, transparent);
  color: var(--accent);
}

.release-date {
  margin-left: auto;
  font-size: 13px;
  color: var(--text-muted);
}

.release-summary {
  color: var(--text-muted);
  line-height: 1.6;
  margin-bottom: 16px;
}

.release-sections {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

/* Una tarjeta por fila: el título a la izquierda y la lista a la derecha. */
.release-section {
  display: grid;
  grid-template-columns: 190px 1fr;
  gap: 8px 20px;
  align-items: start;
  border-radius: 8px;
  background-color: var(--bg-darkest);
  padding: 14px 16px;
}

.release-section h3 {
  font-size: 14px;
  font-weight: 600;
  margin: 0;
  line-height: 1.55;
}

.release-section ul {
  margin: 0;
  padding-left: 18px;
}

.release-section li {
  font-size: 13.5px;
  line-height: 1.55;
  margin-bottom: 4px;
}

.release-section li:last-child {
  margin-bottom: 0;
}

/* En pantallas angostas el título va arriba de la lista. */
@media (max-width: 640px) {
  .release-section {
    grid-template-columns: 1fr;
  }
}
</style>
