import react from "@astrojs/react";
import { defineConfig } from "astro/config";

const siteUrl = (process.env.SITE_URL?.trim() || "http://localhost:8805").replace(/\/+$/, "");

/** Builds the page renderer that server/server.ts imports. */
const bunServer = {
  name: "usage-server",
  hooks: {
    "astro:config:done": ({ setAdapter }) =>
      setAdapter({
        name: "usage-server",
        entrypointResolution: "auto",
        serverEntrypoint: new URL("./src/app.ts", import.meta.url),
        supportedAstroFeatures: { staticOutput: "stable", hybridOutput: "stable", serverOutput: "stable" },
      }),
  },
};

export default defineConfig({
  site: siteUrl,
  trailingSlash: "always",
  integrations: [react()],
  adapter: bunServer,
  vite: {
    // The runtime image has no node_modules for the site, so bundle everything.
    ssr: { noExternal: true },
    // `bun run dev` shows the live numbers from the configured site.
    server: { proxy: { "/usage.json": { target: siteUrl, changeOrigin: true } } },
  },
});
