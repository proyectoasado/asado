// Historial de versiones público (página /novedades), de toda la plataforma
// asado y sus apps. Al nombrar una app, siempre con su nombre completo
// ("el IDE Online C23"), porque hay varias.
//
// Es para usuarios: qué incorpora cada versión, sin detalles internos (eso va
// en CHANGELOG.md). Tono:
// - Lineal, hacia adelante: cada versión suma sobre la anterior; se cuenta lo
//   que hay, no lo que se dejó de hacer.
// - Impersonal y sobrio: describe cambios en la plataforma. No se le habla al
//   lector (nada de "podés", "tu cuenta", "escribinos") ni se usa tono de
//   propaganda ("todo listo", "a tu gusto", "sin miedo").
// - Los créditos y autores de cada app van en "Acerca de", no acá.
// - Seguridad: se puede decir que algo se mejoró, en términos generales. No
//   se describe cómo funciona una protección (qué se aísla, cómo se
//   identifica a alguien, qué tipo de captcha) ni qué fallaba antes: nada que
//   permita deducir una debilidad. El detalle técnico va en CHANGELOG.md.
// Al publicar una versión nueva se agrega una entrada al principio del
// arreglo, con la misma versión que VERSION.
export const RELEASES = [
  {
    version: '0.2.0',
    date: '2026-12-29',
    title: 'Árboles, heap, tablas hash y grafos en el Visualizador Algoritmos y Estructuras',
    summary:
      'El Visualizador Algoritmos y Estructuras incorpora árboles binarios de búsqueda y AVL, heap, top-k, ' +
      'tablas hash y grafos, animados paso a paso, y mejoras en el visor y en el manejo de archivos.',
    sections: [
      {
        icon: '🔥',
        title: 'Plataforma',
        items: [
          'Inicio renovado: cada aplicación se presenta con una captura, sus temas y sus funciones principales.',
          'Cada institución puede elegir si los buscadores indexan las páginas públicas de su instalación.'
        ]
      },
      {
        icon: '🌳',
        title: 'Árboles',
        items: [
          'Árboles binarios de búsqueda y AVL, con enteros o texto: inserción, eliminación, búsqueda y recorridos inorden, preorden, postorden y por niveles.',
          'En los AVL se muestran la altura y el factor de equilibrio de cada nodo, y las rotaciones simples y dobles.',
          'Al eliminar un nodo con dos hijos se elige si lo reemplaza el menor de los mayores o el mayor de los menores.'
        ]
      },
      {
        icon: '🔺',
        title: 'Heap y top-k',
        items: [
          'Heap como cola de prioridad, de mínimos o de máximos, visto a la vez como árbol y como arreglo: inserción, extracción y consulta del extremo.',
          'Top-k: búsqueda de las k claves mayores o menores de una entrada con un heap de tamaño k.'
        ]
      },
      {
        icon: '🗂️',
        title: 'Tablas hash',
        items: [
          'Resolución de colisiones por encadenamiento o por sondeo lineal con lápidas: inserción, búsqueda y eliminación.',
          'El factor de carga y el umbral están siempre a la vista. Al superar el umbral, la tabla se redimensiona y se muestra la reubicación de cada clave; el umbral y el tamaño nuevo son configurables.'
        ]
      },
      {
        icon: '🕸️',
        title: 'Grafos',
        items: [
          'Grafos dirigidos o no dirigidos, con o sin pesos, representados con listas de adyacencia y con la matriz de adyacencia como vista alternativa. Los vértices se acomodan arrastrándolos.',
          'Recorridos en anchura (BFS) y en profundidad (DFS), camino con menos aristas entre dos vértices y caminos mínimos con Dijkstra.',
          'Al seleccionar un vértice se destacan sus adyacentes y se informa su grado.'
        ]
      },
      {
        icon: '🧩',
        title: 'Visor y archivos',
        items: [
          'En todas las estructuras, un clic en un elemento lo destaca y un clic afuera quita las marcas. Las descargas en PNG y SVG conservan lo que se ve.',
          'El historial de operaciones aparece minimizado y se abre desde su título, lo que deja más espacio para el dibujo.',
          'Las confirmaciones se muestran en una ventana propia. Al pasar a otro archivo con cambios sin guardar, permite guardarlos, descartarlos o cancelar.'
        ]
      }
    ]
  },
  {
    version: '0.1.1',
    date: '2026-12-21',
    title: 'Mejoras en la terminal del IDE Online C23',
    summary:
      'La terminal del IDE Online C23 muestra y recibe correctamente las tildes y la ñ, y aparece debajo ' +
      'del editor por defecto.',
    sections: [
      {
        icon: '💻',
        title: 'IDE Online C23',
        items: [
          'Las tildes y la ñ se muestran sin caracteres rotos en la terminal, y al borrarlas durante la entrada de datos se borra el carácter completo.',
          'Las vocales con tilde escritas con tecla muerta ya no se duplican en Firefox sobre Linux.',
          'La terminal aparece debajo del editor por defecto; la posición elegida antes se conserva.'
        ]
      },
      {
        icon: '🗄️',
        title: 'Pampero SQL',
        items: [
          'Mejoras de seguridad.'
        ]
      }
    ]
  },
  {
    version: '0.1.0',
    date: '2026-12-18',
    title: 'Primera versión de asado',
    summary:
      'Primera versión de asado, una plataforma de aplicaciones para la enseñanza de la programación y ' +
      'las bases de datos, con una sola cuenta para todas. Incluye tres aplicaciones: el IDE Online C23, ' +
      'Pampero SQL y el Visualizador Algoritmos y Estructuras.',
    sections: [
      {
        icon: '🏠',
        title: 'Plataforma asado',
        items: [
          'Una sola cuenta da acceso a todas las aplicaciones; cada una se habilita en la cuenta con su código o desde la administración.',
          'Un único campo en el inicio para los códigos: según el código, habilita una aplicación o suma a un curso.',
          'En el inicio, la tarjeta de cada aplicación enumera sus funciones principales, y las que admiten invitados tienen su propio ingreso con código de invitado.',
          'El selector de aplicaciones lleva de una a otra, al inicio o a Soporte; cada aplicación tiene su propia dirección.',
          'Tema claro u oscuro. "Acerca de" reúne a asado y a todas sus aplicaciones, cada una con su autor.'
        ]
      },
      {
        icon: '👤',
        title: 'Cuentas',
        items: [
          'Según la configuración de la institución, crear una cuenta puede requerir un código de registro, la confirmación del email, ambas cosas o ninguna.',
          'Cambio de la propia contraseña desde el menú de usuario, con las condiciones que debe cumplir y una indicación de su fortaleza; al cambiarla se cierran las sesiones abiertas en otros dispositivos.',
          'Con el envío de mails activado, una contraseña olvidada se restablece con un enlace enviado por mail.',
          'Verificación anti-bots integrada en la plataforma, sin servicios de terceros.'
        ]
      },
      {
        icon: '🏫',
        title: 'Cursos',
        items: [
          'Los cursos son de la plataforma: tienen año y período lectivo y valen para todas las aplicaciones.',
          'Un estudiante puede estar en varios cursos y se suma con el código del curso.',
          '"Mis cursos" aparece para quienes están en algún curso: muestra los docentes del curso o, para docentes, sus estudiantes con su último ingreso.',
          'Los docentes pueden restablecer la contraseña de sus estudiantes.'
        ]
      },
      {
        icon: '💻',
        title: 'IDE Online C23',
        items: [
          'Editor de C con resaltado de sintaxis, chequeo de sintaxis durante la escritura y hasta 5 archivos abiertos en pestañas.',
          'Formateo automático del código en estilo K&R o Allman (Shift+Alt+F).',
          'Autoguardado cada 5 segundos, desactivable para guardar a mano (Ctrl+S); sin autoguardado, se puede ejecutar el borrador en pantalla o la última versión guardada.',
          'Compilación con el estándar C23 y terminal interactiva para los programas que leen datos por teclado, con los errores y advertencias en colores.',
          'utilidades.h para leer datos con validación, con plantillas de ejemplo y una guía de C23 desde el botón Ayuda.',
          'Archivos .c y .h en carpetas: creación, renombrado, movimiento arrastrando, eliminación y descarga del proyecto en un ZIP.',
          'Terminal a la derecha o abajo, y paneles que cambian de tamaño arrastrando la línea que los separa.',
          'Los estudiantes comparten archivos con los docentes de sus cursos, que los abren en solo lectura y pueden ejecutarlos.',
          'Acceso de invitado con un código, por tiempo y con una cantidad de ejecuciones.'
        ]
      },
      {
        icon: '🗄️',
        title: 'Pampero SQL',
        items: [
          'Consultas SQL sobre Pampero, una base de datos de ejemplo en español (una adaptación de Northwind), en PostgreSQL y de solo lectura.',
          'Panel lateral con las tablas y sus columnas, y autocompletado de tablas, columnas y palabras clave.',
          'Ctrl+Enter ejecuta la consulta o solo la parte seleccionada; los resultados indican la cantidad de filas y el tiempo, y los errores se muestran con una pista para corregirlos.',
          'Guías de ejercicios con verificación automática.',
          'Historial de las últimas consultas, guardado en la cuenta.',
          'Resultados a la derecha o debajo del editor, paneles de ancho ajustable y tamaño de letra configurable.',
          'Acceso de invitado con un código y una cantidad de consultas por código.',
          'Administración propia: registro de consultas y verificaciones, usuarios con la aplicación y códigos de acceso. Los docentes ven la actividad de sus estudiantes y pueden restablecer su contraseña.'
        ]
      },
      {
        icon: '🧩',
        title: 'Visualizador Algoritmos y Estructuras',
        items: [
          'Listas enlazadas simple, doblemente enlazada y circular simple, con datos enteros o de texto corto.',
          'Inserción, eliminación, búsqueda y recorrido animados paso a paso, incluido cada cambio de puntero, con velocidades de 0.25x a 2x.',
          'Ordenamiento de arreglos de enteros por selección, inserción y burbuja, con los índices marcados y contadores de comparaciones e intercambios.',
          'Visor con zoom y desplazamiento, y descarga del dibujo como imagen PNG o SVG.',
          'Historial de operaciones con deshacer, rehacer y reproducción.',
          'Las estructuras se guardan en la cuenta y se pueden importar y exportar en JSON.',
          'Acceso de invitado con un código y una cantidad de guardados por código.'
        ]
      },
      {
        icon: '🛟',
        title: 'Soporte',
        items: [
          'Formulario de Soporte para consultas sobre la plataforma y cada aplicación, disponible también sin cuenta.',
          'Con cuenta, "Mis consultas" lista las consultas enviadas, su estado y las respuestas; con el envío de mails activado, también llegan por correo.'
        ]
      },
      {
        icon: '⚙️',
        title: 'Administración',
        items: [
          'Cuentas y roles, aplicaciones de cada persona, cursos (con carga por CSV y códigos de curso), códigos de registro, de acceso a aplicaciones y de invitado, bloqueos, soporte y estado del sistema.',
          'Registros de inicios de sesión, acciones y ejecuciones, con filtros.',
          'Cada aplicación puede tener su propia administración, a cargo de administradores de la aplicación.'
        ]
      },
      {
        icon: '🔒',
        title: 'Seguridad',
        items: [
          'Cada programa se ejecuta aislado, con límites de tiempo y memoria.',
          'Protección contra intentos repetidos de ingreso.',
          'Cada persona ve solo sus propios datos, salvo lo que comparte con sus docentes.'
        ]
      }
    ]
  }
];
