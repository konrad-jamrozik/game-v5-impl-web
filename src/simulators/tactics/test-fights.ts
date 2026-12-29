/**
 * TAITEST, Test run: how one fight of a Tactical AI test or of a Normal map is begun, played, and judged. The command
 * `npm run ai:test` and the Test suite screen both take it from here, and `recordTacticalFight` of the engine plays the
 * fight for both, so the fight that is watched in the game is the one that was judged. Nothing here reads a browser.
 */
import {
  MemoryStorage,
  SIDES,
  createEngine,
  isBunched,
  isInTheOpen,
  prepareTacticalCombats,
  recordTacticalFight,
  type CombatMap,
  type CombatMode,
  type CombatOutcome,
  type Engine,
  type FightRecord,
  type NonsenseKind,
  type PieceCatalog,
  type RecordedFight,
  type RecordedNonsense,
  type RecordedStop,
  type RulesVariant,
  type Side,
  type TacticalCombatState,
} from '../../engine/index.ts';
import { pieceCatalogOfTools } from '../pieces.ts';
import { rowsOfTeam, setupContentOf, tacticalSetupOf, type SetupContent } from '../team-rows.ts';
import { drillBeginInputs, drillMap, drillPlaceInputs, drillSetup } from './drills.ts';
import {
  NONSENSE,
  TEST_SUITE,
  expectationText,
  fightsNeeded,
  limitText,
  type NormalMap,
  type SuiteTest,
} from './tactical-ai-tests.ts';

/** How many fights the Test suite screen plays at once, at most. More than this only slow each other and the screen. */
export const FIGHTS_AT_ONCE = 8;

/** What the fights are begun and played with: the operations of a Session, and what it gives of the Game build. */
export interface Arena {
  readonly tools: Engine['session']['combatSimulator'];
  readonly content: SetupContent;
  readonly pieces: PieceCatalog;
  readonly maps: readonly CombatMap[];
  /** The Combat maps of the tests that were built so far, by their `id`, so that all fights of a test have the same one. */
  readonly grounds: Map<string, CombatMap | null>;
}

/** One fight of the Tactical AI test suite. */
export interface TestFight {
  /** The `id` of a Tactical AI test or of a Normal map. */
  readonly id: string;
  readonly mode: CombatMode;
  readonly seed: string;
}

/** What came of a fight, as far as the pass condition of its test asks for it. */
export interface TestResult extends TestFight {
  /** For each Test expectation of the test: whether it held; null for one about the other Combat mode. */
  readonly held: readonly (boolean | null)[];
  /** Its Combat outcome; null where it was stopped. */
  readonly outcome: CombatOutcome | null;
  readonly rounds: number;
  /** How many of each side are out. */
  readonly out: Readonly<Record<Side, number>>;
  readonly nonsense: readonly RecordedNonsense[];
  /** At how many of its stops a side did what `NONSENSE` counts by stops, and how many stops it made. */
  readonly atStops: Readonly<Partial<Record<NonsenseKind, number>>>;
  readonly stops: number;
}

type Answer<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: { readonly message: string } };

/** What an operation of the Session answers; one that it refuses is a mistake in a test, so it ends the run. */
export function answered<T>(result: Answer<T>): T {
  if (!result.ok) {
    throw new Error(result.error.message);
  }
  return result.value;
}

/** An engine of its own, with the game as it is or with a Variant, for a thread that plays fights and has no Session. */
export async function openArena(variant: RulesVariant | null = null): Promise<Arena> {
  prepareTacticalCombats(Infinity);
  let id = 0;
  const engine = await createEngine(
    {
      storage: new MemoryStorage(),
      newId: () => `id-${(id += 1)}`,
      randomNumbers: (n) => Array.from({ length: n }, () => 7),
    },
    variant === null ? {} : { variant },
  );
  const tools = engine.session.combatSimulator;
  const content = setupContentOf(tools);
  if (content === null) {
    throw new Error('An operation that the setup of a Tactical combat is filled from was rejected.');
  }
  return {
    tools,
    content,
    pieces: pieceCatalogOfTools(tools),
    maps: answered(tools.getCombatMaps()),
    grounds: new Map(),
  };
}

/** The Tactical AI test or the Normal map with an identifier. */
export function suiteTestOf(id: string): SuiteTest {
  const test = TEST_SUITE.find((each) => each.id === id);
  if (test === undefined) {
    throw new Error(`There is no test or Normal map ${id}.`);
  }
  return test;
}

export const isNormalMap = (test: SuiteTest): test is NormalMap => !('tier' in test);

/** The Combat map on which a test is fought; null where the Game build has none of that name. */
export function suiteMapOf(
  test: SuiteTest,
  { pieces, maps, grounds }: Pick<Arena, 'pieces' | 'maps' | 'grounds'>,
): CombatMap | null {
  if (isNormalMap(test)) {
    return maps.find((map) => map.id === test.map) ?? null;
  }
  const built = grounds.get(test.id) ?? drillMap(test, pieces, maps);
  grounds.set(test.id, built);
  return built;
}

/**
 * A fight of the suite right after Begin, i.e. before anybody has done anything. `test` is its test, or one that is not in
 * the suite yet, e.g. the draft that `npm run ai:flag` makes of a Flag.
 */
export function begunFight(
  arena: Arena,
  { id, mode, seed }: TestFight,
  test: SuiteTest = suiteTestOf(id),
): TacticalCombatState {
  const { tools, content } = arena;
  const map = suiteMapOf(test, arena);
  if (map === null) {
    throw new Error(`The Game build has no Combat map of ${id}.`);
  }
  const begin = { kind: 'begin' } as const;
  if (isNormalMap(test)) {
    const team = (of: string) => ({ team: of, rows: rowsOfTeam(content, of) });
    const teams = { agents: team(test.agents), enemies: team(test.enemies) };
    // The Decision trace only tells what each side settled, and changes nothing of the fight.
    const setup = { ...tacticalSetupOf(content, map, teams, { mode, seed }), trace: true };
    return answered(tools.applyTacticalInput(answered(tools.startTacticalCombat(setup)), begin));
  }
  const plainView = test.plainView === true;
  let state = answered(tools.startTacticalCombat(drillSetup(content, test, map, { mode, seed, plainView })));
  for (const input of drillPlaceInputs(test, state)) {
    state = answered(tools.applyTacticalInput(state, input));
  }
  state = answered(tools.applyTacticalInput(state, begin));
  for (const input of drillBeginInputs(test, state)) {
    state = answered(tools.applyTacticalInput(state, input));
  }
  return state;
}

/** The sides whose Combatants all have Hold position, of which nobody expects that they go anywhere. */
const stillSides = (test: SuiteTest): readonly Side[] =>
  isNormalMap(test) ? [] : SIDES.filter((side) => test[side].every((each) => each.stance === 'holdPosition'));

/** When a fight of a test is over that has not ended by itself, and which sides hold their Tiles in it. */
export const playOptionsOf = (
  test: SuiteTest,
): { readonly rounds: number; readonly still: readonly Side[] } => ({
  rounds: test.rounds,
  still: stillSides(test),
});

/** Plays a fight of the suite, or of a test that is not in it yet, to where it is over. */
export const playFight = (
  arena: Arena,
  fight: TestFight,
  test: SuiteTest = suiteTestOf(fight.id),
): RecordedFight =>
  answered(recordTacticalFight(arena.tools, begunFight(arena, fight, test), playOptionsOf(test)));

/** The kinds of Nonsense that are counted by stops: whether somebody did one where they stopped. */
const STOP_NONSENSE: Readonly<Partial<Record<NonsenseKind, (stop: RecordedStop) => boolean>>> = {
  inTheOpen: isInTheOpen,
  backTurned: (stop) => stop.backTurned,
  bunched: isBunched,
};

/** What Nonsense there is in where somebody stopped. */
export const nonsenseAt = (stop: RecordedStop): NonsenseKind[] =>
  (Object.keys(STOP_NONSENSE) as NonsenseKind[]).filter((kind) => STOP_NONSENSE[kind]?.(stop) === true);

/** The stops of a fight that count: those of a side that is told to hold its Tiles do not. */
export function stopsOf(test: SuiteTest, { stops }: FightRecord): readonly RecordedStop[] {
  const still = stillSides(test);
  return stops.filter((stop) => !still.includes(stop.side));
}

/** What the pass condition reads of a fight that was played. */
export function resultOf(
  fight: TestFight,
  record: FightRecord,
  test: SuiteTest = suiteTestOf(fight.id),
): TestResult {
  const { id, mode, seed } = fight;
  const stops = stopsOf(test, record);
  const outOf = (side: Side): number =>
    record.combatants.filter((each) => each.side === side && each.out !== null).length;
  return {
    id,
    mode,
    seed,
    held: test.expects.map((each) =>
      each.mode === undefined || each.mode === mode ? each.holds(record) : null,
    ),
    outcome: record.outcome,
    rounds: record.rounds,
    out: { agents: outOf('agents'), enemies: outOf('enemies') },
    nonsense: record.nonsense,
    atStops: Object.fromEntries(
      Object.entries(STOP_NONSENSE).map(([kind, does]) => [kind, stops.filter(does).length]),
    ),
    stops: stops.length,
  };
}

/** One line of the pass condition of a test, and how the fights that were judged so far did in it. */
export interface ConditionVerdict {
  /** The Test expectation or the kind of Nonsense, by its text. */
  readonly text: string;
  /** What is asked for, e.g. "In at least 14 of 20 fights: No Agent is out of the fight". */
  readonly condition: string;
  readonly passes: boolean;
  /** How it came out, e.g. "held in 19 of 20", and what of it is wrong where it does not pass. */
  readonly found: string;
  /** The seeds of the fights in which it did not hold, or in which that Nonsense was done. */
  readonly seeds: readonly string[];
}

export interface TestVerdict {
  readonly expectations: readonly ConditionVerdict[];
  readonly nonsense: readonly (ConditionVerdict & { readonly kind: NonsenseKind })[];
  readonly passes: boolean;
}

/** A seed on which something is wrong because of which the test is not passed; undefined where it is. */
export const wrongSeedOf = ({ expectations, nonsense }: TestVerdict): string | undefined =>
  [...expectations, ...nonsense].flatMap(({ passes, seeds }) => (passes ? [] : seeds))[0];

/** Whether a test is passed in a Combat mode by the fights given, one line after another of its pass condition. */
export function verdictOf(test: SuiteTest, mode: CombatMode, results: readonly TestResult[]): TestVerdict {
  const expectations = test.expects.flatMap((expectation, place): ConditionVerdict[] => {
    if (expectation.mode !== undefined && expectation.mode !== mode) {
      return [];
    }
    const seeds = results.filter((each) => each.held[place] === false).map((each) => each.seed);
    const held = results.length - seeds.length;
    return [
      {
        text: expectation.text,
        condition: expectationText(expectation),
        passes: held >= fightsNeeded(expectation.share, results.length),
        found: `held in ${held} of ${results.length}`,
        seeds,
      },
    ];
  });
  const stops = results.reduce((sum, each) => sum + each.stops, 0);
  const nonsense = (Object.keys(NONSENSE) as NonsenseKind[]).map((kind) => {
    const limit = NONSENSE[kind];
    const most = test.allows?.[kind] ?? limit.most;
    const line = { kind, text: limit.text, condition: limitText(limit, most) };
    if (limit.of === 'stops') {
      const times = results.reduce((sum, each) => sum + (each.atStops[kind] ?? 0), 0);
      return {
        ...line,
        passes: stops === 0 || times / stops <= most,
        found: `at ${stops === 0 ? 0 : Math.round((100 * times) / stops)}% of ${stops} stops`,
        seeds: results.filter((each) => (each.atStops[kind] ?? 0) > 0).map((each) => each.seed),
      };
    }
    const timesIn = (each: TestResult): number => each.nonsense.filter((one) => one.kind === kind).length;
    const times = results.reduce((sum, each) => sum + timesIn(each), 0);
    return {
      ...line,
      passes: times <= Math.floor(most * results.length + 1e-9),
      found: times === 1 ? 'once' : `${times} times`,
      seeds: results.filter((each) => timesIn(each) > 0).map((each) => each.seed),
    };
  });
  return {
    expectations,
    nonsense,
    passes: [...expectations, ...nonsense].every((line) => line.passes),
  };
}
