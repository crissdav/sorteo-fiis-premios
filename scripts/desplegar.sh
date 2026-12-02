#!/usr/bin/env bash
# Actualiza producción con lo último de la rama main.
# Uso (en el servidor, dentro del proyecto):  ./scripts/desplegar.sh
#
# 1. Verifica que el servidor esté en main y sin cambios locales.
# 2. Respalda la base de datos (respaldos/antes-de-desplegar-FECHA.sql.gz).
# 3. Baja los cambios (git pull) y recompila/reinicia la app (las migraciones se aplican solas).
# 4. Espera a que la app responda; si no, muestra los logs.
# 5. Limpia imágenes viejas y deja solo los 15 respaldos más recientes.
set -euo pipefail
cd "$(dirname "$0")/.."

RAMA=main

[ -f .env ] || { echo "✗ Falta el archivo .env (cópialo de .env.example y complétalo)."; exit 1; }

actual=$(git rev-parse --abbrev-ref HEAD)
[ "$actual" = "$RAMA" ] || { echo "✗ El servidor debe estar en la rama $RAMA (está en $actual)."; exit 1; }

if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "✗ Hay archivos modificados en el servidor. Revisa con: git status"
  exit 1
fi

mkdir -p respaldos
if [ -n "$(docker compose ps -q db 2>/dev/null)" ]; then
  archivo="respaldos/antes-de-desplegar-$(date +%F-%H%M).sql.gz"
  docker compose exec -T db pg_dump -U sorteo sorteo | gzip > "$archivo"
  echo "✓ Respaldo de la base: $archivo"
fi

antes=$(git rev-parse --short HEAD)
git pull --ff-only origin "$RAMA"
despues=$(git rev-parse --short HEAD)
if [ "$antes" = "$despues" ]; then echo "• No hay cambios nuevos en $RAMA ($despues)."; else echo "✓ Versión: $antes → $despues"; fi

docker compose up -d --build

echo "• Esperando a que la app responda…"
ok=0
for _ in $(seq 1 30); do
  if docker compose exec -T app node -e "fetch('http://127.0.0.1:3000/api/salud').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then
    ok=1; break
  fi
  sleep 2
done
if [ "$ok" != 1 ]; then
  echo "✗ La app no responde. Últimos logs:"
  docker compose logs --tail 60 app
  exit 1
fi

docker image prune -f > /dev/null
find respaldos -name '*.sql.gz' -printf '%T@ %p
' | sort -rn | tail -n +16 | cut -d' ' -f2- | xargs -r rm --
echo "✓ Despliegue listo."
