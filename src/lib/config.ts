export const DEFAULT_SITE_URL = "http://localhost:8805";

export const SOCIAL_IDS = ["github", "x", "youtube", "roblox", "discord"] as const;

export type SocialId = (typeof SOCIAL_IDS)[number];

export type SocialLink = {
  id: SocialId;
  href: string;
};

export type UmamiConfig = {
  url: string;
  websiteId: string;
};

export type SiteConfig = {
  siteUrl: string;
  siteHost: string;
  siteDomain: string;
  displayName: string;
  siteTitle: string;
  socials: SocialLink[];
  umami: UmamiConfig | null;
};

const runtimeEnv = (): Record<string, unknown> =>
  (globalThis as unknown as { process?: { env?: Record<string, unknown> } }).process?.env ?? {};

const read = (env: Record<string, unknown>, key: string) => {
  const value = env[key];
  return typeof value === "string" ? value.trim() : "";
};

const parseUrl = (value: string) => {
  try {
    return new URL(value);
  } catch {
    return undefined;
  }
};

/** Site-wide settings from the environment. Defaults are generic; analytics stays off unless both values are set. */
export function resolveConfig(env: Record<string, unknown> = runtimeEnv()): SiteConfig {
  const siteUrl = (read(env, "SITE_URL") || DEFAULT_SITE_URL).replace(/\/+$/, "");
  const url = parseUrl(siteUrl);
  const displayName = read(env, "DISPLAY_NAME");
  const umamiUrl = read(env, "UMAMI_URL").replace(/\/+$/, "");
  const umamiWebsiteId = read(env, "UMAMI_WEBSITE_ID");
  // Optional public profile links: SOCIAL_<ID>_URL, each hidden when empty or not an http(s) URL.
  const socials = SOCIAL_IDS.flatMap((id): SocialLink[] => {
    const href = read(env, `SOCIAL_${id.toUpperCase()}_URL`);
    const parsed = parseUrl(href);
    return parsed && (parsed.protocol === "https:" || parsed.protocol === "http:") ? [{ id, href }] : [];
  });
  return {
    siteUrl,
    siteHost: url?.host ?? siteUrl,
    siteDomain: url?.hostname ?? "",
    displayName,
    siteTitle: displayName ? `${displayName}'s AI usage` : "AI usage",
    socials,
    umami: umamiUrl && umamiWebsiteId ? { url: umamiUrl, websiteId: umamiWebsiteId } : null,
  };
}
