export type MarketingFooterNavLink = {
  label: string;
  href: string;
  native?: boolean;
};

type MarketingFooterProps = {
  navLinks: readonly MarketingFooterNavLink[];
};

const REPO_URL = "https://github.com/abran-labs/opencode-usage";

const footerLinkClass =
  "text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground transition-colors duration-150 hover:text-foreground";

export function MarketingFooter({ navLinks }: MarketingFooterProps) {
  return (
    <footer className="relative z-[1] px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto h-px w-full max-w-[1120px] bg-[linear-gradient(90deg,transparent,color-mix(in_srgb,hsl(var(--muted))_78%,transparent),transparent)]" />
      <div className="mx-auto grid w-full max-w-[1120px] grid-cols-[minmax(0,1fr)_auto] items-end gap-x-2 gap-y-4 pt-7 sm:gap-x-6">
        <div className="grid gap-1.5 text-sm text-muted-foreground">
          <p>© 2026 AbranLabs</p>
          <p>
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="transition-colors duration-150 hover:text-foreground"
            >
              MIT licensed · Source on GitHub
            </a>
          </p>
        </div>

        {navLinks.length > 0 ? (
          <div className="grid justify-items-end gap-3 sm:gap-4">
            <nav className="flex flex-wrap items-center justify-end gap-3 sm:gap-4" aria-label="Footer">
              {navLinks.map((link) => (
                <a key={link.href} href={link.href} className={footerLinkClass}>
                  {link.label}
                </a>
              ))}
            </nav>
          </div>
        ) : null}
      </div>
    </footer>
  );
}
