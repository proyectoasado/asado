// Formato común del panel de administración: fechas, roles y nombres
// legibles de las acciones y estados de las bitácoras.

export const ROLE_LABELS = {
  student: 'Estudiante',
  teacher: 'Docente',
  admin: 'Administrador',
  guest: 'Invitado',
  // Administra el panel de una app sin ser admin de asado.
  app_admin: 'Admin de la app',
  system: 'Sistema',
  consola: 'Consola'
};

export function roleLabel(role) {
  return ROLE_LABELS[role] || role || '—';
}

// El backend devuelve "AAAA-MM-DD HH:MM:SS[.ffffff]" en hora del servidor.
// Se muestra tal cual (sin conversión de zona) en formato corto local.
export function formatDate(value) {
  if (!value) return '—';
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!match) return String(value);
  const [, y, m, d, hh, mm, ss] = match;
  return `${d}/${m}/${y} ${hh}:${mm}${ss ? `:${ss}` : ''}`;
}

export function formatDuration(ms) {
  if (ms === null || ms === undefined) return '—';
  if (ms < 1) return '< 1 ms';
  if (ms < 1000) return `${ms} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes} min ${Math.round(seconds % 60)} s`;
}

// Claves de action_logs → texto. Las categorías (antes del punto) se usan
// también como filtro.
export const ACTION_CATEGORIES = [
  { value: 'user', label: 'Usuarios' },
  { value: 'course', label: 'Cursos e inscripciones' },
  { value: 'registration_code', label: 'Códigos de registro' },
  { value: 'guest_code', label: 'Códigos de invitados' },
  { value: 'auth', label: 'Sesión y cuenta' },
  { value: 'guest', label: 'Invitados' },
  { value: 'file', label: 'Archivos' },
  { value: 'folder', label: 'Carpetas' },
  { value: 'teacher', label: 'Docentes' },
  { value: 'block', label: 'Bloqueos' },
  { value: 'access', label: 'Accesos denegados' },
  { value: 'support', label: 'Soporte' },
  { value: 'app_code', label: 'Códigos de acceso a apps' },
  { value: 'app_admin', label: 'Paneles de las apps' }
];

export const ACTION_LABELS = {
  'user.create': 'Creó un usuario',
  'user.update': 'Modificó un usuario',
  'user.reset_password': 'Restableció una contraseña',
  'user.apps': 'Cambió las apps de un usuario',
  'user.app_admin': 'Cambió quién administra una app',
  'app_code.create': 'Creó un código de acceso a una app',
  'app_code.activate': 'Activó un código de acceso a una app',
  'app_code.deactivate': 'Desactivó un código de acceso a una app',
  'app_admin.reset_password': 'Restableció una contraseña desde el panel de una app',
  'app_admin.remove_access': 'Quitó una app a una cuenta desde su panel',
  'course.create': 'Creó un curso',
  'course.teacher_add': 'Asoció un docente a un curso',
  'course.teacher_remove': 'Quitó un docente de un curso',
  'course.student_add': 'Inscribió un estudiante',
  'course.student_remove': 'Quitó un estudiante de un curso',
  'course.csv_enroll': 'Carga masiva CSV',
  'course.update': 'Editó un curso',
  'course.archive': 'Archivó un curso',
  'course.unarchive': 'Desarchivó un curso',
  'course_code.create': 'Creó un código de curso',
  'course_code.activate': 'Activó un código de curso',
  'course_code.deactivate': 'Desactivó un código de curso',
  'course_code.redeem': 'Se sumó a un curso con código',
  'registration_code.create': 'Creó un código de registro',
  'registration_code.activate': 'Activó un código de registro',
  'registration_code.deactivate': 'Desactivó un código de registro',
  'guest_code.create': 'Creó un código de invitados',
  'guest_code.delete': 'Revocó un código de invitados',
  'auth.register': 'Se registró con código',
  'auth.logout': 'Cerró sesión',
  'auth.change_password': 'Cambió su contraseña',
  'auth.verify_email': 'Confirmó su email',
  'auth.resend_verification': 'Pidió otro enlace de confirmación',
  'auth.forgot_password': 'Pidió restablecer su contraseña',
  'auth.password_reset': 'Restableció su contraseña por mail',
  'block.create': 'Bloqueó un acceso',
  'block.revoke': 'Levantó un bloqueo',
  'access.denied': 'Acceso denegado por bloqueo',
  'support.create': 'Envió una consulta de soporte',
  'support.reply': 'Respondió un ticket',
  'support.resolve': 'Marcó un ticket como resuelto',
  'support.reopen': 'Reabrió un ticket',
  'guest.login': 'Ingresó como invitado',
  'guest.logout': 'Invitado cerró sesión',
  'guest.expired': 'Sesión de invitado vencida',
  'file.create': 'Creó un archivo',
  'folder.create': 'Creó una carpeta',
  'file.rename': 'Renombró',
  'file.move': 'Movió',
  'file.delete': 'Eliminó',
  'file.share': 'Compartió con docentes',
  'file.unshare': 'Dejó de compartir',
  'file.restore_templates': 'Restauró las plantillas',
  'teacher.view_shared': 'Abrió un archivo compartido',
  'teacher.run_shared': 'Ejecutó un archivo compartido',
  'teacher.reset_password': 'Cambió la clave de un alumno'
};

export function actionLabel(action) {
  return ACTION_LABELS[action] || action;
}

export const COMPILER_STATUS = {
  ok: { label: 'Compiló', cls: 'status-ok' },
  error: { label: 'Error de compilación', cls: 'status-error' },
  timeout: { label: 'Compilación excedida', cls: 'status-warn' },
  failed: { label: 'Falla del servidor', cls: 'status-error' },
  aborted: { label: 'Cortada al compilar', cls: 'status-muted' },
  compiling: { label: 'Compilando…', cls: 'status-muted' }
};

// Resultado de la ejecución (cuando compiló).
export function runResult(item) {
  if (item.compiler_status !== 'ok') return { label: '—', cls: 'status-muted' };
  switch (item.end_reason) {
    case null:
    case undefined:
    case '':
      return { label: 'En curso', cls: 'status-muted' };
    case 'finished':
      if (item.exit_code === 0) return { label: 'Finalizó (0)', cls: 'status-ok' };
      if (item.exit_code < 0) return { label: `Señal ${-item.exit_code}`, cls: 'status-error' };
      return { label: `Código ${item.exit_code}`, cls: 'status-warn' };
    case 'stopped_by_user':
      return { label: 'Detenido', cls: 'status-muted' };
    case 'timeout':
      return { label: 'Tiempo excedido', cls: 'status-warn' };
    case 'output_limit':
      return { label: 'Salida excesiva', cls: 'status-warn' };
    case 'disconnected':
      return { label: 'Desconectado', cls: 'status-muted' };
    case 'restarted':
      return { label: 'Reemplazado', cls: 'status-muted' };
    case 'unauthorized':
      return { label: 'Sesión cerrada', cls: 'status-muted' };
    default:
      return { label: item.end_reason, cls: 'status-muted' };
  }
}
