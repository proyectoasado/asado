// Páginas públicas para buscadores e IA, generadas al compilar.
//
// asado es una SPA: sin esto, todas las direcciones devolverían el mismo HTML
// vacío. El plugin deja en dist/paginas/ una copia de index.html por página
// pública, con su título, descripción, datos estructurados y un <noscript>
// con el contenido (muchos rastreadores no ejecutan JavaScript), además de
// sitemap.xml y llms.txt.
//
// Son plantillas: @@ROBOTS@@ y @@URL@@ se completan al arrancar el contenedor
// (nginx/16-asado-indexacion.sh) según ALLOW_INDEXING y PUBLIC_BASE_URL. Si no
// hay dirección pública se borran las líneas que contienen @@URL@@: por eso
// cada dato que la usa va en una línea propia.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_PAGES, RELEASES_PAGE, SITE } from '../src/platform/data/apps.js';
import { RELEASES } from '../src/platform/data/releases.js';

const escape = text => String(text)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const apps = Object.values(APP_PAGES);
const list = items => `<ul>${items.map(item => `<li>${item}</li>`).join('')}</ul>`;
const featureList = app => list(app.features.map(f => `<strong>${escape(f.title)}:</strong> ${escape(f.text)}`));

const homeBody = () => [
  `<h1>${escape(SITE.heading)}</h1>`,
  ...SITE.paragraphs.map(p => `<p>${escape(p)}</p>`),
  ...apps.map(app => `<h2><a href="${app.path}">${escape(app.name)}</a></h2><p>${escape(app.tagline)}. ${escape(app.intro)}</p>${featureList(app)}`),
  `<h2>${escape(SITE.selfHost.title)}</h2><p>${escape(SITE.selfHost.text)}</p>`,
  '<p><a href="/novedades">Novedades</a> · <a href="/soporte">Soporte</a></p>'
].join('\n');

const appBody = app => [
  `<h1>${escape(app.name)}</h1>`,
  `<p>${escape(app.tagline)}. ${escape(app.intro)}</p>`,
  featureList(app),
  '<p><a href="/">Inicio de asado</a></p>'
].join('\n');

const releasesBody = () => [
  '<h1>Novedades y versiones</h1>',
  ...RELEASES.map(r => `<h2>Versión ${escape(r.version)} (${r.date})</h2><p>${escape(r.summary)}</p>` +
    r.sections.map(s => `<h3>${escape(s.title)}</h3>${list(s.items.map(escape))}`).join('')),
  '<p><a href="/">Inicio de asado</a></p>'
].join('\n');

const software = (name, description, path, alternateName) => `{
  "@context": "https://schema.org",
  "@type": "WebApplication",
  "url": "@@URL@@${path}",
  "image": "@@URL@@/compartir.png",
  "name": ${JSON.stringify(name)},${alternateName ? `\n  "alternateName": ${JSON.stringify(alternateName)},` : ''}
  "description": ${JSON.stringify(description)},
  "applicationCategory": "EducationalApplication",
  "operatingSystem": "Web",
  "inLanguage": "es-AR",
  "isAccessibleForFree": true,
  "license": "https://www.gnu.org/licenses/agpl-3.0.html"
}`;

// file: nombre en dist/paginas/ (Nginx busca <ruta>.html; "/" es index.html).
export const PAGES = [
  { file: 'index', path: '/', ...SITE, body: homeBody, data: software('asado', SITE.description, '/', SITE.fullName) },
  ...apps.map(app => ({
    file: app.path.slice(1), path: app.path, title: app.title, description: app.description,
    body: () => appBody(app), data: software(app.name, app.description, app.path)
  })),
  { file: 'novedades', path: '/novedades', ...RELEASES_PAGE, body: releasesBody }
];

export function renderPage(html, page) {
  const head = `<meta name="robots" content="@@ROBOTS@@">
  <link rel="canonical" href="@@URL@@${page.path}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="asado">
  <meta property="og:locale" content="es_AR">
  <meta property="og:title" content="${escape(page.title)}">
  <meta property="og:description" content="${escape(page.description)}">
  <meta property="og:url" content="@@URL@@${page.path}">
  <meta property="og:image" content="@@URL@@/compartir.png">
  <meta name="twitter:card" content="summary_large_image">
${page.data ? `<script type="application/ld+json">\n${page.data.replace(/</g, '\\u003c')}\n</script>` : ''}`;
  // Reemplazos con función: el texto puede contener "$".
  const replace = (source, pattern, value) => {
    if (!pattern.test(source)) throw new Error(`index.html no tiene ${pattern}`);
    return source.replace(pattern, () => value);
  };
  let out = replace(html, /<title>[^<]*<\/title>/, `<title>${escape(page.title)}</title>`);
  out = replace(out, /<meta name="description"[^>]*>/, `<meta name="description" content="${escape(page.description)}">`);
  out = replace(out, /<meta name="robots"[^>]*>/, head);
  return replace(out, /<div id="app"><\/div>/, `<div id="app"></div>\n<noscript>\n${page.body()}\n</noscript>`);
}

export const renderSitemap = () => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${PAGES.map(page => `  <url><loc>@@URL@@${page.path}</loc><lastmod>${RELEASES[0].date}</lastmod></url>`).join('\n')}
</urlset>
`;

// Resumen en Markdown para asistentes de IA (https://llmstxt.org).
export const renderLlms = () => `# asado

> ${SITE.description}

${SITE.paragraphs.join('\n\n')}

## Aplicaciones

${apps.map(app => `### [${app.name}](@@URL@@${app.path})

${app.tagline}. ${app.intro}

${app.features.map(f => `- ${f.title}: ${f.text}`).join('\n')}`).join('\n\n')}

## ${SITE.selfHost.title}

${SITE.selfHost.text}

## Más información

- [Novedades y versiones](@@URL@@/novedades)
- Licencia del código: AGPL-3.0-or-later
`;

export default function paginas() {
  let outDir = 'dist';
  return {
    name: 'asado-paginas',
    apply: 'build',
    configResolved(config) { outDir = join(config.root, config.build.outDir); },
    closeBundle() {
      const html = readFileSync(join(outDir, 'index.html'), 'utf-8');
      const target = join(outDir, 'paginas');
      mkdirSync(target, { recursive: true });
      for (const page of PAGES) writeFileSync(join(target, `${page.file}.html`), renderPage(html, page));
      writeFileSync(join(target, 'sitemap.xml'), renderSitemap());
      writeFileSync(join(target, 'llms.txt'), renderLlms());
    }
  };
}
