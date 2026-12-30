#!/usr/bin/env bash
set -euo pipefail

SRC=/var/www/gasolina-barata-src
DST=/var/www/gasolina-barata
ENV_FILE=/var/lib/jenkins/.gasolinabarata.env

echo "==> Cargando entorno"
[ -f "$ENV_FILE" ] && source "$ENV_FILE"

cd "$SRC"

echo "==> git pull"
# Cambios locales del servidor (modelos Groq, Plausible, ads.txt...) guardados en stash
# antes del pull para que git pull --ff-only no aborte si el remoto toca esos ficheros,
# y reaplicados justo despues. Si la reaplicacion choca, se para sin perder nada.
GB_STASHED=0
if ! sudo -u jenkins git diff --quiet -- . ":(exclude)scripts/deploy-vps.sh" || ! sudo -u jenkins git diff --cached --quiet -- . ":(exclude)scripts/deploy-vps.sh"; then
    # No se guarda en stash el propio deploy-vps.sh: bash lo sigue leyendo mientras se ejecuta.
    sudo -u jenkins git stash push -m "deploy-vps: cambios locales antes del pull $(date -u +%FT%TZ)" -- . ":(exclude)scripts/deploy-vps.sh"
    GB_STASHED=1
    echo "   cambios locales guardados en stash"
fi
if ! sudo -u jenkins git pull --ff-only origin master; then
    echo "git pull fallo"
    if [ "$GB_STASHED" = 1 ]; then
        sudo -u jenkins git stash pop || echo "   AVISO: no se pudieron reaplicar los cambios locales; siguen en git stash"
    fi
    exit 1
fi
if [ "$GB_STASHED" = 1 ]; then
    if ! sudo -u jenkins git stash pop; then
        echo "   ERROR: conflicto al reaplicar los cambios locales del servidor; siguen guardados en git stash"
        sudo -u jenkins git status --short
        exit 1
    fi
    echo "   cambios locales reaplicados"
fi
sudo -u jenkins git stash list | head -5

echo "==> npm ci"
sudo -u jenkins npm ci --no-audit --no-fund

echo "==> sync MITECO"
sudo -u jenkins node scripts/sync-miteco.mjs

echo "==> auto-news / provincias / evergreen"
if [ -n "${GROQ_API_KEY:-}" ]; then
    sudo -u jenkins env GROQ_API_KEY="$GROQ_API_KEY" node scripts/auto-news.mjs || echo "auto-news falló, continuamos"
    sudo -u jenkins env GROQ_API_KEY="$GROQ_API_KEY" node scripts/auto-provincias.mjs || echo "auto-provincias falló, continuamos"
    sudo -u jenkins env GROQ_API_KEY="$GROQ_API_KEY" node scripts/auto-evergreen.mjs || echo "auto-evergreen falló, continuamos"
else
    echo "GROQ_API_KEY ausente, salto generación blog"
fi

echo "==> next build"
sudo -u jenkins env NEXT_PUBLIC_ADSENSE_CLIENT="${NEXT_PUBLIC_ADSENSE_CLIENT:-}" npm run build

echo "==> rsync standalone -> $DST"
mkdir -p "$DST/.next/static"
rsync -a --delete --exclude='.next/static' --exclude='public' --exclude='src/data/locations.json' --exclude='src/data/blog-posts.json' .next/standalone/ "$DST/"
rsync -a --delete .next/static/ "$DST/.next/static/"
rsync -a --delete public/ "$DST/public/"
mkdir -p "$DST/src/data"
rsync -a src/data/ "$DST/src/data/"

echo "==> pm2 reload"
pm2 reload gasolina-barata --update-env

echo "==> Google Search Console (sitemap + pull + inspect)"
GSC_KEY=/var/lib/jenkins/.gsc-sa.json
if [ -f "$GSC_KEY" ]; then
    sudo -u jenkins env GSC_SA_KEY="$GSC_KEY" node scripts/gsc.mjs sitemap || echo "gsc sitemap falló, continuamos"
    sudo -u jenkins env GSC_SA_KEY="$GSC_KEY" node scripts/gsc.mjs pull --days 28 || echo "gsc pull falló, continuamos"
    rsync -a src/data/gsc-performance.json "$DST/src/data/" 2>/dev/null || true

    # Monitor indexación: escribe gsc-inspect-problems.json solo si hay problemas
    rm -f src/data/gsc-inspect-problems.json
    sudo -u jenkins env GSC_SA_KEY="$GSC_KEY" node scripts/gsc.mjs inspect || true
    # Aviso por email desactivado 2026-08-19: la Inspection API devuelve el ultimo
    # estado conocido por Google, no un fetch en vivo, asi que las rutas nuevas
    # salian como 404 durante semanas y el correo llegaba a diario sin accion util.
    # El informe se sigue escribiendo en src/data/gsc-inspect-problems.json.
    if [ -f src/data/gsc-inspect-problems.json ]; then
        echo "   aviso: $(grep -c '"url"' src/data/gsc-inspect-problems.json || echo '?') URLs en gsc-inspect-problems.json"
    fi
else
    echo "GSC_SA_KEY ausente ($GSC_KEY), salto Search Console"
fi

echo "==> commit + push data"
cd "$SRC"
sudo -u jenkins git add src/data/locations.json src/data/blog-posts.json src/data/gsc-performance.json 2>/dev/null || true
if sudo -u jenkins git diff --staged --quiet; then
    echo "Sin cambios en data"
else
    sudo -u jenkins git commit -m "chore(data): sync diario MITECO $(date -u +%Y-%m-%d)"
    sudo -u jenkins git push origin master
fi

echo "==> Deploy OK"

echo "==> social daily"
sudo -u jenkins env \
    X_API_KEY="${X_API_KEY:-}" \
    X_API_SECRET="${X_API_SECRET:-}" \
    X_ACCESS_TOKEN="${X_ACCESS_TOKEN:-}" \
    X_ACCESS_SECRET="${X_ACCESS_SECRET:-}" \
    BSKY_HANDLE="${BSKY_HANDLE:-}" \
    BSKY_APP_PASSWORD="${BSKY_APP_PASSWORD:-}" \
    SOCIAL_DRY_RUN="${SOCIAL_DRY_RUN:-}" \
    node scripts/social-daily.mjs || echo "social-daily falló, continuamos"
