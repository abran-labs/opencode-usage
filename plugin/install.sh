#!/usr/bin/env bash
# Installs or updates the OpenCode plugin that publishes usage to a self-hosted usage site.
set -euo pipefail

SOURCE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/opencode"
SELECTION=""
trap '[ -z "$SELECTION" ] || rm -f "$SELECTION"' EXIT
DB="$HOME/.local/share/opencode/opencode.db"

usage() {
  cat <<'EOF'
Usage: install.sh [--url URL] [--target TARGET] [--check-target]

  --url           Optional public origin of the usage site, e.g. http://localhost:8805
  --target        Where usage.json is written:
                    /absolute/local/path/usage.json
                    [user@]host:/absolute/remote/path/usage.json
  --check-target  Read-only preflight of the OpenCode config and saved target
                  (with --target, fails if the saved target differs)
  On an update, omit --url and --target to reuse the saved settings.
EOF
}

URL="" TARGET="" URL_SET=0 TARGET_SET=0 CHECK_TARGET=0
while [ "$#" -gt 0 ]; do
  case "$1" in
    --url) [ "$#" -ge 2 ] || { echo "--url needs a value." >&2; exit 2; }; URL="$2" URL_SET=1; shift 2 ;;
    --url=*) URL="${1#*=}" URL_SET=1; shift ;;
    --target) [ "$#" -ge 2 ] || { echo "--target needs a value." >&2; exit 2; }; TARGET="$2" TARGET_SET=1; shift 2 ;;
    --target=*) TARGET="${1#*=}" TARGET_SET=1; shift ;;
    --check-target) CHECK_TARGET=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; usage >&2; exit 2 ;;
  esac
done

command -v python3 >/dev/null || { echo "python3 is missing." >&2; exit 1; }
if [ "$CHECK_TARGET" = 0 ]; then
  SELECTION="$(mktemp)"
fi

python3 - "$SOURCE" "$CONFIG_DIR" "$SELECTION" "$URL_SET" "$URL" "$TARGET_SET" "$TARGET" "$CHECK_TARGET" <<'PY'
import json, os, re, stat, sys, tempfile
from pathlib import Path
from urllib.parse import urlsplit
source, folder, selection, url_set, url, target_set, target, check_target = sys.argv[1:9]
source, folder = Path(source), Path(folder)
selection = Path(selection) if selection else None
TOKEN = re.compile(r'\s+|//[^\n]*|/\*[\s\S]*?\*/|"(?:\\.|[^"\\])*"|[\[\]{}:,]|[^\s\[\]{}:,"/]+|/|.', re.S)
def fail(message):
    sys.exit(message)
def validate_url(value):
    if not isinstance(value, str) or not value:
        fail("--url must not be empty.")
    if any(ch.isspace() or ord(ch) < 32 or ord(ch) == 127 for ch in value):
        fail(f"Invalid --url: {value!r}")
    try:
        parts = urlsplit(value)
        parts.port
    except ValueError as exc:
        fail(f"Invalid --url {value!r}: {exc}")
    if (
        parts.scheme not in ("http", "https") or not parts.hostname
        or parts.username is not None or parts.password is not None
        or parts.path not in ("", "/") or parts.query or parts.fragment
        or "?" in value or "#" in value
    ):
        fail(f"Invalid --url {value!r}: use an http:// or https:// origin without credentials, path or query.")
    return value.rstrip("/")
def validate_target(value, label="--target"):
    if not isinstance(value, str) or not value:
        fail(f"{label} is required and must not be empty.")
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in value):
        fail(f"Invalid {label}: {value!r}")
    if value.startswith("/"):
        if value == "/" or value.endswith("/"):
            fail(f"Invalid {label} {value!r}: give an absolute file path.")
        return value
    host, sep, path = value.partition(":")
    if not sep or not re.fullmatch(r"(?:[A-Za-z0-9_][A-Za-z0-9._-]*@)?[A-Za-z0-9_][A-Za-z0-9._-]*", host):
        fail(f"Invalid {label} {value!r}: use /absolute/path or [user@]host:/absolute/path.")
    if not path.startswith("/") or path == "/" or path.endswith("/"):
        fail(f"Invalid {label} {value!r}: remote path must be an absolute file path.")
    return value
def replace(path, data, mode=0o644):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(dir=path.parent, prefix="." + path.name + ".")
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data if isinstance(data, bytes) else data.encode("utf-8"))
        os.chmod(temporary, mode)
        os.replace(temporary, path)
    except BaseException:
        try:
            os.unlink(temporary)
        except OSError:
            pass
        raise
def copy_file(name):
    src = source / name
    replace(plugin_dir / name, src.read_bytes(), stat.S_IMODE(src.stat().st_mode))
def remove_old_commands(root):
    def unlink(path):
        if path.is_symlink() or path.is_file():
            path.unlink()
    unlink(root / "stats.js")
    gui_dir = root / "gui"
    if gui_dir.is_dir() and not gui_dir.is_symlink():
        for name in ("init.js", "plugin.toml", "site.json"):
            unlink(gui_dir / name)
        try:
            gui_dir.rmdir()
        except OSError:
            pass
def tokens(text):
    out = []
    for match in TOKEN.finditer(text):
        raw, start, end = match.group(), match.start(), match.end()
        if raw.isspace() or raw.startswith(("//", "/*")):
            continue
        if raw == "/":
            raise ValueError("unterminated block comment" if text[start + 1 : start + 2] == "*" else "unexpected character '/'")
        if raw == '"':
            raise ValueError("unterminated string")
        if len(raw) == 1 and raw in "{}[],:":
            out.append((raw, raw, start, end, raw))
        elif raw.startswith('"'):
            out.append(("s", json.loads(raw), start, end, raw))
        else:
            out.append(("v", raw, start, end, raw))
    return out
def parse(text):
    ts = tokens(text)
    parts = [t[4] for j, t in enumerate(ts) if not (t[0] == "," and j + 1 < len(ts) and ts[j + 1][0] in "}]")]
    return json.loads("".join(parts)), ts
def pairs(ts):
    stack, pair = [], {}
    for i, t in enumerate(ts):
        if t[0] in "[{":
            stack.append(i)
        elif t[0] in "]}":
            if not stack:
                raise ValueError("unmatched closing bracket")
            start = stack.pop()
            pair[start], pair[i] = i, start
    if stack:
        raise ValueError("unclosed bracket")
    return pair
def indent_at(text, pos):
    prefix = text[text.rfind("\n", 0, pos) + 1 : pos]
    return prefix if not prefix.strip() else ""
def find_plugins(ts, close):
    i = 1
    while i < close:
        if ts[i][0] == ",":
            i += 1
            continue
        if ts[i][0] != "s":
            raise ValueError("expected a property name")
        key, value, j, depth = ts[i][1], i + 2, i + 2, 0
        if i + 1 >= close or ts[i + 1][0] != ":":
            raise ValueError(f"expected ':' after {key!r}")
        if value >= close:
            raise ValueError(f"missing value for {key!r}")
        while j < close:
            kind = ts[j][0]
            if kind in "[{":
                depth += 1
            elif kind in "]}":
                if not depth:
                    break
                depth -= 1
            elif kind == "," and not depth:
                break
            j += 1
        if key == "plugins":
            return value
        i = j + 1 if j < close and ts[j][0] == "," else j
    return None
def insert(text, ts, open_index, close_index, content):
    between = text[ts[open_index][3] : ts[close_index][2]]
    if close_index == open_index + 1:
        if "\n" in between and not between.strip():
            indent = indent_at(text, ts[close_index][2]) + "  "
            return text[: ts[open_index][3]] + "\n" + indent + content + "\n" + indent_at(text, ts[close_index][2]) + text[ts[close_index][2] :]
        return text[: ts[close_index][2]] + content + text[ts[close_index][2] :]
    last = ts[close_index - 1]
    if "\n" in between:
        indent = indent_at(text, ts[close_index][2]) + "  "
        separator = "\n" + indent if last[0] == "," else ",\n" + indent
    else:
        separator = " " if last[0] == "," else ", "
    return text[: last[3]] + separator + content + text[last[3] :]
def includes_plugin(data):
    plugins = data.get("plugins") if isinstance(data, dict) else None
    if plugins is None:
        return False
    if not isinstance(plugins, list):
        raise ValueError('"plugins" must be a list')
    return any(item == str(plugin_dir) or (isinstance(item, dict) and item.get("package") == str(plugin_dir)) for item in plugins)
def enable(config_path):
    try:
        original = config_path.read_text(encoding="utf-8")
        bom = "\ufeff" if original.startswith("\ufeff") else ""
        work = original[len(bom) :]
        data, ts = parse(work)
        if includes_plugin(data):
            print("Already enabled in OpenCode")
            return
        if not ts or ts[0][0] != "{":
            raise ValueError("config root must be an object")
        pair = pairs(ts)
        value = find_plugins(ts, pair[0])
        quoted = json.dumps(str(plugin_dir))
        if value is None:
            indent = indent_at(work, ts[pair[0]][2]) + "  "
            multiline = "\n" in work[ts[0][3] : ts[pair[0]][2]]
            content = f'"plugins": [\n{indent}  {quoted}\n{indent}]' if multiline else f'"plugins": [{quoted}]'
            updated = insert(work, ts, 0, pair[0], content)
        else:
            if ts[value][0] != "[":
                raise ValueError('"plugins" must be a list')
            updated = insert(work, ts, value, pair[value], quoted)
        checked, _ = parse(updated)
        if not includes_plugin(checked):
            raise ValueError("updated config did not include the plugin")
    except (OSError, ValueError) as exc:
        sys.exit(f"Cannot update {config_path}: {exc}")
    target_path = config_path.resolve()
    replace(target_path, bom + updated, stat.S_IMODE(target_path.stat().st_mode))
    print(f"Enabled in {config_path}")
for name in ("package.json", "publish.py", "index.js"):
    if not (source / name).is_file():
        fail(f"Missing {source / name}.")
legacy_dir = folder / "local-plugins" / "usage-live"
v2_dir = folder / "local-plugins" / "usage-live-v2"
config = next((folder / name for name in ("opencode.jsonc", "opencode.json") if (folder / name).exists()), None)
def listed_plugins(path, strict=False):
    if path is None:
        return set()
    try:
        text = path.read_text(encoding="utf-8")
        if text.startswith("\ufeff"):
            text = text[1:]
        data, _ = parse(text)
    except (OSError, ValueError) as exc:
        if strict:
            fail(f"Cannot read OpenCode config {path}: {exc}")
        return set()
    if not isinstance(data, dict):
        if strict:
            fail(f"Cannot read OpenCode config {path}: config root must be an object")
        return set()
    if "plugins" in data and not isinstance(data["plugins"], list):
        if strict:
            fail(f'Cannot read OpenCode config {path}: "plugins" must be a list')
        return set()
    names = set()
    for item in data.get("plugins") or []:
        if isinstance(item, str):
            names.add(item)
        elif isinstance(item, dict) and isinstance(item.get("package"), str):
            names.add(item["package"])
    return names
def choose_plugin_dir(listed):
    if str(v2_dir) in listed:
        return v2_dir
    if str(legacy_dir) in listed:
        return legacy_dir
    return v2_dir if v2_dir.exists() else legacy_dir
listed = listed_plugins(config, strict=check_target == "1")
plugin_dir = choose_plugin_dir(listed)
saved_path = plugin_dir / "settings.json"
saved = {}
saved_from = next((path for path in (saved_path, legacy_dir / "settings.json" if plugin_dir == v2_dir else None) if path and path.exists()), None)
if saved_from is not None:
    try:
        saved = json.loads(saved_from.read_text())
    except (OSError, ValueError) as exc:
        fail(f"Cannot read {saved_from}: {exc}")
    if not isinstance(saved, dict):
        fail(f"{saved_from} must contain a JSON object.")
if check_target == "1":
    saved_target = saved.get("target")
    if saved_target is not None:
        validate_target(saved_target, "existing saved target")
    if target_set == "1":
        requested = validate_target(target)
        if saved_target is not None and saved_target != requested:
            fail(
                f"existing OpenCode usage plugin at {saved_from} publishes to:\n"
                f"  {saved_target}\n"
                "an existing target is never changed automatically, including a remote publisher.\n"
                f'To switch it, run: bash plugin/install.sh --target "{requested}"'
            )
        actual = requested
    else:
        actual = saved_target
    if actual:
        print(f"Plugin target check passed: {plugin_dir} -> {actual}")
    else:
        print(f"Plugin target check passed: {plugin_dir} (no saved target yet)")
    sys.exit(0)
selection.write_text(str(plugin_dir))
if url_set == "1":
    url = validate_url(url)
else:
    url = saved.get("url")
if target_set != "1":
    target = saved.get("target")
    if not target:
        fail("No saved --target found. Run install.sh --target TARGET first.")
target = validate_target(target)
plugin_dir.mkdir(parents=True, exist_ok=True)
remove_old_commands(plugin_dir)
for name in ("package.json", "publish.py"):
    copy_file(name)
settings = dict(saved)
if url:
    settings["url"] = url
settings["target"] = target
replace(saved_path, json.dumps(settings, indent=2) + "\n")
copy_file("index.js")
if config is None:
    config = folder / "opencode.jsonc"
    replace(config, json.dumps({"$schema": "https://opencode.ai/config.json", "plugins": [str(plugin_dir)]}, indent=2) + "\n", 0o600)
    print(f"Enabled in {config}")
else:
    enable(config)
PY

if [ "$CHECK_TARGET" = 1 ]; then
  exit 0
fi

PLUGIN="$(cat "$SELECTION")"
TARGET="$(python3 - "$PLUGIN/settings.json" <<'PY'
import json, sys
print(json.load(open(sys.argv[1]))["target"])
PY
)"
if [ -f "$DB" ]; then
  python3 "$PLUGIN/publish.py" --force
  echo "Published usage to $TARGET"
else
  echo "No OpenCode history at $DB yet; skipping the first publish."
fi
echo "Installed to $PLUGIN"
