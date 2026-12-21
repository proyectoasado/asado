# Guía para trabajar en el repositorio

Instrucciones para quien desarrolle en este proyecto (personas o asistentes de código).
La documentación técnica está en `README.md`, `docs/ARQUITECTURA_TECNICA.md` y
`docs/MIGRACIONES.md`.

## Idioma

Código comentado, mensajes de la interfaz, documentación y commits en **español rioplatense**
(voseo: "ingresá", "podés").

## Ramas y versiones

- `main`: versiones publicadas. Cada versión lleva una etiqueta anotada `vX.Y.Z`.
- `dev`: integración de la versión en curso.
- Una rama por característica o conjunto de cambios, creada **desde `dev`** con un nombre
  descriptivo en minúsculas y guiones bajos (por ejemplo `bloqueo_usuarios`).

Flujo de cada característica:

1. `git switch dev && git switch -c <rama>`
2. Desarrollar y probar en la rama (`./scripts/pruebas.sh` y `npm run build` en `frontend/`).
3. Fusionar la rama en `dev` (`git merge --no-ff <rama>`).
4. Al cerrar una versión: fusionar `dev` en `main` (`git merge --no-ff dev`), etiquetar en `main`
   y abrir desde `dev` la rama de lo siguiente.

Hotfix (corrección urgente sobre lo publicado):

1. `git switch main && git switch -c hotfix_<tema>`
2. Corregir, subir el número de parche (`X.Y.Z+1`) en los tres archivos de versión y
   documentarlo en `CHANGELOG.md`. Si no cambia lo que los usuarios pueden hacer, no lleva
   entrada en `frontend/src/platform/data/releases.js`.
3. Fusionar en `main` (`git merge --no-ff hotfix_<tema>`) y etiquetar `vX.Y.Z+1`.
4. Fusionar `main` en las ramas en curso (y en `dev`) para que reciban la corrección.

No se commitea directo en `main` ni en `dev`. No se commitean secretos (`.env`, credenciales).

## Publicar una versión

Versionado semántico; sistema, API, frontend y esquema comparten número.

1. Actualizar la versión en los tres lugares (las pruebas fallan si no coinciden):
   `VERSION`, `api/backend/version.py` y `frontend/package.json` (+ `package-lock.json`).
2. `CHANGELOG.md`: lo acumulado en `## Sin publicar` pasa a la sección `## X.Y.Z — AAAA-MM-DD`
   con el detalle técnico (interno), y se deja `## Sin publicar` vacía arriba.
3. `frontend/src/platform/data/releases.js`: entrada nueva **al principio**, para usuarios: qué
   incorpora y qué cambió, sin detalles internos, en tono impersonal y sobrio (sin hablarle al
   lector ni tono promocional; los autores van en "Acerca de"). De seguridad solo se dice que algo
   mejoró, sin describir cómo funciona una protección ni qué fallaba antes. Se publica en
   `/novedades`.
4. Cambios de la base: siempre como migración de dbmate (`docs/MIGRACIONES.md`); nunca editar
   una migración ya publicada.
5. `./scripts/pruebas.sh` al 100 % y build del frontend sin errores.
   Si `Expires` de `frontend/public/.well-known/security.txt` vence en menos de tres meses,
   renovarlo (hasta un año).
6. Fusionar en `dev` y en `main`, y etiquetar: `git tag -a vX.Y.Z -m "Versión X.Y.Z"`.

## Estructura (monorepo multiapp)

Una sola API y una sola SPA, por capas: `platform/` (cuentas, ingreso, administración de asado,
soporte), `apps/<app>/` (cada app: `ide`, `pampero-sql`, `visualizador-ae`) y `shared/` (lo
común). Lo de una app no se mezcla con la plataforma: los handlers de una app heredan una base que
verifica que la cuenta la tenga habilitada (ver `api/backend/apps/ide/handlers/base.py`), y las apps
con backend propio van detrás del gateway (`docs/GATEWAY_APPS.md`). Cómo agregar una app: README,
sección "Agregar una app".

## Licencias

- Código: AGPL-3.0-or-later. `utilidades.h` y plantillas: MIT. Documentación: CC BY-SA 4.0.
  Marca: `TRADEMARKS.md`. Resumen en `LICENSING.md`.
- Las contribuciones externas requieren el CLA (`CLA.md`) y commits firmados (`git commit -s`).
- Toda dependencia nueva tiene que ser software libre y compatible con la AGPL; se agrega a
  `THIRD_PARTY_NOTICES.md`. Nada se carga desde un CDN o un servicio de terceros en tiempo de
  ejecución salvo que sea opcional y esté apagado por defecto.

## Reglas de trabajo

- Las decisiones de producto o de diseño que no estén claras se consultan antes de implementarlas.
- Cada cambio de comportamiento va con su prueba en `api/tests/test_runner.py` cuando es del
  backend, y con su entrada en `CHANGELOG.md`.
- Variables de entorno nuevas: documentarlas en `.env.example` (si existe) y en el README, con un
  valor por defecto seguro. Las funciones opcionales (por ejemplo, envío de mails) se desactivan
  solas si su configuración está vacía.
