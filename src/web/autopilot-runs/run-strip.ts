/**
 * ASIM, An Autopilot run while it goes on: the Combats of a run along its Turns, by which the runs of a launch are
 * compared at a glance: a Won Combat stands above the line, and one that was not hangs below it, a Wiped one twice as
 * far as a Retreated one. Nothing here reads a browser.
 */
import type { CombatOutcome } from '../../engine/index.ts';
import type { RunCombat } from '../../simulators/runs/run.ts';

/** How tall a strip is, and where its line runs, in pixels. */
export const STRIP_HEIGHT = 24;
export const STRIP_LINE = 12;

/** How far one Combat of each Combat outcome reaches from the line. */
const REACH: Readonly<Record<CombatOutcome, number>> = { Won: 4, Retreated: 4, Wiped: 8 };
/** The share of a Turn's width that its Combats take. */
const WIDTH = 0.72;

/** To which Turn the strips of a launch reach whose runs have come to `turns`: a multiple of 50. */
export const stripTurns = (turns: readonly number[]): number =>
  Math.max(50, Math.ceil(Math.max(0, ...turns) / 50) * 50);

/**
 * The shapes of a strip by Combat outcome, as paths in which a Turn is 1 wide and a pixel 1 tall. The Combats of a Turn
 * stand on each other as far as the strip is tall.
 */
export function stripPaths(
  combats: readonly Pick<RunCombat, 'turn' | 'end'>[],
): Readonly<Record<CombatOutcome, string>> {
  const paths: Record<CombatOutcome, string> = { Won: '', Retreated: '', Wiped: '' };
  const reached = new Map<string, number>();
  for (const { turn, end } of combats) {
    const { outcome } = end;
    const up = outcome === 'Won';
    const key = `${up ? 'above' : 'below'} ${turn}`;
    const from = reached.get(key) ?? 0;
    const to = Math.min(STRIP_LINE - 1, from + REACH[outcome]);
    if (to > from) {
      reached.set(key, to);
      const x = turn - 1 + (1 - WIDTH) / 2;
      const top = up ? STRIP_LINE - to : STRIP_LINE + from;
      paths[outcome] += `M${x.toFixed(2)} ${top}h${WIDTH}v${to - from}h${-WIDTH}z`;
    }
  }
  return paths;
}

/** The Combats at a Turn of a strip, or else those of the nearest Turn that is at most `reach` Turns away. */
export function combatsNear<Combat extends Pick<RunCombat, 'turn'>>(
  combats: readonly Combat[],
  turn: number,
  reach: number,
): readonly Combat[] {
  const nearest = combats.reduce<number | null>((best, each) => {
    const away = Math.abs(each.turn - turn);
    return away <= reach && (best === null || away < Math.abs(best - turn)) ? each.turn : best;
  }, null);
  return combats.filter((each) => each.turn === nearest);
}
