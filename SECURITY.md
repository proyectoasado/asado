# Política de seguridad de asado

asado ejecuta código que escriben estudiantes e invitados (el IDE Online C23 compila y ejecuta
programas en C; Pampero SQL ejecuta consultas SQL; el Visualizador Algoritmos y Estructuras guarda
estructuras de cada cuenta). Por eso la seguridad es una prioridad y
agradecemos cada reporte hecho de forma responsable.

## Versiones con correcciones de seguridad

| Versión | Recibe correcciones |
|---|---|
| La última publicada (`main`) | Sí |
| Versiones anteriores | No: actualizá a la última |

Las correcciones salen como versión de parche (`X.Y.Z+1`) siguiendo el flujo de hotfix de
[`AGENTS.md`](AGENTS.md).

## Cómo reportar una vulnerabilidad

**No abras un issue público ni un pull request** con detalles de una vulnerabilidad.

Reportala en privado por alguno de estos canales:

1. **Reporte privado de GitHub** (preferido): pestaña **Security** del repositorio →
   **Report a vulnerability** (https://github.com/proyectoasado/asado/security/advisories/new). Solo
   lo ven quienes mantienen el proyecto, y ahí mismo se prepara la corrección.
2. **Email**, si no tenés cuenta de GitHub: **asado.site+seguridad@gmail.com**, con "Seguridad" en
   el asunto.

Cada instalación de asado publica estos contactos en `/.well-known/security.txt` (RFC 9116).

Incluí, si podés:

- qué parte afecta (plataforma, IDE Online C23, Pampero SQL, Visualizador Algoritmos y Estructuras, instalación
  con Docker...) y la versión;
- cómo reproducirlo, paso a paso, con el menor alcance posible;
- qué podría hacer alguien que lo aproveche;
- si tenés una idea de cómo corregirlo.

## Qué podés esperar

- Confirmamos que recibimos el reporte y lo analizamos.
- Te mantenemos al tanto mientras lo corregimos y acordamos con vos cuándo publicarlo.
- Al publicar la corrección, te reconocemos en el aviso y en el `CHANGELOG.md`, salvo que prefieras
  no figurar.

## Alcance

Nos interesan especialmente:

- salir del aislamiento de los programas del IDE Online C23 (sandbox, red, límites de recursos);
- ejecutar en Pampero SQL algo más que consultas de lectura sobre la base de práctica, o llegar a
  otras bases;
- saltear el gateway de apps o su firma (hacerse pasar por otra persona o por un administrador);
- acceder a archivos, cursos o datos de otras cuentas; escalar privilegios;
- saltear los bloqueos, los límites de intentos o el captcha;
- inyecciones (SQL, comandos, HTML/JavaScript) y fallas en las sesiones.

Fuera de alcance:

- la configuración de una instalación concreta que no sigue la documentación (por ejemplo, sin HTTPS
  o con contraseñas de ejemplo);
- ataques de denegación de servicio por volumen;
- vulnerabilidades de dependencias sin una forma concreta de aprovecharlas en asado (reportalas
  igual, pero a su proyecto);
- el código de un upstream (por ejemplo, websql en `apps/pampero-sql/api/`): si es propio de ese
  proyecto, reportalo también a su autor.

## Pruebas responsables

- Probá en una instalación propia (ver el README), no en una instalación de una institución.
- No accedas a datos de otras personas más allá de lo necesario para mostrar el problema.
- No hagas públicos los detalles hasta que haya una corrección.
