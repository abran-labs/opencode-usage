# OpenCode Usage setup

Self-hosted page for one person's live OpenCode usage, with an OpenCode V2 plugin that publishes totals automatically. Defaults: clone at `~/opencode-usage`, plugin at `~/.config/opencode/local-plugins/usage-live` (or `usage-live-v2`), settings in `deploy/.env`.

## This PC

Needs Git, Bash, Python 3, curl, OpenCode V2, and Docker with Compose running. Run these on the PC:

```sh
git clone https://github.com/abran-labs/opencode-usage ~/opencode-usage
cd ~/opencode-usage
bash setup.sh
```

Open <http://localhost:8805>. `setup.sh` starts the loopback service `usage-web` and installs the plugin, which writes `<repo>/data/usage.json`. It only sets up this machine and refuses another stack, a non-local `SITE_URL`, a different `DATA_DIR`, or a plugin publishing elsewhere.

## Server (own domain)

Needs Git, curl, and Docker with Compose on the server.

**On the server:**

```sh
git clone https://github.com/abran-labs/opencode-usage ~/opencode-usage
cd ~/opencode-usage
cp deploy/.env.example deploy/.env
```

Now edit `deploy/.env` and set `SITE_URL=https://usage.example.com`, replacing `usage.example.com` with your hostname. Do this **before** your first deploy: `SITE_URL` is baked into the page, share links and previews.

**On the server**, once `SITE_URL` is set:

```sh
./deploy.sh
```

`./deploy.sh` builds the image and starts the loopback service on `127.0.0.1:8805`. With the user's confirmation, point the domain at the server and proxy that port, keeping `SITE_URL` identical and serving the app at the root:

```caddyfile
usage.example.com {
    reverse_proxy 127.0.0.1:8805
}
```

### Plugin for a server

Run on the PC that runs OpenCode, not the server. Needs Git, Bash, Python 3, OpenCode V2 and key-based SSH to the server (`BatchMode=yes`). `SERVER` is the same SSH login you cloned with on the server, and it must be able to write the data directory. `TARGET_PATH` is the server's absolute path to `DATA_DIR/usage.json`, `~/opencode-usage/data/usage.json` by default; a custom `DATA_DIR` needs that path instead. Fix SSH access first if it fails.

```sh
git clone https://github.com/abran-labs/opencode-usage ~/opencode-usage && cd ~/opencode-usage
SERVER=user@server
TARGET_PATH="$(ssh "$SERVER" 'printf %s "$HOME/opencode-usage/data/usage.json"')"
bash plugin/install.sh --target "$SERVER:$TARGET_PATH"
```

## Optional settings

Edit `deploy/.env` from `deploy/.env.example`, then rerun `bash setup.sh` (this PC) or `./deploy.sh` (server). It holds `SITE_URL`, `DISPLAY_NAME` (shown as `<Name>'s AI usage`; empty shows `AI usage`), `SOCIAL_*_URL` footer links (empty hides the icon), `UMAMI_URL` + `UMAMI_WEBSITE_ID` analytics (off unless both are set), and `DATA_DIR` (host directory for `usage.json`, read-only at `/data`; default `../data`).

## Publish and check

Compose only serves the page, `/usage.json` and `/card/*.png`. The plugin publishes about 5 seconds after a request finishes and every 10 minutes while idle; the page renders without data until the first publish. Run the curl checks where the site runs, and `publish.py` on the machine with OpenCode:

```sh
curl -fsS -o /dev/null -w 'dashboard: %{http_code}\n' http://localhost:8805/
curl -fsS http://localhost:8805/usage.json   # {"ranges":[]} before the first publish
PLUGIN_DIR=~/.config/opencode/local-plugins/usage-live   # or usage-live-v2
python3 "$PLUGIN_DIR/publish.py" --print                 # payload only
```

## Update

Pick one row; run it on the machine named in the Where column.

| What | Where | Command |
| --- | --- | --- |
| Site and plugin on the same PC | PC | `cd ~/opencode-usage && git pull && bash setup.sh` |
| Site only | Server | `cd ~/opencode-usage && git pull && ./deploy.sh` |
| Plugin only | PC | `cd ~/opencode-usage && git pull && bash plugin/install.sh` |

A deploy never updates the plugin, and a plugin update needs no deploy. Publish errors go to `~/.cache/opencode-usage/last-error.log`.

## Troubleshooting

- **Page not answering**: check `docker ps` shows `usage-web`, port `127.0.0.1:8805` is free, then `cd ~/opencode-usage/deploy && docker compose logs usage-web`.
- **Empty page after publishing**: run `python3 ~/.config/opencode/local-plugins/usage-live/publish.py --force` (or `usage-live-v2`) and confirm the target equals `DATA_DIR/usage.json`.
- **Remote publish fails**: check `ssh -o BatchMode=yes user@server true`, a writable target directory, and `~/.cache/opencode-usage/last-error.log`.
- **Plugin not active**: its folder path must be in `"plugins"` in `~/.config/opencode/opencode.json(c)`; `install.sh` adds it without removing other entries.

## Uninstall

There is no uninstall flag: remove the active plugin path from `"plugins"` in `~/.config/opencode/opencode.json(c)` and stop the site. `usage.json` and OpenCode's database stay; ask before removing `~/.cache/opencode-usage`, the data directory or a proxy route.

```sh
rm -rf ~/.config/opencode/local-plugins/usage-live   # or usage-live-v2
cd ~/opencode-usage/deploy && docker compose down
```

## Privacy

The plugin reads OpenCode's database read-only and writes only `usage.json`: per range, its label, total tokens, sessions and requests, and up to 10 merged model names with token totals. Prompts, projects, providers and session titles stay on the PC; `publish.py --print` prints the exact payload without publishing.
