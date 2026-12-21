import { defineStore } from 'pinia';
import { ref, watch } from 'vue';

// Preferencias locales del IDE. Se espejan en localStorage con las mismas
// claves que usaba el frontend anterior para que la configuración del usuario
// sobreviva a la migración.
const KEYS = {
  theme: 'c23_theme',
  layout: 'c23_layout',
  terminalVisible: 'c23_terminal_visible',
  syntaxCheck: 'c23_syntax_check',
  autoSave: 'c23_autosave',
  formatStyle: 'c23_format_style',
  sidebarVisible: 'c23_sidebar_visible',
  panelSizes: 'c23_panel_sizes'
};

// Tamaños (px) de los paneles del IDE. null: el tamaño original.
const DEFAULT_PANEL_SIZES = { sidebar: null, terminalWidth: null, terminalHeight: null };

function readPanelSizes() {
  try {
    const data = JSON.parse(readString(KEYS.panelSizes, 'null'));
    const sizes = { ...DEFAULT_PANEL_SIZES };
    for (const key of Object.keys(sizes)) {
      if (Number.isFinite(data?.[key]) && data[key] > 0) sizes[key] = Math.round(data[key]);
    }
    return sizes;
  } catch {
    return { ...DEFAULT_PANEL_SIZES };
  }
}

function readString(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value;
  } catch {
    return fallback;
  }
}

function readBool(key, fallback) {
  const value = readString(key, null);
  return value === null ? fallback : value !== 'false';
}

function write(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // localStorage puede estar bloqueado (modo privado): la preferencia
    // funciona igual durante la sesión, solo no se persiste.
  }
}

export const usePreferencesStore = defineStore('preferences', () => {
  // Tema claro por defecto; el oscuro se elige desde el menú de usuario.
  const theme = ref(readString(KEYS.theme, 'light') === 'dark' ? 'dark' : 'light');
  // 'right' | 'bottom'. En localStorage se guarda como vertical/horizontal
  // para mantener compatibilidad con el frontend anterior. Terminal abajo por
  // defecto; quien ya eligió una posición la conserva.
  const terminalLayout = ref(readString(KEYS.layout, 'horizontal') === 'vertical' ? 'right' : 'bottom');
  const terminalVisible = ref(readBool(KEYS.terminalVisible, true));
  const syntaxCheckEnabled = ref(readBool(KEYS.syntaxCheck, true));
  const autoSave = ref(readBool(KEYS.autoSave, true));
  const formatStyle = ref(readString(KEYS.formatStyle, 'kr') === 'allman' ? 'allman' : 'kr');
  const sidebarVisible = ref(readBool(KEYS.sidebarVisible, true));
  const panelSizes = ref(readPanelSizes());

  function applyTheme() {
    if (typeof document === 'undefined') return;
    document.body.classList.toggle('light-theme', theme.value === 'light');
    document.body.classList.toggle('dark-theme', theme.value === 'dark');
  }

  // Aplica el tema guardado apenas se crea el store (main.js lo instancia
  // antes de montar la app para evitar el parpadeo de tema).
  applyTheme();

  watch(theme, () => {
    applyTheme();
    write(KEYS.theme, theme.value);
  });
  watch(terminalLayout, (value) => {
    write(KEYS.layout, value === 'bottom' ? 'horizontal' : 'vertical');
  });
  watch(terminalVisible, (value) => {
    write(KEYS.terminalVisible, value ? 'true' : 'false');
  });
  watch(syntaxCheckEnabled, (value) => {
    write(KEYS.syntaxCheck, value ? 'true' : 'false');
  });
  watch(autoSave, (value) => {
    write(KEYS.autoSave, value ? 'true' : 'false');
  });
  watch(formatStyle, (value) => {
    write(KEYS.formatStyle, value);
  });
  watch(sidebarVisible, (value) => {
    write(KEYS.sidebarVisible, value ? 'true' : 'false');
  });
  watch(panelSizes, (value) => {
    write(KEYS.panelSizes, JSON.stringify(value));
  }, { deep: true });

  function toggleTheme() {
    theme.value = theme.value === 'dark' ? 'light' : 'dark';
  }

  function toggleTerminalLayout() {
    terminalLayout.value = terminalLayout.value === 'right' ? 'bottom' : 'right';
  }

  function toggleTerminalVisibility() {
    terminalVisible.value = !terminalVisible.value;
  }

  function toggleSidebar() {
    sidebarVisible.value = !sidebarVisible.value;
  }

  function toggleSyntaxCheck() {
    syntaxCheckEnabled.value = !syntaxCheckEnabled.value;
  }

  function toggleFormatStyle() {
    formatStyle.value = formatStyle.value === 'kr' ? 'allman' : 'kr';
  }

  return {
    theme,
    terminalLayout,
    terminalVisible,
    syntaxCheckEnabled,
    autoSave,
    formatStyle,
    sidebarVisible,
    panelSizes,
    applyTheme,
    toggleTheme,
    toggleTerminalLayout,
    toggleTerminalVisibility,
    toggleSidebar,
    toggleSyntaxCheck,
    toggleFormatStyle
  };
});
