/** VIS, Agent condition: the coloured exhaustion and current health values; the scales are in condition-scale.ts. */
import type { ReactNode } from 'react';
import { exhaustionTone, healthColor, type ExhaustionLevels } from './condition-scale.ts';
import { groupDigits, wholeText } from './format.ts';

export { exhaustionLevels, exhaustionTone, healthColor, type ExhaustionLevels } from './condition-scale.ts';

/** VIS, Agent condition: the warning-triangle icon, also used under SITP, Mission site urgency. */
export function WarningTriangle() {
  return (
    <svg className="warn-triangle" width="12" height="12" viewBox="0 0 16 16" role="img" aria-label="Warning">
      <path
        d="M8 1.5 15 14.5H1z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M8 6v4.2M8 12v.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** An Agent's exhaustion, coloured under VIS, Agent condition; `children` where it reads otherwise than as a whole number. */
export function Exhaustion(props: { value: number; levels: ExhaustionLevels; children?: ReactNode }) {
  const { tone, triangle } = exhaustionTone(props.value, props.levels);
  return (
    <span className={`condition figure ${tone}`}>
      {triangle ? <WarningTriangle /> : null}
      {props.children ?? groupDigits(props.value)}
    </span>
  );
}

/**
 * The Health an Agent has left against their Health, both in hundredths, coloured under VIS, Agent condition from the
 * exact share and rounded down under GUI, Decimal quantities shown, e.g. "29/36" for 29.40 of 36.42.
 */
export function Health(props: { leftHundredths: number; mostHundredths: number }) {
  return (
    <span
      className="condition figure"
      style={{ color: healthColor(props.leftHundredths, props.mostHundredths) }}
    >
      {wholeText(props.leftHundredths)}/{wholeText(props.mostHundredths)}
    </span>
  );
}
