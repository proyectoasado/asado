import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from '@/App.vue';
import router from '@/router';
import { usePreferencesStore } from '@/shared/stores/preferences';

// Estilos de xterm y estilos de la aplicación
import '@xterm/xterm/css/xterm.css';
import '@/assets/style.css';

const app = createApp(App);
const pinia = createPinia();

app.use(pinia);

// Instanciar el store antes del montaje aplica el tema guardado (body) sin
// parpadeo; el resto de las preferencias se leen al crear cada componente.
usePreferencesStore(pinia);

app.use(router);

app.mount('#app');
