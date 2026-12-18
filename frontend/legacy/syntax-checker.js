// Chequeo de sintaxis C en el navegador con Tree-sitter.
//
// Librerías utilizadas:
// - web-tree-sitter 0.27.2 (MIT)
// - tree-sitter-c 0.24.1 (MIT)
//
// Ambas licencias permiten su uso en productos comerciales. El análisis se
// ejecuta íntegramente en el cliente: no se envían peticiones al servidor por
// cada cambio en el editor.
(function (global) {
  "use strict";

  const WEB_TREE_SITTER_URL = "https://cdn.jsdelivr.net/npm/web-tree-sitter@0.27.2/web-tree-sitter.js";
  const TREE_SITTER_C_URL = "https://cdn.jsdelivr.net/npm/tree-sitter-c@0.24.1/tree-sitter-c.wasm";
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

    // Tree-sitter informa columnas en bytes UTF-8; Monaco usa índices UTF-16.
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

    diagnostics.sort((a, b) => a.line - b.line || a.column - b.column);
    return diagnostics;
  }

  async function init() {
    if (parser) return parser;

    if (!initPromise) {
      initPromise = (async () => {
        const module = await import(WEB_TREE_SITTER_URL);
        const { Parser, Language } = module;

        await Parser.init({
          locateFile: (path) => new URL(path, WEB_TREE_SITTER_URL).href
        });

        language = await Language.load(TREE_SITTER_C_URL);
        parser = new Parser();
        parser.setLanguage(language);
        return parser;
      })().catch((error) => {
        initPromise = null;
        parser = null;
        language = null;
        throw error;
      });
    }

    return initPromise;
  }

  async function analyze(source) {
    const activeParser = await init();
    const tree = activeParser.parse(source);

    try {
      return collectDiagnostics(tree.rootNode, source);
    } finally {
      tree.delete();
    }
  }

  global.C23SyntaxChecker = {
    init: init,
    analyze: analyze,
    isReady: () => parser !== null,
    libraries: {
      runtime: "web-tree-sitter@0.27.2 (MIT)",
      grammar: "tree-sitter-c@0.24.1 (MIT)"
    }
  };
})(window);
