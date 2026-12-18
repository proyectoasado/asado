#!/bin/sh
# Healthcheck: el servidor acepta conexiones y la base ya se cargó y verificó.
pg_isready -q -U "$POSTGRES_USER" -d pampero && [ -f /var/lib/postgresql/data/pampero_lista ]
