import react from "@astrojs/react";
import { defineConfig } from "astro/config";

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
  site: "https://usage.example.com",
  trailingSlash: "always",
  integrations: [react()],
  adapter: bunServer,
  vite: {
    // The runtime image has no node_modules for the site, so bundle everything.
    ssr: { noExternal: true },
    // `bun run dev` shows the live numbers.
    server: { proxy: { "/usage.json": { target: "https://usage.example.com", changeOrigin: true } } },
  },
});
