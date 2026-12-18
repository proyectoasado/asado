# Compilador y flags de la librería compartida:
# - -Wall: advertencias útiles.
# - -g: símbolos para depurar (el alumno ve mensajes de error con líneas).
# - -std=gnu23: C23 con extensiones GNU (el IDE enseña C moderno).
# - _USE_MATH_DEFINES: constantes matemáticas en glibc.
CC = gcc-14
CFLAGS = -Wall -g -std=gnu23 -D_USE_MATH_DEFINES
LIB_DIR = lib
UTIL_OBJ = $(LIB_DIR)/utilidades.o
UTIL_LIB = $(LIB_DIR)/libutilidades.a

# Objetivos phony: no corresponden a archivos concretos.
.PHONY: all lib migrate run test clean

# Objetivo por defecto: solo construye la librería.
all: lib

# La librería estática se arma a partir del objeto de utilidades.
lib: $(UTIL_OBJ) $(UTIL_LIB)

# Recompila si cambia el .c o el .h. -I permite incluir "utilidades.h" sin
# ruta relativa desde el código del alumno.
$(UTIL_OBJ): $(LIB_DIR)/utilidades.c $(LIB_DIR)/utilidades.h
	@mkdir -p $(LIB_DIR)
	$(CC) $(CFLAGS) -I$(LIB_DIR) -c $< -o $@

# ar rcs crea/reemplaza el índice de la biblioteca estática.
$(UTIL_LIB): $(UTIL_OBJ)
	ar rcs $@ $^
	@echo "Librería utilidades.h compilada exitosamente."

# Ejecuta el servidor Tornado en primer plano. Depende de lib para que el
# alumno pueda compilar desde el primer momento.
# Migraciones pendientes con dbmate (db/dbmate.sh). DATABASE_URL se toma del
# entorno o, si no está definida, del .env de la raíz del repositorio.
migrate:
	@set -a; [ -n "$$DATABASE_URL" ] || . ../.env; set +a; ./db/dbmate.sh --wait up

run: lib migrate
	python3 server.py

# --spawn-server levanta un servidor de prueba real y lo apaga al terminar.
test: lib
	@echo "Ejecutando suite de validación..."
	python3 tests/test_runner.py --spawn-server

# Solo borra artefactos de la librería; no toca el código fuente.
clean:
	rm -f $(LIB_DIR)/*.o $(LIB_DIR)/*.a
