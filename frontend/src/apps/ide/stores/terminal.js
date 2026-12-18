import { defineStore } from 'pinia';
import { ref, watch } from 'vue';
import { useAuthStore } from '@/shared/stores/auth';
import { useGuestStore } from '@/apps/ide/stores/guest';
import { useSystemStore } from '@/shared/stores/system';

export const useTerminalStore = defineStore('terminal', () => {
  const ws = ref(null);
  const isConnected = ref(false);
  const status = ref('idle'); // idle | compiling | running
  const statusText = ref('Listo');
  const runningFile = ref('');
  const errorsCount = ref(0);
  const warningsCount = ref(0);
  // Tamaño actual de xterm. Se envía en el "run" para que el PTY nazca con
  // las dimensiones reales de la terminal (si no, arranca en 80x24).
  const terminalCols = ref(80);
  const terminalRows = ref(24);

  // Callbacks para entregar datos a xterm
  let onDataCallback = null;
  let onClearCallback = null;
  // Mensajes enviados mientras el socket todavía está conectando; se
  // despachan en onopen (si no, el primer "run" se perdía en silencio).
  let pendingMessages = [];

  const authStore = useAuthStore();
  const guestStore = useGuestStore();

  function setOnData(cb) {
    onDataCallback = cb;
  }

  function setOnClear(cb) {
    onClearCallback = cb;
  }

  function write(text) {
    if (onDataCallback && text) onDataCallback(text);
  }

  // Mensajes del IDE con color, como en el frontend anterior: así el final de
  // cada corrida queda escrito en la propia terminal y no solo en el badge.
  const ANSI = {
    red: '\x1b[31;1m',
    green: '\x1b[32;1m',
    yellow: '\x1b[33;1m',
    cyan: '\x1b[36m',
    reset: '\x1b[0m'
  };

  function writeLine(text, color = '') {
    write(`${color}${text}${color ? ANSI.reset : ''}\r\n`);
  }

  // Colorea la salida de gcc línea por línea según el tipo de diagnóstico.
  function writeGccOutput(text) {
    if (!text) return;
    for (const line of String(text).replace(/\r?\n$/, '').split(/\r?\n/)) {
      if (/\berror:/.test(line)) writeLine(line, ANSI.red);
      else if (/\bwarning:/.test(line)) writeLine(line, ANSI.yellow);
      else if (/\bnote:/.test(line)) writeLine(line, ANSI.cyan);
      else writeLine(line);
    }
  }

  function connect() {
    if (ws.value && (ws.value.readyState === WebSocket.OPEN || ws.value.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;

    ws.value = new WebSocket(wsUrl);

    ws.value.onopen = () => {
      isConnected.value = true;
      const queued = pendingMessages;
      pendingMessages = [];
      for (const payload of queued) {
        ws.value.send(payload);
      }
    };

    ws.value.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        handleMessage(msg);
      } catch {
        // Texto plano directo desde PTY
        if (onDataCallback) {
          onDataCallback(event.data);
        }
      }
    };

    ws.value.onclose = (event) => {
      isConnected.value = false;
      pendingMessages = [];
      if (status.value === 'running' || status.value === 'compiling') {
        status.value = 'idle';
        statusText.value = 'Desconectado';
      }
      // Si fue expulsado por expiración o token inválido (4401)
      if (event.code === 4401) {
        authStore.logout();
      }
      // Demasiadas terminales abiertas por el mismo usuario.
      if (event.code === 4429) {
        writeLine('[Tenés demasiadas pestañas del IDE abiertas. Cerrá alguna y volvé a ejecutar.]', ANSI.yellow);
      }
    };

    ws.value.onerror = (err) => {
      console.warn('[ws] Error en WebSocket:', err);
    };
  }

  function handleMessage(msg) {
    switch (msg.type) {
      case 'connected':
        statusText.value = msg.message || 'Conectado';
        break;

      case 'status':
        status.value = msg.status;
        statusText.value = msg.message || '';
        if (msg.status === 'idle') {
          runningFile.value = '';
        }
        break;

      // El backend envía la salida del PTY como "stdout" (no "output").
      case 'output':
      case 'stdout':
        if (onDataCallback && msg.data) {
          onDataCallback(msg.data);
        }
        break;

      case 'compile_success': {
        errorsCount.value = 0;
        const warnCount = msg.warning_count ?? 0;
        warningsCount.value = warnCount;
        if (warnCount > 0) {
          statusText.value = `Compilado (${warnCount} adv.)`;
          writeLine(`\r\n✓ Compilación exitosa con ${warnCount} advertencia(s):`, ANSI.yellow);
          writeGccOutput(msg.warnings);
          write('\r\n');
        } else {
          statusText.value = 'Compilado';
          writeLine('\r\n✓ Compilación exitosa (0 errores, 0 advertencias)\r\n', ANSI.green);
        }
        break;
      }

      case 'compile_error': {
        status.value = 'idle';
        const errCount = msg.error_count ?? 1;
        const warnCount = msg.warning_count ?? 0;
        statusText.value = 'Error de compilación';
        errorsCount.value = errCount;
        warningsCount.value = warnCount;
        runningFile.value = '';
        writeLine(`\r\n✗ FALLÓ LA COMPILACIÓN: ${errCount} error(es), ${warnCount} advertencia(s)`, ANSI.red);
        writeGccOutput(msg.output || 'Error de compilación.');
        // El separador se ajusta al ancho real para no partirse en dos líneas.
        writeLine('='.repeat(Math.min(60, Math.max(10, terminalCols.value - 1))), ANSI.red);
        break;
      }

      case 'error':
        status.value = 'idle';
        statusText.value = msg.message || 'Error';
        runningFile.value = '';
        writeLine(`\r\n[Error] ${msg.message || 'Error'}`, ANSI.red);
        break;

      case 'exit': {
        status.value = 'idle';
        const code = msg.code ?? 0;
        if (msg.reason === 'stopped_by_user') {
          statusText.value = 'Detenido';
          writeLine('\r\n[Programa detenido por el usuario]', ANSI.yellow);
        } else if (msg.reason === 'timeout') {
          statusText.value = 'Tiempo excedido';
          writeLine('\r\n[Tiempo de ejecución excedido]', ANSI.yellow);
        } else if (code === 0) {
          statusText.value = 'Finalizado (código 0)';
          writeLine('\r\n[Programa finalizado con éxito (código 0)]', ANSI.green);
        } else {
          statusText.value = `Finalizado (código ${code})`;
          writeLine(`\r\n[Programa finalizado con código ${code}]`, ANSI.red);
        }
        runningFile.value = '';
        break;
      }

      case 'stats':
        errorsCount.value = msg.errors ?? 0;
        warningsCount.value = msg.warnings ?? 0;
        break;

      case 'overloaded':
        // No es un error del programa: se libera la ejecución y se avisa.
        status.value = 'idle';
        statusText.value = 'Sistema sobrecargado';
        runningFile.value = '';
        writeLine(`[${msg.message}]`, ANSI.yellow);
        useSystemStore().show('overloaded', msg.message);
        break;

      case 'guest_quota':
        // Notificación de cuota de invitado actualizada
        if (authStore.isGuest && msg.remaining_executions !== undefined) {
          guestStore.remainingExecutions = msg.remaining_executions;
        }
        break;
    }
  }

  function send(data, { queue = false } = {}) {
    const payload = typeof data === 'string' ? data : JSON.stringify(data);
    if (ws.value && ws.value.readyState === WebSocket.OPEN) {
      ws.value.send(payload);
    } else if (queue && ws.value && ws.value.readyState === WebSocket.CONNECTING) {
      pendingMessages.push(payload);
    }
  }

  function sendInput(text) {
    // Como en el frontend anterior: sin un programa corriendo las teclas no
    // van a ningún lado, así no se acumula entrada para la próxima ejecución.
    if (status.value !== 'running') return;
    send({ type: 'input', data: text });
  }

  function resize(cols, rows) {
    if (cols) terminalCols.value = cols;
    if (rows) terminalRows.value = rows;
    send({ type: 'resize', cols, rows });
  }

  function run(filePath, code = '', isDraft = false, dirtyBuffers = {}, options = {}) {
    const {
      autoSave = true,
      useSavedVersion = false,
      sharedStudentId = null,
      sharedStudentName = ''
    } = options;

    if (!isConnected.value) {
      connect();
    }

    // Verificar cuota de invitado
    if (authStore.isGuest) {
      if (guestStore.remainingExecutions <= 0) {
        alert(`Alcanzaste el límite de ${guestStore.maxExecutions} ejecuciones de tu sesión de invitado.`);
        return;
      }
    }

    status.value = 'compiling';
    statusText.value = 'Compilando...';
    runningFile.value = filePath;

    // La terminal se limpia en cada ejecución para que la salida corresponda
    // inequívocamente a esta corrida.
    if (onClearCallback) onClearCallback();
    const versionLabel = sharedStudentId !== null
      ? 'archivo compartido '
      : (useSavedVersion ? 'versión guardada de ' : (isDraft ? 'borrador actual de ' : ''));
    const owner = sharedStudentName ? ` de ${sharedStudentName}` : '';
    writeLine(`[Compilando ${versionLabel}${filePath}${owner} con C23...]`, ANSI.cyan);
    errorsCount.value = 0;
    warningsCount.value = 0;

    send({
      type: 'run',
      // El backend compila "code" para el archivo activo; si falta, guarda y
      // compila una cadena vacía y el enlace falla con "undefined reference
      // to main".
      code,
      file: filePath,
      active_file: filePath,
      cols: terminalCols.value,
      rows: terminalRows.value,
      is_draft: isDraft,
      use_saved_version: useSavedVersion,
      auto_save: autoSave,
      dirty_buffers: dirtyBuffers,
      shared_student_id: sharedStudentId ?? undefined,
      device_id: authStore.isGuest ? guestStore.deviceId : undefined
    }, { queue: true });

  }

  function stop() {
    // "stop" hace que el backend limpie la ejecución (SIGTERM al grupo y,
    // si no muere, SIGKILL). "kill"/"interrupt" es sólo un Ctrl+C (SIGINT)
    // que un programa puede ignorar y que no corta una compilación en curso.
    if (status.value === 'idle' && !runningFile.value) return;
    statusText.value = 'Deteniendo...';
    // Si el socket todavía está conectando, el pedido se encola para que no
    // se pierda (por ejemplo, Ejecutar y Detener muy seguidos).
    send({ action: 'stop' }, { queue: true });
  }

  function interrupt() {
    // Ctrl+C real: SIGINT al grupo del proceso. Es más suave que "stop" y
    // permite que el programa haga su propia limpieza (o lo ignore, por eso
    // el botón Detener del encabezado usa "stop").
    if (status.value === 'idle' && !runningFile.value) return;
    statusText.value = 'Deteniendo...';
    send({ action: 'interrupt' }, { queue: true });
  }

  function disconnect() {
    pendingMessages = [];
    if (ws.value) {
      ws.value.close();
      ws.value = null;
    }
    isConnected.value = false;
    status.value = 'idle';
    statusText.value = 'Listo';
    runningFile.value = '';
  }

  // Un WebSocket abierto queda autenticado con la sesión con la que se abrió:
  // si siguiera abierto después de salir, el primer mensaje de la cuenta
  // nueva recibiría un 4401 y cerraría su sesión.
  function reset() {
    disconnect();
  }

  // Al salir o al entrar con otra cuenta se descarta lo del usuario anterior,
  // aunque la vista del IDE no esté abierta (por ejemplo, si se sale desde el
  // inicio). Antes lo hacía solo la vista del IDE.
  watch(() => authStore.accountKey, (key, prev) => {
    if (prev && key !== prev) reset();
  });

  return {
    isConnected,
    status,
    statusText,
    runningFile,
    errorsCount,
    warningsCount,
    connect,
    disconnect,
    sendInput,
    resize,
    run,
    stop,
    interrupt,
    setOnData,
    setOnClear
  };
});
