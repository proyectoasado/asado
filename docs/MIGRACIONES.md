# Versiones y migraciones de la base de datos

Desde la versión **0.1.0** el esquema de PostgreSQL se maneja con
[dbmate](https://github.com/amacneil/dbmate): cada cambio de la base es un
archivo SQL numerado que se aplica una sola vez, en orden, y queda registrado.
Actualizar el sistema ya no pisa la base: le aplica lo que le falta.

## Dónde está cada cosa

| Qué | Dónde |
|---|---|
| Versión del sistema | `VERSION` (raíz del repositorio) |
| Versión de la API | `api/backend/version.py` |
| Versión del frontend | `frontend/package.json` |
| Migraciones | `api/db/migrations/AAAAMMDDHHMMSS_descripcion.sql` |
| Esquema completo actual (referencia, generado) | `api/db/schema.sql` |
| Script único para ejecutar dbmate | `api/db/dbmate.sh` |
| Registro de migraciones aplicadas | tabla `dbmate_migrations` |

Las tres versiones se cambian juntas; `./scripts/pruebas.sh` falla si no
coinciden. La versión del esquema es la última migración aplicada
(`./gestionar.sh migraciones`).

## Cómo se aplican

- **Docker:** el contenedor de la API aplica las migraciones pendientes al
  arrancar (`api/docker-entrypoint.sh`) y recién después inicia la API. Si
  una migración falla, el contenedor termina con error y la API no arranca;
  dbmate corre cada migración en una transacción, así que la base queda como
  estaba antes de esa migración.
- **La API verifica** al arrancar que no falte ninguna migración de
  `api/db/migrations/`. Si falta alguna, no arranca y dice cuál.
- **Sin Docker:** `make migrate` (o `api/db/dbmate.sh up` con `DATABASE_URL`
  definida). `make run` migra antes de arrancar.
- `api/db/dbmate.sh` usa el binario `dbmate` si está instalado y, si no, la
  imagen oficial con Docker (versión fijada por digest, la misma que copia
  `api/Dockerfile`).

## Pasar a una versión nueva en el servidor

```bash
git pull                      # o el método que uses para traer el código
./gestionar.sh actualizar     # respaldo + reconstrucción + migraciones
./gestionar.sh migraciones    # verificar: versión y migraciones aplicadas
```

`actualizar` guarda primero un respaldo en
`datos_docker/backups/c23ide_<fecha>_pre_actualizacion.sql.gz`.
`./start_docker.sh` hace lo mismo si la base ya tiene datos. Si algo sale mal:
`./gestionar.sh restaurar-db <respaldo>` y volver al código anterior.

## Agregar un cambio a la base

1. Crear el archivo (con la base de desarrollo levantada y `DATABASE_URL`
   definida):

   ```bash
   api/db/dbmate.sh new agregar_columna_x
   # → api/db/migrations/20261205153000_agregar_columna_x.sql
   ```

2. Escribir las dos partes:

   ```sql
   -- migrate:up
   ALTER TABLE users ADD COLUMN display_name VARCHAR(128);

   -- migrate:down
   ALTER TABLE users DROP COLUMN display_name;
   ```

3. Aplicar en desarrollo y regenerar `schema.sql`: `make migrate`.
4. Adaptar el código Python que use el cambio.
5. Probar: `make test` crea una base vacía, aplica todas las migraciones y
   corre la suite.
6. Commitear juntos la migración, `api/db/schema.sql` y el código.

Para deshacer la última migración en desarrollo:
`api/db/dbmate.sh rollback` (ejecuta su `migrate:down`).

## Reglas

- **Una migración aplicada no se edita nunca.** Si tiene un error, se
  corrige con una migración nueva. Editarla no cambia las bases donde ya
  corrió y deja instalaciones distintas entre sí.
- **Agregar es seguro; borrar o transformar se hace en dos versiones.**
  Ejemplo, renombrar una columna: versión N agrega la nueva, copia los
  datos y el código usa la nueva; versión N+1 borra la vieja. Así, si hay
  que volver a la versión anterior del código, la base sigue sirviendo.
- **Las migraciones son SQL.** Si un cambio de datos necesita Python (por
  ejemplo, recalcular hashes), va como subcomando de `api/manage.py`,
  documentado en el CHANGELOG de esa versión.
- **Probar contra una copia de producción** las migraciones que borran o
  transforman datos: restaurar un respaldo en una base de prueba y aplicar.
- **`migrate:down` debe dejar la base como estaba.** Si no se puede revertir
  sin perder datos, que falle con un mensaje claro (como la inicial).
- **Las fechas son `TIMESTAMPTZ`** (con zona horaria), nunca `TIMESTAMP`.
  La API conecta con la zona de la plataforma (`TIMEZONE`), así que lo que
  devuelve la base ya está en esa zona; en Python se compara con
  `backend.clock.now()`, no con `datetime.now()`.
- Los usuarios iniciales (admin, demo) no son migraciones: los crea la API
  porque necesitan el hash de contraseñas.

## La migración inicial (v0.1)

`20261121000000_esquema_inicial_v0_1.sql` es el punto de partida. A diferencia
de las siguientes es **idempotente**: en una base nueva crea todo y en una base
creada antes de usar dbmate (cuando el esquema lo armaba
`api/backend/database/core.py`) solo completa lo que falta, sin tocar datos.

Además elimina la tabla `schema_migrations` que usaba el código anterior y
copia a `execution_logs` las ejecuciones de `guest_execution_logs` que no se
hubieran copiado. **No se puede revertir** (bajarla borraría todo); para
volver atrás se restaura un respaldo.

### Pendiente para una versión futura

- Eliminar `guest_execution_logs`: quedó sin uso desde 0.1 (sus filas están
  en `execution_logs`) y solo existe en instalaciones anteriores a 0.1.
