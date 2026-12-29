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

/** How many of a hundred Combats are Won. Only where none is Won is it 0, and only where all are Won is it 100. */
export const wonPercent = (won: number, fought: number): number =>
  won === 0 || won === fought
    ? (100 * won) / fought
    : Math.min(99, Math.max(1, Math.round((100 * won) / fought)));

/** The colour in which such a percentage stands wherever it is shown. */
export const wonTone = (percent: number): string =>
  TONES.find(([from]) => percent >= from)?.[1] ?? 'tone-bad';

interface ToldOdds {
  /** The odds as a whole percentage. */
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
  const percent = wonPercent(won, fought);
  const apart = APART_MOST + 100 * ERRORS_OF_95 * Math.sqrt((share * (1 - share)) / fought);
  return {
    percent,
    label: LABELS.find(([from]) => percent >= from)?.[1] ?? HOPELESS,
    tone: wonTone(percent),
    least: Math.max(0, Math.round(100 * share - apart)),
    most: Math.min(100, Math.round(100 * share + apart)),
  };
}
