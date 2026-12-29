# ==============================================================================
# Multi-stage Dockerfile para el Frontend en Vue 3 + Vite
# ==============================================================================
# Stage 1: Build de la aplicación con Node 22 Alpine
# ==============================================================================
FROM node:22-alpine AS builder

WORKDIR /app

# Copiar manifiestos de paquetes
COPY package.json ./

# Instalar dependencias
RUN npm install --ignore-scripts

# Copiar el código fuente y assets
COPY . .

# Argumento para controlar si se minifica o se compila para desarrollo/devtools
ARG VITE_MINIFY=true
ENV VITE_MINIFY=${VITE_MINIFY}

# Compilar la aplicación a /app/dist
RUN npm run build

# Las páginas públicas son plantillas que se completan al arrancar
# (nginx/16-asado-indexacion.sh): no se sirven tal cual.
RUN mv dist/paginas /app/paginas

# ==============================================================================
# Stage 2: Servir archivos estáticos con Nginx unprivileged
# ==============================================================================
FROM nginxinc/nginx-unprivileged:1.27-alpine

# Configuración del proxy inverso y cabeceras de seguridad
COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
# Genera al arrancar la configuración de la IP real (TRUSTED_PROXIES).
COPY --chmod=755 nginx/15-asado-real-ip.sh /docker-entrypoint.d/15-asado-real-ip.sh
# Páginas públicas, robots.txt y X-Robots-Tag (ALLOW_INDEXING, PUBLIC_BASE_URL).
COPY --chmod=755 nginx/16-asado-indexacion.sh /docker-entrypoint.d/16-asado-indexacion.sh
COPY --from=builder /app/paginas /usr/share/asado/paginas

# Copiar artefactos compilados desde el stage builder
COPY --from=builder /app/dist /usr/share/nginx/html

# Puerto interno del contenedor (Nginx unprivileged corre en 8080)
EXPOSE 8080

# Sonda de salud contra /healthz
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
