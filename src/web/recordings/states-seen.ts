/**
 * TREC, Coming back to a fight: the states by which a screen shows a Tactical recording as it was seen. They are made
 * of what was seen and of a state by the present Game build, so the screen draws them as those of any other Tactical
 * combat, also where the present Game build would fight it otherwise, or can no longer start it.
 */
import {
  TICK,
  combatantOfArchetype,
  deepFreezeWhole,
  fightAgain,
  type Engine,
  type PieceCatalog,
  type Result,
  type Side,
  type TacticalCombatState,
  type TacticalInputRecord,
  type TacticalSetupSeed,
} from '../../engine/index.ts';
import { logLines } from '../tactical-combat/combat-model.ts';
import { finished } from '../tactical-combat/turn-based/phase-steps.ts';
import { TacticalRunner, type Worked } from '../tactical-combat/tactical-runner.ts';
import { kindOfName } from '../../simulators/recordings/recording.ts';
import {
  SEEN_AT_LEAST,
  SeenReader,
  seenBeside,
  stateSeen,
  type Fields,
  type Seen,
  type SeenAt,
} from '../../simulators/recordings/seen.ts';

type Tools = Engine['session']['combatSimulator'];

/** The Tactical inputs that were made in the fight, without those of Placement and Begin. */
export const inputsOfFight = ({ inputs }: TacticalSetupSeed): readonly TacticalInputRecord[] =>
  inputs.filter(({ input }) => input.kind !== 'place' && input.kind !== 'begin');

/**
 * A Tactical combat of as many Combatants on the same Combat map, right after Begin, for one that the present Game build
 * can no longer start, e.g. since a Combatant is made of something else now: each stands in for one who was seen, of the
 * Combatant archetype that is named as they are where there is still one.
 */
function standIns(tools: Tools, seen: Seen): TacticalCombatState | null {
  const archetypes = tools.getCombatantArchetypes();
  const handlings = tools.getWeaponHandlings();
  if (!archetypes.ok || !handlings.ok) {
    return null;
  }
  const { combatants } = new SeenReader(seen).at(0);
  const sideOf = (side: Side) =>
    combatants
      .filter((combatant) => combatant['side'] === side)
      .flatMap((combatant: Fields) => {
        const name = typeof combatant['name'] === 'string' ? combatant['name'] : '';
        const archetype =
          archetypes.value.find((each) => each.name === kindOfName(name)) ??
          archetypes.value.find((each) => each.side === side) ??
          archetypes.value[0];
        const weapon = handlings.value.find((handling) => handling.weapon === combatant['weapon'])?.weapon;
        return archetype === undefined
          ? []
          : [
              {
                ...combatantOfArchetype(archetype, name),
                ...(weapon === undefined ? {} : { weapon }),
                explosives: {},
              },
            ];
      });
  const { map, mode, plainView } = seen;
  const placed = tools.startTacticalCombat({
    map,
    agents: sideOf('agents'),
    enemies: sideOf('enemies'),
    seed: '1',
    mode,
    plainView,
  });
  const begun = placed.ok ? tools.applyTacticalInput(placed.value, { kind: 'begin' }) : placed;
  return begun.ok ? begun.value : null;
}

/** Those of `names` that `fits` allows beside others, found by halves, since hardly any is ever refused. */
function namesFitting(
  names: readonly string[],
  beside: readonly string[],
  fits: (names: ReadonlySet<string>) => boolean,
): readonly string[] {
  const all = [...beside, ...names];
  if (names.length === 0 || fits(new Set(all))) {
    return all;
  }
  if (names.length === 1) {
    return beside;
  }
  const half = names.length >> 1;
  return namesFitting(names.slice(half), namesFitting(names.slice(0, half), beside, fits), fits);
}

/** At so many times, spread over the whole of what was seen, it is tried what of it the present Game build takes. */
const TRIED = 5;

/**
 * The state at each time of a Tactical combat, which was seen up to the time `end`; null where the present Game build can
 * show none of it. A field that it refuses, e.g. since a rule has changed what it holds, is left out, and all else shows.
 */
export function statesSeen(
  tools: Tools,
  pieces: PieceCatalog,
  held: TacticalSetupSeed,
  seen: Seen,
  end: number,
): ((time: number) => TacticalCombatState) | null {
  const started = fightAgain(held, { until: 0 });
  const base = started.ok ? started.value : standIns(tools, seen);
  if (base === null) {
    return null;
  }
  const reader = new SeenReader(seen);
  const inputs = inputsOfFight(held);
  // The engine checks a state once and hands it back as its own, as it does with one that crossed from a Worker.
  const taken = (at: SeenAt, names: ReadonlySet<string> | null): TacticalCombatState | null => {
    const result = tools.advanceTacticalCombat(deepFreezeWhole(stateSeen(base, inputs, at, names)), 0);
    return result.ok ? result.value : null;
  };
  const tried = Array.from({ length: TRIED }, (_, part) => reader.at(Math.round((end * part) / (TRIED - 1))));
  const fits = (names: ReadonlySet<string> | null): boolean => tried.every((at) => taken(at, names) !== null);
  const least = new Set(SEEN_AT_LEAST);
  const isAllTaken = fits(null);
  if (!isAllTaken && !fits(least)) {
    return null;
  }
  const beside = [...new Set(tried.flatMap(seenBeside))];
  const names = isAllTaken ? null : new Set(namesFitting(beside, SEEN_AT_LEAST, fits));
  let last = base;
  const states = (time: number): TacticalCombatState => {
    const at = reader.at(time);
    last = taken(at, names) ?? taken(at, least) ?? last;
    return last;
  };
  return isLogRead(states(end), pieces)
    ? states
    : (time) => deepFreezeWhole({ ...states(time), log: [], trace: [] });
}

/** Whether the present Game build can tell the entries of a Tactical log, which an older one may have written otherwise. */
function isLogRead(state: TacticalCombatState, pieces: PieceCatalog): boolean {
  try {
    return logLines(state, pieces).length === state.log.length;
  } catch {
    return false;
  }
}

/** Answers what a screen asks its Worker for of a replay with the states seen, and all else as that Worker does. */
export class SeenRunner extends TacticalRunner {
  private readonly states: (time: number) => TacticalCombatState;

  constructor(session: ConstructorParameters<typeof TacticalRunner>[0], states: SeenRunner['states']) {
    super(session);
    this.states = states;
  }

  private answered(state: TacticalCombatState): Promise<Result<Worked>> {
    const value: Worked = { state, record: null, milliseconds: 0, probes: null };
    return Promise.resolve({ ok: true, value, autosaveFailures: [] });
  }

  override playOn(
    _from: TacticalCombatState,
    _inputs: readonly TacticalInputRecord[],
    target: number,
  ): Promise<Result<Worked>> {
    return this.answered(this.states(target));
  }

  override finish(
    from: TacticalCombatState,
    _inputs: readonly TacticalInputRecord[],
    latest: number | null,
    what: Parameters<TacticalRunner['finish']>[3],
  ): Promise<Result<Worked>> {
    const state = finished(from, latest, what, (before) => this.states(before.time + TICK));
    return this.answered(state ?? from);
  }
}
