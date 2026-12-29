/**
 * ODDS, How the odds are told: the odds of a team as a label, a number, and a bar. The number is rounded, and the bar is
 * not, so that it moves with every change of the team. Its end is blurred by as much as the odds are usually off.
 */
import type { CSSProperties } from 'react';
import { toldOdds } from './told.ts';

/** ODDS, How exact the odds are: by so many points. */
const USUALLY_OFF = 5;

const ODDS_TOOLTIP = `An estimate from our war games. The true chance is usually within ${USUALLY_OFF} points of it.`;

/** A bar that is full up to `least` percent and fades until `most` percent. */
export function OddsBar({ tone, least, most }: { tone: string; least: number; most: number }) {
  return (
    <span
      className={`odds-bar ${tone}`}
      aria-hidden="true"
      style={{ '--least': `${Math.max(0, least)}%`, '--most': `${Math.min(100, most)}%` } as CSSProperties}
    />
  );
}

export function OddsTold({
  odds,
  testId = 'odds',
  unknown,
}: {
  /** From 0 to 1; null where there are none. */
  odds: number | null;
  testId?: string;
  /** Why there are none, for the tooltip. */
  unknown?: string;
}) {
  if (odds === null) {
    return (
      <span className="odds" data-testid={testId} title={unknown}>
        <span className="odds-text muted">–</span>
        <OddsBar tone="" least={0} most={0} />
      </span>
    );
  }
  const { label, number, tone } = toldOdds(odds);
  return (
    <span className="odds" data-testid={testId} title={ODDS_TOOLTIP}>
      <span className="odds-text">
        <span className={tone}>{label}</span>, {number}
      </span>
      <OddsBar tone={tone} least={100 * odds - USUALLY_OFF} most={100 * odds + USUALLY_OFF} />
    </span>
  );
}
