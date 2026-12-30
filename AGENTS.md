# Usage

A public page showing one person's live AI usage, across every provider they use, at https://usage.example.com.

## Rules

- The page is about the user's usage, not about OpenCode: keep OpenCode to the small "Used with" + logo credit.
- Never hardcode a person's name: the page itself has no visible heading.
- The page is public: usage.json must hold only model names and totals, never projects, titles or providers.
- Refreshing must not flicker, and switching ranges must feel instant and never change the URL or tab title.
- The plugin must stay very light: it runs inside OpenCode all day.

## Site (`src/`)

- Nav, footer, stars, layout and theme follow the shared site conventions.
- `components/usage-panel.tsx` + `styles/usage-panel.css`: the chart. Square, no background fill, centered, OpenCode-style bars.
- `components/range-nav.tsx`: range tabs. "5 years" appears by itself once there is that much history.
- The three totals roll with NumberFlow (`rolling-number.tsx`); model names and the copy button morph with Torph.
  Per-model tokens and percentages change instantly: animating them made switching slow.
- `components/marketing/stars-background*`: seeded and on wall-clock time, so a refresh shows the same sky.

## Server (`server/`)

- `server.ts` (Bun) renders the page per request through the Astro adapter in `astro.config.mjs` (entry `src/app.ts`), with
  current numbers and the range from the `range` cookie. It also serves usage.json, share images and link-preview tags.
- `card.ts` draws the share image (`/card/30-days.png`), used by "Copy image" and link previews. It redraws the on-screen
  chart and background by hand: change it whenever the page's look changes.

## Plugin (`plugin/`)

Runs on the user's PC, not on this host. Covers what runs through OpenCode there.

- `index.js`: OpenCode plugin. Publishes about 5s after a request finishes, and every 10 minutes when idle.
- `publish.py`: counts usage from OpenCode's database, merges model names (`display_name`) and uploads usage.json over SSH.
  `--print` shows the payload without uploading. Counts match `opencode stats`.
- Install or update on the PC: `plugin/install.sh`. It copies the plugin to
  `~/.config/opencode/local-plugins/usage-live`, so OpenCode never depends on the repository checkout. Edit it here, then rerun.
- Errors: `~/.cache/opencode-usage/last-error.log` on the PC.

## Icon

`brand/glyph.svg` is the source for `public/favicon.png` and `public/icon.png` (512px). Render with accent `#ed6aff`, tint 0.3, corner radius 10.

## Deploy

`./deploy.sh` on the VPS rebuilds the image and restarts the site. Plugin changes need `install.sh`, not a deploy.
