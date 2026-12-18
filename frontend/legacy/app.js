// ============================================================================
// IDE Online C23 — lógica del cliente (frontend/public/app.js)
// ============================================================================
// Script clásico (sin módulos ES) cargado al final del <body>. Por eso puede
// cachear referencias del DOM en constantes de módulo y registrar listeners de
// inmediato. Todo el estado vive en variables `let` globales: no hay framework
// ni reactividad; cada acción muta el estado y vuelve a pintar la parte de la
// UI que corresponda mediante funciones renderXxx.
//
// ARQUITECTURA GENERAL
// - Autenticación: el token se guarda en localStorage ("c23_token") y se envía
//   como `Authorization: Bearer ...` en cada request; el backend además emite
//   una cookie HttpOnly que JS no puede leer. Al arrancar, checkAuth valida la
//   sesión contra /api/auth/me. Un 401 en cualquier request con sesión activa
//   dispara handleSessionExpired y vuelve al login.
// - Inicialización diferida: Monaco y xterm.js son pesados y no hacen falta
//   para mostrar el login. showWorkspace() monta terminal, resizer y editor
//   recién cuando el backend confirma la sesión.
// - WebSocket (/ws?token=...): un socket por pestaña del navegador, abierto en
//   onAuthSuccess -> connectWebSocket. Protocolo de mensajes:
//     cliente -> servidor: run (active_file, code, cols, rows, dirty_files,
//       use_saved_version, auto_save), stdin, interrupt, resize, stop.
//     servidor -> cliente: connected, status (compiling/running), compile_error,
//       compile_success, stdout, exit (con code y reason).
//   La compilación y la ejecución del binario ocurren en el servidor dentro de
//   un sandbox; el navegador solo muestra salida y reenvía entrada.
// - Pestañas y buffers: cada archivo abierto es una pestaña con su propio
//   monaco.editor.ITextModel (openTabs). activeTab es la visible; tab.dirty
//   compara el contenido actual contra tab.savedContent. maxOpenFiles lo
//   impone el backend vía /api/config.
// - Roles: student, teacher y admin. applyRoleUI muestra u oculta entradas del
//   menú, e initializeRoleWorkspace decide si existe la vista de compartidos.
//   El rol efectivo y los permisos los valida el servidor en cada endpoint.
//
// SEGURIDAD
// El servidor es la única autoridad: valida rutas (sin traversal), tamaños,
// permisos por rol/curso y el sandbox de ejecución. Las comprobaciones de este
// archivo (extensiones .c/.h, límite de pestañas, política de contraseñas, rol
// del menú) son solo UX para dar feedback rápido; nunca son un control de
// seguridad. Ante un error se prefiere el mensaje del backend sobre el texto
// local de fallback.
// ============================================================================
// Aplicación Cliente IDE Online C23 - Fundamentos de Programación

// ==========================================
// 0. ESTADO GLOBAL, CONFIGURACIÓN Y DOM
// ==========================================
// --- Sesión y autenticación ---
// currentUser/currentToken son la fuente de verdad en memoria. El token se
// replica en localStorage para sobrevivir recargas; la cookie HttpOnly la
// maneja el navegador y no es accesible desde JS.
let currentUser = null;
let currentToken = localStorage.getItem("c23_token") || null;
let userFiles = [];
let activeFilePath = "templates/saludo.c";
let isAuthRegisterMode = false;
let workspaceInitialized = false;
let skipBeforeUnloadPrompt = false;
let authRequestInFlight = false;
let turnstileWidgetId = null;
let turnstileLoadPromise = null;

// Configuración pública que entrega el servidor (/api/config).
let appConfig = {
  allow_registration: true,
  turnstile_site_key: "",
  password_policy: { min_length: 8, max_length: 128 }
};

// --- Runtime del editor, terminal y WebSocket ---
// Se crean en showWorkspace() después del login. Hasta entonces son null y
// todo el código que los usa debe tolerar ese estado.
let editor = null;
let term = null;
let fitAddon = null;
let socket = null;
let isRunning = false;
let autoSaveTimeout = null;
let collapsedFolders = new Set();

// --- Preferencias persistidas y estado del buffer ---
// Cada preferencia se espeja en localStorage con su propia clave; isDirty y
// lastSavedContent describen el buffer sin pestañas (modo fallback).
// Preferencias de UI
let currentTheme = localStorage.getItem("c23_theme") || "dark";
let currentLayout = localStorage.getItem("c23_layout") || "vertical";
let sidebarVisible = localStorage.getItem("c23_sidebar") !== "false";
let terminalVisible = localStorage.getItem("c23_terminal_visible") !== "false";
let autosaveEnabled = localStorage.getItem("c23_autosave") !== "false";
let syntaxCheckEnabled = localStorage.getItem("c23_syntax_check") !== "false";
let syntaxCheckTimeout = null;
let syntaxCheckRequestId = 0;
let formatStyle = localStorage.getItem("c23_format_style") === "allman" ? "allman" : "kr";
let isDirty = false;
let lastSavedContent = "";

// --- Pestañas abiertas y ejecución ---
// runningFilePath es el archivo del proceso vivo y terminalFilePath el último
// que se mostró en la terminal; no siempre coinciden con el archivo activo.
// Multiarchivo: una pestaña por archivo abierto (modelo de Monaco).
let openTabs = [];
let activeTab = null;
let maxOpenFiles = 3;
let runningFilePath = null;
let terminalFilePath = null;
let panelFitFrame = null;

// --- Administración (solo rol admin) ---
// adminCurrentTab recuerda la pestaña del modal entre aperturas.
// Administración de cursos y usuarios
let adminCourses = [];
let adminUsers = [];
let adminCurrentTab = "courses";

// --- Vista docente y archivos compartidos ---
// studentSharedPaths replica el estado que devuelve el backend para pintar el
// ícono de compartido; es solo cache de presentación.
// Archivos compartidos y vista lateral
let sidebarView = "workspace";
let teacherCourses = [];
let teacherSharedFiles = [];
let studentSharedPaths = new Set();
let pendingOpenShared = null;

// Temas para xterm.js con alto contraste
const DARK_THEME = {
  background: "#0d0e11",
  foreground: "#e4e4e7",
  cursor: "#38bdf8",
  selectionBackground: "#3b82f640",
  black: "#18181b",
  red: "#ef4444",
  green: "#10b981",
  yellow: "#f59e0b",
  blue: "#3b82f6",
  magenta: "#a855f7",
  cyan: "#06b6d4",
  white: "#f4f4f5",
  brightBlack: "#52525b",
  brightRed: "#f87171",
  brightGreen: "#34d399",
  brightYellow: "#fbbf24",
  brightBlue: "#60a5fa",
  brightMagenta: "#c084fc",
  brightCyan: "#22d3ee",
  brightWhite: "#ffffff"
};

const LIGHT_THEME = {
  background: "#ffffff",
  foreground: "#0f172a",
  cursor: "#0284c7",
  cursorAccent: "#ffffff",
  selectionBackground: "#bae6fd",
  selectionForeground: "#0f172a",
  black: "#0f172a",
  red: "#b91c1c",
  green: "#15803d",
  yellow: "#b45309",
  blue: "#1d4ed8",
  magenta: "#7e22ce",
  cyan: "#0e7490",
  white: "#64748b",
  brightBlack: "#475569",
  brightRed: "#b91c1c",
  brightGreen: "#15803d",
  brightYellow: "#b45309",
  brightBlue: "#1d4ed8",
  brightMagenta: "#7e22ce",
  brightCyan: "#0e7490",
  brightWhite: "#0f172a"
};

// --- Referencias cacheadas del DOM ---
// El script corre al final del documento, así que estos nodos ya existen. Se
// cachean para no repetir getElementById en cada render.
// Elementos DOM
const workspaceEl = document.getElementById("workspace");
const sidebarEl = document.getElementById("sidebar");
const terminalPanel = document.getElementById("terminal-panel");
const mainContentEl = document.querySelector(".main-content");
const panelResizerEl = document.getElementById("panel-resizer");
const modalLogin = document.getElementById("modal-login");
const appShell = document.getElementById("app-shell");
const userDisplayName = document.getElementById("user-display-name");
const userMenuUsername = document.getElementById("user-menu-username");
const btnUserMenu = document.getElementById("btn-user-menu");
const userDropdownMenu = document.getElementById("user-dropdown-menu");
const activeFileNameEl = document.getElementById("active-file-name");
const saveIndicator = document.getElementById("save-indicator");
const chkAutosave = document.getElementById("chk-autosave");
const btnSaveFile = document.getElementById("btn-save-file");
const compileStatusBadge = document.getElementById("compile-status-badge");
const treeContainer = document.getElementById("tree-container");
const sidebarTitle = document.getElementById("sidebar-title");
const sidebarActions = document.getElementById("sidebar-actions");
const sidebarViewSwitch = document.getElementById("sidebar-view-switch");
const sidebarViewSelect = document.getElementById("sidebar-view-select");

const btnRun = document.getElementById("btn-run");
const btnRunText = document.getElementById("btn-run-text");
const btnRunArrow = document.getElementById("btn-run-arrow");
const dropdownRunOptions = document.getElementById("dropdown-run-options");
const btnOptRunDraft = document.getElementById("btn-opt-run-draft");
const btnOptRunSaved = document.getElementById("btn-opt-run-saved");
const btnStop = document.getElementById("btn-stop");

const btnToggleSidebar = document.getElementById("btn-toggle-sidebar");
const btnToggleTerminalQuick = document.getElementById("btn-toggle-terminal-quick");
const quickTerminalText = document.getElementById("quick-terminal-text");

// --- Elementos del menú de usuario ---
// Se resuelven una sola vez al cargar; applyRoleUI decide su visibilidad.
// Opciones del Menú de Usuario
const menuItemFiles = document.getElementById("menu-item-files");
const menuItemCourses = document.getElementById("menu-item-courses");
const menuItemAdmin = document.getElementById("menu-item-admin");
const menuItemDocs = document.getElementById("menu-item-docs");
const userMenuRole = document.getElementById("user-menu-role");
const menuItemTheme = document.getElementById("menu-item-theme");
const menuThemeIcon = document.getElementById("menu-theme-icon");
const menuItemLayout = document.getElementById("menu-item-layout");
const menuLayoutText = document.getElementById("menu-layout-text");
const menuItemTerminalToggle = document.getElementById("menu-item-terminal-toggle");
const menuTerminalText = document.getElementById("menu-terminal-text");
const menuItemSyntax = document.getElementById("menu-item-syntax");
const menuItemAbout = document.getElementById("menu-item-about");
const menuItemPassword = document.getElementById("menu-item-password");
const menuItemLogout = document.getElementById("menu-item-logout");
const syntaxStatusBadge = document.getElementById("syntax-status-badge");
const menuItemFormatStyle = document.getElementById("menu-item-format-style");
const menuFormatText = document.getElementById("menu-format-text");
const btnFormatCode = document.getElementById("btn-format-code");
const formatStyleOptions = document.querySelectorAll(".format-style-option");
const btnSaveFormatStyle = document.getElementById("btn-save-format-style");

// --- Acciones del árbol y controles de terminal ---
// Incluye el textarea de fallback, que reemplaza a Monaco si el CDN falla.
// Botones de árbol
const btnNewFile = document.getElementById("btn-new-file");
const btnNewFolder = document.getElementById("btn-new-folder");
const btnResetTemplates = document.getElementById("btn-reset-templates");

const btnClearTerm = document.getElementById("btn-clear-term");
const btnCtrlC = document.getElementById("btn-ctrl-c");
const fallbackTextarea = document.getElementById("editor-fallback");
const editorTabsEl = document.getElementById("editor-tabs");
const runningFileBadge = document.getElementById("running-file-badge");
const openLimitListEl = document.getElementById("open-limit-list");

// ==========================================
// 1. HELPERS DE FECHA Y HORA
// ==========================================
// Helpers de presentación: convierten fechas del backend (formato SQL
// "YYYY-MM-DD HH:MM:SS" o ISO) a texto corto para la UI. No hacen cuentas de
// negocio; si la fecha es inválida devuelven el string crudo.
function formatTimeOnly(dateObj = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(dateObj.getHours())}:${pad(dateObj.getMinutes())}`;
}

// Normaliza el separador para que `new Date` lo parsee en todos los motores
// (Safari es estricto con el formato SQL) y cae al valor original si falla.
function formatFullDateTime(dateStr) {
  if (!dateStr) return "-";
  try {
    const d = new Date(dateStr.replace(" ", "T"));
    if (isNaN(d.getTime())) return dateStr;
    const pad = (n) => String(n).padStart(2, "0");
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch (e) {
    return dateStr;
  }
}

// ==========================================
// 2. TEMA, DISEÑO Y VISIBILIDAD DE PANELES
// ==========================================
// Refleja el estado de una opción de menú (clase visual + aria-checked) sin
// tocar la lógica asociada; lo usan tema, layout, terminal y sintaxis.
function setMenuToggle(itemEl, active) {
  if (!itemEl) return;
  itemEl.classList.toggle("is-on", !!active);
  itemEl.setAttribute("aria-checked", active ? "true" : "false");
}

// Aplica y persiste el tema. Debe mantener sincronizados el body, el ícono del
// menú, Monaco y xterm.js, que tienen APIs de tema independientes.
function applyTheme(theme) {
  currentTheme = theme;
  localStorage.setItem("c23_theme", theme);

  if (theme === "light") {
    document.body.classList.add("light-theme");
    document.body.classList.remove("dark-theme");
    menuThemeIcon.textContent = "☀️";
    setMenuToggle(menuItemTheme, false);
    if (editor && window.monaco) monaco.editor.setTheme("vs");
    if (term) term.options.theme = LIGHT_THEME;
  } else {
    document.body.classList.add("dark-theme");
    document.body.classList.remove("light-theme");
    menuThemeIcon.textContent = "🌙";
    setMenuToggle(menuItemTheme, true);
    if (editor && window.monaco) monaco.editor.setTheme("vs-dark");
    if (term) term.options.theme = DARK_THEME;
  }
}

menuItemTheme.addEventListener("click", () => {
  applyTheme(currentTheme === "dark" ? "light" : "dark");
  // El menú queda abierto para poder cambiar varias opciones seguidas.
});

// Cambia la orientación del panel de terminal (vertical = a la derecha,
// horizontal = abajo) y fuerza un relayout de Monaco y xterm tras el reflow.
function applyLayout(layout) {
  currentLayout = layout;
  localStorage.setItem("c23_layout", layout);

  workspaceEl.classList.remove("layout-vertical", "layout-horizontal");
  workspaceEl.classList.add(`layout-${layout}`);

  menuLayoutText.textContent = "Terminal a la derecha";
  setMenuToggle(menuItemLayout, layout === "vertical");

  if (terminalPanel) terminalPanel.style.flex = "";
  if (panelResizerEl) {
    panelResizerEl.setAttribute("aria-orientation", layout === "vertical" ? "vertical" : "horizontal");
  }

  setTimeout(() => {
    if (editor) editor.layout();
    if (fitAddon) fitAddon.fit();
  }, 100);
}

menuItemLayout.addEventListener("click", () => {
  applyLayout(currentLayout === "vertical" ? "horizontal" : "vertical");
});

// Colapsa/expande la barra lateral y relayouta el editor para que ocupe el
// ancho liberado.
function applySidebar(visible) {
  sidebarVisible = visible;
  localStorage.setItem("c23_sidebar", visible ? "true" : "false");
  sidebarEl.classList.toggle("collapsed", !visible);

  setTimeout(() => {
    if (editor) editor.layout();
    if (fitAddon) fitAddon.fit();
  }, 100);
}

btnToggleSidebar.addEventListener("click", () => {
  applySidebar(!sidebarVisible);
});

// Muestra u oculta la terminal. Al mostrarla hay que reajustar el fit de xterm
// porque mientras estuvo oculta su tamaño fue cero.
function setTerminalVisibility(visible) {
  terminalVisible = visible;
  localStorage.setItem("c23_terminal_visible", visible ? "true" : "false");
  terminalPanel.classList.toggle("hidden", !visible);
  if (mainContentEl) mainContentEl.classList.toggle("terminal-hidden", !visible);

  menuTerminalText.textContent = "Mostrar terminal";
  setMenuToggle(menuItemTerminalToggle, visible);
  quickTerminalText.textContent = visible ? "Terminal" : "Ver Terminal";

  setTimeout(() => {
    if (editor) editor.layout();
    if (visible && fitAddon) fitAddon.fit();
  }, 100);
}

btnToggleTerminalQuick.addEventListener("click", () => {
  setTerminalVisibility(!terminalVisible);
});

menuItemTerminalToggle.addEventListener("click", () => {
  setTerminalVisibility(!terminalVisible);
});

// Los dos menús desplegables (usuario y opciones de ejecución) son mutuamente
// excluyentes: abrir uno cierra el otro.
// Menús desplegables
btnUserMenu.addEventListener("click", (e) => {
  e.stopPropagation();
  dropdownRunOptions.classList.remove("open");
  userDropdownMenu.classList.toggle("open");
});

btnRunArrow.addEventListener("click", (e) => {
  e.stopPropagation();
  userDropdownMenu.classList.remove("open");
  dropdownRunOptions.classList.toggle("open");
});

function closeAllDropdowns() {
  userDropdownMenu.classList.remove("open");
  dropdownRunOptions.classList.remove("open");
}

document.addEventListener("click", (e) => {
  if (!e.target.closest(".dropdown-container") && !e.target.closest(".split-btn-container")) {
    closeAllDropdowns();
  }
});

// Preferencia de autoguardado: si se activa con cambios pendientes, se guarda
// de inmediato en lugar de esperar al próximo edit.
// Autoguardado toggle
if (chkAutosave) {
  chkAutosave.checked = autosaveEnabled;
  chkAutosave.addEventListener("change", (e) => {
    autosaveEnabled = e.target.checked;
    localStorage.setItem("c23_autosave", autosaveEnabled ? "true" : "false");
    if (autosaveEnabled && isDirty) {
      saveCurrentFile();
    }
  });
}

// ==========================================
// 3. AUTENTICACIÓN Y SESIÓN
// ==========================================
// Punto de entrada de la sesión: si hay token guardado se valida contra el
// backend (/api/auth/me). Cualquier fallo (401, red caída, token corrupto) se
// trata como "sin sesión" y se limpia el token local. La cookie HttpOnly no se
// puede borrar desde acá; el backend la invalida en /api/auth/logout.
async function checkAuth() {
  if (currentToken) {
    try {
      const res = await fetch("/api/auth/me", {
        headers: { "Authorization": `Bearer ${currentToken}` }
      });
      if (res.ok) {
        const data = await res.json();
        await onAuthSuccess(data.user, currentToken);
        return;
      }
    } catch (err) {
      // Sin conexión: se muestra el login.
    }
  }
  localStorage.removeItem("c23_token");
  currentToken = null;
  showLoginModal();
}

// El IDE solo se muestra (y se inicializa) con una sesión confirmada.
// Hace visible el shell y ejecuta la inicialización pesada una sola vez.
// El orden importa: terminal y resizer antes que el editor, y el fit al final
// para que xterm mida con el layout ya aplicado.
function showWorkspace() {
  appShell.hidden = false;
  if (workspaceInitialized) return;
  workspaceInitialized = true;
  initTerminal();
  initPanelResizer();
  initEditor();
  updateRunningBadge();
  updateRunButtonLabel();
  scheduleTerminalFit();
}

// Estado de "sin sesión": oculta el IDE para no mostrar datos del usuario
// anterior, abre el login y renderiza el captcha si está configurado.
function showLoginModal() {
  appShell.hidden = true;
  modalLogin.classList.add("open");
  renderTurnstile();
  setTimeout(() => document.getElementById("auth-username").focus(), 50);
}

function hideLoginModal() {
  modalLogin.classList.remove("open");
}

// Sesión vencida o invalidada (logout en otra pestaña, cambio de contraseña,
// reseteo por un administrador): se vuelve a la pantalla de login.
// Idempotente: si ya no hay usuario no hace nada, para evitar alerts duplicados
// cuando varias requests fallan con 401 al mismo tiempo. Recarga la página para
// descartar todo el estado en memoria.
function handleSessionExpired() {
  if (!currentUser) return;
  currentUser = null;
  localStorage.removeItem("c23_token");
  alert("Tu sesión expiró o fue cerrada. Volvé a iniciar sesión.");
  window.location.reload();
}

// ==========================================
// 3.0. CLOUDFLARE TURNSTILE (ANTI-BOT)
// ==========================================
// Carga el script de Turnstile una sola vez y reutiliza la misma promesa para
// llamadas concurrentes. Si falla, descarta la promesa para permitir reintentar
// en el próximo render.
function loadTurnstileScript() {
  if (window.turnstile) return Promise.resolve();
  if (!turnstileLoadPromise) {
    turnstileLoadPromise = new Promise((resolve, reject) => {
      window.__c23TurnstileReady = () => resolve();
      const script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=__c23TurnstileReady";
      script.async = true;
      script.defer = true;
      script.onerror = () => {
        turnstileLoadPromise = null;
        reject(new Error("No se pudo cargar Turnstile"));
      };
      document.head.appendChild(script);
    });
  }
  return turnstileLoadPromise;
}

// Renderiza (o resetea) el widget anti-bot. Si el backend no configuró site key
// se oculta el contenedor y el flujo de login sigue sin captcha.
async function renderTurnstile() {
  const container = document.getElementById("turnstile-container");
  const siteKey = appConfig.turnstile_site_key;
  if (!siteKey) {
    container.hidden = true;
    return;
  }
  container.hidden = false;
  try {
    await loadTurnstileScript();
  } catch (e) {
    showAuthError("No se pudo cargar la verificación anti-bot. Revisá tu conexión y recargá la página.");
    return;
  }
  if (turnstileWidgetId !== null) {
    window.turnstile.reset(turnstileWidgetId);
    return;
  }
  turnstileWidgetId = window.turnstile.render(container, {
    sitekey: siteKey,
    theme: currentTheme === "light" ? "light" : "dark",
    language: "es"
  });
}

// Devuelve el token del captcha o "" si no aplica; un string vacío hace que
// submitAuthRequest corte antes de llamar al backend.
function getTurnstileToken() {
  if (!appConfig.turnstile_site_key || turnstileWidgetId === null || !window.turnstile) return "";
  return window.turnstile.getResponse(turnstileWidgetId) || "";
}

function resetTurnstile() {
  if (turnstileWidgetId !== null && window.turnstile) {
    window.turnstile.reset(turnstileWidgetId);
  }
}

// ==========================================
// 3.0.1. FORTALEZA DE CONTRASEÑAS
// ==========================================
// Etiquetas y regex de la política de contraseñas. Los regex aceptan letras
// acentuadas y ñ para no rechazar contraseñas en español.
const PASSWORD_STRENGTH_LABELS = ["Muy débil", "Débil", "Aceptable", "Fuerte", "Muy fuerte"];
const LETTER_RE = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/;
const NON_LETTER_RE = /[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/;

// Texto informativo de los formularios, armado con la política que publica el
// backend para no duplicar valores hardcodeados.
function passwordPolicyText() {
  const min = (appConfig.password_policy || {}).min_length || 8;
  return `Mínimo ${min} caracteres, combinando letras con números o símbolos.`;
}

// Estima la fortaleza con entropía aproximada (tamaño del alfabeto usado por
// longitud) y baja el nivel si hay incumplimientos. Es una heurística de UX: el
// backend vuelve a validar y además rechaza contraseñas comunes.
// Misma política que valida el servidor (backend/security.py). El servidor
// tiene la última palabra (también rechaza contraseñas muy comunes).
function evaluatePassword(password, username = "", email = "") {
  const policy = appConfig.password_policy || {};
  const min = policy.min_length || 8;
  const max = policy.max_length || 128;
  const issues = [];
  if (password.length < min) issues.push(`al menos ${min} caracteres`);
  if (password.length > max) issues.push(`como máximo ${max} caracteres`);
  if (!LETTER_RE.test(password)) issues.push("al menos una letra");
  if (!NON_LETTER_RE.test(password)) issues.push("un número o símbolo");
  if (password && password.trim() !== password) issues.push("sin espacios al inicio o al final");
  const lowered = password.toLowerCase();
  if (username && username.length >= 3 && lowered.includes(username.toLowerCase())) {
    issues.push("no contener el nombre de usuario");
  }
  const localPart = (email || "").split("@")[0].toLowerCase();
  if (localPart.length >= 3 && lowered.includes(localPart)) {
    issues.push("no contener el correo electrónico");
  }

  let pool = 0;
  if (/[a-z]/.test(password)) pool += 26;
  if (/[A-Z]/.test(password)) pool += 26;
  if (/[0-9]/.test(password)) pool += 10;
  if (/[^A-Za-z0-9]/.test(password)) pool += 33;
  const entropy = password.length * Math.log2(pool || 1);
  let level = entropy < 28 ? 0 : entropy < 36 ? 1 : entropy < 60 ? 2 : entropy < 80 ? 3 : 4;
  if (issues.length) level = Math.min(level, 1);
  return { level, issues };
}

// Pinta la barra de 5 segmentos, la etiqueta y los requisitos faltantes. Con
// contraseña vacía limpia el medidor en lugar de mostrar "Muy débil".
function renderPasswordStrength(meter, password, username = "", email = "") {
  if (!meter) return;
  meter.textContent = "";
  if (!password) {
    meter.removeAttribute("data-level");
    return;
  }
  const { level, issues } = evaluatePassword(password, username, email);
  meter.dataset.level = String(level);

  const bar = makeEl("div", "password-strength-bar");
  for (let i = 0; i < 5; i++) {
    bar.appendChild(makeEl("span", i <= level ? "on" : ""));
  }
  meter.appendChild(bar);

  const label = makeEl("div", "password-strength-label", "Fortaleza: ");
  label.appendChild(makeEl("strong", "", PASSWORD_STRENGTH_LABELS[level]));
  meter.appendChild(label);

  if (issues.length) {
    meter.appendChild(makeEl("div", "password-strength-issues", `Falta: ${issues.join(", ")}.`));
  }
}

// Mensaje acumulado de requisitos incumplidos, reutilizado por login, registro,
// cambio de contraseña y formularios de administración.
function passwordIssuesMessage(password, username = "", email = "") {
  const { issues } = evaluatePassword(password, username, email);
  return issues.length ? `La contraseña debe tener: ${issues.join(", ")}.` : "";
}

// Conecta un input con su medidor. `contextFn` aporta usuario/email actuales
// para detectar contraseñas que los contienen.
function attachPasswordStrength(inputId, meterId, contextFn = () => ({})) {
  const input = document.getElementById(inputId);
  const meter = document.getElementById(meterId);
  if (!input || !meter) return;
  input.addEventListener("input", () => {
    const ctx = contextFn() || {};
    renderPasswordStrength(meter, input.value, ctx.username || "", ctx.email || "");
  });
}

// Sincroniza textos de política y el botón de registro con la config del
// servidor. Si el registro está deshabilitado y el formulario estaba en modo
// registro, se vuelve a login.
function applyAuthPolicyTexts() {
  document.querySelectorAll(".password-policy-text").forEach(el => {
    el.textContent = passwordPolicyText();
  });
  document.getElementById("btn-toggle-auth-mode").hidden = !appConfig.allow_registration;
  if (!appConfig.allow_registration && isAuthRegisterMode) {
    setAuthRegisterMode(false);
  }
}

// Traduce el identificador de rol a texto para badges y menús.
function roleLabel(role) {
  return {
    student: "Estudiante",
    teacher: "Docente",
    admin: "Administrador"
  }[role] || "Estudiante";
}

// Ajusta la UI al rol: administración solo para admin, cursos para
// student/teacher. También oculta el selector de vista de compartidos, que solo
// tiene sentido para docentes.
function applyRoleUI(user) {
  const role = user ? user.role : null;
  const isAdmin = role === "admin";
  const hasCourses = role === "student" || role === "teacher";

  menuItemAdmin.style.display = isAdmin ? "" : "none";
  menuItemCourses.style.display = hasCourses ? "" : "none";

  if (role !== "teacher") {
    if (sidebarViewSwitch) sidebarViewSwitch.style.display = "none";
    if (role !== "teacher" && sidebarView !== "workspace") {
      setSidebarView("workspace");
    }
  }

  if (role) {
    userMenuRole.textContent = roleLabel(role);
    userMenuRole.dataset.role = role;
    userMenuRole.style.display = "";
  } else {
    userMenuRole.textContent = "";
    userMenuRole.style.display = "none";
  }
}

// Carga los datos que dependen del rol después del login. Para docentes trae
// sus cursos y así decide si mostrar la vista de compartidos; para estudiantes
// trae la lista de archivos que decidió compartir. Un error de red no bloquea
// el workspace: se degrada a la vista normal.
async function initializeRoleWorkspace() {
  teacherCourses = [];
  teacherSharedFiles = [];
  studentSharedPaths = new Set();

  if (!currentUser) {
    if (sidebarViewSwitch) sidebarViewSwitch.style.display = "none";
    setSidebarView("workspace");
    return;
  }

  if (currentUser.role === "teacher") {
    try {
      const res = await authFetch("/api/my-courses");
      if (res.ok) {
        const data = await res.json();
        teacherCourses = data.courses || [];
      }
    } catch (e) {
      teacherCourses = [];
    }

    const hasCourses = teacherCourses.length > 0;
    if (sidebarViewSwitch) {
      sidebarViewSwitch.style.display = hasCourses ? "" : "none";
    }
    setSidebarView("workspace");
  } else if (currentUser.role === "student") {
    await loadStudentSharedFiles();
    setSidebarView("workspace");
  } else {
    if (sidebarViewSwitch) sidebarViewSwitch.style.display = "none";
    setSidebarView("workspace");
  }
}

// Set local de rutas compartidas por el estudiante, usado para pintar el ícono
// en el árbol. Si falla la consulta queda vacío: el árbol sigue funcionando,
// solo pierde esa marca.
async function loadStudentSharedFiles() {
  studentSharedPaths = new Set();
  if (!currentUser || currentUser.role !== "student") return;

  try {
    const res = await authFetch("/api/shared-files");
    if (!res.ok) return;
    const data = await res.json();
    (data.files || []).forEach(item => studentSharedPaths.add(item.path));
  } catch (e) {
    // La vista de archivos sigue funcionando aunque no se pueda consultar el estado.
  }
}

// Alterna entre "Mis archivos" y "Compartidos". El backend decide qué archivos
// ve cada docente; acá solo se elige qué listado pedir.
function setSidebarView(view) {
  sidebarView = view === "shared" ? "shared" : "workspace";

  if (sidebarViewSelect) sidebarViewSelect.value = sidebarView;

  const isSharedView = sidebarView === "shared" && currentUser && currentUser.role === "teacher";
  if (sidebarTitle) sidebarTitle.textContent = isSharedView ? "Archivos compartidos" : "Archivos";
  if (sidebarActions) sidebarActions.style.display = isSharedView ? "none" : "";

  if (isSharedView) {
    loadTeacherSharedFiles();
  } else {
    renderFileTree();
  }
}

// Pide al backend el árbol de archivos compartidos por curso/estudiante y
// muestra los estados de carga y error dentro del propio contenedor del árbol.
async function loadTeacherSharedFiles() {
  if (!currentUser || currentUser.role !== "teacher") return;

  if (!treeContainer) return;
  treeContainer.innerHTML = "";
  treeContainer.appendChild(makeEl("p", "shared-empty", "Cargando archivos compartidos..."));

  try {
    const res = await authFetch("/api/shared-files");
    const data = await res.json();
    if (!res.ok) {
      treeContainer.innerHTML = "";
      treeContainer.appendChild(makeEl("p", "shared-empty", data.error || "No se pudieron cargar los archivos compartidos."));
      return;
    }
    teacherSharedFiles = data.courses || [];
    renderTeacherSharedFiles();
  } catch (e) {
    treeContainer.innerHTML = "";
    treeContainer.appendChild(makeEl("p", "shared-empty", "Error de conexión con el servidor."));
  }
}

// Renderiza cursos -> estudiantes -> archivos. Todo es de sólo lectura: el
// click abre una pestaña marcada como shared, sin botones de edición.
function renderTeacherSharedFiles() {
  if (!treeContainer) return;
  treeContainer.innerHTML = "";

  if (!teacherSharedFiles.length) {
    const msg = teacherCourses.length
      ? "Todavía no hay archivos compartidos por los estudiantes de tus cursos."
      : "No tenés cursos asignados.";
    treeContainer.appendChild(makeEl("p", "shared-empty", msg));
    return;
  }

  teacherSharedFiles.forEach(course => {
    const courseEl = makeEl("div", "shared-course");

    const courseHeader = makeEl("div", "shared-course-header");
    courseHeader.appendChild(makeEl("span", "shared-course-title", course.name));
    courseHeader.appendChild(makeEl("span", "course-short-badge", course.short_name));
    courseEl.appendChild(courseHeader);

    (course.students || []).forEach(student => {
      const studentEl = makeEl("div", "shared-student");

      const studentHeader = makeEl("div", "shared-student-header");
      studentHeader.appendChild(makeEl("span", "shared-student-name", `👤 ${student.username}`));
      studentHeader.appendChild(makeEl("span", "shared-file-count", String((student.files || []).length)));
      studentEl.appendChild(studentHeader);

      (student.files || []).forEach(file => {
        const fileEl = makeEl("div", "shared-file-node");
        fileEl.title = `${file.path} — sólo lectura`;
        fileEl.appendChild(makeEl("span", "node-icon", file.path.endsWith(".h") ? "🅗" : "🅒"));
        fileEl.appendChild(makeEl("span", "shared-file-path", file.path));
        fileEl.appendChild(makeEl("span", "shared-lock", "🔒"));
        fileEl.addEventListener("click", () => openSharedFile(course, student, file.path));
        studentEl.appendChild(fileEl);
      });

      courseEl.appendChild(studentEl);
    });

    treeContainer.appendChild(courseEl);
  });
}

// Abre un archivo compartido en una pestaña de sólo lectura. La identidad de la
// pestaña incluye studentId para poder abrir el mismo path de dos estudiantes
// distintos sin colisionar.
async function openSharedFile(course, student, path) {
  if (!currentUser || currentUser.role !== "teacher") return;

  const existing = findOpenTab(path, student.id);
  if (existing) {
    activateTab(existing);
    return;
  }

  if (openTabs.length >= maxOpenFiles) {
    pendingOpenPath = path;
    pendingOpenShared = { course, student, path };
    openOpenLimitModal(path);
    return;
  }

  try {
    const res = await authFetch(
      `/api/shared-files/content?student_id=${encodeURIComponent(student.id)}&path=${encodeURIComponent(path)}`
    );
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || "No se pudo abrir el archivo compartido.");
      return;
    }

    const tab = createTab(path, data.file.content, {
      shared: {
        studentId: student.id,
        studentUsername: student.username,
        courseId: course.id,
        courseName: course.name,
        courseShortName: course.short_name
      },
      updatedAt: data.file.updated_at
    });
    activateTab(tab);
  } catch (e) {
    alert("Error de conexión al abrir el archivo compartido.");
  }
}

// Comparte o deja de compartir un archivo propio. El estado local solo se
// actualiza con la respuesta del backend (data.shared); no se asume el cambio.
async function toggleShareFile(path) {
  if (!currentUser || currentUser.role !== "student") return;

  const isShared = studentSharedPaths.has(path);
  try {
    const res = await authFetch("/api/shared-files", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path,
        action: isShared ? "unshare" : "share"
      })
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || "No se pudo actualizar el archivo compartido.");
      return;
    }

    if (data.shared) {
      studentSharedPaths.add(path);
    } else {
      studentSharedPaths.delete(path);
    }
    renderFileTree();
  } catch (e) {
    alert("Error de conexión con el servidor.");
  }
}

if (sidebarViewSelect) {
  sidebarViewSelect.addEventListener("change", () => {
    setSidebarView(sidebarViewSelect.value);
  });
}

// Wrapper de fetch que agrega el bearer token. No reintenta ni refresca tokens:
// si el backend responde 401 con sesión activa, la sesión murió y se sale al
// login. Los llamadores siguen siendo responsables de mirar res.ok.
function authFetch(path, options = {}) {
  const headers = Object.assign({}, options.headers || {});
  if (currentToken) headers["Authorization"] = `Bearer ${currentToken}`;
  return fetch(path, Object.assign({}, options, { headers })).then(res => {
    // Si la sesión dejó de ser válida, volver a la pantalla de login.
    if (res.status === 401 && currentUser) handleSessionExpired();
    return res;
  });
}

// Trae configuración pública (registro, site key de Turnstile, política de
// contraseñas y límite de pestañas). Si falla se usan los valores por defecto
// ya declarados en appConfig.
async function loadAppConfig() {
  try {
    const res = await fetch("/api/config");
    if (!res.ok) return;
    const data = await res.json();
    const limit = Number(data.max_open_files);
    if (Number.isInteger(limit) && limit > 0) {
      maxOpenFiles = limit;
    }
    appConfig = Object.assign(appConfig, {
      allow_registration: data.allow_registration !== false,
      turnstile_site_key: data.turnstile_site_key || "",
      password_policy: data.password_policy || appConfig.password_policy
    });
  } catch (e) {
    console.error("No se pudo cargar la configuración:", e);
  }
  applyAuthPolicyTexts();
}

// Secuencia post-login: guarda credenciales, actualiza la UI, monta el
// workspace, carga archivos y datos de rol, y recién entonces abre el socket.
// El orden garantiza que el servidor ya conoce la sesión cuando llega /ws.
async function onAuthSuccess(user, token) {
  currentUser = user;
  currentToken = token;
  localStorage.setItem("c23_token", token);
  userDisplayName.textContent = user.username;
  userMenuUsername.textContent = user.username;
  applyRoleUI(user);
  hideLoginModal();
  document.getElementById("auth-password").value = "";

  showWorkspace();
  await loadFilesAndInit();
  await initializeRoleWorkspace();
  connectWebSocket();
}

function showAuthError(message) {
  const errDiv = document.getElementById("auth-error");
  errDiv.textContent = message;
  errDiv.style.display = message ? "block" : "none";
}

// Único camino para login y registro. Agrega el token de Turnstile si está
// configurado, bloquea dobles envíos y restaura el botón pase lo que pase. Los
// tokens de captcha son de un solo uso: se resetean si no hubo sesión.
async function submitAuthRequest(url, payload, fallbackError) {
  if (authRequestInFlight) return;
  showAuthError("");

  if (appConfig.turnstile_site_key) {
    const token = getTurnstileToken();
    if (!token) {
      showAuthError("Completá la verificación anti-bot antes de continuar.");
      return;
    }
    payload["cf-turnstile-response"] = token;
  }

  const submitBtn = document.getElementById("btn-submit-auth");
  authRequestInFlight = true;
  submitBtn.disabled = true;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      await onAuthSuccess(data.user, data.token);
      return;
    }
    showAuthError(data.error || fallbackError);
  } catch (err) {
    showAuthError("Error de conexión con el servidor.");
  } finally {
    authRequestInFlight = false;
    submitBtn.disabled = false;
    // Los tokens de Turnstile son de un solo uso.
    if (!currentUser) resetTurnstile();
  }
}

// Validación mínima de campos vacíos; el resto (credenciales, bloqueo por
// intentos, captcha) lo resuelve el backend.
function doLogin(username, password) {
  if (!username || !password) {
    showAuthError("Completá usuario y contraseña.");
    return;
  }
  return submitAuthRequest("/api/auth/login", { username, password }, "Fallo al iniciar sesión.");
}

// El registro exige código de invitación y valida la política en el navegador
// para dar feedback inmediato. El backend repite esas validaciones y además
// verifica el código y el captcha.
function doRegister(username, email, password, registrationCode) {
  if (!username || !email || !password || !registrationCode) {
    showAuthError("Completá usuario, email, contraseña y código de registro.");
    return;
  }
  const issues = passwordIssuesMessage(password, username, email);
  if (issues) {
    showAuthError(issues);
    return;
  }
  return submitAuthRequest("/api/auth/register",
    { username, email, password, registration_code: registrationCode }, "Fallo en el registro.");
}

// Logout: intenta invalidar la sesión en el backend (cookie + token), limpia el
// estado local y recarga. Aunque la llamada falle se borra el token local;
// `skipBeforeUnloadPrompt` evita el diálogo de cambios sin guardar.
menuItemLogout.addEventListener("click", async () => {
  closeAllDropdowns();
  if (confirm("¿Deseas cerrar la sesión actual?")) {
    try {
      await authFetch("/api/auth/logout", { method: "POST" });
    } catch (e) {}
    localStorage.removeItem("c23_token");
    currentToken = null;
    currentUser = null;
    if (socket) socket.close();
    // Recargar descarta por completo el editor, la terminal y los datos
    // del usuario que quedaron en memoria.
    skipBeforeUnloadPrompt = true;
    window.location.reload();
  }
});

// Abre el modal de cambio de contraseña limpio: campos y medidor reseteados.
function openChangePasswordModal() {
  document.getElementById("current-password").value = "";
  document.getElementById("new-password").value = "";
  document.getElementById("confirm-new-password").value = "";
  renderPasswordStrength(document.getElementById("new-password-strength"), "");
  const errDiv = document.getElementById("change-password-error");
  errDiv.textContent = "";
  errDiv.style.display = "none";
  document.getElementById("modal-change-password").classList.add("open");
  document.getElementById("current-password").focus();
}

// Cambio de contraseña del usuario logueado. Valida política y coincidencia
// antes de llamar al backend; si el backend invalida la sesión, el próximo 401
// llevará al login.
async function doChangePassword(currentPassword, newPassword, confirmPassword) {
  const errDiv = document.getElementById("change-password-error");
  errDiv.style.display = "none";

  const issues = passwordIssuesMessage(newPassword, currentUser ? currentUser.username : "",
    currentUser ? currentUser.email : "");
  if (issues) {
    errDiv.textContent = issues;
    errDiv.style.display = "block";
    return;
  }

  if (newPassword !== confirmPassword) {
    errDiv.textContent = "La nueva contraseña y su confirmación no coinciden.";
    errDiv.style.display = "block";
    return;
  }

  if (currentPassword === newPassword) {
    errDiv.textContent = "La nueva contraseña debe ser diferente a la actual.";
    errDiv.style.display = "block";
    return;
  }

  try {
    const res = await fetch("/api/auth/password", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${currentToken}`
      },
      body: JSON.stringify({
        current_password: currentPassword,
        new_password: newPassword
      })
    });
    const data = await res.json();

    if (res.ok) {
      document.getElementById("modal-change-password").classList.remove("open");
      alert(data.message || "Contraseña actualizada con éxito.");
    } else {
      errDiv.textContent = data.error || "No se pudo cambiar la contraseña.";
      errDiv.style.display = "block";
    }
  } catch (err) {
    errDiv.textContent = "Error de conexión con el servidor.";
    errDiv.style.display = "block";
  }
}

menuItemPassword.addEventListener("click", () => {
  closeAllDropdowns();
  openChangePasswordModal();
});

document.getElementById("btn-submit-change-password").addEventListener("click", () => {
  doChangePassword(
    document.getElementById("current-password").value,
    document.getElementById("new-password").value,
    document.getElementById("confirm-new-password").value
  );
});

// Conmuta el formulario entre login y registro: textos, campos visibles,
// autocomplete y medidor. El backend puede deshabilitar el registro, en cuyo
// caso el botón queda oculto (applyAuthPolicyTexts).
function setAuthRegisterMode(registerMode) {
  isAuthRegisterMode = registerMode;
  document.getElementById("auth-modal-title").textContent = registerMode ? "Registrar Cuenta" : "Iniciar Sesión";
  document.getElementById("auth-username-label").textContent = registerMode ? "Usuario" : "Usuario o Email";
  document.getElementById("group-email").style.display = registerMode ? "block" : "none";
  document.getElementById("group-registration-code").style.display = registerMode ? "block" : "none";
  document.getElementById("btn-submit-auth").textContent = registerMode ? "Crear Cuenta" : "Entrar";
  document.getElementById("btn-toggle-auth-mode").textContent = registerMode ? "¿Ya tienes cuenta? Inicia sesión" : "¿No tienes cuenta? Regístrate";
  const passwordInput = document.getElementById("auth-password");
  passwordInput.setAttribute("autocomplete", registerMode ? "new-password" : "current-password");
  const meter = document.getElementById("auth-password-strength");
  meter.hidden = !registerMode;
  renderPasswordStrength(meter, registerMode ? passwordInput.value : "",
    document.getElementById("auth-username").value.trim(),
    document.getElementById("auth-email").value.trim());
  showAuthError("");
}

document.getElementById("btn-toggle-auth-mode").addEventListener("click", () => {
  setAuthRegisterMode(!isAuthRegisterMode);
});

// Junta los valores del formulario y delega según el modo; ambos caminos
// terminan en submitAuthRequest.
function submitAuthForm() {
  const u = document.getElementById("auth-username").value.trim();
  const p = document.getElementById("auth-password").value;
  const e = document.getElementById("auth-email").value.trim();
  const code = document.getElementById("auth-registration-code").value.trim();
  if (isAuthRegisterMode) doRegister(u, e, p, code); else doLogin(u, p);
}

document.getElementById("btn-submit-auth").addEventListener("click", submitAuthForm);
document.getElementById("auth-form").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    submitAuthForm();
  }
});

attachPasswordStrength("auth-password", "auth-password-strength", () => ({
  username: document.getElementById("auth-username").value.trim(),
  email: document.getElementById("auth-email").value.trim()
}));
attachPasswordStrength("new-password", "new-password-strength", () => ({
  username: currentUser ? currentUser.username : "",
  email: currentUser ? currentUser.email : ""
}));
attachPasswordStrength("admin-user-password", "admin-user-password-strength", () => ({
  username: document.getElementById("admin-user-username").value.trim(),
  email: document.getElementById("admin-user-email").value.trim()
}));
attachPasswordStrength("admin-reset-password-input", "admin-reset-password-strength");
attachPasswordStrength("teacher-student-password", "teacher-student-password-strength", () => ({
  username: document.getElementById("teacher-student-password").dataset.username || "",
  email: document.getElementById("teacher-student-password").dataset.email || ""
}));

// ==========================================
// 3.1. CURSOS, DOCENTES Y ADMINISTRACIÓN
// ==========================================
// Helpers de construcción de DOM usados por las tablas y listados de admin.
// Crean nodos con textContent (nunca innerHTML con datos de usuario) para
// evitar inyecciones.
function makeEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function makeCell(text) {
  return makeEl("td", "", text);
}

function showAdminMessage(el, text, type = "") {
  if (!el) return;
  el.className = "admin-message" + (type ? ` ${type}` : "");
  el.textContent = text || "";
  el.style.display = text ? "block" : "none";
}

let adminCurrentCourse = null;
let adminUsersFilterApplied = false;

// Cambia de pestaña dentro del modal de administración y sincroniza clases y
// paneles. Al volver a "courses" sin curso seleccionado se cierra el detalle.
function switchAdminTab(tab) {
  adminCurrentTab = tab;
  document.querySelectorAll(".admin-tab").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.adminTab === tab);
  });
  document.querySelectorAll(".admin-tab-panel").forEach(panel => {
    panel.style.display = panel.id === `admin-tab-${tab}` ? "" : "none";
  });

  if (tab === "courses" && !adminCurrentCourse) {
    closeAdminCourseDetail();
  }
}

// El modal de admin solo se abre para rol admin; igualmente cada endpoint
// revalida el rol en el servidor.
async function openAdminModal() {
  if (!currentUser || currentUser.role !== "admin") return;
  document.getElementById("modal-admin").classList.add("open");
  switchAdminTab(adminCurrentTab || "courses");
  await refreshAdminData();
}

// Recarga cursos y luego el detalle abierto (si hay) y la tabla de usuarios
// respetando el filtro aplicado. Un error corta el refresco y se muestra en el
// panel de cursos.
async function refreshAdminData() {
  try {
    const coursesRes = await authFetch("/api/admin/courses");
    if (!coursesRes.ok) {
      const err = await coursesRes.json().catch(() => ({}));
      throw new Error(err.error || "No se pudieron cargar los cursos.");
    }
    const coursesData = await coursesRes.json();
    adminCourses = coursesData.courses || [];
    renderAdminCourses();

    if (adminCurrentCourse) {
      await loadAdminCourseDetail(adminCurrentCourse.id);
    }

    if (adminUsersFilterApplied) {
      await filterAdminUsers();
    } else {
      renderAdminUsers();
    }
  } catch (err) {
    showAdminMessage(document.getElementById("admin-courses-message"), err.message, "error");
  }
}

// Pinta la tabla de cursos. `students_count` puede venir del backend o
// calcularse; se usa ?? 0 para tolerar respuestas parciales.
function renderAdminCourses() {
  const tbody = document.getElementById("admin-courses-table-body");
  if (!tbody) return;
  tbody.innerHTML = "";

  if (!adminCourses.length) {
    const tr = document.createElement("tr");
    const td = makeCell("Todavía no hay cursos creados.");
    td.colSpan = 6;
    td.className = "admin-empty";
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  adminCourses.forEach(course => {
    const tr = document.createElement("tr");
    tr.appendChild(makeCell(String(course.id)));
    tr.appendChild(makeCell(course.name));
    tr.appendChild(makeCell(course.short_name));
    tr.appendChild(makeCell(String(course.students_count ?? 0)));
    const teachers = (course.teachers || []).map(t => t.username).join(", ") || "—";
    tr.appendChild(makeCell(teachers));

    const actionsTd = document.createElement("td");
    const detailBtn = makeEl("button", "btn btn-secondary btn-sm", "Ver detalle");
    detailBtn.type = "button";
    detailBtn.addEventListener("click", () => openAdminCourseDetail(course.id));
    actionsTd.appendChild(detailBtn);
    tr.appendChild(actionsTd);

    tbody.appendChild(tr);
  });
}

// Navegación lista -> detalle dentro del mismo modal, sin recargar la página.
async function openAdminCourseDetail(courseId) {
  const listView = document.getElementById("admin-courses-view-list");
  const detailView = document.getElementById("admin-courses-view-detail");
  if (listView) listView.style.display = "none";
  if (detailView) detailView.style.display = "block";

  showAdminMessage(document.getElementById("admin-course-detail-message"), "");
  await loadAdminCourseDetail(courseId);
}

function closeAdminCourseDetail() {
  adminCurrentCourse = null;
  const listView = document.getElementById("admin-courses-view-list");
  const detailView = document.getElementById("admin-courses-view-detail");
  if (listView) listView.style.display = "block";
  if (detailView) detailView.style.display = "none";
}

// Carga en paralelo el detalle del curso y la lista de docentes. El detalle
// trae estudiantes y docentes asignados; la lista se filtra en el cliente para
// no ofrecer duplicados.
async function loadAdminCourseDetail(courseId) {
  try {
    const [detailRes, teachersRes] = await Promise.all([
      authFetch(`/api/admin/courses?course_id=${courseId}`),
      authFetch("/api/admin/users?role=teacher")
    ]);

    if (!detailRes.ok) {
      const err = await detailRes.json().catch(() => ({}));
      throw new Error(err.error || "No se pudo cargar el detalle del curso.");
    }

    const detailData = await detailRes.json();
    const teachersData = teachersRes.ok ? await teachersRes.json() : { users: [] };
    const course = detailData.course;
    adminCurrentCourse = course;

    // Encabezado del detalle: nombre, nombre corto, id y conteo de inscriptos.
    // Los nodos se buscan por id y se toleran nulos si el HTML cambia.
    // Encabezado
    const titleEl = document.getElementById("admin-course-detail-title");
    const subtitleEl = document.getElementById("admin-course-detail-subtitle");
    if (titleEl) titleEl.textContent = `${course.name} (${course.short_name})`;
    if (subtitleEl) {
      subtitleEl.textContent = `ID: ${course.id} • ${course.students_count || (course.students || []).length} estudiante(s) inscripto(s)`;
    }

    // Docentes asignados
    const teachersListEl = document.getElementById("admin-course-detail-teachers-list");
    if (teachersListEl) {
      teachersListEl.innerHTML = "";
      const assignedTeachers = course.teachers || [];
      if (!assignedTeachers.length) {
        teachersListEl.appendChild(makeEl("p", "admin-empty", "Este curso todavía no tiene docentes a cargo."));
      } else {
        assignedTeachers.forEach(teacher => {
          const row = makeEl("div", "teacher-row");
          row.appendChild(makeEl("span", "", `${teacher.username} — ${teacher.email}`));
          const removeBtn = makeEl("button", "btn btn-secondary btn-sm", "Quitar");
          removeBtn.type = "button";
          removeBtn.addEventListener("click", () => openConfirmRemoveTeacher(course.id, teacher.id, teacher.username));
          row.appendChild(removeBtn);
          teachersListEl.appendChild(row);
        });
      }
    }

    // Selector para asociar nuevo docente (filtrar docentes que ya están en el curso)
    const teacherSelect = document.getElementById("admin-course-detail-teacher-select");
    if (teacherSelect) {
      const assignedIds = new Set((course.teachers || []).map(t => t.id));
      const availableTeachers = (teachersData.users || []).filter(t => !assignedIds.has(t.id));
      setSelectOptions(
        teacherSelect,
        availableTeachers,
        t => t.id,
        t => `${t.username} — ${t.email}`,
        "No hay más docentes disponibles"
      );
      const addTeacherBtn = document.getElementById("btn-admin-course-detail-add-teacher");
      if (addTeacherBtn) addTeacherBtn.disabled = availableTeachers.length === 0;
    }

    // Tabla de estudiantes inscriptos
    const studentsTbody = document.getElementById("admin-course-detail-students-table-body");
    if (studentsTbody) {
      studentsTbody.innerHTML = "";
      const students = course.students || [];
      if (!students.length) {
        const tr = document.createElement("tr");
        const td = makeCell("Todavía no hay estudiantes inscriptos en este curso.");
        td.colSpan = 4;
        td.className = "admin-empty";
        tr.appendChild(td);
        studentsTbody.appendChild(tr);
      } else {
        students.forEach(student => {
          const tr = document.createElement("tr");
          tr.appendChild(makeCell(String(student.id)));
          tr.appendChild(makeCell(student.username));
          tr.appendChild(makeCell(student.email));

          const actionTd = document.createElement("td");
          const removeBtn = makeEl("button", "btn btn-danger btn-sm", "Quitar");
          removeBtn.type = "button";
          removeBtn.addEventListener("click", () => openConfirmRemoveStudent(course.id, student.id, student.username));
          actionTd.appendChild(removeBtn);
          tr.appendChild(actionTd);

          studentsTbody.appendChild(tr);
        });
      }
    }
  } catch (err) {
    showAdminMessage(document.getElementById("admin-course-detail-message"), err.message, "error");
  }
}

// Asocia un docente al curso abierto. Tras el POST recarga el detalle y la
// lista global de cursos para refrescar contadores y selectores.
async function addTeacherToCourseDetail() {
  if (!adminCurrentCourse) return;
  const select = document.getElementById("admin-course-detail-teacher-select");
  const messageEl = document.getElementById("admin-course-detail-message");
  const userId = Number(select && select.value);

  if (!userId) {
    showAdminMessage(messageEl, "Seleccioná un docente para asociar.", "error");
    return;
  }

  try {
    const res = await authFetch("/api/admin/courses/teachers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ course_id: adminCurrentCourse.id, user_id: userId })
    });
    const data = await res.json();
    if (!res.ok) {
      showAdminMessage(messageEl, data.error || "No se pudo asociar el docente.", "error");
      return;
    }
    showAdminMessage(messageEl, data.message || "Docente asociado exitosamente.", "success");
    await loadAdminCourseDetail(adminCurrentCourse.id);
    const coursesRes = await authFetch("/api/admin/courses");
    if (coursesRes.ok) {
      const cd = await coursesRes.json();
      adminCourses = cd.courses || [];
      renderAdminCourses();
    }
  } catch (e) {
    showAdminMessage(messageEl, "Error de conexión con el servidor.", "error");
  }
}

// Los borrados usan un modal de confirmación aparte (no confirm()) porque
// muestran el nombre del curso y del usuario afectado. Los ids viajan en
// inputs ocultos para que el handler no dependa del closure original.
function openConfirmRemoveTeacher(courseId, userId, username) {
  document.getElementById("admin-remove-teacher-course-id").value = courseId;
  document.getElementById("admin-remove-teacher-user-id").value = userId;
  const courseName = adminCurrentCourse ? adminCurrentCourse.name : "el curso";
  document.getElementById("admin-remove-teacher-prompt").textContent =
    `¿Estás seguro de que deseás desasociar al docente "${username}" de ${courseName}?`;
  showAdminMessage(document.getElementById("admin-remove-teacher-message"), "");
  document.getElementById("modal-admin-confirm-remove-teacher").classList.add("open");
}

// Ejecuta la desasociación y refresca detalle y tabla. El backend valida que el
// curso y el usuario existan y que el usuario sea docente.
async function executeRemoveTeacher() {
  const courseId = Number(document.getElementById("admin-remove-teacher-course-id").value);
  const userId = Number(document.getElementById("admin-remove-teacher-user-id").value);
  const messageEl = document.getElementById("admin-remove-teacher-message");

  try {
    const res = await authFetch("/api/admin/courses/teachers", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ course_id: courseId, user_id: userId })
    });
    const data = await res.json();
    if (!res.ok) {
      showAdminMessage(messageEl, data.error || "No se pudo desasociar el docente.", "error");
      return;
    }
    document.getElementById("modal-admin-confirm-remove-teacher").classList.remove("open");
    showAdminMessage(document.getElementById("admin-course-detail-message"), data.message || "Docente desasociado.", "success");
    if (adminCurrentCourse) await loadAdminCourseDetail(adminCurrentCourse.id);
    const coursesRes = await authFetch("/api/admin/courses");
    if (coursesRes.ok) {
      const cd = await coursesRes.json();
      adminCourses = cd.courses || [];
      renderAdminCourses();
    }
  } catch (e) {
    showAdminMessage(messageEl, "Error de conexión con el servidor.", "error");
  }
}

// Abre el modal de inscripción mostrando primero el estado de carga y
// deshabilitando el submit hasta tener la lista de estudiantes sin curso.
async function openEnrollStudentModal() {
  if (!adminCurrentCourse) return;
  const modal = document.getElementById("modal-admin-enroll-student");
  const select = document.getElementById("admin-enroll-student-select");
  const titleEl = document.getElementById("admin-enroll-student-title");
  const messageEl = document.getElementById("admin-enroll-student-message");
  const submitBtn = document.getElementById("btn-admin-enroll-student-submit");

  document.getElementById("admin-enroll-student-course-id").value = adminCurrentCourse.id;
  if (titleEl) titleEl.textContent = `➕ Inscribir estudiante en "${adminCurrentCourse.name}"`;
  showAdminMessage(messageEl, "");

  select.innerHTML = '<option value="">Cargando estudiantes disponibles...</option>';
  select.disabled = true;
  submitBtn.disabled = true;
  modal.classList.add("open");

  try {
    const res = await authFetch("/api/admin/students/without-course");
    const data = await res.json();
    if (!res.ok) {
      showAdminMessage(messageEl, data.error || "No se pudieron obtener los estudiantes.", "error");
      return;
    }

    const available = data.students || [];
    setSelectOptions(
      select,
      available,
      s => s.id,
      s => `${s.username} — ${s.email}`,
      "No hay estudiantes sin curso disponible"
    );
    submitBtn.disabled = available.length === 0;
  } catch (e) {
    showAdminMessage(messageEl, "Error de conexión con el servidor.", "error");
  }
}

// Inscribe al estudiante seleccionado. El backend controla que el curso no
// exceda su capacidad y que el estudiante no esté ya inscripto.
async function submitEnrollStudent() {
  const courseId = Number(document.getElementById("admin-enroll-student-course-id").value);
  const userId = Number(document.getElementById("admin-enroll-student-select").value);
  const messageEl = document.getElementById("admin-enroll-student-message");

  if (!courseId || !userId) {
    showAdminMessage(messageEl, "Seleccioná un estudiante.", "error");
    return;
  }

  try {
    const res = await authFetch("/api/admin/courses/students", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ course_id: courseId, user_id: userId })
    });
    const data = await res.json();
    if (!res.ok) {
      showAdminMessage(messageEl, data.error || "No se pudo inscribir al estudiante.", "error");
      return;
    }
    document.getElementById("modal-admin-enroll-student").classList.remove("open");
    showAdminMessage(document.getElementById("admin-course-detail-message"), data.message || "Estudiante inscripto.", "success");
    if (adminCurrentCourse) await loadAdminCourseDetail(adminCurrentCourse.id);
    const coursesRes = await authFetch("/api/admin/courses");
    if (coursesRes.ok) {
      const cd = await coursesRes.json();
      adminCourses = cd.courses || [];
      renderAdminCourses();
    }
  } catch (e) {
    showAdminMessage(messageEl, "Error de conexión con el servidor.", "error");
  }
}

// Confirmación de baja de estudiante, análoga a la de docentes.
function openConfirmRemoveStudent(courseId, userId, username) {
  document.getElementById("admin-remove-student-course-id").value = courseId;
  document.getElementById("admin-remove-student-user-id").value = userId;
  const courseName = adminCurrentCourse ? adminCurrentCourse.name : "el curso";
  document.getElementById("admin-remove-student-prompt").textContent =
    `¿Estás seguro de que deseás quitar al estudiante "${username}" de ${courseName}?`;
  showAdminMessage(document.getElementById("admin-remove-student-message"), "");
  document.getElementById("modal-admin-confirm-remove-student").classList.add("open");
}

async function executeRemoveStudent() {
  const courseId = Number(document.getElementById("admin-remove-student-course-id").value);
  const userId = Number(document.getElementById("admin-remove-student-user-id").value);
  const messageEl = document.getElementById("admin-remove-student-message");

  try {
    const res = await authFetch("/api/admin/courses/students", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ course_id: courseId, user_id: userId })
    });
    const data = await res.json();
    if (!res.ok) {
      showAdminMessage(messageEl, data.error || "No se pudo quitar al estudiante.", "error");
      return;
    }
    document.getElementById("modal-admin-confirm-remove-student").classList.remove("open");
    showAdminMessage(document.getElementById("admin-course-detail-message"), data.message || "Estudiante quitado del curso.", "success");
    if (adminCurrentCourse) await loadAdminCourseDetail(adminCurrentCourse.id);
    const coursesRes = await authFetch("/api/admin/courses");
    if (coursesRes.ok) {
      const cd = await coursesRes.json();
      adminCourses = cd.courses || [];
      renderAdminCourses();
    }
  } catch (e) {
    showAdminMessage(messageEl, "Error de conexión con el servidor.", "error");
  }
}

// Crea un curso. Solo se envían name y short_name; el id y los contadores los
// genera el backend. Los inputs se limpian únicamente si la creación funcionó.
async function createAdminCourse() {
  const nameInput = document.getElementById("admin-course-name");
  const shortInput = document.getElementById("admin-course-short");
  const messageEl = document.getElementById("admin-courses-message");
  const name = nameInput.value.trim();
  const shortName = shortInput.value.trim();

  if (!name || !shortName) {
    showAdminMessage(messageEl, "Completá el nombre del curso y su nombre corto.", "error");
    return;
  }

  try {
    const res = await authFetch("/api/admin/courses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, short_name: shortName })
    });
    const data = await res.json();
    if (!res.ok) {
      showAdminMessage(messageEl, data.error || "No se pudo crear el curso.", "error");
      return;
    }
    nameInput.value = "";
    shortInput.value = "";
    showAdminMessage(messageEl, `Curso "${data.course.name}" creado con el nombre corto "${data.course.short_name}".`, "success");
    await refreshAdminData();
  } catch (e) {
    showAdminMessage(messageEl, "Error de conexión con el servidor.", "error");
  }
}

// --------------------------------------------------------------------
// Gestión de usuarios y filtros
// --------------------------------------------------------------------
// Filtro de usuarios: el backend hace la búsqueda (q + role) y se manda
// `filtered=1` para distinguir "sin filtro" de "filtro sin resultados".
// adminUsersFilterApplied controla qué mensaje vacío mostrar.
async function filterAdminUsers() {
  const searchInput = document.getElementById("admin-users-filter-search");
  const roleSelect = document.getElementById("admin-users-filter-role");
  const messageEl = document.getElementById("admin-users-message");

  const q = searchInput ? searchInput.value.trim() : "";
  const role = roleSelect ? roleSelect.value.trim() : "all";

  try {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    params.set("role", role);
    params.set("filtered", "1");

    const res = await authFetch(`/api/admin/users?${params.toString()}`);
    const data = await res.json();
    if (!res.ok) {
      showAdminMessage(messageEl, data.error || "Error al filtrar usuarios.", "error");
      return;
    }

    adminUsersFilterApplied = true;
    adminUsers = data.users || [];
    showAdminMessage(messageEl, "");
    renderAdminUsers();
  } catch (e) {
    showAdminMessage(messageEl, "Error de conexión con el servidor.", "error");
  }
}

// Limpia filtros y vuelve al estado "ingresá un criterio"; no pide datos.
function clearAdminUsersFilter() {
  const searchInput = document.getElementById("admin-users-filter-search");
  const roleSelect = document.getElementById("admin-users-filter-role");
  if (searchInput) searchInput.value = "";
  if (roleSelect) roleSelect.value = "all";
  adminUsersFilterApplied = false;
  adminUsers = [];
  showAdminMessage(document.getElementById("admin-users-message"), "");
  renderAdminUsers();
}

// Tres estados: sin filtro aplicado, filtro sin resultados y listado. Cada fila
// ofrece modificar, restablecer clave y ver historial de logins.
function renderAdminUsers() {
  const tbody = document.getElementById("admin-users-table-body");
  if (!tbody) return;
  tbody.innerHTML = "";

  if (!adminUsersFilterApplied) {
    const tr = document.createElement("tr");
    const td = makeCell("Filtrá por nombre, email o tipo de usuario para ver el listado de usuarios.");
    td.colSpan = 6;
    td.className = "admin-empty";
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  if (!adminUsers.length) {
    const tr = document.createElement("tr");
    const td = makeCell("No se encontraron usuarios con el criterio especificado.");
    td.colSpan = 6;
    td.className = "admin-empty";
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  adminUsers.forEach(user => {
    const tr = document.createElement("tr");
    tr.appendChild(makeCell(user.username));
    tr.appendChild(makeCell(user.email));

    const roleTd = document.createElement("td");
    const badge = makeEl("span", "role-badge", roleLabel(user.role));
    badge.dataset.role = user.role;
    roleTd.appendChild(badge);
    tr.appendChild(roleTd);

    tr.appendChild(makeCell((user.courses || []).join(", ") || "—"));
    tr.appendChild(makeCell(formatFullDateTime(user.last_login)));

    const actionsTd = document.createElement("td");
    actionsTd.className = "table-actions";

    const editBtn = makeEl("button", "btn btn-secondary btn-sm", "Modificar");
    editBtn.type = "button";
    editBtn.title = "Modificar nombre de usuario, email o rol";
    editBtn.addEventListener("click", () => openAdminEditUserModal(user));
    actionsTd.appendChild(editBtn);

    const resetBtn = makeEl("button", "btn btn-secondary btn-sm", "Restablecer clave");
    resetBtn.type = "button";
    resetBtn.title = "Restablecer contraseña del usuario";
    resetBtn.addEventListener("click", () => openAdminResetPasswordModal(user));
    actionsTd.appendChild(resetBtn);

    const histBtn = makeEl("button", "btn btn-secondary btn-sm", "Historial logins");
    histBtn.type = "button";
    histBtn.title = "Ver historial de logins";
    histBtn.addEventListener("click", () => openAdminLoginHistoryModal(user));
    actionsTd.appendChild(histBtn);

    tr.appendChild(actionsTd);
    tbody.appendChild(tr);
  });
}

// Alta de usuario desde admin. Valida campos y política en el cliente; el
// backend valida unicidad de usuario/email, rol permitido y política. Solo
// refresca la tabla si hay un filtro activo.
async function createAdminUser() {
  const usernameInput = document.getElementById("admin-user-username");
  const emailInput = document.getElementById("admin-user-email");
  const passwordInput = document.getElementById("admin-user-password");
  const roleSelect = document.getElementById("admin-user-role");
  const messageEl = document.getElementById("admin-users-message");

  const username = usernameInput.value.trim();
  const email = emailInput.value.trim();
  const password = passwordInput.value;
  const role = roleSelect.value;

  if (!username || !email || !password) {
    showAdminMessage(messageEl, "Completá usuario, email y contraseña inicial.", "error");
    return;
  }

  const issues = passwordIssuesMessage(password, username, email);
  if (issues) {
    showAdminMessage(messageEl, issues, "error");
    return;
  }

  try {
    const res = await authFetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, email, password, role })
    });
    const data = await res.json();
    if (!res.ok) {
      showAdminMessage(messageEl, data.error || "No se pudo crear el usuario.", "error");
      return;
    }
    usernameInput.value = "";
    emailInput.value = "";
    passwordInput.value = "";
    renderPasswordStrength(document.getElementById("admin-user-password-strength"), "");
    showAdminMessage(messageEl, `Usuario "${data.user.username}" creado como ${roleLabel(data.user.role).toLowerCase()}.`, "success");
    if (adminUsersFilterApplied) {
      await filterAdminUsers();
    }
  } catch (e) {
    showAdminMessage(messageEl, "Error de conexión con el servidor.", "error");
  }
}

// Precarga el modal de edición con los valores actuales del usuario.
function openAdminEditUserModal(user) {
  document.getElementById("admin-edit-user-id").value = user.id;
  document.getElementById("admin-edit-user-username").value = user.username;
  document.getElementById("admin-edit-user-email").value = user.email;
  document.getElementById("admin-edit-user-role").value = user.role || "student";
  showAdminMessage(document.getElementById("admin-edit-user-message"), "");
  document.getElementById("modal-admin-edit-user").classList.add("open");
}

// Guarda cambios de usuario/email/rol. El backend rechaza colisiones y evita
// quedarse sin administradores.
async function saveAdminEditUser() {
  const userId = Number(document.getElementById("admin-edit-user-id").value);
  const username = document.getElementById("admin-edit-user-username").value.trim();
  const email = document.getElementById("admin-edit-user-email").value.trim();
  const role = document.getElementById("admin-edit-user-role").value;
  const messageEl = document.getElementById("admin-edit-user-message");

  if (!username || !email || !role) {
    showAdminMessage(messageEl, "Completá usuario, email y rol.", "error");
    return;
  }

  try {
    const res = await authFetch("/api/admin/users", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: userId, username, email, role })
    });
    const data = await res.json();
    if (!res.ok) {
      showAdminMessage(messageEl, data.error || "No se pudo actualizar el usuario.", "error");
      return;
    }

    document.getElementById("modal-admin-edit-user").classList.remove("open");
    showAdminMessage(document.getElementById("admin-users-message"), `Usuario "${data.user.username}" actualizado exitosamente.`, "success");

    if (adminUsersFilterApplied) {
      await filterAdminUsers();
    }
    const coursesRes = await authFetch("/api/admin/courses");
    if (coursesRes.ok) {
      const cd = await coursesRes.json();
      adminCourses = cd.courses || [];
      renderAdminCourses();
    }
  } catch (e) {
    showAdminMessage(messageEl, "Error de conexión con el servidor.", "error");
  }
}

// Reset administrativo de contraseña: no pide la clave actual pero sí exige
// política. El backend invalida las sesiones del usuario afectado.
function openAdminResetPasswordModal(user) {
  document.getElementById("admin-reset-password-user-id").value = user.id;
  document.getElementById("admin-reset-password-user-prompt").textContent =
    `Ingresá la nueva contraseña para el usuario "${user.username}":`;
  document.getElementById("admin-reset-password-input").value = "";
  renderPasswordStrength(document.getElementById("admin-reset-password-strength"), "");
  showAdminMessage(document.getElementById("admin-reset-password-message"), "");
  document.getElementById("modal-admin-reset-password").classList.add("open");
}

// Envía el reset. Acá no se valida usuario/email en la política porque el admin
// no los tiene a mano en este modal; el backend aplica la política completa.
async function submitAdminResetPassword() {
  const userId = Number(document.getElementById("admin-reset-password-user-id").value);
  const newPassword = document.getElementById("admin-reset-password-input").value;
  const messageEl = document.getElementById("admin-reset-password-message");

  const issues = passwordIssuesMessage(newPassword);
  if (!newPassword || issues) {
    showAdminMessage(messageEl, issues || "Ingresá la nueva contraseña.", "error");
    return;
  }

  try {
    const res = await authFetch("/api/admin/users/reset-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user_id: userId, new_password: newPassword })
    });
    const data = await res.json();
    if (!res.ok) {
      showAdminMessage(messageEl, data.error || "No se pudo restablecer la contraseña.", "error");
      return;
    }

    document.getElementById("modal-admin-reset-password").classList.remove("open");
    showAdminMessage(document.getElementById("admin-users-message"), data.message || "Contraseña restablecida exitosamente.", "success");
  } catch (e) {
    showAdminMessage(messageEl, "Error de conexión con el servidor.", "error");
  }
}

// Historial de intentos de login (exitosos y fallidos) con IP y user-agent. Se
// muestra el estado de carga y se reemplaza por error o vacío según el caso.
async function openAdminLoginHistoryModal(user) {
  const modal = document.getElementById("modal-admin-login-history");
  const titleEl = document.getElementById("admin-login-history-title");
  const loadingEl = document.getElementById("admin-login-history-loading");
  const emptyEl = document.getElementById("admin-login-history-empty");
  const tbody = document.getElementById("admin-login-history-table-body");

  if (titleEl) titleEl.textContent = `📜 Historial de logins de "${user.username}"`;
  tbody.innerHTML = "";
  loadingEl.style.display = "block";
  emptyEl.style.display = "none";
  modal.classList.add("open");

  try {
    const res = await authFetch(`/api/admin/users/login-history?user_id=${user.id}`);
    const data = await res.json();
    loadingEl.style.display = "none";

    if (!res.ok) {
      emptyEl.textContent = data.error || "Error al cargar historial.";
      emptyEl.style.display = "block";
      return;
    }

    const history = data.history || [];
    if (!history.length) {
      emptyEl.style.display = "block";
      return;
    }

    history.forEach(item => {
      const tr = document.createElement("tr");
      tr.appendChild(makeCell(formatFullDateTime(item.login_at)));
      tr.appendChild(makeCell(item.ip || "—"));
      tr.appendChild(makeCell(item.user_agent_desc || item.user_agent || "Desconocido"));

      const resTd = document.createElement("td");
      const badge = makeEl(
        "span",
        item.success ? "badge-success" : "badge-danger",
        item.success ? "Exitoso" : "Fallido"
      );
      resTd.appendChild(badge);
      tr.appendChild(resTd);

      tbody.appendChild(tr);
    });
  } catch (e) {
    loadingEl.style.display = "none";
    emptyEl.textContent = "Error de conexión con el servidor.";
    emptyEl.style.display = "block";
  }
}

// Helper para poblar <select> con opciones generadas. Conserva la selección
// previa si el valor sigue existiendo y deshabilita el select cuando no hay
// opciones, para que el submit asociado no envíe basura.
function setSelectOptions(select, items, valueGetter, labelGetter, emptyLabel) {
  if (!select) return;
  const previous = select.value;
  select.innerHTML = "";

  if (!items.length) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = emptyLabel;
    select.appendChild(opt);
    select.disabled = true;
    return;
  }

  select.disabled = false;
  items.forEach(item => {
    const opt = document.createElement("option");
    opt.value = String(valueGetter(item));
    opt.textContent = labelGetter(item);
    select.appendChild(opt);
  });

  if (items.some(item => String(valueGetter(item)) === previous)) {
    select.value = previous;
  }
}

// Resumen del procesamiento de CSV. Se listan como máximo 20 errores para no
// generar un DOM enorme con archivos mal formados.
function showCsvResult(data) {
  const el = document.getElementById("admin-csv-result");
  if (!el) return;

  const hasErrors = (data.errors || []).length > 0;
  el.className = "admin-message" + (hasErrors ? " error" : " success");
  el.innerHTML = "";

  const summary = document.createElement("p");
  summary.textContent =
    `Filas procesadas: ${data.processed}. ` +
    `Inscriptos: ${data.enrolled}. ` +
    `Ya estaban inscriptos: ${data.already}. ` +
    `Errores: ${(data.errors || []).length}.`;
  el.appendChild(summary);

  if (hasErrors) {
    const list = document.createElement("ul");
    data.errors.slice(0, 20).forEach(err => {
      const li = document.createElement("li");
      li.textContent = `Línea ${err.line}: ${err.message}`;
      list.appendChild(li);
    });
    el.appendChild(list);
  }

  el.style.display = "block";
}

// Sube el CSV como texto dentro del JSON (el backend limita tamaño y parsea).
// El botón se deshabilita durante el envío y se restaura en finally.
async function uploadAdminCsv() {
  const fileInput = document.getElementById("admin-csv-file");
  const resultEl = document.getElementById("admin-csv-result");
  const file = fileInput.files && fileInput.files[0];

  if (!file) {
    showAdminMessage(resultEl, "Seleccioná un archivo CSV.", "error");
    return;
  }

  let text;
  try {
    text = await file.text();
  } catch (e) {
    showAdminMessage(resultEl, "No se pudo leer el archivo CSV.", "error");
    return;
  }

  const btn = document.getElementById("btn-admin-upload-csv");
  btn.disabled = true;
  try {
    const res = await authFetch("/api/admin/enrollments/csv", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ csv: text })
    });
    const data = await res.json();
    if (!res.ok) {
      showAdminMessage(resultEl, data.error || "No se pudo procesar el CSV.", "error");
      return;
    }
    showCsvResult(data);
    fileInput.value = "";
    await refreshAdminData();
  } catch (e) {
    showAdminMessage(resultEl, "Error de conexión con el servidor.", "error");
  } finally {
    btn.disabled = false;
  }
}

// Modal "Mis cursos": estudiantes ven los docentes del curso; docentes ven
// estudiantes y pueden resetear su contraseña.
async function openMyCoursesModal() {
  if (!currentUser || (currentUser.role !== "student" && currentUser.role !== "teacher")) return;

  const modal = document.getElementById("modal-my-courses");
  const content = document.getElementById("my-courses-content");
  const title = document.getElementById("my-courses-title");
  title.textContent = currentUser.role === "teacher" ? "👩‍🏫 Mis cursos" : "🎓 Mi curso";
  content.innerHTML = "";
  content.appendChild(makeEl("p", "admin-loading", "Cargando cursos..."));
  modal.classList.add("open");

  try {
    const res = await authFetch("/api/my-courses");
    const data = await res.json();
    if (!res.ok) {
      content.innerHTML = "";
      content.appendChild(makeEl("p", "admin-message error", data.error || "No se pudieron cargar los cursos."));
      return;
    }
    renderMyCourses(data);
  } catch (e) {
    content.innerHTML = "";
    content.appendChild(makeEl("p", "admin-message error", "Error de conexión con el servidor."));
  }
}

// Renderiza tarjetas por curso. La forma de los datos depende del rol que
// devuelve el backend (`data.role`), no de currentUser, para no desincronizarse.
function renderMyCourses(data) {
  const content = document.getElementById("my-courses-content");
  content.innerHTML = "";
  const courses = data.courses || [];

  if (!courses.length) {
    const message = data.role === "teacher"
      ? "No tenés cursos asociados. Un administrador debe asignarte uno."
      : "Todavía no fuiste incorporado a un curso. Un administrador debe asignarte uno.";
    content.appendChild(makeEl("p", "course-empty", message));
    return;
  }

  courses.forEach(course => {
    const card = makeEl("div", "course-card");
    const header = makeEl("div", "course-card-header");
    header.appendChild(makeEl("span", "course-title", course.name));
    header.appendChild(makeEl("span", "course-short-badge", course.short_name));
    card.appendChild(header);

    const body = makeEl("div", "course-card-body");
    if (data.role === "teacher") {
      const students = course.students || [];
      body.appendChild(makeEl("div", "course-section-title", `Estudiantes (${students.length})`));
      if (!students.length) {
        body.appendChild(makeEl("p", "course-empty", "El curso todavía no tiene estudiantes inscriptos."));
      } else {
        const table = makeEl("table", "table-files");
        const thead = document.createElement("thead");
        const headRow = document.createElement("tr");
        headRow.appendChild(makeEl("th", "", "Usuario"));
        headRow.appendChild(makeEl("th", "", "Email"));
        headRow.appendChild(makeEl("th", "", "Último ingreso"));
        headRow.appendChild(makeEl("th", "", ""));
        thead.appendChild(headRow);
        table.appendChild(thead);

        const tbody = document.createElement("tbody");
        students.forEach(student => {
          const tr = document.createElement("tr");
          tr.appendChild(makeCell(student.username));
          tr.appendChild(makeCell(student.email));
          tr.appendChild(makeCell(student.last_login ? formatFullDateTime(student.last_login) : "Nunca"));
          const actions = document.createElement("td");
          const btn = makeEl("button", "btn btn-secondary btn-sm", "Cambiar contraseña");
          btn.addEventListener("click", () => openTeacherStudentPasswordModal(student));
          actions.appendChild(btn);
          tr.appendChild(actions);
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        body.appendChild(table);
      }
    } else {
      const teachers = course.teachers || [];
      body.appendChild(makeEl("div", "course-section-title", `Docentes (${teachers.length})`));
      if (!teachers.length) {
        body.appendChild(makeEl("p", "course-empty", "El curso todavía no tiene docentes asociados."));
      } else {
        const list = makeEl("div", "admin-teachers-list");
        teachers.forEach(teacher => {
          list.appendChild(makeEl("div", "teacher-row", `${teacher.username} — ${teacher.email}`));
        });
        body.appendChild(list);
      }
    }

    card.appendChild(body);
    content.appendChild(card);
  });
}

// Precarga el modal de cambio de clave de un estudiante. Username y email se
// guardan en data-* del input para que el medidor de fortaleza los use.
function openTeacherStudentPasswordModal(student) {
  document.getElementById("teacher-student-id").value = student.id;
  document.getElementById("teacher-student-password-prompt").textContent =
    `Estudiante: ${student.username} (${student.email})`;
  const input = document.getElementById("teacher-student-password");
  input.value = "";
  input.dataset.username = student.username;
  input.dataset.email = student.email;
  document.getElementById("teacher-student-password-confirm").value = "";
  renderPasswordStrength(document.getElementById("teacher-student-password-strength"), "");
  showAdminMessage(document.getElementById("teacher-student-password-message"), "");
  document.getElementById("modal-teacher-student-password").classList.add("open");
  input.focus();
}

// Cambio de contraseña hecho por un docente sobre un estudiante de su curso.
// El backend verifica la relación docente-curso antes de aplicar el cambio.
async function submitTeacherStudentPassword() {
  const input = document.getElementById("teacher-student-password");
  const password = input.value;
  const confirmation = document.getElementById("teacher-student-password-confirm").value;
  const messageEl = document.getElementById("teacher-student-password-message");

  const issues = passwordIssuesMessage(password, input.dataset.username || "", input.dataset.email || "");
  if (issues) {
    showAdminMessage(messageEl, issues, "error");
    return;
  }
  if (password !== confirmation) {
    showAdminMessage(messageEl, "La contraseña y su confirmación no coinciden.", "error");
    return;
  }

  const btn = document.getElementById("btn-teacher-student-password-confirm");
  btn.disabled = true;
  try {
    const res = await authFetch("/api/my-courses/student-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        student_id: Number(document.getElementById("teacher-student-id").value),
        new_password: password
      })
    });
    const data = await res.json();
    if (!res.ok) {
      showAdminMessage(messageEl, data.error || "No se pudo cambiar la contraseña.", "error");
      return;
    }
    document.getElementById("modal-teacher-student-password").classList.remove("open");
    alert(data.message || "Contraseña actualizada.");
  } catch (e) {
    showAdminMessage(messageEl, "Error de conexión con el servidor.", "error");
  } finally {
    btn.disabled = false;
  }
}

document.getElementById("btn-teacher-student-password-confirm")
  .addEventListener("click", submitTeacherStudentPassword);

menuItemAdmin.addEventListener("click", () => {
  closeAllDropdowns();
  openAdminModal();
});

menuItemCourses.addEventListener("click", () => {
  closeAllDropdowns();
  openMyCoursesModal();
});

// Wiring de la UI de administración. Cada listener se registra solo si el
// elemento existe, de modo que cambios en el HTML no rompan el script.
document.querySelectorAll(".admin-tab").forEach(btn => {
  btn.addEventListener("click", () => switchAdminTab(btn.dataset.adminTab));
});

const btnAdminCreateCourse = document.getElementById("btn-admin-create-course");
if (btnAdminCreateCourse) btnAdminCreateCourse.addEventListener("click", createAdminCourse);

const btnAdminCourseBack = document.getElementById("btn-admin-course-back");
if (btnAdminCourseBack) btnAdminCourseBack.addEventListener("click", closeAdminCourseDetail);

const btnAdminCourseDetailAddTeacher = document.getElementById("btn-admin-course-detail-add-teacher");
if (btnAdminCourseDetailAddTeacher) btnAdminCourseDetailAddTeacher.addEventListener("click", addTeacherToCourseDetail);

const btnAdminCourseEnrollStudent = document.getElementById("btn-admin-course-enroll-student");
if (btnAdminCourseEnrollStudent) btnAdminCourseEnrollStudent.addEventListener("click", openEnrollStudentModal);

const btnAdminEnrollStudentSubmit = document.getElementById("btn-admin-enroll-student-submit");
if (btnAdminEnrollStudentSubmit) btnAdminEnrollStudentSubmit.addEventListener("click", submitEnrollStudent);

const btnAdminRemoveStudentConfirm = document.getElementById("btn-admin-remove-student-confirm");
if (btnAdminRemoveStudentConfirm) btnAdminRemoveStudentConfirm.addEventListener("click", executeRemoveStudent);

const btnAdminRemoveTeacherConfirm = document.getElementById("btn-admin-remove-teacher-confirm");
if (btnAdminRemoveTeacherConfirm) btnAdminRemoveTeacherConfirm.addEventListener("click", executeRemoveTeacher);

const btnAdminCreateUser = document.getElementById("btn-admin-create-user");
if (btnAdminCreateUser) btnAdminCreateUser.addEventListener("click", createAdminUser);

const btnAdminUsersFilter = document.getElementById("btn-admin-users-filter");
if (btnAdminUsersFilter) btnAdminUsersFilter.addEventListener("click", filterAdminUsers);

const btnAdminUsersClearFilter = document.getElementById("btn-admin-users-clear-filter");
if (btnAdminUsersClearFilter) btnAdminUsersClearFilter.addEventListener("click", clearAdminUsersFilter);

const adminUsersFilterSearch = document.getElementById("admin-users-filter-search");
if (adminUsersFilterSearch) {
  adminUsersFilterSearch.addEventListener("keydown", e => {
    if (e.key === "Enter") {
      e.preventDefault();
      filterAdminUsers();
    }
  });
}

const adminUsersFilterRole = document.getElementById("admin-users-filter-role");
if (adminUsersFilterRole) {
  adminUsersFilterRole.addEventListener("change", filterAdminUsers);
}

const btnAdminEditUserSave = document.getElementById("btn-admin-edit-user-save");
if (btnAdminEditUserSave) btnAdminEditUserSave.addEventListener("click", saveAdminEditUser);

const btnAdminResetPasswordSubmit = document.getElementById("btn-admin-reset-password-submit");
if (btnAdminResetPasswordSubmit) btnAdminResetPasswordSubmit.addEventListener("click", submitAdminResetPassword);

const btnAdminUploadCsv = document.getElementById("btn-admin-upload-csv");
if (btnAdminUploadCsv) btnAdminUploadCsv.addEventListener("click", uploadAdminCsv);

// ==========================================
// 4. ÁRBOL DE ARCHIVOS Y DRAG & DROP
// ==========================================
// Carga el árbol de archivos del usuario y decide qué archivo mostrar.
// Prioridad: archivo activo si sigue existiendo -> primera pestaña abierta ->
// primer archivo del proyecto. Si no hay nada, deja el editor vacío.
// Se repite después de crear, mover, renombrar o borrar.
async function loadFilesAndInit() {
  try {
    const res = await fetch("/api/files", {
      headers: { "Authorization": `Bearer ${currentToken}` }
    });
    if (!res.ok) return;

    const data = await res.json();
    userFiles = data.files || [];

    renderFileTree();
    populateFolderDropdowns();

    if (editor) {
      reconcileOpenTabs();
    }

    const validPaths = new Set(userFiles.filter(f => !f.is_folder).map(f => f.path));
    let targetPath = activeFilePath && validPaths.has(activeFilePath) ? activeFilePath : null;

    if (!targetPath && openTabs.length > 0) {
      targetPath = openTabs[0].path;
    }

    if (!targetPath) {
      const firstFile = userFiles.find(f => !f.is_folder);
      if (firstFile) targetPath = firstFile.path;
    }

    if (targetPath) {
      selectFile(targetPath);
    } else if (openTabs.length === 0) {
      activeFilePath = null;
      activeFileNameEl.textContent = "Sin archivo abierto";
      if (editor) editor.setModel(null);
    }
  } catch (e) {
    console.error("Error al cargar archivos:", e);
  }
}

// Lista de carpetas para los selectores de destino (crear/mover), ordenada
// alfabéticamente.
function getFoldersList() {
  return userFiles.filter(f => f.is_folder).map(f => f.path).sort();
}

// Repuebla los dos <select> de carpeta con la misma lista de rutas del
// proyecto.
function populateFolderDropdowns() {
  const folders = getFoldersList();
  const selectNew = document.getElementById("new-item-parent");
  const selectMove = document.getElementById("move-target-folder");

  const buildOptions = () => {
    let html = `<option value="">(Raíz del proyecto)</option>`;
    folders.forEach(f => {
      html += `<option value="${f}">${f}</option>`;
    });
    return html;
  };

  if (selectNew) selectNew.innerHTML = buildOptions();
  if (selectMove) selectMove.innerHTML = buildOptions();
}

// Convierte la lista plana de rutas ("a/b/c.c") en un árbol anidado. Los nodos
// intermedios se crean como carpetas aunque no exista una entrada explícita
// para ellos; el último segmento hereda is_folder y content reales.
function buildTreeStructure(files) {
  const root = { name: "", is_folder: true, children: {} };

  files.forEach(item => {
    const parts = item.path.split("/");
    let current = root;

    parts.forEach((part, index) => {
      const isLast = index === parts.length - 1;
      if (!current.children[part]) {
        current.children[part] = {
          name: part,
          path: parts.slice(0, index + 1).join("/"),
          is_folder: isLast ? item.is_folder : true,
          content: isLast ? item.content : "",
          children: {}
        };
      }
      current = current.children[part];
    });
  });

  return root;
}

// Ruta del nodo que se está arrastrando (drag & drop del árbol).
let draggedItemPath = null;

// Pinta el árbol con nodos recursivos. Cada nodo concentra sus acciones (crear
// dentro, compartir, descargar, mover, renombrar, borrar) y los eventos de drag
// & drop cuando es carpeta.
function renderFileTree() {
  if (sidebarView === "shared" && currentUser && currentUser.role === "teacher") return;

  treeContainer.innerHTML = "";
  const tree = buildTreeStructure(userFiles);

  // Ordena carpetas primero y luego alfabéticamente para que el árbol sea estable
  // entre renders.
  function createDomNodes(node, container, level = 0) {
    const sortedKeys = Object.keys(node.children).sort((a, b) => {
      const nodeA = node.children[a];
      const nodeB = node.children[b];
      if (nodeA.is_folder && !nodeB.is_folder) return -1;
      if (!nodeA.is_folder && nodeB.is_folder) return 1;
      return a.localeCompare(b);
    });

    sortedKeys.forEach(key => {
      const child = node.children[key];
      const itemEl = document.createElement("div");
      itemEl.className = "tree-node" + (child.path === activeFilePath && !child.is_folder ? " active" : "");
      itemEl.style.paddingLeft = `${10 + level * 14}px`;
      itemEl.setAttribute("draggable", "true");

      const isCollapsed = collapsedFolders.has(child.path);
      let icon = child.is_folder ? (isCollapsed ? "📁" : "📂") : (child.name.endsWith(".h") ? "🅗" : "🅒");
      const isShared = !child.is_folder && studentSharedPaths.has(child.path);

      // Las acciones se generan como HTML porque cambian según tipo de nodo y rol.
      // Compartir solo aparece para estudiantes y sobre archivos.
      let actionsHtml = `<div class="node-actions">`;
      if (child.is_folder) {
        actionsHtml += `<button class="btn-node-action btn-add-in-folder" title="Nuevo archivo en esta carpeta">+📄</button>`;
      }
      if (!child.is_folder && currentUser && currentUser.role === "student") {
        actionsHtml += `<button class="btn-node-action btn-share-node${isShared ? " shared-active" : ""}" title="${isShared ? "Dejar de compartir con los docentes del curso" : "Compartir con los docentes del curso"}">${isShared ? "🔗" : "📤"}</button>`;
      }
      actionsHtml += `
        <button class="btn-node-action btn-download-node" title="Descargar este elemento (con fecha)">⬇</button>
        <button class="btn-node-action btn-move" title="Mover a otra carpeta">↗️</button>
        <button class="btn-node-action btn-rename" title="Renombrar">✏️</button>
        <button class="btn-node-action btn-delete" title="Eliminar">🗑️</button>
      </div>`;

      const sharedMark = isShared
        ? `<span class="node-shared-mark" title="Compartido con los docentes del curso">🔗</span>`
        : "";

      itemEl.innerHTML = `
        <div class="node-content">
          <span class="node-icon">${icon}</span>
          <span>${child.name}</span>
          ${sharedMark}
        </div>
        ${actionsHtml}
      `;

      // Click en el nodo: las carpetas colapsan/expanden (estado en collapsedFolders,
      // no persistido) y los archivos se abren como pestaña. Los clicks en la
      // botonera se ignoran para no disparar la acción del nodo.
      itemEl.addEventListener("click", (e) => {
        if (e.target.closest(".node-actions")) return;
        if (child.is_folder) {
          if (collapsedFolders.has(child.path)) {
            collapsedFolders.delete(child.path);
          } else {
            collapsedFolders.add(child.path);
          }
          renderFileTree();
        } else {
          selectFile(child.path);
        }
      });

      const btnAddInFolder = itemEl.querySelector(".btn-add-in-folder");
      if (btnAddInFolder) {
        btnAddInFolder.addEventListener("click", (e) => {
          e.stopPropagation();
          openNewItemModal("file", child.path);
        });
      }

      const btnShareNode = itemEl.querySelector(".btn-share-node");
      if (btnShareNode) {
        btnShareNode.addEventListener("click", (e) => {
          e.stopPropagation();
          toggleShareFile(child.path);
        });
      }

      itemEl.querySelector(".btn-download-node").addEventListener("click", (e) => {
        e.stopPropagation();
        openConfirmDownloadModal(child.path);
      });

      itemEl.querySelector(".btn-move").addEventListener("click", (e) => {
        e.stopPropagation();
        openMoveModal(child.path);
      });

      itemEl.querySelector(".btn-rename").addEventListener("click", (e) => {
        e.stopPropagation();
        openRenameModal(child.path);
      });

      itemEl.querySelector(".btn-delete").addEventListener("click", (e) => {
        e.stopPropagation();
        deleteItem(child.path, child.is_folder);
      });

      // Drag & drop: el origen guarda la ruta y solo las carpetas aceptan el drop.
      // executeMove vuelve a pedir el árbol al backend, que valida que el destino no
      // sea el propio nodo ni un descendiente.
      itemEl.addEventListener("dragstart", (e) => {
        draggedItemPath = child.path;
        e.dataTransfer.setData("text/plain", child.path);
      });

      if (child.is_folder) {
        itemEl.addEventListener("dragover", (e) => {
          e.preventDefault();
          itemEl.classList.add("drag-over");
        });

        itemEl.addEventListener("dragleave", () => {
          itemEl.classList.remove("drag-over");
        });

        itemEl.addEventListener("drop", async (e) => {
          e.preventDefault();
          itemEl.classList.remove("drag-over");
          if (draggedItemPath && draggedItemPath !== child.path) {
            await executeMove(draggedItemPath, child.path);
          }
        });
      }

      container.appendChild(itemEl);

      // Recursión: se pintan los hijos solo si la carpeta está expandida.
      if (child.is_folder && !isCollapsed) {
        createDomNodes(child, container, level + 1);
      }
    });
  }

  createDomNodes(tree, treeContainer, 0);
}

// Alerta de cambios sin guardar (solo si el autoguardado está desactivado).
// ==========================================
// 4.1 PESTAÑAS DE ARCHIVOS Y CAMBIOS SIN GUARDAR
// ==========================================
let pendingUnsavedAction = null;
let pendingUnsavedTab = null;
let pendingOpenPath = null;

function fileNameFromPath(path) {
  return (path || "").split("/").pop();
}

// Pinta la barra de pestañas: nombre, candado si es compartida, punto si está
// dirty, ▶ si es la que corre y su botón de cierre.
function renderTabs() {
  if (!editorTabsEl) return;
  if (!editor) {
    editorTabsEl.style.display = "none";
    return;
  }

  editorTabsEl.style.display = openTabs.length > 0 ? "flex" : "none";
  editorTabsEl.innerHTML = "";

  openTabs.forEach((tab) => {
    const tabEl = document.createElement("div");
    tabEl.className = "editor-tab" + (tab === activeTab ? " active" : "") + (tab.shared ? " shared-tab" : "");
    tabEl.title = tab.shared
      ? `${tab.path} — ${tab.shared.studentUsername} (sólo lectura)`
      : tab.path;
    tabEl.addEventListener("click", () => activateTab(tab));
    tabEl.addEventListener("auxclick", (e) => {
      if (e.button === 1) {
        e.preventDefault();
        requestCloseTab(tab);
      }
    });

    const nameEl = document.createElement("span");
    nameEl.className = "editor-tab-name";
    nameEl.textContent = fileNameFromPath(tab.path);
    tabEl.appendChild(nameEl);

    if (tab.shared) {
      const lockEl = document.createElement("span");
      lockEl.className = "editor-tab-shared";
      lockEl.textContent = "🔒";
      lockEl.title = `Compartido por ${tab.shared.studentUsername} (${tab.shared.courseName})`;
      tabEl.appendChild(lockEl);
    }

    if (tab.dirty) {
      const dirtyEl = document.createElement("span");
      dirtyEl.className = "editor-tab-dirty";
      dirtyEl.textContent = "●";
      tabEl.appendChild(dirtyEl);
    }

    if (runningFilePath === tab.path && isRunning) {
      const runEl = document.createElement("span");
      runEl.className = "editor-tab-running";
      runEl.textContent = "▶";
      runEl.title = "Programa en ejecución";
      tabEl.appendChild(runEl);
    }

    const closeEl = document.createElement("button");
    closeEl.type = "button";
    closeEl.className = "editor-tab-close";
    closeEl.title = "Cerrar pestaña";
    closeEl.textContent = "×";
    closeEl.addEventListener("click", (e) => {
      e.stopPropagation();
      requestCloseTab(tab);
    });
    tabEl.appendChild(closeEl);

    editorTabsEl.appendChild(tabEl);
  });
}

// Crea una pestaña con su propio modelo de Monaco. `content` puede venir de la
// API (archivo compartido) o del cache local userFiles. La pestaña arranca
// limpia: savedContent es la referencia para calcular dirty.
function createTab(path, content, options = {}) {
  const fileItem = userFiles.find(f => !f.is_folder && f.path === path);
  const initialContent = typeof content === "string" ? content : (fileItem ? fileItem.content : "");
  const shared = options.shared || null;
  const model = monaco.editor.createModel(initialContent || "", "c");

  const dateSource = options.updatedAt || (fileItem && fileItem.updated_at) || null;
  const savedTime = dateSource
    ? formatTimeOnly(new Date(String(dateSource).replace(" ", "T")))
    : formatTimeOnly();

  const tab = {
    path,
    model,
    savedContent: initialContent || "",
    savedAt: savedTime,
    dirty: false,
    viewState: null,
    autosaveTimeout: null,
    shared
  };

  openTabs.push(tab);
  return tab;
}

// Busca una pestaña por ruta y, opcionalmente, por estudiante dueño. Sin el
// segundo criterio no se podría distinguir el mismo path compartido por dos
// estudiantes distintos.
function findOpenTab(path, sharedStudentId = null) {
  return openTabs.find(tab => {
    const tabStudentId = tab.shared ? tab.shared.studentId : null;
    return tab.path === path && tabStudentId === (sharedStudentId || null);
  }) || null;
}

// Descarta pestañas de archivos que ya no existen en el árbol (por ejemplo,
// tras un borrado). Las compartidas no dependen de userFiles y se dejan
// intactas.
function reconcileOpenTabs() {
  const validPaths = new Set(userFiles.filter(f => !f.is_folder).map(f => f.path));
  openTabs.slice().forEach(tab => {
    if (tab.shared) return;
    if (!validPaths.has(tab.path)) {
      closeTab(tab);
    }
  });
}

// Renombra/mueve las pestañas afectadas después de un rename o move. Cubre la
// ruta exacta y los hijos cuando se mueve una carpeta.
function retargetOpenTabs(oldPath, newPath) {
  openTabs.forEach(tab => {
    if (tab.shared) return;
    if (tab.path === oldPath) {
      tab.path = newPath;
    } else if (tab.path.startsWith(oldPath + "/")) {
      tab.path = newPath + tab.path.slice(oldPath.length);
    }
  });

  if (activeTab) {
    activeFilePath = activeTab.path;
    activeFileNameEl.textContent = activeTab.path;
  }
  renderTabs();
}

// Activa una pestaña: guarda el viewState (scroll/cursor) de la anterior y lo
// restaura en la nueva, cambia el modelo de Monaco y ajusta el modo sólo
// lectura. Si el autoguardado está activo, persiste la pestaña saliente antes
// de cambiar.
function activateTab(tab) {
  if (!tab) return;

  if (activeTab === tab) {
    renderTabs();
    return;
  }

  if (activeTab) {
    activeTab.viewState = editor.saveViewState();
    if (activeTab.dirty && autosaveEnabled) {
      saveTab(activeTab);
    }
  }

  activeTab = tab;
  activeFilePath = tab.path;
  activeFileNameEl.textContent = tab.path;

  editor.setModel(tab.model);
  if (tab.viewState) editor.restoreViewState(tab.viewState);
  editor.focus();

  // Los compartidos se abren en modo lectura y sin opciones de ejecución de
  // borrador/versión guardada; el botón de guardar se deshabilita.
  const readOnly = !!tab.shared;
  editor.updateOptions({ readOnly });
  if (fallbackTextarea) fallbackTextarea.readOnly = readOnly;
  if (btnSaveFile) btnSaveFile.disabled = readOnly;

  if (readOnly) {
    isDirty = false;
    lastSavedContent = tab.savedContent;
    if (saveIndicator) {
      saveIndicator.className = "save-indicator read-only";
      saveIndicator.textContent = "🔒 Sólo lectura";
    }
    if (btnRunArrow) btnRunArrow.style.display = "none";
    if (dropdownRunOptions) dropdownRunOptions.classList.remove("open");
    updateRunButtonLabel();
  } else {
    isDirty = tab.dirty;
    lastSavedContent = tab.savedContent;
    setDirty(tab.dirty, tab.savedAt);
  }

  renderTabs();
  renderFileTree();
  scheduleSyntaxCheck(0);
  updateRunningBadge();
}

// Archivo asociado a la terminal: se usa para el badge y para saber qué
// programa está corriendo. No cambia el archivo activo del editor.
function setTerminalFilePath(path) {
  terminalFilePath = path || null;
  updateRunningBadge();
}

// Estado visual del badge de compilación (idle, compiling, running, success,
// error, warning, stopped). El texto es libre; el estado define el color.
function setTerminalState(state, text) {
  if (!compileStatusBadge) return;
  compileStatusBadge.dataset.state = state || "idle";
  compileStatusBadge.textContent = text || "Lista";
}

// Badge que indica qué archivo está en la terminal; si además está corriendo,
// antepone ▶. Sin archivo muestra "Sin archivo".
function updateRunningBadge() {
  if (!runningFileBadge) return;

  if (!terminalFilePath) {
    runningFileBadge.textContent = "Sin archivo";
    runningFileBadge.title = "Todavía no se ejecutó ningún archivo";
    return;
  }

  const name = fileNameFromPath(terminalFilePath);
  const active = isRunning && runningFilePath === terminalFilePath;
  runningFileBadge.textContent = `${active ? "▶" : "📄"} ${name}`;
  runningFileBadge.title = terminalFilePath;
}

// Cierra una pestaña y libera su modelo. Si era la activa, activa la siguiente
// (o la anterior) y, si no queda ninguna, deja el editor sin modelo.
function closeTab(tab) {
  if (!tab) return;

  const index = openTabs.indexOf(tab);
  if (index === -1) return;

  const wasActive = tab === activeTab;
  if (wasActive && editor) {
    tab.viewState = editor.saveViewState();
  }

  clearTimeout(tab.autosaveTimeout);
  openTabs.splice(index, 1);

  if (wasActive) {
    activeTab = null;
    const next = openTabs[index] || openTabs[index - 1] || null;
    if (next) {
      activateTab(next);
    } else {
      activeFilePath = null;
      activeFileNameEl.textContent = "Sin archivo abierto";
      isDirty = false;
      if (editor) {
        editor.updateOptions({ readOnly: false });
        editor.setModel(null);
      }
      if (fallbackTextarea) fallbackTextarea.readOnly = false;
      if (btnSaveFile) btnSaveFile.disabled = false;
      setDirty(false);
      setSyntaxStatus("", "");
    }
  }

  tab.model.dispose();
  renderTabs();
  renderFileTree();
}

// Cierre masivo usado al restaurar templates: libera todos los modelos y
// resetea editor, terminal e indicadores.
function closeAllTabs() {
  openTabs.forEach(tab => {
    clearTimeout(tab.autosaveTimeout);
    tab.model.dispose();
  });
  openTabs = [];
  activeTab = null;
  activeFilePath = null;
  runningFilePath = null;
  isDirty = false;
  if (editor) {
    editor.updateOptions({ readOnly: false });
    editor.setModel(null);
  }
  if (fallbackTextarea) fallbackTextarea.readOnly = false;
  if (btnSaveFile) btnSaveFile.disabled = false;
  if (editorTabsEl) {
    editorTabsEl.innerHTML = "";
    editorTabsEl.style.display = "none";
  }
  setRunningState(false);
  setDirty(false);
}

// Cierre seguro de pestaña. Con autoguardado activo guarda y solo cierra si el
// guardado tuvo éxito; sin autoguardado pide confirmación si hay cambios. El
// callback permite encadenar la apertura de otro archivo después de cerrar.
function requestCloseTab(tab, onClosed) {
  if (!tab) return;

  const finish = () => {
    closeTab(tab);
    if (onClosed) onClosed();
  };

  if (tab.dirty && !autosaveEnabled) {
    openUnsavedChangesModal(
      `El archivo "${fileNameFromPath(tab.path)}" tiene cambios sin guardar. Si cerrás la pestaña, se perderán.`,
      finish,
      tab
    );
    return;
  }

  if (tab.dirty && autosaveEnabled) {
    // Con autoguardado activo se guarda antes de cerrar. Si el guardado
    // falla, la pestaña queda abierta para no perder los cambios.
    saveTab(tab).then(() => {
      if (!tab.dirty) finish();
    });
    return;
  }

  finish();
}

// Modal de límite de pestañas: lista las abiertas para que el usuario elija
// cuál cerrar. `pendingOpenPath`/`pendingOpenShared` recuerdan qué se quería
// abrir y se retoma en el callback de cierre.
function openOpenLimitModal(path) {
  pendingOpenPath = path;

  const messageEl = document.getElementById("open-limit-message");
  if (messageEl) {
    messageEl.textContent = `Ya tenés ${openTabs.length} archivos abiertos (el límite es ${maxOpenFiles}). Para abrir "${fileNameFromPath(path)}", cerrá una pestaña.`;
  }

  if (openLimitListEl) {
    openLimitListEl.innerHTML = "";
    openTabs.forEach(tab => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-secondary";
      btn.textContent = `${tab.dirty ? "● " : ""}${tab.path}`;
      btn.addEventListener("click", () => {
        const target = pendingOpenPath;
        const sharedTarget = pendingOpenShared;
        closeOpenLimitModal();
        requestCloseTab(tab, () => {
          if (sharedTarget) {
            openSharedFile(sharedTarget.course, sharedTarget.student, sharedTarget.path);
          } else if (target) {
            selectFile(target);
          }
        });
      });
      openLimitListEl.appendChild(btn);
    });
  }

  document.getElementById("modal-open-limit").classList.add("open");
}

// Cierra el modal y, por defecto, descarta el pendiente para que un cierre
// accidental no dispare una apertura posterior.
function closeOpenLimitModal(clearPending = true) {
  document.getElementById("modal-open-limit").classList.remove("open");
  if (clearPending) {
    pendingOpenPath = null;
    pendingOpenShared = null;
  }
}

document.getElementById("btn-open-limit-cancel").addEventListener("click", () => {
  closeOpenLimitModal();
});

document.getElementById("btn-open-limit-close").addEventListener("click", () => {
  pendingOpenPath = null;
  pendingOpenShared = null;
});

// Modal genérico de cambios sin guardar: guarda la acción a ejecutar y la
// pestaña implicada; los botones deciden (guardar, descartar, cancelar).
function openUnsavedChangesModal(message, action, tab) {
  pendingUnsavedAction = action;
  pendingUnsavedTab = tab || (activeTab && activeTab.dirty ? activeTab : null);

  const messageEl = document.getElementById("unsaved-changes-message");
  if (messageEl) messageEl.textContent = message;

  document.getElementById("modal-unsaved-changes").classList.add("open");
}

// Cierra el modal y limpia la acción pendiente salvo que el llamador ya la haya
// capturado.
function closeUnsavedChangesModal(clearPending = true) {
  document.getElementById("modal-unsaved-changes").classList.remove("open");
  if (clearPending) {
    pendingUnsavedAction = null;
    pendingUnsavedTab = null;
  }
}

// "Guardar y continuar": si el guardado falla, el modal queda abierto para
// reintentar o descartar explícitamente.
document.getElementById("btn-unsaved-save").addEventListener("click", async () => {
  const tab = pendingUnsavedTab;

  if (tab) {
    await saveTab(tab);
  } else {
    await saveCurrentFileFallback();
  }

  // Si el guardado falló, la modal queda abierta para reintentar o descartar.
  const stillDirty = tab ? tab.dirty : isDirty;
  if (stillDirty) return;

  const action = pendingUnsavedAction;
  closeUnsavedChangesModal();
  if (action) action();
});

document.getElementById("btn-unsaved-discard").addEventListener("click", () => {
  const action = pendingUnsavedAction;
  closeUnsavedChangesModal();
  if (action) action();
});

document.getElementById("btn-unsaved-cancel").addEventListener("click", () => {
  closeUnsavedChangesModal();
});

document.getElementById("btn-unsaved-close").addEventListener("click", () => {
  pendingUnsavedAction = null;
  pendingUnsavedTab = null;
});

// Evita cerrar la pestaña con cambios sin guardar cuando el autoguardado está
// desactivado. Los navegadores modernos ignoran el texto, pero el diálogo
// nativo sigue apareciendo.
window.addEventListener("beforeunload", (e) => {
  if (skipBeforeUnloadPrompt) return undefined;
  const hasDirtyTabs = openTabs.some(tab => tab.dirty);
  const hasDirtyFallback = !editor && isDirty;

  if (!autosaveEnabled && (hasDirtyTabs || hasDirtyFallback)) {
    e.preventDefault();
    e.returnValue = "";
    return "";
  }
  return undefined;
});

// Abre un archivo del proyecto en el editor. Si ya está abierto lo activa; si
// no existe en el árbol lo ignora (el backend es quien manda). El límite de
// pestañas se valida antes de crear el modelo.
function selectFile(filePath) {
  if (!editor) {
    selectFileFallback(filePath);
    return;
  }

  const existing = findOpenTab(filePath);
  if (existing) {
    activateTab(existing);
    return;
  }

  if (!userFiles.some(f => !f.is_folder && f.path === filePath)) return;

  if (openTabs.length >= maxOpenFiles) {
    openOpenLimitModal(filePath);
    return;
  }

  const tab = createTab(filePath);
  activateTab(tab);
}

// Variante sin Monaco (fallback) para cuando el CDN no carga. Solo hay un
// buffer a la vez, así que antes de cambiar de archivo hay que resolver los
// cambios pendientes.
function selectFileFallback(filePath) {
  if (isDirty && !autosaveEnabled) {
    openUnsavedChangesModal(
      `El archivo "${fileNameFromPath(activeFilePath)}" tiene cambios sin guardar. Si abrís "${fileNameFromPath(filePath)}", esos cambios se perderán.`,
      () => doSelectFileFallback(filePath),
      null
    );
    return;
  }

  doSelectFileFallback(filePath);
}

// Carga el archivo en el textarea de fallback, actualiza la referencia de
// "guardado" y el indicador. Si el autoguardado está activo, guarda el anterior
// antes de pisarlo.
function doSelectFileFallback(filePath) {
  if (isDirty && autosaveEnabled) {
    saveCurrentFileFallback();
  }

  activeFilePath = filePath;
  activeFileNameEl.textContent = filePath;

  const fileItem = userFiles.find(f => f.path === filePath);
  const content = fileItem ? fileItem.content : "";

  lastSavedContent = content;
  setCode(content);

  const savedTime = fileItem && fileItem.updated_at ? formatTimeOnly(new Date(fileItem.updated_at.replace(" ", "T"))) : formatTimeOnly();
  setDirty(false, savedTime);
  renderFileTree();
}

// Ajusta el texto del botón Ejecutar y de las opciones del desplegable según el
// archivo activo, si es compartido y si hay cambios. Es solo presentación:
// executeCode vuelve a calcular todo.
function updateRunButtonLabel() {
  const path = activeTab ? activeTab.path : activeFilePath;
  const name = path ? fileNameFromPath(path) : "";
  const isShared = !!(activeTab && activeTab.shared);

  if (!name) {
    btnRunText.textContent = "Ejecutar";
    btnRun.title = "Compilar y ejecutar (Ctrl + Enter)";
  } else if (isShared) {
    btnRunText.textContent = `Ejecutar ${name} (compartido)`;
    btnRun.title = `Compilar y ejecutar el archivo compartido ${path} (Ctrl + Enter)`;
  } else {
    btnRunText.textContent = isDirty
      ? `Ejecutar ${name} (borrador)`
      : `Ejecutar ${name}`;
    btnRun.title = `Compilar y ejecutar ${path} (Ctrl + Enter)`;
  }

  if (btnOptRunDraft) {
    btnOptRunDraft.textContent = name
      ? `▶ Ejecutar borrador de ${name}`
      : "▶ Ejecutar Borrador en pantalla";
  }
  if (btnOptRunSaved) {
    btnOptRunSaved.textContent = name
      ? `▶ Ejecutar versión guardada de ${name}`
      : "▶ Ejecutar última versión guardada";
  }
}

// Actualiza el indicador Guardado/Sin guardar y muestra u oculta la flecha de
// opciones de ejecución. Lo llaman el editor y las operaciones de guardado.
function setDirty(dirty, savedTimeStr = null) {
  isDirty = dirty;
  if (dirty) {
    saveIndicator.className = "save-indicator unsaved";
    saveIndicator.textContent = "● Sin guardar";
    btnRunArrow.style.display = "inline-flex";
  } else {
    saveIndicator.className = "save-indicator saved";
    const timeText = savedTimeStr ? `Guardado ${savedTimeStr} ✓` : `Guardado ${formatTimeOnly()} ✓`;
    saveIndicator.textContent = timeText;
    btnRunArrow.style.display = "none";
    dropdownRunOptions.classList.remove("open");
  }
  updateRunButtonLabel();
}

// Persiste una pestaña en /api/files. No envía nada si es compartida (sólo
// lectura). Actualiza el cache local userFiles y el estado dirty solo después
// de un 2xx; si falla, deja la pestaña sucia para reintentar. El backend valida
// ruta, tamaño y permisos.
async function saveTab(tab) {
  if (!tab || tab.shared) return;

  const code = tab.model.getValue();
  if (tab === activeTab) {
    saveIndicator.className = "save-indicator saving";
    saveIndicator.textContent = "Guardando...";
  }

  try {
    const res = await fetch("/api/files", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${currentToken}`
      },
      body: JSON.stringify({
        path: tab.path,
        content: code,
        is_folder: false
      })
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const fileItem = userFiles.find(f => f.path === tab.path);
    if (fileItem) {
      fileItem.content = code;
      fileItem.updated_at = new Date().toISOString();
    }

    tab.savedContent = code;
    tab.dirty = false;
    tab.savedAt = formatTimeOnly();
    clearTimeout(tab.autosaveTimeout);

    if (tab === activeTab) {
      lastSavedContent = code;
      isDirty = false;
      setDirty(false, tab.savedAt);
    }

    renderTabs();
    renderFileTree();
  } catch (e) {
    console.error("Error al guardar:", e);
    if (tab === activeTab) {
      saveIndicator.textContent = "Error al guardar";
    }
  }
}

// Guardado del buffer de fallback (sin pestañas). Mismo contrato que saveTab
// pero usando getCode() y activeFilePath.
async function saveCurrentFileFallback() {
  const code = getCode();
  saveIndicator.className = "save-indicator saving";
  saveIndicator.textContent = "Guardando...";

  try {
    const res = await fetch("/api/files", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${currentToken}`
      },
      body: JSON.stringify({
        path: activeFilePath,
        content: code,
        is_folder: false
      })
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const fileItem = userFiles.find(f => f.path === activeFilePath);
    if (fileItem) {
      fileItem.content = code;
      fileItem.updated_at = new Date().toISOString();
    }

    lastSavedContent = code;
    setDirty(false, formatTimeOnly());
  } catch (e) {
    console.error("Error al guardar:", e);
    saveIndicator.textContent = "Error al guardar";
  }
}

// Despacha el guardado según haya pestañas o no. Devuelve una promesa para que
// los flujos de cierre puedan esperar el resultado.
function saveCurrentFile() {
  if (activeTab) {
    if (activeTab.shared) return Promise.resolve();
    return saveTab(activeTab);
  }
  if (!activeFilePath) return Promise.resolve();
  return saveCurrentFileFallback();
}

btnSaveFile.addEventListener("click", saveCurrentFile);

// Handler único de cambios del editor (Monaco y textarea). Marca dirty
// comparando contra savedContent y programa autoguardado con debounce de 500 ms
// y chequeo de sintaxis. Los compartidos se ignoran porque son de sólo lectura.
function onEditorContentChanged() {
  if (activeTab && activeTab.shared) return;

  scheduleSyntaxCheck();

  if (activeTab) {
    const code = activeTab.model.getValue();
    activeTab.dirty = code !== activeTab.savedContent;
    isDirty = activeTab.dirty;

    if (activeTab.dirty) {
      setDirty(true);
      if (autosaveEnabled) {
        clearTimeout(activeTab.autosaveTimeout);
        activeTab.autosaveTimeout = setTimeout(() => saveTab(activeTab), 500);
      }
    } else {
      clearTimeout(activeTab.autosaveTimeout);
      setDirty(false, activeTab.savedAt);
    }

    renderTabs();
    return;
  }

  const currentCode = getCode();
  if (currentCode !== lastSavedContent) {
    setDirty(true);
    if (autosaveEnabled) {
      clearTimeout(autoSaveTimeout);
      autoSaveTimeout = setTimeout(() => {
        saveCurrentFileFallback();
      }, 500);
    }
  } else {
    setDirty(false);
  }
}

// ==========================================
// 5. MODAL DE RESPALDOS Y CONFIRMACIÓN DE DESCARGA
// ==========================================
let pendingDownloadPath = null;

// La descarga siempre pide confirmación: un archivo, o todo el proyecto en ZIP
// cuando path es "".
function openConfirmDownloadModal(path = "") {
  pendingDownloadPath = path;
  const label = path ? path : "todo el proyecto en ZIP";
  document.getElementById("confirm-download-item-name").textContent = label;
  document.getElementById("modal-confirm-download").classList.add("open");
}

document.getElementById("btn-do-confirmed-download").addEventListener("click", async () => {
  document.getElementById("modal-confirm-download").classList.remove("open");
  await executeDownload(pendingDownloadPath);
});

// Descarga vía fetch autenticado (no window.location, que no podría mandar el
// bearer) y arma un blob temporal. El nombre sale de Content-Disposition si
// está presente. El backend decide qué se puede descargar y arma el ZIP.
async function executeDownload(path = "") {
  try {
    const url = path ? `/api/download?path=${encodeURIComponent(path)}` : "/api/download";
    const res = await fetch(url, {
      headers: { "Authorization": `Bearer ${currentToken}` }
    });

    if (!res.ok) {
      alert("Error al descargar el elemento.");
      return;
    }

    const dispo = res.headers.get("Content-Disposition");
    let filename = path ? (path.split("/").pop() + ".zip") : "codigo.zip";
    if (dispo && dispo.includes("filename=")) {
      filename = dispo.split("filename=")[1].replace(/['"]/g, "");
    }

    const blob = await res.blob();
    const downloadUrl = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = downloadUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(downloadUrl);
  } catch (e) {
    console.error("Error al descargar:", e);
    alert("Error de conexión durante la descarga.");
  }
}

// Modal "Mis Archivos y Respaldos"
menuItemFiles.addEventListener("click", () => {
  closeAllDropdowns();
  renderBackupFilesTable();
  document.getElementById("modal-files-backup").classList.add("open");
});

// Tabla del modal "Mis archivos y respaldos": solo archivos (no carpetas) con
// tipo y fecha de modificación.
function renderBackupFilesTable() {
  const tbody = document.getElementById("backup-files-table-body");
  tbody.innerHTML = "";

  const filesOnly = userFiles.filter(f => !f.is_folder);
  if (filesOnly.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" style="text-align: center; color: var(--text-muted); padding: 16px;">No hay archivos creados aún.</td></tr>`;
    return;
  }

  filesOnly.forEach(f => {
    const tr = document.createElement("tr");
    const isHeader = f.path.endsWith(".h");
    const extLabel = isHeader ? "Encabezado (.h)" : "Fuente C (.c)";
    const dateFormatted = formatFullDateTime(f.updated_at);

    tr.innerHTML = `
      <td><strong>${f.path}</strong></td>
      <td><span style="opacity: 0.8;">${extLabel}</span></td>
      <td>${dateFormatted}</td>
      <td style="text-align: right;">
        <button class="btn btn-secondary btn-table-download" style="padding: 2px 8px; font-size: 11px;">⬇ Descargar</button>
      </td>
    `;

    tr.querySelector(".btn-table-download").addEventListener("click", () => {
      openConfirmDownloadModal(f.path);
    });

    tbody.appendChild(tr);
  });
}

document.getElementById("btn-modal-download-all").addEventListener("click", () => {
  openConfirmDownloadModal("");
});

// Modal "Acerca de..."
menuItemAbout.addEventListener("click", () => {
  closeAllDropdowns();
  document.getElementById("modal-about").classList.add("open");
});

menuItemDocs.addEventListener("click", () => {
  closeAllDropdowns();
  document.getElementById("modal-docs").classList.add("open");
});

// ------------------------------------------
// Creación, Movimiento y Modales de Archivo
// ------------------------------------------
let newItemType = "file";

// Modal de creación de archivo o carpeta. El tipo se guarda en newItemType
// porque el handler de confirmación es compartido. La carpeta padre se
// preselecciona cuando se crea desde el botón + de un nodo.
function openNewItemModal(type = "file", parentFolder = "") {
  newItemType = type;
  document.getElementById("new-item-title").textContent = type === "file" ? "Nuevo Archivo en C" : "Nueva Carpeta";
  document.getElementById("new-item-label").textContent = type === "file" ? "Nombre del archivo (ej. ejercicio1.c):" : "Nombre de la carpeta (ej. tp1):";
  document.getElementById("new-item-input").value = "";
  
  populateFolderDropdowns();
  const selectParent = document.getElementById("new-item-parent");
  if (selectParent) selectParent.value = parentFolder;

  document.getElementById("modal-new-item").classList.add("open");
  document.getElementById("new-item-input").focus();
}

btnNewFile.addEventListener("click", () => openNewItemModal("file", ""));
btnNewFolder.addEventListener("click", () => openNewItemModal("folder", ""));

// Confirmación de creación. Si es archivo y no tiene extensión se asume .c; la
// ruta final se compone con la carpeta padre. Después de crear se recarga el
// árbol para reflejar lo que el backend aceptó.
document.getElementById("btn-confirm-new-item").addEventListener("click", async () => {
  let val = document.getElementById("new-item-input").value.trim();
  const parent = document.getElementById("new-item-parent").value.trim();
  if (!val) return;

  if (newItemType === "file" && !val.includes(".")) {
    val += ".c";
  }

  const fullPath = parent ? `${parent}/${val}` : val;
  document.getElementById("modal-new-item").classList.remove("open");

  if (newItemType === "folder") {
    await fetch("/api/folders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${currentToken}`
      },
      body: JSON.stringify({ path: fullPath })
    });
  } else {
    const initialCode = `#include <stdio.h>\n#include "utilidades.h"\n\nint main(void) {\n    printf("Hola desde ${val}!\\\\n");\n    return 0;\n}\n`;
    await fetch("/api/files", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${currentToken}`
      },
      body: JSON.stringify({ path: fullPath, content: initialCode, is_folder: false })
    });
    activeFilePath = fullPath;
  }

  await loadFilesAndInit();
});

let itemToMove = null;
function openMoveModal(path) {
  itemToMove = path;
  document.getElementById("move-item-name").textContent = path;
  populateFolderDropdowns();
  document.getElementById("modal-move").classList.add("open");
}

document.getElementById("btn-confirm-move").addEventListener("click", async () => {
  const targetFolder = document.getElementById("move-target-folder").value;
  document.getElementById("modal-move").classList.remove("open");
  if (itemToMove) {
    await executeMove(itemToMove, targetFolder);
  }
});

// Mueve un archivo o carpeta. El backend valida que el origen exista y que no
// se mueva una carpeta dentro de sí misma. Si tuvo éxito, retargetea las
// pestañas abiertas antes de recargar el árbol.
async function executeMove(sourcePath, targetFolder) {
  try {
    const res = await fetch("/api/files/move", {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${currentToken}`
      },
      body: JSON.stringify({ source_path: sourcePath, target_folder: targetFolder })
    });
    if (res.ok) {
      const baseName = sourcePath.split("/").pop();
      const newPath = targetFolder ? `${targetFolder}/${baseName}` : baseName;
      retargetOpenTabs(sourcePath, newPath);
      await loadFilesAndInit();
    }
  } catch (e) {
    console.error("Error al mover elemento:", e);
  }
}

let itemToRename = null;
// Renombrar: se precarga la ruta actual completa para que el usuario pueda
// cambiarla, incluida la carpeta.
function openRenameModal(path) {
  itemToRename = path;
  document.getElementById("rename-input").value = path;
  document.getElementById("modal-rename").classList.add("open");
  document.getElementById("rename-input").focus();
}

// Si la ruta no cambió, solo cierra el modal. Con éxito retargetea pestañas y
// recarga el árbol; los errores del backend no se muestran en detalle.
document.getElementById("btn-confirm-rename").addEventListener("click", async () => {
  const newPath = document.getElementById("rename-input").value.trim();
  if (!newPath || newPath === itemToRename) {
    document.getElementById("modal-rename").classList.remove("open");
    return;
  }

  try {
    const res = await fetch("/api/files/rename", {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${currentToken}`
      },
      body: JSON.stringify({ old_path: itemToRename, new_path: newPath })
    });

    if (res.ok) {
      retargetOpenTabs(itemToRename, newPath);
      document.getElementById("modal-rename").classList.remove("open");
      await loadFilesAndInit();
    }
  } catch (e) {
    console.error(e);
  }
});

// Borrado con confirmación nativa. El backend decide si la ruta es válida y, si
// es carpeta, borra en cascada. Luego se recarga el árbol, lo que reconcilia
// las pestañas abiertas.
async function deleteItem(path, isFolder) {
  const msg = isFolder ? `¿Eliminar la carpeta "${path}" y todos sus archivos?` : `¿Eliminar el archivo "${path}"?`;
  if (!confirm(msg)) return;

  try {
    await fetch("/api/files", {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${currentToken}`
      },
      body: JSON.stringify({ path })
    });
    await loadFilesAndInit();
  } catch (e) {
    console.error(e);
  }
}

// Restaura la carpeta templates/ sin tocar el resto de los archivos. Cierra
// todas las pestañas porque las rutas pueden haber cambiado de contenido.
btnResetTemplates.addEventListener("click", async () => {
  if (confirm("¿Deseas restaurar la carpeta templates/? No se borrarán tus otros archivos.")) {
    try {
      const res = await fetch("/api/templates/reset", {
        method: "POST",
        headers: { "Authorization": `Bearer ${currentToken}` }
      });
      if (res.ok) {
        closeAllTabs();
        activeFilePath = "templates/saludo.c";
        await loadFilesAndInit();
      }
    } catch (e) {
      console.error(e);
    }
  }
});

// Cierre genérico de modales declarado en el HTML con data-modal.
document.querySelectorAll(".btn-close-modal").forEach(btn => {
  btn.addEventListener("click", () => {
    const modalId = btn.getAttribute("data-modal");
    if (modalId) document.getElementById(modalId).classList.remove("open");
  });
});

// ==========================================
// 6. CHEQUEO DE SINTAXIS C EN TIEMPO REAL
// ==========================================
// Owner de los markers de Monaco: permite limpiar/reemplazar solo los
// diagnósticos de sintaxis sin pisar los del lenguaje.
const SYNTAX_MARKER_OWNER = "c23-syntax";

// El chequeo en vivo solo aplica a fuentes C; otros archivos limpian markers.
function isCSourcePath(path) {
  return /\.(c|h)$/i.test(path || "");
}

function updateSyntaxMenu() {
  setMenuToggle(menuItemSyntax, syntaxCheckEnabled);
}

function setSyntaxStatus(text, color) {
  if (!syntaxStatusBadge) return;
  syntaxStatusBadge.textContent = text;
  syntaxStatusBadge.style.color = color || "";
}

// Cancela el chequeo pendiente e invalida el request en curso incrementando el
// contador (ver runSyntaxCheck). Limpia markers de todos los modelos abiertos,
// incluido el actual si no está en openTabs.
function clearSyntaxMarkers() {
  syntaxCheckRequestId++;
  clearTimeout(syntaxCheckTimeout);
  syntaxCheckTimeout = null;

  if (editor && window.monaco) {
    const models = openTabs.map(tab => tab.model);
    const currentModel = editor.getModel();
    if (currentModel && !models.includes(currentModel)) {
      models.push(currentModel);
    }
    models.forEach(model => {
      monaco.editor.setModelMarkers(model, SYNTAX_MARKER_OWNER, []);
    });
  }

  if (!editor && fallbackTextarea) {
    fallbackTextarea.title = "";
  }

  setSyntaxStatus("", "");
}

// Debounce del chequeo. Cada programación invalida la anterior para que solo
// corra el último estado del buffer.
function scheduleSyntaxCheck(delay = 400) {
  if (!syntaxCheckEnabled) return;
  syntaxCheckRequestId++;
  clearTimeout(syntaxCheckTimeout);
  syntaxCheckTimeout = setTimeout(runSyntaxCheck, delay);
}

// Ejecuta el análisis con Tree-sitter en el navegador
// (window.C23SyntaxChecker). Es un chequeo aproximado para UX: la compilación
// real y sus errores los da gcc en el servidor vía WebSocket.
async function runSyntaxCheck() {
  if (!syntaxCheckEnabled) return;

  if (!isCSourcePath(activeFilePath)) {
    clearSyntaxMarkers();
    return;
  }

  // requestId identifica esta ejecución: si mientras se analizaba hubo otro
  // cambio o se desactivó el chequeo, el resultado se descarta.
  const requestId = ++syntaxCheckRequestId;

  if (!window.C23SyntaxChecker) {
    setSyntaxStatus("⚠ Verificador no disponible", "var(--warning)");
    return;
  }

  if (!window.C23SyntaxChecker.isReady()) {
    setSyntaxStatus("⏳ Cargando verificador...", "var(--text-muted)");
  }

  const code = getCode();

  try {
    const diagnostics = await window.C23SyntaxChecker.analyze(code);
    if (requestId !== syntaxCheckRequestId || !syntaxCheckEnabled) return;

    // Traduce diagnósticos a markers de Monaco. Se clampean líneas y columnas al
    // modelo porque el análisis puede terminar con un buffer distinto al que se
    // está mostrando, o con líneas que ya no existen.
    if (editor && window.monaco) {
      const model = editor.getModel();

      if (model) {
        const markers = diagnostics.map((diagnostic) => {
          const startLine = Math.min(Math.max(diagnostic.line, 1), model.getLineCount());
          const endLine = Math.min(Math.max(diagnostic.endLine, startLine), model.getLineCount());
          const startMaxColumn = model.getLineMaxColumn(startLine);
          const endMaxColumn = model.getLineMaxColumn(endLine);
          let startColumn = Math.min(Math.max(diagnostic.column, 1), startMaxColumn);
          let endColumn = Math.min(Math.max(diagnostic.endColumn, 1), endMaxColumn);

          // Los nodos "missing" de Tree-sitter son de longitud cero.
          // Se marca el carácter anterior para que el error sea visible.
          if (endLine === startLine && endColumn <= startColumn) {
            if (startColumn < startMaxColumn) {
              endColumn = startColumn + 1;
            } else if (startColumn > 1) {
              startColumn -= 1;
              endColumn = startColumn + 1;
            }
          }

          return {
            severity: monaco.MarkerSeverity.Error,
            startLineNumber: startLine,
            startColumn: startColumn,
            endLineNumber: endLine,
            endColumn: endColumn,
            message: diagnostic.message,
            source: "Tree-sitter C"
          };
        });

        monaco.editor.setModelMarkers(model, SYNTAX_MARKER_OWNER, markers);
      }
    // Sin Monaco, el error se expone en el tooltip del textarea.
    } else if (fallbackTextarea) {
      fallbackTextarea.title = diagnostics.length > 0
        ? `${diagnostics[0].line}:${diagnostics[0].column} ${diagnostics[0].message}`
        : "";
    }

    // Estado del badge: verde si no hay diagnósticos; rojo con el conteo si hay.
    if (diagnostics.length === 0) {
      setSyntaxStatus("✓ Sintaxis OK", "var(--success)");
    } else {
      const count = diagnostics.length;
      setSyntaxStatus(`✗ ${count} error${count === 1 ? "" : "es"} de sintaxis`, "var(--danger)");
    }
  // Errores del verificador (WASM no cargado, excepción del parser): se avisa y
  // se limpian markers para no dejar errores viejos congelados.
  } catch (error) {
    if (requestId !== syntaxCheckRequestId) return;
    console.error("Error en el chequeo de sintaxis C:", error);
    setSyntaxStatus("⚠ No se pudo cargar el verificador", "var(--warning)");

    if (editor && window.monaco) {
      const model = editor.getModel();
      if (model) {
        monaco.editor.setModelMarkers(model, SYNTAX_MARKER_OWNER, []);
      }
    }
  }
}

// Toggle persistido del chequeo en vivo. Al reactivar, analiza el buffer actual
// de inmediato.
menuItemSyntax.addEventListener("click", () => {
  syntaxCheckEnabled = !syntaxCheckEnabled;
  localStorage.setItem("c23_syntax_check", syntaxCheckEnabled ? "true" : "false");
  updateSyntaxMenu();

  if (syntaxCheckEnabled) {
    scheduleSyntaxCheck(0);
  } else {
    clearSyntaxMarkers();
  }
});

// ==========================================
// 7. FORMATEO DE CÓDIGO C
// ==========================================
// El estilo de formateo es una preferencia local (K&R o Allman) que se envía al
// formateador WASM; no afecta la compilación.
function formatStyleLabel(style) {
  return style === "allman" ? "Allman" : "K&R";
}

function updateFormatMenu() {
  if (!menuFormatText) return;
  menuFormatText.textContent = `Estilo de formateo: ${formatStyleLabel(formatStyle)}`;
}

// Sincroniza radios y clase .selected del modal con formatStyle.
function updateFormatStyleSelection() {
  formatStyleOptions.forEach((option) => {
    const selected = option.getAttribute("data-style") === formatStyle;
    const radio = option.querySelector('input[name="format-style"]');
    option.classList.toggle("selected", selected);
    if (radio) radio.checked = selected;
  });
}

function openFormatStyleModal() {
  updateFormatStyleSelection();
  const modal = document.getElementById("modal-format-style");
  if (modal) modal.classList.add("open");
}

formatStyleOptions.forEach((option) => {
  option.addEventListener("click", () => {
    const radio = option.querySelector('input[name="format-style"]');
    if (!radio) return;
    radio.checked = true;
    formatStyleOptions.forEach((other) => {
      other.classList.toggle("selected", other === option);
    });
  });
});

if (btnSaveFormatStyle) {
  btnSaveFormatStyle.addEventListener("click", () => {
    const checked = document.querySelector('input[name="format-style"]:checked');
    formatStyle = checked && checked.value === "allman" ? "allman" : "kr";
    localStorage.setItem("c23_format_style", formatStyle);
    updateFormatMenu();
    updateFormatStyleSelection();
    const modal = document.getElementById("modal-format-style");
    if (modal) modal.classList.remove("open");
  });
}

if (menuItemFormatStyle) {
  menuItemFormatStyle.addEventListener("click", () => {
    closeAllDropdowns();
    openFormatStyleModal();
  });
}

// Aplica el texto formateado como una edición de Monaco (una sola operación
// undoable) conservando la línea del cursor, clampeada al nuevo conteo de
// líneas. En fallback reemplaza el value y dispara el handler de cambios.
function applyFormattedCode(code) {
  if (editor && window.monaco) {
    const model = editor.getModel();
    if (!model) return;

    const previousPosition = editor.getPosition();
    editor.pushUndoStop();
    editor.executeEdits("c23-formatter", [{
      range: model.getFullModelRange(),
      text: code,
      forceMoveMarkers: true
    }]);
    editor.pushUndoStop();

    if (previousPosition) {
      editor.setPosition({
        lineNumber: Math.min(previousPosition.lineNumber, model.getLineCount()),
        column: 1
      });
    }
    editor.focus();
  } else if (fallbackTextarea) {
    const previousStart = fallbackTextarea.selectionStart;
    fallbackTextarea.value = code;
    const position = Math.min(previousStart, code.length);
    fallbackTextarea.selectionStart = position;
    fallbackTextarea.selectionEnd = position;
    fallbackTextarea.focus();
    onEditorContentChanged();
  }
}

// Formatea el archivo activo con el formateador local (WASM). Rechaza archivos
// compartidos y no-C antes de tocar nada. No guarda automáticamente: el
// resultado queda como cambio pendiente para que el usuario lo revise.
async function formatActiveFile() {
  if (activeTab && activeTab.shared) {
    alert("Los archivos compartidos por los estudiantes son de sólo lectura.");
    return;
  }

  if (!isCSourcePath(activeFilePath)) {
    alert("El formateo solo está disponible para archivos con extensión .c o .h.");
    return;
  }

  if (!window.C23Formatter) {
    alert("El formateador no está disponible. Recargá la página e intentá de nuevo.");
    return;
  }

  const code = getCode();
  if (!code.trim()) return;

  if (btnFormatCode) {
    btnFormatCode.disabled = true;
    btnFormatCode.textContent = "⏳ Formateando...";
  }

  try {
    const formatted = await window.C23Formatter.format(code, formatStyle);
    if (typeof formatted === "string" && formatted !== code) {
      applyFormattedCode(formatted);
    }
  } catch (error) {
    console.error("Error al formatear el archivo:", error);
    alert(`No se pudo formatear el archivo: ${error && error.message ? error.message : error}`);
  } finally {
    if (btnFormatCode) {
      btnFormatCode.disabled = false;
      btnFormatCode.textContent = "🧹 Formatear";
    }
  }
}

if (btnFormatCode) {
  btnFormatCode.addEventListener("click", formatActiveFile);
}

// ==========================================
// 8. EDITOR MONACO Y TERMINAL
// ==========================================
// Inicializa Monaco de forma diferida vía el loader AMD del CDN. Si el CDN no
// está disponible, cae al textarea de fallback. Registra atajos (Ctrl+Enter
// ejecutar, Ctrl+S guardar, Shift+Alt+F formatear) y una acción de menú
// contextual para formatear.
function initEditor() {
  if (typeof window.require !== "undefined") {
    window.require.config({
      paths: { vs: "https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/0.45.0/min/vs" }
    });

    window.require(["vs/editor/editor.main"], function () {
      editor = monaco.editor.create(document.getElementById("editor-container"), {
        value: "",
        language: "c",
        theme: currentTheme === "light" ? "vs" : "vs-dark",
        fontSize: 14,
        fontFamily: "'Fira Code', 'Cascadia Code', Consolas, monospace",
        fontLigatures: true,
        minimap: { enabled: false },
        automaticLayout: true,
        scrollBeyondLastLine: false,
        lineNumbers: "on",
        tabSize: 4
      });

      // Cualquier cambio de modelo pasa por el handler común, que marca dirty, agenda
      // autoguardado y chequeo de sintaxis.
      editor.onDidChangeModelContent(() => {
        onEditorContentChanged();
      });

      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
        executeCode(false);
      });

      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
        saveCurrentFile();
      });

      editor.addCommand(monaco.KeyMod.Shift | monaco.KeyMod.Alt | monaco.KeyCode.KeyF, () => {
        formatActiveFile();
      });

      editor.addAction({
        id: "c23-format-document",
        label: "🧹 Formatear documento",
        contextMenuGroupId: "1_modification",
        contextMenuOrder: 1.5,
        run: () => {
          formatActiveFile();
        }
      });

      scheduleSyntaxCheck(0);

      // Si los archivos se cargaron antes de que Monaco estuviera listo,
      // migrar el contenido del editor fallback a una pestaña.
      if (!activeTab && activeFilePath) {
        const fileItem = userFiles.find(f => !f.is_folder && f.path === activeFilePath);
        if (fileItem) {
          selectFile(activeFilePath);
        } else if (fallbackTextarea && fallbackTextarea.value) {
          const tab = createTab(activeFilePath, fallbackTextarea.value);
          activateTab(tab);
        }
      }
    });
  } else {
    useFallbackEditor();
  }

// Red de seguridad: si a los 3 s Monaco no creó el editor (CDN lento o
// bloqueado), se usa el fallback. La comprobación de display evita pisar una
// inicialización que sí ocurrió.
  setTimeout(() => {
    if (!editor && fallbackTextarea.style.display !== "block") {
      useFallbackEditor();
    }
  }, 3000);
}

// Editor de emergencia: oculta el contenedor de Monaco y usa el textarea.
// Replica los atajos principales para no perder funcionalidad.
function useFallbackEditor() {
  document.getElementById("editor-container").style.display = "none";
  fallbackTextarea.style.display = "block";
  fallbackTextarea.addEventListener("input", onEditorContentChanged);
  fallbackTextarea.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      executeCode(false);
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "s") {
      e.preventDefault();
      saveCurrentFile();
    }
    if (e.shiftKey && e.altKey && e.key.toLowerCase() === "f") {
      e.preventDefault();
      formatActiveFile();
    }
  });
}

// Lectura/escritura del buffer activo, independientes de si hay Monaco,
// pestañas o fallback. Es el punto único que usan guardado, ejecución y
// formateo.
function getCode() {
  if (activeTab) return activeTab.model.getValue();
  return editor ? editor.getValue() : fallbackTextarea.value;
}

// setCode programa chequeo de sintaxis porque el cambio no pasa por el evento
// de Monaco en todos los casos.
function setCode(code) {
  if (activeTab) {
    activeTab.model.setValue(code);
  } else if (editor) {
    editor.setValue(code);
  } else {
    fallbackTextarea.value = code;
  }
  scheduleSyntaxCheck();
}

// Terminal xterm.js: se crea una sola vez. FitAddon mantiene filas/columnas
// coherentes con el tamaño del panel; cada resize se avisa al backend para que
// el PTY del proceso remoto ajuste su ventana.
function initTerminal() {
  if (typeof Terminal === "undefined") return;

  term = new Terminal({
    cursorBlink: true,
    fontSize: 13.5,
    fontFamily: "'Fira Code', 'Cascadia Code', Consolas, Menlo, monospace",
    theme: currentTheme === "light" ? LIGHT_THEME : DARK_THEME,
    convertEol: true
  });

  if (typeof FitAddon !== "undefined") {
    fitAddon = new FitAddon.FitAddon();
    term.loadAddon(fitAddon);
  }

  term.open(document.getElementById("terminal-container"));
  if (fitAddon) {
    setTimeout(() => fitAddon.fit(), 50);
    // Al redimensionar la ventana hay que reajustar xterm y avisar al servidor.
    // Solo se envía si el socket está abierto para no perder el mensaje.
    window.addEventListener("resize", () => {
      fitAddon.fit();
      if (socket && socket.readyState === WebSocket.OPEN) {
        sendWs({ action: "resize", cols: term.cols, rows: term.rows });
      }
    });
  }

// Mensaje de bienvenida con secuencias ANSI (colores/negrita).
  term.writeln("\x1b[36;1m[IDE Online C23]\x1b[0m Presioná \x1b[32;1m'Ejecutar'\x1b[0m o \x1b[33;1mCtrl+Enter\x1b[0m para compilar.");

  // Toda tecla va al proceso remoto como stdin, pero solo mientras hay una
  // ejecución activa y el socket está abierto; si no, se ignora.
  term.onData((data) => {
    if (isRunning && socket && socket.readyState === WebSocket.OPEN) {
      sendWs({ action: "stdin", data });
    }
  });
}

// Agrupa los fits en un frame de animación para no encadenar varios
// requestAnimationFrame cuando se mueve el resizer.
function scheduleTerminalFit() {
  if (panelFitFrame) return;
  panelFitFrame = requestAnimationFrame(() => {
    panelFitFrame = null;
    if (fitAddon) fitAddon.fit();
    if (editor) editor.layout();
    if (term && socket && socket.readyState === WebSocket.OPEN) {
      sendWs({ action: "resize", cols: term.cols, rows: term.rows });
    }
  });
}

// Resizer del panel de terminal. El tamaño se expresa como flex-basis en px y
// se clampea entre un mínimo del panel y un mínimo del editor; el layout
// vertical usa X y el horizontal usa Y.
function initPanelResizer() {
  if (!panelResizerEl || !mainContentEl || !terminalPanel) return;

  const verticalLayout = () => currentLayout === "vertical";
  const minSizeFor = (vertical) => (vertical ? 240 : 140);
  const resizerSize = 6;
  const editorMinSize = (vertical) => (vertical ? 320 : 180) + resizerSize;

  const maxSizeFor = (vertical, total) =>
    Math.max(minSizeFor(vertical), total - editorMinSize(vertical));

  // Estado del arrastre: `dragVertical` se fija al empezar para que un cambio de
  // layout a mitad del gesto no mezcle ejes.
  let dragging = false;
  let startPos = 0;
  let startSize = 0;
  let dragVertical = true;

  // pointerdown solo inicia el gesto si la terminal está visible; usa pointer
  // capture para seguir recibiendo eventos fuera del resizer.
  panelResizerEl.addEventListener("pointerdown", (e) => {
    if (terminalPanel.classList.contains("hidden")) return;

    const terminalRect = terminalPanel.getBoundingClientRect();
    dragVertical = verticalLayout();
    startPos = dragVertical ? e.clientX : e.clientY;
    startSize = dragVertical ? terminalRect.width : terminalRect.height;

    dragging = true;
    document.body.classList.add("is-resizing-panels");
    try { panelResizerEl.setPointerCapture(e.pointerId); } catch (err) {}
    e.preventDefault();
  });

  // pointermove calcula el tamaño a partir del delta respecto del inicio y lo
  // limita con los mínimos/máximos antes de aplicarlo.
  panelResizerEl.addEventListener("pointermove", (e) => {
    if (!dragging) return;

    const containerRect = mainContentEl.getBoundingClientRect();
    const total = dragVertical ? containerRect.width : containerRect.height;
    const current = dragVertical ? e.clientX : e.clientY;
    const rawSize = startSize - (current - startPos);
    const size = Math.min(
      Math.max(rawSize, minSizeFor(dragVertical)),
      maxSizeFor(dragVertical, total)
    );

    terminalPanel.style.flex = `0 0 ${size}px`;
    scheduleTerminalFit();
    e.preventDefault();
  });

  // Fin del arrastre (pointerup/pointercancel): libera la captura y reajusta
  // terminal y editor.
  const endDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    document.body.classList.remove("is-resizing-panels");
    try { panelResizerEl.releasePointerCapture(e.pointerId); } catch (err) {}
    scheduleTerminalFit();
  };

  panelResizerEl.addEventListener("pointerup", endDrag);
  panelResizerEl.addEventListener("pointercancel", endDrag);

  // Doble clic: volver a la proporción original.
  panelResizerEl.addEventListener("dblclick", () => {
    terminalPanel.style.flex = "";
    setTimeout(scheduleTerminalFit, 30);
  });

  // Accesibilidad: redimensionar con las flechas.
  panelResizerEl.addEventListener("keydown", (e) => {
    if (terminalPanel.classList.contains("hidden")) return;

    const vertical = verticalLayout();
    const step = e.shiftKey ? 48 : 12;
    let delta = 0;

    if (vertical && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      delta = e.key === "ArrowLeft" ? step : -step;
    } else if (!vertical && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      delta = e.key === "ArrowUp" ? step : -step;
    } else {
      return;
    }

    e.preventDefault();
    const containerRect = mainContentEl.getBoundingClientRect();
    const terminalRect = terminalPanel.getBoundingClientRect();
    const total = vertical ? containerRect.width : containerRect.height;
    const currentSize = vertical ? terminalRect.width : terminalRect.height;
    const size = Math.min(
      Math.max(currentSize + delta, minSizeFor(vertical)),
      maxSizeFor(vertical, total)
    );

    terminalPanel.style.flex = `0 0 ${size}px`;
    scheduleTerminalFit();
  });
}

// ==========================================
// 7. WEBSOCKET RUNNER Y COMPILACIÓN
// ==========================================
// Abre el WebSocket autenticado. El token viaja en el query string porque el
// API de WebSocket del navegador no permite headers; el backend lo valida en el
// handshake y cierra con 4401 si la sesión no sirve.
// No hay reconexión automática: si el socket se cae se avisa en el badge y el
// usuario debe recargar o volver a loguearse.
function connectWebSocket() {
  if (!currentToken) return;

  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const wsUrl = `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(currentToken)}`;

  if (socket) {
    try { socket.close(); } catch(e) {}
  }

  socket = new WebSocket(wsUrl);

  // Al abrir se sincroniza el tamaño de la terminal: el PTY remoto necesita
  // cols/rows antes de compilar.
  socket.onopen = () => {
    if (term && fitAddon) {
      fitAddon.fit();
      sendWs({ action: "resize", cols: term.cols, rows: term.rows });
    }
  };

  // Todo mensaje del servidor es JSON; uno malformado se descarta sin romper el
  // socket.
  socket.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data);
      handleServerMessage(msg);
    } catch (e) {}
  };

  // El cierre siempre deja la UI en estado no-running. El código 4401 lo usa el
  // backend para señalar sesión inválida y se traduce en volver al login.
  socket.onclose = (event) => {
    runningFilePath = null;
    setRunningState(false);
    setTerminalState("warning", "⚠ Desconectada");
    // 4401: el servidor rechazó la sesión (vencida o cerrada).
    if (event.code === 4401) handleSessionExpired();
  };
}

// Envío seguro: si el socket no está abierto el mensaje se descarta en vez de
// lanzar. Los flujos que dependen de la entrega validan readyState antes.
function sendWs(data) {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(data));
  }
}

// Traduce el protocolo del runner a la UI. El servidor es la autoridad sobre el
// resultado: acá solo se muestran mensajes y se actualizan badges/estado.
function handleServerMessage(msg) {
  switch (msg.type) {
    case "connected":
      setTerminalState("idle", "Lista");
      break;

    case "status":
      if (msg.status === "compiling") {
        setTerminalState("compiling", "⏳ Compilando...");
      } else if (msg.status === "running") {
        setRunningState(true);
        setTerminalState("running", "▶ Ejecutando");
      }
      break;

    // Error de compilación: no hay proceso que ejecutar, así que se limpia el
    // archivo en ejecución y se imprime la salida de gcc con colores.
    case "compile_error": {
      runningFilePath = null;
      setRunningState(false);

      const errCount = msg.error_count !== undefined ? msg.error_count : 1;
      const warnCountErr = msg.warning_count !== undefined ? msg.warning_count : 0;
      setTerminalState("error", `✗ ${errCount} error${errCount === 1 ? "" : "es"}`);
      term.writeln(`\r\n\x1b[31;1m=== FALLÓ LA COMPILACIÓN: ${errCount} error(es), ${warnCountErr} advertencia(s) ===\x1b[0m`);
      formatGccOutput(msg.output);
      term.writeln("\x1b[31;1m===================================================================\x1b[0m\r\n");
      break;
    }

    // Compilación exitosa: puede haber advertencias; se muestran y el badge queda
    // en amarillo en ese caso.
    case "compile_success": {
      const warnCount = msg.warning_count || 0;
      if (warnCount > 0) {
        setTerminalState("warning", `✓ Compilado (${warnCount} adv.)`);
        term.writeln(`\r\n\x1b[33;1m✓ Compilación exitosa con ${warnCount} advertencia(s):\x1b[0m`);
        if (msg.warnings) formatGccOutput(msg.warnings);
      } else {
        setTerminalState("success", "✓ Compilado");
        term.writeln(`\r\n\x1b[32;1m✓ Compilación exitosa (0 errores, 0 advertencias)\x1b[0m\r\n`);
      }
      break;
    }

    // stdout es el flujo crudo del programa (incluye secuencias ANSI); se escribe
    // tal cual para no romper el formato de la salida.
    case "stdout":
      if (term) term.write(msg.data);
      break;

    // Fin de ejecución: se distingue corte manual, timeout del sandbox, salida
    // normal (código 0) y salida con error. El backend decide el motivo.
    case "exit": {
      runningFilePath = null;
      setRunningState(false);
      const code = msg.code !== undefined ? msg.code : 0;

      if (msg.reason === "stopped_by_user") {
        setTerminalState("stopped", "⏹ Detenido");
        term.writeln("\r\n\x1b[33;1m[Programa detenido por el usuario]\x1b[0m");
      } else if (msg.reason === "timeout") {
        setTerminalState("warning", "⏱ Tiempo excedido");
        term.writeln("\r\n\x1b[33;1m[Tiempo de ejecución excedido]\x1b[0m");
      } else if (code === 0) {
        setTerminalState("success", "✓ Finalizado");
        term.writeln("\r\n\x1b[32;1m[Programa finalizado con éxito (código 0)]\x1b[0m");
      } else {
        setTerminalState("warning", `⚠ Código ${code}`);
        term.writeln(`\r\n\x1b[33;1m[Programa finalizado con código ${code}]\x1b[0m`);
      }
      break;
    }
  }
}

// Colorea la salida de gcc línea por línea según el tipo de diagnóstico.
function formatGccOutput(text) {
  const lines = text.split("\n");
  for (const line of lines) {
    if (line.includes("error:")) {
      term.writeln(`\x1b[31;1m${line}\x1b[0m`);
    } else if (line.includes("warning:")) {
      term.writeln(`\x1b[33;1m${line}\x1b[0m`);
    } else if (line.includes("note:")) {
      term.writeln(`\x1b[36m${line}\x1b[0m`);
    } else {
      term.writeln(line);
    }
  }
}

// Estado global de ejecución: deshabilita Ejecutar y habilita Detener mientras
// hay un proceso vivo; refresca pestañas y badge.
function setRunningState(running) {
  isRunning = running;
  btnRun.disabled = running;
  btnRunArrow.disabled = running;
  btnStop.disabled = !running;
  updateRunningBadge();
  renderTabs();
}

// Compila y ejecuta el archivo activo por WebSocket.
// Casos borde: ya hay algo corriendo, no hay archivo abierto, buffer vacío (se
// permite si se pide la versión guardada o si es compartido) y socket no
// disponible. El contenido se envía completo: la validación de rutas, tamaño y
// sandbox la hace el backend.
function executeCode(useSavedVersion = false) {
  if (isRunning) {
    const runningName = runningFilePath ? ` (${fileNameFromPath(runningFilePath)})` : "";
    alert(`Ya hay un programa en ejecución${runningName}. Detenelo o esperá a que termine antes de ejecutar otro archivo.`);
    return;
  }

  const runPath = activeTab ? activeTab.path : activeFilePath;
  if (!runPath) {
    alert("No hay ningún archivo abierto.");
    return;
  }

  const isShared = !!(activeTab && activeTab.shared);
  const sharedStudentId = isShared ? activeTab.shared.studentId : null;

  const code = getCode();
  if (!code.trim() && !useSavedVersion && !isShared) {
    alert("El archivo activo está vacío.");
    return;
  }

  // Si la terminal estaba oculta, mostrarla automáticamente al compilar
  if (!terminalVisible) {
    setTerminalVisibility(true);
  }

  // La terminal se limpia en cada ejecución para que la salida corresponda
  // inequívocamente a esta corrida.
  term.clear();

  const versionLabel = isShared
    ? "archivo compartido "
    : (useSavedVersion ? "versión guardada de " : (isDirty ? "borrador actual de " : ""));
  term.writeln(`\x1b[36m[Compilando ${versionLabel}${runPath} con C23...]\x1b[0m`);

  const cols = term ? term.cols : 80;
  const rows = term ? term.rows : 24;

  // Solo se adjuntan borradores cuando se ejecuta el buffer actual: al pedir la
  // versión guardada o un archivo compartido, gcc debe leer exactamente lo que
  // está persistido. El backend limita cuántos archivos y cuánto contenido
  // acepta en dirty_files.
  // Enviar también los buffers sucios para que las dependencias #include
  // se compilen con el contenido actual y no con la versión guardada.
  const dirtyFiles = {};
  if (!useSavedVersion && !isShared) {
    openTabs.forEach(tab => {
      if (tab.dirty) {
        dirtyFiles[tab.path] = tab.model.getValue();
      }
    });
  }

  if (!socket || socket.readyState !== WebSocket.OPEN) {
    alert("La conexión con el servidor no está lista. Esperá un momento e intentá de nuevo.");
    return;
  }

  closeAllDropdowns();

  // El estado local se adelanta al servidor para que la UI quede bloqueada
  // desde ya; los mensajes status/exit confirman o corrigen el estado real.
  // Bloquear un segundo intento desde el inicio de la compilación, no solo
  // cuando el programa ya está ejecutándose.
  runningFilePath = runPath;
  setTerminalFilePath(runPath);
  setTerminalState("compiling", "⏳ Compilando...");
  setRunningState(true);

  // Payload del protocolo. auto_save indica al backend si puede persistir el
  // archivo; en compartidos nunca se guarda y siempre se usa la versión del
  // servidor.
  const runPayload = {
    action: "run",
    active_file: runPath,
    code: code,
    cols: cols,
    rows: rows,
    use_saved_version: isShared ? true : useSavedVersion,
    auto_save: isShared ? false : autosaveEnabled,
    dirty_files: dirtyFiles
  };
  if (isShared) {
    runPayload.shared_student_id = sharedStudentId;
  }
  sendWs(runPayload);

  // Con autoguardado activo el envío ya implica guardar: se actualizan los
  // marcadores locales sin esperar un POST adicional (el backend guardó como
  // parte del run).
  if (!useSavedVersion && !isShared && autosaveEnabled) {
    if (activeTab) {
      activeTab.savedContent = code;
      activeTab.dirty = false;
      activeTab.savedAt = formatTimeOnly();
      lastSavedContent = code;
      setDirty(false, activeTab.savedAt);
      renderTabs();
    } else {
      lastSavedContent = code;
      setDirty(false, formatTimeOnly());
    }
  }
}

// Detiene el proceso remoto. El estado final real llega por el mensaje exit;
// acá solo se muestra que la interrupción fue solicitada.
function stopExecution() {
  if (!isRunning) return;
  sendWs({ action: "stop" });
  setTerminalState("stopped", "⏹ Deteniendo...");
  term.writeln("\r\n\x1b[31;1m[Interrupción solicitada por el usuario]\x1b[0m");
}

btnRun.addEventListener("click", () => executeCode(false));
btnOptRunDraft.addEventListener("click", () => executeCode(false));
btnOptRunSaved.addEventListener("click", () => executeCode(true));
btnStop.addEventListener("click", stopExecution);

// Controles manuales de terminal: limpiar pantalla (solo visual, no toca el
// proceso) y enviar interrupción (equivalente a Ctrl+C en el PTY remoto).
btnClearTerm.addEventListener("click", () => {
  if (term) term.clear();
  setTerminalState("idle", "Lista");
});
btnCtrlC.addEventListener("click", () => {
  if (!isRunning || !socket || socket.readyState !== WebSocket.OPEN) return;
  sendWs({ action: "interrupt" });
  setTerminalState("stopped", "⏹ Deteniendo...");
  term.writeln("\r\n\x1b[31;1m[Interrupción solicitada por el usuario]\x1b[0m");
});

// Inicialización general
// El editor, la terminal y el WebSocket NO se inicializan hasta que el
// servidor confirma la sesión (ver showWorkspace / onAuthSuccess).
// Arranque: aplica preferencias persistidas, carga configuración pública y
// recién entonces intenta recuperar la sesión. Nada de Monaco/xterm/ws se
// inicializa hasta que checkAuth confirme usuario.
window.addEventListener("DOMContentLoaded", async () => {
  updateSyntaxMenu();
  updateFormatMenu();
  applyTheme(currentTheme);
  applyLayout(currentLayout);
  applySidebar(sidebarVisible);
  setTerminalVisibility(terminalVisible);
  await loadAppConfig();
  checkAuth();
});
