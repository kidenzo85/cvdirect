#!/usr/bin/env bash
# ============================================================
# CVDirect — Injection rapide des secrets .env après reboot complet
# ------------------------------------------------------------
# CONTEXTE (worklog Task 25) : les reboots complets de la sandbox
# perdent .env ET les deux maîtres — l'archive de restauration de
# la plateforme (/home/sync/repo.tar) ne contient que le dépôt git
# (fichiers trackés + .git), et db/env.master est volontairement
# gitignoré (secrets jamais poussés sur GitHub).
#
# Après un reboot : réinjecter les clés depuis la conversation
# (l'utilisateur les a fournies) puis reconstruire les maîtres.
#
# USAGE (aucune valeur n'est journalisée) :
#   printf 'ZERNIO_API_KEY=sk_...\nGROQ_API_KEY=gsk_...\n' \
#     | bash scripts/env-inject.sh
#   bash scripts/env-inject.sh /tmp/secrets.txt   (supprimer ensuite)
#
# Comportement : FUSION — seules les clés présentes dans l'entrée
# sont écrites/remplacées ; les autres lignes de .env sont
# préservées telles quelles. Les maîtres sont reconstruits en fin
# d'exécution (env-backup.sh) et le garde valide l'état final.
# ============================================================
set -u

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$PROJECT_DIR/.env"
INPUT="${1:-/dev/stdin}"

if [ ! -f "$INPUT" ] && [ "$INPUT" != "/dev/stdin" ]; then
  echo "[env-inject] ERREUR : entrée introuvable : $INPUT"
  exit 1
fi

touch "$ENV_FILE"
INJECTED=()

while IFS='=' read -r key value; do
  # Nettoyage de la clé ; ignorer lignes vides et commentaires.
  key="$(printf '%s' "$key" | tr -d '[:space:]')"
  [ -z "$key" ] && continue
  case "$key" in \#*) continue ;; esac
  # N'accepter que des noms de clés majuscules/underscore.
  case "$key" in [A-Z_]*) ;; *) continue ;; esac
  # Remplace la ligne existante ou ajoute en fin de fichier
  # (même mécanisme de fusion que scripts/env-guard.sh).
  if grep -qE "^${key}=" "$ENV_FILE"; then
    printf '%s\n' "$(grep -vE "^${key}=" "$ENV_FILE")" > "$ENV_FILE"
    printf '%s=%s\n' "$key" "$value" >> "$ENV_FILE"
  else
    printf '%s=%s\n' "$key" "$value" >> "$ENV_FILE"
  fi
  INJECTED+=("$key")
done < "$INPUT"

if [ "${#INJECTED[@]}" -eq 0 ]; then
  echo "[env-inject] aucune clé valide en entrée — rien à faire."
  exit 0
fi

echo "[env-inject] clés injectées : ${INJECTED[*]}"
bash "$PROJECT_DIR/scripts/env-backup.sh"
bash "$PROJECT_DIR/scripts/env-guard.sh"
echo "[env-inject] TERMINE — relancer le dev server si des clés étaient absentes du process (bun run dev)."
