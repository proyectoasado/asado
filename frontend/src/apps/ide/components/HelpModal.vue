<template>
  <AppModal
    :model-value="modelValue"
    title="📚 Documentación y Librerías C23"
    max-width="780px"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <div class="help-content">
      <!-- Aviso sobre bool: es parte del lenguaje desde C23 (2023), no una novedad -->
      <div class="c23-notice">
        <strong>💡 <code>bool</code> en C:</strong> desde el estándar C23, <code>bool</code>, <code>true</code> y <code>false</code> son <strong>palabras reservadas del lenguaje</strong>, como <code>int</code> o <code>char</code>, así que no hace falta incluir <code>&lt;stdbool.h&gt;</code>. Si lo ves incluido en código o apuntes más viejos, es de cuando C todavía no los traía incorporados.
      </div>

      <!-- Selector de pestañas de documentación -->
      <div class="help-tabs">
        <button
          v-for="lib in libraries"
          :key="lib.name"
          class="help-tab-btn"
          :class="{ active: activeLib === lib.name }"
          @click="activeLib = lib.name"
        >
          {{ lib.name }}
        </button>
      </div>

      <!-- Detalle de la librería seleccionada -->
      <div v-if="currentLib" class="help-lib-detail">
        <h4>{{ currentLib.title }} (<code>{{ currentLib.header }}</code>)</h4>
        <p class="help-lib-desc">{{ currentLib.description }}</p>

        <div class="help-functions-list">
          <h5>Funciones principales:</h5>
          <ul>
            <li v-for="fn in currentLib.functions" :key="fn.name">
              <code>{{ fn.signature }}</code>: {{ fn.desc }}
            </li>
          </ul>
        </div>

        <div v-if="currentLib.types" class="help-functions-list">
          <h5>Tipos que define:</h5>
          <ul>
            <li v-for="t in currentLib.types" :key="t.signature">
              <code>{{ t.signature }}</code>: {{ t.desc }}
            </li>
          </ul>
        </div>

        <div class="help-code-sample">
          <h5>Ejemplo de uso:</h5>
          <pre><code>{{ currentLib.example }}</code></pre>
        </div>
      </div>

      <!-- Restricciones de Seguridad -->
      <div class="security-notice">
        <h5>🔒 Seguridad y Restricciones del Sandbox:</h5>
        <p>
          Por motivos de seguridad y aislamiento, los programas se ejecutan sin acceso a internet ni a interfaces de red externas (llamadas a <code>socket()</code> o funciones de red están deshabilitadas). Tampoco es posible acceder o modificar archivos del sistema fuera del proyecto.
        </p>
      </div>
    </div>

    <template #footer>
      <button class="btn btn-secondary" @click="$emit('update:modelValue', false)">
        Entendido
      </button>
    </template>
  </AppModal>
</template>

<script setup>
import { ref, computed } from 'vue';
import AppModal from '@/shared/components/AppModal.vue';

defineProps({
  modelValue: { type: Boolean, default: false }
});

defineEmits(['update:modelValue']);

const activeLib = ref('utilidades.h');

const libraries = [
  {
    name: 'utilidades.h',
    header: '"utilidades.h"',
    title: 'Biblioteca Didáctica del Curso',
    description: 'Simplifica la lectura de datos interactiva por teclado con validación automática y soporte para prompts tipo printf. Además de las funciones, define el tipo string.',
    types: [
      {
        signature: 'typedef char *string;',
        desc: 'En C no existe la palabra reservada string: una cadena de texto se maneja con char*, que es la forma de declarar un string como en otros lenguajes. utilidades.h define string como otro nombre de char* para que el código sea más legible y familiar. Son exactamente lo mismo: podés usar string o char* indistintamente.'
      }
    ],
    functions: [
      { signature: 'leer_int("Edad: ")', desc: 'Lee un número entero con validación.' },
      { signature: 'leer_float("Precio: ")', desc: 'Lee un decimal simple.' },
      { signature: 'leer_double("PI: ")', desc: 'Lee un decimal de doble precisión.' },
      { signature: 'leer_char("Opción: ")', desc: 'Lee un carácter individual.' },
      { signature: 'leer_string("Nombre: ")', desc: 'Lee una línea de texto de cualquier largo. Se libera sola al terminar el programa: free() es opcional.' }
    ],
    example: `#include <stdio.h>
#include "utilidades.h"

int main(void) {
    string nombre = leer_string("¿Cómo te llamás? ");
    int edad = leer_int("Hola %s, ¿cuántos años tenés? ", nombre);
    double precio = leer_double("Precio con 10%% de descuento: $");

    printf("%s tiene %d años y paga $%.2f.\\n", nombre, edad, precio);
    return 0; // no hace falta free(): leer_string se libera solo
}`
  },
  {
    name: '<stdio.h>',
    header: '<stdio.h>',
    title: 'Entrada y Salida Estándar',
    description: 'Operaciones para imprimir en consola y leer texto.',
    functions: [
      { signature: 'printf(fmt, ...)', desc: 'Imprime texto formateado en consola.' },
      { signature: 'scanf(fmt, ...)', desc: 'Lee datos de entrada con especificadores de formato.' },
      { signature: 'puts(cadena)', desc: 'Escribe una cadena de texto seguida de un salto de línea.' },
      { signature: 'getchar()', desc: 'Lee el siguiente carácter disponible en stdin.' },
      { signature: 'snprintf(buffer, size, fmt, ...)', desc: 'Formatea texto dentro de un buffer con límite de longitud seguro.' }
    ],
    example: `#include <stdio.h>

int main() {
    char nombre[50];
    printf("¿Cómo te llamas? ");
    if (scanf("%49s", nombre) == 1) {
        printf("Bienvenido, %s!\\n", nombre);
    }
    return 0;
}`
  },
  {
    name: '<stdlib.h>',
    header: '<stdlib.h>',
    title: 'Utilidades Generales y Memoria Dinámica',
    description: 'Gestión de memoria en heap, números aleatorios y control del proceso.',
    functions: [
      { signature: 'malloc(size)', desc: 'Reserva un bloque de memoria dinámica en bytes.' },
      { signature: 'free(ptr)', desc: 'Libera la memoria previamente reservada con malloc.' },
      { signature: 'rand()', desc: 'Devuelve un número entero pseudoaleatorio entre 0 y RAND_MAX.' },
      { signature: 'srand(seed)', desc: 'Inicializa la semilla para el generador pseudoaleatorio.' },
      { signature: 'abs(n)', desc: 'Calcula el valor absoluto de un número entero.' },
      { signature: 'atoi(cadena)', desc: 'Convierte una cadena de texto a su valor entero.' }
    ],
    example: `#include <stdio.h>
#include <stdlib.h>
#include <time.h>

int main() {
    srand(time(NULL));
    int aleatorio = (rand() % 100) + 1; // 1 a 100
    printf("Número aleatorio: %d\\n", aleatorio);

    int *vector = malloc(5 * sizeof(int));
    if (vector != NULL) {
        vector[0] = 42;
        printf("Valor en heap: %d\\n", vector[0]);
        free(vector);
    }
    return 0;
}`
  },
  {
    name: '<string.h>',
    header: '<string.h>',
    title: 'Manipulación de Cadenas de Caracteres',
    description: 'Funciones para medir longitud, copiar, comparar y buscar en cadenas terminadas en null.',
    functions: [
      { signature: 'strlen(str)', desc: 'Devuelve la cantidad de caracteres de la cadena (sin contar el \'\\0\').' },
      { signature: 'strcpy(dest, src)', desc: 'Copia el contenido de src en dest.' },
      { signature: 'strncpy(dest, src, n)', desc: 'Copia como máximo n caracteres de forma segura.' },
      { signature: 'strcmp(str1, str2)', desc: 'Compara alfabéticamente dos cadenas (devuelve 0 si son iguales).' },
      { signature: 'strcat(dest, src)', desc: 'Concatena src al final de dest.' },
      { signature: 'strstr(haystack, needle)', desc: 'Busca una subcadena dentro de otra.' }
    ],
    example: `#include <stdio.h>
#include <string.h>

int main() {
    char saludo[30] = "Hola";
    strcat(saludo, " Mundo!");
    printf("%s (Longitud: %zu)\\n", saludo, strlen(saludo));

    if (strcmp(saludo, "Hola Mundo!") == 0) {
        printf("Las cadenas coinciden exactamente.\\n");
    }
    return 0;
}`
  },
  {
    name: '<math.h>',
    header: '<math.h>',
    title: 'Operaciones Matemáticas',
    description: 'Cálculos de potencias, raíces, redondeos y trigonometría básica.',
    functions: [
      { signature: 'pow(base, exp)', desc: 'Calcula base elevada al exponente.' },
      { signature: 'sqrt(x)', desc: 'Calcula la raíz cuadrada de x.' },
      { signature: 'ceil(x)', desc: 'Redondea hacia arriba al entero más próximo.' },
      { signature: 'floor(x)', desc: 'Redondea hacia abajo al entero más próximo.' },
      { signature: 'sin(x), cos(x)', desc: 'Calcula seno y coseno en radianes.' }
    ],
    example: `#include <stdio.h>
#include <math.h>

int main() {
    double hipotenusa = sqrt(pow(3.0, 2) + pow(4.0, 2));
    printf("Hipotenusa de 3 y 4: %.2f\\n", hipotenusa);
    return 0;
}`
  },
  {
    name: '<time.h>',
    header: '<time.h>',
    title: 'Fecha y Tiempo',
    description: 'Manejo de marcas de tiempo del sistema y medición de tiempos de CPU.',
    functions: [
      { signature: 'time(NULL)', desc: 'Devuelve la hora actual en segundos (timestamp Unix).' },
      { signature: 'clock()', desc: 'Devuelve los ticks de CPU consumidos por el programa.' },
      { signature: 'difftime(time1, time2)', desc: 'Calcula la diferencia en segundos entre dos tiempos.' }
    ],
    example: `#include <stdio.h>
#include <time.h>

int main() {
    time_t ahora = time(NULL);
    printf("Timestamp actual: %ld\\n", (long)ahora);
    return 0;
}`
  },
  {
    name: '<ctype.h>',
    header: '<ctype.h>',
    title: 'Clasificación de Caracteres',
    description: 'Verificación y conversión de caracteres ASCII.',
    functions: [
      { signature: 'isdigit(c)', desc: 'Verifica si el carácter es un dígito del 0 al 9.' },
      { signature: 'isalpha(c)', desc: 'Verifica si el carácter es una letra.' },
      { signature: 'isalnum(c)', desc: 'Verifica si es alfanumérico.' },
      { signature: 'toupper(c)', desc: 'Convierte un carácter a mayúscula.' },
      { signature: 'tolower(c)', desc: 'Convierte un carácter a minúscula.' }
    ],
    example: `#include <stdio.h>
#include <ctype.h>

int main() {
    char c = 'a';
    if (isalpha(c)) {
        printf("Letra en mayúscula: %c\\n", toupper(c));
    }
    return 0;
}`
  },
  {
    name: '<assert.h>',
    header: '<assert.h>',
    title: 'Aserciones y Verificación de Invariantes',
    description: 'Herramienta de depuración para garantizar que se cumplan condiciones lógicas.',
    functions: [
      { signature: 'assert(expresion)', desc: 'Si la expresión es falsa (0), detiene el programa e imprime error.' }
    ],
    example: `#include <stdio.h>
#include <assert.h>

int dividir(int a, int b) {
    assert(b != 0); // Falla si b es cero
    return a / b;
}

int main() {
    printf("Resultado: %d\\n", dividir(10, 2));
    return 0;
}`
  }
];

const currentLib = computed(() => {
  return libraries.find(l => l.name === activeLib.value);
});
</script>

<style scoped>
.help-content {
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-height: 70vh;
  overflow-y: auto;
  padding-right: 4px;
}

.c23-notice {
  background: color-mix(in srgb, var(--accent) 15%, transparent);
  border-left: 4px solid var(--accent);
  padding: 10px 14px;
  border-radius: 4px;
  font-size: 13px;
  color: var(--text-main);
}

.help-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  border-bottom: 1px solid var(--border-color);
  padding-bottom: 10px;
}

.help-tab-btn {
  background-color: var(--bg-panel);
  border: 1px solid var(--border-color);
  color: var(--text-muted);
  padding: 5px 12px;
  border-radius: 6px;
  font-size: 12px;
  font-family: var(--font-mono);
  cursor: pointer;
  transition: all 0.15s ease;
}

.help-tab-btn:hover {
  background-color: var(--bg-dark);
  color: var(--text-main);
}

.help-tab-btn.active {
  background-color: var(--accent);
  border-color: var(--accent);
  color: var(--accent-contrast);
}

.help-lib-detail h4 {
  font-size: 15px;
  margin-bottom: 6px;
  color: var(--text-main);
}

.help-lib-desc {
  font-size: 13px;
  color: var(--text-muted);
  margin-bottom: 14px;
}

.help-functions-list h5,
.help-code-sample h5,
.security-notice h5 {
  font-size: 13px;
  color: var(--text-main);
  margin-bottom: 8px;
}

.help-functions-list ul {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
  color: var(--text-muted);
  margin-bottom: 16px;
}

.help-code-sample pre {
  background-color: var(--bg-darkest);
  border: 1px solid var(--border-color);
  padding: 12px;
  border-radius: 6px;
  font-family: var(--font-mono);
  font-size: 12px;
  overflow-x: auto;
  color: var(--text-main);
}

/* El fondo se mezcla con el color de peligro de cada tema y el texto usa
   --text-main para mantener el contraste tanto en el tema claro como en el oscuro. */
.security-notice {
  background: color-mix(in srgb, var(--danger) 12%, var(--bg-dark));
  border-left: 4px solid var(--danger);
  padding: 10px 14px;
  border-radius: 4px;
  font-size: 12px;
  color: var(--text-main);
}
</style>
