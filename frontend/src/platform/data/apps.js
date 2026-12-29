// Presentación pública de asado y sus apps. Es la única fuente de estos
// textos: la usan las tarjetas del inicio (HomeView.vue), los títulos de
// pestaña sin sesión (router) y las páginas para buscadores, que se generan
// al compilar (build/paginas.js). Sin imports: también lo lee vite.config.js.
const FULL_NAME = 'Ambiente de Software para Aprender a Desarrollar Online';

export const SITE = {
  fullName: FULL_NAME,
  title: 'asado · Programación en C, SQL y estructuras de datos desde el navegador',
  description:
    `asado (${FULL_NAME}): software libre para aprender programación desde el navegador, ` +
    'con IDE de C23, consultas SQL y visualizador de algoritmos y estructuras de datos.',
  heading: 'Todo listo para practicar programación, desde el navegador',
  paragraphs: [
    `asado (${FULL_NAME}) es una plataforma de software libre para que las instituciones educativas acompañen ` +
      'el aprendizaje en sus carreras de tecnología, y en particular de ciencias de la computación.',
    'Estudiantes y docentes trabajan desde cualquier dispositivo con un navegador: nadie tiene que ' +
      'instalar nada en su computadora ni configurar las PC del aula para cada clase.'
  ],
  // Franja sobre el código fuente. El enlace depende de cada instalación
  // (SOURCE_CODE_URL): sin él, el inicio no la muestra.
  selfHost: {
    title: 'Instalá asado en tu institución',
    text:
      'asado es software libre: podés instalarlo en tu propio servidor, sin costo ni límite de usuarios, ' +
      'y adaptarlo a tus materias.'
  }
};

export const RELEASES_PAGE = {
  title: 'Novedades · asado',
  description: 'Qué incorpora cada versión de asado, el IDE Online C23, Pampero SQL y el Visualizador Algoritmos y Estructuras.'
};

// Por app: "tagline" y "intro" encabezan la tarjeta; "tags" son los temas y
// "features" las funciones principales (seis en cada una, para que las
// tarjetas queden parejas). "alt" describe la captura.
export const APP_PAGES = {
  ide: {
    name: 'IDE Online C23',
    path: '/ide-c23',
    title: 'IDE Online C23 · Compilador de C en el navegador | asado',
    description:
      'Editor, compilador de C23 y terminal interactiva en el navegador: escribir, compilar y ejecutar ' +
      'programas en C sin instalar nada. Software libre para cursos de programación.',
    tagline: 'Escribir, compilar y ejecutar C, sin instalar nada',
    intro:
      'Un entorno de desarrollo completo para los primeros cursos de programación: el editor, el ' +
      'compilador y la terminal en una sola pantalla, con los archivos siempre disponibles.',
    tags: ['C23', 'GCC', 'Terminal interactiva'],
    alt: 'IDE Online C23: un programa en C en el editor y su ejecución en la terminal',
    features: [
      { title: 'Editor de C', text: 'Chequeo de sintaxis mientras se escribe, formateador y varios archivos en pestañas.' },
      { title: 'Compilación en C23', text: 'Errores y advertencias del compilador a la vista, listos para corregir.' },
      { title: 'Terminal interactiva', text: 'Los programas piden datos por teclado y responden al momento.' },
      { title: 'utilidades.h', text: 'Biblioteca propia para leer números y texto con validación.' },
      { title: 'Archivos y plantillas', text: 'Carpetas, autoguardado, descarga y programas de ejemplo para empezar.' },
      { title: 'Trabajo con docentes', text: 'Los archivos se pueden compartir con los docentes del curso.' }
    ]
  },
  'pampero-sql': {
    name: 'Pampero SQL',
    path: '/pampero-sql',
    title: 'Pampero SQL · Practicar consultas SQL online | asado',
    description:
      'Laboratorio de SQL en el navegador: consultas sobre una base PostgreSQL de ejemplo en español, ' +
      'con autocompletado y guías de ejercicios con verificación automática.',
    tagline: 'Consultas SQL sobre PostgreSQL, con ejercicios',
    intro:
      'Un laboratorio para practicar SQL en PostgreSQL con Pampero, una base de ejemplo en español con ' +
      'productos, clientes, empleados y pedidos. Sin servidores que instalar ni datos que cargar.',
    tags: ['SQL', 'PostgreSQL', 'Ejercicios'],
    alt: 'Pampero SQL: el esquema de la base, una consulta con JOIN y GROUP BY, y su resultado',
    features: [
      { title: 'Consultas en PostgreSQL', text: 'JOIN, agrupamientos y subconsultas, con el resultado al lado del editor.' },
      { title: 'Esquema a la vista', text: 'Tablas y columnas con sus tipos; un clic las inserta en la consulta.' },
      { title: 'Autocompletado', text: 'Sugiere tablas, columnas y palabras clave mientras se escribe.' },
      { title: 'Guías de ejercicios', text: 'Enunciados por dificultad, con el progreso de cada guía.' },
      { title: 'Verificación automática', text: 'Compara el resultado con el esperado e indica qué revisar.' },
      { title: 'Historial', text: 'Las consultas anteriores quedan en la cuenta para volver a usarlas.' }
    ]
  },
  'visualizador-ae': {
    name: 'Visualizador Algoritmos y Estructuras',
    path: '/visualizador-ae',
    title: 'Visualizador de algoritmos y estructuras de datos | asado',
    description:
      'Estructuras de datos y algoritmos animados paso a paso: listas enlazadas, árboles ABB y AVL, heap, ' +
      'tablas hash, grafos con BFS, DFS y Dijkstra, y ordenamiento.',
    tagline: 'Estructuras de datos y algoritmos, paso a paso',
    intro:
      'Cada operación se ve como una animación que se puede pausar, retroceder y repetir, con la ' +
      'explicación de lo que cambia en cada paso.',
    tags: ['Listas', 'Árboles', 'Heap', 'Tablas hash', 'Grafos', 'Ordenamiento'],
    alt: 'Visualizador Algoritmos y Estructuras: Dijkstra sobre un grafo ponderado y sus listas de adyacencia',
    features: [
      { title: 'Listas enlazadas', text: 'Simples, dobles y circulares, con cada cambio de puntero.' },
      { title: 'Árboles ABB y AVL', text: 'Inserción, eliminación, recorridos, factor de equilibrio y rotaciones.' },
      { title: 'Heap y top-k', text: 'La cola de prioridad vista a la vez como árbol y como arreglo.' },
      { title: 'Tablas hash', text: 'Encadenamiento o sondeo lineal, factor de carga y redimensión.' },
      { title: 'Grafos', text: 'BFS, DFS, camino con menos aristas y Dijkstra sobre listas de adyacencia.' },
      { title: 'Ordenamiento y descargas', text: 'Selección, inserción y burbuja; dibujos en PNG o SVG.' }
    ]
  }
};
