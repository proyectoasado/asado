// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Maxi Castro y colaboradores de asado (ver api/lib/LICENSE)
//
// utilidades.h
//
// Biblioteca didáctica para leer datos desde el teclado de forma segura,
// sin lidiar con scanf, buffers ni validaciones:
//   leer_string, leer_int, leer_float, leer_double, leer_char
//
// Cada función muestra un mensaje (con formato, como printf:
// leer_int("Edad de %s: ", nombre)) y espera que el usuario escriba un valor
// en una sola línea, de cualquier largo. Si el valor no es válido, muestra un
// error y vuelve a preguntar. Se aceptan espacios antes y después de un número.
//
// Memoria: los strings que devuelve leer_string se liberan solos al terminar
// el programa. Llamar a free() sobre ellos es opcional y seguro.
//
// Fin de la entrada (EOF, por ejemplo Ctrl+D o entrada redirigida agotada):
//   leer_string devuelve NULL
//   leer_int devuelve 0, leer_float y leer_double devuelven 0.0
//   leer_char devuelve '\0'

#ifndef UTILIDADES_H
#define UTILIDADES_H

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdarg.h>
#include <errno.h>
#include <limits.h>
#include <float.h>

// Un string es una secuencia de caracteres terminada en '\0'.
// En C no es un tipo primitivo: es un puntero a char.
typedef char *string;

// format(printf, 1, 2): el compilador revisa el mensaje igual que en printf
// (avisa, por ejemplo, si tiene un %d sin su valor). Un mensaje vacío ("")
// es válido: se desactiva el aviso de formato de largo cero.
#pragma GCC diagnostic ignored "-Wformat-zero-length"
string leer_string(const char *prompt, ...) __attribute__((format(printf, 1, 2)));
int    leer_int(const char *prompt, ...)    __attribute__((format(printf, 1, 2)));
float  leer_float(const char *prompt, ...)  __attribute__((format(printf, 1, 2)));
double leer_double(const char *prompt, ...) __attribute__((format(printf, 1, 2)));
char   leer_char(const char *prompt, ...)   __attribute__((format(printf, 1, 2)));

// Versiones de free y realloc que conocen los strings de leer_string.
// No hace falta llamarlas directamente: las macros de abajo hacen que
// free(...) y realloc(...) en el código del estudiante pasen por acá.
void  utilidades_free(void *p);
void *utilidades_realloc(void *p, size_t tam);

// Las macros se definen después de incluir <stdlib.h>, para no alterar sus
// declaraciones. La implementación (utilidades.c) las desactiva.
//
// El IDE además enlaza con -Wl,--wrap=free,--wrap=realloc, así que también
// pasan por la librería los free de archivos que no incluyen este header y
// los que se hacen a través de un puntero a función. Al compilar a mano sin
// esa opción, liberar un string de leer_string desde un archivo que no
// incluye utilidades.h provoca una doble liberación al terminar el programa.
#ifndef UTILIDADES_IMPLEMENTACION
#define free(p)       utilidades_free(p)
#define realloc(p, n) utilidades_realloc((p), (n))
#endif

#endif // UTILIDADES_H
