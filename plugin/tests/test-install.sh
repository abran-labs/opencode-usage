#!/usr/bin/env bash
# Isolated tests for plugin/install.sh and plugin/publish.py.
# Everything runs under a temporary HOME and temporary targets.
set -euo pipefail

PLUGIN="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

SRC="$WORK/plugin-src"
cp -R "$PLUGIN" "$SRC"

cat > "$WORK/jsonc.py" <<'PY'
import json, re

TOKEN = re.compile(r'\s+|//[^\n]*|/\*[\s\S]*?\*/|"(?:\\.|[^"\\])*"|[\[\]{}:,]|[^\s\[\]{}:,"/]+|/|.', re.S)


def load(text):
    tokens = []
    for match in TOKEN.finditer(text):
        raw = match.group()
        if not raw.isspace() and not raw.startswith(("//", "/*")):
            tokens.append(raw)
    parts = [
        token
        for index, token in enumerate(tokens)
        if not (token == "," and (index + 1 == len(tokens) or tokens[index + 1] in "]}"))
    ]
    return json.loads("".join(parts))
PY
export PYTHONPATH="$WORK${PYTHONPATH:+:$PYTHONPATH}"

fake_ssh() {
  mkdir -p "$WORK/bin"
  cat > "$WORK/bin/ssh" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "$@" > "$SSH_LOG"
cat > "$SSH_STDIN_LOG"
printf x >> "$SSH_CALLS"
EOF
  chmod +x "$WORK/bin/ssh"
}

fresh_home() {
  HOME_DIR="$WORK/$1/home"
  mkdir -p "$HOME_DIR"
}

run_install() {
  HOME="$HOME_DIR" XDG_CONFIG_HOME="$HOME_DIR/.config" bash "$SRC/install.sh" "$@"
}

expect_fail() {
  if "$@" >"$WORK/out" 2>&1; then
    echo "expected failure: $*" >&2
    exit 1
  fi
}

plugin_dir() { echo "$HOME_DIR/.config/opencode/local-plugins/usage-live"; }
config_path() { echo "$HOME_DIR/.config/opencode/opencode.jsonc"; }

test_active_v2_install() {
  fresh_home activev2
  mkdir -p "$HOME_DIR/.config/opencode/local-plugins/usage-live" \
    "$HOME_DIR/.config/opencode/local-plugins/usage-live-v2" "$WORK/activev2"
  local legacy="$HOME_DIR/.config/opencode/local-plugins/usage-live"
  local v2="$HOME_DIR/.config/opencode/local-plugins/usage-live-v2"
  local config="$HOME_DIR/.config/opencode/opencode.jsonc"
  local old_target="$WORK/activev2/old.json" new_target="$WORK/activev2/new.json"
  printf '{"url": "https://legacy.example.com", "target": "%s"}\n' "$old_target" > "$legacy/settings.json"
  printf '{"url": "https://usage.example.com", "target": "%s"}\n' "$old_target" > "$v2/settings.json"
  printf '{"plugins": ["%s"]}\n' "$v2" > "$config"
  local before_legacy
  before_legacy="$(sha256sum "$legacy/settings.json" | cut -d' ' -f1)"
  run_install >"$WORK/out"
  grep -q "Already enabled" "$WORK/out" || { cat "$WORK/out" >&2; exit 1; }
  [ -f "$v2/package.json" ] && [ -f "$v2/stats.js" ] && [ -f "$v2/gui/plugin.toml" ] || { echo "active v2 not updated" >&2; exit 1; }
  [ ! -e "$legacy/package.json" ] || { echo "inactive legacy install modified" >&2; exit 1; }
  [ "$before_legacy" = "$(sha256sum "$legacy/settings.json" | cut -d' ' -f1)" ] || { echo "legacy settings changed" >&2; exit 1; }
  python3 - "$config" "$v2" "$v2/settings.json" "$old_target" <<'PY'
import json, sys
from pathlib import Path
data = json.loads(Path(sys.argv[1]).read_text())
assert data["plugins"] == [sys.argv[2]], data
assert json.loads(Path(sys.argv[3]).read_text()) == {"url": "https://usage.example.com", "target": sys.argv[4]}
PY
  run_install --url http://localhost:8805 --target "$new_target" >/dev/null
  python3 - "$v2/settings.json" "$legacy/settings.json" "$new_target" "$old_target" <<'PY'
import json, sys
from pathlib import Path
v2, legacy, new, old = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3], sys.argv[4]
assert json.loads(v2.read_text()) == {"url": "http://localhost:8805", "target": new}
assert json.loads(legacy.read_text()) == {"url": "https://legacy.example.com", "target": old}
PY
  echo "ok active v2 install"
}

test_fresh_install() {
  fresh_home fresh
  local target="$WORK/fresh/data/usage.json"
  run_install --url http://localhost:8805 --target "$target" >"$WORK/out"
  local installed
  installed="$(plugin_dir)"
  for file in package.json publish.py stats.js index.js settings.json gui/plugin.toml gui/init.js gui/site.json; do
    [ -f "$installed/$file" ] || { echo "missing $file" >&2; exit 1; }
  done
  for file in gui/plugin.toml gui/init.js; do
    cmp -s "$SRC/$file" "$installed/$file" || { echo "wrong $file" >&2; exit 1; }
  done
  [ ! -e "$target" ] || { echo "published without a database" >&2; exit 1; }
  python3 - "$installed" "$(config_path)" "$target" <<'PY'
import json, sys
from pathlib import Path
installed, config, target = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]
assert json.loads((installed / "settings.json").read_text()) == {"url": "http://localhost:8805", "target": target}
assert json.loads((installed / "gui/site.json").read_text()) == {"url": "http://localhost:8805"}
package = json.loads((installed / "package.json").read_text())
assert package["license"] == "MIT"
assert package["exports"] == {
    ".": "./index.js",
    "./tui": "./stats.js",
    "./gui-experimental": "./gui/plugin.toml",
}
assert (config.exists() and oct(config.stat().st_mode & 0o777) == "0o600")
data = json.loads(config.read_text())
assert data["plugins"] == [str(installed)]
PY
  echo "ok fresh install"
}

test_jsonc_symlink_modes_and_updates() {
  fresh_home update
  mkdir -p "$HOME_DIR/.config/opencode" "$WORK/update"
  local real="$WORK/update/private.jsonc"
  local link="$HOME_DIR/.config/opencode/opencode.jsonc"
  local installed
  installed="$(plugin_dir)"
  cat > "$real" <<'EOF'
// keep this comment
{
  "nested": {"plugins": ["keep"], "a": [1, 2,],}, /* block */
  "plugins": ["other"], // trailing
}
EOF
  chmod 600 "$real"
  ln -s "$real" "$link"
  run_install --url http://localhost:8805 --target "$WORK/update/usage.json" >/dev/null
  [ -L "$link" ] || { echo "symlink replaced" >&2; exit 1; }
  python3 - "$real" "$installed" <<'PY'
import sys
from jsonc import load
from pathlib import Path
path, plugin = Path(sys.argv[1]), sys.argv[2]
text = path.read_text()
assert oct(path.stat().st_mode & 0o777) == "0o600"
assert "// keep this comment" in text and "/* block */" in text and "// trailing" in text
assert text.count('"plugins"') == 2
data = load(text)
assert data["nested"]["plugins"] == ["keep"]
assert data["plugins"] == ["other", plugin]
PY
  local before
  before="$(sha256sum "$real" | cut -d' ' -f1)"
  run_install >"$WORK/out"
  grep -q "Already enabled" "$WORK/out" || { cat "$WORK/out" >&2; exit 1; }
  [ "$before" = "$(sha256sum "$real" | cut -d' ' -f1)" ] || { echo "idempotent rerun modified config" >&2; exit 1; }
  run_install --url https://usage.example.com/ >/dev/null
  python3 - "$installed/settings.json" "$WORK/update/usage.json" <<'PY'
import json, sys
from pathlib import Path
assert json.loads(Path(sys.argv[1]).read_text()) == {"url": "https://usage.example.com", "target": sys.argv[2]}
PY
  run_install --target "$WORK/update/other.json" >/dev/null
  python3 - "$installed/settings.json" "$WORK/update/other.json" <<'PY'
import json, sys
from pathlib import Path
assert json.loads(Path(sys.argv[1]).read_text()) == {"url": "https://usage.example.com", "target": sys.argv[2]}
PY
  # A GUI update replaces stale and changed files and keeps site.json URL-only.
  printf '\n// updated\n' >> "$SRC/gui/init.js"
  printf 'stale\n' > "$installed/gui/stale.txt"
  run_install >/dev/null
  [ ! -e "$installed/gui/stale.txt" ] || { echo "stale gui file kept" >&2; exit 1; }
  cmp -s "$SRC/gui/init.js" "$installed/gui/init.js" || { echo "gui update not applied" >&2; exit 1; }
  python3 - "$installed/gui/site.json" <<'PY'
import json, sys
from pathlib import Path
assert json.loads(Path(sys.argv[1]).read_text()) == {"url": "https://usage.example.com"}
PY
  echo "ok jsonc, symlink, modes, updates"
}

test_jsonc_shapes() {
  local bodies=(
    $'{"plugins": ["other"]}\n'
    $'{"plugins": ["other",]}\n'
    $'{\n  "plugins": [\n    "other",\n  ],\n}\n'
    $'{\n  "plugins": []\n}\n'
    $'{\n  "plugins": [\n  ]\n}\n'
    $'{"$schema": "https://opencode.ai/config.json"}\n'
    $'{}\n'
    $'{\n}\n'
    $'{\n  "$schema": "x",\n}\n'
  )
  local index=0
  for body in "${bodies[@]}"; do
    index=$((index + 1))
    fresh_home "shapes$index"
    mkdir -p "$HOME_DIR/.config/opencode"
    local config="$HOME_DIR/.config/opencode/opencode.json"
    local installed
    installed="$(plugin_dir)"
    printf '%s' "$body" > "$config"
    run_install --url https://usage.example.com --target "$WORK/shapes/usage.json" >/dev/null
    python3 - "$config" "$installed" <<'PY'
import sys
from jsonc import load
from pathlib import Path
text = Path(sys.argv[1]).read_text()
assert sys.argv[2] in load(text)["plugins"], text
PY
  done
  # Invalid configs fail without changing the file.
  fresh_home invalid
  mkdir -p "$HOME_DIR/.config/opencode"
  local bad="$HOME_DIR/.config/opencode/opencode.json"
  printf '{ invalid' > "$bad"
  expect_fail run_install --url https://usage.example.com --target "$WORK/invalid/usage.json"
  [ "$(cat "$bad")" = "{ invalid" ] || { echo "invalid config changed" >&2; exit 1; }
  printf '{"plugins": "not-a-list"}\n' > "$bad"
  expect_fail run_install
  [ "$(cat "$bad")" = '{"plugins": "not-a-list"}' ] || { echo "non-list plugins changed" >&2; exit 1; }
  echo "ok jsonc shapes"
}

test_validation() {
  fresh_home validation
  local target="$WORK/validation/usage.json"
  local installed
  installed="$(plugin_dir)"
  for url in \
    'ftp://usage.example.com' \
    'http://user:pass@usage.example.com' \
    'http://user@usage.example.com' \
    'https://usage.example.com/path' \
    'https://usage.example.com?x=1' \
    'https://usage.example.com#frag' \
    'https://usage.example.com/?' \
    'https://usage.example.com/#' \
    'not a url'; do
    expect_fail run_install --url "$url" --target "$target"
  done
  for bad_target in \
    'relative/usage.json' \
    'example-vps:relative.json' \
    'example-vps:/srv/usage/' \
    'example-vps:/' \
    '-oProxyCommand=x:/tmp/usage.json' \
    'host only'; do
    expect_fail run_install --url https://usage.example.com --target "$bad_target"
  done
  run_install --url https://usage.example.com/ --target 'example-vps:/srv/usage/data/usage.json' >/dev/null
  python3 - "$installed/settings.json" <<'PY'
import json, sys
from pathlib import Path
assert json.loads(Path(sys.argv[1]).read_text()) == {
    "url": "https://usage.example.com",
    "target": "example-vps:/srv/usage/data/usage.json",
}
PY
  run_install --url https://usage.example.com --target 'user@host.example:/srv/usage.json' >/dev/null
  python3 - "$installed/settings.json" <<'PY'
import json, sys
from pathlib import Path
assert json.loads(Path(sys.argv[1]).read_text())["target"] == "user@host.example:/srv/usage.json"
PY
  echo "ok validation"
}

test_empty_db_and_readable_target() {
  fresh_home empty
  mkdir -p "$HOME_DIR/.local/share/opencode" "$WORK/empty"
  : > "$HOME_DIR/.local/share/opencode/opencode.db"
  local target="$WORK/empty/nested/usage.json"
  (umask 077; run_install --url http://localhost:8805 --target "$target" >/dev/null)
  run_install >"$WORK/out"
  grep -qx "Published usage to $target" "$WORK/out" || { cat "$WORK/out" >&2; exit 1; }
  python3 - "$target" <<'PY'
import json, os, stat, sys
from pathlib import Path
path = Path(sys.argv[1])
assert stat.S_IMODE(path.stat().st_mode) == 0o644
assert stat.S_IMODE(path.parent.stat().st_mode) == 0o755
data = json.loads(path.read_text())
assert set(data) == {"ranges"}
assert [r["label"] for r in data["ranges"]] == ["1 day", "7 days", "30 days", "All time"]
for item in data["ranges"]:
    assert set(item) == {"label", "tokens", "sessions", "requests", "models"}
    assert item["tokens"] == item["sessions"] == item["requests"] == 0
    assert item["models"] == []
leftovers = [name for name in os.listdir(path.parent) if ".tmp" in name]
assert not leftovers, leftovers
PY
  echo "ok empty db and readable target"
}

make_usage_db() {
  local db="$HOME_DIR/.local/share/opencode/opencode.db"
  mkdir -p "$(dirname "$db")"
  python3 - "$db" <<'PY'
import json, sqlite3, sys, time
db = sqlite3.connect(sys.argv[1])
db.executescript("""
create table session_v2 (id text, parent_id text, time_created integer);
create table session_message (id integer primary key, session_id text, type text, time_created integer, data text);
""")
now = int(time.time() * 1000)
db.execute("insert into session_v2 values (?, ?, ?)", ("SESSION_SECRET_1", None, 0))
db.execute("insert into session_v2 values (?, ?, ?)", ("SESSION_SECRET_2", "SESSION_SECRET_1", 0))
rows = [
    ("SESSION_SECRET_1", "claude-sonnet-4-5", 100, 0, "PROVIDER_SECRET"),
    ("SESSION_SECRET_1", "deepseek-v4.1-flash", 200, 1, "PROVIDER_SECRET"),
    ("SESSION_SECRET_2", "openrouter/anthropic/claude-sonnet-4-5", 50, 2, "PROVIDER_SECRET"),
]
for session, model, tokens, offset, provider in rows:
    data = {
        "model": {"id": model, "providerID": provider, "name": "TITLE_SECRET"},
        "tokens": {"input": tokens, "output": 0, "reasoning": 0, "cache": {"read": 0, "write": 0}},
        "project": "PROJECT_SECRET",
        "title": "TITLE_SECRET",
    }
    db.execute(
        "insert into session_message (session_id, type, time_created, data) values (?, ?, ?, ?)",
        (session, "assistant", now - offset, json.dumps(data)),
    )
db.commit()
db.close()
PY
}

test_aggregate_privacy() {
  fresh_home usage
  make_usage_db
  local target="$WORK/usage/usage.json"
  run_install --url http://localhost:8805 --target "$target" >/dev/null
  python3 - "$target" <<'PY'
import json, sys
from pathlib import Path
text = Path(sys.argv[1]).read_text()
for secret in ("PROJECT_SECRET", "PROVIDER_SECRET", "TITLE_SECRET", "SESSION_SECRET"):
    assert secret not in text, secret
data = json.loads(text)
assert set(data) == {"ranges"}
ranges = {item["label"]: item for item in data["ranges"]}
assert list(ranges) == ["1 day", "7 days", "30 days", "All time"]
for item in data["ranges"]:
    assert set(item) == {"label", "tokens", "sessions", "requests", "models"}
    for model in item["models"]:
        assert isinstance(model, list) and len(model) == 2 and isinstance(model[0], str) and isinstance(model[1], int)
        assert "/" not in model[0]
all_time = ranges["All time"]
assert all_time["tokens"] == 350
assert all_time["sessions"] == 1
assert all_time["requests"] == 3
assert all_time["models"] == [["DeepSeek V4.1 Flash", 200], ["Claude Sonnet 4.5", 150]]
PY
  rm -f "$target"
  run_install >"$WORK/out"
  [ -f "$target" ] || { echo "reinstall did not republish deleted target" >&2; exit 1; }
  grep -qx "Published usage to $target" "$WORK/out" || { cat "$WORK/out" >&2; exit 1; }
  echo "ok aggregate privacy"
}

test_ssh_alias_publish() {
  fresh_home ssh
  make_usage_db
  fake_ssh
  export SSH_LOG="$WORK/ssh-args" SSH_STDIN_LOG="$WORK/ssh-stdin" SSH_CALLS="$WORK/ssh-calls"
  : > "$SSH_CALLS"
  local target='example-vps:/srv/usage/data/usage.json'
  PATH="$WORK/bin:$PATH" run_install --url http://localhost:8805 --target "$target" >/dev/null
  python3 - "$SSH_LOG" "$SSH_STDIN_LOG" <<'PY'
import json, sys
from pathlib import Path
args = Path(sys.argv[1]).read_text().splitlines()
stdin = Path(sys.argv[2]).read_text()
assert args[-2] == "example-vps", args
assert "usage.json.tmp" in args[-1] and "/srv/usage/data/usage.json" in args[-1], args[-1]
control = [arg for arg in args if arg.startswith("ControlPath=")]
assert len(control) == 1 and control[0].endswith("/ssh-%C"), control
assert json.loads(stdin)["ranges"][-1]["tokens"] == 350
PY
  : > "$SSH_CALLS"
  PATH="$WORK/bin:$PATH" run_install >"$WORK/out"
  [ -s "$SSH_CALLS" ] || { echo "update skipped forced publish" >&2; exit 1; }
  grep -qx "Published usage to $target" "$WORK/out" || { cat "$WORK/out" >&2; exit 1; }
  echo "ok ssh alias publish"
}

test_schema_mismatch() {
  fresh_home schema
  mkdir -p "$HOME_DIR/.local/share/opencode" "$WORK/schema"
  local db="$HOME_DIR/.local/share/opencode/opencode.db"
  local target="$WORK/schema/usage.json"
  printf '{"ranges":["keep"]}\n' > "$target"
  python3 - "$db" <<'PY'
import sqlite3, sys
db = sqlite3.connect(sys.argv[1])
db.executescript("""
create table message (id integer primary key, data text);
insert into message values (1, '{}');
""")
db.commit()
db.close()
PY
  expect_fail run_install --url http://localhost:8805 --target "$target"
  [ "$(cat "$target")" = '{"ranges":["keep"]}' ] || { echo "mismatched schema overwrote target" >&2; exit 1; }
  grep -q "unsupported OpenCode database schema" "$WORK/out" || { cat "$WORK/out" >&2; exit 1; }

  fresh_home columns
  mkdir -p "$HOME_DIR/.local/share/opencode" "$WORK/columns"
  db="$HOME_DIR/.local/share/opencode/opencode.db"
  target="$WORK/columns/usage.json"
  printf '{"ranges":["keep"]}\n' > "$target"
  python3 - "$db" <<'PY'
import sqlite3, sys
db = sqlite3.connect(sys.argv[1])
db.executescript("""
create table session_v2 (id text);
create table session_message (id integer primary key, data text);
insert into session_message values (1, '{}');
""")
db.commit()
db.close()
PY
  expect_fail run_install --url http://localhost:8805 --target "$target"
  [ "$(cat "$target")" = '{"ranges":["keep"]}' ] || { echo "mismatched columns overwrote target" >&2; exit 1; }
  grep -q "unsupported OpenCode database schema" "$WORK/out" || { cat "$WORK/out" >&2; exit 1; }
  echo "ok schema mismatch"
}

test_fresh_install
test_active_v2_install
test_jsonc_symlink_modes_and_updates
test_jsonc_shapes
test_validation
test_empty_db_and_readable_target
test_aggregate_privacy
test_ssh_alias_publish
test_schema_mismatch
echo "all installer tests passed"
