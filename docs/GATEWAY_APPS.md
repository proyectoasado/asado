# Gateway de apps — contrato 1

Algunas apps de asado tienen **backend propio**, escrito en el lenguaje de su proyecto de origen
(por ejemplo, Pampero SQL, en Node). No se publican: la API de asado (Tornado) es su único punto de
entrada y les reenvía las peticiones con la **identidad firmada** de quien pide. Así el backend
de origen se usa con parches mínimos y sincronizarlo con su proyecto es un `git subtree pull`, en
lugar de portar a mano cada cambio.

```
navegador ──► nginx ──► API asado ── /api/apps/<app>/<ruta> ──► backend de la app (red interna)
                         sesión, app habilitada,                  verifica la firma
                         límites, cupo de invitados               y aplica sus reglas propias
```

La implementación de referencia está en `api/backend/platform/gateway.py` (firma y verificación)
y `api/backend/platform/handlers/gateway.py` (el proxy). La prueba 23 de la suite levanta un backend
falso que verifica la firma como uno real.

## 1. Qué decide el gateway

Antes de reenviar, en este orden:

| Control | Respuesta si falla |
|---|---|
| La app existe y tiene backend desplegado (`backend_url`) | 404 |
| El gateway tiene secreto (`APP_GATEWAY_SECRET`) | 503 |
| Hay sesión válida (incluye el vencimiento de la sesión de invitado y los bloqueos, que cierran sesiones) | 401 |
| La cuenta tiene la app habilitada (`user_apps`; admins, todas; invitados, solo la de su código) | 403, `app_disabled: true` |
| La ruta es válida: segmentos simples, sin `.`/`..` ni barras dobles | 400 |
| Límite de peticiones por usuario y app (`APP_GATEWAY_RATE_PER_MINUTE` por minuto) | 429 |
| Cupo del invitado, si la ruta lo consume (ver 4) | 403, `guest_limit: true` |
| El backend responde a tiempo (`APP_GATEWAY_TIMEOUT_SECONDS`) | 504 (tiempo) o 502 (caído) |

El backend de la app solo decide sus **reglas propias** (por ejemplo, qué puede ver un docente
dentro de la app). No conoce las reglas de invitado más allá de `X-Asado-Guest`.

## 2. Qué recibe el backend

`/api/apps/<app>/<ruta>?<query>` llega como `/<ruta>?<query>`, con el mismo método y cuerpo.

Cabeceras del cliente que pasan: `Content-Type`, `Accept`, `Accept-Language`. **No pasan** `Cookie`
ni `Authorization`, ni ninguna `X-Asado-*` que mande el cliente.

Cabeceras que agrega el gateway:

| Cabecera | Valor |
|---|---|
| `X-Asado-Contract` | `1` |
| `X-Asado-Request-Id` | Identificador de la petición (también vuelve al cliente como `X-Request-Id`) |
| `X-Asado-Timestamp` | Segundos desde 1970 (UTC) |
| `X-Asado-User-Id` | Id de la cuenta (o del invitado); vacío en las consultas del sistema |
| `X-Asado-User` | Nombre de usuario |
| `X-Asado-Role` | `student`, `teacher`, `admin`, `guest` o `system` (estado del sistema) |
| `X-Asado-Guest` | `1` si es invitado, si no `0` |
| `X-Asado-Signature` | `v1=` + HMAC-SHA256 en hexadecimal (ver 3) |

## 3. Firma

Se firma con HMAC-SHA256 y el secreto `APP_GATEWAY_SECRET` el texto UTF-8 formado por estas líneas,
unidas con `\n` (sin salto final):

```
1                         ← contrato
POST                      ← método, en mayúsculas
/query?db=pampero         ← ruta tal como la recibe el backend, con la query
1765123456                ← X-Asado-Timestamp
3f9c0a1b2c3d4e5f          ← X-Asado-Request-Id
42                        ← X-Asado-User-Id
estudiante1               ← X-Asado-User
student                   ← X-Asado-Role
0                         ← X-Asado-Guest
<sha256 del cuerpo, en hexadecimal (cuerpo vacío: sha256 de nada)>
```

El backend **rechaza con 401** toda petición que:

- no tenga `X-Asado-Contract: 1`;
- tenga una marca de tiempo a más de **60 segundos** de su reloj;
- no tenga una firma que coincida (comparación en tiempo constante).

Además de la red interna, la firma es defensa en profundidad: aunque alguien llegara al backend, no
puede hacerse pasar por otra persona ni por un administrador.

## 4. Cupo de los invitados

Cada app declara en el catálogo (`api/backend/platform/apps.py`):

- `guest_max_uses`: el cupo (nombre de un ajuste de `config` o un número);
- `guest_usage_label`: qué se cuenta ("consultas");
- `guest_usage_routes`: los pares método y expresión regular de la ruta del backend que consumen
  cupo; la expresión tiene que coincidir con la ruta completa (sin la consulta), por ejemplo
  `[("POST", r"/api/query"), ("POST", r"/api/exercises/[^/]+/[^/]+/check")]`.

El gateway reserva un uso **antes** de reenviar una de esas peticiones (de forma atómica: dos
pestañas a la vez no superan el cupo) y lo devuelve si el backend no respondió. Se cuenta, como en el
IDE, **por código de invitado y dispositivo** (`app_guest_usage`): volver a entrar con el mismo
código en el mismo dispositivo no reinicia el cupo. Las demás rutas (por ejemplo, ver el esquema)
siguen funcionando con el cupo agotado.

La duración de la sesión de invitado (`GUEST_SESSION_HOURS`) es la misma en todas las apps: la
controla la sesión de asado.

En el frontend:

- `GET /api/config` publica en `guest_limits` el cupo y la etiqueta de cada app que admite
  invitados, para mostrarlos antes de entrar;
- el ingreso de invitado manda la app (`claimGuestCode(código, captcha, app)`), y el código tiene
  que ser de esa app;
- un invitado entra a una sola app: las rutas llevan `meta.app` y el router lo devuelve a la suya
  (`authStore.guestHome`) si intenta abrir otra o una página de cuentas.

### Registro de actividad y panel de la app

Una app puede declarar además:

- `activity_routes`: ternas método, expresión regular de la ruta y acción. Con cada respuesta de
  una de esas rutas, el gateway guarda en `app_activity_logs` quién (usuario y rol, o código de
  invitado), la IP, el dispositivo, el texto del pedido (`query` del cuerpo JSON), el estado HTTP y,
  de la respuesta, `rowCount`, `durationMs`, `correcto` y `error`. Nunca guarda las filas. Los
  grupos con nombre de la expresión (`guide`, `exercise`) se guardan aparte. Un fallo del registro
  no afecta la respuesta. Se purga con `LOG_RETENTION_DAYS`.
- `app_admins: True` y `admin_path`: la app tiene panel propio (`/api/app-admin/<app>/...`,
  `backend/platform/handlers/app_admin.py`). Entran los administradores de asado, los
  administradores de la app (tabla `app_admins`, se nombran desde "Usuarios" en la
  administración de asado) y los docentes con estudiantes de sus cursos activos que tienen la app,
  que ven solo a esos estudiantes. El catálogo de cada cuenta trae `admin_path` solo si puede
  entrar.

El dispositivo de los invitados es el de su sesión. El de las cuentas lo informa el navegador en
la cabecera `X-Device-Id` (el mismo identificador que usan los invitados): es un dato
orientativo, no un control. La cabecera no llega al backend de la app.

## 5. Qué devuelve al cliente

El estado y el cuerpo del backend, y solo estas cabeceras: `Content-Type`, `Content-Disposition`,
`Cache-Control`, `ETag`, `Last-Modified`. **No pasa** `Set-Cookie`. Sin `Content-Type`, se responde
como `application/octet-stream`. Toda respuesta lleva `Content-Security-Policy: default-src 'none';
sandbox`: una app es una API y no puede servir páginas que se ejecuten en el origen de asado.
Respuestas de más de `APP_GATEWAY_MAX_RESPONSE_MB` se cortan (502).

## 6. Salud y versión

Cada backend expone, firmadas como cualquier otra petición (con rol `system`):

- `GET /health` → 200 si funciona.
- `GET /version` → `{"version": "0.1.0", "contract": "1", "upstream": "websql@22c4ae1"}`.
  Opcional: si la pide el sistema o un administrador (`X-Asado-Role` `system` o `admin`), puede
  sumar `databases`, una lista de `{name, engine, version, ok, error, host, database, user}` con
  las bases que usa la app (nunca contraseñas). El estado del sistema de asado la muestra en
  "Aplicaciones con servicio propio". Los datos de conexión no se envían a otros papeles.

El **estado del sistema** de `/admin` los consulta (3 s de espera) y avisa si un backend no responde.

## 7. Agregar una app con backend propio

1. El backend, en `apps/<app>/` del repositorio, en su propio contenedor, solo en la red interna de
   Docker. Verifica la firma con el algoritmo de la sección 3 (un middleware en un archivo propio,
   para que los parches sobre el upstream sean chicos).
2. La entrada en el catálogo con `backend_url` (desde una variable de entorno; vacía, la app no
   está desplegada y el gateway responde 404) y, si admite invitados, el cupo y sus rutas.
3. El servicio en `docker-compose.yml` con `APP_GATEWAY_SECRET` y sin puertos publicados.
4. El frontend de la app en `frontend/src/apps/<app>/`, que llama a `/api/apps/<app>/...`.
5. Un backend de app **nunca** accede a la base de asado: lo que necesite de la plataforma lo pide
   a una API interna de asado.

## 8. Variables

| Variable | Por defecto | Qué hace |
|---|---|---|
| `APP_GATEWAY_SECRET` | vacío (la instalación lo genera) | Secreto de la firma. Vacío: gateway apagado (503) |
| `APP_GATEWAY_TIMEOUT_SECONDS` | 30 | Tiempo máximo de respuesta de un backend |
| `APP_GATEWAY_RATE_PER_MINUTE` | 120 | Peticiones por minuto de cada usuario a cada app |
| `APP_GATEWAY_MAX_RESPONSE_MB` | 10 | Tamaño máximo de una respuesta |
