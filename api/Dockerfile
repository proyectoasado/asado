# dbmate (migraciones de la base). Se toma el binario estático de la imagen
# oficial, fijada por versión y digest. Si se cambia, actualizar también
# DBMATE_IMAGE en api/db/dbmate.sh.
FROM ghcr.io/amacneil/dbmate:2.37.0@sha256:0101fcc9999596f4a6930e5627296cd91f3bfa225e3e8c1699fc00881e439cc6 AS dbmate

# API del IDE Online C23: Tornado + GCC 14 + sandbox de ejecución.
# Se parte de Ubuntu 24.04 porque trae GCC 14 (necesario para C23) en los
# repositorios oficiales. La imagen final incluye compilador y Python, ya que
# la API compila y ejecuta el código de los alumnos en el mismo contenedor.
FROM ubuntu:24.04

# Evitar prompts interactivos durante apt
# - DEBIAN_FRONTEND: apt no hace preguntas interactivas.
# - PYTHONDONTWRITEBYTECODE: no ensuciar /app con __pycache__ (que además es
#   de solo lectura para el sandbox).
# - PYTHONUNBUFFERED: logs de Tornado en tiempo real, sin buffering.
ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

# Instalar GCC 14, Python 3, make y dependencias de PostgreSQL
# - gcc-14 + build-essential + make: compilar los programas de los alumnos y
#   la librería utilidades.
# - python3 + python3-tornado + python3-psycopg2: runtime de la API.
# - ca-certificates: validar el TLS de Turnstile.
# Se limpia /var/lib/apt/lists para reducir el tamaño de la imagen.
RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc-14 \
    build-essential \
    make \
    python3 \
    python3-tornado \
    python3-psycopg2 \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Asegurar que gcc apunte a gcc-14 si es necesario
# El código de los alumnos invoca "gcc"; el enlace garantiza que sea GCC 14 y
# no una versión anterior sin soporte C23.
RUN update-alternatives --install /usr/bin/gcc gcc /usr/bin/gcc-14 100

# Directorio de trabajo fijo: server.py, manage.py, backend/ y lib/ viven acá.
WORKDIR /app

# Copiar la API. El frontend tiene su propia imagen con Nginx. La configuración
# y los secretos NO se copian: se inyectan en tiempo de ejecución desde .env.
# Se evita COPY . para no incluir tests ni archivos locales en la imagen.
COPY Makefile server.py manage.py docker-entrypoint.sh /app/
COPY lib/ /app/lib/
COPY backend/ /app/backend/
# Migraciones y script de dbmate (schema.sql no hace falta en la imagen).
COPY db/dbmate.sh /app/db/
COPY db/migrations/ /app/db/migrations/
COPY --from=dbmate /usr/local/bin/dbmate /usr/local/bin/dbmate

# Precompilar la librería de utilidades y dejar todo en sólo lectura para los
# UIDs del sandbox.
# Un alumno puede leerla pero no modificarla.
RUN make lib && chmod -R a+rX,go-w /app

# Puerto por defecto de la aplicación
ENV PORT=8080
EXPOSE 8080

# Sonda real contra /api/config (sin autenticación). start-period da margen a
# que la API abra el puerto. Se usa Python para no instalar curl/wget.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD python3 -c "import urllib.request,os; urllib.request.urlopen('http://127.0.0.1:%s/api/config' % os.environ.get('PORT','8080'), timeout=4)" || exit 1

# El entrypoint aplica las migraciones pendientes y después hace exec del
# CMD: Python queda como PID 1 y recibe SIGTERM, lo que permite cerrar
# conexiones y liberar el pool de PostgreSQL ordenadamente.
ENTRYPOINT ["/app/docker-entrypoint.sh"]
CMD ["python3", "server.py"]
