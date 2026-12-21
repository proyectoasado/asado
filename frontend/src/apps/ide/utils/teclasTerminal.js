// Filtro de teclas para xterm (attachCustomKeyEventHandler): devolver false
// hace que xterm ignore el evento y deje actuar al navegador.
//
// Con teclas muertas (´ + a = á), Firefox en Linux informa la segunda tecla
// como una "a" común mientras la composición sigue abierta. xterm enviaba esa
// tecla y además el resultado de la composición: "máxi" llegaba como "maáxi"
// (o "m´áxi", según el método de entrada). Si hay una composición en curso se
// envía solo su resultado.

const ES_FIREFOX = /Firefox\//.test(globalThis.navigator?.userAgent ?? '');

export function filtrarTeclaTerminal(ev, esFirefox = ES_FIREFOX) {
  if (ev.type !== 'keydown') return true;
  // Firefox resuelve solo la tecla muerta. Si xterm la ve, queda esperando su
  // continuación y pierde la tecla siguiente (por ejemplo, Enter). En Chrome
  // no se filtra: xterm necesita verla para tomar bien la letra acentuada.
  if (ev.key === 'Dead') return !esFirefox;
  // Enter, flechas, Ctrl+C, etc. siguen el camino normal de xterm.
  const esTexto = ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey;
  return !(ev.isComposing && esTexto);
}
