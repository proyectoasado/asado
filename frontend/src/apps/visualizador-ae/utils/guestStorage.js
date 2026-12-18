// Respaldo local en el navegador para sesiones de invitado, indexado por
// código de invitado. Si la sesión efímera se purga y el invitado vuelve a
// entrar con el mismo código en este navegador, se restauran sus archivos.

const PREFIX = 'visualizador_ae_guest_workspaces:';

function keyFor(code) {
  return PREFIX + String(code || '').trim().toUpperCase();
}

export function loadGuestSnapshot(code) {
  if (!code) return [];
  try {
    const raw = localStorage.getItem(keyFor(code));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveGuestSnapshot(code, workspaces) {
  if (!code) return;
  try {
    const clean = (workspaces || []).map((w) => ({
      name: w.name,
      structure_type: w.structure_type,
      config: w.config,
      state: w.state,
      history: w.history
    }));
    localStorage.setItem(keyFor(code), JSON.stringify(clean));
  } catch {
    // localStorage lleno o bloqueado: la app sigue funcionando igual.
  }
}
