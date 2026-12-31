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
  for dir in "$legacy" "$v2"; do
    mkdir -p "$dir/gui"
    printf 'old\n' > "$dir/stats.js"
    printf 'old\n' > "$dir/gui/init.js"
    printf 'old\n' > "$dir/gui/plugin.toml"
    printf 'old\n' > "$dir/gui/site.json"
  done
  local before_legacy
  before_legacy="$(find "$legacy" -type f -exec sha256sum {} + | sort | sha256sum | cut -d' ' -f1)"
  run_install >"$WORK/out"
  grep -q "Already enabled" "$WORK/out" || { cat "$WORK/out" >&2; exit 1; }
  [ -f "$v2/package.json" ] && [ -f "$v2/publish.py" ] && [ -f "$v2/index.js" ] || { echo "active v2 not updated" >&2; exit 1; }
  for file in stats.js gui/init.js gui/plugin.toml gui/site.json; do
    [ ! -e "$v2/$file" ] || { echo "old $file kept in active v2" >&2; exit 1; }
  done
  [ ! -e "$v2/gui" ] || { echo "empty gui dir kept in active v2" >&2; exit 1; }
  [ ! -e "$legacy/package.json" ] || { echo "inactive legacy install modified" >&2; exit 1; }
  [ "$before_legacy" = "$(find "$legacy" -type f -exec sha256sum {} + | sort | sha256sum | cut -d' ' -f1)" ] || { echo "inactive legacy install changed" >&2; exit 1; }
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
  for file in package.json publish.py index.js settings.json; do
    [ -f "$installed/$file" ] || { echo "missing $file" >&2; exit 1; }
  done
  for file in stats.js gui gui/init.js gui/plugin.toml gui/site.json; do
    [ ! -e "$installed/$file" ] || { echo "unexpected $file" >&2; exit 1; }
  done
  for file in package.json publish.py index.js; do
    cmp -s "$SRC/$file" "$installed/$file" || { echo "wrong $file" >&2; exit 1; }
  done
  [ ! -e "$target" ] || { echo "published without a database" >&2; exit 1; }
  python3 - "$installed" "$(config_path)" "$target" <<'PY'
import json, sys
from pathlib import Path
installed, config, target = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]
assert json.loads((installed / "settings.json").read_text()) == {"url": "http://localhost:8805", "target": target}
package = json.loads((installed / "package.json").read_text())
assert package["license"] == "MIT"
assert package["exports"] == {".": "./index.js"}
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
  echo "ok jsonc, symlink, modes, updates"
}

test_url_optional() {
  fresh_home optionalurl
  local installed
  installed="$(plugin_dir)"
  run_install --target "$WORK/optionalurl/usage.json" >/dev/null
  python3 - "$installed/settings.json" "$WORK/optionalurl/usage.json" "$(config_path)" "$installed" <<'PY'
import json, sys
from pathlib import Path
settings, target, config, plugin = Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3]), sys.argv[4]
assert json.loads(settings.read_text()) == {"target": target}
assert json.loads(config.read_text())["plugins"] == [str(plugin)]
PY
  run_install --url https://usage.example.com/ >/dev/null
  python3 - "$installed/settings.json" "$WORK/optionalurl/usage.json" <<'PY'
import json, sys
from pathlib import Path
assert json.loads(Path(sys.argv[1]).read_text()) == {"url": "https://usage.example.com", "target": sys.argv[2]}
PY
  run_install >/dev/null
  python3 - "$installed/settings.json" "$WORK/optionalurl/usage.json" <<'PY'
import json, sys
from pathlib import Path
assert json.loads(Path(sys.argv[1]).read_text()) == {"url": "https://usage.example.com", "target": sys.argv[2]}
PY
  expect_fail run_install --url "" --target "$WORK/optionalurl/other.json"
  echo "ok url optional"
}

test_upgrade_removes_commands() {
  fresh_home upgrade
  local installed config
  installed="$(plugin_dir)"
  config="$(config_path)"
  mkdir -p "$installed/gui" "$WORK/upgrade"
  printf '{"url": "https://usage.example.com", "target": "%s"}\n' "$WORK/upgrade/usage.json" > "$installed/settings.json"
  printf '{"plugins": ["%s"]}\n' "$installed" > "$config"
  printf 'keep\n' > "$installed/keep.txt"
  printf 'old\n' > "$installed/stats.js"
  printf 'old\n' > "$installed/gui/init.js"
  printf 'old\n' > "$installed/gui/plugin.toml"
  printf 'old\n' > "$installed/gui/site.json"
  printf 'keep\n' > "$installed/gui/keep.txt"
  run_install >/dev/null
  for file in stats.js gui/init.js gui/plugin.toml gui/site.json; do
    [ ! -e "$installed/$file" ] || { echo "old $file kept" >&2; exit 1; }
  done
  [ "$(cat "$installed/keep.txt")" = keep ] || { echo "unrelated root file lost" >&2; exit 1; }
  [ "$(cat "$installed/gui/keep.txt")" = keep ] || { echo "unrelated gui file lost" >&2; exit 1; }
  [ ! -e "$installed/site.json" ] || { echo "site.json created" >&2; exit 1; }
  python3 - "$installed/settings.json" "$config" "$installed" "$WORK/upgrade/usage.json" <<'PY'
import json, sys
from pathlib import Path
assert json.loads(Path(sys.argv[1]).read_text()) == {"url": "https://usage.example.com", "target": sys.argv[4]}
assert json.loads(Path(sys.argv[2]).read_text())["plugins"] == [sys.argv[3]]
PY

  fresh_home upgradeempty
  installed="$(plugin_dir)"
  mkdir -p "$installed/gui" "$WORK/upgradeempty"
  printf '{"target": "%s"}\n' "$WORK/upgradeempty/usage.json" > "$installed/settings.json"
  printf 'old\n' > "$installed/stats.js"
  printf 'old\n' > "$installed/gui/site.json"
  run_install >/dev/null
  [ ! -e "$installed/stats.js" ] || { echo "old stats kept" >&2; exit 1; }
  [ ! -e "$installed/gui" ] || { echo "empty gui dir kept" >&2; exit 1; }
  python3 - "$installed/settings.json" "$WORK/upgradeempty/usage.json" <<'PY'
import json, sys
from pathlib import Path
assert json.loads(Path(sys.argv[1]).read_text()) == {"target": sys.argv[2]}
PY

  # Symlinked paths must never remove data they point to.
  fresh_home upgradesymlink
  installed="$(plugin_dir)"
  local outside="$WORK/upgradesymlink/outside"
  mkdir -p "$installed/gui" "$outside"
  printf '{"target": "%s"}\n' "$WORK/upgradesymlink/usage.json" > "$installed/settings.json"
  printf 'data\n' > "$outside/stats.js"
  printf 'data\n' > "$outside/init.js"
  printf 'data\n' > "$outside/site.json"
  ln -s "$outside/stats.js" "$installed/stats.js"
  ln -s "$outside/init.js" "$installed/gui/init.js"
  ln -s "$outside/site.json" "$installed/gui/site.json"
  run_install >/dev/null
  [ ! -e "$installed/stats.js" ] || { echo "symlinked stats not removed" >&2; exit 1; }
  [ ! -e "$installed/gui/init.js" ] || { echo "symlinked gui init not removed" >&2; exit 1; }
  [ ! -e "$installed/gui/site.json" ] || { echo "symlinked gui site not removed" >&2; exit 1; }
  [ "$(cat "$outside/stats.js")" = data ] && [ "$(cat "$outside/init.js")" = data ] && [ "$(cat "$outside/site.json")" = data ] || { echo "symlink target data removed" >&2; exit 1; }

  fresh_home upgradesymlinkdir
  installed="$(plugin_dir)"
  outside="$WORK/upgradesymlinkdir/outside"
  mkdir -p "$installed" "$outside"
  printf '{"target": "%s"}\n' "$WORK/upgradesymlinkdir/usage.json" > "$installed/settings.json"
  printf 'data\n' > "$outside/init.js"
  printf 'data\n' > "$outside/site.json"
  ln -s "$outside" "$installed/gui"
  run_install >/dev/null
  [ -L "$installed/gui" ] || { echo "symlinked gui dir changed" >&2; exit 1; }
  [ "$(cat "$outside/init.js")" = data ] && [ "$(cat "$outside/site.json")" = data ] || { echo "symlinked gui target data removed" >&2; exit 1; }
  echo "ok upgrade removes old commands"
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

test_check_target_resolution() {
  fresh_home checktarget
  local opencode="$HOME_DIR/.config/opencode"
  local legacy="$opencode/local-plugins/usage-live"
  local v2="$opencode/local-plugins/usage-live-v2"
  local config="$opencode/opencode.jsonc"
  local requested="$WORK/checktarget/usage.json"
  local remote='example-vps:/srv/usage/data/usage.json'
  mkdir -p "$legacy" "$v2" "$WORK/checktarget"
  # The second (v2) path appears only in a JSONC comment. Legacy is active and
  # publishes remotely, so a substring lookup must not let the local target pass.
  printf '{"target": "%s"}\n' "$remote" > "$legacy/settings.json"
  printf '{"target": "%s"}\n' "$requested" > "$v2/settings.json"
  printf '{\n  // "plugins": ["%s"],\n  "plugins": ["%s"]\n}\n' "$v2" "$legacy" > "$config"
  local before
  before="$(find "$opencode" -type f -exec sha256sum {} + | sort | sha256sum | cut -d' ' -f1)"
  expect_fail run_install --check-target --target "$requested"
  grep -q "$remote" "$WORK/out" || { cat "$WORK/out" >&2; exit 1; }
  [ "$before" = "$(find "$opencode" -type f -exec sha256sum {} + | sort | sha256sum | cut -d' ' -f1)" ] \
    || { echo "check-target changed plugin files" >&2; exit 1; }
  # Reverse: the commented-out v2 has the remote target while active legacy matches.
  printf '{"target": "%s"}\n' "$requested" > "$legacy/settings.json"
  printf '{"target": "%s"}\n' "$remote" > "$v2/settings.json"
  run_install --check-target --target "$requested" >"$WORK/out"
  grep -q "Plugin target check passed: $legacy -> $requested" "$WORK/out" || { cat "$WORK/out" >&2; exit 1; }
  # Invalid OpenCode config fails the preflight without changing it, even when targets match.
  printf '{"target": "%s"}\n' "$requested" > "$v2/settings.json"
  printf '{ invalid' > "$config"
  expect_fail run_install --check-target --target "$requested"
  grep -q "Cannot read OpenCode config" "$WORK/out" || { cat "$WORK/out" >&2; exit 1; }
  [ "$(cat "$config")" = '{ invalid' ] || { echo "check-target changed invalid config" >&2; exit 1; }
  echo "ok check target resolution"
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
test_url_optional
test_upgrade_removes_commands
test_jsonc_symlink_modes_and_updates
test_jsonc_shapes
test_check_target_resolution
test_validation
test_empty_db_and_readable_target
test_aggregate_privacy
test_ssh_alias_publish
test_schema_mismatch
echo "all installer tests passed"
