#!/usr/bin/env bash
# ============================================================
# CVDirect — Sauvegarde manuelle des maîtres .env
# Usage : bun run env:backup   (après une édition volontaire de .env)
# Copie .env vers db/env.master ET ~/.cvdirect-env.master
# (les deux maîtres utilisés par scripts/env-guard.sh).
# ============================================================
set -u
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$PROJECT_DIR/.env"
if [ ! -f "$ENV_FILE" ]; then
  echo "[env-backup] ERREUR : .env introuvable — rien à sauvegarder."
  exit 1
fi
mkdir -p "$PROJECT_DIR/db"
cp -f "$ENV_FILE" "$PROJECT_DIR/db/env.master"
cp -f "$ENV_FILE" "$HOME/.cvdirect-env.master" 2>/dev/null || true
echo "[env-backup] maîtres actualisés (db/env.master + ~/.cvdirect-env.master)."
echo "[env-backup] La commande \`bun run dev\` restaurera ces valeurs en cas de purge."
exit 0
