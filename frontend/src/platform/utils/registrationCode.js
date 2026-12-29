// Mail para pedir un código de registro (REGISTRATION_CONTACT_EMAIL). Pregunta
// también por las aplicaciones: el código de registro crea la cuenta, pero cada
// aplicación se habilita con el suyo.
const SUBJECT = 'Solicitud de código de registro';
const BODY = 'Hola, quiero pedir un código de registro para asado.\r\n\r\nAplicaciones que quiero usar: ';

export const codeRequestLink = email =>
  `mailto:${email}?subject=${encodeURIComponent(SUBJECT)}&body=${encodeURIComponent(BODY)}`;
