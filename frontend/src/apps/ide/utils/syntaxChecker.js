// Chequeo de sintaxis C en el navegador con Tree-sitter.
// web-tree-sitter 0.27.2 (MIT), tree-sitter-c 0.24.1 (MIT), empaquetados localmente.

const MAX_DIAGNOSTICS = 100;

const encoder = new TextEncoder();
let parser = null;
let language = null;
let initPromise = null;

function positionFromPoint(lines, point) {
  const row = Math.max(0, point.row);
  const lineText = lines[row] || "";
  const byteColumn = Math.max(0, point.column);
  let index = 0;
  let bytes = 0;

  while (index < lineText.length && bytes < byteColumn) {
    const codePoint = lineText.codePointAt(index);
    const charLength = codePoint > 0xffff ? 2 : 1;
    bytes += encoder.encode(lineText.slice(index, index + charLength)).length;
    index += charLength;
  }

  return { line: row + 1, column: index + 1 };
}

function nodeToDiagnostic(node, lines) {
  const start = positionFromPoint(lines, node.startPosition);
  const end = positionFromPoint(lines, node.endPosition);
  let message;

  if (node.isMissing) {
    message = `Falta '${node.type}' para completar la sintaxis.`;
  } else {
    const snippet = node.text.replace(/\s+/g, " ").trim();
    message = snippet
      ? `Error de sintaxis cerca de: "${snippet.slice(0, 80)}${snippet.length > 80 ? "…" : ""}".`
      : "Error de sintaxis.";
  }

  return {
    line: start.line,
    column: start.column,
    endLine: Math.max(start.line, end.line),
    endColumn: end.column,
    severity: "error",
    message: message
  };
}

function collectDiagnostics(root, source) {
  const diagnostics = [];
  if (!root.hasError) return diagnostics;

  const lines = source.split("\n");
  const pending = [root];

  while (pending.length > 0 && diagnostics.length < MAX_DIAGNOSTICS) {
    const node = pending.pop();

    if (node.isError || node.isMissing) {
      diagnostics.push(nodeToDiagnostic(node, lines));
      continue;
    }

    for (let i = node.childCount - 1; i >= 0; i--) {
      const child = node.child(i);
      if (child && child.hasError) {
        pending.push(child);
      }
    }
  }

  return diagnostics;
}

export async function initSyntaxChecker() {
  if (parser && language) return true;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    // Todo se sirve desde este mismo servidor (empaquetado por Vite): ningún
    // recurso del IDE depende de un CDN. La importación es dinámica para que
    // el WebAssembly se descargue recién cuando se usa el chequeo.
    const [{ Parser, Language }, { default: runtimeWasm }, { default: cWasm }] = await Promise.all([
      import('web-tree-sitter'),
      import('web-tree-sitter/web-tree-sitter.wasm?url'),
      import('tree-sitter-c/tree-sitter-c.wasm?url')
    ]);
    if (!Parser || !Language) {
      throw new Error("web-tree-sitter no expone Parser/Language");
    }
    await Parser.init({
      locateFile: (file) => (file.endsWith(".wasm") ? runtimeWasm : file)
    });
    language = await Language.load(cWasm);
    parser = new Parser();
    parser.setLanguage(language);
  })().catch((error) => {
    initPromise = null;
    throw error;
  });

  return initPromise;
}

export function checkSyntax(source) {
  if (!parser || !language) return [];
  try {
    const tree = parser.parse(source);
    try {
      return collectDiagnostics(tree.rootNode, source);
    } finally {
      tree.delete();
    }
  } catch (err) {
    console.error("[syntax-checker] Error al analizar:", err);
    return [];
  }
}

export function isSyntaxCheckerReady() {
  return Boolean(parser && language);
}
