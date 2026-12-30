import NumberFlow from "@number-flow/react";

import { compactParts } from "@/lib/compact";

const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const MOVE = { duration: 350, easing: EASE };
const FADE = { duration: 200, easing: "ease-out" };

type Props = { value: number; digits?: number; suffix?: string };

/** A number whose digits roll to their new value. */
export function RollingNumber({ value, digits = 0, suffix }: Props) {
  return (
    <NumberFlow
      value={value}
      suffix={suffix}
      locales="en-US"
      format={{ minimumFractionDigits: digits, maximumFractionDigits: digits }}
      transformTiming={MOVE}
      spinTiming={MOVE}
      opacityTiming={FADE}
    />
  );
}

export function RollingTokens({ value: tokens }: { value: number }) {
  const { value, digits, unit } = compactParts(tokens);
  return <RollingNumber value={value} digits={digits} suffix={unit} />;
}
