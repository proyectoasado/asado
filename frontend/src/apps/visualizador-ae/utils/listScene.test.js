import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { buildIdleStep, runOperation } from './linkedListEngine.js';
import { buildListScene, makePalette, sceneToSvg } from './listScene.js';

const palette = makePalette(() => '', false);
const nodes = [10, 25, 42].map((value, i) => ({ id: `n${i}`, value }));
const texts = (scene) => scene.items.filter((it) => it.type === 'text').map((it) => it.text);

describe('escena de la lista para el canvas y las descargas', () => {
  test('lista vacía: head y tail apuntan a NULL', () => {
    const scene = buildListScene(buildIdleStep([], 'singly_linked', { hasTail: true }), {
      structureType: 'singly_linked',
      hasTail: true
    });
    assert.deepEqual(texts(scene).filter((t) => t !== 'NULL'), ['head', 'tail']);
    assert.equal(texts(scene).filter((t) => t === 'NULL').length, 2);
    assert.match(scene.description, /head = NULL, tail = NULL/);
  });

  test('simple: valores, índices, head, tail y NULL al final', () => {
    const step = buildIdleStep(nodes, 'singly_linked', { hasTail: true });
    const scene = buildListScene(step, { structureType: 'singly_linked', hasTail: true });
    const t = texts(scene);
    for (const v of ['10', '25', '42', '[0]', '[2]', 'head ↓', '↑ tail', 'NULL']) assert.ok(t.includes(v), v);
    assert.equal(scene.description, 'Lista: head → 10 → 25 → 42 → NULL.');
    assert.ok(scene.content.w > 0 && scene.content.h > 0);
  });

  test('doble: celdas prev y NULL a ambos lados; circular: lazo de vuelta sin NULL', () => {
    const doubly = buildListScene(buildIdleStep(nodes, 'doubly_linked', {}), {
      structureType: 'doubly_linked',
      hasTail: false
    });
    assert.equal(texts(doubly).filter((t) => t === 'prev').length, 3);
    assert.equal(texts(doubly).filter((t) => t === 'NULL').length, 2);

    const circular = buildListScene(buildIdleStep(nodes, 'circular_singly_linked', {}), {
      structureType: 'circular_singly_linked',
      hasTail: false
    });
    assert.ok(!texts(circular).includes('NULL'));
    assert.equal(circular.items.filter((it) => it.type === 'path').length, 1);
    assert.match(circular.description, /vuelve a head/);
  });

  test('el nodo nuevo en preparación aparece y el área reservada no cambia', () => {
    const res = runOperation({
      nodes,
      structureType: 'singly_linked',
      config: { valueType: 'int', hasTail: true },
      op: 'insertAt',
      params: { value: 99, index: 1 }
    });
    assert.ok(res.ok, res.error);
    const withFloating = res.steps.find((s) => s.floatingNode);
    assert.ok(withFloating);
    const opts = { structureType: 'singly_linked', hasTail: true };
    const a = buildListScene(withFloating, opts);
    const b = buildListScene({ ...withFloating, floatingNode: null }, opts);
    assert.ok(texts(a).includes('99'));
    assert.equal(a.layout.y, b.layout.y);
    assert.equal(a.layout.h, b.layout.h);
  });

  test('SVG transparente, recortado al contenido y con el texto escapado', () => {
    const step = buildIdleStep([{ id: 'x', value: 'a<&>"' }], 'singly_linked', { hasTail: false });
    const scene = buildListScene(step, { structureType: 'singly_linked', hasTail: false });
    const svg = sceneToSvg(scene, palette, '"Fira Code", monospace');
    const { x, y, w, h } = scene.content;
    assert.ok(svg.includes(`viewBox="${x} ${y} ${w} ${h}"`));
    assert.ok(svg.includes('a&lt;&amp;&gt;&quot;'));
    assert.ok(!svg.includes('a<&>'));
    assert.ok(svg.includes("font-family=\"'Fira Code', monospace\""));
    // Sin rectángulo de fondo: el primero que aparece es parte del dibujo.
    assert.ok(!/<rect[^>]*width="100%"/.test(svg));
    // rgba() se exporta como color + opacidad.
    assert.ok(svg.includes('fill-opacity="0.22"'));
    assert.ok(!svg.includes('rgba('));
  });
});

describe('colores de la descarga', () => {
  test('THEME_VARS coincide con las variables de style.css', async () => {
    const { readFileSync } = await import('node:fs');
    const { THEME_VARS } = await import('./listScene.js');
    const css = readFileSync(new URL('../../../assets/style.css', import.meta.url), 'utf8');
    const block = (selector) => {
      const start = css.indexOf(`${selector} {`);
      assert.ok(start >= 0, selector);
      return css.slice(start, css.indexOf('}', start));
    };
    const varsOf = (text) =>
      Object.fromEntries([...text.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
    const dark = varsOf(block(':root'));
    const light = { ...dark, ...varsOf(block('body.light-theme')) };
    for (const [theme, all] of [['dark', dark], ['light', light]]) {
      for (const [name, value] of Object.entries(THEME_VARS[theme])) {
        assert.equal(value, all[name], `${theme} ${name}`);
      }
    }
  });

  test('claros y oscuros dan paletas distintas', async () => {
    const { themePalette } = await import('./listScene.js');
    const light = themePalette('light');
    const dark = themePalette('dark');
    assert.equal(light.text, '#1e1e1e');
    assert.equal(dark.text, '#f7f4f0');
    assert.equal(light.tailText, '#c2410c');
    assert.equal(dark.tailText, '#fb923c');
  });
});

describe('animación entre pasos', () => {
  const opts = { structureType: 'singly_linked', hasTail: false };
  const insert = runOperation({
    nodes,
    structureType: 'singly_linked',
    config: { valueType: 'int', hasTail: false },
    op: 'insertAt',
    params: { index: 1, value: 99 }
  });

  test('la punta de una flecha reasignada viaja del destino viejo al nuevo', async () => {
    const { layoutStep, renderFrame } = await import('./listScene.js');
    // Paso "curr->next = nuevo": n0->next pasa de n1 al nuevo.
    const k = insert.steps.findIndex((s) => s.message.startsWith('curr->next = nuevo'));
    assert.ok(k > 0);
    const a = layoutStep(insert.steps[k - 1], opts);
    const b = layoutStep(insert.steps[k], opts);
    const tipOf = (items) => {
      // La línea resaltada es el enlace recién cambiado.
      const line = items.find((it) => it.type === 'line' && it.stroke === 'edgeHighlight');
      return { x: line.x2, y: line.y2 };
    };
    const start = tipOf(renderFrame(a, b, 0));
    const middle = tipOf(renderFrame(a, b, 0.5));
    const end = tipOf(renderFrame(a, b, 1));
    // Empieza en n1 (en la fila) y termina en el nuevo (arriba).
    assert.ok(start.y > end.y);
    assert.ok(middle.y < start.y && middle.y > end.y);
  });

  test('el nodo nuevo baja a la fila y el eliminado se desvanece', async () => {
    const { layoutStep, renderFrame } = await import('./listScene.js');
    const last = insert.steps.length - 1;
    const a = layoutStep(insert.steps[last - 1], opts);
    const b = layoutStep(insert.steps[last], opts);
    const newId = insert.nodes[1].id;
    assert.equal(a.nodes[newId].place, 'above');
    assert.equal(b.nodes[newId].place, 'row');
    const valueY = (items) => items.find((it) => it.type === 'text' && it.text === '99').y;
    const y0 = valueY(renderFrame(a, b, 0));
    const y5 = valueY(renderFrame(a, b, 0.5));
    const y1 = valueY(renderFrame(a, b, 1));
    assert.ok(y0 < y5 && y5 < y1);

    const removal = runOperation({
      nodes,
      structureType: 'singly_linked',
      config: { valueType: 'int', hasTail: false },
      op: 'removeAt',
      params: { index: 1 }
    });
    const r = removal.steps.length - 1;
    const ra = layoutStep(removal.steps[r - 1], opts);
    const rb = layoutStep(removal.steps[r], opts);
    assert.equal(ra.nodes.n1.place, 'below');
    assert.equal(rb.nodes.n1, undefined);
    const alphaOf25 = (items) => items.find((it) => it.type === 'text' && it.text === '25').alpha;
    assert.ok(alphaOf25(renderFrame(ra, rb, 0.5)) < 1);
    // Ninguna flecha se vuelve lazo a mitad de camino en una lista simple.
    for (const t of [0.25, 0.5, 0.75]) {
      assert.ok(!renderFrame(ra, rb, t).some((it) => it.type === 'path'));
    }
  });
});
