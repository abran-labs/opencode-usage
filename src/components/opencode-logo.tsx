import { OPENCODE_LOGO } from "@/lib/opencode-logo";

/** Heights that divide 42 keep its pixels crisp. */
export function OpenCodeLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 234 42" className={className} aria-hidden="true">
      {OPENCODE_LOGO.map((path) => <path key={path.d} {...path} />)}
    </svg>
  );
}
