# Third-party notices

The project code is MIT licensed (see `LICENSE`). These third-party works are
included or redistributed by this repository or its container image:

## Inter

- Files: `src/assets/fonts/inter-latin-BsVPJDxa.woff2`, `src/assets/fonts/inter-rest-iSi_SaK4.woff2`, `server/fonts/Inter-Regular.ttf`, `server/fonts/Inter-Medium.ttf`
- Source: https://github.com/rsms/inter
- Copyright 2016 The Inter Project Authors
- License: SIL Open Font License 1.1 — `THIRD_PARTY/inter-OFL-1.1.txt`

## JetBrains Mono

- Files: `src/assets/fonts/jetbrains-mono-latin.woff2`, `server/fonts/JetBrainsMono-Regular.ttf`, `server/fonts/JetBrainsMono-Medium.ttf`
- Source: https://github.com/JetBrains/JetBrainsMono
- Copyright 2020 The JetBrains Mono Project Authors
- License: SIL Open Font License 1.1 — `THIRD_PARTY/jetbrains-mono-OFL-1.1.txt`

## OpenCode wordmark

- File: `src/lib/opencode-logo.ts` (path data from `packages/ui` in https://github.com/anomalyco/opencode)
- Copyright (c) 2025 opencode
- License: MIT — `THIRD_PARTY/opencode-MIT.txt`

## resvg-js

- Used by: `server/card.ts` via the `@resvg/resvg-js` dependency (installed by Bun; the native binding is in the container image)
- Source: https://github.com/thx/resvg-js
- License: Mozilla Public License 2.0 — `THIRD_PARTY/resvg-js-MPL-2.0.txt`

## Other dependencies

Frontend dependencies from the root `bun.lock` are installed only in the site
build stage; the runtime container image holds the built site (`dist`) and the
server dependencies installed from `server/bun.lock`. These JavaScript and
native packages are distributed under their own licenses (MIT, ISC, Apache-2.0,
MPL-2.0 and others); each package keeps its license file in `node_modules` and
its metadata in its lockfile.
