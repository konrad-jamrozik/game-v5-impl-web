const TALLY_MAX = 100;

/** How many squares a tally of `count` items shows: one per item, none for 0, and at most 100. */
export function tallySquares(count: number): number {
  return Math.max(0, Math.min(TALLY_MAX, Math.floor(count)));
}
