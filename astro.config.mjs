import react from "@astrojs/react";
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://usage.example.com",
  trailingSlash: "always",
  integrations: [react()],
  // `bun run dev` shows the live numbers.
  vite: { server: { proxy: { "/usage.json": { target: "https://usage.example.com", changeOrigin: true } } } },
});
