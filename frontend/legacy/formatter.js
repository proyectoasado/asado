// Formateo de código C en el navegador con clang-format compilado a WebAssembly.
//
// Librería:
// - @wasm-fmt/clang-format 23.1.1 (paquete MIT; incluye clang-format de LLVM,
//   distribuido bajo Apache-2.0 WITH LLVM-exception).
//
// El formateo se ejecuta íntegramente en el cliente. La librería se descarga
// desde el CDN únicamente la primera vez que el usuario formatea un archivo.
(function (global) {
  "use strict";

  const CLANG_FORMAT_WEB_URL = "https://cdn.jsdelivr.net/npm/@wasm-fmt/clang-format@23.1.1/clang-format-web.js";
  const CLANG_FORMAT_WASM_URL = "https://cdn.jsdelivr.net/npm/@wasm-fmt/clang-format@23.1.1/clang-format.wasm";

  const BASE_STYLE = {
    BasedOnStyle: "LLVM",
    IndentWidth: 4,
    TabWidth: 4,
    UseTab: "Never",
    ColumnLimit: 0,
    InsertBraces: false,
    RemoveBracesLLVM: false,
    AllowShortBlocksOnASingleLine: "Never",
    AllowShortFunctionsOnASingleLine: "None",
    AllowShortIfStatementsOnASingleLine: "Never",
    AllowShortLoopsOnASingleLine: false,
    AllowShortCaseLabelsOnASingleLine: false,
    SortIncludes: "Never",
    ReflowComments: false,
    MaxEmptyLinesToKeep: 2
  };

  const STYLES = {
    kr: {
      ...BASE_STYLE,
      // Linux usa llave en la misma línea para bloques de control y llave en
      // línea nueva para definiciones de funciones: es el estilo K&R pedido.
      BreakBeforeBraces: "Linux"
    },
    allman: {
      ...BASE_STYLE,
      BreakBeforeBraces: "Allman"
    }
  };

  let modulePromise = null;
  let ready = false;

  async function init() {
    if (modulePromise) return modulePromise;

    modulePromise = (async () => {
      const module = await import(CLANG_FORMAT_WEB_URL);
      await module.default(CLANG_FORMAT_WASM_URL);
      ready = true;
      return module;
    })().catch((error) => {
      modulePromise = null;
      ready = false;
      throw error;
    });

    return modulePromise;
  }

  async function format(source, styleKey) {
    const module = await init();
    const style = STYLES[styleKey] || STYLES.kr;
    return module.format(source, "main.c", JSON.stringify(style));
  }

  global.C23Formatter = {
    init: init,
    format: format,
    isReady: () => ready,
    styles: {
      kr: "Kernighan & Ritchie (K&R)",
      allman: "Allman"
    },
    libraries: {
      clangFormat: "@wasm-fmt/clang-format@23.1.1"
    }
  };
})(window);
