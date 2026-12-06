#!/usr/bin/env bash
# ============================================================
# CVDirect — db push sûr multi-fournisseurs (Postgres/SQLite)
# ------------------------------------------------------------
# CONTEXTE (worklog Task 27) : la base est passée sur Neon Postgres
# (provider = "postgresql"). Au boot de la sandbox, /start.sh réécrit
# .env avec DATABASE_URL=file:…custom.db (signature de purge) AVANT
# de lancer `bun run db:push` puis `bun run dev` dans une sous-shell
# héritant de `set -e` : un db push qui échouerait sur l'URL SQLite
# TUERAIT la sous-shell et le serveur ne démarrerait jamais.
#
# Ce wrapper :
#   - DATABASE_URL postgresql://… → prisma db push --accept-data-loss
#     (comportement historique du script db:push) ;
#   - DATABASE_URL SQLite (purge plateforme) → SAUT gracieux avec
#     message (la base Neon est persistante — aucun push nécessaire ;
#     l'URL réelle est réinjectée par env-guard/env-inject ensuite).
# ============================================================
set -u
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$PROJECT_DIR/.env"

DB_URL=""
if [ -f "$ENV_FILE" ]; then
  DB_URL="$(grep -E '^DATABASE_URL=' "$ENV_FILE" 2>/dev/null | head -n 1 | cut -d= -f2- | tr -d '\r' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
fi
DB_URL="${DB_URL:-${DATABASE_URL:-}}"
DB_URL="${DB_URL#\"}"
DB_URL="${DB_URL%\"}"
DB_URL="${DB_URL#\'}"
DB_URL="${DB_URL%\'}"

case "$DB_URL" in
  postgresql://*|postgres://*)
    echo "[db-push] base Postgres détectée — prisma db push --skip-generate…"
    # Réinjecte explicitement l'URL lue : une DATABASE_URL périmée
    # héritée du shell (source .env antérieur) ne peut PAS saboter
    # le push — l'URL de .env fait toujours foi.
    export DATABASE_URL="$DB_URL"
    if [ -x "$PROJECT_DIR/node_modules/.bin/prisma" ]; then
      exec "$PROJECT_DIR/node_modules/.bin/prisma" db push --skip-generate
    fi
    exec npx --no-install prisma db push --skip-generate
    ;;
  *)
    echo "[db-push] DATABASE_URL n'est pas Postgres (« ${DB_URL:0:12}… ») — purge plateforme ou dev local : SAUT (aucun push, base Neon persistante inchangée)."
    exit 0
    ;;
esac
