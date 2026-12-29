/**
 * QCOMBAT, How they are told: the Odds of a Mission as a label, a number, and a bar. The end of the bar is blurred from the
 * least to the most that the real odds may be, because the number is an estimate; the tooltip says it in figures.
 */
import type { CSSProperties } from 'react';
import { ODDS_COMBATS } from '../../engine/index.ts';
import { groupDigits } from '../format.ts';
import type { OddsKnown } from './odds-fights.ts';
import { toldOdds } from './told.ts';

/** What the tooltip of their label says. */
export const ODDS_TOOLTIP = `How likely this team is to win here: how many it wins of ${groupDigits(ODDS_COMBATS)} Quick combats`;

export function OddsTold({ known: { totals, settled, failure } }: { known: OddsKnown }) {
  if (totals === null) {
    return (
      <span className="odds" data-testid="odds" title={failure ?? undefined}>
        <span className="odds-text">–</span>
      </span>
    );
  }
  const { percent, label, tone, least, most } = toldOdds(totals);
  return (
    <span
      className={`odds${settled ? '' : ' odds-old'}`}
      data-testid="odds"
      data-settled={settled}
      title={`Roughly ${least} to ${most}%, estimated from ${groupDigits(totals.fought)} Quick combats`}
    >
      <span className="odds-text">
        <span className={tone}>{label}</span>, about <span className="figure">{percent}%</span>
      </span>
      <span
        className={`odds-bar ${tone}`}
        aria-hidden="true"
        style={{ '--least': `${least}%`, '--most': `${most}%` } as CSSProperties}
      />
    </span>
  );
}
