# asado — Arquitectura técnica y seguridad

Documento de referencia para desarrolladores, administradores y auditorías.
Explica cómo están construidas la plataforma y sus aplicaciones, qué bibliotecas usa y, sobre todo,
**cómo valida los datos y qué controles de seguridad aplica** en cada capa.

> Este documento describe el comportamiento del código tal como está en el
> repositorio. No reemplaza al `README.md` (guía de uso) ni al `CHANGELOG.md`
> (historial de cambios).

---

## Índice

1. [Tornado en pocas palabras](#1-tornado-en-pocas-palabras)
2. [Arquitectura general](#2-arquitectura-general)
3. [Organización del código](#3-organización-del-código)
4. [Modelo de datos](#4-modelo-de-datos)
5. [API REST](#5-api-rest)
6. [Protocolo WebSocket](#6-protocolo-websocket)
7. [Seguridad y validación de datos](#7-seguridad-y-validación-de-datos)
8. [Bibliotecas y dependencias](#8-bibliotecas-y-dependencias)
9. [Configuración por variables de entorno](#9-configuración-por-variables-de-entorno)
10. [Operación y mantenimiento](#10-operación-y-mantenimiento)
11. [Checklist de despliegue seguro](#11-checklist-de-despliegue-seguro)
12. [Apéndice: algoritmos de grafos del Visualizador](#apéndice-algoritmos-de-grafos-del-visualizador)
13. [Apéndice: tablas hash del Visualizador](#apéndice-tablas-hash-del-visualizador)
14. [Apéndice: glosario](#apéndice-glosario)

---

## 1. Tornado en pocas palabras

La API está escrita con **Tornado**, un framework web y de red de Python
pensado para manejar muchas conexiones concurrentes con pocos recursos.

### 1.1. El ciclo de eventos (IOLoop)

Tornado gira alrededor de un **IOLoop**: un bucle de eventos que espera
operaciones de entrada/salida (sockets, timers, señales) y ejecuta el código
que corresponde cuando están listas.

- Por defecto hay **un solo hilo** ejecutando el bucle.
- Mientras una tarea espera (por ejemplo, una consulta a PostgreSQL o la
  respuesta de Cloudflare), el bucle puede atender otras conexiones.
- Lo que **no** se puede hacer es bloquear el hilo: una operación lenta detiene
  a todos los usuarios.

Tornado moderno usa `asyncio` como backend del `IOLoop`, por lo que las
corrutinas (`async`/`await`) y las utilidades de `asyncio` conviven sin
problemas.

### 1.2. `Application` y rutas

Una `tornado.web.Application` es la tabla de rutas: asocia una expresión
regular con una clase *handler*. En este proyecto se construye en
`api/server.py` (`make_app()`), con `debug=False` y `autoreload=False` para no
exponer trazas ni reiniciar el proceso en producción.

### 1.3. `RequestHandler`

Cada petición HTTP la atiende una subclase de `tornado.web.RequestHandler`.
El ciclo es:

1. Tornado crea una instancia del handler para esa petición.
2. Ejecuta `prepare()` (si está definido).
3. Llama al método del verbo (`get`, `post`, `put`, `delete`, ...).
4. El handler escribe la respuesta con `write()` / `finish()`.

Los métodos pueden ser corrutinas (`async def post`). Mientras esperan, el
bucle sigue atendiendo otras peticiones.

En este proyecto todos los handlers heredan de `BaseHandler`
(`api/backend/platform/handlers/base.py`), que centraliza:

- cabeceras de seguridad;
- lectura del token de sesión (cookie firmada o `Authorization: Bearer`);
- respuestas de error uniformes;
- helpers de validación (`parse_int`, `body_str`, `valid_path_or_error`);
- `run_blocking`, que mueve trabajo bloqueante a un hilo del executor.

### 1.4. `WebSocketHandler`

`tornado.websocket.WebSocketHandler` reutiliza el mismo bucle, pero mantiene
la conexión abierta. Los métodos importantes son:

- `check_origin(origin)`: se llama **antes** del handshake y permite rechazar
  conexiones de otros sitios.
- `open()`: conexión aceptada.
- `on_message(message)`: llegó un mensaje.
- `on_close()`: la conexión se cerró (por el cliente o por el servidor).

La terminal interactiva y la compilación usan este mecanismo
(`CExecutionWebSocket`).

### 1.5. Trabajo bloqueante: `run_in_executor`

Tornado es de un solo hilo, así que un cálculo pesado (por ejemplo, PBKDF2 con
600.000 iteraciones) bloquearía a todos. `BaseHandler.run_blocking` envuelve
`IOLoop.current().run_in_executor(None, func, *args)`: la función corre en un
hilo del *ThreadPoolExecutor* por defecto y el bucle queda libre.

Los flujos de login, registro y cambio de contraseña usan este mecanismo para
hashear y para consultar la base.

### 1.6. Por qué Tornado en este proyecto

- Un solo proceso atiende HTTP y WebSocket sin servidores adicionales.
- El modelo asíncrono encaja con terminales largas y muchas aulas conectadas.
- Es una dependencia pequeña y estable, disponible como paquete del sistema
  (`python3-tornado`), sin necesidad de `pip` en producción.
- La API puede hablar con PostgreSQL (`psycopg2`), reenviar peticiones a los
  backends de las apps y, si se elige Turnstile, verificarlo
  (`AsyncHTTPClient`) sin bloquear el bucle.

---

## 2. Arquitectura general

### 2.1. Vista de componentes

```text
                         Internet / red del aula
                                   │
                                   │  HTTP :APP_PORT (8080 por defecto)
                                   ▼
                    ┌──────────────────────────────┐
                    │  frontend (Nginx unprivileged)│
                    │  - archivos estáticos         │
                    │  - proxy /api/ y /ws          │
                    │  - cabeceras de seguridad     │
                    └──────────────┬───────────────┘
                                   │ red "web"
                                   ▼
                    ┌──────────────────────────────┐
                    │  api (Tornado + GCC 14)       │
                    │  - autenticación y roles      │
                    │  - archivos y cursos          │
                    │  - compilación y sandbox      │
                    └───────┬───────────────┬───────┘
                            │ red "interna" │
              ┌─────────────▼─────┐   ┌─────▼─────────────┐
              │ db (PostgreSQL 16)│   │ redis (Valkey 8)   │
              │ datos persistentes│   │ sesiones + TTL     │
              └───────────────────┘   └───────────────────┘
```

### 2.2. Responsabilidades

| Servicio | Imagen | Función | Puerto |
|---|---|---|---|
| `frontend` | `nginxinc/nginx-unprivileged:1.27-alpine` | Sirve HTML/CSS/JS y hace de proxy inverso. Único servicio publicado. | `APP_PORT:8080` |
| `api` | `ubuntu:24.04` + Tornado + GCC 14 | Lógica de negocio, autenticación, archivos, compilación y ejecución. | interno `8080` |
| `db` | `postgres:16-alpine` | Persistencia de usuarios, cursos, archivos y auditoría. | interno `5432` |
| `redis` | `redis:7-alpine` | Sesiones con TTL e índices usuario → sesiones. | interno `6379` |
| `pampero-sql-api` | `node:22-alpine` | Backend de Pampero SQL (upstream websql) detrás del gateway: verifica la firma, ejecuta consultas en `sqllab-pg` y guarda el historial en su base propia. Sistema de archivos de solo lectura. | interno `3000` |
| `sqllab-pg` | `postgres:16-bookworm` (locale `es_ES`) | Base de práctica `pampero`, con el rol de solo lectura `pampero_lector`; datos en `tmpfs`, se recrean y verifican en cada arranque. | interno `5432` |
| `pampero-sql-init` | `postgres:16-alpine` | Tarea de arranque: crea el rol y la base `pampero_sql_app` en `db` (idempotente). | — |

### 2.3. Redes

- **`interna`** (`internal: true`): solo `db`, `redis` y `api`. Docker no le
  asigna salida a internet, así que una compromised API no puede exfiltrar
  datos por esa red y la base no es alcanzable desde el frontend.
- **`practica`** (`internal: true`): `sqllab-pg` y `pampero-sql-api`. La base de
  práctica solo es alcanzable desde el backend de Pampero SQL, que además está en
  `interna` (para su base propia y para recibir las peticiones del gateway).
- **`web`**: `frontend` y `api`. Es la única red con salida, necesaria para
  que la API valide Turnstile y para el tráfico del proxy.

### 2.4. Flujo de una petición HTTP

1. El navegador entra por Nginx (`frontend`).
2. Nginx sirve el estático o reenvía `/api/...` a `http://api:8080`.
3. Tornado resuelve la ruta, ejecuta el handler y consulta PostgreSQL.
4. La respuesta vuelve por Nginx, que agrega las cabeceras de seguridad de los
   estáticos y conserva las de la API.

### 2.5. Flujo de una ejecución

1. El navegador abre `/ws` (con cookie o `?token=`).
2. `CExecutionWebSocket.open()` valida la sesión.
3. Al recibir `action: "run"`, el servidor valida ruta, tamaño y permisos.
4. Reconstruye el árbol de archivos del usuario en un directorio temporal.
5. Compila con GCC 14 (sin shell, con límites y UID de sandbox).
6. Ejecuta el binario en un PTY y transmite la salida por WebSocket.
7. Al terminar, por error, por timeout o al cerrar la conexión, mata el grupo
   de procesos y borra el directorio temporal.

---

## 3. Organización del código

Monorepo multiapp: una sola API y una sola SPA, organizadas por capa. La
**plataforma asado** (cuentas, ingreso, apps habilitadas, soporte,
administración) vive en `platform/`; cada app, en `apps/<app>/` (por ahora
`apps/ide/`); lo común, en `shared/` (frontend) o en la raíz de `backend/`.

```text
.
├── api/
│   ├── server.py                 # Arranque, rutas, Application, puerto
│   ├── manage.py                 # CLI de administración
│   ├── db/migrations/            # Migraciones (dbmate)
│   ├── lib/                      # utilidades.c/.h (MIT)
│   ├── backend/
│   │   ├── config.py, version.py
│   │   ├── security.py           # Hash, política, bloqueo por intentos, rutas
│   │   ├── sessions.py           # Sesiones en Valkey o memoria
│   │   ├── redis_client.py       # Cliente RESP2 mínimo (Valkey/Redis)
│   │   ├── captcha.py            # ALTCHA propio y Turnstile opcional
│   │   ├── notifications.py      # Mails (SMTP, opcional)
│   │   ├── database/             # Datos de la plataforma: users, platform (apps y
│   │   │                         # ajustes), courses, registration_codes, blocks,
│   │   │                         # support, email_tokens, logs; compone también los
│   │   │                         # de las apps
│   │   ├── platform/
│   │   │   ├── apps.py           # Catálogo de apps (id, nombre, ruta, invitados)
│   │   │   ├── enrollment_csv.py # Inscripción a cursos por CSV
│   │   │   └── handlers/         # base, auth (+ catálogo de apps y captcha),
│   │   │                         # admin (asado), courses, support, system
│   │   └── apps/ide/
│   │       ├── handlers/         # base (verifica la app), files, shared_files,
│   │       │                     # websocket, admin (del IDE)
│   │       ├── database/         # files (+ compartidos), guest, templates (MIT)
│   │       ├── netfilter.py      # Filtro seccomp: programas sin red
│   │       └── capacity.py       # Cola de compilación y métricas
│   └── tests/
├── frontend/
│   ├── public/                   # Favicons y manifest
│   └── src/
│       ├── router/               # /, /ide-c23, /pampero-sql, /admin, /cursos, /soporte...
│       ├── shared/               # components (AppModal, CaptchaWidget, AdminShell,
│       │                         # AppSwitcher, LogViewer, marca), stores (auth +
│       │                         # apps, system, preferences), utils
│       ├── platform/             # views (Home/lanzador, Admin, Courses, Support,
│       │                         # Releases, EmailLink), components (Login, Register, About,
│       │                         # PlatformHeader, admin/), data/releases.js
│       ├── apps/ide/             # views (Ide, IdeAdmin), components, stores,
│       │                         # utils (formatter, syntaxChecker), composables
│       ├── apps/pampero-sql/     # views (PamperoSql), components (SqlEditor,
│       │                         # About), utils (api, sql, history), styles
│       └── assets/               # Estilos y marca
├── apps/pampero-sql/             # Backend de Pampero SQL: api/ (upstream, subtree),
│                                 # asado/ (gateway, historial), pampero/, practica-pg/,
│                                 # db/migrations/, docker/ (ver UPSTREAM.md)
├── brand/                        # Originales de la marca asado
├── scripts/                      # comun.sh, pruebas.sh, generar_marca.py
└── docker-compose.yml, gestionar.sh, start_docker.sh
```

### 3.1. Capas del backend

- **Handlers**: traducen HTTP/WebSocket a operaciones. Validan tipos, roles,
  permisos y, en las apps, que la cuenta tenga la app habilitada.
- **Base de datos** (`backend/database` + `apps/*/database`): consultas SQL
  parametrizadas; `Database` compone todos los mixins.
- **Servicios transversales**: `config`, `security`, `sessions`, `captcha`,
  `notifications`, `redis_client`.
- **Sandbox del IDE**: `apps/ide/handlers/websocket.py` (preparación,
  GCC, ejecución con límites), `netfilter.py` y `capacity.py`.

### 3.2. Plataforma multiapp

- **Catálogo** (`backend/platform/apps.py`): cada app tiene id, nombre, ruta,
  ruta de su administración, si es una función de la plataforma (Soporte), si
  admite invitados y, para las apps con backend propio, su servicio, su cupo
  de invitados, las rutas cuya actividad se registra y si tiene
  administradores propios (`app_admins`).
- **Habilitación** (`user_apps`): al crear una cuenta (registro, alta del
  admin, CSV) se habilitan, en la misma transacción, las funciones de la
  plataforma (Soporte) y las apps que eligió el administrador en el alta;
  **ninguna app nace habilitada**: se
  habilita después con un código de acceso o desde la administración. Los
  administradores acceden a todas; los invitados, solo a la app de su código
  (entre las que admiten invitados), sin cuenta de la plataforma.
- **Control**: en el IDE Online C23, `IdeHandler.prepare()` responde 403
  `app_disabled` y el WebSocket cierra con 4403 si la cuenta no tiene la app
  habilitada; en las apps con backend propio lo controla el gateway.
- **Ajustes** (`platform_settings`): por ahora `registration_requires_code`,
  editable desde `/admin` → Registro y códigos.
- **Gateway de apps** (`platform/gateway.py`, `platform/handlers/gateway.py`):
  las apps con backend propio reciben `/api/apps/<app>/<ruta>` desde la API,
  que ya verificó sesión, app, límites y cupo de invitados, con la identidad
  firmada con HMAC (`APP_GATEWAY_SECRET`). El estado del sistema consulta su
  `/health` y `/version`. Contrato completo en [`GATEWAY_APPS.md`](GATEWAY_APPS.md).
- **Cursos** (`backend/database/courses.py`, `platform/handlers/courses.py`):
  son de la plataforma y agrupan docentes y estudiantes; **no habilitan
  apps**. Definen a qué estudiantes acompaña cada docente (en el IDE: archivos
  compartidos y restablecer contraseñas). Un estudiante puede estar en varios.
  Un curso archivado queda en solo lectura: el docente lo consulta, pero no
  restablece contraseñas, no se comparte nada nuevo, no recibe inscripciones y
  sus códigos no funcionan. Página `/cursos` ("Mis cursos") y sección Cursos
  de `/admin`.
- **Frontend**: `/` es la plataforma (presentación e ingreso, o lanzador con
  las apps habilitadas y los paneles de administración que correspondan a la
  cuenta). El selector de apps (`AppSwitcher`) está en la barra de la
  plataforma, de cada app y de los paneles.

---

## 4. Modelo de datos

PostgreSQL es obligatorio: el código usa `ON CONFLICT`, `RETURNING`,
`FOR UPDATE`, *advisory locks* e índices únicos. `DatabaseCore` crea el
esquema al arrancar y aplica migraciones idempotentes.

### 4.1. Tablas principales

| Tabla | Contenido | Restricciones clave |
|---|---|---|
| `users` | Cuenta, email, hash PBKDF2 + salt, rol | `username` y `email` únicos; rol por defecto `student` |
| `files` | Archivos y carpetas del espacio de cada usuario | `UNIQUE(user_id, path)`; `ON DELETE CASCADE` |
| `courses` | Cursos de la plataforma: año, período lectivo y archivo (`archived_at`) | `short_name` único; `period` de una lista (CHECK) |
| `course_students` | Inscripción alumno ↔ curso (un alumno puede estar en varios); `course_code_id`: con qué código se sumó | `UNIQUE(course_id, user_id)` |
| `course_teachers` | Docente ↔ curso | `UNIQUE(course_id, user_id)` |
| `course_codes` | Códigos para sumarse a un curso, con cupo y vencimiento (por defecto, el fin del período) | `code` único (mayúsculas); `SELECT ... FOR UPDATE` al canjear; se desactivan, no se borran |
| `shared_files` | Archivos que un alumno comparte con los docentes de un curso que elige | `UNIQUE(student_id, path, course_id)`; se sincroniza en rename/delete |
| `login_history` | Intentos de login (éxito y fallo), IP, user-agent | Índices por usuario, username e IP |
| `registration_codes` | Códigos de registro con vencimiento y cupo | `code` único; `SELECT ... FOR UPDATE` al consumir |
| `password_reset_audit` | Quién cambió la contraseña de quién | FK con `SET NULL` para conservar historial |
| `execution_logs` | Cada compilación/ejecución de todos los usuarios (invitados incluidos): código, salida de gcc, errores, cierre, código de salida y duración | `user_id` con `SET NULL`; se copian `username` y `role`; cuenta el cupo de invitados |
| `action_logs` | Acciones de usuarios (administración, sesión y cuenta, archivos sin guardados, docentes) con `details` JSONB | Índices por fecha, actor y acción |
| `guest_codes` / `guest_device_claims` | Códigos de invitado (cada uno de una app, columna `app`) y dispositivo que usó cada uno | Un uso por dispositivo y código |
| `app_access_codes` | Códigos de acceso a una app (p. ej., por materia), con vencimiento y cupo opcionales | `code` único (mayúsculas); `SELECT ... FOR UPDATE` al canjear; se desactivan, no se borran |
| `user_apps` / `platform_settings` | Apps habilitadas por cuenta (`access_code_id`: con qué código) y ajustes del panel (`registration_requires_code`) | PK `(user_id, app)` |
| `app_guest_usage` | Cupo usado por los invitados en las apps del gateway | PK `(app, guest_code, device_id)`; se reserva con `INSERT ... ON CONFLICT DO UPDATE ... WHERE uses < cupo` |
| `access_blocks` | Bloqueos por usuario, IP o dispositivo de invitado, con motivo y vencimiento opcional | Activo = sin `revoked_at` y sin vencer; se conserva el historial |
| `support_tickets` / `support_replies` | Tickets del formulario público de soporte y respuestas del admin (enviadas por mail, fallidas o manuales) | Respuestas con `ON DELETE CASCADE` |
| `email_tokens` | Enlaces de un uso por mail (verificar email, restablecer clave) | Se guarda el SHA-256 del token; vencimiento y `used_at` |
| `dbmate_migrations` | Migraciones de dbmate aplicadas (versión del esquema) | PK por versión |

### 4.2. Integridad y concurrencia

- **Migraciones con dbmate**: el esquema lo crean y actualizan las
  migraciones SQL de `api/db/migrations/` (registradas en
  `dbmate_migrations`). El contenedor las aplica al arrancar, antes de la API,
  cada una en su transacción y con `--migration-lock` para que dos procesos no
  migren a la vez. La API no crea tablas: al iniciar verifica que no falte
  ninguna migración y, si falta, no arranca. Detalle en `docs/MIGRACIONES.md`.
- **Transacciones por operación**: el context manager `connection()` hace
  `commit` al salir sin error, `rollback` ante excepción y devuelve la
  conexión al pool (o la descarta si quedó rota).
- **Operaciones atómicas**: los códigos de registro se consumen con
  `SELECT ... FOR UPDATE` y un `UPDATE` de usos, evitando que dos registros
  simultáneos usen el mismo cupo.
- **Borrado en cascada**: al eliminar un usuario o curso se limpian sus
  archivos, inscripciones y comparticiones.

### 4.3. Datos de demostración

`SEED_DEMO_USERS=true` crea `admin/admin123`, `docente1/docente123`,
`alumno1/password123` y `alumno2/password123`. **Nunca debe activarse en
producción**; el arranque imprime una advertencia si están presentes.

---

## 5. API REST

### 5.1. Convenciones

- Cuerpos y respuestas en **JSON** (`application/json`).
- Errores uniformes: `{"error": "mensaje"}`; algunos agregan datos útiles
  (`retry_after`, `turnstile_failed`, etc.).
- Códigos usados: `200`, `201`, `400` (validación), `401` (sin sesión),
  `403` (sin permisos), `404`, `409` (conflicto), `413`/`400` (tamaño),
  `429` (bloqueo por intentos), `500` (error interno genérico).
- El cuerpo máximo es `MAX_BODY_SIZE_MB` (2 MB por defecto), aplicado tanto
  por Nginx como por Tornado.

### 5.2. Rutas

| Método y ruta | Handler | Acceso |
|---|---|---|
| `POST /api/auth/login` | `LoginHandler` | público (captcha + bloqueo) |
| `POST /api/auth/register` | `RegisterHandler` | público (código si el panel lo exige) |
| `GET /api/auth/me` | `MeHandler` | sesión |
| `POST /api/auth/logout` | `LogoutHandler` | sesión |
| `POST /api/auth/password` | `ChangePasswordHandler` | sesión |
| `GET /api/config` | `ConfigHandler` | público (config no secreta) |
| `GET /api/apps` | `AppsHandler` | público (catálogo) / sesión (habilitadas) |
| `POST /api/apps/redeem` | `RedeemAppCodeHandler`: campo único de códigos; código de app o, para estudiantes, de curso (`kind`) | cuenta (no invitados); límite de intentos fallidos |
| `GET/POST/PUT/PATCH/DELETE /api/apps/<app>/<ruta>` | `AppGatewayHandler`: reenvía al backend de la app con la identidad firmada ([`GATEWAY_APPS.md`](GATEWAY_APPS.md)) | sesión con la app habilitada; límite por minuto; cupo de invitados |
| `GET /api/captcha/challenge` | `CaptchaChallengeHandler` | público (desafío ALTCHA) |
| `GET /api/support/mine` | `MySupportTicketsHandler` | sesión con la app Soporte |
| `GET/PUT /api/admin/settings` | `AdminSettingsHandler` | admin |
| `PUT /api/admin/users/apps` | `AdminUserAppsHandler` | admin |
| `GET /api/admin/apps` | `AdminAppsHandler` (catálogo para los paneles) | admin |
| `GET/POST/PATCH /api/admin/app-codes` | `AdminAppCodesHandler` | admin |
| `GET/POST/DELETE /api/admin/guest-codes` | `AdminGuestCodesHandler` | admin |
| `GET/POST/PUT/DELETE /api/admin/users` | `AdminUsersHandler` | admin |
| `POST /api/admin/users/reset-password` | `AdminUserResetPasswordHandler` | admin |
| `GET /api/admin/users/login-history` | `AdminUserLoginHistoryHandler` | admin |
| `GET/POST/PUT /api/admin/courses` | `AdminCoursesHandler` (lista o detalle, alta, edición y archivo) | admin |
| `POST/DELETE /api/admin/courses/teachers` | `AdminCourseTeachersHandler` | admin |
| `GET/POST/DELETE /api/admin/courses/students` | `AdminCourseStudentsHandler` (GET: estudiantes que no están en el curso) | admin |
| `POST/PATCH /api/admin/courses/codes` | `AdminCourseCodesHandler` | admin |
| `POST /api/admin/courses/csv` | `AdminCourseCsvHandler` | admin |
| `GET /api/ide/admin/executions/<id>` | `AdminExecutionDetailHandler` (IDE) | admin |
| `GET /api/courses/mine` | `MyCoursesHandler` | docente o estudiante |
| `POST /api/courses/join` | `JoinCourseHandler` (código de curso) | estudiante; límite de intentos fallidos |
| `POST /api/courses/student-password` | `TeacherStudentPasswordHandler` | docente de un curso activo del estudiante |
| `GET/POST /api/shared-files` | `SharedFilesHandler` (al compartir, `course_id` elige el curso) | alumno/docente según acción |
| `GET /api/shared-files/content` | `SharedFileContentHandler` | docente del curso |
| `GET/POST/PUT/DELETE /api/files` | `FilesHandler` | sesión, solo archivos propios |
| `GET/PUT /api/files/content` | `FileContentHandler` | sesión, solo archivos propios |
| `POST/DELETE /api/folders` | `FoldersHandler` | sesión |
| `POST /api/files/rename` | `RenameHandler` | sesión |
| `POST /api/files/move` | `MoveHandler` | sesión |
| `POST /api/templates/reset` | `ResetTemplatesHandler` | sesión |
| `GET /api/download` | `DownloadHandler` | sesión |
| `GET /ws` | `CExecutionWebSocket` | sesión + Origin |

En desarrollo, si `frontend/dist` existe (compilado con `npm run build`), la API
también sirve el frontend con `StaticHandler`; en Docker lo hace Nginx.

---

## 6. Protocolo WebSocket

### 6.1. Handshake y autenticación

- La conexión se abre en `/ws`.
- `check_origin` rechaza orígenes distintos del `Host` de la petición, salvo
  los listados en `ALLOWED_ORIGINS`. Esto evita *Cross-Site WebSocket
  Hijacking*: otro sitio no puede usar la cookie de la víctima.
- El token se toma de `?token=...`, de `Authorization: Bearer` o de la cookie
  firmada.
- Sin sesión válida, el servidor cierra con el código propio `4401`.
- La sesión se **revalida en cada mensaje** (`session_still_valid`): si un
  docente resetea la contraseña o el usuario cierra sesión, el socket abierto
  deja de funcionar.

### 6.2. Mensajes del cliente

| `action` | Campos | Efecto |
|---|---|---|
| `run` | `active_file`, `code`, `cols`, `rows`, `use_saved_version`, `auto_save`, `dirty_files`, `shared_student_id` | Compila y ejecuta |
| `stdin` | `data` (máx. 4 KB) | Envía entrada al PTY |
| `interrupt` | — | Envía `SIGINT` (Ctrl+C) al grupo |
| `resize` | `cols` (10–300), `rows` (5–200) | Redimensiona el PTY |
| `stop` | — | Detiene el programa y libera el cupo |

Un JSON inválido, un tipo que no sea objeto o una acción desconocida se
ignoran sin cerrar el socket.

### 6.3. Mensajes del servidor

| `type` | Contenido |
|---|---|
| `connected` | Confirmación con el nombre del usuario |
| `status` | `compiling` / `running` con mensaje |
| `compile_success` | Advertencias y conteos |
| `compile_error` | Salida de GCC, `error_count`, `warning_count` |
| `stdout` | Datos del PTY (salida del programa); también se usa para avisar que se superó el límite de salida |
| `exit` | Código de salida y motivo |
| `error` | Error de ejecución o de terminal |

### 6.4. Pipeline de `run`

1. **Validaciones previas**
   - GCC disponible.
   - `active_file` normalizado con `normalize_user_path` (sin `..`, sin
     rutas absolutas).
   - Código dentro de `MAX_FILE_SIZE_KB`.
   - Si es un archivo compartido: el usuario debe ser docente del curso y el
     archivo debe estar compartido con él. Se compila el contenido guardado
     del alumno; el docente **no** puede inyectar buffers.
2. **Cupo de ejecución**: `MAX_CONCURRENT_RUNS_PER_USER` (1) y
   `MAX_CONCURRENT_RUNS` (150 programas vivos en todo el servidor). Sin lugar,
   el WebSocket responde `{"type": "overloaded"}`.
3. **Árbol temporal**: se reconstruye el espacio del usuario en
   `tempfile.mkdtemp()`. Se aplica la prioridad: archivo activo > buffer sucio
   > versión guardada. Rutas inválidas heredadas se omiten.
4. **Sandbox**: se calcula el UID/GID del usuario, se cambia el dueño del
   árbol y se prepara un entorno mínimo.
5. **Compilación**: `asyncio.create_subprocess_exec` (sin shell), con
   `-Wall -g -std=gnu23 -D_USE_MATH_DEFINES`, includes de `lib/`, raíz
   temporal y carpeta del archivo. Se enlaza `utilidades.o` y `-lm`.
6. **Dependencias**: `find_c_dependencies` recorre los `#include` reales y
   compila solo los `.c` usados; los headers se validan con `realpath` para
   que no escapen del directorio temporal.
7. **Salida**: se recorta a 256 KB y se limpian las rutas absolutas de los
   mensajes de GCC.
8. **Ejecución**: PTY (`pty.openpty`), modo no bloqueante, `TIOCSCTTY`,
   `RLIMIT_*`, timeout de pared y límite de salida.
9. **Limpieza**: `cleanup_process` mata el grupo (`killpg`), cierra el PTY,
   borra el árbol temporal y libera el cupo. Es idempotente.

---

## 7. Seguridad y validación de datos

Esta sección es la parte central del documento. El diseño asume que **toda
entrada del cliente es hostil**, incluido el código C que se compila y el
contenido de los archivos.

### 7.1. Principios

1. **Defensa en profundidad**: validación en Nginx, en el handler, en la capa
   de datos y en el sandbox.
2. **Mínimo privilegio**: Nginx sin privilegios, contenedor de API con
   capacidades mínimas, programas con UID propio.
3. **Fallo cerrado** (*fail closed*): si Redis o Turnstile no responden, se
   rechaza la operación en lugar de permitirla.
4. **No confiar en el cliente**: tamaños, tipos, rutas, roles y pertenencia a
   cursos se verifican en el servidor.
5. **No filtrar información**: mensajes genéricos, sin trazas, sin rutas
   internas y sin distinguir usuario inexistente de clave incorrecta.

### 7.2. Autenticación

#### Hash de contraseñas

- Algoritmo: **PBKDF2-HMAC-SHA256** con **600.000 iteraciones**.
- Salt aleatorio de 16 bytes por usuario (`secrets.token_hex(16)`).
- Formato almacenado: `pbkdf2_sha256$<iteraciones>$<hex>`.
- Los hashes antiguos (hex, 100.000 iteraciones) se aceptan y se **migran
  automáticamente** en el siguiente login exitoso.
- Comparación con `hmac.compare_digest` (tiempo constante).
- Si el usuario no existe, se ejecuta `burn_password_check` con un hash
  ficticio para que el tiempo de respuesta no revele qué cuentas existen.
- Se rechazan contraseñas de más de 128 caracteres antes de calcular PBKDF2,
  para evitar un ataque de denegación de servicio por CPU.

#### Política de contraseñas

`validate_password_strength` exige:

- longitud entre `PASSWORD_MIN_LENGTH` (8 por defecto) y 128;
- sin espacios al inicio ni al final;
- al menos una letra (incluye acentos y `ñ`);
- al menos un carácter que no sea letra (número o símbolo);
- al menos 4 caracteres distintos;
- que no esté en la lista negra de contraseñas comunes;
- que no contenga el nombre de usuario ni la parte local del email.

`password_strength_score` calcula una entropía aproximada solo para la barra
visual del navegador; la validación real es la anterior.

#### Bloqueo por intentos fallidos

- Se registran **todos** los intentos en `login_history` (éxito y fallo, con
  IP y user-agent).
- Ventana: `AUTH_LOCKOUT_MINUTES` (15 por defecto).
- Límite por cuenta: `AUTH_MAX_FAILED_ATTEMPTS` (5).
- Límite por IP: `AUTH_MAX_FAILED_ATTEMPTS_PER_IP` (30, más alto porque un
  laboratorio comparte NAT).
- Se aplica el bloqueo **antes** de calcular el hash (ahorra CPU).
- La respuesta `429` incluye `Retry-After` y los segundos restantes.

#### Captcha

- Por defecto, **ALTCHA** (`backend/captcha.py`): prueba de trabajo que
  genera y verifica la propia API, sin servicios de terceros
  (`CAPTCHA_PROVIDER=altcha`).
- **Cloudflare Turnstile** es opcional (`CAPTCHA_PROVIDER=turnstile`). Se activa
  solo si existen `CLOUDFLARE_TURNSTILE_SITE_KEY` y
  `CLOUDFLARE_TURNSTILE_SECRET_KEY`.
- El frontend recibe la site key en `GET /api/config`.
- El backend valida el token contra
  `https://challenges.cloudflare.com/turnstile/v0/siteverify` con timeouts
  cortos (5 s de conexión, 8 s de petición).
- Se valida localmente que el token sea un string no vacío de hasta 2 KB.
- Ante error de red se **rechaza** el login (*fail closed*).
- Sin claves configuradas se omite, para no bloquear desarrollo ni tests.

#### Códigos de registro

- El registro público requiere un código vigente (`registration_codes`).
- Un código puede tener vencimiento (`expires_at`) y cupo (`max_uses`).
- El consumo es transaccional con `SELECT ... FOR UPDATE`: dos registros
  simultáneos no pueden usar el mismo último cupo.
- Los códigos se administran con `./gestionar.sh`.

### 7.3. Sesiones

#### Generación y almacenamiento

- Token: `secrets.token_urlsafe(32)` (~256 bits de entropía).
- En **Redis** se guarda **solo el SHA-256 del token**, nunca el token en
  claro. Un dump de Redis no permite reutilizar sesiones.
- Claves:
  - `c23:sess:<sha256(token)>` → JSON de la sesión con TTL.
  - `c23:user_sess:<id>` → set de hashes para cerrar todas las sesiones.
- Sin `REDIS_URL`, se usa un diccionario en memoria (solo desarrollo/tests).

#### Expiración

- **Absoluta**: `SESSION_MAX_AGE_HOURS` (6 h por defecto) desde la creación.
- **Por inactividad**: `SESSION_IDLE_MINUTES` (120 min por defecto).
- En Redis, el TTL modela la inactividad y el campo `created` permite aplicar
  el máximo absoluto aunque el TTL se renueve.
- En memoria se usa `time.monotonic()` para que un ajuste del reloj (NTP) no
  extienda ni acorte sesiones de forma extraña.

#### Cookie

- Nombre: `c23_session`.
- Firmada con `COOKIE_SECRET`.
- `HttpOnly`: JavaScript no puede leerla (mitiga robo por XSS).
- `SameSite=Strict`: no se envía en peticiones cross-site (mitiga CSRF).
- `Secure` cuando `COOKIE_SECURE=true` (obligatorio en producción con HTTPS).
- También se acepta `Authorization: Bearer <token>` para clientes/API.

#### Invalidación

- Logout borra la sesión y la cookie.
- Cambio de contraseña invalida **todas** las sesiones del usuario, salvo la
  actual si corresponde.
- Un docente o admin que resetea una contraseña cierra las sesiones del
  afectado.
- Al restaurar la base, `gestionar.sh` vacía Redis para que no queden sesiones
  apuntando a usuarios inexistentes.

### 7.4. Autorización

Los roles son `student`, `teacher` y `admin`. `require_roles` devuelve `401`
si no hay sesión y `403` si el rol no alcanza.

| Operación | Regla |
|---|---|
| Archivos propios | Solo el dueño (`user_id` de la sesión) |
| Compartir archivo | Solo el alumno dueño; se asocia a su curso |
| Ver archivos compartidos | Docente de un curso del alumno |
| Resetear clave de alumno | Docente que comparte curso con el alumno, y el objetivo debe seguir siendo `student` |
| Administración de usuarios/cursos | `admin` |
| Ejecutar archivo compartido | Docente del curso; se ejecuta con los archivos y UID del alumno, en modo lectura |

Controles adicionales:

- Un docente **no** puede inyectar buffers al ejecutar un archivo compartido:
  se usa el contenido guardado del alumno.
- El cambio de contraseña por docente queda auditado en
  `password_reset_audit` (actor, objetivo, curso, IP, user-agent, fecha).
- El listado de archivos compartidos se filtra por cursos del docente, no por
  un id que mande el cliente.

### 7.5. Validación de datos de entrada

#### Cuerpo JSON

`BaseHandler.json_body()`:

- decodifica UTF-8;
- si el JSON es inválido, devuelve `{}` (nunca lanza un 500);
- si el resultado no es un objeto, devuelve `{}`.

Luego cada handler valida campo por campo. `body_str` solo acepta strings; si
llega un número, `null` u objeto, usa el valor por defecto.

#### Enteros e identificadores

`parse_int` convierte sin lanzar y devuelve `None` si el valor no es un entero.
Los handlers responden `400` ante ids inválidos. Los `cols`/`rows` del
WebSocket se acotan con `clamp_int` (10–300 y 5–200).

#### Rutas de archivos

`normalize_user_path` es la única puerta para rutas de usuario. Rechaza:

- rutas absolutas (`/`, `~`);
- segmentos `..`, `.` o vacíos;
- más de 16 niveles;
- más de 512 caracteres;
- caracteres de control, `\`, `/`, `:`, `*`, `?`, `"`, `<`, `>`, `|`;
- segmentos con espacios al inicio o al final.

Devuelve una ruta relativa normalizada con `/`. En el sandbox se vuelve a
validar cada ruta antes de unirla con `os.path.join`, y `is_inside` usa
`realpath` para comprobar que un `#include` no escape del directorio temporal.

#### Tamaños y cuotas

- Cuerpo HTTP: `MAX_BODY_SIZE_MB` (2 MB).
- Archivo individual: `MAX_FILE_SIZE_KB` (512 KB).
- Archivos por usuario: `MAX_FILES_PER_USER` (1000).
- Archivos abiertos en el editor: `MAX_OPEN_FILES` (5).
- Mensaje WebSocket: mismo límite que el cuerpo HTTP.
- Entrada de terminal: 4 KB por mensaje.
- Salida de compilación: 256 KB.
- Salida de programa: `RUN_MAX_OUTPUT_KB` (1024 KB); al superarlo se corta.

#### CSV de inscripción

`enrollment_csv.py` valida:

- codificación y separador (`,` o `;`);
- cabecera opcional;
- columnas `email` y `curso_nombre_corto`;
- emails con formato razonable;
- filas vacías o incompletas se reportan, no se aplican a ciegas.

La inscripción se hace por email y nombre corto de curso, no por ids que el
cliente pueda inventar.

#### SQL

Todas las consultas usan parámetros (`%s`) con psycopg2. Los pocos fragmentos
dinámicos son listas blancas internas (por ejemplo, columnas de orden), nunca
texto del usuario. Los `LIKE` escapan `%`, `_` y `\` con `_like_prefix`.

#### Respuestas de error

`write_error` reemplaza cualquier `5xx` por `"Error interno del servidor."` y
conserva la razón HTTP para los `4xx`. Nunca se envían trazas, rutas internas
ni mensajes de PostgreSQL al cliente.

### 7.6. Sandbox de compilación y ejecución

#### Aislamiento por UID

- Cuando la API corre como root (Docker), cada usuario recibe un UID/GID
  determinístico:
  `SANDBOX_UID_BASE + (id_usuario % SANDBOX_UID_RANGE)`.
- Por defecto: base 10000, rango 50000 (dentro de los UIDs sin privilegios de
  Docker).
- `extra_groups=[]` evita heredar grupos privilegiados.
- El árbol temporal se cambia de dueño con `chown_tree`; no se siguen enlaces
  simbólicos (`follow_symlinks=False`).

#### Límites del compilador

| Límite | Valor |
|---|---|
| Tiempo de pared | `COMPILE_TIMEOUT_SECONDS` (20 s) |
| CPU | `RLIMIT_CPU` = timeout de compilación |
| Memoria virtual | `RLIMIT_AS` = 1 GB |
| Tamaño de archivo | `RLIMIT_FSIZE` = 64 MB |
| Core dumps | `RLIMIT_CORE` = 0 |
| Sesión | `os.setsid()` para poder matar el grupo |

#### Límites del programa

| Límite | Valor |
|---|---|
| Tiempo de pared | `RUN_TIMEOUT_SECONDS` (120 s) |
| CPU | `RUN_CPU_SECONDS` (5 s) |
| Memoria virtual | `RUN_MEMORY_MB` (128 MB) |
| Tamaño de archivo | `RLIMIT_FSIZE` = 5 MB |
| Archivos abiertos | `RLIMIT_NOFILE` = 64 |
| Procesos (con UID propio) | `RUN_MAX_PROCESSES` (32) |
| Core dumps | 0 |
| Salida | `RUN_MAX_OUTPUT_KB` (1024 KB) |

#### Entorno

`sandbox_env` construye un entorno mínimo con lista blanca:

- `PATH`, `HOME`, `TMPDIR`, `TERM`, `LANG`;
- solo algunas variables `LC_*` si existen.

**No se copia `os.environ`**: el programa no ve `DATABASE_URL`,
`COOKIE_SECRET`, `REDIS_URL` ni claves de Turnstile.

#### Ejecución sin shell

- GCC y el programa se lanzan con `create_subprocess_exec` / `Popen` y una
  lista de argumentos. No hay `shell=True`, así que el nombre de archivo o el
  código no pueden inyectar comandos.
- El binario se guarda como `ejecutable_c23` dentro del temporal y no se
  muestra en el explorador.
- Los mensajes de GCC se limpian de rutas absolutas antes de enviarse.

#### Sin red (seccomp)

- GCC y cada programa cargan, entre `fork` y `exec`, un filtro seccomp
  (`backend/apps/ide/netfilter.py`) que hace fallar `socket()` para toda familia que no
  sea `AF_UNIX`, y las syscalls de `io_uring`. No requiere permisos: lo aplica
  el propio proceso con `PR_SET_NO_NEW_PRIVS` y lo heredan sus hijos.
- El programa BPF se arma una vez al arrancar con libseccomp y en el hijo
  solo se llaman dos `prctl`. Si el filtro no se puede cargar con el sandbox
  activo, no se ejecuta nada (falla cerrado) y el panel lo indica.
- Hasta 0.1.1 se usaba `unshare(CLONE_NEWNET)`, que sin `CAP_SYS_ADMIN`
  fallaba en silencio: los programas tenían red (PostgreSQL, Redis, la API e
  internet).
- Los programas corren con `nice 10` y `oom_score_adj=1000`: ceden CPU a la
  API y, si falta memoria, el kernel los mata primero.

#### Concurrencia y capacidad (`backend/apps/ide/capacity.py`)

- `MAX_CONCURRENT_RUNS_PER_USER = 1`: una ejecución por usuario.
- `MAX_CONCURRENT_RUNS = 150`: programas vivos (compilando, ejecutando o
  esperando entrada). Uno esperando entrada ocupa ~0,5–1,5 MB y nada de CPU.
- `MAX_CONCURRENT_COMPILES` (0 = 2 por núcleo del contenedor): las
  compilaciones de más esperan en cola hasta `COMPILE_QUEUE_TIMEOUT_SECONDS`.
- Pool de PostgreSQL con espera: un semáforo de `DB_POOL_MAX` (20) hace
  esperar hasta `DB_POOL_TIMEOUT_SECONDS`; después `DatabaseBusy` → 503
  `{"overloaded": true}`. Los hilos del executor son `DB_POOL_MAX - 1`, así
  que junto con el hilo principal nunca piden más conexiones que las que hay.
- WebSocket: ping cada `WS_PING_INTERVAL_SECONDS` (30) y hasta
  `MAX_WS_PER_USER` (6) terminales por usuario (cierre 4429).
- El frontend muestra un aviso general "Sistema sobrecargado" ante 503 o el
  mensaje `overloaded`, y "El servidor no responde" ante 502/504.
- `/admin` → **Sistema** → **Estado del sistema** (`GET /api/admin/system`):
  uso frente a cada límite, rechazos por sobrecarga desde el arranque y
  estado del sandbox, con un nivel normal / exigido / sobrecargado.
- Medido en un contenedor de 2 CPU y 2 GB: 100 alumnos ejecutando a la vez
  arrancan en ≤3 s (p95) con 53 MB de memoria; con 200, los primeros 150
  ejecutan (≤4,8 s) y 50 reciben "sobrecargado"; 30 bucles infinitos a la vez
  dejan la API respondiendo en 6 ms de mediana (máx. 195 ms).

#### PTY y Ctrl+C

- Se usa un pseudo-terminal para que `scanf`, `getchar` y `ncurses` funcionen.
- `setsid` + `TIOCSCTTY` + `tcsetpgrp` hacen que Ctrl+C genere `SIGINT` en el
  proceso en primer plano (no un byte `0x03`).
- `interrupt` envía `SIGINT` al grupo; `stop`, timeout y cierre de conexión
  matan el grupo completo con `killpg`.

### 7.7. Infraestructura y red

- **Nginx sin privilegios** (`nginx-unprivileged`), escuchando en 8080.
- **Solo el frontend publica puerto**; la API, PostgreSQL y Redis no son
  accesibles desde el host.
- **Red interna sin gateway** para db/redis.
- **Proxy headers**: Nginx sobrescribe `X-Real-IP`, `X-Forwarded-For` y vacía
  `CF-Connecting-IP`. La API solo confía en ellos con
  `TRUST_PROXY_HEADERS=true`.
- **Contenedor de API**:
  - `no-new-privileges:true`;
  - `cap_drop: ALL` y solo `CHOWN`, `SETUID`, `SETGID`, `DAC_OVERRIDE`,
    `FOWNER`, `KILL`;
  - `pids_limit: 512`;
  - `/tmp` en tmpfs con `exec` (necesario para ejecutar los binarios).
- **Contenedor de frontend**: `read_only: true`, tmpfs para `/tmp` y caché de
  Nginx, sin capacidades.
- **Cabeceras de seguridad** (API y estáticos):
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: DENY`
  - `Referrer-Policy: same-origin`
  - `Permissions-Policy: camera=(), microphone=(), geolocation=()`
  - `Content-Security-Policy: frame-ancestors 'none'; object-src 'none'; base-uri 'self'`
  - `Strict-Transport-Security` cuando `COOKIE_SECURE=true`
- **`server_tokens off`** para no revelar la versión de Nginx.

### 7.8. Protección de secretos

- `.env` se genera con secretos aleatorios si no existe:
  - PostgreSQL y Redis: 24 bytes → 48 hex;
  - `COOKIE_SECRET`: 32 bytes → 64 hex.
- El archivo queda con permisos `600`.
- Los secretos **no se copian a la imagen**: se inyectan en tiempo de
  ejecución con `env_file`.
- `completar_env` solo agrega claves nuevas; no pisa las existentes.
- `gestionar.sh reinstalar --borrar-env` borra `.env` para forzar secretos
  nuevos en una instalación limpia.
- `start_docker.sh` no imprime secretos en el resumen final.

### 7.9. Auditoría y trazabilidad

- `login_history`: cada intento con usuario, IP, user-agent, éxito y fecha.
  Permite ver el último ingreso y alimentar el bloqueo.
- `password_reset_audit`: cada cambio de contraseña hecho por un docente,
  admin o la consola, con actor, objetivo, curso, IP y fecha.
- `./gestionar.sh auditoria-claves [usuario]` consulta ese historial.
- `execution_logs`: cada compilación y ejecución (estudiantes, docentes,
  administradores e invitados) con el código, la salida de gcc, el resultado
  de la compilación, el motivo de cierre, el código de salida y la duración.
  El registro se crea al empezar a compilar, así que también cuenta el cupo
  de ejecuciones de los invitados.
- `action_logs`: acciones de administración, de sesión y cuenta, de archivos
  (sin los guardados) y de docentes, con IP, navegador y un JSON de detalle.
- El panel `/admin` → **Bitácoras** muestra inicios de sesión, acciones,
  ejecuciones de usuarios, ejecuciones de invitados y restablecimientos de
  clave, con filtros y paginación en el servidor
  (`GET /api/admin/logs/<tipo>`, detalle en `/api/admin/logs/executions/<id>`).
- Retención: `LOG_RETENTION_DAYS` (180 días). La API purga ejecuciones,
  acciones e inicios de sesión una vez por día (`./gestionar.sh
  purgar-bitacoras [días]` para hacerlo a mano). La auditoría de contraseñas
  no se purga.
- Los errores internos se imprimen en el log del servidor, no en la respuesta.

### Bloqueos, soporte y notificaciones

- **Bloqueos** (`access_blocks`, `/api/admin/blocks`): por usuario (cierra sus
  sesiones), por IP (próximos ingresos; no alcanza a administradores) o por
  dispositivo de invitado (cierra sus sesiones). Se comprueban en login,
  registro e ingreso de invitados; la respuesta es un 403 genérico con
  `blocked: true` y el frontend ofrece el formulario de soporte. El motivo es
  interno.
- **Soporte** (`POST /api/support`, página `/soporte`): público, con captcha y
  `SUPPORT_MAX_TICKETS_PER_HOUR` por IP. Guarda IP, navegador, dispositivo y
  la cuenta que la persona indica. El panel (`/api/admin/support`) responde
  por mail o, sin mail, registra la respuesta enviada desde el correo del
  administrador (`mailto:`), y marca resuelto o reabre.
- **Notificaciones** (`backend/notifications.py`, SMTP): solo con `SMTP_HOST`,
  `MAIL_FROM` y `PUBLIC_BASE_URL` definidas (`MAIL_ENABLED`). Con mail activo,
  el registro deja la cuenta sin confirmar (`users.email_verified = false`)
  hasta abrir el enlace de `/verificar`, aparece "¿Olvidaste tu contraseña?"
  (enlace de un uso a `/restablecer`, vence en `PASSWORD_RESET_MINUTES`), los
  tickets reciben acuse y `SUPPORT_NOTIFY_EMAIL` un aviso. Los pedidos de
  enlace responden siempre lo mismo (no revelan si la cuenta existe) y se
  limitan a 3 por cuenta y hora. Los enlaces se arman con `PUBLIC_BASE_URL`,
  nunca con el encabezado `Host`.

### 7.10. Limitaciones conocidas

Estas son decisiones conscientes o mejoras pendientes; conviene tenerlas
presentes en una auditoría:

- **Sin cgroups/seccomp/AppArmor**: el aislamiento se apoya en UID, `RLIMIT`,
  redes y capabilities de Docker. Para un entorno hostil de verdad convendría
  agregar un perfil seccomp, cgroups v2 y, idealmente, ejecutar cada programa
  en un contenedor efímero.
- **La API corre como root dentro de su contenedor** para poder cambiar de
  UID. Está mitigado con `no-new-privileges`, capabilities mínimas y un
  contenedor sin acceso al host, pero no es lo mismo que no ser root.
- **TLS no está incluido**: se espera un proxy/terminador HTTPS delante. Con
  `COOKIE_SECURE=true` y HSTS la cookie no viaja en claro, pero el despliegue
  debe encargarse del certificado.
- **Captcha**: por defecto ALTCHA (libre, verificado por la propia API, sin
  terceros). Turnstile queda como opción; si se elige, en producción deben
  configurarse ambas claves.
- **Sesiones en memoria** si falta `REDIS_URL`: no funcionan con varias
  instancias y se pierden al reiniciar.
- **Bloqueo por IP compartido**: en aulas con NAT, 30 fallos pueden afectar a
  varios alumnos. El límite por cuenta es el control principal.
- **El sandbox no impide todo abuso de CPU**: los `RLIMIT`, `nice` y los cupos
  globales acotan el daño, pero muchos bucles infinitos a la vez se reparten la
  CPU y tardan más en llegar a su límite de 5 s (con 30 bucles en 2 núcleos,
  ~70 s). La API sigue respondiendo.
- **El sandbox comparte contenedor con la API**: el aislamiento es por UID,
  `RLIMIT`, seccomp y prioridad. Un contenedor ejecutor separado (sin red,
  con límites de cgroup propios) es el siguiente paso planificado.
- **La salida de GCC se recorta**: errores enormes pueden quedar truncados;
  es intencional para no agotar memoria ni el WebSocket.

---

## 8. Bibliotecas y dependencias

### 8.1. Backend (Python)

| Dependencia | Uso |
|---|---|
| **Tornado** (`python3-tornado`) | Servidor HTTP, `RequestHandler`, `WebSocketHandler`, `AsyncHTTPClient`, `IOLoop` |
| **psycopg2** (`python3-psycopg2`) | Driver PostgreSQL y `ThreadedConnectionPool` |
| **Biblioteca estándar** | `hashlib`, `hmac`, `secrets`, `json`, `re`, `math`, `urllib`, `asyncio`, `subprocess`, `pty`, `resource`, `signal`, `fcntl`, `termios`, `tempfile`, `shutil` |

El cliente de Redis (`backend/redis_client.py`) es propio: implementa el
protocolo **RESP2** sobre sockets, sin dependencias externas. Soporta las
operaciones usadas (`SET`, `GET`, `DEL`, `EXPIRE`, `SADD`, `SREM`, `SMEMBERS`,
`PING`) y valida las respuestas.

### 8.2. Frontend

| Dependencia | Uso | Origen |
|---|---|---|
| **Monaco Editor** 0.45.0 | Editor de código | CDN jsDelivr |
| **xterm.js** 5.5.0 + `addon-fit` 0.10.0 | Terminal interactiva | CDN jsDelivr |
| **web-tree-sitter** + `tree-sitter-c` | Chequeo de sintaxis en el navegador | WASM (CDN/archivos locales) |
| **@wasm-fmt/clang-format** | Formateo de C en el navegador | WASM |
| `app.js`, `formatter.js`, `syntax-checker.js` | Lógica propia, sin framework | Repositorio |

El frontend no usa Node ni un paso de build: son archivos estáticos servidos
por Nginx.

### 8.3. C

- **GCC 14** con `-std=gnu23`.
- `build-essential` y `make` para compilar `libutilidades.a`.
- `utilidades.h` / `utilidades.c` proveen funciones de apoyo del curso.

### 8.4. Infraestructura

- Docker + Docker Compose.
- PostgreSQL 16 Alpine, Valkey 8.1 Alpine (fork libre de Redis, BSD-3).
- Nginx 1.27 Alpine (variante *unprivileged*).
- Ubuntu 24.04 como base de la API.

---

## 9. Configuración por variables de entorno

Todas se leen de `.env` (raíz del repositorio) o del entorno del proceso. Las
variables del entorno tienen prioridad sobre el archivo.

### 9.1. Servidor y sesiones

| Variable | Default | Descripción |
|---|---|---|
| `PORT` | `8080` | Puerto interno de la API |
| `BIND_ADDRESS` | `0.0.0.0` | Interfaz de escucha |
| `PORT_AUTO_INCREMENT` | `true` | Prueba puertos siguientes si está ocupado |
| `COOKIE_SECRET` | aleatorio | Firma de cookies; si falta, se genera al iniciar |
| `COOKIE_SECURE` | `false` | Cookie `Secure` + HSTS (activar con HTTPS) |
| `SESSION_MAX_AGE_HOURS` | `6` | Duración absoluta de la sesión |
| `SESSION_IDLE_MINUTES` | `120` | Inactividad máxima |
| `GUEST_SESSION_HOURS` | `4` | Duración absoluta de la sesión de invitado (no se renueva con la actividad) |
| `GUEST_MAX_EXECUTIONS` | `200` | Ejecuciones por código y dispositivo de invitado (contadas en `execution_logs`) |
| `LOG_RETENTION_DAYS` | `180` | Días que se conservan las bitácoras |
| `REDIS_URL` | vacío | Si está, sesiones en Redis; si no, memoria |
| `TRUST_PROXY_HEADERS` | `false` | Confiar en `X-Real-IP`/`X-Forwarded-For` |
| `ALLOWED_ORIGINS` | vacío | Orígenes extra permitidos para WebSocket |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASSWORD` | vacío / `587` | Servidor SMTP para las notificaciones |
| `SMTP_SECURITY` | `starttls` | `starttls`, `ssl` o `none` |
| `MAIL_FROM` / `MAIL_FROM_NAME` | vacío / `asado` | Remitente de los mails |
| `PUBLIC_BASE_URL` | vacío | URL pública de asado para los enlaces de los mails |
| `SUPPORT_NOTIFY_EMAIL` | vacío | Recibe un aviso por cada ticket nuevo |
| `SOURCE_CODE_URL` | vacío | Enlace "Código fuente" del inicio y de "Acerca de" (AGPL) |
| `TIMEZONE` | `America/Argentina/Buenos_Aires` | Zona horaria de la plataforma (fechas, filtros por día, vencimientos) |
| `REGISTRATION_CONTACT_EMAIL` | vacío | Email para pedir códigos de registro, en el inicio sin sesión |
| `EMAIL_VERIFY_HOURS` / `PASSWORD_RESET_MINUTES` | `24` / `60` | Vigencia de los enlaces |
| `SUPPORT_MAX_TICKETS_PER_HOUR` | `5` | Tickets por IP por hora |

### 9.2. Límites y validación

| Variable | Default | Descripción |
|---|---|---|
| `MAX_BODY_SIZE_MB` | `2` | Cuerpo HTTP/WebSocket máximo |
| `MAX_FILE_SIZE_KB` | `512` | Tamaño máximo de un archivo del IDE |
| `MAX_FILES_PER_USER` | `1000` | Cuota de archivos por usuario |
| `MAX_OPEN_FILES` | `5` | Pestañas abiertas en el editor |
| `DB_POOL_MAX` | `20` | Conexiones máximas a PostgreSQL |
| `DB_POOL_TIMEOUT_SECONDS` | `10` | Espera por una conexión libre antes del 503 |

### 9.3. Sandbox

| Variable | Default | Descripción |
|---|---|---|
| `SANDBOX_ENABLED` | `true` | Aislamiento por UID |
| `SANDBOX_UID_BASE` | `10000` | Primer UID del rango |
| `SANDBOX_UID_RANGE` | `50000` | Tamaño del rango |
| `COMPILE_TIMEOUT_SECONDS` | `20` | Tiempo máximo de GCC |
| `RUN_TIMEOUT_SECONDS` | `120` | Tiempo de pared del programa |
| `RUN_CPU_SECONDS` | `5` | CPU real (`RLIMIT_CPU`) |
| `RUN_MEMORY_MB` | `128` | Memoria virtual |
| `RUN_MAX_PROCESSES` | `32` | Procesos por UID de sandbox |
| `RUN_MAX_OUTPUT_KB` | `1024` | Salida máxima |
| `MAX_CONCURRENT_RUNS_PER_USER` | `1` | Ejecuciones simultáneas por usuario |
| `MAX_CONCURRENT_RUNS` | `150` | Programas vivos en todo el servidor |
| `MAX_CONCURRENT_COMPILES` | `0` | Compilaciones simultáneas (0 = 2 por núcleo) |
| `COMPILE_QUEUE_TIMEOUT_SECONDS` | `15` | Espera máxima en la cola de compilación |
| `SANDBOX_NETWORK_FILTER` | `true` | Sin red para GCC y los programas (seccomp) |
| `WS_PING_INTERVAL_SECONDS` | `30` | Ping del WebSocket |
| `MAX_WS_PER_USER` | `6` | Terminales abiertas por usuario |
| `API_CPUS` / `API_MEMORY_LIMIT` / `API_PIDS_LIMIT` / `API_TMP_SIZE` | `0` / `0` / `4096` / `512m` | Límites de Docker del contenedor de la API (0 = sin límite) |

### 9.4. Autenticación

| Variable | Default | Descripción |
|---|---|---|
| `AUTH_MAX_FAILED_ATTEMPTS` | `5` | Fallos por cuenta antes del bloqueo |
| `AUTH_MAX_FAILED_ATTEMPTS_PER_IP` | `30` | Fallos por IP |
| `AUTH_LOCKOUT_MINUTES` | `15` | Duración del bloqueo |
| `PASSWORD_MIN_LENGTH` | `8` | Longitud mínima (mínimo permitido: 6) |
| `CLOUDFLARE_TURNSTILE_SITE_KEY` | vacío | Activa Turnstile junto con la secreta |
| `CLOUDFLARE_TURNSTILE_SECRET_KEY` | vacío | Secreto de validación |
| `ALLOW_REGISTRATION` | `true` | Registro público con código |
| `SEED_DEMO_USERS` | `false` | Usuarios de demostración (nunca en producción) |
| `INITIAL_ADMIN_USERNAME` | `admin` | Admin inicial opcional |
| `INITIAL_ADMIN_EMAIL` | `admin@localhost` | Email del admin inicial |
| `INITIAL_ADMIN_PASSWORD` | vacío | Si se define, crea el admin al iniciar |

### 9.5. Base de datos

| Variable | Default | Descripción |
|---|---|---|
| `DATABASE_URL` | — | `postgresql://usuario:clave@host:5432/base` (obligatoria) |
| `POSTGRES_DB` | `c23ide` | Base creada por el contenedor |
| `POSTGRES_USER` | `c23user` | Usuario de PostgreSQL |
| `POSTGRES_PASSWORD` | — | Obligatoria; la genera `start_docker.sh` |
| `REDIS_PASSWORD` | — | Obligatoria; la genera `start_docker.sh` |

---

## 10. Operación y mantenimiento

### 10.1. Instalación

```bash
./start_docker.sh
```

Crea `.env` con secretos, prepara `datos_docker/`, construye las imágenes,
espera el healthcheck de la API y pide los datos del administrador si la base
no tiene ninguno.

### 10.2. Administración

```bash
./gestionar.sh ayuda
```

Comandos principales:

- usuarios: `crear-admin`, `reset-password`, `cerrar-sesiones`,
  `listar-usuarios`, `auditoria-claves`;
- cursos: `inscribir-csv`;
- códigos: `listar-codigos`, `crear-codigo`, `activar-codigo`,
  `desactivar-codigo`;
- base: `backup-db`, `restaurar-db`;
- servicios: `estado`, `logs`, `reiniciar`, `detener`, `reinstalar`.

### 10.3. Respaldos

- `backup-db` ejecuta `pg_dump --clean --if-exists` dentro del contenedor y
  comprime en `datos_docker/backups/` con permisos `600`.
- `restaurar-db` detiene la API, aplica el SQL con `ON_ERROR_STOP`, la vuelve a
  iniciar y vacía Redis para invalidar sesiones.
- También conviene respaldar `.env` (sin versionarlo) y, si se usan, los
  archivos de `datos_docker/`.

### 10.4. Pruebas

```bash
make test          # o ./scripts/pruebas.sh
SIN_REDIS=1 ./scripts/pruebas.sh   # sesiones en memoria
```

El script levanta PostgreSQL y Redis efímeros en loopback, con puertos
aleatorios, y los elimina al terminar (`trap`). Requiere `gcc-14`,
`python3-tornado`, `python3-psycopg2` y `python3-websockets` en el host.

### 10.5. Actualización

1. Respaldar la base y `.env`.
2. Traer la nueva versión.
3. `./start_docker.sh`: `completar_env` agrega variables nuevas y las
   migraciones se aplican solas (con advisory lock).
4. Revisar los logs (`./gestionar.sh logs api`).

---

## 11. Checklist de despliegue seguro

- [ ] `COOKIE_SECURE=true` y HTTPS terminado en un proxy de confianza.
- [ ] `COOKIE_SECRET`, `POSTGRES_PASSWORD` y `REDIS_PASSWORD` aleatorios y
      distintos de los de ejemplo.
- [ ] `SEED_DEMO_USERS=false`.
- [ ] `INITIAL_ADMIN_PASSWORD` vacío; admin creado por consola.
- [ ] Turnstile configurado (`SITE_KEY` + `SECRET_KEY`).
- [ ] `TRUST_PROXY_HEADERS=true` **solo** si hay un proxy propio delante.
- [ ] `ALLOWED_ORIGINS` con el dominio real si se sirve desde otro host.
- [ ] `.env` con permisos `600` y fuera de cualquier repositorio/backup
      público.
- [ ] `datos_docker/` con permisos restrictivos y respaldos probados.
- [ ] Límites (`RUN_*`, `MAX_*`) ajustados a la capacidad del servidor.
- [ ] Monitoreo de logs y del healthcheck de la API.
- [ ] Revisar `login_history` y `password_reset_audit` periódicamente.
- [ ] Actualizar la imagen base y las dependencias del sistema.

---

## Apéndice: algoritmos de grafos del Visualizador

Pseudocódigo de los algoritmos que anima el Visualizador Algoritmos y Estructuras. La
implementación está en `frontend/src/apps/visualizador-ae/utils/graphEngine.js`.

Todos trabajan sobre **listas de adyacencia**: `G.ady[u]` es la lista de los adyacentes de `u`, en el
orden en que se agregaron las aristas, y ese orden define el del recorrido. En un grafo no dirigido
cada arista está en las dos listas. En uno ponderado, cada elemento de la lista guarda también el
peso `w`. `V` es la cantidad de vértices y `E`, la de aristas.

### Recorrido en anchura (BFS)

Usa una cola y no es recursivo. Se distinguen dos marcas:

- **descubierto**: el vértice ya entró en la cola. Evita encolarlo dos veces.
- **visitado**: el vértice salió de la cola y se hizo con él la operación del recorrido (por
  ejemplo, mostrarlo).

```
BFS(G, origen)
    para cada vértice v de G
        descubierto[v] ← falso
        visitado[v] ← falso

    descubierto[origen] ← verdadero
    encolar(cola, origen)

    mientras cola no esté vacía
        u ← desencolar(cola)
        visitar(u)
        visitado[u] ← verdadero
        para cada v en G.ady[u]
            si no descubierto[v]
                descubierto[v] ← verdadero
                encolar(cola, v)
```

Costo: O(V + E). Visita solo los vértices alcanzables desde el origen.

### Recorrido en profundidad (DFS)

Recursivo, con una lista de visitados. La pila es la de las llamadas.

```
DFS(G, origen)
    para cada vértice v de G
        visitado[v] ← falso
    DFS_visitar(G, origen, visitado)

DFS_visitar(G, u, visitado)
    visitado[u] ← verdadero
    visitar(u)
    para cada v en G.ady[u]
        si no visitado[v]
            DFS_visitar(G, v, visitado)
```

Costo: O(V + E). Visita solo los vértices alcanzables desde el origen.

### Camino con menos aristas entre dos vértices

Es BFS con una tabla: al descubrir un vértice se anota su **distancia** desde el origen (cantidad de
aristas) y el **anterior**, desde el que se llegó. No tiene en cuenta los pesos.

```
CAMINO_MENOS_ARISTAS(G, origen, destino)
    para cada vértice v de G
        descubierto[v] ← falso
        distancia[v] ← ∞
        anterior[v] ← NULO

    descubierto[origen] ← verdadero
    distancia[origen] ← 0
    encolar(cola, origen)

    mientras cola no esté vacía y no descubierto[destino]
        u ← desencolar(cola)
        para cada v en G.ady[u]
            si no descubierto[v]
                descubierto[v] ← verdadero
                distancia[v] ← distancia[u] + 1
                anterior[v] ← u
                encolar(cola, v)

    si no descubierto[destino]
        devolver "no hay camino"
    devolver RECONSTRUIR_CAMINO(anterior, destino)
```

BFS descubre los vértices en orden de distancia, así que la del destino ya es la mínima cuando se lo
descubre y no hace falta seguir. La animación corta en ese momento, sin terminar la lista de `u`.

Costo: O(V + E).

### Reconstrucción del camino

La usan el camino con menos aristas y Dijkstra. Recorre la tabla desde el destino hacia el origen, el
único vértice del camino sin anterior.

```
RECONSTRUIR_CAMINO(anterior, destino)
    camino ← lista vacía
    v ← destino
    mientras v ≠ NULO
        insertar v al principio de camino
        v ← anterior[v]
    devolver camino
```

Costo: O(V).

### Caminos mínimos: Dijkstra

Requiere un grafo ponderado **sin pesos negativos**. El vértice de menor distancia se busca con un
recorrido lineal de la tabla, sin cola de prioridad.

```
DIJKSTRA(G, origen)
    para cada vértice v de G
        visitado[v] ← falso
        d[v] ← ∞
        anterior[v] ← NULO
    d[origen] ← 0

    repetir
        u ← MENOR_NO_VISITADO(G, d, visitado)
        si u = NULO
            terminar
        visitado[u] ← verdadero              // d[u] ya es definitiva
        para cada (v, w) en G.ady[u]
            si no visitado[v] y d[u] + w < d[v]
                d[v] ← d[u] + w
                anterior[v] ← u

    devolver d, anterior

MENOR_NO_VISITADO(G, d, visitado)
    menor ← NULO
    para cada vértice v de G
        si no visitado[v] y d[v] < ∞
            si menor = NULO o d[v] < d[menor]
                menor ← v
    devolver menor
```

`MENOR_NO_VISITADO` devuelve `NULO` cuando no quedan vértices por visitar o los que quedan no son
alcanzables (`d = ∞`). Con distancias iguales elige el vértice que se agregó primero al grafo. El
camino a un destino es `RECONSTRUIR_CAMINO(anterior, destino)` si `d[destino] < ∞`; si no, no hay
camino.

Costo: O(V² + E), que es O(V²) porque no hay aristas repetidas.

---

## Apéndice: tablas hash del Visualizador

Pseudocódigo de las operaciones que anima el Visualizador Algoritmos y Estructuras. La implementación
está en `frontend/src/apps/visualizador-ae/utils/hashEngine.js`.

`T` es una tabla de `m` casillas, de 0 a m − 1, con `n` claves enteras sin repetidos. La función de
hash es `h(k) = k mod m`, siempre entre 0 y m − 1. El **factor de carga** es `α = n / m`; las lápidas
no cuentan.

### Encadenamiento

`T[i]` apunta al primer nodo de una lista enlazada simple, o es `NULO`.

```
BUSCAR(T, k)
    nodo ← T[h(k)]
    mientras nodo ≠ NULO y nodo.clave ≠ k
        nodo ← nodo.siguiente
    devolver nodo                              // NULO si no está

INSERTAR(T, k)
    i ← h(k)
    anterior ← NULO
    nodo ← T[i]
    mientras nodo ≠ NULO
        si nodo.clave = k
            terminar                           // ya está
        anterior ← nodo
        nodo ← nodo.siguiente
    nuevo ← crear nodo con clave k y siguiente NULO
    si anterior = NULO
        T[i] ← nuevo
    si no
        anterior.siguiente ← nuevo
    n ← n + 1
    si n / m > umbral
        REDIMENSIONAR(T)

ELIMINAR(T, k)
    i ← h(k)
    anterior ← NULO
    nodo ← T[i]
    mientras nodo ≠ NULO y nodo.clave ≠ k
        anterior ← nodo
        nodo ← nodo.siguiente
    si nodo = NULO
        terminar                               // no está
    si anterior = NULO
        T[i] ← nodo.siguiente
    si no
        anterior.siguiente ← nodo.siguiente
    liberar nodo
    n ← n − 1
```

### Direccionamiento abierto con sondeo lineal

Cada casilla está vacía, tiene una clave o tiene una **lápida**, la marca de una clave eliminada. Una
casilla vacía corta el sondeo; una lápida, no.

```
BUSCAR(T, k)
    para j desde 0 hasta m − 1
        i ← (h(k) + j) mod m
        si T[i] está vacía
            devolver NO_ESTÁ
        si T[i] no es lápida y T[i] = k
            devolver i
    devolver NO_ESTÁ

INSERTAR(T, k)
    libre ← NINGUNA
    para j desde 0 hasta m − 1
        i ← (h(k) + j) mod m
        si T[i] está vacía
            si libre = NINGUNA
                libre ← i
            cortar el ciclo
        si T[i] es lápida
            si libre = NINGUNA
                libre ← i                      // se reusa, pero k puede estar más adelante
        si no, si T[i] = k
            terminar                           // ya está
    T[libre] ← k
    n ← n + 1
    si n / m > umbral
        REDIMENSIONAR(T)

ELIMINAR(T, k)
    i ← BUSCAR(T, k)
    si i ≠ NO_ESTÁ
        T[i] ← LÁPIDA
        n ← n − 1
```

El umbral es siempre menor que 1, así que al insertar hay al menos una casilla sin clave.

### Redimensión

```
REDIMENSIONAR(T)
    m' ← tamaño elegido, con m' > m              // sugerido: el primo siguiente a 2m
    T' ← tabla de m' casillas vacías
    para cada casilla i de T, de 0 a m − 1
        para cada clave k de T[i]              // las lápidas no se copian
            ubicar k en T' con h(k) = k mod m'
    T ← T'
    m ← m'
```

La tabla empieza con 3 casillas y, con los tamaños sugeridos, crece a 7, 17, 37 y 79. El visualizador
admite cualquier tamaño mayor que el actual, hasta 100 casillas. Si con el elegido α sigue por encima del
umbral, la próxima inserción vuelve a redimensionar.

### Costos

| Operación | Promedio | Peor caso |
|---|---|---|
| Buscar, insertar y eliminar con encadenamiento | O(1 + α) | O(n) |
| Buscar, insertar y eliminar con sondeo lineal | O(1) con α acotado y pocas lápidas | O(m) |
| Redimensionar | O(n + m) | O(m + n²) con sondeo lineal |

El costo promedio supone que h reparte las claves de manera uniforme. Si el tamaño al menos se
duplica en cada redimensión, su costo se reparte entre las inserciones: O(1) amortizado en promedio. Con
tamaños apenas mayores que el actual eso se pierde.

---

## Apéndice: glosario

- **IOLoop**: bucle de eventos de Tornado.
- **Handler**: clase que atiende una ruta HTTP o un WebSocket.
- **Turnstile**: captcha invisible de Cloudflare.
- **PBKDF2**: función de derivación de claves lenta, usada para hashear
  contraseñas.
- **Salt**: valor aleatorio por usuario que evita rainbow tables.
- **Sandbox**: entorno restringido donde se compilan y ejecutan los programas.
- **RLIMIT**: límite de recursos impuesto por el kernel de Linux.
- **PTY**: pseudo-terminal; permite programas interactivos.
- **RESP2**: protocolo de texto de Redis.
- **Fail closed**: ante una falla, denegar en lugar de permitir.

---

*Última actualización: diciembre de 2026.*
