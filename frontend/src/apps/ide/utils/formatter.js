// Formateo de código C en el navegador con clang-format WebAssembly.
// @wasm-fmt/clang-format 23.1.1 (MIT)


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

export const FORMAT_STYLES = {
  kr: {
    ...BASE_STYLE,
    BreakBeforeBraces: "Linux"
  },
  allman: {
    ...BASE_STYLE,
    BreakBeforeBraces: "Allman"
  }
};

let modulePromise = null;
let ready = false;

export async function initFormatter() {
  if (modulePromise) return modulePromise;

  modulePromise = (async () => {
    // Empaquetado con el frontend (sin CDN); se descarga al primer uso.
    const module = await import('@wasm-fmt/clang-format/vite');
    await module.default();
    ready = true;
    return module;
  })().catch((error) => {
    modulePromise = null;
    ready = false;
    throw error;
  });

  return modulePromise;
}

export async function formatCode(source, styleKey = "kr") {
  const module = await initFormatter();
  const style = FORMAT_STYLES[styleKey] || FORMAT_STYLES.kr;
  return module.format(source, "main.c", JSON.stringify(style));
}

export function isFormatterReady() {
  return ready;
}
