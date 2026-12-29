# Despliegue en un VPS con Ubuntu

Guía para instalar asado desde cero en un servidor con Ubuntu Server (22.04 o 24.04), con un
dominio propio, HTTPS de Let's Encrypt y un Nginx del sistema como proxy inverso delante de la
aplicación. Sirve también cuando un firewall externo deja pasar solo los puertos 80 y 443.

```
Internet ──443/80──▶ Nginx del host (certbot) ──▶ 127.0.0.1:8080 ──▶ contenedores de asado
```

La aplicación publica un solo puerto (`APP_PORT`, 8080). Con `APP_BIND=127.0.0.1` ese puerto queda
accesible solo desde el propio servidor y todo el tráfico entra por HTTPS.

## 1. Paquetes del sistema

GCC, PostgreSQL, Valkey y Node corren dentro de los contenedores: en el host alcanza con Docker,
git y lo que usan los scripts de instalación (`python3` y `openssl`, que Ubuntu ya trae).

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git ca-certificates curl python3 openssl nginx certbot python3-certbot-nginx

# Docker Engine y el plugin compose, desde el repositorio oficial de Docker
# (no el paquete docker.io ni el snap).
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] \
https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# Usar docker sin sudo (cerrá la sesión SSH y volvé a entrar).
sudo usermod -aG docker "$USER"
```

Comprobá con `docker compose version`.

**Memoria:** la API (con los programas de los estudiantes), PostgreSQL, Valkey, Nginx y Pampero SQL
(su PostgreSQL de práctica y su backend, hasta 512 MB cada uno). Para un curso chico alcanzan
2 vCPU y 4 GB; para ~200 usuarios simultáneos, 4 vCPU y 8 GB (`API_CPUS`, `API_MEMORY_LIMIT`).

## 2. Descargar el código

Si el repositorio es privado, usá una *deploy key* (clave SSH de solo lectura del servidor):

```bash
ssh-keygen -t ed25519 -f ~/.ssh/asado_deploy -N "" -C "deploy asado"
cat ~/.ssh/asado_deploy.pub
# En GitHub: repositorio → Settings → Deploy keys → Add deploy key (sin permiso de escritura).

cat >> ~/.ssh/config <<'EOF'
Host github.com
    IdentityFile ~/.ssh/asado_deploy
    IdentitiesOnly yes
EOF

git clone --branch vX.Y.Z git@github.com:<dueño>/<repositorio>.git asado
cd asado
```

Clonar una etiqueta (`vX.Y.Z`) deja instalada exactamente una versión publicada.

## 3. Configuración previa

Antes del primer arranque creá el `.env` a partir del ejemplo; `start_docker.sh` completa los
secretos que falten:

```bash
./start_docker.sh   # primera vez: crea .env, construye, levanta y pide el administrador
```

En ese primer arranque el puerto queda publicado en todas las interfaces (en este escenario lo
tapa el firewall del proveedor). Después ajustá el `.env`:

```ini
APP_BIND=127.0.0.1                   # el puerto solo para el Nginx del host
TRUSTED_PROXIES=10.0.0.0/8,172.16.0.0/12,192.168.0.0/16   # IP real del usuario
COOKIE_SECURE=true                   # cookies solo por HTTPS (y HSTS)
ALLOW_REGISTRATION=true              # registro con código (ver sección 6)
ALLOW_INDEXING=false                 # true: buscadores e IA pueden indexar las páginas públicas
PUBLIC_BASE_URL=https://ide.ejemplo.edu.ar   # dirección pública (mapa del sitio y enlaces de los mails)
SOURCE_CODE_URL=https://github.com/proyectoasado/asado   # tu repositorio si modificaste asado; vacía: sin enlaces al código
```

y aplicalo con `./start_docker.sh`, que recrea los contenedores cuya configuración cambió.
`./gestionar.sh reiniciar` no alcanza para `APP_BIND`, `TRUSTED_PROXIES` ni `ALLOW_INDEXING`: reinicia los
contenedores sin cambiar sus puertos ni su entorno. Comprobá con `ss -tlnp | grep 8080` que el
puerto escuche en `127.0.0.1`.

**Por qué `APP_BIND`:** los puertos que publica Docker no pasan por `ufw`; sin `APP_BIND` el 8080
queda abierto por HTTP aunque el firewall del host lo bloquee.

**Indexación:** con `ALLOW_INDEXING=true` se publican `robots.txt`, `sitemap.xml` y `llms.txt`. Para que
Google la descubra antes, agregá el dominio en Google Search Console y enviá
`https://ide.ejemplo.edu.ar/sitemap.xml` (Bing: Bing Webmaster Tools). Si usás Cloudflare, revisá que
no esté bloqueando a los rastreadores de IA.

**Por qué `TRUSTED_PROXIES`:** detrás del Nginx del host, todas las conexiones llegan a la
aplicación desde la red de Docker. Sin esta variable todos los usuarios tendrían la misma IP y el
bloqueo por intentos fallidos de una IP, los bloqueos por IP y los límites de soporte los afectarían
a todos juntos. Definila **solo** con `APP_BIND=127.0.0.1`: si el puerto quedara abierto, cualquiera
podría falsificar su IP con la cabecera `X-Forwarded-For`.

## 4. Nginx del host y Let's Encrypt

El DNS del dominio tiene que apuntar al servidor. Creá `/etc/nginx/sites-available/asado`
(reemplazá `ide.ejemplo.edu.ar`):

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name ide.ejemplo.edu.ar;

    # Igual a MAX_BODY_SIZE_MB de la API (2 MB) con margen.
    client_max_body_size 4m;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        # La API compara el Origin del WebSocket con el Host: se conserva el dominio.
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        # WebSocket de la terminal del IDE.
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        # Terminales inactivas varios minutos.
        proxy_read_timeout 600s;
        proxy_send_timeout 600s;
    }
}
```

Y en `/etc/nginx/conf.d/websocket.conf` (fuera de `server`):

```nginx
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}
```

Activalo y pedí el certificado; certbot agrega el bloque `listen 443 ssl`, la redirección de HTTP a
HTTPS y la renovación automática:

```bash
sudo ln -s /etc/nginx/sites-available/asado /etc/nginx/sites-enabled/asado
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d ide.ejemplo.edu.ar --redirect
sudo certbot renew --dry-run
```

`X-Forwarded-For` se fija con `$remote_addr` (no se agrega a lo que mande el cliente).

## 5. Firewall del host (opcional)

Si además del firewall del proveedor querés `ufw`:

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
```

No reemplaza a `APP_BIND` (ver sección 3).

## 6. Registro sin servidor de mail

Con `SMTP_HOST`, `MAIL_FROM` o `PUBLIC_BASE_URL` vacías no se envía ningún mail: el registro no
pide confirmar el email y no aparece "¿Olvidaste tu contraseña?". Las contraseñas olvidadas las
restablece el administrador (`./gestionar.sh reset-password <usuario>` o `/admin`) o el docente
del curso.

Para que alguien cree su cuenta y use una app hacen falta dos códigos:

1. **Código de registro** (`/admin` → Registro y códigos, o
   `./gestionar.sh crear-codigo <código> [descripción] --vence AAAA-MM-DD --max-usos N`).
2. **Código de acceso a la app** (`/admin` → Acceso a aplicaciones): las cuentas nuevas nacen sin
   apps habilitadas. Se canjea desde el inicio, una vez dentro.

Un código de curso suma al estudiante a un curso, pero no habilita apps.

## 7. Operación

- Respaldos diarios con cron (`crontab -e`) y copia fuera del servidor:
  `0 3 * * * cd /home/<usuario>/asado && ./gestionar.sh backup-db >> datos_docker/backups/cron.log 2>&1`
- Versión nueva: `git fetch --tags && git checkout vX.Y.Z && ./gestionar.sh actualizar`.
- Estado, uso y límites: `/admin` → Estado del sistema; `./gestionar.sh estado`.
