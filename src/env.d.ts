declare namespace App {
  interface Locals {
    /** Set by server/server.ts; missing in `astro dev`, where the page fetches it instead. */
    usage?: import("./lib/usage").UsageRange[];
    /** Set by server/server.ts; defaults to the environment in `astro dev`. */
    config?: import("./lib/config").SiteConfig;
  }
}
