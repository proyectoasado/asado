// Versión visible en la interfaz. La del frontend se fija al compilar
// (package.json); la de la API llega en /api/config. Si difieren (por ejemplo,
// frontend actualizado y API vieja) se muestran las dos.
/* global __APP_VERSION__ */
export const FRONTEND_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';

export function versionLabel(apiVersion) {
  if (!apiVersion || apiVersion === FRONTEND_VERSION) return `v${FRONTEND_VERSION}`;
  return `v${FRONTEND_VERSION} (API v${apiVersion})`;
}
