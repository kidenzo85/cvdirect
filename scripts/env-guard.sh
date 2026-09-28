#!/usr/bin/env bash
# ============================================================
# CVDirect — Garde-fou .env (anti-purge plateforme)
# ------------------------------------------------------------
# PROBLÈME : la plateforme purge parfois .env entre les sessions
# (il ne reste que DATABASE_URL, voir worklog Tasks 19 & 23).
#
# SOLUTION : une copie maître est conservée en deux endroits
#   1) db/env.master          (dans le projet, gitignoré)
#   2) ~/.cvdirect-env.master (hors projet, survit aux resets)
#
# Ce script est exécuté à chaque `bun run dev` AVANT next dev :
#   - .env absent            → restauré intégralement depuis le maître
#   - .env présent mais une  → la clé est re-fusionnée depuis le
#     clé critique vide/lost   maître (fusion, pas écrasement : les
#                              autres lignes de .env sont préservées)
#   - maîtres désynchronisés → le maître le plus récent est propagé
#
# Restaurer/actualiser volontairement le maître après une édition
# manuelle de .env : `bun run env:backup`
# Journal : db/env-guard.log (jamais les valeurs, seulement les noms
# de clés — aucun secret n'est exposé).
# ============================================================
set -u

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$PROJECT_DIR/.env"
MASTER_PROJECT="$PROJECT_DIR/db/env.master"
MASTER_HOME="$HOME/.cvdirect-env.master"
GUARD_LOG="$PROJECT_DIR/db/env-guard.log"

# Clés dont l'absence déclenche la restauration (My-CoolPay reste
# vide en mode simulation, ZERNIO_ACCOUNT_ID vide = auto-découverte).
CRITICAL_KEYS=(
  DATABASE_URL
  ZERNIO_API_KEY
  ZERNIO_API_BASE
  ZERNIO_WEBHOOK_SECRET
  W_BUSINESS_NUMBER
  GROQ_API_KEY
  OPENROUTER_API_KEY
)

log_line() {
  local msg="$1"
  echo "[env-guard] $msg"
  mkdir -p "$PROJECT_DIR/db" 2>/dev/null || true
  echo "$(date '+%Y-%m-%d %H:%M:%S') [env-guard] $msg" >> "$GUARD_LOG" 2>/dev/null || true
}

# Valeur d'une clé dans un fichier env ("" si absente ou vide).
value_of() {
  local file="$1" key="$2"
  [ -f "$file" ] || { echo ""; return; }
  grep -E "^${key}=" "$file" 2>/dev/null | head -n 1 | cut -d= -f2- | tr -d '\r' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//'
}

# --- 1. Synchronisation des deux maîtres (contenus différents → le plus récent gagne) ---
if [ -f "$MASTER_PROJECT" ] && [ -f "$MASTER_HOME" ]; then
  if ! cmp -s "$MASTER_PROJECT" "$MASTER_HOME"; then
    if [ "$MASTER_HOME" -nt "$MASTER_PROJECT" ]; then
      cp -f "$MASTER_HOME" "$MASTER_PROJECT"
      log_line "maîtres désynchronisés — maître projet actualisé depuis ~/ (le plus récent)"
    else
      cp -f "$MASTER_PROJECT" "$MASTER_HOME"
      log_line "maîtres désynchronisés — maître ~/ actualisé depuis le projet (le plus récent)"
    fi
  fi
elif [ -f "$MASTER_PROJECT" ]; then
  cp -f "$MASTER_PROJECT" "$MASTER_HOME" 2>/dev/null || true
  log_line "maître ~/ recréé depuis le projet"
elif [ -f "$MASTER_HOME" ]; then
  mkdir -p "$PROJECT_DIR/db"
  cp -f "$MASTER_HOME" "$MASTER_PROJECT" 2>/dev/null || true
  log_line "maître projet recréé depuis ~/ "
fi

MASTER=""
if [ -f "$MASTER_PROJECT" ]; then
  MASTER="$MASTER_PROJECT"
elif [ -f "$MASTER_HOME" ]; then
  MASTER="$MASTER_HOME"
fi

if [ -z "$MASTER" ]; then
  # Aucun maître : on en crée un si .env existe et est complet.
  if [ -f "$ENV_FILE" ]; then
    MISSING=0
    for key in "${CRITICAL_KEYS[@]}"; do
      v="$(value_of "$ENV_FILE" "$key")"
      if [ -z "$v" ]; then MISSING=1; fi
    done
    if [ "$MISSING" -eq 0 ]; then
      cp -f "$ENV_FILE" "$MASTER_PROJECT"
      cp -f "$ENV_FILE" "$MASTER_HOME" 2>/dev/null || true
      log_line "aucun maître trouvé — maîtres créés depuis .env complet"
    else
      log_line "aucun maître et .env incomplet — RIEN à restaurer (voir .env.example)"
    fi
  else
    log_line "aucun maître et aucun .env — démarrage avec valeurs par défaut"
  fi
  exit 0
fi

# --- 2. .env totalement absent → restauration intégrale ---
if [ ! -f "$ENV_FILE" ]; then
  cp -f "$MASTER" "$ENV_FILE"
  log_line ".env ABSENT — restauré intégralement depuis le maître"
  exit 0
fi

# --- 3. .env présent → fusion des clés critiques manquantes ---
# 3 bis. DATABASE_URL : la purge plateforme écrit exactement la valeur
# SQLite par défaut. Si le maître porte une AUTRE base (Postgres Neon
# depuis la Task 27), cette signature est remplacée — règle chirurgicale,
# aucun autre écrasement (une édition manuelle volontaire reste reine
# tant qu'elle ne colle pas au motif de purge).
PLATFORM_DEFAULT_DB="file:/home/z/my-project/db/custom.db"
if [ -f "$ENV_FILE" ] && [ -n "$MASTER" ]; then
  current_db="$(value_of "$ENV_FILE" DATABASE_URL)"
  master_db="$(value_of "$MASTER" DATABASE_URL)"
  if [ "$current_db" = "$PLATFORM_DEFAULT_DB" ] && [ -n "$master_db" ] && [ "$master_db" != "$PLATFORM_DEFAULT_DB" ]; then
    printf '%s\n' "$(grep -vE "^DATABASE_URL=" "$ENV_FILE")" > "$ENV_FILE"
    printf 'DATABASE_URL=%s\n' "$master_db" >> "$ENV_FILE"
    log_line "DATABASE_URL purge plateforme (SQLite par défaut) — remplacée par la base du maître (Postgres)"
  fi
fi
RESTORED=()
for key in "${CRITICAL_KEYS[@]}"; do
  current="$(value_of "$ENV_FILE" "$key")"
  if [ -z "$current" ]; then
    master_value="$(value_of "$MASTER" "$key")"
    if [ -n "$master_value" ]; then
      # Remplace la ligne existante (vide) ou ajoute en fin de fichier.
      if grep -qE "^${key}=" "$ENV_FILE"; then
        printf '%s\n' "$(grep -vE "^${key}=" "$ENV_FILE")" > "$ENV_FILE"
        printf '%s=%s\n' "$key" "$master_value" >> "$ENV_FILE"
      else
        printf '%s=%s\n' "$key" "$master_value" >> "$ENV_FILE"
      fi
      RESTORED+=("$key")
    fi
  fi
done

if [ "${#RESTORED[@]}" -gt 0 ]; then
  log_line ".env incomplet — clés restaurées : ${RESTORED[*]}"
else
  log_line ".env complet — aucune action"
fi
exit 0
