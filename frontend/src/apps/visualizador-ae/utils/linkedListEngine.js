// Motor puro de listas enlazadas sin centinela (simple, doblemente enlazada
// y circular simple). Genera la secuencia de pasos de animación y el estado
// resultante sin depender de Vue ni del DOM.

export const STRUCTURE_OPTIONS = [
  {
    id: 'singly_linked',
    label: 'Lista simplemente enlazada',
    shortLabel: 'Simple',
    description: 'Cada nodo apunta solo al siguiente (next). El último apunta a NULL.'
  },
  {
    id: 'doubly_linked',
    label: 'Lista doblemente enlazada',
    shortLabel: 'Doble',
    description: 'Cada nodo tiene punteros al anterior (prev) y al siguiente (next).'
  },
  {
    id: 'circular_singly_linked',
    label: 'Lista circular simple',
    shortLabel: 'Circular',
    description: 'El último nodo apunta de vuelta a head en lugar de NULL.'
  }
];

export const TEXT_MAX_LENGTH = 6;
export const INT_MIN = -999999999;
export const INT_MAX = 999999999;
export const MAX_NODES = 200;

export function createNodeId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return 'n_' + crypto.randomUUID().slice(0, 8);
  }
  return 'n_' + Math.random().toString(36).slice(2, 10);
}

export function parseNodeValue(raw, valueType) {
  const str = String(raw ?? '').trim();
  if (valueType === 'int') {
    if (!/^-?\d+$/.test(str)) {
      return { ok: false, error: 'Ingresá un número entero válido.' };
    }
    const n = Number(str);
    if (!Number.isSafeInteger(n) || n < INT_MIN || n > INT_MAX) {
      return { ok: false, error: `El entero debe estar entre ${INT_MIN} y ${INT_MAX}.` };
    }
    return { ok: true, value: n };
  }
  if (!str || str.length > TEXT_MAX_LENGTH) {
    return { ok: false, error: `Ingresá un texto de entre 1 y ${TEXT_MAX_LENGTH} caracteres.` };
  }
  return { ok: true, value: str };
}

export function cloneNodes(nodes) {
  return (nodes || []).map((n) => ({ id: n.id, value: n.value }));
}

function makeStep(nodes, {
  message,
  pointers = {},
  highlights = {},
  floatingNode = null,
  detachedNode = null,
  links = null,
  linkHighlight = null,
  circularBroken = false
} = {}) {
  return {
    nodes: cloneNodes(nodes),
    message,
    // Índice en nodes o, para un nodo fuera de la lista (nuevo o desenlazado),
    // su id.
    pointers: { ...pointers },
    highlights: { ...highlights },
    // Nodo nuevo todavía fuera de la lista, sobre la posición que va a ocupar.
    floatingNode: floatingNode ? { ...floatingNode } : null,
    // Nodo ya desenlazado que todavía no se liberó, debajo de su posición.
    detachedNode: detachedNode ? { ...detachedNode } : null,
    // Enlaces explícitos { from, kind: 'next'|'prev', to: id|null, changed }.
    // Sin ellos, la escena los deduce del orden de nodes.
    links: links ? links.map((l) => ({ ...l })) : null,
    linkHighlight,
    circularBroken
  };
}

// ---------------------------------------------------------------------------
// Enlaces explícitos: cada asignación de puntero es un paso, y el visor anima
// la flecha que cambia de destino.
// ---------------------------------------------------------------------------

export function defaultLinks(ids, structureType) {
  const n = ids.length;
  const links = [];
  ids.forEach((id, i) => {
    let to = null;
    if (i < n - 1) to = ids[i + 1];
    else if (structureType === 'circular_singly_linked') to = ids[0];
    links.push({ from: id, kind: 'next', to, changed: false });
    if (structureType === 'doubly_linked') {
      links.push({ from: id, kind: 'prev', to: i > 0 ? ids[i - 1] : null, changed: false });
    }
  });
  return links;
}

// Asigna from->kind = to y marca solo ese enlace como recién cambiado.
function setLink(links, from, kind, to) {
  const out = links
    .filter((l) => !(l.from === from && l.kind === kind))
    .map((l) => ({ ...l, changed: false }));
  out.push({ from, kind, to, changed: true });
  return out;
}

function settled(links) {
  return links.map((l) => ({ ...l, changed: false }));
}

function insertAtStep(nodes, structureType, hasTail, index, value) {
  const n = nodes.length;
  const newNode = { id: createNodeId(), value };
  const steps = [];
  const isCircular = structureType === 'circular_singly_linked';
  const isDoubly = structureType === 'doubly_linked';

  if (n >= MAX_NODES) {
    return { ok: false, error: `Límite máximo alcanzado (${MAX_NODES} nodos).` };
  }
  if (index < 0 || index > n) {
    return { ok: false, error: `Posición inválida (debe estar entre 0 y ${n}).` };
  }

  const ids = nodes.map((x) => x.id);
  const nid = newNode.id;
  const floating = { ...newNode, label: 'nuevo', targetIndex: index };
  const tailAt = (i) => (hasTail ? { tail: i } : {});
  const nextNodes = cloneNodes(nodes);
  nextNodes.splice(index, 0, newNode);
  const finalStep = (message) => makeStep(nextNodes, {
    message,
    pointers: { head: 0, ...tailAt(nextNodes.length - 1) },
    highlights: { [nid]: 'new' },
    links: defaultLinks(nextNodes.map((x) => x.id), structureType)
  });

  // Caso 1: lista vacía (sin centinela: head === NULL)
  if (n === 0) {
    steps.push(makeStep([], {
      message: `La lista está vacía (head = NULL). Creamos el nodo "${value}" (nuevo).`,
      floatingNode: floating
    }));
    steps.push(makeStep(nextNodes, {
      message: isCircular
        ? 'head = nuevo y nuevo->next = nuevo: el único nodo se apunta a sí mismo.'
        : 'head = nuevo.',
      pointers: { head: 0 },
      highlights: { [nid]: 'new' }
    }));
    if (hasTail) {
      steps.push(makeStep(nextNodes, {
        message: 'tail = nuevo: el único nodo es también el último.',
        pointers: { head: 0, tail: 0 },
        highlights: { [nid]: 'new' }
      }));
    }
    return { ok: true, nodes: nextNodes, steps, mutates: true };
  }

  let links = defaultLinks(ids, structureType);

  // Caso 2: insertar al inicio (index === 0)
  if (index === 0) {
    let base = { head: 0, ...tailAt(n - 1) };
    steps.push(makeStep(nodes, {
      message: `Creamos el nodo "${value}" (nuevo) para insertar al inicio.`,
      pointers: base,
      floatingNode: floating,
      links
    }));

    if (isCircular && !hasTail) {
      for (let i = 0; i < n; i += 1) {
        steps.push(makeStep(nodes, {
          message: i < n - 1
            ? `Sin tail: avanzamos curr al índice ${i} buscando el último nodo, el que apunta a head.`
            : `Llegamos al último nodo (índice ${i}): su next apunta a head.`,
          pointers: { head: 0, curr: i },
          highlights: { [nodes[i].id]: i === n - 1 ? 'found' : 'active' },
          floatingNode: floating,
          links
        }));
      }
      base = { head: 0, curr: n - 1 };
    }
    const last = hasTail ? 'tail' : 'curr';
    const linkStep = (message) => steps.push(makeStep(nodes, {
      message, pointers: base, floatingNode: floating, links
    }));

    links = setLink(links, nid, 'next', ids[0]);
    linkStep('nuevo->next = head: el nuevo nodo apunta al que hoy es el primero.');
    if (isDoubly) {
      links = setLink(links, ids[0], 'prev', nid);
      linkStep('head->prev = nuevo: el primero apunta hacia atrás al nuevo.');
    }
    if (isCircular) {
      links = setLink(links, ids[n - 1], 'next', nid);
      linkStep(`${last}->next = nuevo: el último nodo ahora vuelve al nuevo.`);
    }
    links = settled(links);
    steps.push(makeStep(nodes, {
      message: 'head = nuevo: la lista empieza en el nuevo nodo.',
      pointers: { ...base, head: nid },
      floatingNode: floating,
      links
    }));
    steps.push(finalStep(`"${value}" queda primero en la lista.`));
    return { ok: true, nodes: nextNodes, steps, mutates: true };
  }

  // Caso 3: insertar al final (index === n)
  if (index === n) {
    steps.push(makeStep(nodes, {
      message: `Creamos el nodo "${value}" (nuevo) para insertar al final.`,
      pointers: { head: 0, ...tailAt(n - 1) },
      floatingNode: floating,
      links
    }));

    let base;
    if (hasTail) {
      base = { head: 0, tail: n - 1 };
      steps.push(makeStep(nodes, {
        message: `Con tail accedemos directo al último nodo (O(1)), en el índice ${n - 1}.`,
        pointers: base,
        highlights: { [nodes[n - 1].id]: 'active' },
        floatingNode: floating,
        links
      }));
    } else {
      for (let i = 0; i < n; i += 1) {
        steps.push(makeStep(nodes, {
          message: i < n - 1
            ? `Sin tail: avanzamos curr al índice ${i} (curr->next != ${isCircular ? 'head' : 'NULL'}).`
            : `Llegamos al último nodo, en el índice ${i}.`,
          pointers: { head: 0, curr: i },
          highlights: { [nodes[i].id]: i === n - 1 ? 'found' : 'active' },
          floatingNode: floating,
          links
        }));
      }
      base = { head: 0, curr: n - 1 };
    }
    const last = hasTail ? 'tail' : 'curr';
    const lastHl = { [nodes[n - 1].id]: 'found' };
    const linkStep = (message) => steps.push(makeStep(nodes, {
      message, pointers: base, highlights: lastHl, floatingNode: floating, links
    }));

    if (isCircular) {
      links = setLink(links, nid, 'next', ids[0]);
      linkStep('nuevo->next = head: el nuevo nodo cierra el círculo.');
    }
    links = setLink(links, ids[n - 1], 'next', nid);
    linkStep(`${last}->next = nuevo: el último nodo apunta al nuevo.`);
    if (isDoubly) {
      links = setLink(links, nid, 'prev', ids[n - 1]);
      linkStep(`nuevo->prev = ${last}: el nuevo apunta hacia atrás al que era el último.`);
    }
    links = settled(links);
    if (hasTail) {
      steps.push(makeStep(nodes, {
        message: 'tail = nuevo: el nuevo nodo pasa a ser el último.',
        pointers: { head: 0, tail: nid },
        floatingNode: floating,
        links
      }));
    }
    steps.push(finalStep(`"${value}" queda último en la lista.`));
    return { ok: true, nodes: nextNodes, steps, mutates: true };
  }

  // Caso 4: insertar en posición intermedia (0 < index < n)
  steps.push(makeStep(nodes, {
    message: `Creamos el nodo "${value}" (nuevo) para insertar en la posición ${index}.`,
    pointers: { head: 0, ...tailAt(n - 1) },
    floatingNode: floating,
    links
  }));

  for (let i = 0; i <= index - 1; i += 1) {
    steps.push(makeStep(nodes, {
      message: i < index - 1
        ? `Avanzamos curr hacia la posición ${index - 1} (índice ${i}).`
        : `curr queda en el nodo anterior a la posición ${index} (índice ${i}).`,
      pointers: { head: 0, curr: i, ...tailAt(n - 1) },
      highlights: { [nodes[i].id]: i === index - 1 ? 'found' : 'active' },
      floatingNode: floating,
      links
    }));
  }

  const base = { head: 0, curr: index - 1, ...tailAt(n - 1) };
  const currHl = { [nodes[index - 1].id]: 'found' };
  const linkStep = (message) => steps.push(makeStep(nodes, {
    message, pointers: base, highlights: currHl, floatingNode: floating, links
  }));
  links = setLink(links, nid, 'next', ids[index]);
  linkStep('nuevo->next = curr->next: el nuevo apunta al nodo que sigue a curr.');
  if (isDoubly) {
    links = setLink(links, nid, 'prev', ids[index - 1]);
    linkStep('nuevo->prev = curr: el nuevo apunta hacia atrás a curr.');
    links = setLink(links, ids[index], 'prev', nid);
    linkStep('curr->next->prev = nuevo: el siguiente apunta hacia atrás al nuevo.');
  }
  links = setLink(links, ids[index - 1], 'next', nid);
  linkStep('curr->next = nuevo: curr apunta al nuevo y queda enlazado.');
  steps.push(finalStep(`"${value}" queda en la posición ${index}.`));

  return { ok: true, nodes: nextNodes, steps, mutates: true };
}

// Devuelve también relinkStart: desde qué paso empieza el desenlace (antes
// están la marca y el recorrido). La eliminación por valor reemplaza esa
// primera parte por su búsqueda.
function removeAtStep(nodes, structureType, hasTail, index) {
  const n = nodes.length;
  const isCircular = structureType === 'circular_singly_linked';
  const isDoubly = structureType === 'doubly_linked';
  const steps = [];

  if (n === 0) {
    return {
      ok: true,
      nodes: [],
      mutates: false,
      relinkStart: 0,
      steps: [makeStep([], { message: 'La lista está vacía (head = NULL); no hay nodos para eliminar.' })]
    };
  }
  if (index < 0 || index >= n) {
    return { ok: false, error: `Posición inválida (debe estar entre 0 y ${n - 1}).` };
  }

  const ids = nodes.map((x) => x.id);
  const victim = nodes[index];
  const rest = cloneNodes(nodes);
  rest.splice(index, 1);
  const tailAt = (i) => (hasTail ? { tail: i } : {});
  const detachedNode = { ...victim, index };
  const removing = { [victim.id]: 'removing' };
  const freeStep = () => makeStep(rest, {
    message: `free: liberamos el nodo "${victim.value}".`,
    pointers: { head: 0, ...tailAt(rest.length - 1) },
    links: defaultLinks(rest.map((x) => x.id), structureType)
  });

  // Único nodo
  if (n === 1) {
    steps.push(makeStep(nodes, {
      message: `Marcamos el único nodo "${victim.value}" para eliminar.`,
      pointers: { head: 0, ...tailAt(0) },
      highlights: removing
    }));
    steps.push(makeStep([], {
      message: `Liberamos el nodo y dejamos head = NULL${hasTail ? ' y tail = NULL' : ''}.`
    }));
    return { ok: true, nodes: [], steps, mutates: true, relinkStart: 1 };
  }

  let links = defaultLinks(ids, structureType);

  // Eliminar el primero (index === 0)
  if (index === 0) {
    steps.push(makeStep(nodes, {
      message: `Marcamos el primer nodo "${victim.value}" (head) para eliminar.`,
      pointers: { head: 0, ...tailAt(n - 1) },
      highlights: removing,
      links
    }));
    const relinkStart = steps.length;

    let extra = {};
    if (isCircular && !hasTail) {
      for (let i = 1; i < n; i += 1) {
        steps.push(makeStep(nodes, {
          message: i < n - 1
            ? `Sin tail: buscamos el último nodo (índice ${i}) para actualizar el enlace circular.`
            : `Encontramos el último nodo (índice ${i}): hay que enlazarlo al nuevo head.`,
          pointers: { head: 0, curr: i },
          highlights: { ...removing, [ids[i]]: i === n - 1 ? 'found' : 'active' },
          links
        }));
      }
      // En rest, el último queda en n - 2.
      extra = { curr: n - 2 };
    }
    const base = { head: 0, ...tailAt(n - 2), ...extra };
    const detachedStep = (message) => steps.push(makeStep(rest, {
      message, pointers: base, highlights: removing, detachedNode, links
    }));
    detachedStep('head = head->next: la lista empieza ahora en el segundo nodo.');
    if (isDoubly) {
      links = setLink(links, ids[1], 'prev', null);
      detachedStep('head->prev = NULL: el nuevo primero ya no apunta hacia atrás.');
    }
    if (isCircular) {
      links = setLink(links, ids[n - 1], 'next', ids[1]);
      detachedStep(`${hasTail ? 'tail' : 'curr'}->next = head: el último vuelve al nuevo primero.`);
    }
    steps.push(freeStep());
    return { ok: true, nodes: rest, steps, mutates: true, relinkStart };
  }

  // Eliminar el último (index === n - 1)
  if (index === n - 1) {
    if (isDoubly && hasTail) {
      steps.push(makeStep(nodes, {
        message: `Con tail en lista doble accedemos directo al último nodo "${victim.value}" (O(1)); prev = tail->prev.`,
        pointers: { head: 0, prev: n - 2, curr: n - 1, tail: n - 1 },
        highlights: { ...removing, [ids[n - 2]]: 'active' },
        links
      }));
    } else {
      for (let i = 0; i < n; i += 1) {
        steps.push(makeStep(nodes, {
          message: i < n - 1
            ? `Avanzamos prev y curr: visitamos el índice ${i} hacia el último nodo.`
            : `curr queda en el último nodo "${victim.value}" y prev en el índice ${i - 1}.`,
          pointers: {
            head: 0,
            ...(i > 0 ? { prev: i - 1 } : {}),
            curr: i,
            ...tailAt(n - 1)
          },
          highlights: {
            ...(i > 0 ? { [ids[i - 1]]: 'active' } : {}),
            [ids[i]]: i === n - 1 ? 'removing' : 'active'
          },
          links
        }));
      }
    }
    const relinkStart = steps.length;
    const prevHl = { ...removing, [ids[n - 2]]: 'active' };
    links = setLink(links, ids[n - 2], 'next', isCircular ? ids[0] : null);
    steps.push(makeStep(rest, {
      message: isCircular
        ? 'prev->next = head: prev pasa a ser el último y cierra el círculo.'
        : 'prev->next = NULL: prev pasa a ser el último.',
      pointers: { head: 0, prev: n - 2, curr: victim.id, ...(hasTail ? { tail: victim.id } : {}) },
      highlights: prevHl,
      detachedNode,
      links
    }));
    if (hasTail) {
      steps.push(makeStep(rest, {
        message: 'tail = prev: el último nodo es ahora prev.',
        pointers: { head: 0, prev: n - 2, curr: victim.id, tail: n - 2 },
        highlights: prevHl,
        detachedNode,
        links: settled(links)
      }));
    }
    steps.push(freeStep());
    return { ok: true, nodes: rest, steps, mutates: true, relinkStart };
  }

  // Eliminar en posición intermedia (0 < index < n - 1)
  for (let i = 0; i <= index; i += 1) {
    steps.push(makeStep(nodes, {
      message: i < index
        ? `Recorremos hasta la posición ${index} (índice ${i}).`
        : `Marcamos "${victim.value}" en la posición ${index} para eliminar.`,
      pointers: {
        head: 0,
        ...(i > 0 ? { prev: i - 1 } : {}),
        curr: i,
        ...tailAt(n - 1)
      },
      highlights: {
        ...(i > 0 && i === index ? { [ids[i - 1]]: 'active' } : {}),
        [ids[i]]: i === index ? 'removing' : 'active'
      },
      links
    }));
  }
  const relinkStart = steps.length;
  const base = { head: 0, prev: index - 1, curr: victim.id, ...tailAt(n - 2) };
  const prevHl = { ...removing, [ids[index - 1]]: 'active' };
  const detachedStep = (message) => steps.push(makeStep(rest, {
    message, pointers: base, highlights: prevHl, detachedNode, links
  }));
  links = setLink(links, ids[index - 1], 'next', ids[index + 1]);
  detachedStep('prev->next = curr->next: la lista saltea a curr.');
  if (isDoubly) {
    links = setLink(links, ids[index + 1], 'prev', ids[index - 1]);
    detachedStep('curr->next->prev = prev: el siguiente apunta hacia atrás a prev.');
  }
  steps.push(freeStep());

  return { ok: true, nodes: rest, steps, mutates: true, relinkStart };
}

function searchOrRemoveValueStep(nodes, structureType, hasTail, value, removeMatch) {
  const n = nodes.length;
  const isCircular = structureType === 'circular_singly_linked';
  const steps = [];

  if (n === 0) {
    return {
      ok: true,
      nodes: [],
      mutates: false,
      foundIndex: -1,
      steps: [makeStep([], { message: 'La lista está vacía (head = NULL).' })]
    };
  }

  for (let i = 0; i < n; i += 1) {
    const match = nodes[i].value === value;
    steps.push(makeStep(nodes, {
      message: match
        ? `¡Encontrado "${value}" en la posición ${i}!`
        : `Comparando "${nodes[i].value}" en índice ${i} con "${value}": no coincide.`,
      pointers: {
        head: 0,
        ...(removeMatch && i > 0 ? { prev: i - 1 } : {}),
        curr: i,
        ...(hasTail ? { tail: n - 1 } : {})
      },
      highlights: { [nodes[i].id]: match ? (removeMatch ? 'removing' : 'found') : 'active' }
    }));

    if (match) {
      if (!removeMatch) {
        return { ok: true, nodes: cloneNodes(nodes), steps, mutates: false, foundIndex: i };
      }
      const res = removeAtStep(nodes, structureType, hasTail, i);
      // La búsqueda ya ubicó prev y curr: se conservan sus pasos y se sigue
      // con el desenlace, sin repetir el recorrido.
      return {
        ok: true,
        nodes: res.nodes,
        mutates: true,
        foundIndex: i,
        steps: [...steps, ...res.steps.slice(res.relinkStart)]
      };
    }
  }

  steps.push(makeStep(nodes, {
    message: isCircular
      ? `Dimos la vuelta completa hasta head: "${value}" no está en la lista.`
      : `Llegamos a NULL: "${value}" no está en la lista.`,
    pointers: { head: 0, ...(hasTail ? { tail: n - 1 } : {}) }
  }));
  return { ok: true, nodes: cloneNodes(nodes), steps, mutates: false, foundIndex: -1 };
}

function traverseStep(nodes, structureType, hasTail) {
  const n = nodes.length;
  const isCircular = structureType === 'circular_singly_linked';
  if (n === 0) {
    return {
      ok: true,
      nodes: [],
      mutates: false,
      steps: [makeStep([], { message: 'La lista está vacía (head = NULL).' })]
    };
  }
  const steps = nodes.map((node, i) => makeStep(nodes, {
    message: `Visitando nodo [${i}]: "${node.value}".`,
    pointers: { head: 0, curr: i, ...(hasTail ? { tail: n - 1 } : {}) },
    highlights: { [node.id]: 'active' }
  }));
  steps.push(makeStep(nodes, {
    message: isCircular
      ? `Recorrido completo (${n} nodo${n === 1 ? '' : 's'}): next vuelve a head.`
      : `Recorrido completo (${n} nodo${n === 1 ? '' : 's'}): fin en NULL.`,
    pointers: { head: 0, ...(hasTail ? { tail: n - 1 } : {}) }
  }));
  return { ok: true, nodes: cloneNodes(nodes), steps, mutates: false };
}

function clearStep(nodes, hasTail) {
  if (nodes.length === 0) {
    return {
      ok: true,
      nodes: [],
      mutates: false,
      steps: [makeStep([], { message: 'La lista ya estaba vacía.' })]
    };
  }
  return {
    ok: true,
    nodes: [],
    mutates: true,
    steps: [
      makeStep(nodes, {
        message: 'Liberando todos los nodos de la lista...',
        pointers: { head: 0, ...(hasTail ? { tail: nodes.length - 1 } : {}) },
        highlights: Object.fromEntries(nodes.map((n) => [n.id, 'removing']))
      }),
      makeStep([], {
        message: `Lista vaciada: head = NULL${hasTail ? ' y tail = NULL' : ''}.`
      })
    ]
  };
}

export function runOperation({ nodes, structureType, config, op, params = {} }) {
  const valueType = config?.valueType === 'text' ? 'text' : 'int';
  const hasTail = Boolean(config?.hasTail);
  const current = cloneNodes(nodes);

  switch (op) {
    case 'prepend': {
      const parsed = parseNodeValue(params.value, valueType);
      if (!parsed.ok) return parsed;
      const res = insertAtStep(current, structureType, hasTail, 0, parsed.value);
      return { ...res, label: `Insertar al inicio: ${parsed.value}`, params: { value: parsed.value } };
    }
    case 'append': {
      const parsed = parseNodeValue(params.value, valueType);
      if (!parsed.ok) return parsed;
      const res = insertAtStep(current, structureType, hasTail, current.length, parsed.value);
      return { ...res, label: `Insertar al final: ${parsed.value}`, params: { value: parsed.value } };
    }
    case 'insertAt': {
      const parsed = parseNodeValue(params.value, valueType);
      if (!parsed.ok) return parsed;
      const idx = Number(params.index);
      if (!Number.isInteger(idx)) return { ok: false, error: 'Ingresá una posición entera válida.' };
      const res = insertAtStep(current, structureType, hasTail, idx, parsed.value);
      return {
        ...res,
        label: `Insertar en [${idx}]: ${parsed.value}`,
        params: { index: idx, value: parsed.value }
      };
    }
    case 'removeFirst': {
      const res = removeAtStep(current, structureType, hasTail, 0);
      return { ...res, label: 'Eliminar del inicio', params: {} };
    }
    case 'removeLast': {
      const res = removeAtStep(current, structureType, hasTail, current.length - 1);
      return { ...res, label: 'Eliminar del final', params: {} };
    }
    case 'removeAt': {
      const idx = Number(params.index);
      if (!Number.isInteger(idx)) return { ok: false, error: 'Ingresá una posición entera válida.' };
      const res = removeAtStep(current, structureType, hasTail, idx);
      return { ...res, label: `Eliminar en [${idx}]`, params: { index: idx } };
    }
    case 'removeValue': {
      const parsed = parseNodeValue(params.value, valueType);
      if (!parsed.ok) return parsed;
      const res = searchOrRemoveValueStep(current, structureType, hasTail, parsed.value, true);
      return { ...res, label: `Eliminar valor: ${parsed.value}`, params: { value: parsed.value } };
    }
    case 'search': {
      const parsed = parseNodeValue(params.value, valueType);
      if (!parsed.ok) return parsed;
      const res = searchOrRemoveValueStep(current, structureType, hasTail, parsed.value, false);
      return { ...res, label: `Buscar: ${parsed.value}`, params: { value: parsed.value } };
    }
    case 'traverse': {
      const res = traverseStep(current, structureType, hasTail);
      return { ...res, label: 'Recorrer lista', params: {} };
    }
    case 'clear': {
      const res = clearStep(current, hasTail);
      return { ...res, label: 'Vaciar lista', params: {} };
    }
    default:
      return { ok: false, error: 'Operación desconocida.' };
  }
}

export function buildIdleStep(nodes, structureType, config) {
  const list = cloneNodes(nodes);
  const hasTail = Boolean(config?.hasTail);
  if (list.length === 0) {
    return makeStep([], {
      message: `Lista vacía (head = NULL${hasTail ? ', tail = NULL' : ''}).`
    });
  }
  const kind = STRUCTURE_OPTIONS.find((s) => s.id === structureType)?.shortLabel || 'Lista';
  return makeStep(list, {
    message: `${kind} con ${list.length} nodo${list.length === 1 ? '' : 's'}.`,
    pointers: { head: 0, ...(hasTail ? { tail: list.length - 1 } : {}) }
  });
}
