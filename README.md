![OpenCode Usage banner showing a three-bar usage chart beside the product name](.github/assets/opencode-usage-banner.svg)

# OpenCode Usage

**Your OpenCode usage, self-hosted.**

Live demo: https://usage.abran.dev

Needs OpenCode V2, Bash and python3 on the PC, and Docker Compose on the server. When the site and PC are separate machines, clone this repo on each.

## Run it locally

```sh
git clone https://github.com/abran-labs/opencode-usage
cd opencode-usage
./deploy.sh                                                     # serves http://localhost:8805
bash plugin/install.sh --url http://localhost:8805 --target "$PWD/data/usage.json"
```

## Host it on a VPS

```sh
git clone https://github.com/abran-labs/opencode-usage && cd opencode-usage
cp deploy/.env.example deploy/.env    # edit SITE_URL, DISPLAY_NAME, DATA_DIR
./deploy.sh
```

The site listens on `127.0.0.1:8805` only; put your reverse proxy or tunnel in front.

## Plugin on your PC

Clone the repo on the PC when the site runs elsewhere, then run the installer from that clone:

```sh
git clone https://github.com/abran-labs/opencode-usage
bash opencode-usage/plugin/install.sh --url https://usage.example.com --target user@host:/absolute/path/to/data/usage.json
```

The installer adds the plugin to OpenCode, saves the URL and target, and publishes once when OpenCode history exists. Remote targets use key-based SSH (`BatchMode=yes`), so `ssh user@host` must work without a password and that user must be able to write the data directory.

## `/usage-stats`

`/usage-stats [range]` in OpenCode Desktop or the TUI shows the stats image, totals and site link, with no model request. Ranges: `1 day`, `7 days`, `30 days` (default), `all time` (or `1d`, `7d`, `30d`, `5y`, `all`); `5 years` appears on the site once there is that much history.

On Desktop the GUI plugin is experimental: OpenCode asks you to enable it and allow its network permission first, and asks again after an update changes its files. TUI terminals without image support fall back to a text dialog.

## Update

```sh
git pull && ./deploy.sh               # server, in the repo
git pull && bash plugin/install.sh    # PC, in its repo clone; reuses the saved URL and target
```

## Disable or uninstall

Delete the plugin path from `"plugins"` in `~/.config/opencode/opencode.json(c)` and remove its files; stop the site with `docker compose down` in `deploy/`. `usage.json` and OpenCode's own database are kept.

```sh
rm -rf ~/.config/opencode/local-plugins/usage-live
cd deploy && docker compose down
```

## Privacy

Only merged model names and usage totals (tokens, sessions, requests) leave your PC, in the `usage.json` written to your target; no prompts, projects, providers or session titles. `python3 plugin/publish.py --print` shows the payload.
