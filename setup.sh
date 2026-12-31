#!/usr/bin/env bash
# One-step local setup: starts the loopback dashboard and installs the OpenCode V2 plugin.
set -euo pipefail
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
cd "$REPO_DIR"
URL="http://localhost:8805"
CHECK_URL="http://127.0.0.1:8805"
TARGET="$PWD/data/usage.json"
say() { printf '%s\n' "$*"; }
die() { printf 'setup: %s\n' "$*" >&2; exit 1; }

case "${1-}" in
  "") ;;
  -h|--help) say "Usage: bash setup.sh - starts $URL and installs the OpenCode V2 plugin publishing to $TARGET."; exit 0 ;;
  *) die "unknown argument: $1 (try: bash setup.sh --help)" ;;
esac

missing=""
for cmd in docker python3 curl; do command -v "$cmd" >/dev/null 2>&1 || missing="$missing $cmd"; done
if command -v docker >/dev/null 2>&1 && ! docker compose version >/dev/null 2>&1; then missing="$missing docker-compose"; fi
[ -z "$missing" ] || die "missing prerequisites:$missing. Install them, then rerun: bash setup.sh"
docker info >/dev/null 2>&1 || die "cannot reach the Docker daemon. Start Docker, make sure this user can use it, then rerun: bash setup.sh"

# Validate the real resolved Compose config that deploy.sh will deploy.
# Keep stderr (warnings/errors) out of the JSON on stdout, and never echo the resolved config.
unset COMPOSE_FILE COMPOSE_PROJECT_NAME COMPOSE_PROFILES COMPOSE_ENV_FILES
if ! config="$(cd deploy && docker compose config --format json)"; then
  die "cannot resolve the Compose config in deploy/. Restore deploy/docker-compose.yml and rerun: bash setup.sh"
fi
if ! printf '%s\n' "$config" | python3 /dev/fd/3 "$REPO_DIR" 3<<'PY'
import json
import os
import sys

repo = os.path.realpath(sys.argv[1])


def fail(message):
    sys.exit("setup: " + message)


try:
    cfg = json.load(sys.stdin)
except ValueError:
    fail("cannot read the Compose config in deploy/. Restore deploy/docker-compose.yml and rerun: bash setup.sh")

if not isinstance(cfg, dict):
    fail("cannot read the Compose config in deploy/. Restore deploy/docker-compose.yml and rerun: bash setup.sh")

services = cfg.get("services")
service = services.get("usage-web") if isinstance(services, dict) else None
if not (
    cfg.get("name") == "usage"
    and isinstance(services, dict)
    and list(services) == ["usage-web"]
    and isinstance(service, dict)
    and service.get("container_name") == "usage-web"
):
    fail('deploy/docker-compose.yml must define only the "usage-web" service in the "usage" project. Restore it and rerun: bash setup.sh')

ports = service.get("ports") or []
port = ports[0] if len(ports) == 1 and isinstance(ports[0], dict) else {}
if (
    len(ports) != 1
    or port.get("host_ip") != "127.0.0.1"
    or port.get("target") != 8080
    or str(port.get("published")) != "8805"
):
    fail("the usage-web port must stay 127.0.0.1:8805:8080 (loopback only). Restore deploy/docker-compose.yml and rerun: bash setup.sh")

environment = service.get("environment") or {}
if str(environment.get("SITE_URL") or "").rstrip("/") not in ("http://localhost:8805", "http://127.0.0.1:8805"):
    fail("SITE_URL must be http://localhost:8805 (or http://127.0.0.1:8805). setup.sh only sets up the loopback dashboard; for a public or VPS site use ./deploy.sh and SETUP.md.")

want = os.path.join(repo, "data")
mounted = [
    volume
    for volume in service.get("volumes") or []
    if isinstance(volume, dict) and volume.get("target") == "/data"
]
if (
    len(mounted) != 1
    or not mounted[0].get("read_only")
    or os.path.realpath(str(mounted[0].get("source"))) != os.path.realpath(want)
):
    fail(f"DATA_DIR must point to this clone's {want} (read-only at /data). Fix deploy/.env, then rerun: bash setup.sh")
PY
then
  exit 1
fi

# Resolve the active plugin and saved target with install.sh's own JSONC-aware logic; read-only.
bash plugin/install.sh --check-target --target "$TARGET" \
  || die "OpenCode plugin check failed (see above). Fix it, then rerun: bash setup.sh"

# Refuse to disturb another Compose project or an unrelated container named usage-web.
rows="$(docker ps -a --filter 'label=com.docker.compose.project=usage' --format '{{.Names}}|{{.Label "com.docker.compose.project.working_dir"}}')" \
  || die "cannot list Docker containers in the \"usage\" Compose project."
while IFS='|' read -r name working_dir; do
  if [ -n "$name" ] && [ "$working_dir" != "$PWD/deploy" ]; then
    die "Compose project \"usage\" already contains $name from $working_dir, not $PWD/deploy. setup.sh will not touch an existing stack. Stop that stack or use another clone path, then rerun bash setup.sh."
  fi
done <<< "$rows"
if docker inspect usage-web >/dev/null 2>&1; then
  owner="$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}|{{index .Config.Labels "com.docker.compose.project.working_dir"}}' usage-web 2>/dev/null)" || die "cannot inspect the existing usage-web container."
  if [ "$owner" != "usage|$PWD/deploy" ]; then
    die "Docker container usage-web already exists and is not this clone's Compose service. setup.sh will not stop, replace or modify it. Remove or rename that container, then rerun bash setup.sh."
  fi
fi

say "Starting dashboard at $URL ..."
./deploy.sh || die "dashboard deploy failed (see the error above). Check Docker, that port 127.0.0.1:8805 is free, and that no other stack uses the \"usage\" Compose project, then rerun: bash setup.sh"
bash plugin/install.sh --target "$TARGET" || die "plugin install failed (see the error above). The dashboard is running at $URL. Fix the problem, then rerun: bash setup.sh"
curl -fsS --retry 5 --retry-all-errors --retry-delay 1 -o /dev/null "$CHECK_URL/usage.json" \
  || die "dashboard did not answer at $CHECK_URL/usage.json. Check its logs: cd deploy && docker compose logs usage-web"

say ""
say "Dashboard: $URL (loopback only)"
if [ -s "$TARGET" ]; then say "Usage data: $TARGET"; else say "Usage data: pending first publish ($TARGET does not exist yet)."; fi
say "Next: use OpenCode V2 normally; the plugin publishes automatically after each request finishes and every 10 minutes while idle, then refresh $URL."
say "Plugin errors: \$HOME/.cache/opencode-usage/last-error.log"
command -v opencode >/dev/null 2>&1 || say "Note: 'opencode' was not found on PATH. Install OpenCode V2 to start publishing usage; the dashboard is already up."
