// Condiciones de las contraseñas, iguales a las que valida la API
// (validate_password_strength en api/backend/security.py). Acá solo guían al
// usuario mientras escribe: la validación que vale es la del servidor, que
// además rechaza las contraseñas demasiado comunes.

const LETTER = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/;
const NON_LETTER = /[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/;

// Lista de condiciones con su estado. `policy` es config.password_policy de
// GET /api/config; username y email, los datos de la cuenta (pueden faltar).
export function passwordChecks(password, { policy = {}, username = '', email = '' } = {}) {
  const value = password || '';
  const min = policy.min_length || 8;
  const max = policy.max_length || 128;
  const lowered = value.toLowerCase();
  const user = (username || '').trim().toLowerCase();
  const localPart = (email || '').split('@', 1)[0].trim().toLowerCase();

  const checks = [
    { id: 'length', label: `Al menos ${min} caracteres`, ok: value.length >= min && value.length <= max },
    { id: 'letter', label: 'Al menos una letra', ok: LETTER.test(value) },
    { id: 'other', label: 'Al menos un número o símbolo', ok: NON_LETTER.test(value) },
    { id: 'spaces', label: 'Sin espacios al principio ni al final', ok: value.length > 0 && value.trim() === value }
  ];
  if (user.length >= 3 || localPart.length >= 3) {
    checks.push({
      id: 'personal',
      label: 'Sin el nombre de usuario ni el correo',
      ok: value.length > 0
        && !(user.length >= 3 && lowered.includes(user))
        && !(localPart.length >= 3 && lowered.includes(localPart))
    });
  }
  // Solo aparece cuando falla: "aaaa1111" cumple el resto pero es trivial.
  if (value.length > 0 && new Set(value).size < 4) {
    checks.push({ id: 'variety', label: 'Menos caracteres repetidos', ok: false });
  }
  if (value.length > max) {
    checks.push({ id: 'max', label: `Como máximo ${max} caracteres`, ok: false });
  }
  return checks;
}

export function passwordIsValid(password, options) {
  return passwordChecks(password, options).every(check => check.ok);
}

// Fortaleza aproximada de 0 (muy débil) a 4 (muy buena), con la misma
// estimación que password_strength_score de la API: largo por log2 del
// alfabeto posible. Es orientativa (no detecta "Password1!").
export function passwordStrength(password) {
  const value = password || '';
  if (!value) return 0;
  let pool = 0;
  if (/[a-z]/.test(value)) pool += 26;
  if (/[A-Z]/.test(value)) pool += 26;
  if (/[0-9]/.test(value)) pool += 10;
  if (/[^A-Za-z0-9]/.test(value)) pool += 33;
  const entropy = value.length * Math.log2(pool || 1);
  if (entropy < 28) return 0;
  if (entropy < 36) return 1;
  if (entropy < 60) return 2;
  if (entropy < 80) return 3;
  return 4;
}

export const STRENGTH_LABELS = ['Muy débil', 'Débil', 'Aceptable', 'Buena', 'Muy buena'];
