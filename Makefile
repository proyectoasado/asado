# Atajos para desarrollo local. La API sirve también el frontend desde
# frontend/public si la carpeta existe. "make run" necesita DATABASE_URL
# (PostgreSQL) en .env; "make test" crea un PostgreSQL y un Redis temporales
# con Docker.
# Todos los objetivos son "phony": no representan archivos y siempre deben
# ejecutarse. Cada uno delega en el Makefile de api/ o en scripts/pruebas.sh.
.PHONY: lib migrate run test clean

# Compila la librería de utilidades que usan los programas de los alumnos.
lib:
	$(MAKE) -C api lib

# Aplica las migraciones pendientes (dbmate) a la base de DATABASE_URL y
# regenera api/db/schema.sql. Usa dbmate si está instalado o, si no, Docker.
migrate:
	$(MAKE) -C api migrate

# Arranca la API en el host (sin Docker). Requiere DATABASE_URL en .env y las
# dependencias de Python instaladas. Aplica antes las migraciones pendientes.
run:
	$(MAKE) -C api run

# Suite completa contra PostgreSQL y Redis efímeros en Docker.
test:
	./scripts/pruebas.sh

# Borra objetos y archivos estáticos de la librería.
clean:
	$(MAKE) -C api clean
