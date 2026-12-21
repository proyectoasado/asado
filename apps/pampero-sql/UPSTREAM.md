# Upstream de Pampero SQL

Pampero SQL es la integración en asado de **Pampero SQL Runner**, de **Jorge Insfran**, y de su
base de datos de ejemplo **Pampero**. El autor **autorizó la integración** de la app y de la base
en asado, su adaptación a nuestro stack y su publicación como parte de asado. Ambos repositorios tienen licencia **MIT** (websql desde
`22c4ae1`, pampero desde `d182b67`): el texto está en `api/LICENSE` y `pampero/LICENSE`. Las
guías de ejercicios son del autor y forman parte de websql.

| | Repositorio | Último commit incorporado | Dónde está en asado |
|---|---|---|---|
| Backend (Node + Express) | https://github.com/jinsfran-edu/websql | `22c4ae1` | `api/` (git subtree) |
| Frontend (`public/`) | https://github.com/jinsfran-edu/websql | `b712597` (sin cambios hasta `22c4ae1`) | `frontend/src/apps/pampero-sql/` (reescrito en Vue) |
| Base de ejemplo | https://github.com/jinsfran-edu/pampero | `d182b67` | `pampero/` (solo PostgreSQL) |

## Qué hay en esta carpeta

- `api/`: el código del upstream, incorporado con `git subtree --squash`. **No se edita** salvo
  con los parches de abajo, siempre en commits aparte.
- `asado/`: lo propio de asado. `server.js` monta el `app` del upstream detrás de la verificación
  de firma del gateway (`gateway.js`, contrato 1, ver `docs/GATEWAY_APPS.md`), con una lista de
  rutas permitidas, `/version` y el historial de consultas (`history.js`). `engines.js` quita
  servidor y usuario de `/api/settings` (quedan el motor y su versión) y da el detalle de las bases
  en `/version` solo al sistema y a la administración. También
  `databases.json` (solo PostgreSQL), `version.json` y las pruebas de Node.
- `db/migrations/`: migraciones de dbmate de la base propia de la app (`pampero_sql_app`).
- `pampero/`: los scripts de PostgreSQL de la base Pampero, su README, `LICENSE` y el diagrama, sin
  cambios.
- `practica-pg/`: la imagen del PostgreSQL de práctica (`sqllab-pg`): crea la base con
  `es_ES.utf8`, el rol de solo lectura `pampero_lector` y la verifica con el script de prueba del
  autor (cantidades y CRC).
- `docker/`: creación de la base propia y arranque del backend (migraciones y Node).

## Parches sobre el upstream

Commit "Pampero SQL: parches mínimos sobre websql":

1. `server.js`: el driver de SQL Server (`mssql`) se carga solo si se usa, y se exportan `app` y
   `closePools` para montarlo desde `asado/server.js`.
2. `package.json` y `package-lock.json`: se quitan `mssql` (SQL Server es privativo) y
   `monaco-editor` (el frontend de asado ya lo trae).

Además, `package-lock.json` es nuestro: las dependencias se actualizan ahí, dentro de los rangos de
`package.json` del upstream (`npm update --package-lock-only` y `npm audit`), en commits aparte.
Al sincronizar, si hay conflicto en ese archivo, se regenera desde el `package.json` resultante.
Los PRs automáticos de Dependabot están desactivados: sus alertas se revisan a mano.

Lo que no se usa del upstream queda en el subtree pero no se expone: la interfaz de `public/`
(asado tiene la suya), `/api/stats` y el registro de consultas (`QUERY_STATS_LOG_PATH=/dev/null`;
las consultas se registran en el gateway de asado). Las 70 pruebas del upstream corren en
`scripts/pruebas.sh`.

## Sincronizar

Backend:

```bash
git subtree pull --prefix=apps/pampero-sql/api https://github.com/jinsfran-edu/websql main --squash
```

Resolver los conflictos con los parches, correr `./scripts/pruebas.sh`, revisar si la versión
nueva agrega rutas (hay que sumarlas a `ALLOWED_UPSTREAM_ROUTES` en `asado/server.js` si
corresponde) y actualizar el commit en esta tabla, en `asado/version.json` y en `upstream` del
catálogo (`api/backend/platform/apps.py`).

Frontend: revisar `git diff b712597..HEAD -- public/` en el upstream y portar a Vue lo que
corresponda:

- `public/app.js` → `views/PamperoSqlView.vue`, `components/SqlEditor.vue` y `utils/sql.js` (las
  palabras clave del autocompletado se copian tal cual);
- `public/styles.css` → `styles/pampero.css`: se vuelve a generar acotando los selectores a
  `.pampero-sql` (el tema oscuro pasa a `.pampero-sql.theme-dark`, sin fuentes de Google) y se
  reaplican los ajustes del final del archivo.

Se conservan las claves de `localStorage` del upstream (`websql_*`) y el formato del historial
(`{ sql, platform, database, success, ts }`).

Base: copiar de `pampero` solo la carpeta `PostgreSQL/`, el README, `LICENSE` y `docs/pampero.png`, y
reconstruir la imagen de práctica (la verificación del autor tiene que dar OK).

Las mejoras genéricas (verificador, pistas de error) se le proponen al autor como pull request.
