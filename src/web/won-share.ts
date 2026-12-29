/** VIS, Colours: how the share of won Combats is told wherever it is shown. Nothing here reads a browser. */

/** From which percentage on it stands in Positive, and from which in Warning; below it stands in Danger. */
const TONES: readonly (readonly [from: number, tone: string])[] = [
  [85, 'tone-good'],
  [60, 'tone-warning'],
];

/** The colour in which such a percentage stands. */
export const wonTone = (percent: number): string =>
  TONES.find(([from]) => percent >= from)?.[1] ?? 'tone-bad';

/** How many of a hundred Combats are Won. Only where none is Won is it 0, and only where all are Won is it 100. */
export const wonPercent = (won: number, fought: number): number =>
  won === 0 || won === fought
    ? (100 * won) / fought
    : Math.min(99, Math.max(1, Math.round((100 * won) / fought)));
