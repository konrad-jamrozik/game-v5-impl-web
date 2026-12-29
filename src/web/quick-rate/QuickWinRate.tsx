/** QCOMBAT, Quick win rate: the share as a number and a bar, and in the tooltip how many Quick combats it counts. */
import { RATE_COMBATS } from '../../engine/index.ts';
import { groupDigits } from '../format.ts';
import { OddsBar } from '../odds/OddsTold.tsx';
import { wonPercent, wonTone } from '../won-share.ts';
import type { RateKnown } from './rate-fights.ts';

/** What the tooltip of its label says. */
export const QUICK_RATE_TOOLTIP = `How many of ${groupDigits(RATE_COMBATS)} Quick combats this team wins here`;

export function QuickWinRate({ known: { totals, settled, failure } }: { known: RateKnown }) {
  if (totals === null) {
    return (
      <span className="odds" data-testid="quick-rate" title={failure ?? undefined}>
        <span className="odds-text">–</span>
      </span>
    );
  }
  const { fought, outcomes } = totals;
  const percent = wonPercent(outcomes.Won, fought);
  const tone = wonTone(percent);
  return (
    <span
      className={`odds${settled ? '' : ' odds-old'}`}
      data-testid="quick-rate"
      data-settled={settled}
      title={`${groupDigits(outcomes.Won)} of ${groupDigits(fought)} Quick combats Won`}
    >
      <span className={`odds-text figure ${tone}`}>{percent}%</span>
      <OddsBar tone={tone} least={percent} most={percent} />
    </span>
  );
}
