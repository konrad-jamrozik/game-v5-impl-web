/**
 * ASIM, Launch and What-if: what the controls of the Autopilot simulator were last set to, which the Global configuration
 * keeps. Nothing here reads a browser.
 */
import { MOST_COMBATS } from '../../simulators/runs/what-if.ts';
import { COMBAT_KINDS, type CombatKind } from '../../simulators/runs/run.ts';

/** The most Autopilot runs that go on at once. */
export const MOST_RUNS = 50;

export const CHOICES_SETTING = 'autopilotSimulatorSetup';

export interface Choices {
  /** How many runs are launched at once. */
  readonly runs: number;
  readonly combats: CombatKind;
  /** How many Combats of each kind a What-if has. */
  readonly whatIf: Readonly<Record<CombatKind, number>>;
}

const FIRST: Choices = { runs: 10, combats: 'tactical', whatIf: { tactical: 25, quick: 25 } };

/** A whole number from `least` to `most`, the nearest to what was given; `otherwise` for what is no number. */
export const within = (given: unknown, least: number, most: number, otherwise: number): number => {
  const value =
    typeof given === 'number' ? given : typeof given === 'string' && given !== '' ? Number(given) : NaN;
  return Number.isFinite(value) ? Math.min(most, Math.max(least, Math.round(value))) : otherwise;
};

/** The numbers of Combats of each kind once that of one kind is another: both together stay within `MOST_COMBATS`. */
export function countsWith(counts: Choices['whatIf'], kind: CombatKind, count: number): Choices['whatIf'] {
  const own = within(count, 0, MOST_COMBATS, counts[kind]);
  const other = kind === 'tactical' ? 'quick' : 'tactical';
  return { [kind]: own, [other]: Math.min(counts[other], MOST_COMBATS - own) } as Choices['whatIf'];
}

/** What the stored text holds, and the Game build default for whatever of it cannot be read. */
export function choicesOf(stored: unknown): Choices {
  let held: { runs?: unknown; combats?: unknown; whatIf?: Partial<Record<CombatKind, unknown>> } = {};
  try {
    held = JSON.parse(typeof stored === 'string' && stored !== '' ? stored : '{}') as typeof held;
  } catch {
    // It opens as it does at first.
  }
  const tactical = within(held.whatIf?.tactical, 0, MOST_COMBATS, FIRST.whatIf.tactical);
  return {
    runs: within(held.runs, 1, MOST_RUNS, FIRST.runs),
    combats: COMBAT_KINDS.find((kind) => kind === held.combats) ?? FIRST.combats,
    whatIf: {
      tactical,
      quick: within(
        held.whatIf?.quick,
        0,
        MOST_COMBATS - tactical,
        Math.min(FIRST.whatIf.quick, MOST_COMBATS - tactical),
      ),
    },
  };
}
