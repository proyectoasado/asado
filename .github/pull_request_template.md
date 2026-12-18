<!--
Gracias por contribuir a asado. Los pull requests van a la rama `dev`.
Para cambios grandes, conversalos antes en un issue.
Las vulnerabilidades no se corrigen en un PR público: ver SECURITY.md.
-->

## Qué cambia

<!-- Qué hace este PR y por qué. Si cierra un issue: "Cierra #123". -->

## Cómo se probó

<!-- Pasos para probarlo y qué papel de cuenta usaste (estudiante, docente, admin, invitado). -->

## Lista de control

- [ ] La rama sale de `dev` y el PR apunta a `dev`.
- [ ] `./scripts/pruebas.sh` pasa al 100 %.
- [ ] `npm run build` en `frontend/` termina sin errores.
- [ ] Los cambios de comportamiento del backend tienen su prueba en `api/tests/test_runner.py`.
- [ ] Hay una entrada en `CHANGELOG.md`, en "Sin publicar".
- [ ] Los cambios de la base son migraciones nuevas de dbmate (no se editan las publicadas).
- [ ] Las dependencias nuevas son libres, compatibles con la AGPL y están en `THIRD_PARTY_NOTICES.md`.
- [ ] Las variables de entorno nuevas están en `.env.example` y en el README, con un valor seguro.
- [ ] Textos, comentarios y documentación en español rioplatense.
- [ ] No cambia código de un upstream (por ejemplo `apps/pampero-sql/api/`), o es un parche mínimo en commit aparte.
- [ ] Todos los commits están firmados (`git commit -s`).

## CLA

<!-- Solo en tu primer PR: dejá esta línea tal cual (ver CONTRIBUTING.md y CLA.md). -->

Acepto el Acuerdo de Licencia de Contribución de asado (CLA.md, versión 1.0).
