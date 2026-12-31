# OpenCode Usage

A self-hosted page showing one person's live OpenCode usage, with an OpenCode V2 plugin that publishes totals from
OpenCode's database and an image-only `/stats` command for OpenCode Desktop and the TUI. MIT licensed; public repo at
https://github.com/abran-labs/opencode-usage.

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
- `card.ts` draws the share images (`/card/30-days.png` and the other ranges), used by "Copy image", link previews and
  `/stats`. It redraws the on-screen chart and background by hand: change it whenever the page's look changes.
- A missing or invalid usage.json renders an empty account, not an error.

## Plugin (`plugin/`)

Runs on the user's machine beside OpenCode V2, not on the site host. Needs Bash and python3 on that machine.

- `package.json`: the installed plugin's manifest. Exports: `.` (`index.js`), `./tui` (`stats.js`) and `./gui-experimental`
  (`gui/plugin.toml`).
- `index.js`: OpenCode plugin. Publishes about 5s after a request finishes, and every 10 minutes when idle.
- `publish.py`: counts usage from OpenCode's database (`~/.local/share/opencode/opencode.db`), merges model names
  (`display_name`) and writes usage.json to the target saved in `settings.json`: an absolute local path, or
  `user@host:/absolute/path` over key-based SSH (`BatchMode=yes`). `--print` shows the payload without publishing;
  `--force` publishes a payload that looks unchanged. Counts match `opencode stats`.
- `install.sh --url URL --target TARGET`: needs python3. Copies `package.json`, `publish.py`, `index.js`, `stats.js` and
  `gui/` to `~/.config/opencode/local-plugins/usage-live`, or to `usage-live-v2` when that folder exists or is listed in
  the OpenCode config (avoids a stale Bun package cache on V2); it keeps the active folder on updates and reads its
  `settings.json` (falling back to `usage-live/settings.json` when `usage-live-v2` has none). Writes `settings.json` and
  `gui/site.json` beside the plugin, enables it in the OpenCode config (preserving JSONC, no duplicate entry) and
  publishes once if the database exists. On update, omit both options to reuse the saved URL and target; each update
  replaces the installed `gui/` folder.
- `stats.js`: the TUI part, `/stats` (30 days) and `/stats-range <range>`, both titled and described "Show usage
  stats". In a session it shows the stats image inline above the composer, cleared by Esc or the next turn; on home or
  when the client cannot show images it falls back to an image or text dialog.
- `gui/`: the Desktop part, `/stats` (30 days) and `/stats-range <range>`, both titled and described "Show usage
  stats", using the experimental GUI plugin API (`plugin.toml` `contract = "1.22"`, `capabilities = ["network"]`,
  `entry = "init.js"`, CommonJS with `@opencode/plugin` + `@opencode/ui`). It reads `gui/site.json` for the site URL.
  The image shows inline under the latest assistant reply, or above the composer when there is none; repeated calls in
  the same turn replace it, and it is local display of current site data, not part of the transcript. Desktop asks the
  user to enable the plugin and allow network before first run, and again after any file changes (approval is tied to
  the files' SHA-256).
- `/stats` and `/stats-range` send no model request. `/stats 7d` may go through as a model prompt; use
  `/stats-range 7d`. Ranges: `1 day`, `7 days`, `30 days`, `5 years`, `all time`.
- Errors: `~/.cache/opencode-usage/last-error.log` on the user's machine. There is no uninstall flag: remove the config
  entry and plugin folder, or stop Compose on the server; `usage.json` and OpenCode's database stay.

## Deploy

- `./deploy.sh` builds the image and restarts the site with `deploy/docker-compose.yml`. Settings and `DATA_DIR` (default
  `../data`) come from `deploy/.env`, copied from `deploy/.env.example`; defaults work without one. The plugin writes
  usage.json into `DATA_DIR`, mounted read-only at `/data` in the container. The container binds `127.0.0.1:8805` only.
- The site renders without usage data and fills in after the first publish.
- Plugin changes need `plugin/install.sh`, not a deploy.

## Icon

`brand/glyph.svg` is the source for `public/favicon.png` and `public/icon.png` (512px), rendered with accent `#ed6aff`,
tint 0.3, corner radius 10.
