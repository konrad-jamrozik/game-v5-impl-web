/** QCOMBAT, How they are told: what is said of the Odds of a Mission. Nothing here reads a browser. */
import type { QuickCombatTotals } from '../../engine/index.ts';

/** QCOMBAT, How they are told: the label from each percentage on. */
const LABELS: readonly (readonly [from: number, label: string])[] = [
  [95, 'Excellent'],
  [90, 'Very good'],
  [85, 'Good'],
  [80, 'Somewhat risky'],
  [70, 'Risky'],
  [60, 'Very risky'],
  [50, 'Reckless'],
  [40, 'Very reckless'],
  [30, 'Extremely reckless'],
  [20, 'Desperate'],
  [10, 'Very desperate'],
  [1, 'Almost hopeless'],
];
const HOPELESS = 'Hopeless';

/** QCOMBAT, How exact they are: by how many of 100 a Quick combat may differ from a Tactical combat. */
const APART_MOST = 5;
/** How many standard errors a share lies too low, or too high, in 5 of 100 cases. */
const ERRORS_OF_95 = 1.645;

/** From which label on the odds are in Positive, and from which in Warning; below they are in Danger. */
const TONES: readonly (readonly [from: number, tone: string])[] = [
  [85, 'tone-good'],
  [60, 'tone-warning'],
];

interface ToldOdds {
  /** The odds as a whole percentage. Only teams that won none are at 0, and only those that won all at 100. */
  readonly percent: number;
  readonly label: string;
  readonly tone: string;
  /** Between which whole percentages the real odds most likely lie. */
  readonly least: number;
  readonly most: number;
}

/** QCOMBAT, How they are told: what is said of a team by how its Quick combats ended. */
export function toldOdds({
  fought,
  outcomes: { Won: won },
}: Pick<QuickCombatTotals, 'fought' | 'outcomes'>): ToldOdds {
  const share = won / fought;
  const percent =
    won === 0 || won === fought ? 100 * share : Math.min(99, Math.max(1, Math.round(100 * share)));
  const apart = APART_MOST + 100 * ERRORS_OF_95 * Math.sqrt((share * (1 - share)) / fought);
  return {
    percent,
    label: LABELS.find(([from]) => percent >= from)?.[1] ?? HOPELESS,
    tone: TONES.find(([from]) => percent >= from)?.[1] ?? 'tone-bad',
    least: Math.max(0, Math.round(100 * share - apart)),
    most: Math.min(100, Math.round(100 * share + apart)),
  };
}
