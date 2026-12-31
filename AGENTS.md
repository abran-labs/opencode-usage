# OpenCode Usage

A self-hosted page showing one person's live OpenCode usage, with an OpenCode V2 plugin that publishes totals from
OpenCode's database. MIT licensed; public repo at https://github.com/abran-labs/opencode-usage.

## Rules

- The page is about the user's usage, not about OpenCode: keep OpenCode to the small "Used with" + logo credit.
- Never hardcode a person's name: `DISPLAY_NAME` sets the title (`<Name>'s AI usage`, or "AI usage" when empty). The page itself has no visible heading.
- The page is public: usage.json must hold only model names and totals, never projects, prompts, session titles or providers.
- Refreshing must not flicker, and switching ranges must feel instant and never change the URL or tab title.
- The plugin must stay very light: it runs inside OpenCode all day.
- Keep `THIRD_PARTY.md` and `THIRD_PARTY/` accurate when adding fonts, copied assets or dependencies; keep `LICENSE` and the notices in the container image.

## Site (`src/`)

- Shared AbranLabs dark theme tokens and site conventions, as in ReBlox, Link Start Express and Lilt.
- `components/usage-panel.tsx` + `styles/usage-panel.css`: the chart. Square, no background fill, centered, OpenCode-style bars.
- `components/range-nav.tsx`: range tabs. "5 years" appears by itself once there is that much history.
- The three totals roll with NumberFlow (`rolling-number.tsx`); model names and the copy button morph with Torph.
  Per-model tokens and percentages change instantly: animating them made switching slow.
- `components/marketing/stars-background*`: seeded and on wall-clock time, so a refresh shows the same sky.
- `lib/config.ts` reads `SITE_URL` (default `http://localhost:8805`), `DISPLAY_NAME`, and `UMAMI_URL` + `UMAMI_WEBSITE_ID`
  (analytics stays off unless both are set).

## Server (`server/`)

- `server.ts` (Bun) renders the page per request through the Astro adapter in `astro.config.mjs` (entry `src/app.ts`), with
  current numbers and the range from the `range` cookie. It also serves usage.json, share images and link-preview tags.
- `card.ts` draws the share images (`/card/30-days.png` and the other ranges), used by "Copy image" and link previews.
  It redraws the on-screen chart and background by hand: change it whenever the page's look changes.
- A missing or invalid usage.json renders an empty account, not an error.

## Plugin (`plugin/`)

Runs on the machine that runs OpenCode V2, beside it; that is a different machine than the dashboard host only
when the site runs on a server. Needs Bash and python3 on that machine.

- `package.json`: the installed plugin's manifest. Exports: `.` (`index.js`).
- `index.js`: OpenCode plugin. Publishes about 5s after a request finishes, and every 10 minutes when idle.
- `publish.py`: counts usage from OpenCode's database (`~/.local/share/opencode/opencode.db`), merges model names
  (`display_name`) and writes usage.json to the target saved in `settings.json`: an absolute local path, or
  `user@host:/absolute/path` over key-based SSH (`BatchMode=yes`). `--print` shows the payload without publishing;
  `--force` publishes a payload that looks unchanged. Counts match `opencode stats`.
- `install.sh --target TARGET`: needs python3. Copies `package.json`, `publish.py` and `index.js` to
  `~/.config/opencode/local-plugins/usage-live`, or to `usage-live-v2` when that folder exists or is listed in the
  OpenCode config (avoids a stale Bun package cache on V2); it keeps the active folder on updates and reads its
  `settings.json` (falling back to `usage-live/settings.json` when `usage-live-v2` has none). Writes `settings.json`
  beside the plugin, enables it in the OpenCode config (preserving JSONC, no duplicate entry) and publishes once if the
  database exists. Only `--target` is required for a new install; `--url` is optional and existing saved URLs still
  work. On update, omit `--target` to reuse the saved target.
- Publish ranges: `1 day`, `7 days`, `30 days`, `5 years`, `all time`. `5 years` appears once there is that much
  history.
- Errors: `~/.cache/opencode-usage/last-error.log` on the user's machine. There is no uninstall flag: remove the config
  entry and plugin folder, or stop Compose on the server; `usage.json` and OpenCode's database stay.

## Deploy

- `bash setup.sh` is the local entrypoint: starts the loopback Compose service and installs the plugin targeting
  `<repo>/data/usage.json`. It refuses another stack, a non-local `SITE_URL`, a different `DATA_DIR` or a plugin
  target pointing elsewhere. When OpenCode and the dashboard are on the same machine the plugin writes that local
  path directly, with no SSH.
- `./deploy.sh` builds the image and restarts the site with `deploy/docker-compose.yml`. Settings and `DATA_DIR` (default
  `../data`) come from `deploy/.env`, copied from `deploy/.env.example`; defaults work without one. The plugin writes
  usage.json into `DATA_DIR`, mounted read-only at `/data` in the container. The container binds `127.0.0.1:8805` only.
- The site renders without usage data and fills in after the first publish.
- Plugin changes need `plugin/install.sh`, not a deploy.

## Icon

`brand/glyph.svg` is the source for `public/favicon.png` and `public/icon.png` (512px), rendered with accent `#ed6aff`,
tint 0.3, corner radius 10.
