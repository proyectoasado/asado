// Páginas para buscadores: plantillas y script que las completa al arrancar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE } from '../src/platform/data/apps.js';
import { PAGES, renderLlms, renderPage, renderSitemap } from './paginas.js';

const INDEX = readFileSync(new URL('../index.html', import.meta.url), 'utf-8');
const SCRIPT = fileURLToPath(new URL('../nginx/16-asado-indexacion.sh', import.meta.url));

function run(env, check) {
  const dir = mkdtempSync(join(tmpdir(), 'asado-paginas-'));
  try {
    for (const page of PAGES) writeFileSync(join(dir, `${page.file}.html`), renderPage(INDEX, page));
    writeFileSync(join(dir, 'sitemap.xml'), renderSitemap());
    writeFileSync(join(dir, 'llms.txt'), renderLlms());
    const out = join(dir, 'salida');
    execFileSync('sh', [SCRIPT], {
      stdio: 'pipe',
      env: { PATH: process.env.PATH, ASADO_PLANTILLAS: dir, ASADO_PAGINAS: out, ASADO_INDEXACION_CONF: join(dir, 'conf'), ...env }
    });
    check({
      read: file => readFileSync(join(out, file), 'utf-8'),
      has: file => existsSync(join(out, file)),
      conf: readFileSync(join(dir, 'conf'), 'utf-8')
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const jsonLd = html => JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)[1]);

test('index.html sin procesar no se indexa', () => {
  assert.match(INDEX, /<meta name="robots" content="noindex, nofollow">/);
});

test('por defecto no se indexa nada', () => {
  for (const env of [{}, { ALLOW_INDEXING: 'false' }, { ALLOW_INDEXING: '' }, { ALLOW_INDEXING: 'cualquiera' }]) {
    run({ PUBLIC_BASE_URL: 'https://ide.ejemplo.edu', ...env }, ({ read, has, conf }) => {
      for (const page of PAGES) assert.match(read(`${page.file}.html`), /name="robots" content="noindex, nofollow"/);
      assert.match(read('robots.txt'), /User-agent: \*\nDisallow: \//);
      assert.ok(!has('sitemap.xml') && !has('llms.txt'));
      assert.ok(!conf.includes('""'), 'toda dirección lleva X-Robots-Tag');
    });
  }
});

test('el inicio explica qué significa asado', () => {
  const home = renderPage(INDEX, PAGES[0]);
  assert.equal(jsonLd(home).alternateName, SITE.fullName);
  assert.ok(/<meta name="description" content="([^"]*)"/.exec(home)[1].includes(SITE.fullName));
  assert.ok(/<noscript>[\s\S]*<\/noscript>/.exec(home)[0].includes(SITE.fullName));
  assert.ok(renderLlms().includes(SITE.fullName));
  // El inicio resalta las iniciales buscando el nombre en el primer párrafo.
  assert.ok(SITE.paragraphs[0].includes(SITE.fullName));
  assert.equal(SITE.fullName.replace(/[^A-Z]/g, '').toLowerCase(), 'asado');
});

test('activada: páginas públicas indexables, con su dirección', () => {
  run({ ALLOW_INDEXING: 'true', PUBLIC_BASE_URL: 'https://ide.ejemplo.edu/' }, ({ read }) => {
    for (const page of PAGES) {
      const html = read(`${page.file}.html`);
      assert.match(html, /name="robots" content="index, follow/);
      assert.ok(html.includes(`<link rel="canonical" href="https://ide.ejemplo.edu${page.path}">`));
      assert.ok(html.includes('<noscript>') && !html.includes('@@'));
      if (page.data) assert.equal(jsonLd(html).url, `https://ide.ejemplo.edu${page.path}`);
      assert.ok(read('sitemap.xml').includes(`<loc>https://ide.ejemplo.edu${page.path}</loc>`));
    }
    assert.match(read('robots.txt'), /Sitemap: https:\/\/ide\.ejemplo\.edu\/sitemap\.xml/);
    assert.ok(!read('robots.txt').includes('Disallow'));
    assert.ok(read('llms.txt').includes('(https://ide.ejemplo.edu/ide-c23)'));
  });
});

test('activada sin dirección pública, o con una inválida', () => {
  for (const url of ['', 'ide.ejemplo.edu', 'https://x"><script>', 'https://a|b']) {
    run({ ALLOW_INDEXING: 'true', PUBLIC_BASE_URL: url }, ({ read, has }) => {
      const html = read('index.html');
      assert.match(html, /name="robots" content="index, follow/);
      assert.ok(!html.includes('canonical') && !html.includes('@@') && !html.includes('og:image'));
      assert.equal(jsonLd(html).name, 'asado');
      assert.ok(!has('sitemap.xml') && !read('robots.txt').includes('Sitemap'));
      assert.ok(!read('llms.txt').includes('@@'));
    });
  }
});
