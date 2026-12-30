#!/usr/bin/env bash
# Installs or updates the OpenCode plugin that feeds usage.example.com. Run it on the PC that runs OpenCode.
set -euo pipefail

SOURCE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/opencode"
PLUGIN="$CONFIG_DIR/local-plugins/usage-live"

command -v python3 >/dev/null || { echo "python3 is missing." >&2; exit 1; }
[ -f "$HOME/.local/share/opencode/opencode.db" ] || { echo "No OpenCode history on this machine." >&2; exit 1; }
ssh -o BatchMode=yes -o ConnectTimeout=15 example-vps true || { echo "Can't reach 'example-vps' over SSH." >&2; exit 1; }

mkdir -p "$PLUGIN"
# index.js goes last: OpenCode reloads the plugin when it changes.
for file in package.json publish.py index.js; do
  cp "$SOURCE/$file" "$PLUGIN/.$file.tmp"
  mv "$PLUGIN/.$file.tmp" "$PLUGIN/$file"
done
echo "Installed to $PLUGIN"

python3 - "$CONFIG_DIR" "$PLUGIN" <<'PY'
import re
import sys
from pathlib import Path

folder, plugin = Path(sys.argv[1]), sys.argv[2]
config = next((folder / name for name in ("opencode.jsonc", "opencode.json") if (folder / name).exists()), None)
text = config.read_text() if config else ""
if f'"{plugin}"' in text:
    print("Already enabled in OpenCode")
elif len(lists := re.findall(r'^  "plugins": \[', text, re.M)) == 1:
    rest = text.split(lists[0], 1)[1].lstrip()
    comma = "" if rest.startswith("]") else ","
    # Resolve first so a symlinked config stays a symlink.
    config.resolve().write_text(text.replace(lists[0], f'{lists[0]}\n    "{plugin}"{comma}', 1))
    print(f"Enabled in {config}")
else:
    sys.exit(f'Add "{plugin}" to "plugins" in {folder}/opencode.jsonc to enable it.')
PY

python3 "$PLUGIN/publish.py"
echo "Published to https://usage.example.com"
