import { useMemo } from "react";

import { MarketingNav } from "@/components/marketing/marketing-nav";
import { RANGES } from "@/lib/ranges";
import { useUsage } from "@/lib/usage";
import { cn } from "@/lib/utils";

/** The site nav, with "5 years" hidden until there is that much history. */
export function RangeNav({ pathname }: { pathname: string }) {
  const hasYears = useUsage()?.some((range) => range.label === "5 years") ?? false;
  const navLinks = useMemo(() => RANGES.filter((range) => range.label !== "5 years" || hasYears), [hasYears]);
  return (
    // Five ranges only fit a phone with tighter spacing.
    <div className={cn("whitespace-nowrap", hasYears && "max-md:[&_a]:px-0 max-md:[&_a]:text-[10px] max-md:[&_a]:tracking-[0.06em] max-md:[&_nav>div]:gap-2")}>
      <MarketingNav navLinks={navLinks} pathname={pathname} />
    </div>
  );
}
