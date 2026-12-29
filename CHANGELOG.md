# Changelog

Cambios relevantes de asado y sus aplicaciones. El formato está inspirado en
[Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y se usa
[versionado semántico](https://semver.org/lang/es/): el sistema, la API y el frontend comparten número
de versión (archivo `VERSION`). El esquema de la base se versiona con migraciones de dbmate (ver
[`docs/MIGRACIONES.md`](docs/MIGRACIONES.md)). Para usuarios, el resumen de cada versión se publica
en `/novedades` (`frontend/src/platform/data/releases.js`).

## Sin publicar

## 0.2.0 — 2026-12-29

### Plataforma

- Inicio sin sesión: una tarjeta horizontal por app, con captura (tema claro y oscuro), presentación,
  temas y seis funciones. Los textos están en `frontend/src/platform/data/apps.js` y las capturas en
  `frontend/src/assets/apps/`. El inicio con sesión no cambia.
- Inicio sin sesión: sección "Usá asado gratis" con los dos pasos para empezar (pedir los códigos
  gratuitos, el de registro y los de las aplicaciones, y crear la cuenta), en lugar de los botones centrales y del pedido de código del final. Se adapta a
  la configuración: sin registro no aparece, y sin `REGISTRATION_CONTACT_EMAIL` o sin código
  obligatorio solo ofrece crear la cuenta. El formulario de registro también indica dónde pedirlo.
- Indexación por buscadores e IA configurable con `ALLOW_INDEXING` (por defecto `false`: no indexar).
  `start_docker.sh` la pregunta al crear el `.env`; no hay opción en la interfaz. Activada, se indexan
  el inicio, la presentación de cada app y `/novedades`; el resto (paneles, soporte, enlaces de los
  mails, API) lleva siempre `X-Robots-Tag: noindex`.
- Las páginas públicas tienen HTML propio con título, descripción, datos estructurados, Open Graph y
  contenido en `<noscript>`, más `robots.txt`, `sitemap.xml` y `llms.txt`. Se generan al compilar
  (`frontend/build/paginas.js`) y se completan al arrancar (`frontend/nginx/16-asado-indexacion.sh`).
  La dirección canónica, el mapa del sitio y la imagen para compartir usan `PUBLIC_BASE_URL`.
- Títulos de pestaña descriptivos sin sesión en el inicio y en las apps.
- El inicio sin sesión, su descripción para buscadores, los datos estructurados y `llms.txt` explican
  qué significa asado.
- Enlace al código fuente en la barra superior (sin sesión, fuera de las apps) y sección "Instalá asado
  en tu institución" en el inicio, con las instrucciones del README. Usan `SOURCE_CODE_URL`; vacía, no
  se muestran.

### Visualizador Algoritmos y Estructuras

- Árboles binarios de búsqueda (`bst`) y AVL (`avl`), con enteros o texto: insertar, eliminar, buscar
  y recorrer (inorden, preorden, postorden y por niveles), paso a paso y con cada cambio de puntero.
  En el AVL se ven la altura, el factor de equilibrio (altura izquierda −
  altura derecha, con las hojas en altura 0) y las
  rotaciones simples y dobles. Motor en `utils/treeEngine.js` y dibujo en `utils/treeScene.js`.
- Al eliminar un nodo con dos hijos se elige el reemplazo: menor de los mayores o mayor de los
  menores. El criterio queda en cada entrada del historial. Los valores repetidos no se insertan.
- Heap como cola de prioridad (`heap`), en un tipo de archivo propio: min-heap o max-heap de hasta 31
  claves enteras, con el árbol casi completo arriba y el arreglo abajo (índices de 0 a n−1). Insertar,
  extraer y buscar el extremo, con las fórmulas de padre e hijos en cada paso. Motor en
  `utils/heapEngine.js` y dibujo en `utils/heapScene.js`.
- Top-k (`top_k`), también en un archivo aparte: las k claves mayores (min-heap de tamaño k) o menores
  (max-heap) de una entrada de hasta 30, con k de 1 a 15.
- El heap se guarda como su arreglo, sin migración; el backend valida la propiedad de heap.
- Grafos (`graph`), en un tipo de archivo propio: dirigidos o no, con o sin pesos, de hasta 15
  vértices. Se editan desde el panel y los vértices se acomodan arrastrándolos hacia cualquier lado
  (la posición se guarda y no cuenta como operación); al soltarlos la vista no cambia mientras todo
  el dibujo siga visible. Motor en `utils/graphEngine.js` y dibujo en `utils/graphScene.js`.
- Grafos: BFS, DFS recursivo, camino con menos aristas (BFS) y Dijkstra con búsqueda lineal, animados
  sobre las listas de adyacencia. BFS distingue descubierto (al encolar) de visitado (al desencolar);
  el camino y Dijkstra anotan distancia y anterior, y lo reconstruyen desde el destino hacia el
  origen. La matriz es una vista alternativa. Al elegir un vértice se destacan sus adyacentes y se
  informa su grado.
- Un grafo se guarda como sus vértices con la lista de adyacencia de cada uno, sin migración; el
  backend valida etiquetas, aristas y que en un no dirigido cada una esté en las dos listas.
- Tablas hash (`hash_table`), en un tipo de archivo propio: claves enteras con h(k) = k mod m, con
  encadenamiento (lista simple por casilla, inserción al final) o sondeo lineal con lápidas. Insertar,
  buscar y eliminar. Motor en `utils/hashEngine.js` y dibujo en `utils/hashScene.js`.
- Tablas hash: el factor de carga (n / m, sin contar las lápidas) y el umbral están siempre sobre el
  visor. La tabla empieza con 3 casillas; al superarlo en una inserción pasa al tamaño indicado en
  "Redimensionar a" (se sugiere el primo siguiente a 2m; se admite cualquiera mayor que el actual, hasta
  100) y se ve la reubicación de cada clave, con las dos tablas a la vista. El umbral y el tamaño quedan
  en cada entrada del historial.
- Una tabla hash se guarda como sus casillas, sin migración; el backend valida que cada clave esté
  donde el método la busca.
- Pseudocódigo de las tablas hash y de los algoritmos de grafos en `docs/ARQUITECTURA_TECNICA.md`.
- Historial de operaciones minimizado por defecto; se abre y se cierra desde su título y la elección
  se recuerda en el navegador. Deshacer y rehacer quedan siempre a la vista.
- Confirmaciones en una ventana modal propia en lugar de los carteles del navegador
  (`frontend/src/shared/components/ConfirmDialog.vue`): cambiar de modo, eliminar y ponerle nombre a un
  archivo. Con cambios sin guardar se puede guardar y continuar, descartarlos o cancelar, también al
  crear o importar un archivo (antes se perdían sin aviso).
- Visor (todas las estructuras): un clic en un elemento destaca solo ese, y un clic afuera (o
  Escape) quita todas las marcas, incluida la del último insertado y el color de los ya ordenados.
  Las descargas en PNG y SVG salen igual que la vista. Vale para el paso que se está viendo
  (`utils/selection.js`).
- Los árboles se guardan en preorden en el mismo formato que las listas (sin migración). El backend
  valida que no haya repetidos, el máximo de 63 nodos y que un AVL esté balanceado.

## 0.1.1 — 2026-12-21

### IDE Online C23

- Consola: tildes y ñ sin caracteres rotos. El PTY se crea con `IUTF8`, así que borrar una ñ o
  una vocal acentuada al escribir la entrada elimina el carácter completo y no deja medio byte
  (antes "Peñ", borrar, "a" llegaba al programa como `Pe\xC3a`). La salida se decodifica con un
  decodificador incremental: un carácter partido entre dos lecturas del PTY ya no se muestra
  como `��`.
- Terminal: las vocales con tilde escritas con tecla muerta ya no se duplican en Firefox sobre Linux
  ("á" llegaba como "aá"). xterm enviaba la letra y además el resultado de la composición; el
  filtro está en `frontend/src/apps/ide/utils/teclasTerminal.js`.
- Terminal abajo por defecto (antes a la derecha). Quien ya había elegido una posición la conserva:
  la preferencia guardada (`c23_layout`) se sigue respetando.

### Pampero SQL

- Dependencias del backend actualizadas por avisos de seguridad, solo en nuestro
  `apps/pampero-sql/api/package-lock.json` (sin tocar el código de websql ni su `package.json`):
  Express 4.22.3 (con `qs` 6.16.3, `body-parser` 1.20.9, `path-to-regexp` 0.1.13 y `proxy-addr`
  2.0.8) y `mysql2` 3.27.0. `npm audit` sin hallazgos; las 70 pruebas de websql pasan.

### Documentación

- `CONTRIBUTING.md`: los pull requests van contra `dev`; cómo es la revisión (aprobación,
  conversaciones resueltas, merge sin squash ni rebase).

## 0.1.0 — 2026-12-18

Primera versión pública.

### Plataforma asado

- Una API (Python, Tornado) y una SPA (Vue 3 + Vite) organizadas por capas: `platform/` (cuentas,
  ingreso, cursos, administración, soporte), `apps/<app>/` y `shared/`.
- Cuentas con roles (estudiante, docente, administrador), registro con código y/o confirmación por
  mail, restablecimiento de contraseña por mail (opcional), cambio de contraseña con cierre de las
  demás sesiones, verificación anti-bots propia (ALTCHA; Cloudflare Turnstile opcional) y bloqueos.
- Aplicaciones habilitadas por cuenta, con códigos de acceso por aplicación (cupo y vencimiento
  opcionales) o desde la administración. Acceso de invitado por aplicación, con código, sesión por
  tiempo y cupo por código y dispositivo.
- Cursos de la plataforma (año y período lectivo, docentes, estudiantes, carga por CSV, códigos de
  curso, archivo en solo lectura). Los docentes restablecen la contraseña de sus estudiantes, con
  auditoría.
- Tema claro por defecto; el oscuro se elige desde el menú de usuario.
- Soporte con formulario público, "Mis consultas" y respuestas por mail (opcional).
- Configuración por variables de entorno con valores seguros por defecto; entre ellas,
  `TIMEZONE` (zona horaria de la plataforma; las fechas se guardan como `timestamptz`),
  `SOURCE_CODE_URL` (enlace al código fuente, AGPL) y `REGISTRATION_CONTACT_EMAIL` (email para pedir
  códigos de registro, que muestra el inicio).
- Administración: cuentas, cursos, códigos, invitados, bloqueos, soporte, bitácoras de ingresos,
  acciones y ejecuciones (con retención configurable) y estado del sistema.
- Gateway de aplicaciones con backend propio (`docs/GATEWAY_APPS.md`): identidad firmada, cupo de
  invitados, registro de actividad declarado por la app y paneles de administración por app con
  administradores de la app y alcance para docentes.
- Código de conducta (Contributor Covenant 2.1 en español) y política de seguridad (`SECURITY.md`) con reporte privado de GitHub o por email, y
  `/.well-known/security.txt` (RFC 9116) en el frontend.
- Instalación y mantenimiento con Docker (`./start_docker.sh`, `./gestionar.sh`) y suite de pruebas
  (`./scripts/pruebas.sh`).

### IDE Online C23

- Editor Monaco con pestañas, chequeo de sintaxis en el navegador (Tree-sitter), formateo con
  clang-format (K&R o Allman) y autoguardado opcional.
- Compilación con GCC en C23 de los módulos incluidos, terminal interactiva (PTY + xterm.js) y
  ejecución aislada con límites de tiempo y memoria.
- `utilidades.h` para leer datos con validación, plantillas y guía de C23.
- Archivos y carpetas por cuenta, descarga en ZIP y archivos compartidos con los docentes del curso.

### Pampero SQL

- Integración de Pampero SQL Runner (websql, de Jorge Insfran, MIT) con su backend de Node detrás
  del gateway y la interfaz reescrita en Vue (`apps/pampero-sql/UPSTREAM.md`).
- Base de práctica Pampero en PostgreSQL de solo lectura, guías de ejercicios con verificación,
  historial por cuenta y panel de administración (actividad, usuarios con la app, contraseñas y
  códigos de acceso).

### Visualizador Algoritmos y Estructuras

- Listas enlazadas (simple, doble y circular) y ordenamiento por selección, inserción y burbuja,
  animados paso a paso, con historial, exportación a PNG/SVG y estructuras guardadas en la cuenta.
