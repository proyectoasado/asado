import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath, URL } from 'node:url';
import { readFileSync } from 'node:fs';
import paginas from './build/paginas.js';

// Versión del frontend (package.json), visible en la interfaz.
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8'));

// Control de minificación y devtools mediante variable de entorno
const isMinify = process.env.VITE_MINIFY !== 'false';

export default defineConfig({
  plugins: [vue({
    // <altcha-widget> es un custom element (widget del captcha ALTCHA).
    template: { compilerOptions: { isCustomElement: (tag) => tag === 'altcha-widget' } }
  }), paginas()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  define: {
    __APP_VERSION__: JSON.stringify(version),
    // Si la minificación está desactivada, habilitar Vue DevTools
    __VUE_PROD_DEVTOOLS__: !isMinify
  },
  build: {
    outDir: 'dist',
    minify: isMinify ? 'esbuild' : false,
    sourcemap: !isMinify,
    rollupOptions: {
      output: {
        manualChunks: {
          'monaco-editor': ['monaco-editor'],
          'xterm': ['@xterm/xterm', '@xterm/addon-fit']
        }
      }
    }
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true
      },
      '/ws': {
        target: 'ws://localhost:8080',
        ws: true,
        changeOrigin: true
      }
    }
  }
});
