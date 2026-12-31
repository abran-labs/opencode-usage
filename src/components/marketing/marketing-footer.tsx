import { IconBrandDiscord, IconBrandGithub, IconBrandYoutube } from "@tabler/icons-react";

import type { SocialLink } from "@/lib/config";

export type MarketingFooterNavLink = {
  label: string;
  href: string;
  native?: boolean;
};

type MarketingFooterProps = {
  navLinks: readonly MarketingFooterNavLink[];
  socials?: readonly SocialLink[];
};

const LICENSE_URL = "https://github.com/abran-labs/opencode-usage/blob/main/LICENSE";

const footerLinkClass =
  "text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground transition-colors duration-150 hover:text-foreground";

const socialLinkClass =
  "inline-flex items-center justify-center p-0.5 text-muted-foreground transition-colors duration-150 hover:text-foreground [&_svg]:h-[1.3rem] [&_svg]:w-[1.3rem]";

const SOCIAL_LABELS = {
  github: "GitHub",
  x: "X",
  youtube: "YouTube",
  roblox: "Roblox",
  discord: "Discord",
} as const;

const XIcon = ({ className }: { className?: string }) => (
  <svg
    role="img"
    aria-label="X"
    viewBox="0 0 24 24"
    fill="currentColor"
    className={className}
    xmlns="http://www.w3.org/2000/svg"
  >
    <path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z" />
  </svg>
);

export function MarketingFooter({ navLinks, socials = [] }: MarketingFooterProps) {
  const hasRightColumn = navLinks.length > 0 || socials.length > 0;
  return (
    <footer className="relative z-[1] px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto h-px w-full max-w-[1120px] bg-[linear-gradient(90deg,transparent,color-mix(in_srgb,hsl(var(--muted))_78%,transparent),transparent)]" />
      <div className="mx-auto grid w-full max-w-[1120px] grid-cols-[minmax(0,1fr)_auto] items-end gap-x-2 gap-y-4 pt-7 sm:gap-x-6">
        <div className="grid gap-2 text-sm font-normal text-muted-foreground">
          <p>© 2026 Abran Labs</p>
          <p>
            <a
              href={LICENSE_URL}
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-4 transition-colors duration-150 hover:text-foreground"
            >
              MIT licensed
            </a>
          </p>
        </div>

        {hasRightColumn ? (
          <div className="grid justify-items-end gap-3 sm:gap-4">
            {navLinks.length > 0 ? (
              <nav className="flex flex-wrap items-center justify-end gap-3 sm:gap-4" aria-label="Footer">
                {navLinks.map((link) => (
                  <a key={link.href} href={link.href} className={footerLinkClass}>
                    {link.label}
                  </a>
                ))}
              </nav>
            ) : null}

            {socials.length > 0 ? (
              <div className="flex items-center justify-end gap-1 sm:gap-2">
                {socials.map((link) => (
                  <a
                    key={link.id}
                    href={link.href}
                    target="_blank"
                    rel="noreferrer"
                    className={socialLinkClass}
                    aria-label={SOCIAL_LABELS[link.id]}
                  >
                    {link.id === "github" ? <IconBrandGithub className="h-5 w-5" stroke={1.8} /> : null}
                    {link.id === "x" ? <XIcon className="h-4 w-4" /> : null}
                    {link.id === "youtube" ? <IconBrandYoutube className="h-5 w-5" stroke={1.8} /> : null}
                    {link.id === "roblox" ? (
                      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <rect
                          x="4"
                          y="4"
                          width="16"
                          height="16"
                          transform="rotate(15 12 12)"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinejoin="round"
                        />
                        <rect
                          x="9.75"
                          y="9.75"
                          width="4"
                          height="4"
                          transform="rotate(15 12 12)"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinejoin="round"
                        />
                      </svg>
                    ) : null}
                    {link.id === "discord" ? (
                      <IconBrandDiscord className="h-[1.35rem] w-[1.35rem]" stroke={1.8} />
                    ) : null}
                  </a>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </footer>
  );
}
