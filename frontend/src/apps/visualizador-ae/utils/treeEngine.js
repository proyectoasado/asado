// Motor puro de árboles binarios de búsqueda (ABB) y AVL. Igual que
// linkedListEngine.js: genera los pasos de la animación y el estado
// resultante, sin depender de Vue ni del DOM.
//
// El árbol se guarda como una lista de nodos { id, value } en preorden. Sin
// valores repetidos, insertar esa lista en orden (sin rotar) reconstruye
// exactamente la misma forma, también en un AVL.

import { cloneNodes, createNodeId, parseNodeValue } from './linkedListEngine.js';

export const TREE_OPTIONS = [
  {
    id: 'bst',
    label: 'Árbol binario de búsqueda (ABB)',
    shortLabel: 'ABB',
    description: 'Los menores van a la izquierda y los mayores a la derecha. No se balancea.'
  },
  {
    id: 'avl',
    label: 'Árbol AVL',
    shortLabel: 'AVL',
    description: 'ABB que se rebalancea con rotaciones: el factor de equilibrio de cada nodo es −1, 0 o +1.'
  }
];

export const TRAVERSALS = [
  { id: 'inorder', label: 'Inorden', description: 'Izquierda, raíz, derecha: los valores salen ordenados.' },
  { id: 'preorder', label: 'Preorden', description: 'Raíz, izquierda, derecha.' },
  { id: 'postorder', label: 'Postorden', description: 'Izquierda, derecha, raíz.' },
  { id: 'levelorder', label: 'Por niveles', description: 'De arriba hacia abajo y de izquierda a derecha, con una cola.' }
];

// Con qué nodo se reemplaza al eliminar uno que tiene dos hijos.
export const REPLACEMENTS = [
  { id: 'successor', label: 'Menor de los mayores', description: 'El mínimo del subárbol derecho.' },
  { id: 'predecessor', label: 'Mayor de los menores', description: 'El máximo del subárbol izquierdo.' }
];

// El mismo límite valida el backend (apps/visualizador-ae/workspaces.js).
export const MAX_TREE_NODES = 63;

export const DEFAULT_TREE_CONFIG = { valueType: 'int', replacement: 'successor' };

export function isTreeStructure(type) {
  return TREE_OPTIONS.some((t) => t.id === type);
}

export function normalizeTreeConfig(cfg) {
  return {
    valueType: cfg?.valueType === 'text' ? 'text' : 'int',
    replacement: cfg?.replacement === 'predecessor' ? 'predecessor' : 'successor'
  };
}

// ---------------------------------------------------------------------------
// Árbol: { root: id|null, nodes: Map(id -> { id, value, left, right, h, fe }) }
// h: altura (una hoja tiene 0 y NULL, −1). fe: altura(izq) − altura(der).
// ---------------------------------------------------------------------------

const heightOf = (tree, id) => (id ? tree.nodes.get(id).h : -1);

function updateNode(tree, id) {
  const n = tree.nodes.get(id);
  const l = heightOf(tree, n.left);
  const r = heightOf(tree, n.right);
  n.h = 1 + Math.max(l, r);
  n.fe = l - r;
  return n;
}

/** Arma el árbol insertando la lista en orden, sin rotar. Ignora repetidos. */
export function buildTree(list) {
  const tree = { root: null, nodes: new Map() };
  for (const { id, value } of list || []) {
    const node = { id, value, left: null, right: null, h: 0, fe: 0 };
    if (!tree.root) {
      tree.root = id;
      tree.nodes.set(id, node);
      continue;
    }
    let curr = tree.nodes.get(tree.root);
    while (curr) {
      if (value === curr.value) break;
      const side = value < curr.value ? 'left' : 'right';
      if (!curr[side]) {
        curr[side] = id;
        tree.nodes.set(id, node);
        break;
      }
      curr = tree.nodes.get(curr[side]);
    }
  }
  // Un hijo siempre se inserta después que su padre: de atrás para adelante
  // las alturas de los hijos ya están calculadas.
  for (const id of [...tree.nodes.keys()].reverse()) updateNode(tree, id);
  return tree;
}

/** Nodos { id, value } en preorden: el formato en que se guarda el árbol. */
export function toPreorder(tree) {
  const out = [];
  const visit = (id) => {
    if (!id) return;
    const n = tree.nodes.get(id);
    out.push({ id: n.id, value: n.value });
    visit(n.left);
    visit(n.right);
  };
  visit(tree.root);
  return out;
}

export function isBalanced(list) {
  return [...buildTree(list).nodes.values()].every((n) => Math.abs(n.fe) <= 1);
}

/** Nodos de un AVL con los mismos valores, insertados en el orden de la lista. */
export function rebuildAsAvl(list) {
  let nodes = [];
  for (const { id, value } of list || []) {
    const ctx = createContext(nodes, true);
    insertNode(ctx, { id, value });
    nodes = toPreorder(ctx.tree);
  }
  return nodes;
}

// ---------------------------------------------------------------------------
// Pasos
// ---------------------------------------------------------------------------

function createContext(list, avl) {
  const ctx = { tree: buildTree(list), avl, steps: [], place: {} };
  relocate(ctx);
  return ctx;
}

// Lugar de cada nodo en el dibujo: columna según el inorden y nivel. Se
// recalcula solo cuando los punteros vuelven a formar un árbol; en medio de
// una rotación los nodos quedan donde estaban y se mueven las flechas.
function relocate(ctx) {
  const place = {};
  let col = 0;
  const visit = (id, depth) => {
    if (!id) return;
    const n = ctx.tree.nodes.get(id);
    visit(n.left, depth + 1);
    place[id] = { col, depth };
    col += 1;
    visit(n.right, depth + 1);
  };
  visit(ctx.tree.root, 0);
  ctx.place = place;
}

/**
 * Agrega un paso con el estado actual.
 * changed: [idOrigen, 'left'|'right'], el puntero recién asignado.
 */
function emit(ctx, message, { pointers = {}, highlights = {}, floating = null, changed = null, stats = [] } = {}) {
  const nodes = [];
  const edges = [];
  for (const [id, spot] of Object.entries(ctx.place)) {
    const n = ctx.tree.nodes.get(id);
    nodes.push({ id, value: n.value, col: spot.col, depth: spot.depth, h: n.h, fe: n.fe });
    for (const side of ['left', 'right']) {
      if (!n[side] || !ctx.place[n[side]]) continue;
      edges.push({ from: id, side, to: n[side], changed: changed?.[0] === id && changed?.[1] === side });
    }
  }
  ctx.steps.push({
    nodes,
    edges,
    message,
    showBalance: ctx.avl,
    // Nombre del puntero -> id del nodo.
    pointers: { ...(ctx.tree.root ? { raíz: ctx.tree.root } : {}), ...pointers },
    highlights: { ...highlights },
    // Nodo nuevo todavía sin enlazar, encima de "over".
    floatingNode: floating ? { ...floating } : null,
    // [{ label, value }] sobre el visor (salida y pila o cola del recorrido).
    stats
  });
}

const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
// Altura de un hijo en la cuenta del FE; la de NULL (−1), entre paréntesis al restar.
const heightText = (tree, id, subtracted) => (id ? `${heightOf(tree, id)}` : subtracted ? '(−1)' : '−1');
const sideName = (side) => (side === 'left' ? 'izq' : 'der');
const sideText = (side) => (side === 'left' ? 'la izquierda' : 'la derecha');
const plural = (n) => `${n} nodo${n === 1 ? '' : 's'}`;

// Baja desde la raíz comparando. Devuelve el nodo (o null) y el camino de
// ancestros, de la raíz al padre.
function descend(ctx, value, floating = null) {
  const path = [];
  let id = ctx.tree.root;
  while (id) {
    const n = ctx.tree.nodes.get(id);
    const view = { pointers: { curr: id }, floating: floating && { ...floating, over: id } };
    if (value === n.value) {
      emit(ctx, `Comparamos ${value} con ${n.value}: son iguales.`, { ...view, highlights: { [id]: 'found' } });
      return { id, path };
    }
    const side = value < n.value ? 'left' : 'right';
    emit(
      ctx,
      `Comparamos ${value} con ${n.value}: es ${side === 'left' ? 'menor' : 'mayor'}, `
        + (n[side] ? `vamos a ${sideText(side)}.` : `pero curr->${sideName(side)} es NULL.`),
      { ...view, highlights: { [id]: 'active' } }
    );
    path.push(id);
    id = n[side];
  }
  return { id: null, path };
}

// Cambia el puntero que llegaba a "from" (en su padre o en la raíz) para que
// apunte a "to". Devuelve cómo se escribe y qué enlace cambió.
function relink(ctx, parentId, from, to) {
  if (!parentId) {
    ctx.tree.root = to;
    return { text: 'raíz', changed: null };
  }
  const parent = ctx.tree.nodes.get(parentId);
  const side = parent.left === from ? 'left' : 'right';
  parent[side] = to;
  return { text: `(${parent.value})->${sideName(side)}`, changed: [parentId, side] };
}

// Rotación simple sobre p; dir es el lado hacia el que baja p. Devuelve el id
// del nodo que queda arriba.
function rotate(ctx, pId, dir, parentId) {
  const up = dir === 'right' ? 'left' : 'right';
  const p = ctx.tree.nodes.get(pId);
  const qId = p[up];
  const q = ctx.tree.nodes.get(qId);
  const middle = q[dir];
  const view = { pointers: { p: pId, q: qId }, highlights: { [pId]: 'active', [qId]: 'new' } };

  emit(ctx, `Rotación simple a ${sideText(dir)} sobre ${p.value}: sube ${q.value} (q) y baja ${p.value} (p).`, view);
  p[up] = middle;
  emit(
    ctx,
    `p->${sideName(up)} = q->${sideName(dir)}: `
      + (middle ? `el subárbol de ${ctx.tree.nodes.get(middle).value} pasa a ${p.value}.` : 'queda en NULL.'),
    { ...view, changed: [pId, up] }
  );
  q[dir] = pId;
  emit(ctx, `q->${sideName(dir)} = p: ${p.value} pasa a ser hijo de ${q.value}.`, { ...view, changed: [qId, dir] });
  const link = relink(ctx, parentId, pId, qId);
  emit(ctx, `${link.text} = q: ${q.value} ocupa el lugar que tenía ${p.value}.`, { ...view, changed: link.changed });
  updateNode(ctx.tree, pId);
  updateNode(ctx.tree, qId);
  relocate(ctx);
  emit(
    ctx,
    `Actualizamos las alturas: ${p.value} tiene FE ${signed(p.fe)} y ${q.value}, FE ${signed(q.fe)}.`,
    view
  );
  return qId;
}

function rebalance(ctx, id, parentId) {
  const n = ctx.tree.nodes.get(id);
  const heavy = n.fe > 0 ? 'left' : 'right';
  const light = heavy === 'left' ? 'right' : 'left';
  const child = ctx.tree.nodes.get(n[heavy]);
  // Doble solo si el hijo está cargado para el lado contrario; con FE 0
  // (posible al eliminar) alcanza la simple.
  const double = heavy === 'left' ? child.fe < 0 : child.fe > 0;
  const names = { left: 'izquierda', right: 'derecha' };
  const kase = `${names[heavy]}-${names[double ? light : heavy]}`;
  emit(
    ctx,
    `${n.value} está desbalanceado (FE ${signed(n.fe)}) y ${child.value} tiene FE ${signed(child.fe)}: `
      + `caso ${kase}, rotación ${double ? 'doble' : 'simple'}.`,
    { highlights: { [id]: 'removing', [child.id]: 'active' } }
  );
  if (double) rotate(ctx, child.id, heavy, id);
  return rotate(ctx, id, light, parentId);
}

// AVL: vuelve por los ancestros actualizando alturas y rotando donde haga
// falta. Si la altura de un subárbol no cambió, los de arriba siguen igual.
function retrace(ctx, path) {
  for (let i = path.length - 1; i >= 0; i -= 1) {
    const id = path[i];
    const before = heightOf(ctx.tree, id);
    const n = updateNode(ctx.tree, id);
    emit(
      ctx,
      `Volvemos a ${n.value}: altura ${n.h}, FE = altura izq − altura der = `
        + `${heightText(ctx.tree, n.left, false)} − ${heightText(ctx.tree, n.right, true)} = ${signed(n.fe)}.`,
      { pointers: { curr: id }, highlights: { [id]: 'active' } }
    );
    const top = Math.abs(n.fe) > 1 ? rebalance(ctx, id, i > 0 ? path[i - 1] : null) : id;
    if (heightOf(ctx.tree, top) === before) {
      if (i > 0) {
        emit(ctx, 'La altura de este subárbol no cambió: sus ancestros siguen balanceados.', {
          highlights: { [top]: 'found' }
        });
      }
      return;
    }
  }
}

// ---------------------------------------------------------------------------
// Operaciones
// ---------------------------------------------------------------------------

/** Inserta { id, value }. Devuelve false si el valor ya estaba. */
function insertNode(ctx, { id, value }) {
  const { tree } = ctx;
  const floating = { id, value, over: tree.root };
  const add = () => tree.nodes.set(id, { id, value, left: null, right: null, h: 0, fe: 0 });

  if (!tree.root) {
    emit(ctx, `El árbol está vacío (raíz = NULL). Creamos el nodo ${value} (nuevo).`, { floating });
    add();
    tree.root = id;
    relocate(ctx);
    emit(ctx, 'raíz = nuevo.', { highlights: { [id]: 'new' } });
    return true;
  }

  emit(ctx, `Creamos el nodo ${value} (nuevo) y buscamos su lugar desde la raíz.`, { floating });
  const { id: found, path } = descend(ctx, value, floating);
  if (found) {
    emit(ctx, `${value} ya está en el árbol: no se insertan valores repetidos.`, {
      pointers: { curr: found },
      highlights: { [found]: 'found' }
    });
    return false;
  }
  const parentId = path[path.length - 1];
  const side = value < tree.nodes.get(parentId).value ? 'left' : 'right';
  add();
  tree.nodes.get(parentId)[side] = id;
  relocate(ctx);
  emit(ctx, `curr->${sideName(side)} = nuevo: ${value} queda como hoja.`, {
    pointers: { curr: parentId },
    highlights: { [id]: 'new' },
    changed: [parentId, side]
  });
  if (ctx.avl) retrace(ctx, path);
  emit(ctx, `${value} insertado.`, { highlights: { [id]: 'new' } });
  return true;
}

/** Elimina un valor. Devuelve false si no estaba. */
function removeNode(ctx, value, replacement) {
  const { tree } = ctx;
  const { id: targetId, path } = descend(ctx, value);
  if (!targetId) {
    emit(ctx, `${value} no está en el árbol: no hay nada para eliminar.`);
    return false;
  }
  const target = tree.nodes.get(targetId);
  let doomedId = targetId;

  if (target.left && target.right) {
    // Dos hijos: se copia el valor del reemplazo y se elimina ese nodo, que
    // tiene a lo sumo un hijo.
    const first = replacement === 'predecessor' ? 'left' : 'right';
    const then = first === 'left' ? 'right' : 'left';
    const what = REPLACEMENTS.find((r) => r.id === replacement).label.toLowerCase();
    emit(ctx, `${value} tiene dos hijos: lo reemplazamos por el ${what}.`, {
      pointers: { curr: targetId },
      highlights: { [targetId]: 'removing' }
    });
    path.push(targetId);
    doomedId = target[first];
    for (;;) {
      const n = tree.nodes.get(doomedId);
      const next = n[then];
      emit(
        ctx,
        next
          ? `Buscamos el ${what}: desde ${n.value} seguimos por ${sideText(then)}.`
          : `${n.value} no tiene hijo por ${sideText(then)}: es el ${what}.`,
        {
          pointers: { curr: targetId, reemp: doomedId },
          highlights: { [targetId]: 'removing', [doomedId]: next ? 'active' : 'found' }
        }
      );
      if (!next) break;
      path.push(doomedId);
      doomedId = next;
    }
    target.value = tree.nodes.get(doomedId).value;
    emit(ctx, `curr->dato = reemp->dato: ${target.value} pasa al lugar de ${value}.`, {
      pointers: { curr: targetId, reemp: doomedId },
      highlights: { [targetId]: 'new', [doomedId]: 'removing' }
    });
  }

  const doomed = tree.nodes.get(doomedId);
  const childId = doomed.left || doomed.right;
  const name = doomedId === targetId ? 'curr' : 'reemp';
  const view = { pointers: { [name]: doomedId }, highlights: { [doomedId]: 'removing' } };
  emit(
    ctx,
    childId
      ? `${name} tiene un solo hijo: ${tree.nodes.get(childId).value} va a ocupar su lugar.`
      : `${name} es una hoja: se desenlaza directamente.`,
    view
  );
  const link = relink(ctx, path[path.length - 1] || null, doomedId, childId);
  emit(
    ctx,
    childId
      ? `${link.text} = ${name}->${sideName(doomed.left ? 'left' : 'right')}.`
      : `${link.text} = NULL.`,
    { ...view, changed: link.changed }
  );
  tree.nodes.delete(doomedId);
  relocate(ctx);
  emit(ctx, `Liberamos el nodo: free(${name}).`);
  if (ctx.avl) retrace(ctx, path);
  emit(ctx, tree.root ? `${value} eliminado.` : `${value} eliminado: el árbol quedó vacío (raíz = NULL).`);
  return true;
}

function searchValue(ctx, value) {
  if (!ctx.tree.root) {
    emit(ctx, 'El árbol está vacío (raíz = NULL).');
    return;
  }
  const { id, path } = descend(ctx, value);
  const compared = path.length + (id ? 1 : 0);
  emit(
    ctx,
    `${value} ${id ? 'está' : 'no está'} en el árbol: se comparó con ${plural(compared)} de ${ctx.tree.nodes.size}.`,
    id ? { pointers: { curr: id }, highlights: { [id]: 'found' } } : {}
  );
}

function traverse(ctx, order) {
  const { tree } = ctx;
  const { label } = TRAVERSALS.find((t) => t.id === order);
  if (!tree.root) {
    emit(ctx, 'El árbol está vacío (raíz = NULL).');
    return;
  }
  const valueOf = (id) => tree.nodes.get(id).value;
  const visited = [];
  const output = () => ({ label: 'Salida', value: visited.map(valueOf).join(', ') || '—' });
  const marks = () => Object.fromEntries(visited.map((id) => [id, 'found']));
  const visit = (id, extra) => {
    visited.push(id);
    emit(ctx, `${label}: visitamos ${valueOf(id)}.`, {
      pointers: { curr: id },
      highlights: { ...marks(), [id]: 'active' },
      stats: [output(), extra]
    });
  };

  if (order === 'levelorder') {
    const queue = [tree.root];
    const queueStat = () => ({ label: 'Cola', value: queue.map(valueOf).join(', ') || 'vacía' });
    emit(ctx, 'Por niveles: encolamos la raíz.', { stats: [output(), queueStat()] });
    while (queue.length) {
      const id = queue.shift();
      const n = tree.nodes.get(id);
      queue.push(...[n.left, n.right].filter(Boolean));
      visit(id, queueStat());
    }
  } else {
    // La pila de llamadas recursivas es el camino de la raíz al nodo.
    const walk = (id, stack) => {
      if (!id) return;
      const n = tree.nodes.get(id);
      const calls = [...stack, id];
      const see = () => visit(id, { label: 'Pila de llamadas', value: calls.map(valueOf).join(' → ') });
      if (order === 'preorder') see();
      walk(n.left, calls);
      if (order === 'inorder') see();
      walk(n.right, calls);
      if (order === 'postorder') see();
    };
    walk(tree.root, []);
  }
  emit(ctx, `${label} completo: ${plural(visited.length)}.`, { highlights: marks(), stats: [output()] });
}

const SAMPLES = {
  int: [50, 30, 70, 20, 40, 60, 80],
  text: ['mate', 'carne', 'sal', 'asado', 'fuego', 'pan', 'vino']
};

/** Lista de nodos (en preorden) del árbol de ejemplo. */
export function sampleTree(valueType) {
  const values = SAMPLES[valueType === 'text' ? 'text' : 'int'];
  return toPreorder(buildTree(values.map((value) => ({ id: createNodeId(), value }))));
}

/**
 * Ejecuta una operación.
 * @returns {{ ok: boolean, error?: string, nodes: Array, steps: Array, mutates: boolean, label: string, params: object }}
 */
export function runTreeOperation({ nodes, structureType, config, op, params = {} }) {
  const cfg = normalizeTreeConfig(config);
  const ctx = createContext(nodes, structureType === 'avl');
  const done = (mutates, label, outParams = {}) => ({
    ok: true, nodes: toPreorder(ctx.tree), steps: ctx.steps, mutates, label, params: outParams
  });

  if (op === 'traverse') {
    const order = TRAVERSALS.find((t) => t.id === params.order);
    if (!order) return { ok: false, error: 'Recorrido desconocido.' };
    traverse(ctx, order.id);
    return done(false, `Recorrer: ${order.label}`);
  }
  if (op === 'clear') {
    const had = Boolean(ctx.tree.root);
    if (had) {
      emit(ctx, 'Liberamos todos los nodos en postorden: primero los hijos y después cada padre.', {
        highlights: Object.fromEntries([...ctx.tree.nodes.keys()].map((id) => [id, 'removing']))
      });
      ctx.tree = buildTree([]);
      relocate(ctx);
    }
    emit(ctx, had ? 'Árbol vaciado: raíz = NULL.' : 'El árbol ya estaba vacío.');
    return done(had, 'Vaciar árbol');
  }
  if (!['insert', 'remove', 'search'].includes(op)) return { ok: false, error: 'Operación desconocida.' };

  const parsed = parseNodeValue(params.value, cfg.valueType);
  if (!parsed.ok) return parsed;
  const { value } = parsed;
  if (op === 'insert') {
    const exists = [...ctx.tree.nodes.values()].some((n) => n.value === value);
    if (!exists && ctx.tree.nodes.size >= MAX_TREE_NODES) {
      return { ok: false, error: `Límite máximo alcanzado (${MAX_TREE_NODES} nodos).` };
    }
    return done(insertNode(ctx, { id: createNodeId(), value }), `Insertar: ${value}`, { value });
  }
  if (op === 'remove') {
    // Cada eliminación guarda su criterio: al repetirla se ve igual aunque
    // después se cambie la opción del panel.
    const { replacement } = normalizeTreeConfig({ replacement: params.replacement ?? cfg.replacement });
    return done(removeNode(ctx, value, replacement), `Eliminar: ${value}`, { value, replacement });
  }
  searchValue(ctx, value);
  return done(false, `Buscar: ${value}`, { value });
}

export function buildIdleTreeStep(nodes, structureType) {
  const ctx = createContext(cloneNodes(nodes), structureType === 'avl');
  const { tree } = ctx;
  const name = TREE_OPTIONS.find((t) => t.id === structureType)?.shortLabel || 'Árbol';
  emit(
    ctx,
    tree.root
      ? `${name} con ${plural(tree.nodes.size)} y altura ${heightOf(tree, tree.root)}.`
      : 'Árbol vacío (raíz = NULL).'
  );
  return ctx.steps[0];
}
