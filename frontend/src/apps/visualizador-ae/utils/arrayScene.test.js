import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { buildArrayScene, layoutArrayStep, renderArrayFrame } from './arrayScene.js';
import { makePalette, sceneToSvg } from './listScene.js';
import { buildIdleArrayStep, runSort } from './sortingEngine.js';

const arr = (values) => values.map((value, i) => ({ id: `e${i}`, value }));
const texts = (items) => items.filter((it) => it.type === 'text').map((it) => it.text);

describe('escena del arreglo de ordenamiento', () => {
  test('celdas con valor e índice, barras proporcionales y descripción', () => {
    const scene = buildArrayScene(buildIdleArrayStep(arr([10, 40, 20])));
    const t = texts(scene.items);
    for (const v of ['10', '40', '20', '[0]', '[1]', '[2]']) assert.ok(t.includes(v), v);
    assert.equal(scene.description, 'Arreglo: [10, 40, 20].');
    const { e0, e1 } = scene.model.cells;
    // Proporcional al valor (sobre una altura mínima de 6).
    assert.ok(Math.abs((e1.barH - 6) - 4 * (e0.barH - 6)) < 0.01);
    // Con negativos la barra más baja es la del mínimo.
    const neg = layoutArrayStep(buildIdleArrayStep(arr([-5, 0, 5])));
    assert.ok(neg.cells.e0.barH < neg.cells.e1.barH && neg.cells.e1.barH < neg.cells.e2.barH);
    // Se puede exportar.
    assert.ok(sceneToSvg(scene, makePalette(() => '', false), 'monospace').includes('[2]'));
  });

  test('en un intercambio los elementos cruzan sin superponerse', () => {
    const res = runSort({ nodes: arr([30, 10]), algorithm: 'bubble' });
    const k = res.steps.findIndex((s) => /Intercambiamos/.test(s.message));
    const a = layoutArrayStep(res.steps[k - 1]);
    const b = layoutArrayStep(res.steps[k]);
    assert.ok(b.cells.e0.x > a.cells.e0.x);
    const valueAt = (items, v) => items.find((it) => it.type === 'text' && it.text === v);
    const mid = renderArrayFrame(a, b, 0.5);
    // El que va a la derecha (30) pasa por debajo del otro.
    assert.ok(valueAt(mid, '30').y > valueAt(mid, '10').y + 20);
    assert.equal(valueAt(renderArrayFrame(a, b, 1), '30').y, valueAt(renderArrayFrame(a, b, 1), '10').y);
  });

  test('inserción: la key baja, con su etiqueta, y los marcadores i y j', () => {
    const res = runSort({ nodes: arr([5, 2, 9]), algorithm: 'insertion' });
    const step = res.steps.find((s) => s.lifted);
    const model = layoutArrayStep(step);
    const key = model.cells[step.lifted.id];
    const others = Object.values(model.cells).filter((c) => c.id !== step.lifted.id);
    assert.ok(others.every((c) => key.y > c.y));
    assert.equal(key.showBar, 0);
    assert.equal(model.badges.key.text, '↑ key');
    assert.ok(model.badges.i && model.badges.j);
    // La franja de la key se reserva durante toda la inserción.
    const firstPartial = layoutArrayStep(res.steps[0]);
    assert.equal(firstPartial.layout.h, model.layout.h);
  });
});

describe('desplazamientos de inserción', () => {
  test('el elemento que se corre no baja (no choca con la key)', () => {
    const res = runSort({ nodes: arr([5, 2]), algorithm: 'insertion' });
    const k = res.steps.findIndex((s) => /se desplaza/.test(s.message));
    const a = layoutArrayStep(res.steps[k - 1]);
    const b = layoutArrayStep(res.steps[k]);
    const mid = renderArrayFrame(a, b, 0.5);
    const five = mid.find((it) => it.type === 'text' && it.text === '5');
    assert.equal(five.y, a.cells.e0.y + 20);
  });
});
