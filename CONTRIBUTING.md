# Cómo contribuir a asado

¡Gracias por querer sumarte! asado es software libre (AGPL-3.0-or-later; ver
[`LICENSING.md`](LICENSING.md)) y cualquier aporte suma: código, documentación, pruebas, reportes de
errores o ideas.

## Antes de empezar

- Quienes participan en el proyecto siguen el [código de conducta](CODE_OF_CONDUCT.md).
- Leé [`AGENTS.md`](AGENTS.md): flujo de ramas, versiones y reglas de trabajo.
- El proyecto está en **español rioplatense** (código comentado, interfaz, documentación y
  commits).
- Para cambios grandes, abrí primero un issue para conversarlo (hay formularios para reportar
  errores y proponer mejoras).
- **Vulnerabilidades:** no las publiques en un issue ni en un pull request; reportalas en privado
  como indica [`SECURITY.md`](SECURITY.md).

## Acuerdo de Licencia de Contribución (CLA)

Para aceptar contribuciones pedimos aceptar el [CLA](CLA.md). En resumen:

- **Seguís siendo autor/a** de tu aporte y se reconoce en [`AUTHORS.md`](AUTHORS.md) y en el
  historial de git.
- Le otorgás al proyecto una licencia amplia sobre tu aporte, que le permite mantener y, si hiciera
  falta, actualizar la licencia del proyecto.
- **A cambio, el proyecto se compromete a distribuir siempre tu aporte con una licencia libre**
  (aprobada por la FSF o la OSI). Nadie, tampoco quien mantiene el proyecto, puede cerrarlo.

Para aceptarlo:

1. Firmá cada commit con `git commit -s` (agrega `Signed-off-by: Nombre <email>`).
2. En tu primer pull request agregá esta línea a la descripción:
   `Acepto el Acuerdo de Licencia de Contribución de asado (CLA.md, versión 1.0).`

## Pull requests

1. Hacé un fork y creá una rama desde `dev` con un nombre descriptivo.
2. `./scripts/pruebas.sh` al 100 % y `npm run build` en `frontend/` sin errores.
3. Cambios de la base solo como migraciones de dbmate (`docs/MIGRACIONES.md`).
4. Entrada en `CHANGELOG.md` en la sección "Sin publicar".
5. Abrí el pull request **contra `dev`** (nunca contra `main`, que solo recibe versiones
   publicadas) y completá la plantilla (qué cambia, cómo se probó y la lista de control).
6. Los cambios al código de una app de terceros (por ejemplo `apps/pampero-sql/api/`) se proponen
   primero en su repositorio original (ver su `UPSTREAM.md`).

### Revisión

- Cada pull request necesita la aprobación de quien mantiene el proyecto, y todas las
  conversaciones de la revisión tienen que quedar resueltas antes de fusionarlo.
- Si se piden cambios, sumá commits nuevos a la misma rama; no hace falta reescribir el historial.
  Un commit nuevo después de la aprobación la anula y el PR vuelve a revisarse.
- Si `dev` avanzó y hay conflictos, traé los cambios con `git merge dev` en tu rama.
- Los pull requests se fusionan con un commit de merge (sin squash ni rebase), así se conservan tus
  commits y su firma `Signed-off-by`.
