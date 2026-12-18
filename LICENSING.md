# Licencias de asado

asado (Ambiente de Software para Aprender a Desarrollar Online) es **software libre**. Cada parte
del repositorio tiene la licencia que mejor protege su uso:

| Qué | Licencia | Archivo |
|---|---|---|
| Plataforma asado y sus aplicaciones (API, frontend, scripts, configuración), salvo lo indicado abajo | **GNU AGPL-3.0-or-later** | [`LICENSE`](LICENSE) |
| Biblioteca `utilidades.h` / `utilidades.c` que se enlaza con los programas de los alumnos | **MIT** | [`api/lib/LICENSE`](api/lib/LICENSE) |
| Plantillas de ejemplo que reciben los usuarios (`api/backend/apps/ide/database/templates.py`) | **MIT** | ídem |
| Documentación (`docs/`, README, textos de ayuda, novedades) | **CC BY-SA 4.0** | [`docs/LICENSE-CC-BY-SA-4.0.txt`](docs/LICENSE-CC-BY-SA-4.0.txt) |
| Marca asado (nombre, logos, ícono) | Reservada, con política de uso | [`TRADEMARKS.md`](TRADEMARKS.md) |
| Código de conducta (`CODE_OF_CONDUCT.md`, Contributor Covenant 2.1) | **CC BY 4.0** | https://www.contributor-covenant.org |
| Componentes de terceros | Sus propias licencias (todas libres) | [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) |

## Por qué AGPL

La AGPL es la GPL pensada para servicios web: quien modifique asado y lo ofrezca a otras personas
a través de la red (por ejemplo, una universidad en su propio servidor) tiene que ofrecerles
también el código fuente de su versión. Así las mejoras vuelven a la comunidad. Por eso el pie del
IDE y el "Acerca de" enlazan al código fuente (`SOURCE_CODE_URL` en `.env`): si publicás una
versión modificada, apuntalo a tu repositorio.

## Por qué MIT en `utilidades.h` y las plantillas

Los programas que escriben los alumnos se enlazan con `utilidades.o` y parten de las plantillas.
Con MIT, el código de cada alumno es suyo y lo puede licenciar como quiera: la copyleft de la
plataforma no alcanza a sus programas.

## Contribuciones

Las contribuciones se aceptan bajo el [Acuerdo de Licencia de Contribución](CLA.md), que reconoce
la autoría de cada persona y **compromete al proyecto a que el código siempre se distribuya con
una licencia libre**. Ver [`CONTRIBUTING.md`](CONTRIBUTING.md). Quienes contribuyen figuran en
[`AUTHORS.md`](AUTHORS.md).

Copyright (C) 2026 Maxi Castro y colaboradores de asado (ver [`AUTHORS.md`](AUTHORS.md)).
