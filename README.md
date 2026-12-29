<p align="center"><img src="frontend/src/assets/brand/asado-logo-light.png" alt="asado — Ambiente de Software para Aprender a Desarrollar Online" width="360"></p>

# asado

**asado** (Ambiente de Software para Aprender a Desarrollar Online) es una plataforma de software libre para que las instituciones educativas acompañen el aprendizaje en sus carreras de tecnología —en particular de ciencias de la computación—: estudiantes y docentes tienen todo listo en el navegador, desde cualquier dispositivo, sin instalar nada ni configurar las PC del aula.

Con **una sola cuenta** se accede a sus aplicaciones:

- **IDE Online C23**: escribir, organizar, compilar y ejecutar programas en **C23**, con la librería `utilidades.h` preinstalada, terminal interactiva y ejecución aislada.
- **Pampero SQL**: laboratorio de consultas SQL sobre una base de ejemplo en español, con guías de ejercicios con verificación automática. Basado en Pampero SQL Runner, de Jorge Insfran.
- **Visualizador Algoritmos y Estructuras**: listas enlazadas, árboles binarios de búsqueda y AVL, heap, tablas hash, grafos y algoritmos de ordenamiento animados paso a paso.

La plataforma suma cursos, soporte, acceso de invitados con código y la administración de todo lo anterior.

---

## 🏠 Plataforma

1. **Cuentas y persistencia:**
   * **Cambio de contraseña** desde el menú de usuario, validando la contraseña actual, con indicador visual de fortaleza.
   * Política de contraseñas, bloqueo temporal por intentos fallidos y verificación anti-bots con **ALTCHA**, sin servicios de terceros (Cloudflare Turnstile es opcional; ver [Seguridad](#-seguridad)).
   * Administrador inicial configurable por `.env`. Los usuarios de demostración (`admin`/`admin123`, `docente1`/`docente123`, `alumno1` y `alumno2`/`password123`) solo se crean con `SEED_DEMO_USERS=true` y **nunca deben usarse en producción**.
   * Base de datos **PostgreSQL** (datos persistentes en `datos_docker/postgres`).
   * **Registro con código (opcional):** para crear su cuenta, se puede pedir además un **código de registro** vigente (por ejemplo, uno por cursada). Los códigos se guardan en la tabla `registration_codes` (pueden tener vencimiento y cupo) y se administran con `./gestionar.sh`. Al instalar se crea el código `cursadA_2027*`.

2. **Cursos, Roles y Administración:**
   * Roles de usuario: **estudiante** (por defecto), **docente** y **administrador**.
   * Los **cursos son de la plataforma asado** y agrupan docentes y estudiantes: definen a qué estudiantes acompaña cada docente en las aplicaciones, pero **no habilitan aplicaciones**.
   * Un **administrador** (en `/admin` → Cursos) puede crear cursos (nombre, nombre corto, año y período lectivo), editarlos y archivarlos, asociar uno o más docentes, inscribir estudiantes uno por uno o con un CSV con el formato `email,curso_nombre_corto` (también desde la consola con `./gestionar.sh inscribir-csv`) y crear **códigos de curso**, con cupo y vencimiento (por defecto, el fin del período), para que los estudiantes se sumen solos: el código se ingresa en el mismo campo que los códigos de apps (en el inicio) o en **Mis cursos** (`/cursos`). Un código de curso no puede repetir el texto de uno de app.
   * Un **docente** puede estar asociado a varios cursos y ve el listado de estudiantes de cada uno con la **fecha de su último ingreso**.
   * Un **docente** puede **cambiar la contraseña de un estudiante de sus cursos** (por ejemplo, si la olvidó). Se cierran las sesiones del estudiante y el cambio queda registrado en la tabla `password_reset_audit` (docente, estudiante, curso, IP y fecha), igual que los restablecimientos hechos por un administrador o desde la consola. Se consulta con `./gestionar.sh auditoria-claves [usuario]`.
   * Los **estudiantes** ven en **Mis cursos** sus cursos y sus docentes, y se suman a otros con un código. Un estudiante puede estar en **varios cursos**. "Mis cursos" aparece en los menús solo para quien está en algún curso.
   * Un **curso archivado** queda en solo lectura: sus docentes lo consultan, pero no restablecen contraseñas; no se comparten archivos nuevos con él, no recibe inscripciones y sus códigos dejan de funcionar.

3. **Frontend en Vue 3 + Vite y administración:**
   * Interfaz moderna modularizada con **Vue 3** (Composition API, `<script setup>`, JavaScript), **Pinia** y **Vue Router**.
   * Transiciones animadas suaves (`<Transition>`) y loaders de latencia para feedback visual inmediato.
   * Soporte para **Vue DevTools** y depuración en desarrollo mediante compilación no minificada (`VITE_MINIFY=false`).
   * **Bitácoras:** cada compilación y ejecución (invitados incluidos) queda en `execution_logs` con el código y la salida de GCC; las consultas de las apps con backend propio, en `app_activity_logs`; las acciones de administración, cuenta, archivos y docentes, en `action_logs`. Se consultan con filtros y paginación y se conservan `LOG_RETENTION_DAYS` días (180 por defecto).
   * **Administración de asado (`/admin`):** cuentas y roles, apps de cada usuario, cursos, registro y códigos, acceso a aplicaciones, códigos de invitado, bloqueos, soporte, bitácoras y estado del sistema. Cada app puede sumar su panel (`/ide-c23/admin`, `/pampero-sql/admin`).

4. **Docker en servicios separados:**
   * **frontend** (Nginx sin privilegios con los archivos estáticos y proxy inverso a la API), **api** (Tornado + GCC 14), **db** (PostgreSQL), **redis** (sesiones, Valkey) y los servicios de las apps con backend propio (Pampero SQL, su PostgreSQL de práctica y el Visualizador).
   * Solo el frontend publica un puerto; PostgreSQL y Redis están en una red interna sin salida a internet.
   * Datos persistentes en `datos_docker/` (bind mounts junto al `docker-compose.yml`), fáciles de respaldar y migrar.
   * Instalación guiada (`./start_docker.sh`) y tareas de mantenimiento (`./gestionar.sh`).

---

## 💻 IDE Online C23

1. **Árbol de Archivos y Carpetas Lateral:**
   * Creación de archivos (`.c`, `.h`) y subcarpetas (ej. `tp1/ejercicio1.c`).
   * Creación rápida desde carpetas (`+📄` en hover).
   * Mover elementos con diálogo selector o **Drag & Drop** directo.
   * Renombrado y eliminación interactiva.
   * **Descarga individual o total con marca de tiempo:** Botón para descargar el proyecto completo en ZIP o descargar archivos/carpetas individuales con formato `nombre_YYYY_MM_DD_HHMM.zip` o `.c`.

2. **Control de Autoguardado y Ejecución Flexible:**
   * Checkbox **Autoguardado** (activado por defecto, configurable).
   * Indicador visual de estado (`Guardado ✓` / `● Sin guardar`).
   * Botón manual **💾 Guardar** (y atajo `Ctrl + S`).
   * El botón **Ejecutar** muestra el nombre del archivo activo (y si se ejecutará el borrador).
   * Posibilidad de **ejecutar el borrador actual en pantalla** o **ejecutar la última versión guardada** sin sobreescribir el archivo en disco.

3. **Compilación Modular Inteligente basada en `#include`:**
   * El `Makefile` y la carpeta interna `lib/` no se muestran en el árbol del estudiante.
   * **Dependencias estrictas:** El compilador **solo compila el archivo activo y los módulos `.c` que estén explícitamente incluidos** vía sus archivos de encabezado (`#include "modulo.h"`).
   * Si hay otros archivos `.c` en la misma carpeta no relacionados o con errores, son ignorados y no interfieren.
   * Rutas limpias relativas en la terminal (sin prefijos `/tmp/...`).

4. **Terminal Interactiva (Linux PTY + xterm.js) con Alto Contraste:**
   * Modo oscuro y modo claro con paleta ANSI de alto contraste (> 5:1).
   * Entrada y salida en tiempo real sobre WebSockets con pseudo-terminal (PTY).
   * Encabezado con el archivo asociado y el estado de la compilación o ejecución.
   * Contador de errores y advertencias.
   * Disposición flexible: terminal abajo (por defecto) o a la derecha, alternable con un clic (`◫`).
   * División editor/terminal redimensionable con el mouse, con tamaños mínimos para no ocultar ninguno de los dos paneles.
   * Botones con iconos para **Ctrl+C** (interrumpe el programa en ejecución) y **Limpiar**.

5. **Chequeo de Sintaxis C en Tiempo Real:**
   * Análisis directamente en el navegador con **Tree-sitter** (`web-tree-sitter` + `tree-sitter-c`, licencia MIT), sin enviar el código al servidor en cada cambio.
   * Marcadores de error en el editor y estado del chequeo en el encabezado del panel.
   * Se puede **activar/desactivar desde el menú de usuario**; la preferencia se guarda en el navegador.
   * La compilación con GCC continúa siendo la validación definitiva del código.

6. **Formateo de Código C:**
   * Formateo en el navegador con **clang-format** (`@wasm-fmt/clang-format`), sin enviar el código al servidor.
   * Indentación fija de **4 espacios** (nunca tabulaciones) y ancho de columna ilimitado.
   * Estilos configurables desde el menú de usuario:
     - **Kernighan & Ritchie (K&R):** llave en la misma línea para bloques de control y en línea nueva para funciones.
     - **Allman:** todas las llaves de apertura en línea nueva.
   * No agrega, quita ni modifica llaves en bloques de una sola instrucción.
   * Disponible con el botón **🧹 Formatear**, el atajo **Shift+Alt+F** y la opción **Formatear documento** del menú contextual del editor.

7. **Multiarchivo con Pestañas:**
   * Varias pestañas de edición abiertas a la vez, cada una con su propio buffer, cursor e historial de deshacer.
   * Límite configurable con la variable de entorno **`MAX_OPEN_FILES`** (por defecto `5`). Al intentar abrir un archivo extra se pide cerrar una pestaña.
   * Indicador de cambios sin guardar por pestaña y alerta **Guardar / Descartar / Cancelar** al cerrar una pestaña con cambios (solo con el autoguardado desactivado).
   * Aviso del navegador (`beforeunload`) al recargar o salir si hay pestañas sucias y el autoguardado está apagado.
   * Una sola terminal y una sola ejecución: se ejecuta el archivo activo y no se permite lanzar otro programa mientras haya uno en curso.
   * Al ejecutar, se envían al servidor los buffers sucios de los demás archivos abiertos para que las dependencias `#include` usen el contenido actual.

8. **Archivos Compartidos con Docentes:**
   * Un **estudiante inscripto** puede compartir y descompartir archivos individuales con los docentes de sus cursos desde el botón **📤** del árbol; si está en varios cursos, **elige con cuáles** comparte cada archivo. Los archivos compartidos se marcan con **🔗**.
   * Un **docente con cursos asignados** ve un selector en la barra lateral para alternar entre **📁 Archivos** (su espacio de lectura/escritura) y **👥 Archivos compartidos**.
   * En la vista compartida los archivos se agrupan por **curso** y por **estudiante**.
   * El docente puede **abrir, compilar y ejecutar** los archivos compartidos usando el entorno del estudiante, pero el editor queda en **sólo lectura**: no puede modificarlos ni guardarlos.
   * Al descompartir, eliminar o renombrar un archivo, el acceso del docente se actualiza automáticamente.

9. **Acceso de invitados al IDE:**
   * **Códigos de invitado** de la app, con vencimiento opcional, que se crean en la administración de asado.
   * **Cupo por código y dispositivo:** volver a entrar con el mismo código en el mismo dispositivo no reinicia el cupo.
   * **Sesión Volátil:** temporizador de **4 horas** con cuenta regresiva en el banner superior. Al expirar o cerrar sesión, el usuario efímero y sus archivos se eliminan automáticamente de la base de datos.
   * **Límites de recursos dedicados:** hasta **200 ejecuciones** por sesión, archivos de no más de **1000 líneas** y memoria RAM acotada a **16 MB**.
   * **Autoguardado forzoso:** cada 5 segundos y antes de cada ejecución (sin modo borrador manual).

10. **Guía y ayuda de C23:**
    * Documentación de las funciones estándar más utilizadas (`<stdio.h>`, `<stdlib.h>`, `<string.h>`, `<math.h>`, `<time.h>`, `<ctype.h>`, `<assert.h>` y `"utilidades.h"`), indicando que en C23 `bool`, `true` y `false` son palabras reservadas nativas (sin necesidad de `<stdbool.h>`).

---

## 🗄️ Pampero SQL

Laboratorio de consultas SQL basado en **Pampero SQL Runner**, de Jorge Insfran (licencia MIT).

* Consultas sobre **Pampero**, una base de ejemplo en español (una adaptación de Northwind), en PostgreSQL y de solo lectura.
* Panel lateral con las tablas y sus columnas, y autocompletado de tablas, columnas (también después de un alias) y palabras clave.
* **Ctrl+Enter** ejecuta la consulta o solo la parte seleccionada; los resultados indican la cantidad de filas y el tiempo, y los errores se muestran con una pista para corregirlos.
* **Guías de ejercicios** con verificación automática del resultado.
* Historial de consultas guardado en la cuenta, resultados a la derecha o debajo y tamaño de letra configurable.
* Acceso de invitado con un cupo de consultas por código y dispositivo.
* Panel propio (`/pampero-sql/admin`): registro de consultas y verificaciones (SQL, resultado, cantidad de filas, IP y dispositivo; nunca las filas), usuarios con la app, restablecer contraseñas y códigos de acceso.

## 🧩 Visualizador Algoritmos y Estructuras

* Listas enlazadas sin centinela —simple, doblemente enlazada y circular simple— con datos enteros o de texto corto.
* Árboles binarios de búsqueda (ABB) y AVL, de hasta 63 nodos y sin repetidos: recorridos inorden, preorden, postorden y por niveles, y en el AVL altura, factor de equilibrio y rotaciones. Al eliminar un nodo con dos hijos se elige si lo reemplaza el menor de los mayores o el mayor de los menores.
* Heap como cola de prioridad (min-heap o max-heap, hasta 31 claves enteras), con el árbol casi completo arriba y el arreglo abajo, con índices desde 0: insertar, extraer y buscar el mínimo o el máximo.
* Top-k: las k claves mayores o menores de un arreglo de entrada, con un heap de tamaño k.
* Tablas hash de hasta 30 claves enteras, con encadenamiento (una lista simple por casilla) o direccionamiento abierto con sondeo lineal y lápidas: insertar, buscar y eliminar, con el factor de carga siempre a la vista y redimensión al superar un umbral, con el umbral y el tamaño nuevo editables ([pseudocódigo](docs/ARQUITECTURA_TECNICA.md#apéndice-tablas-hash-del-visualizador)).
* Grafos dirigidos o no dirigidos, con o sin pesos, de hasta 15 vértices que se acomodan arrastrándolos: listas de adyacencia y la matriz como vista alternativa, grado y adyacentes de cada vértice, BFS, DFS, camino con menos aristas y Dijkstra, con los algoritmos animados sobre las listas ([pseudocódigo](docs/ARQUITECTURA_TECNICA.md#apéndice-algoritmos-de-grafos-del-visualizador)).
* Inserción, eliminación, búsqueda y recorrido animados paso a paso, incluido cada cambio de puntero, con velocidades de 0.25x a 2x.
* Ordenamiento por selección, inserción y burbuja, con los índices marcados y contadores de comparaciones e intercambios.
* Visor con zoom, elementos que se destacan con un clic (un clic afuera quita las marcas), descarga del dibujo en PNG o SVG, historial con deshacer y rehacer, y estructuras guardadas en la cuenta (importables y exportables en JSON).
* Acceso de invitado con un cupo de guardados por código y dispositivo.

---

## 🛟 Soporte, bloqueos y notificaciones por mail

* **Formulario público de soporte** en `/soporte` (con captcha y límite por IP): sirve para consultas y para pedir que se revise un bloqueo. El administrador ve los tickets en `/admin` → **Soporte**, responde por mail y los marca como resueltos.
* **Bloqueos** en `/admin` → **Bloqueos** (y desde Usuarios o un ticket): por usuario, por IP o por dispositivo de invitado, con motivo interno y vencimiento opcional. Quien queda bloqueado ve un aviso con el enlace a soporte.
* **Notificaciones por mail (opcionales):** con `SMTP_HOST`, `MAIL_FROM` y `PUBLIC_BASE_URL` configuradas en `.env`, el registro pide confirmar el email, aparece **¿Olvidaste tu contraseña?** y los tickets reciben acuse y respuestas por mail. Sin esa configuración no se intenta enviar nada y todo funciona como antes (el admin responde los tickets desde su propio correo). Variables en `.env.example`.

## 🔒 Seguridad

Para reportar una vulnerabilidad, ver [`SECURITY.md`](SECURITY.md): reporte privado de GitHub o por email, nunca en un issue público.

* **Acceso solo con sesión:** el frontend no carga Monaco, la terminal ni el WebSocket sin una sesión válida, y el backend rechaza toda operación sin sesión (`401`). El WebSocket `/ws` cierra la conexión con el código **`4401`** si el token falta, es inválido o la sesión se cierra mientras está abierto.
* **Sin red para los programas (filtro seccomp):** GCC y cada programa cargan un filtro del kernel que impide abrir conexiones de red, así que ningún programa de estudiante o invitado llega a internet, PostgreSQL, Redis ni a la API. No requiere permisos extra; si el filtro no se puede cargar, no se ejecuta nada. Los programas corren además con prioridad baja (la API siempre responde) y son lo primero que el kernel termina si falta memoria.
* **Capacidad y sobrecarga:** hasta 150 programas vivos a la vez en el IDE, compilaciones en cola (2 por núcleo), pool de la base con espera y aviso "Sistema sobrecargado" cuando se llega a un límite. El panel `/admin` → **Estado del sistema** muestra el uso frente a cada límite. Límites del contenedor configurables en `.env` (`API_CPUS`, `API_MEMORY_LIMIT`); referencia para ~200 usuarios simultáneos: 4 vCPU y 4–8 GB.
* **Código de registro** (si está activado) para crear cuentas. Los códigos inválidos cuentan como intentos fallidos de la IP (bloqueo por fuerza bruta).
* **Invitados acotados:** cada código es de una app, con cupo por código y dispositivo y sesión por tiempo; en el IDE, además, 200 ejecuciones, 1000 líneas por archivo y 16 MB de memoria.
* **Captcha** en el login, el registro, el canje de códigos de invitado y el formulario de soporte: **ALTCHA** por defecto, verificado por la propia API sin servicios de terceros; **Cloudflare Turnstile** es opcional (`CAPTCHA_PROVIDER=turnstile` con `CLOUDFLARE_TURNSTILE_SITE_KEY` y `CLOUDFLARE_TURNSTILE_SECRET_KEY`).
* **Contraseñas:** mínimo `PASSWORD_MIN_LENGTH` caracteres (8 por defecto), combinando letras con números o símbolos, sin contener el usuario o el email y fuera de una lista de contraseñas comunes. Se guardan con PBKDF2-SHA256 (600.000 iteraciones); los hashes anteriores se migran solos en el siguiente ingreso.
* **Bloqueo por fuerza bruta:** más de `AUTH_MAX_FAILED_ATTEMPTS` intentos fallidos (5) para un usuario, o de `AUTH_MAX_FAILED_ATTEMPTS_PER_IP` (30) desde una IP, en `AUTH_LOCKOUT_MINUTES` (15) devuelven `429 Too Many Requests` con el tiempo restante.
* **Sesiones en Redis** (en memoria sin Redis, para desarrollo) con vencimiento absoluto (`SESSION_MAX_AGE_HOURS`, 6 h; invitados 4 h) e inactividad (`SESSION_IDLE_MINUTES`, 120 min); se guarda el SHA-256 del token, no el token. Sobreviven a reinicios de la API, cookie `HttpOnly` + `SameSite=Strict` (y `Secure` con `COOKIE_SECURE=true`). Cambiar o restablecer una contraseña cierra las demás sesiones.
* **Sandbox de ejecución:** rutas validadas (sin `..` ni rutas absolutas), entorno limpio sin secretos del servidor, límites de CPU, memoria, procesos, archivos, tiempo de compilación y ejecución, tamaño de salida y ejecuciones simultáneas. En Docker, GCC y cada programa corren con un **UID sin privilegios propio de cada usuario**, por lo que no pueden leer archivos de otros estudiantes ni los secretos del servidor.
* **WebSocket** limitado al mismo origen (o a `ALLOWED_ORIGINS`), cabeceras de seguridad HTTP y errores internos que no exponen detalles.

### ✅ Checklist para producción

1. Ejecutar `./start_docker.sh`: genera `.env` con contraseñas y `COOKIE_SECRET` aleatorios y pide los datos del administrador. Revisar luego cada valor del `.env`.
2. Mantener `SEED_DEMO_USERS=false` y dejar vacía `INITIAL_ADMIN_PASSWORD` (el admin se crea de forma interactiva).
3. Servir detrás de HTTPS (proxy inverso o Cloudflare delante del puerto del frontend) con `COOKIE_SECURE=true`. Con el proxy en el mismo servidor: `APP_BIND=127.0.0.1` (los puertos de Docker no pasan por `ufw`) y `TRUSTED_PROXIES` para conservar la IP real de cada usuario. Guía completa con Nginx y Let's Encrypt: [`docs/DESPLIEGUE_VPS.md`](docs/DESPLIEGUE_VPS.md).
4. Captcha: ALTCHA viene activo por defecto (sin terceros); Cloudflare Turnstile es opcional (`CAPTCHA_PROVIDER`).
5. Evaluar `ALLOW_REGISTRATION=false` si las cuentas las crea la cátedra.
6. Programar respaldos periódicos con `./gestionar.sh backup-db` (por ejemplo con cron) y copiar `datos_docker/backups/` fuera del servidor.
7. `SOURCE_CODE_URL`: dirección pública del código fuente de la instalación (enlaces al código y a las instrucciones de instalación en el inicio, la barra superior y "Acerca de"). `.env.example` trae la de este repositorio; si modificás asado, poné la de tu repositorio (lo pide la AGPL).
8. `TIMEZONE`: zona horaria de la plataforma (por defecto `America/Argentina/Buenos_Aires`). Las fechas se guardan con zona y se muestran, se filtran por día y vencen en esta zona.
9. `ALLOW_INDEXING`: con `true`, los buscadores y las IA pueden indexar las páginas públicas (inicio, presentación de cada app y novedades); con `false` (por defecto), se les pide que no indexen nada. La instalación lo pregunta la primera vez. Conviene definir también `PUBLIC_BASE_URL` (`https://...`): sin ella no hay `sitemap.xml` ni dirección canónica. Para aplicar un cambio: `./start_docker.sh`.
10. `REGISTRATION_CONTACT_EMAIL` (opcional): email al que se piden los códigos de registro; el inicio sin sesión y el formulario de registro invitan a pedir uno gratis, si el registro está habilitado y exige código. Vacío, solo se ofrece crear la cuenta.

---

## 🧩 Aplicaciones y gateway

La gente crea **una cuenta de asado** y con ella accede a sus apps:

| App | Dirección | Qué es |
|---|---|---|
| Inicio de asado | `/` | Ingreso y registro, o el lanzador de apps si ya ingresaste |
| **IDE Online C23** | `/ide-c23` | Editor, compilador C23 y terminal. También admite **invitados** con un código, sin crear cuenta |
| **Pampero SQL** | `/pampero-sql` | Laboratorio de consultas SQL sobre la base Pampero (PostgreSQL), de Jorge Insfran. También admite **invitados** |
| **Visualizador Algoritmos y Estructuras** | `/visualizador-ae` | Visualización animada paso a paso de estructuras de datos y algoritmos (listas enlazadas sin centinela, árboles ABB y AVL, heap y top-k, tablas hash, grafos con BFS, DFS y Dijkstra, ordenamiento por selección, inserción y burbuja, persistencia de sesiones). También admite **invitados** |
| **Soporte** | `/soporte` | Tus consultas y sus respuestas; sin sesión, el formulario público |

- **Ninguna app nace habilitada**, tampoco el IDE Online C23: una cuenta nueva solo tiene Soporte,
  que para estudiantes y docentes es una función general de la plataforma (menú superior), no una
  app del inicio. Una app se habilita de dos maneras:
  - con un **código de acceso** de la app —por ejemplo, uno por materia— que la persona ingresa en
    el inicio o al abrir la app. Se crean en "Acceso a aplicaciones"; cada app puede tener varios,
    permanentes o con vencimiento y con límite de usos opcional;
  - por un **administrador**, al crear la cuenta (casillas de apps del alta) o después, desde
    "Usuarios, roles y apps", donde también puede quitarlas.

  El código de registro, en cambio, es general y solo permite crear la cuenta. Las cuentas que ya
  tenían una app la conservan.
- **Códigos de invitado por app**: se administran en asado ("Códigos de invitado"); cada uno es de
  una app que admita invitados (IDE Online C23, Pampero SQL y Visualizador Algoritmos y
  Estructuras). La sesión de invitado dura `GUEST_SESSION_HOURS` en todas las apps y cada app
  tiene su cupo (en el IDE, `GUEST_MAX_EXECUTIONS` ejecuciones; en Pampero SQL,
  `PAMPERO_SQL_GUEST_MAX_QUERIES` consultas; en el Visualizador, `VISUALIZADOR_AE_GUEST_MAX_SAVES`
  guardados), contado por código y dispositivo. Un invitado entra solo a la app de su código.
- **Apps con backend propio**: una app puede tener su propio servicio, en otro lenguaje, detrás del
  **gateway de apps** de la API (`/api/apps/<app>/...`). La API verifica la sesión, la app, los
  límites y el cupo de invitados, y le reenvía cada petición con la identidad firmada
  (`APP_GATEWAY_SECRET`, que la instalación genera sola). Contrato y variables:
  [`docs/GATEWAY_APPS.md`](docs/GATEWAY_APPS.md).
- **Pampero SQL** es la primera app con backend propio: Pampero SQL Runner, de **Jorge Insfran**
  (https://github.com/jinsfran-edu/websql), bajo licencia MIT. Su backend de Node corre
  sin cambios detrás del gateway (`pampero-sql-api`) y consulta un PostgreSQL de práctica aparte
  (`sqllab-pg`, base `pampero`, rol de solo lectura, datos en memoria que se recrean en cada
  arranque); el historial de consultas de cada cuenta va a una base propia (`pampero_sql_app`) en
  el PostgreSQL de asado. Solo usa software libre: SQL Server quedó afuera. Variables:
  `PAMPERO_SQL_GUEST_MAX_QUERIES` (500), `PAMPERO_SQL_QUERY_TIMEOUT_MS` (15000),
  `PAMPERO_SQL_MAX_RESULT_ROWS` (500) y las contraseñas `SQLLAB_PG_PASSWORD`,
  `PAMPERO_SQL_LECTOR_PASSWORD` y `PAMPERO_SQL_APP_DB_PASSWORD`, que la instalación genera solas.
  Origen, parches y cómo sincronizar: [`apps/pampero-sql/UPSTREAM.md`](apps/pampero-sql/UPSTREAM.md).
- **Visualizador Algoritmos y Estructuras** (`apps/visualizador-ae/`): segunda app con backend
  propio detrás del gateway (`visualizador-ae-api`), con su base `visualizador_ae_app` en el
  PostgreSQL de asado para guardar archivos/sesiones e historial de operaciones. Variables:
  `VISUALIZADOR_AE_GUEST_MAX_SAVES` (200) y la contraseña `VISUALIZADOR_AE_APP_DB_PASSWORD`, que
  la instalación genera sola.
- El registro pide **verificar el email** si el servidor tiene mail configurado, y un **código de
  registro** si así se configura en el panel (Registro y códigos). Son independientes.
- Paneles de administración: **`/admin`** (asado: cuentas, cursos, apps de cada usuario,
  registro, bloqueos, tickets, estado del sistema y bitácoras de cuentas), **`/ide-c23/admin`**
  (ejecuciones del IDE) y **`/pampero-sql/admin`** (consultas, usuarios con la app y códigos de
  acceso). El de Pampero SQL lo ven también los administradores de esa app y, con sus estudiantes,
  los docentes de cursos que la usan.

---

## 🗂️ Estructura del proyecto

Monorepo con una sola API y una sola SPA, organizadas por capa: `platform/` (cuentas, ingreso,
administración de asado, soporte), `apps/<app>/` (cada app) y `shared/` (lo común).

```
api/                              # Backend (Python + Tornado + GCC)
├── server.py                     # Ensambla la app Tornado y las rutas
├── manage.py                     # CLI de administración (crear admin, reset de claves...)
├── db/migrations/                # Migraciones de la base (dbmate)
├── lib/                          # utilidades.h / utilidades.c (licencia MIT)
├── tests/test_runner.py          # Suite de validación
└── backend/
    ├── config.py, version.py     # Configuración (.env) y versión
    ├── security.py, sessions.py  # Contraseñas, rutas, sesiones (Valkey o memoria)
    ├── captcha.py                # ALTCHA propio (y Turnstile opcional)
    ├── notifications.py          # Mails (SMTP, opcional)
    ├── database/                 # Datos de la plataforma (usuarios, apps, soporte, bitácoras...)
    ├── platform/                 # Plataforma asado
    │   ├── apps.py               # Catálogo de apps
    │   └── handlers/             # auth, admin de asado, soporte, estado del sistema
    └── apps/ide/                 # App IDE Online C23
        ├── handlers/             # archivos, cursos, WebSocket (compilación y terminal), admin del IDE
        ├── database/             # archivos, cursos, invitados, plantillas (MIT)
        └── netfilter.py, capacity.py  # Sandbox sin red y capacidad
frontend/                         # Vue 3 + Vite + Pinia
├── public/                       # Favicons y manifest
└── src/
    ├── router/                   # Rutas de la plataforma y de cada app
    ├── shared/                   # Componentes, stores (sesión, apps), utilidades y marco de admin
    ├── platform/                 # Inicio/lanzador, ingreso, Soporte, novedades, admin de asado
    ├── apps/ide/                 # El IDE: editor, terminal, árbol, cursos, admin del IDE
    ├── apps/pampero-sql/         # Pampero SQL: laboratorio, editor SQL, panel de administración
    ├── apps/visualizador-ae/     # Visualizador Algoritmos y Estructuras
    └── assets/                   # Estilos y marca
apps/pampero-sql/                 # Backend propio de Pampero SQL (Node, detrás del gateway)
├── api/                          # Upstream websql (git subtree, ver UPSTREAM.md)
├── asado/                        # Firma del gateway, rutas permitidas, historial
├── pampero/, practica-pg/        # Base Pampero y su PostgreSQL de práctica
└── db/migrations/                # Base propia de la app (dbmate)
apps/visualizador-ae/             # Backend propio del Visualizador (detrás del gateway)
ide-c23-offline/                  # Trabajo sin conexión (Linux o WSL): Makefile y copia de lib/
brand/                            # Originales de la marca asado (ver TRADEMARKS.md)
scripts/                          # comun.sh, pruebas.sh, generar_marca.py
docker-compose.yml                # frontend + api + db (PostgreSQL) + redis (Valkey) + backends de las apps
start_docker.sh, gestionar.sh     # Instalación y administración del servidor
docs/                             # Arquitectura, gateway de apps, migraciones, despliegue y licencia de la documentación
```

### Agregar una app

1. Backend: `api/backend/apps/<app>/` (handlers con su propia base que verifique la app, como
   `apps/ide/handlers/base.py`) y la entrada en `backend/platform/apps.py`.
2. Frontend: `frontend/src/apps/<app>/` y sus rutas en `src/router/index.js`.
3. Ninguna app nace habilitada: se habilita con códigos de acceso o desde la administración.
4. Si la app tiene backend propio en otro lenguaje, va detrás del gateway: ver
   [`docs/GATEWAY_APPS.md`](docs/GATEWAY_APPS.md), sección 7.

---

## 📓 Changelog y versiones

El historial de cambios por versión está en [`CHANGELOG.md`](CHANGELOG.md). La versión actual es la del archivo [`VERSION`](VERSION) y se muestra en el menú de usuario y en el panel de administración.

Para los usuarios, la página pública **`/novedades`** muestra el historial de versiones y las características de cada una (datos en `frontend/src/platform/data/releases.js`). El flujo de ramas y los pasos para publicar una versión están en [`AGENTS.md`](AGENTS.md).

El esquema de la base se versiona con **migraciones de dbmate** (`api/db/migrations/`): actualizar el sistema aplica solo lo que le falta a la base, sin pisar los datos. Cómo actualizar un servidor y cómo agregar cambios a la base: [`docs/MIGRACIONES.md`](docs/MIGRACIONES.md).

---

## 📄 Licencia

asado y sus aplicaciones son **software libre**, bajo la **GNU AGPL v3 o posterior**
([`LICENSE`](LICENSE)). `utilidades.h` y las plantillas son MIT (los programas de los alumnos son de
ellos), la documentación es CC BY-SA 4.0 y la marca asado tiene su [política de uso](TRADEMARKS.md).
Detalle en [`LICENSING.md`](LICENSING.md); cómo contribuir, en [`CONTRIBUTING.md`](CONTRIBUTING.md), y el [código de conducta](CODE_OF_CONDUCT.md).

Todos los componentes de terceros son libres y se sirven desde el propio servidor (ningún recurso
del navegador viene de un CDN); ver [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

Copyright (C) 2026 Maxi Castro y colaboradores de asado (ver [`AUTHORS.md`](AUTHORS.md)).

---

## 🚀 Instalación con Docker (Recomendado)

```bash
./start_docker.sh
```

En la primera ejecución el script:
1. Crea `.env` a partir de `.env.example` con contraseñas de PostgreSQL y Redis y `COOKIE_SECRET` aleatorios, y elige un puerto libre (`APP_PORT`, desde 8080).
2. Crea `datos_docker/postgres`, `datos_docker/valkey` y `datos_docker/backups`.
3. Construye las imágenes y levanta los servicios.
4. Espera a que la API esté lista y, si no hay ningún administrador, **pide usuario, email y contraseña** del admin (la contraseña no se guarda en ningún archivo).
5. Muestra la URL de acceso.

En los siguientes inicios solo levanta los servicios. Si una versión nueva agrega variables a `.env.example`, el script las incorpora al `.env` existente.

La configuración se lee del `.env` **en tiempo de ejecución**: para cambiarla alcanza con `./gestionar.sh reiniciar`, sin reconstruir imágenes. El `.env` nunca se copia dentro de las imágenes.

```bash
./start_docker.sh logs      # Logs en vivo
./start_docker.sh stop      # Detener (conserva datos_docker/)
```

### 🛠️ Administración (`./gestionar.sh`)

```bash
./gestionar.sh ayuda                      # Lista de comandos
./gestionar.sh actualizar                 # Versión nueva: respaldo + reconstrucción + migraciones
./gestionar.sh migraciones                # Versión del sistema y migraciones aplicadas/pendientes
./gestionar.sh migrar                     # Respaldo + migraciones pendientes sin reiniciar
./gestionar.sh reset-password [usuario]   # Nueva contraseña (por defecto "admin") y cierre de sesiones
./gestionar.sh crear-admin                # Otro administrador
./gestionar.sh cerrar-sesiones <usuario>
./gestionar.sh listar-usuarios [rol]
./gestionar.sh auditoria-claves [usuario] # Contraseñas cambiadas por docentes, admins o la consola
./gestionar.sh inscribir-csv <archivo.csv> # email,curso_nombre_corto (cabecera opcional, "," o ";")
./gestionar.sh listar-codigos             # Códigos de registro, estado y usos
./gestionar.sh crear-codigo <código> [descripción] [--vence AAAA-MM-DD] [--max-usos N]
./gestionar.sh activar-codigo <código> | desactivar-codigo <código>
./gestionar.sh listar-codigos-invitados   # Cupones de acceso de invitados y usos
./gestionar.sh crear-codigo-invitado <código> [max_usos] [descripción]
./gestionar.sh telemetria-invitados [limite] # Ver ejecuciones y resultados de GCC de invitados
./gestionar.sh purgar-invitados [horas]   # Purgar invitados vencidos (por defecto GUEST_SESSION_HOURS)
./gestionar.sh purgar-bitacoras [días]    # Borrar bitácoras más viejas que N días (por defecto LOG_RETENTION_DAYS)
./gestionar.sh backup-db                  # datos_docker/backups/c23ide_AAAAMMDD_HHMMSS.sql.gz
./gestionar.sh restaurar-db <archivo>     # Reemplaza la base (pide confirmación)
./gestionar.sh estado | logs [servicio] | reiniciar [servicio] | detener
./gestionar.sh reinstalar [--borrar-env]  # Borra todo para una instalación limpia (pide confirmación)
```

Para migrar a otro servidor alcanza con copiar el repositorio, el `.env` y la carpeta `datos_docker/` (con los servicios detenidos) y ejecutar `./start_docker.sh`.

---

## 💻 Ejecución Local Directa (Sin Docker)

Para desarrollo la API sirve también el frontend ya compilado (`frontend/dist`, generado con `npm run build` dentro de `frontend/`), así que alcanza con un solo proceso. Para recarga en caliente, usá `npm run dev` (Vite en el puerto 5173, con proxy de `/api` y `/ws` hacia la API):

```bash
# 1. Configuración: DATABASE_URL debe apuntar a un PostgreSQL (por ejemplo,
#    uno local o un contenedor). Sin REDIS_URL las sesiones quedan en memoria.
cp .env.example .env
# Para desarrollo con usuarios de prueba: SEED_DEMO_USERS=true en .env

# 2. Aplicar las migraciones, compilar la librería e iniciar (desde la raíz o
#    desde api/). Las migraciones usan dbmate si está instalado o Docker.
make run

# Cualquier variable del .env se puede sobrescribir desde la línea de comandos
cd api && MAX_OPEN_FILES=8 python3 server.py
```

### Ejecutar Suite de Pruebas Automatizadas
```bash
make test
```
Ejecuta `scripts/pruebas.sh`: crea un PostgreSQL y un Redis **temporales con Docker** (se eliminan al terminar) y levanta un servidor embebido con usuarios de demostración, sin tocar la base real ni el `.env`. En el host necesita `gcc-14`, `python3-tornado`, `python3-psycopg2` y `python3-websockets`. Verifica autenticación, aislamiento entre usuarios, árbol de archivos, compilación en subcarpetas, PTY interactivo, restauración de plantillas, roles, cursos, carga masiva por CSV, último ingreso y cambio de contraseña de estudiantes por sus docentes (con auditoría), códigos de registro (inválidos, vencidos, sin cupo o inactivos), compartición de archivos con docentes, permisos de sólo lectura y medidas de seguridad (WebSocket sin sesión, origen, rutas inválidas, entorno del sandbox, fortaleza de contraseñas, bloqueo por intentos fallidos y logout).

Para probar con sesiones en memoria: `SIN_REDIS=1 make test`. Con un PostgreSQL propio: `TEST_DATABASE_URL=postgresql://... make -C api test` (**la base indicada se borra por completo**).
