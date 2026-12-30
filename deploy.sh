#!/usr/bin/env bash
# Builds the image and restarts the site. Optional settings are read from deploy/.env (see deploy/.env.example).
set -euo pipefail
cd "$(dirname "$0")/deploy"

# The plugin writes usage.json into DATA_DIR, which Compose mounts read-only at /data.
# Read DATA_DIR the way Compose does: from deploy/.env, defaulting to ../data (repo/data).
DATA_DIR_VALUE="../data"
if [ -f .env ]; then
  DATA_DIR_VALUE="$(sed -n 's/^[[:space:]]*DATA_DIR[[:space:]]*=[[:space:]]*//p' .env | tail -n 1)"
  DATA_DIR_VALUE="${DATA_DIR_VALUE%%[[:space:]]#*}"
  DATA_DIR_VALUE="$(printf '%s' "$DATA_DIR_VALUE" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//; s/^["'\'']//; s/["'\'']$//')"
  DATA_DIR_VALUE="${DATA_DIR_VALUE:-../data}"
fi

# Create the data directory if needed, without changing ownership of an existing directory.
if [ ! -d "$DATA_DIR_VALUE" ]; then
  mkdir -p "$DATA_DIR_VALUE"
  if [ "$(id -u)" = 0 ] && [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != root ]; then
    chown "$SUDO_USER:" "$DATA_DIR_VALUE"
  fi
fi
if [ ! -w "$DATA_DIR_VALUE" ]; then
  echo "Data directory $DATA_DIR_VALUE is not writable by $(id -un); the plugin needs to write usage.json there." >&2
  exit 1
fi

docker compose build -q
docker compose up -d
curl -fsS --retry 5 --retry-all-errors --retry-delay 1 -o /dev/null -w "site: %{http_code}\n" http://127.0.0.1:8805/
