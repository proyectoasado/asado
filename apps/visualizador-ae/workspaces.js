'use strict';

// Persistencia de archivos / sesiones del Visualizador Algoritmos y Estructuras.
// Cada cuenta (o invitado durante su sesión) tiene sus propios workspaces en
// la base visualizador_ae_app.

const express = require('express');

const WORKSPACES_MAX = 50;
const RESTORE_MAX = 20;
const NAME_MAX_LENGTH = 120;
const MAX_NODES = 200;
const MAX_HISTORY = 500;
const TEXT_VALUE_MAX_LENGTH = 6;
const INT_MIN = -999999999;
const INT_MAX = 999999999;

const ALLOWED_STRUCTURES = new Set([
  'singly_linked',
  'doubly_linked',
  'circular_singly_linked',
  'array_sort',
  'bst',
  'avl',
  'heap',
  'top_k',
  'graph',
  'hash_table'
]);

// Árboles binarios de búsqueda y AVL: los nodos se guardan en preorden, sin
// repetidos, y al insertarlos en ese orden se reconstruye la misma forma.
const TREE_STRUCTURES = new Set(['bst', 'avl']);
const MAX_TREE_NODES = 63;
const TREE_REPLACEMENTS = new Set(['successor', 'predecessor']);

// Arreglo para algoritmos de ordenamiento: solo enteros y pocos elementos
// (los algoritmos cuadráticos generan del orden de n² pasos).
const ARRAY_STRUCTURES = new Set(['array_sort']);
const MAX_ARRAY_ELEMENTS = 30;
const SORT_ALGORITHMS = new Set(['selection', 'insertion', 'bubble']);
const SORT_ORDERS = new Set(['asc', 'desc']);

// Heap (cola de prioridad), guardado como su arreglo, y top-k, que guarda la
// entrada. Las claves son enteras.
const HEAP_KINDS = new Set(['min', 'max']);
const MAX_HEAP_NODES = 31;
const TOPK_ORDERS = new Set(['largest', 'smallest']);
const MAX_K = 15;

// Grafo, con sus listas de adyacencia dentro de cada vértice:
// { id, value, x, y, adj: [{ to, w }] }.
const MAX_VERTICES = 15;
const VERTEX_LABEL_MAX_LENGTH = 3;
const WEIGHT_LIMIT = 999;
const POSITION_LIMIT = 2000;

// Tabla hash de claves enteras, guardada como el arreglo de sus m casillas:
// { keys: [{ id, value }], deleted }. Con sondeo lineal cada casilla tiene a lo
// sumo una clave, y deleted marca una lápida. h(k) = k mod m.
const MIN_TABLE_SIZE = 3;
const MAX_TABLE_SIZE = 100;
const MAX_HASH_KEYS = 30;
const MIN_THRESHOLD = 0.5;
// Por método: umbral por defecto y máximo del factor de carga.
const COLLISION_METHODS = { chaining: { threshold: 1, max: 3 }, linear: { threshold: 0.7, max: 0.9 } };

function validateNodeValue(raw, valueType) {
  if (valueType === 'int') {
    if (typeof raw === 'number' && Number.isInteger(raw) && raw >= INT_MIN && raw <= INT_MAX) {
      return { ok: true, value: raw };
    }
    if (typeof raw === 'string' && /^-?\d+$/.test(raw.trim())) {
      const n = Number(raw.trim());
      if (Number.isInteger(n) && n >= INT_MIN && n <= INT_MAX) {
        return { ok: true, value: n };
      }
    }
    return { ok: false, error: 'Cada nodo debe tener un número entero válido.' };
  }
  if (typeof raw !== 'string' && !(typeof raw === 'number' && Number.isFinite(raw))) {
    return { ok: false, error: 'Cada nodo debe tener texto de entre 1 y 6 caracteres.' };
  }
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed.length > TEXT_VALUE_MAX_LENGTH) {
    return { ok: false, error: 'Cada nodo debe tener texto de entre 1 y 6 caracteres.' };
  }
  return { ok: true, value: trimmed };
}

function validThreshold(raw, max) {
  return typeof raw === 'number' && raw >= MIN_THRESHOLD && raw <= max;
}

function validResize(size) {
  return Number.isInteger(size) && size > MIN_TABLE_SIZE && size <= MAX_TABLE_SIZE;
}

function sanitizeConfig(raw, structureType) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'La configuración de la estructura es inválida.' };
  }
  const valueType = raw.valueType === 'text' ? 'text' : (raw.valueType === 'int' ? 'int' : null);
  if (!valueType) {
    return { ok: false, error: 'El tipo de dato debe ser "int" o "text".' };
  }
  if (ARRAY_STRUCTURES.has(structureType)) {
    if (valueType !== 'int') {
      return { ok: false, error: 'El arreglo de ordenamiento admite solo enteros.' };
    }
    // Últimas opciones elegidas en el panel (cada ejecución guarda las suyas).
    return {
      ok: true,
      value: {
        valueType,
        algorithm: SORT_ALGORITHMS.has(raw.algorithm) ? raw.algorithm : 'selection',
        earlyExit: raw.earlyExit === undefined ? true : Boolean(raw.earlyExit),
        order: SORT_ORDERS.has(raw.order) ? raw.order : 'asc'
      }
    };
  }
  if (structureType === 'heap' || structureType === 'top_k') {
    if (valueType !== 'int') {
      return { ok: false, error: 'Las claves del heap tienen que ser enteras.' };
    }
    if (structureType === 'heap') {
      return { ok: true, value: { valueType, kind: HEAP_KINDS.has(raw.kind) ? raw.kind : 'min' } };
    }
    return {
      ok: true,
      value: {
        valueType,
        k: Number.isInteger(raw.k) && raw.k >= 1 && raw.k <= MAX_K ? raw.k : 3,
        order: TOPK_ORDERS.has(raw.order) ? raw.order : 'largest'
      }
    };
  }
  if (structureType === 'graph') {
    return {
      ok: true,
      value: {
        valueType: 'text',
        directed: Boolean(raw.directed),
        weighted: Boolean(raw.weighted),
        view: raw.view === 'matrix' ? 'matrix' : 'lists'
      }
    };
  }
  if (structureType === 'hash_table') {
    if (valueType !== 'int') {
      return { ok: false, error: 'Las claves de la tabla hash tienen que ser enteras.' };
    }
    const collision = raw.collision === 'linear' ? 'linear' : 'chaining';
    const { threshold, max } = COLLISION_METHODS[collision];
    return {
      ok: true,
      value: {
        valueType,
        collision,
        threshold: validThreshold(raw.threshold, max) ? raw.threshold : threshold,
        // Tamaño elegido para la próxima redimensión; null, el sugerido.
        resizeTo: validResize(raw.resizeTo) ? raw.resizeTo : null
      }
    };
  }
  if (TREE_STRUCTURES.has(structureType)) {
    return {
      ok: true,
      value: {
        valueType,
        replacement: TREE_REPLACEMENTS.has(raw.replacement) ? raw.replacement : 'successor'
      }
    };
  }
  return {
    ok: true,
    value: {
      valueType,
      hasTail: Boolean(raw.hasTail)
    }
  };
}

function sanitizeNodes(rawNodes, valueType) {
  if (!Array.isArray(rawNodes)) {
    return { ok: false, error: 'La lista de nodos debe ser un arreglo.' };
  }
  if (rawNodes.length > MAX_NODES) {
    return { ok: false, error: `La estructura admite como máximo ${MAX_NODES} nodos.` };
  }
  const nodes = [];
  for (let i = 0; i < rawNodes.length; i += 1) {
    const item = rawNodes[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, error: 'Formato de nodo inválido.' };
    }
    const id = typeof item.id === 'string' || typeof item.id === 'number'
      ? String(item.id).slice(0, 64)
      : `n_${i + 1}`;
    const val = validateNodeValue(item.value, valueType);
    if (!val.ok) return val;
    nodes.push({ id, value: val.value });
  }
  return { ok: true, value: nodes };
}

// Nodos de un árbol (ya saneados): cantidad, sin repetidos y, en un AVL, que
// la forma que representan esté balanceada. Devuelve el error o null.
function treeError(nodes, structureType) {
  if (nodes.length > MAX_TREE_NODES) {
    return `El árbol admite como máximo ${MAX_TREE_NODES} nodos.`;
  }
  const tree = [];
  for (const { value } of nodes) {
    const node = { value, left: null, right: null, height: 1 };
    let curr = tree[0];
    while (curr) {
      if (curr.value === value) return 'El árbol no admite valores repetidos.';
      const side = value < curr.value ? 'left' : 'right';
      if (!curr[side]) {
        curr[side] = node;
        break;
      }
      curr = curr[side];
    }
    tree.push(node);
  }
  if (structureType !== 'avl') return null;
  // Cada hijo está después que su padre: de atrás para adelante, las alturas
  // de los hijos ya están calculadas.
  for (const node of tree.reverse()) {
    const left = node.left ? node.left.height : 0;
    const right = node.right ? node.right.height : 0;
    if (Math.abs(left - right) > 1) return 'El árbol AVL no está balanceado.';
    node.height = 1 + Math.max(left, right);
  }
  return null;
}

// Claves de un heap (ya saneadas): cantidad y propiedad de heap. Devuelve el
// error o null.
function heapError(nodes, kind) {
  if (nodes.length > MAX_HEAP_NODES) {
    return `El heap admite como máximo ${MAX_HEAP_NODES} claves.`;
  }
  const ok = nodes.every(({ value }, i) => {
    if (i === 0) return true;
    const parent = nodes[Math.floor((i - 1) / 2)].value;
    return kind === 'max' ? parent >= value : parent <= value;
  });
  return ok ? null : `El arreglo no cumple la propiedad de ${kind}-heap.`;
}

function sanitizeGraph(rawNodes, { directed, weighted }) {
  const fail = (error) => ({ ok: false, error });
  if (!Array.isArray(rawNodes)) return fail('Los vértices deben ser un arreglo.');
  if (rawNodes.length > MAX_VERTICES) return fail(`El grafo admite como máximo ${MAX_VERTICES} vértices.`);
  const byId = new Map();
  const labels = new Set();
  const coordinate = (raw) => (
    Number.isFinite(raw) ? Math.round(Math.min(POSITION_LIMIT, Math.max(-POSITION_LIMIT, raw))) : 0
  );
  for (const item of rawNodes) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return fail('Formato de vértice inválido.');
    const id = typeof item.id === 'string' ? item.id.slice(0, 64) : '';
    const value = typeof item.value === 'string' ? item.value.trim() : '';
    if (!id || byId.has(id)) return fail('Cada vértice requiere un identificador propio.');
    if (!value || value.length > VERTEX_LABEL_MAX_LENGTH || labels.has(value)) {
      return fail(`Cada vértice requiere una etiqueta distinta, de entre 1 y ${VERTEX_LABEL_MAX_LENGTH} caracteres.`);
    }
    labels.add(value);
    byId.set(id, { id, value, x: coordinate(item.x), y: coordinate(item.y), adj: [] });
  }
  const nodes = [...byId.values()];
  for (let i = 0; i < nodes.length; i += 1) {
    const rawAdj = rawNodes[i].adj ?? [];
    if (!Array.isArray(rawAdj)) return fail('La lista de adyacencia debe ser un arreglo.');
    const seen = new Set([nodes[i].id]);
    for (const edge of rawAdj) {
      const to = edge && typeof edge === 'object' ? edge.to : null;
      // Sin bucles, sin aristas repetidas y sin vértices inexistentes.
      if (!byId.has(to) || seen.has(to)) return fail('Lista de adyacencia inválida.');
      seen.add(to);
      const w = weighted ? edge.w : 1;
      if (!Number.isInteger(w) || Math.abs(w) > WEIGHT_LIMIT) {
        return fail(`Los pesos deben ser enteros entre -${WEIGHT_LIMIT} y ${WEIGHT_LIMIT}.`);
      }
      nodes[i].adj.push({ to, w });
    }
  }
  if (!directed) {
    for (const n of nodes) {
      for (const { to, w } of n.adj) {
        const back = byId.get(to).adj.find((e) => e.to === n.id);
        if (!back || back.w !== w) return fail('En un grafo no dirigido cada arista debe estar en las dos listas.');
      }
    }
  }
  return { ok: true, value: nodes };
}

// Casillas de una tabla hash: cada clave tiene que estar donde la busca el
// método (en la lista de h(k), o en un sondeo sin casillas vacías en el medio).
function sanitizeTable(rawSlots, { collision }) {
  const fail = (error) => ({ ok: false, error });
  if (!Array.isArray(rawSlots)) return fail('La tabla debe ser un arreglo de casillas.');
  // Archivo recién creado: la tabla vacía la arma el visualizador.
  if (!rawSlots.length) return { ok: true, value: [] };
  const m = rawSlots.length;
  if (m < MIN_TABLE_SIZE || m > MAX_TABLE_SIZE) return fail('La cantidad de casillas de la tabla es inválida.');
  const linear = collision === 'linear';
  const values = new Set();
  const slots = [];
  for (const item of rawSlots) {
    if (!item || typeof item !== 'object' || !Array.isArray(item.keys)) return fail('Formato de casilla inválido.');
    const res = sanitizeNodes(item.keys, 'int');
    if (!res.ok) return res;
    const deleted = Boolean(item.deleted);
    if (linear ? res.value.length + Number(deleted) > 1 : deleted) return fail('Formato de casilla inválido.');
    for (const { value } of res.value) {
      if (values.has(value)) return fail('La tabla hash no admite claves repetidas.');
      values.add(value);
    }
    slots.push({ keys: res.value, deleted });
  }
  if (values.size > MAX_HASH_KEYS) return fail(`La tabla hash admite como máximo ${MAX_HASH_KEYS} claves.`);
  for (let i = 0; i < m; i += 1) {
    for (const { value } of slots[i].keys) {
      let j = ((value % m) + m) % m;
      while (linear && j !== i && (slots[j].deleted || slots[j].keys.length)) j = (j + 1) % m;
      if (j !== i) return fail('Hay claves en una casilla que no les corresponde.');
    }
  }
  return { ok: true, value: slots };
}

// cleanNodes sanea la lista de nodos según el tipo de estructura.
function sanitizeState(rawState, cleanNodes) {
  if (!rawState || typeof rawState !== 'object' || Array.isArray(rawState)) {
    return { ok: false, error: 'El estado de la estructura es inválido.' };
  }
  const nodesRes = cleanNodes(rawState.nodes ?? []);
  if (!nodesRes.ok) return nodesRes;
  return { ok: true, value: { nodes: nodesRes.value } };
}

function sanitizeSnapshot(raw, cleanNodes) {
  if (raw === undefined || raw === null) return { ok: true, value: [] };
  return cleanNodes(raw);
}

function sanitizeHistory(rawHistory, valueType, cleanNodes) {
  if (rawHistory === undefined) return { ok: true, value: [] };
  if (!Array.isArray(rawHistory)) {
    return { ok: false, error: 'El historial de operaciones debe ser un arreglo.' };
  }
  if (rawHistory.length > MAX_HISTORY) {
    return { ok: false, error: `El historial admite como máximo ${MAX_HISTORY} operaciones.` };
  }
  const clean = [];
  for (const item of rawHistory) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, error: 'Entrada de historial inválida.' };
    }
    const op = typeof item.op === 'string' ? item.op.trim().slice(0, 40) : '';
    const label = typeof item.label === 'string' ? item.label.trim().slice(0, 160) : '';
    if (!op || !label) {
      return { ok: false, error: 'Cada operación del historial requiere "op" y "label".' };
    }
    const beforeRes = sanitizeSnapshot(item.before, cleanNodes);
    if (!beforeRes.ok) return beforeRes;
    const afterRes = sanitizeSnapshot(item.after, cleanNodes);
    if (!afterRes.ok) return afterRes;

    const params = item.params && typeof item.params === 'object' && !Array.isArray(item.params)
      ? item.params
      : {};
    const cleanParams = {};
    if (params.index !== undefined && Number.isInteger(Number(params.index))) {
      cleanParams.index = Number(params.index);
    }
    if (params.value !== undefined && params.value !== null && params.value !== '') {
      const v = validateNodeValue(params.value, valueType);
      if (v.ok) cleanParams.value = v.value;
    }
    // Ejecución de un ordenamiento: algoritmo, corte temprano y sentido.
    if (SORT_ALGORITHMS.has(params.algorithm)) cleanParams.algorithm = params.algorithm;
    if (params.earlyExit !== undefined) cleanParams.earlyExit = Boolean(params.earlyExit);
    if (SORT_ORDERS.has(params.order)) cleanParams.order = params.order;
    // Eliminación en un árbol: con qué se reemplaza un nodo con dos hijos.
    if (TREE_REPLACEMENTS.has(params.replacement)) cleanParams.replacement = params.replacement;
    // Arista de un grafo: extremos (por etiqueta) y peso.
    for (const end of ['from', 'to']) {
      if (typeof params[end] === 'string') cleanParams[end] = params[end].slice(0, VERTEX_LABEL_MAX_LENGTH);
    }
    if (Number.isInteger(params.weight)) cleanParams.weight = params.weight;
    // Inserción en una tabla hash: umbral con el que se hizo y, si
    // redimensionó, a cuántas casillas.
    if (validResize(params.size)) cleanParams.size = params.size;
    if (validThreshold(params.threshold, COLLISION_METHODS.chaining.max)) cleanParams.threshold = params.threshold;

    clean.push({
      id: typeof item.id === 'string' || typeof item.id === 'number' ? String(item.id).slice(0, 64) : undefined,
      op,
      label,
      params: cleanParams,
      before: beforeRes.value,
      after: afterRes.value,
      ts: Number.isFinite(Number(item.ts)) ? Number(item.ts) : Date.now()
    });
  }
  return { ok: true, value: clean };
}

function validateWorkspacePayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Cuerpo de petición inválido.' };
  }
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > NAME_MAX_LENGTH) {
    return { ok: false, error: `El nombre debe tener entre 1 y ${NAME_MAX_LENGTH} caracteres.` };
  }
  const structureType = typeof body.structure_type === 'string' ? body.structure_type.trim() : '';
  if (!ALLOWED_STRUCTURES.has(structureType)) {
    return { ok: false, error: 'Tipo de estructura no soportado.' };
  }
  const cfg = sanitizeConfig(body.config, structureType);
  if (!cfg.ok) return cfg;
  const cleanNodes = (raw) => {
    if (structureType === 'graph') return sanitizeGraph(raw, cfg.value);
    if (structureType === 'hash_table') return sanitizeTable(raw, cfg.value);
    return sanitizeNodes(raw, cfg.value.valueType);
  };
  const st = sanitizeState(body.state ?? { nodes: [] }, cleanNodes);
  if (!st.ok) return st;
  if ((ARRAY_STRUCTURES.has(structureType) || structureType === 'top_k') && st.value.nodes.length > MAX_ARRAY_ELEMENTS) {
    return { ok: false, error: `El arreglo admite como máximo ${MAX_ARRAY_ELEMENTS} elementos.` };
  }
  const hist = sanitizeHistory(body.history ?? [], cfg.value.valueType, cleanNodes);
  if (!hist.ok) return hist;
  if (TREE_STRUCTURES.has(structureType) || structureType === 'heap') {
    const snapshots = [st.value.nodes, ...hist.value.flatMap((h) => [h.before, h.after])];
    for (const snapshot of snapshots) {
      const error = structureType === 'heap'
        ? heapError(snapshot, cfg.value.kind)
        : treeError(snapshot, structureType);
      if (error) return { ok: false, error };
    }
  }

  return {
    ok: true,
    value: {
      name,
      structure_type: structureType,
      config: cfg.value,
      state: st.value,
      history: hist.value
    }
  };
}

function toSummary(row) {
  const nodes = Array.isArray(row.state?.nodes) ? row.state.nodes : [];
  const history = Array.isArray(row.history) ? row.history : [];
  return {
    id: Number(row.id),
    name: row.name,
    structure_type: row.structure_type,
    config: row.config,
    // En una tabla hash los nodos son casillas: se cuentan las claves.
    node_count: row.structure_type === 'hash_table'
      ? nodes.reduce((total, slot) => total + slot.keys.length, 0)
      : nodes.length,
    op_count: history.length,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString()
  };
}

function toDetail(row) {
  return {
    id: Number(row.id),
    name: row.name,
    structure_type: row.structure_type,
    config: row.config,
    state: row.state,
    history: row.history,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString()
  };
}

function createWorkspacesRouter(pool) {
  const router = express.Router();

  router.use((req, res, next) => {
    if (!req.asado || !req.asado.userId) {
      return res.status(401).json({ error: 'Se requiere una sesión válida.' });
    }
    if (!pool) {
      return res.status(503).json({ error: 'La persistencia no está disponible en este momento.' });
    }
    return next();
  });

  router.get('/', async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        'SELECT id, name, structure_type, config, state, history, created_at, updated_at '
          + 'FROM workspaces WHERE user_id = $1 ORDER BY updated_at DESC, id DESC LIMIT $2',
        [req.asado.userId, WORKSPACES_MAX]
      );
      return res.json({ workspaces: rows.map(toSummary) });
    } catch (error) {
      return next(error);
    }
  });

  router.get('/:id', async (req, res, next) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Identificador de archivo inválido.' });
    }
    try {
      const { rows } = await pool.query(
        'SELECT id, name, structure_type, config, state, history, created_at, updated_at '
          + 'FROM workspaces WHERE id = $1 AND user_id = $2',
        [id, req.asado.userId]
      );
      if (!rows.length) {
        return res.status(404).json({ error: 'Archivo no encontrado.' });
      }
      return res.json({ workspace: toDetail(rows[0]) });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/', async (req, res, next) => {
    const parsed = validateWorkspacePayload(req.body);
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.error });
    }
    const { name, structure_type, config, state, history } = parsed.value;
    try {
      const countRes = await pool.query(
        'SELECT COUNT(*)::int AS total FROM workspaces WHERE user_id = $1',
        [req.asado.userId]
      );
      if (countRes.rows[0].total >= WORKSPACES_MAX) {
        return res.status(400).json({ error: `Alcanzaste el límite de ${WORKSPACES_MAX} archivos guardados.` });
      }
      const { rows } = await pool.query(
        'INSERT INTO workspaces (user_id, name, structure_type, config, state, history) '
          + 'VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb) '
          + 'RETURNING id, name, structure_type, config, state, history, created_at, updated_at',
        [req.asado.userId, name, structure_type, JSON.stringify(config), JSON.stringify(state), JSON.stringify(history)]
      );
      return res.status(201).json({ workspace: toDetail(rows[0]) });
    } catch (error) {
      return next(error);
    }
  });

  router.put('/:id', async (req, res, next) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Identificador de archivo inválido.' });
    }
    const parsed = validateWorkspacePayload(req.body);
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.error });
    }
    const { name, structure_type, config, state, history } = parsed.value;
    try {
      const { rows } = await pool.query(
        'UPDATE workspaces SET name = $1, structure_type = $2, config = $3::jsonb, '
          + 'state = $4::jsonb, history = $5::jsonb, updated_at = now() '
          + 'WHERE id = $6 AND user_id = $7 '
          + 'RETURNING id, name, structure_type, config, state, history, created_at, updated_at',
        [name, structure_type, JSON.stringify(config), JSON.stringify(state), JSON.stringify(history), id, req.asado.userId]
      );
      if (!rows.length) {
        return res.status(404).json({ error: 'Archivo no encontrado.' });
      }
      return res.json({ workspace: toDetail(rows[0]) });
    } catch (error) {
      return next(error);
    }
  });

  router.delete('/:id', async (req, res, next) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Identificador de archivo inválido.' });
    }
    try {
      const { rowCount } = await pool.query(
        'DELETE FROM workspaces WHERE id = $1 AND user_id = $2',
        [id, req.asado.userId]
      );
      if (!rowCount) {
        return res.status(404).json({ error: 'Archivo no encontrado.' });
      }
      return res.json({ status: 'ok' });
    } catch (error) {
      return next(error);
    }
  });

  // Restauración de copia local para invitados que vuelven a ingresar con el
  // mismo código después de purgada su sesión efímera. Solo aplica si la
  // cuenta invitada aún no tiene archivos.
  router.post('/restore', async (req, res, next) => {
    if (!req.asado.guest) {
      return res.status(403).json({ error: 'La restauración automática es solo para sesiones de invitado.' });
    }
    const rawItems = req.body && Array.isArray(req.body.workspaces) ? req.body.workspaces : null;
    if (!rawItems) {
      return res.status(400).json({ error: 'Se esperaba un arreglo de archivos para restaurar.' });
    }
    const validated = [];
    for (const item of rawItems.slice(0, RESTORE_MAX)) {
      const parsed = validateWorkspacePayload(item);
      if (parsed.ok) validated.push(parsed.value);
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const countRes = await client.query(
        'SELECT COUNT(*)::int AS total FROM workspaces WHERE user_id = $1',
        [req.asado.userId]
      );
      if (countRes.rows[0].total > 0) {
        await client.query('ROLLBACK');
        const { rows } = await pool.query(
          'SELECT id, name, structure_type, config, state, history, created_at, updated_at '
            + 'FROM workspaces WHERE user_id = $1 ORDER BY updated_at DESC, id DESC LIMIT $2',
          [req.asado.userId, WORKSPACES_MAX]
        );
        return res.json({ restored: 0, workspaces: rows.map(toSummary) });
      }
      const created = [];
      for (const item of validated) {
        const { rows } = await client.query(
          'INSERT INTO workspaces (user_id, name, structure_type, config, state, history) '
            + 'VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb) '
            + 'RETURNING id, name, structure_type, config, state, history, created_at, updated_at',
          [
            req.asado.userId,
            item.name,
            item.structure_type,
            JSON.stringify(item.config),
            JSON.stringify(item.state),
            JSON.stringify(item.history)
          ]
        );
        created.push(toSummary(rows[0]));
      }
      await client.query('COMMIT');
      return res.json({ restored: created.length, workspaces: created });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => null);
      return next(error);
    } finally {
      client.release();
    }
  });

  return router;
}

module.exports = {
  createWorkspacesRouter,
  validateWorkspacePayload,
  ALLOWED_STRUCTURES,
  WORKSPACES_MAX,
  MAX_NODES,
  MAX_HISTORY,
  TEXT_VALUE_MAX_LENGTH
};
