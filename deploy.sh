#!/usr/bin/env bash
# Deploy usage.example.com on the VPS: rebuild the image and restart.
set -euo pipefail
cd "$(dirname "$0")/deploy"
docker compose build -q
docker compose up -d
curl -fsS --retry 5 --retry-all-errors --retry-delay 1 -o /dev/null -w "site: %{http_code}\n" http://127.0.0.1:8805/
