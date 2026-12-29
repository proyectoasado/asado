import { createRouter, createWebHistory } from 'vue-router';
import HomeView from '@/platform/views/HomeView.vue';
import IdeView from '@/apps/ide/views/IdeView.vue';
import IdeAdminView from '@/apps/ide/views/IdeAdminView.vue';
import AdminView from '@/platform/views/AdminView.vue';
import ReleasesView from '@/platform/views/ReleasesView.vue';
import SupportView from '@/platform/views/SupportView.vue';
import CoursesView from '@/platform/views/CoursesView.vue';
import EmailLinkView from '@/platform/views/EmailLinkView.vue';
import { useAuthStore } from '@/shared/stores/auth';
import { APP_PAGES, SITE } from '@/platform/data/apps';

// Sin sesión, el título es el de la presentación pública (el que ven los
// buscadores); con sesión, el nombre corto.
const appTitle = id => auth => (auth.isLoggedIn ? APP_PAGES[id].name : APP_PAGES[id].title);

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      // Plataforma asado: presentación e ingreso, o el lanzador de apps.
      path: '/',
      name: 'inicio',
      component: HomeView,
      // El título depende de si hay sesión (ver App.vue).
      meta: { guestTo: '/ide-c23', title: auth => (auth.isLoggedIn ? 'asado' : SITE.title) }
    },
    {
      // App IDE Online C23 (también la entrada de los invitados).
      path: '/ide-c23',
      name: 'ide',
      component: IdeView,
      meta: { app: 'ide', title: appTitle('ide') }
    },
    {
      // App Pampero SQL (laboratorio de consultas; también admite invitados).
      path: '/pampero-sql',
      name: 'pampero-sql',
      component: () => import('@/apps/pampero-sql/views/PamperoSqlView.vue'),
      meta: { app: 'pampero-sql', title: appTitle('pampero-sql') }
    },
    {
      // App Visualizador Algoritmos y Estructuras (también admite invitados).
      path: '/visualizador-ae',
      name: 'visualizador-ae',
      component: () => import('@/apps/visualizador-ae/views/VisualizerView.vue'),
      meta: { app: 'visualizador-ae', title: appTitle('visualizador-ae') }
    },
    {
      // Panel de Pampero SQL: admins de asado, admins de la app y docentes.
      path: '/pampero-sql/admin',
      name: 'pampero-sql-admin',
      component: () => import('@/apps/pampero-sql/views/PamperoAdminView.vue'),
      meta: { panelApp: 'pampero-sql', title: 'Administración · Pampero SQL' }
    },
    {
      path: '/ide-c23/admin',
      name: 'ide-admin',
      component: IdeAdminView,
      meta: { requiresAdmin: true, title: 'Administración · IDE Online C23' }
    },
    {
      // Administración de la plataforma asado.
      path: '/admin',
      name: 'admin',
      component: AdminView,
      meta: { requiresAdmin: true, title: 'Administración · asado' }
    },
    {
      // Pública: historial de versiones y características.
      path: '/novedades',
      name: 'novedades',
      component: ReleasesView,
      meta: { title: 'Novedades · asado' }
    },
    {
      // Pública: formulario de soporte (también para quien quedó bloqueado).
      path: '/soporte',
      name: 'soporte',
      component: SupportView,
      meta: { title: 'Soporte' }
    },
    {
      // Cursos de la cuenta (docentes y estudiantes) y sumarse con un código.
      path: '/cursos',
      name: 'cursos',
      component: CoursesView,
      meta: { guestTo: '/ide-c23', title: 'Mis cursos · asado' }
    },
    {
      // Enlaces enviados por mail.
      path: '/verificar',
      name: 'verificar',
      component: EmailLinkView,
      props: { mode: 'verify' },
      meta: { title: 'Verificar correo · asado' }
    },
    {
      path: '/restablecer',
      name: 'restablecer',
      component: EmailLinkView,
      props: { mode: 'reset' },
      meta: { title: 'Restablecer contraseña · asado' }
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/'
    }
  ]
});

router.beforeEach(async (to, from, next) => {
  const authStore = useAuthStore();
  
  if (authStore.isLoading) {
    await authStore.checkAuth();
  }

  if (to.meta.requiresAdmin && !authStore.isAdmin) {
    return next('/');
  }
  // Panel de una app: lo decide el catálogo (admin_path solo llega a quien
  // puede entrar); el servidor vuelve a controlar cada pedido.
  if (to.meta.panelApp && !authStore.panelApps.some(app => app.id === to.meta.panelApp)) {
    return next('/');
  }
  // Los invitados no tienen cuenta de la plataforma: su lugar es el IDE.
  // ... y a ninguna otra app que la de su código.
  if (authStore.isGuest && (to.meta.guestTo || (to.meta.app && to.meta.app !== authStore.guestApp))) {
    return next(authStore.guestHome);
  }

  next();
});

export default router;
