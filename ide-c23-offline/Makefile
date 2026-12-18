# SPDX-License-Identifier: MIT
# =====================================================================
#  IDE Online C23 sin conexión: compilar y ejecutar en Linux o WSL
#  (por ejemplo, desde la terminal de VS Code) igual que en el IDE.
#
#  Requisitos: gcc (mejor gcc-14, con C23 completo) y make.
#    En Ubuntu o WSL:  sudo apt install gcc-14 make
#
#  Uso (desde esta carpeta):
#    make                              Muestra esta ayuda.
#    make compilar ARCHIVO=hola.c      Compila hola.c y deja el programa "hola".
#    make ejecutar ARCHIVO=hola.c      Compila y ejecuta.
#    make ejecutar ARCHIVO=tp1/main.c  También en subcarpetas.
#    make verificar                    Muestra el compilador y el estándar.
#    make limpiar                      Borra los programas compilados.
#
#  Como en el IDE:
#  - utilidades.h se incluye con #include "utilidades.h" desde cualquier
#    carpeta (está en lib/).
#  - Por cada #include "modulo.h" de tu proyecto se compila también
#    modulo.c, si existe junto al .h. Los demás .c de la carpeta no se
#    tocan: puede haber varios ejercicios, cada uno con su main.
#  - Los nombres de archivos y carpetas no pueden tener espacios.
#
#  Las utilidades (lib/) son una copia de las del IDE; el repositorio
#  verifica que sean iguales.
# =====================================================================

# Carpeta de este Makefile: lib/ se encuentra aunque se use make -f.
RAIZ := $(dir $(abspath $(lastword $(MAKEFILE_LIST))))
LIB := $(RAIZ)lib

# gcc-14 si está instalado (como en el IDE); si no, el gcc del sistema.
CC := $(shell command -v gcc-14 >/dev/null 2>&1 && echo gcc-14 || echo gcc)
# C23 con extensiones GNU. Un gcc anterior al 14 no conoce "gnu23": se usa
# "gnu2x", su versión preliminar (parte de C23 puede faltar).
STD := $(shell echo 'int main(void){return 0;}' | $(CC) -std=gnu23 -x c -fsyntax-only - >/dev/null 2>&1 \
         && echo gnu23 || echo gnu2x)

# Mismas opciones que el IDE:
# - -Wall: advertencias útiles; -g: información para depurar.
# - _USE_MATH_DEFINES: constantes de math.h como M_PI.
# - --wrap=free,--wrap=realloc: free y realloc pasan por utilidades, que
#   conoce los strings de leer_string (se liberan solos al terminar).
CFLAGS := -Wall -g -std=$(STD) -D_USE_MATH_DEFINES
LDFLAGS := -lm -Wl,--wrap=free,--wrap=realloc
UTIL_OBJ := $(LIB)/utilidades.o

# Archivo a compilar, sin "./" adelante.
ARCHIVO ?=
FUENTE := $(patsubst ./%,%,$(ARCHIVO))
# Programa: el mismo nombre sin ".c", en la misma carpeta.
PROGRAMA := $(basename $(FUENTE))
CARPETA := $(patsubst %/,%,$(dir $(FUENTE)))

# Archivos .c del programa: el elegido y, recorriendo los #include "x.h"
# (también los de esos .h y .c), el x.c de cada header local. El header se
# busca junto al archivo que lo incluye y en la carpeta actual.
define BUSCAR_FUENTES
todo="$(FUENTE)"; fuentes="$(FUENTE)"; vistos="";
while [ -n "$$todo" ]; do
  set -- $$todo; actual="$$1"; shift; todo="$$*";
  dir=$$(dirname "$$actual");
  for h in $$(sed -n 's/^[[:space:]]*#[[:space:]]*include[[:space:]]*"\([^"]*\)".*/\1/p' "$$actual" 2>/dev/null); do
    [ "$$h" = utilidades.h ] && continue;
    for c in "$$dir/$$h" "$$h"; do
      c="$${c#./}";
      [ -f "$$c" ] || continue;
      case " $$vistos " in *" $$c "*) continue ;; esac;
      vistos="$$vistos $$c"; todo="$$todo $$c";
      m="$${c%.h}.c";
      if [ "$$m" != "$$c" ] && [ -f "$$m" ]; then
        case " $$fuentes " in *" $$m "*) ;; *) fuentes="$$fuentes $$m"; todo="$$todo $$m" ;; esac;
      fi;
    done;
  done;
done;
echo $$fuentes
endef
# El script va en un define: dentro de $(shell ...) los ")" de los case
# cortarían la llamada. make une sus líneas con espacios, por eso cada
# comando termina en ";".
FUENTES = $(shell $(BUSCAR_FUENTES))

.DEFAULT_GOAL := ayuda
.PHONY: ayuda compilar ejecutar verificar limpiar falta-archivo

ayuda:
	@sed -n '/^#  Uso/,/^#  Las utilidades/p' $(lastword $(MAKEFILE_LIST)) | sed '$$d; s/^#  \{0,1\}//; s/^#$$//'

# La biblioteca se compila una sola vez (y de nuevo si cambia).
$(UTIL_OBJ): $(LIB)/utilidades.c $(LIB)/utilidades.h
	$(CC) $(CFLAGS) -I$(LIB) -c $< -o $@

falta-archivo:
	@if [ -z "$(FUENTE)" ]; then echo "Indicá el archivo: make $(MAKECMDGOALS) ARCHIVO=hola.c"; exit 2; fi
	@if [ ! -f "$(FUENTE)" ]; then echo "No existe el archivo $(FUENTE)."; exit 2; fi
	@case "$(FUENTE)" in *.c) ;; *) echo "El archivo tiene que terminar en .c: $(FUENTE)"; exit 2 ;; esac

compilar: falta-archivo $(UTIL_OBJ)
	$(CC) $(CFLAGS) -I$(LIB) -I. -I$(CARPETA) $(FUENTES) $(UTIL_OBJ) -o $(PROGRAMA) $(LDFLAGS)

# Se ejecuta desde la carpeta del archivo, como en el IDE: los archivos que
# abra el programa se buscan ahí.
ejecutar: compilar
	@echo "---- $(PROGRAMA) ----"
	@cd $(CARPETA) && ./$(notdir $(PROGRAMA)); estado=$$?; \
	  echo "---- El programa terminó con código $$estado ----"

verificar:
	@echo "Compilador: $(CC) ($$($(CC) -dumpfullversion 2>/dev/null || $(CC) -dumpversion))"
	@echo "Estándar:   -std=$(STD)"
	@if [ "$(STD)" != gnu23 ]; then \
	  echo "Aviso: este gcc no tiene C23 completo. Instalá gcc-14: sudo apt install gcc-14"; \
	fi
	@command -v make >/dev/null && echo "make:       $$(make --version | head -n 1)"

# Borra lib/utilidades.o y los programas compilados: los archivos sin
# extensión con permiso de ejecución que tienen al lado su .c.
limpiar:
	rm -f $(UTIL_OBJ)
	@find . -type f -perm -u+x ! -name '*.*' | while read -r p; do \
	  if [ -f "$$p.c" ]; then rm -f "$$p" && echo "rm $$p"; fi; \
	done
