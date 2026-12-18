# SPDX-License-Identifier: MIT
# Las plantillas que se entregan a los usuarios son MIT (ver api/lib/LICENSE):
# los programas de los alumnos que partan de ellas son de sus autores.
"""
Plantillas de código que se crean en el espacio de cada usuario nuevo.
"""

# Contenidos de las plantillas por defecto
# Cada valor es el código C completo que se guarda como archivo en el espacio
# del usuario. Se mantienen aquí (y no en disco) para que la API no dependa de
# archivos externos y para poder recrearlas con save_file. Los textos usan
# escapes (\n, \") porque están dentro de un string de Python.
DEFAULT_TEMPLATES = {
    # Ejemplo básico: entrada de datos con leer_string/leer_int de utilidades.h.
    "templates/saludo.c": """#include <stdio.h>
#include "utilidades.h"

int main(void) {
    printf("=====================================\\n");
    printf("   Bienvenido a C23 y utilidades.h   \\n");
    printf("=====================================\\n\\n");

    // leer_string lee una línea completa, con espacios y de cualquier largo.
    // No hace falta free(): utilidades libera estos strings al terminar.
    string nombre = leer_string("¿Cómo te llamás? ");

    // El mensaje acepta formato, igual que printf.
    int edad = leer_int("Hola %s, ¿cuántos años tenés? ", nombre);

    printf("\\nGenial, %s! El próximo año vas a cumplir %d años.\\n", nombre, edad + 1);
    return 0;
}
""",

    # Ejemplo con double y un % en el mensaje (se escribe %%, como en printf).
    "templates/descuento.c": """#include <stdio.h>
#include "utilidades.h"

int main(void) {
    printf("--- Calculadora de Descuentos ---\\n\\n");

    double precio = leer_double("Precio del producto: $");
    int descuento = leer_int("Descuento a aplicar (%%): ");

    double ahorro = precio * descuento / 100.0;
    printf("\\nAhorrás $%.2f: pagás $%.2f (%d%% menos).\\n", ahorro, precio - ahorro, descuento);
    return 0;
}
""",

    # Ejemplo con float y estructuras condicionales (promedio de notas).
    "templates/calculadora.c": """#include <stdio.h>
#include "utilidades.h"

int main(void) {
    printf("--- Calculadora de Promedio ---\\n\\n");

    float nota1 = leer_float("Ingresá la primera nota (0 a 10): ");
    float nota2 = leer_float("Ingresá la segunda nota (0 a 10): ");
    float promedio = (nota1 + nota2) / 2.0f;

    printf("\\nPromedio final: %.2f\\n", promedio);
    if (promedio >= 7.0f) {
        printf("Estado: ¡Promocionado/a! 🎉\\n");
    } else if (promedio >= 4.0f) {
        printf("Estado: Regular (rinde final) 📚\\n");
    } else {
        printf("Estado: Debe recursar ⚠️\\n");
    }

    return 0;
}
""",

    # Ejemplo de menú con switch y lectura de un solo carácter.
    "templates/menu_opciones.c": """#include <stdio.h>
#include "utilidades.h"

int main(void) {
    printf("=== Menú de Opciones ===\\n");
    printf("A - Abrir cuenta\\n");
    printf("B - Consultar saldo\\n");
    printf("S - Salir\\n\\n");

    char opcion = leer_char("Elegí una opción (A/B/S): ");

    switch (opcion) {
        case 'A': case 'a':
            printf("Seleccionaste: Abrir cuenta.\\n");
            break;
        case 'B': case 'b':
            printf("Tu saldo actual es $150,000.\\n");
            break;
        case 'S': case 's':
            printf("¡Hasta luego!\\n");
            break;
        default:
            printf("Opción desconocida: '%c'\\n", opcion);
            break;
    }

    return 0;
}
""",

    # Ejemplo de bucle while con validación de entrada y acumulador.
    "templates/bucle_validacion.c": """#include <stdio.h>
#include "utilidades.h"

int main(void) {
    int objetivo = 100;
    int acumulado = 0;
    int contador = 0;

    printf("Sumá números hasta llegar a %d!\\n\\n", objetivo);

    while (acumulado < objetivo) {
        int num = leer_int("Ingresá un número entero positivo: ");
        if (num <= 0) {
            printf("Por favor, ingresá un número mayor a 0.\\n");
            continue;
        }
        acumulado += num;
        contador++;
        int restante = (objetivo > acumulado) ? (objetivo - acumulado) : 0;
        printf("Llevás acumulado: %d (faltan %d)\\n", acumulado, restante);
    }

    printf("\\n¡Felicitaciones! Llegaste a %d en %d intentos.\\n", acumulado, contador);
    return 0;
}
"""
}
