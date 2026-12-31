# OpenCode Usage setup

A self-hosted page showing one person's live OpenCode usage, with an OpenCode V2 plugin that publishes totals and adds image-only `/stats` to OpenCode Desktop and the TUI. Repo: https://github.com/abran-labs/opencode-usage

## Ask first

Ask the user before changing anything: **this PC** or **own domain (VPS)**?

- **This PC** — clone to `~/opencode-usage`; dashboard at `http://localhost:8805`; the plugin writes `$HOME/opencode-usage/data/usage.json`. Keep it loopback only.
- **Own domain (VPS)** — clone on the server; dashboard behind a reverse proxy at the chosen HTTPS origin; the plugin on the user's PC writes the server's `data/usage.json` over key-based SSH.

Agent rules:

- Never expose the site publicly (proxy on a public interface, tunnel, firewall port, or DNS record) without the user's explicit confirmation. The container binds `127.0.0.1:8805` only; do not widen that binding or add a proxy or tunnel for this PC.
- Do not restart OpenCode, its V2 shared service, Caddy, or other services automatically; config changes reload live, and `/reload` reloads OpenCode. The one deferred exception is in Update.
- Run the plugin installer as the OpenCode user, without sudo. Run the server deploy with an account that can use `docker compose` and write `DATA_DIR`; do not widen permissions.
- Preserve unrelated JSONC in `~/.config/opencode/opencode.json(c)`. Do not delete data during uninstall without asking.

Needs OpenCode V2, Bash and python3 on the PC, and Docker Engine with the Docker Compose plugin on the server. When the site and PC are separate machines, clone the repo on each. Remote publishing needs `ssh -o BatchMode=yes user@server true` to succeed with a key, and that remote user must be able to write the target path. Commands assume the repo is at `~/opencode-usage`; `~/.config` means `${XDG_CONFIG_HOME:-$HOME/.config}` when set.

## Run it on this PC

```sh
git clone https://github.com/abran-labs/opencode-usage ~/opencode-usage
cd ~/opencode-usage
./deploy.sh
bash plugin/install.sh --url http://localhost:8805 --target "$HOME/opencode-usage/data/usage.json"
```

`--target` is the absolute file path of the file the dashboard serves, `DATA_DIR/usage.json` (`DATA_DIR` defaults to `<repo>/data`); if `deploy/.env` changes `DATA_DIR`, point `--target` there too. `--url` is the site origin as the PC reaches it. For `DISPLAY_NAME` or Umami settings, copy `deploy/.env.example` to `deploy/.env` and edit before `./deploy.sh`; keep `SITE_URL=http://localhost:8805`.

The installer writes the plugin to `~/.config/opencode/local-plugins/usage-live`, or to `usage-live-v2` in the same folder when that install already exists or is enabled in OpenCode's config. It keeps the active folder on updates, saves the URL and target in its `settings.json`, enables the plugin in OpenCode's config, and publishes once if `~/.local/share/opencode/opencode.db` exists. Without OpenCode history it skips that publish, and the site shows an empty account until there is data.

## Host on a VPS with your own domain

```sh
git clone https://github.com/abran-labs/opencode-usage ~/opencode-usage
cd ~/opencode-usage
cp deploy/.env.example deploy/.env   # edit before deploying
./deploy.sh
```

`deploy/.env`:

- `SITE_URL` — final public origin, e.g. `https://usage.example.com`; set it before deploying, as it is baked into the page, share links and link previews.
- `DISPLAY_NAME` — shown as `<Name>'s AI usage`; empty for `AI usage`.
- `UMAMI_URL`, `UMAMI_WEBSITE_ID` — optional analytics; off unless both are set.
- `DATA_DIR` — host directory holding `usage.json`, mounted read-only at `/data`; relative to `deploy/`, default `../data` (`~/opencode-usage/data`).

`./deploy.sh` builds the image, creates `DATA_DIR` if missing, checks it is writable, starts Compose, and curls `http://127.0.0.1:8805/` expecting `200`. Defaults work without `deploy/.env`.

### Reverse proxy (only with the user's confirmation)

Point the user's domain at the server and proxy it to the loopback port (Caddy example; keep `SITE_URL` identical):

```caddyfile
usage.example.com {
    reverse_proxy 127.0.0.1:8805
}
```

Serve the app at the origin root and forward `/usage.json` and `/card/*.png` unchanged.

### Plugin on the PC

Run this on the PC that runs OpenCode, even when the dashboard is on the VPS, using the user's real SSH login and site origin:

```sh
git clone https://github.com/abran-labs/opencode-usage ~/opencode-usage
cd ~/opencode-usage
TARGET_PATH="$(ssh user@server 'printf %s "$HOME/opencode-usage/data/usage.json"')"
bash plugin/install.sh --url https://usage.example.com --target "user@server:$TARGET_PATH"
```

`$TARGET_PATH` is the server's path to the same `DATA_DIR/usage.json`; if the server changes `DATA_DIR`, use that directory plus `/usage.json`. Remote targets use key-based SSH only (`BatchMode=yes`): no password prompts. If `TARGET_PATH` is empty or SSH fails, stop and fix SSH access rather than adding passwords to commands.

## `/stats`

`/stats` (shown as "Show usage stats") displays the last 30 days in OpenCode Desktop or the TUI without sending a model request. `/stats-range <range>` changes the range: `1 day`, `7 days`, `30 days`, `5 years`, `all time`; aliases `1d`, `7d`, `30d`, `5y`, `all`. `/stats` takes no range, and `/stats 7d` may go through as a model prompt; use `/stats-range 7d`. `5 years` is published once there is that much history; unknown ranges show the accepted list.

In OpenCode Desktop the image appears inline under the latest assistant reply, or above the composer when there is no assistant reply; a repeated call in the same turn replaces it, and it is local display of current site data, not added to the transcript. In the TUI it appears inline above the composer and is cleared by Esc or the next turn; on the home screen it opens a dialog instead. Terminals that cannot display images show a text fallback with the link.

The Desktop GUI plugin is experimental: OpenCode asks the user to enable it and allow network access, and asks again whenever the plugin files change (approval is tied to their SHA-256, so every update). Ask the user to approve these prompts.

## Checks

Run these after setup and after changes; do not install or deploy anything extra.

Dashboard on the server (or the local machine):

```sh
curl -fsS -o /dev/null -w 'dashboard: %{http_code}\n' http://127.0.0.1:8805/
curl -fsS http://127.0.0.1:8805/usage.json
curl -sS -o /dev/null -w 'card: %{http_code}\n' http://127.0.0.1:8805/card/30-days.png
```

- `dashboard` must be `200`.
- `/usage.json` must be `200` with `"ranges"`. Before the first publish, or when `usage.json` is missing or invalid, it is `{"ranges":[]}`, so the page and `/stats` show an empty account, not an error. After a publish with OpenCode history it has `1 day`, `7 days`, `30 days`, `All time`, plus `5 years` with five years of history.
- `card` is `200` only once a range exists; `404` before the first publish is expected. Slugs: `1-day`, `7-days`, `30-days`, `5-years`, `all-time`.

Plugin on the PC:

```sh
PLUGIN_DIR="$HOME/.config/opencode/local-plugins/usage-live"   # or usage-live-v2 when active
python3 "$PLUGIN_DIR/publish.py" --print   # payload only
python3 "$PLUGIN_DIR/publish.py" --force   # publish once now
```

- `--print` prints only the aggregate payload and publishes nothing, though it may refresh its local cache in `~/.cache/opencode-usage`. `--force` publishes even when the target looks unchanged.
- Confirm the target is recent: locally `ls -l "$HOME/opencode-usage/data/usage.json"`; remotely `ssh user@server "ls -l $TARGET_PATH"` (the actual `DATA_DIR/usage.json` path). Then recheck `/usage.json`.
- Confirm `$PLUGIN_DIR/` holds `settings.json`, `publish.py`, `index.js`, `stats.js` and `gui/`, and that the same path is in `"plugins"` in `~/.config/opencode/opencode.json(c)`.
- Publish failures are logged to `~/.cache/opencode-usage/last-error.log`; counts match `opencode stats`.
- Use `/reload` in OpenCode (changes also apply live), then confirm `/stats` and `/stats-range 7d` in the TUI or Desktop show the stats image; if `/stats` is still missing after `/reload`, see Update.

## Update

```sh
cd ~/opencode-usage && git pull && ./deploy.sh            # server, in its repo clone
cd ~/opencode-usage && git pull && bash plugin/install.sh # PC, in its repo clone
```

Omit `--url` and `--target` to reuse the saved URL and target; the installer updates the active plugin folder (`usage-live-v2` when that install is already active), replaces the installed files including `gui/`, and keeps `settings.json`. A server deploy does not update the plugin, and a plugin update does not need a server deploy. After updating the plugin, use `/reload`; Desktop asks to approve the changed plugin files again.

OpenCode V2's shared service can cache older plugin exports when upgrading from a server-only version that did not have `/stats`; the `usage-live-v2` folder avoids using a stale cached package on update. Only if `/stats` is still missing after `/reload`, schedule `opencode service restart` at a safe time with the user's explicit consent (`opencode service status` checks it). Do not restart the shared service automatically or as part of setup.

## Uninstall

There is no uninstall flag. Remove the active plugin path (normally `~/.config/opencode/local-plugins/usage-live`, or `usage-live-v2` if that is the active install) from `"plugins"` in `~/.config/opencode/opencode.json(c)`, and stop the site:

```sh
rm -rf ~/.config/opencode/local-plugins/usage-live   # or usage-live-v2 when active
cd ~/opencode-usage/deploy && docker compose down
```

`usage.json` and OpenCode's database (`~/.local/share/opencode/opencode.db`) are kept; ask the user before removing `~/.cache/opencode-usage`, the server data directory, or any reverse-proxy route or tunnel.

## Privacy

The plugin reads OpenCode's local database read-only and writes only `usage.json`: up to 10 merged model names and aggregate totals (tokens, sessions, requests) per range; prompts, projects, providers, session titles and per-session rows stay on the PC. `publish.py --print` prints the exact payload without publishing. The dashboard is public once exposed and serves the same payload at `/usage.json`; do not add anything more. Umami analytics stays off unless both `UMAMI_URL` and `UMAMI_WEBSITE_ID` are set.
