/**
 * ASIM, Launch and What-if: what the controls of the Autopilot simulator were last set to, which the Global configuration
 * keeps. Nothing here reads a browser.
 */
import { MOST_COMBATS } from '../../simulators/runs/what-if.ts';
import { COMBAT_KINDS, type CombatKind, type PlayedWith } from '../../simulators/runs/run.ts';
import { changesIn, nameOfValues, variantIn, type VariantValues } from '../../simulators/variants/variant.ts';

/** The most Autopilot runs of a launch, and how many of them go on at once: as many as show below each other. */
export const MOST_RUNS = 500;
export const MOST_AT_ONCE = 50;
/** No Campaign goes on for so many Turns. */
const MOST_TURNS = 9_999;

export const CHOICES_SETTING = 'autopilotSimulatorSetup';

export interface Choices {
  /** How many runs a launch has. */
  readonly runs: number;
  /** After how many Turns they are stopped; null where they go on until their Campaign endings. */
  readonly turns: number | null;
  readonly combats: CombatKind;
  /** What of the game is changed for them, with the name given to it, which is empty where nobody gave one. */
  readonly changed: { readonly name: string; readonly values: VariantValues };
  /** How many Combats of each kind a What-if has. */
  readonly whatIf: Readonly<Record<CombatKind, number>>;
}

export const NOTHING_CHANGED: Choices['changed'] = { name: '', values: {} };
const FIRST: Choices = {
  runs: 10,
  turns: null,
  combats: 'tactical',
  changed: NOTHING_CHANGED,
  whatIf: { tactical: 25, quick: 25 },
};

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

/** The changed values that were stored, or none where this Game build has no such value any more. */
function changedOf(
  stored: { readonly name?: unknown; readonly values?: unknown } | undefined,
): Choices['changed'] {
  try {
    const { values } = variantIn({ name: 'stored', values: stored?.values });
    return changesIn(values).length === 0
      ? NOTHING_CHANGED
      : { name: typeof stored?.name === 'string' ? stored.name : '', values };
  } catch {
    return NOTHING_CHANGED;
  }
}

/** With what the runs of a launch are played by what was chosen; `ai` is the Autopilot AI. */
export function chosenToPlay({ combats, turns, changed }: Choices, ai: string): PlayedWith {
  const { name, values } = changed;
  return {
    combats,
    ai,
    ...(turns === null ? {} : { turns }),
    ...(changesIn(values).length === 0
      ? {}
      : { variant: { name: name === '' ? nameOfValues(values) : name, why: '', values } }),
  };
}

/** The choices by which as many runs are played with the same as those of a launch, or as one run of it. */
export const choicesOfPlayed = (
  choices: Choices,
  { combats, turns, variant }: PlayedWith,
  runs: number,
): Choices => ({
  ...choices,
  runs: within(runs, 1, MOST_RUNS, choices.runs),
  turns: turns ?? null,
  combats,
  changed: changedOf(variant),
});

/** After how many Turns runs are stopped, by what was typed or stored; null for none, i.e. until their Campaign endings. */
export function turnLimit(given: unknown): number | null {
  const turns = within(given, 0, MOST_TURNS, 0);
  return turns === 0 ? null : turns;
}

/** What the stored text holds, and the Game build default for whatever of it cannot be read. */
export function choicesOf(stored: unknown): Choices {
  let held: {
    runs?: unknown;
    turns?: unknown;
    combats?: unknown;
    changed?: { name?: unknown; values?: unknown };
    whatIf?: Partial<Record<CombatKind, unknown>>;
  } = {};
  try {
    held = JSON.parse(typeof stored === 'string' && stored !== '' ? stored : '{}') as typeof held;
  } catch {
    // It opens as it does at first.
  }
  const tactical = within(held.whatIf?.tactical, 0, MOST_COMBATS, FIRST.whatIf.tactical);
  return {
    runs: within(held.runs, 1, MOST_RUNS, FIRST.runs),
    turns: turnLimit(held.turns),
    combats: COMBAT_KINDS.find((kind) => kind === held.combats) ?? FIRST.combats,
    changed: changedOf(held.changed),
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
