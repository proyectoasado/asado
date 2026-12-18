// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Maxi Castro y colaboradores de asado (ver api/lib/LICENSE)
//
// Desactiva las macros free/realloc del header: acá se usan las originales.
#define UTILIDADES_IMPLEMENTACION
#include "utilidades.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdarg.h>    // Para va_list, va_start, va_copy, va_end
#include <errno.h>
#include <limits.h>
#include <float.h>
#include <ctype.h>     // isspace
#include <math.h>      // isfinite, HUGE_VAL, HUGE_VALF (macros, no requieren -lm)

#define BLOQUE_LECTURA 256

// Cabecera de la implementación:
// - Se usa stdarg para los prompts con formato.
// - errno/limits/float permiten detectar desbordes al convertir números.
// - Los strings devueltos por leer_string se anotan en un registro y se
//   liberan solos al terminar el programa (destructor). Así el estudiante no
//   necesita free() en las primeras clases; si lo llama, utilidades_free los
//   quita del registro y no hay doble liberación.
// - El registro es la única variable global; la librería no es reentrante
//   (tampoco lo es stdin).

// ---------------------------------------------------------------------------
// FREE Y REALLOC ORIGINALES
// ---------------------------------------------------------------------------
// El IDE enlaza con -Wl,--wrap=free,--wrap=realloc: todo free/realloc del
// programa (de cualquier archivo, o vía puntero a función) llega a
// __wrap_free/__wrap_realloc, y las originales quedan como __real_free y
// __real_realloc. Se declaran débiles: si se compila sin --wrap no existen
// (valen NULL) y se usan free/realloc directamente.
extern void  __real_free(void *p) __attribute__((weak));
extern void *__real_realloc(void *p, size_t tam) __attribute__((weak));

static void libc_free(void *p) {
    if (__real_free) __real_free(p);
    else free(p);
}

static void *libc_realloc(void *p, size_t tam) {
    return __real_realloc ? __real_realloc(p, tam) : realloc(p, tam);
}

// ---------------------------------------------------------------------------
// REGISTRO DE STRINGS (liberación automática)
// ---------------------------------------------------------------------------

static char  **registro = NULL;   // punteros devueltos por leer_string
static size_t  registro_cant = 0;
static size_t  registro_cap = 0;

// Anota un string en el registro. Si no hay memoria para anotarlo, el string
// igual se devuelve (en el peor caso queda sin liberar al salir).
static void registrar(char *s) {
    if (registro_cant == registro_cap) {
        size_t nueva_cap = registro_cap == 0 ? 16 : registro_cap * 2;
        char **nuevo = libc_realloc(registro, nueva_cap * sizeof *nuevo);
        if (!nuevo) return;
        registro = nuevo;
        registro_cap = nueva_cap;
    }
    registro[registro_cant++] = s;
}

// Busca un puntero en el registro (desde el más reciente, que es el caso
// típico) y devuelve su posición, o -1 si no está.
static long buscar(const void *p) {
    for (size_t i = registro_cant; i > 0; i--) {
        if (registro[i - 1] == p) return (long)(i - 1);
    }
    return -1;
}

// Libera un puntero. Si venía de leer_string, primero lo saca del registro.
void utilidades_free(void *p) {
    if (p == NULL) return;
    long i = buscar(p);
    if (i >= 0) {
        registro[i] = registro[--registro_cant];   // el último ocupa su lugar
    }
    libc_free(p);
}

// realloc puede mover el bloque: si estaba registrado, se actualiza la
// dirección anotada para que el destructor no libere un puntero viejo.
void *utilidades_realloc(void *p, size_t tam) {
    long i = (p != NULL) ? buscar(p) : -1;
    void *nuevo = libc_realloc(p, tam);
    if (i >= 0 && (nuevo != NULL || tam == 0)) {
        if (nuevo != NULL) {
            registro[i] = nuevo;
        } else {
            registro[i] = registro[--registro_cant];
        }
    }
    return nuevo;
}

// Puntos de entrada de --wrap (ver arriba): sin esa opción no se usan.
void __wrap_free(void *p) { utilidades_free(p); }
void *__wrap_realloc(void *p, size_t tam) { return utilidades_realloc(p, tam); }

// Se ejecuta automáticamente al terminar el programa (después de main o de
// exit). Libera todos los strings que el estudiante no liberó.
__attribute__((destructor))
static void liberar_registro(void) {
    for (size_t i = 0; i < registro_cant; i++) {
        libc_free(registro[i]);
    }
    libc_free(registro);
    registro = NULL;
    registro_cant = registro_cap = 0;
}

// ---------------------------------------------------------------------------
// FUNCIONES INTERNAS AUXILIARES
// ---------------------------------------------------------------------------

// Aplica el formato del prompt UNA sola vez y devuelve el texto resultante en
// el heap (sin límite de largo). Se usa va_copy porque vsnprintf se llama dos
// veces: una para medir y otra para escribir.
static char *formatear(const char *fmt, va_list args) {
    va_list copia;
    va_copy(copia, args);
    int largo = vsnprintf(NULL, 0, fmt, copia);
    va_end(copia);
    if (largo < 0) largo = 0;

    char *texto = malloc((size_t)largo + 1);
    if (!texto) return NULL;
    vsnprintf(texto, (size_t)largo + 1, fmt, args);
    return texto;
}

// Muestra el prompt (ya formateado: se imprime tal cual, sin volver a
// interpretar los %) y lee una línea completa de cualquier largo.
// Devuelve la línea sin el salto final, en el heap y SIN registrar
// (la usan las funciones numéricas, que la liberan enseguida).
// Devuelve NULL si se llegó al fin de la entrada sin leer nada.
static char *leer_linea(const char *prompt) {
    if (prompt) fputs(prompt, stdout);
    fflush(stdout);   // el prompt debe verse antes de esperar la entrada

    size_t cap = BLOQUE_LECTURA, len = 0;
    char *linea = malloc(cap);
    if (!linea) return NULL;

    // fgets lee de a bloques; si la línea no entró completa (no hay '\n'),
    // se agranda el buffer y se sigue leyendo. Así no quedan restos en
    // stdin que "contaminen" la lectura siguiente.
    while (fgets(linea + len, (int)(cap - len), stdin)) {
        len += strlen(linea + len);
        if (len > 0 && linea[len - 1] == '\n') break;   // línea completa
        if (cap - len < 2) {
            char *mas = libc_realloc(linea, cap * 2);
            if (!mas) { libc_free(linea); return NULL; }
            linea = mas;
            cap *= 2;
        }
    }

    if (len == 0 && (feof(stdin) || ferror(stdin))) {   // EOF sin datos
        libc_free(linea);
        return NULL;
    }

    // Quitar el salto de línea final ("\n" o "\r\n" si viene de Windows).
    if (len > 0 && linea[len - 1] == '\n') linea[--len] = '\0';
    if (len > 0 && linea[len - 1] == '\r') linea[--len] = '\0';
    return linea;
}

// Devuelve 1 si desde p hasta el final solo hay espacios (permite "42 ").
static int solo_espacios(const char *p) {
    while (*p && isspace((unsigned char)*p)) p++;
    return *p == '\0';
}

// Arma el prompt a partir del formato y los argumentos variables.
#define ARMAR_PROMPT(variable, formato)        \
    va_list args_;                             \
    va_start(args_, formato);                  \
    char *variable = formatear(formato, args_); \
    va_end(args_)

// ---------------------------------------------------------------------------
// IMPLEMENTACIÓN DE LEER_STRING
// ---------------------------------------------------------------------------
// Lee una línea completa (a diferencia de scanf("%s"), acepta espacios y no
// deja restos en el buffer) y devuelve una copia en el heap, anotada en el
// registro para liberarse sola al terminar el programa.
string leer_string(const char *prompt, ...) {
    ARMAR_PROMPT(p, prompt);
    char *s = leer_linea(p);
    libc_free(p);
    if (s) registrar(s);
    return s;
}

// ---------------------------------------------------------------------------
// IMPLEMENTACIÓN DE LEER_INT
// ---------------------------------------------------------------------------
int leer_int(const char *prompt, ...) {
    // El prompt se expande UNA sola vez; el bucle de reintento lo reutiliza.
    ARMAR_PROMPT(p, prompt);

    while (1) {
        char *s = leer_linea(p);
        if (s == NULL) { libc_free(p); return 0; }   // EOF

        // strtol convierte y deja en endptr el primer carácter no numérico.
        // errno se pone a 0 antes porque solo se actualiza en caso de error.
        char *endptr;
        errno = 0;
        long valor = strtol(s, &endptr, 10);

        // Entrada no numérica: nada convertido o texto sobrante ("12abc").
        // Se aceptan espacios antes (strtol los saltea) y después.
        if (endptr == s || !solo_espacios(endptr)) {
            printf("Error: Entrada no numerica. Intenta de nuevo.\n");
            libc_free(s);
            continue;
        }
        // Desborde de long o fuera del rango de int: se rechaza.
        if (errno == ERANGE || valor > INT_MAX || valor < INT_MIN) {
            printf("Error: Valor fuera de rango. Intenta de nuevo.\n");
            libc_free(s);
            continue;
        }

        libc_free(s);
        libc_free(p);
        return (int)valor;
    }
}

// ---------------------------------------------------------------------------
// IMPLEMENTACIÓN DE LEER_FLOAT
// ---------------------------------------------------------------------------
// Mismo esquema que leer_int pero con strtof. Acepta notación decimal y
// científica ("1.5", "-2e3"); rechaza texto sobrante, desbordes, "nan" e "inf".
float leer_float(const char *prompt, ...) {
    ARMAR_PROMPT(p, prompt);

    while (1) {
        char *s = leer_linea(p);
        if (s == NULL) { libc_free(p); return 0.0f; }

        char *endptr;
        errno = 0;
        float valor = strtof(s, &endptr);

        // ERANGE con HUGE_VALF es desborde ("1e999"); con valores diminutos
        // (subdesborde) se acepta el resultado aproximado.
        if (endptr != s && errno == ERANGE && (valor == HUGE_VALF || valor == -HUGE_VALF)) {
            printf("Error: Valor fuera de rango. Intenta de nuevo.\n");
            libc_free(s);
            continue;
        }
        // Nada convertido, texto sobrante, o "nan"/"inf" escritos a mano.
        if (endptr == s || !solo_espacios(endptr) || !isfinite(valor)) {
            printf("Error: Entrada no numerica. Intenta de nuevo.\n");
            libc_free(s);
            continue;
        }

        libc_free(s);
        libc_free(p);
        return valor;
    }
}

// ---------------------------------------------------------------------------
// IMPLEMENTACIÓN DE LEER_DOUBLE
// ---------------------------------------------------------------------------
// Igual que leer_float pero con doble precisión (strtod).
double leer_double(const char *prompt, ...) {
    ARMAR_PROMPT(p, prompt);

    while (1) {
        char *s = leer_linea(p);
        if (s == NULL) { libc_free(p); return 0.0; }

        char *endptr;
        errno = 0;
        double valor = strtod(s, &endptr);

        // ERANGE con HUGE_VAL es desborde ("1e999"); con valores diminutos
        // (subdesborde) se acepta el resultado aproximado.
        if (endptr != s && errno == ERANGE && (valor == HUGE_VAL || valor == -HUGE_VAL)) {
            printf("Error: Valor fuera de rango. Intenta de nuevo.\n");
            libc_free(s);
            continue;
        }
        // Nada convertido, texto sobrante, o "nan"/"inf" escritos a mano.
        if (endptr == s || !solo_espacios(endptr) || !isfinite(valor)) {
            printf("Error: Entrada no numerica. Intenta de nuevo.\n");
            libc_free(s);
            continue;
        }

        libc_free(s);
        libc_free(p);
        return valor;
    }
}

// ---------------------------------------------------------------------------
// IMPLEMENTACIÓN DE LEER_CHAR
// ---------------------------------------------------------------------------
// Solo acepta exactamente un carácter (sin contar el salto de línea);
// cualquier otra entrada se rechaza y se vuelve a pedir. Evita el problema
// clásico de scanf("%c") que toma el salto de línea anterior.
// Nota: letras como 'ñ' o 'á' ocupan 2 bytes en UTF-8, no entran en un char.
char leer_char(const char *prompt, ...) {
    ARMAR_PROMPT(p, prompt);

    while (1) {
        char *s = leer_linea(p);
        if (s == NULL) { libc_free(p); return '\0'; }   // EOF: no hay más entrada

        if (strlen(s) == 1) {
            char resultado = s[0];
            libc_free(s);
            libc_free(p);
            return resultado;
        }
        printf("Error: Ingrese un solo caracter.\n");
        libc_free(s);
    }
}
