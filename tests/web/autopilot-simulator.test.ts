/**
 * Tests of ASIM, Autopilot Simulator, on the modules that decide it without a page: what a Launch tells of its own speed,
 * with which values its runs are played, what its Summary counts, from when on a Replay goes otherwise, what is kept of a
 * Combat and what is told of it once it goes otherwise, what a What-if fights and what it says of its Combats, and by which
 * names all of it is found again. That Campaigns are played, kept, and opened by their address is checked in
 * `e2e/autopilot-simulator.spec.ts`.
 */
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { AUTOPILOT_AIS, BASIC_AI_THRESHOLDS } from '../../src/ai/index.ts';
import {
  encodeTacticalSetupSeed,
  fightQuickCombat,
  type CombatOutcome,
  type Engine,
} from '../../src/engine/index.ts';
import { seenOf } from '../../src/simulators/recordings/seen.ts';
import { addressOf, namedByAddress, namedByText, shortNameOf } from '../../src/simulators/runs/addresses.ts';
import { choicesOf, countsWith } from '../../src/web/autopilot-runs/choices.ts';
import {
  foughtQuickly,
  foughtWhole,
  quickOtherwiseFrom,
  quickSeen,
  tacticalSeen,
} from '../../src/simulators/runs/fighting.ts';
import { NOTHING_PLAYED, playRun, withNews } from '../../src/simulators/runs/playing.ts';
import { fileNameOf, fileTextOf, heldIn, keptInFile } from '../../src/simulators/runs/run-files.ts';
import {
  endOfResult,
  gainOf,
  goesOnAfter,
  otherwiseIn,
  setupOf,
  type CombatEnd,
  type CombatKind,
  type PersonAfter,
  type RunCombat,
  type RunHead,
  type RunTurn,
  type SettledSite,
} from '../../src/simulators/runs/run.ts';
import { seenFileName, seenFileOf, seenInFile, seenToDrop } from '../../src/simulators/runs/seen-file.ts';
import { digestOf, lossShareOf } from '../../src/simulators/runs/summary.ts';
import { summaryTables } from '../../src/web/autopilot-runs/summary-lines.ts';
import { tuningOf, variantIn } from '../../src/simulators/variants/variant.ts';
import { verdictsOf } from '../../src/web/autopilot-runs/what-if-lines.ts';
import { setupSeedOf, type WhatIf, type WhatIfCombat } from '../../src/simulators/runs/what-if.ts';
import { firstSetup, foughtOf, simulatorContentOf } from '../../src/web/quick-combat/simulator.ts';
import { workedOut } from '../../src/web/recordings/work-out.ts';
import { ok, startEngine } from '../helpers/engine.ts';

let tools: Engine['session']['combatSimulator'];
/** The Tactical setup seed of a Combat of the Game build. */
let setupSeed: string;

beforeAll(async () => {
  const { engine } = await startEngine();
  tools = engine.session.combatSimulator;
  const content = simulatorContentOf(tools)!;
  ({ setupSeed } = ok(tools.fightQuickCombat(foughtOf(content, firstSetup(content)))));
});

const person = (condition: PersonAfter[0]): PersonAfter => [condition, condition === 0 ? 3_000 : 0, 0, 0];

/** How a Combat of ten Agents ended of whom `out` are out of the fight. */
const ended = (outcome: CombatOutcome, out: number): CombatEnd => ({
  outcome,
  time: 1_000,
  agents: Array.from({ length: 10 }, (_, place) => person(place < out ? 1 : 0)),
  enemies: [person(outcome === 'Won' ? 2 : 0)],
});

describe('ASIM: Speed-up', () => {
  it('divides the time one after the other by the time at once, and by the Autopilot runs or the threads', () => {
    const minute = 60_000;
    const three = gainOf({ elapsed: 70_000, alone: 3 * minute, threads: 3 }, 3)!;
    expect(three.speedUp).toBeCloseTo(2.57, 2);
    expect(three.efficiency).toBeCloseTo(0.86, 2);
    expect(three.saved).toBe(110_000);
    expect(three.perThread).toBeNull();
    const fifty = gainOf({ elapsed: 5 * minute, alone: 50 * minute, threads: 16 }, 50)!;
    expect(fifty.efficiency).toBeCloseTo(0.2, 5);
    expect(fifty.perThread).toBeCloseTo(0.625, 5);
    // Of 500 runs, only 50 share the computer at once.
    const many = gainOf({ elapsed: 50 * minute, alone: 500 * minute, threads: 50, atOnce: 50 }, 500)!;
    expect(many.efficiency).toBeCloseTo(0.2, 5);
  });
});

describe('VARIANT: the values with which a run is played', () => {
  const given = (values: unknown): unknown => ({ name: 'bolder-teams', why: 'Whether it wins more', values });

  it('changes what it names alone, and nothing where it names nothing or the value of the game', () => {
    const { combatMarginPct } = BASIC_AI_THRESHOLDS;
    expect(tuningOf(undefined)).toEqual(BASIC_AI_THRESHOLDS);
    expect(tuningOf(variantIn(given({})))).toEqual(BASIC_AI_THRESHOLDS);
    const same = variantIn(given({ basic_autopilot_ai: { combat_margin: combatMarginPct } }));
    expect(tuningOf(same)).toEqual(BASIC_AI_THRESHOLDS);
    const bolder = variantIn(given({ basic_autopilot_ai: { combat_margin: combatMarginPct - 10 } }));
    expect(tuningOf(bolder)).toEqual({ ...BASIC_AI_THRESHOLDS, combatMarginPct: combatMarginPct - 10 });
  });

  it('is refused where it names what the game does not have, or a value that this cannot have', () => {
    expect(() => variantIn(given({ basic_autopilot_ai: { combat_margn: 110 } }))).toThrow('combat_margn');
    expect(() => variantIn(given({ basic_autopilot_ai: { combat_margin: 110.5 } }))).toThrow('110.5');
    expect(() => variantIn(given({ basic_autopilot_ai: { enemies_per_agent: 0 } }))).toThrow(
      'enemies_per_agent',
    );
    expect(() => variantIn(given({ basic_autopilot_ay: {} }))).toThrow('basic_autopilot_ay');
  });

  it('is what the Autopilot AI of the run plays with', async () => {
    let body = NOTHING_PLAYED;
    const variant = variantIn(given({ basic_autopilot_ai: { combat_margin: 90 } }));
    const { over } = playRun(
      'one-turn',
      { seed: 'variant', combats: 'quick', ai: AUTOPILOT_AIS[0]!.id, turns: 1, variant },
      {
        whole: false,
        fight: () => Promise.reject(new Error('Its Missions are Quick combats.')),
        hear: (news) => {
          body = withNews(body, news);
        },
        rest: () => Promise.resolve(),
      },
    );
    expect(await over).toMatchObject({ state: 'stopped', failure: null, turn: 2 });
    expect(body.game!.combatMarginPct).toBe(90);
  });
});

describe('ASIM: Replay', () => {
  /** A Turn at whose start the Agency had some money. */
  const turn = (number: number, money: number): RunTurn => ({
    entry: { turn: number } as RunTurn['entry'],
    moneyAtStart: money,
    panicAfterHundredths: 0,
  });
  const combat = (n: number, of: number, end: CombatEnd): RunCombat =>
    ({ n, turn: of, setupSeed, end }) as RunCombat;
  const turns = [turn(1, 500), turn(2, 450), turn(3, 400)];
  const combats = [combat(1, 2, ended('Won', 1)), combat(2, 3, ended('Wiped', 10))];
  const body = { turns, combats };
  const run = { head: { ending: { ending: 'Defeat', reasons: [], turn: 3 } }, body };

  it('tells the first Turn that went otherwise, and the Combat that did', () => {
    expect(otherwiseIn(run, structuredClone(body))).toBeNull();
    // As far as a Replay has come, it goes the same.
    expect(otherwiseIn(run, { turns: turns.slice(0, 2), combats: combats.slice(0, 1) })).toBeNull();
    const [first] = combats;
    expect(otherwiseIn(run, { turns, combats: [first!, combat(2, 3, ended('Wiped', 9))] })).toEqual({
      turn: 3,
      combat: 2,
    });
    expect(otherwiseIn(run, { turns: [turns[0]!, turn(2, 451), turns[2]!], combats })).toEqual({
      turn: 2,
      combat: null,
    });
  });

  it('goes on after the last Turn of a run that was stopped, but not after a Campaign ending', () => {
    const further = { turns: [...turns, turn(4, 350)], combats };
    expect(goesOnAfter(run, further)).toBe(true);
    expect(otherwiseIn({ head: { ending: null }, body }, further)).toBeNull();
    expect(otherwiseIn(run, further)).toEqual({ turn: 4, combat: null });
  });
});

describe('ASIM: Summary', () => {
  /** A Turn of which only its income and its upkeep are of interest. */
  const turnOf = (turn: number, income: number, upkeep: number): RunTurn => ({
    entry: {
      turn,
      actions: [],
      report: { income, upkeep, missions: [] },
      turnEnd: {
        servingAgents: 0,
        averageLevels: [],
        wornAgents: {},
        agentActivity: {},
        caps: { contractingCap: 0 },
      },
    } as unknown as RunTurn['entry'],
    moneyAtStart: 0,
    panicAfterHundredths: 0,
  });
  const site = (result: SettledSite['result']): SettledSite => ({ result }) as SettledSite;
  const victory = { ending: 'Victory', reasons: [], turn: 300 };
  const digest = (
    head: Partial<RunHead>,
    body: { readonly turns?: readonly RunTurn[]; readonly settled?: readonly SettledSite[] } = {},
  ) =>
    digestOf({
      head: { id: '20261228-091500-k3f9-1', failure: null, ending: null, ...head } as RunHead,
      body: { ...NOTHING_PLAYED, ...body },
    });

  it('counts the runs that came to their Campaign ending or to the last Turn that they were to play', () => {
    expect(digest({ state: 'ended', ending: victory }).leftOut).toBeNull();
    expect(digest({ state: 'stopped', turn: 101, turns: 100 }).leftOut).toBeNull();
    expect(digest({ state: 'stopped', turn: 60, turns: 100 }).leftOut).toBe('stopped');
    expect(digest({ state: 'stopped', turn: 60 }).leftOut).toBe('stopped');
    expect(digest({ state: 'failed', failure: 'It broke.' }).leftOut).toBe('failed');
  });

  it('counts Mission sites that Expired and Missions that were Lost into the Loss share', () => {
    const settled = [site('Won'), site('Won'), site('Won'), site('Lost'), site('Expired')];
    expect(lossShareOf(digest({ state: 'ended' }, { settled }))).toBe(0.4);
    expect(lossShareOf(digest({ state: 'ended' }))).toBeNull();
  });

  it('takes an income below the upkeep for the sign of a defect once it lasts for 10 Turns', () => {
    const inARow = (turns: number): readonly RunTurn[] =>
      Array.from({ length: 30 }, (_, place) =>
        turnOf(place + 1, place > 4 && place < 5 + turns ? 10 : 20, 15),
      );
    const signsOf = (turns: number) => digest({ state: 'ended' }, { turns: inARow(turns) }).signs;
    expect([...signsOf(9)]).toEqual([]);
    expect([...signsOf(12)]).toEqual([['incomeBelowUpkeep', { value: 12, turn: 17 }]]);
  });

  it('marks how a Launch lies apart from the one beside it only where chance does not explain it', () => {
    const launch = (name: string, victories: number) => ({
      name,
      digests: Array.from({ length: 40 }, (_, place) =>
        digest({
          state: 'ended',
          ending: place < victories ? victory : { ending: 'Defeat', reasons: ['money'], turn: 120 },
        }),
      ),
    });
    const victories = (first: number, second: number) =>
      summaryTables([launch('k3f9', first), launch('m2x1', second)])[0]!.rows.find(
        ([label]) => label!.text === 'Victory',
      )!;
    const [, before, after] = victories(30, 10);
    expect([before!.gap, after!.gap]).toEqual([undefined, { higher: false, difference: 'certain' }]);
    expect(victories(20, 21)[2]!.gap).toBeUndefined();
  });
});

describe('ASIM: Keeping, and Watching a Combat', () => {
  it('keeps of a Tactical combat all that a Tactical recording of it holds', async () => {
    const held = setupOf(setupSeed)!;
    const [agents, enemies] = [held.agents.slice(0, 2), held.enemies.slice(0, 1)];
    const few = encodeTacticalSetupSeed({ ...held, agents, enemies });
    const { seen } = await foughtWhole({ setupSeed: few, kind: 'tactical' });
    expect(await tacticalSeen(seen)).toEqual(seenOf(ok(workedOut(few, Infinity)).seen));
  });

  it('keeps a Quick combat as it went, and tells from which Combat round on it is fought otherwise', async () => {
    const was = (await quickSeen((await foughtWhole({ setupSeed, kind: 'quick' })).seen))!;
    expect(quickOtherwiseFrom(was, foughtQuickly(setupSeed))).toBeNull();
    const attacks = was.record.attacks.filter(({ round }) => round !== 2);
    expect(attacks.length).toBeLessThan(was.record.attacks.length);
    expect(quickOtherwiseFrom(was, { ...was, record: { ...was.record, attacks } })).toBe(2);
  });

  it('finds each Combat of a run again, until those of newer runs take all the room', () => {
    const parts = new Map([
      ['1', Uint8Array.of(7, 10, 13)],
      ['12', Uint8Array.of(9)],
    ]);
    const file = seenFileOf(parts);
    expect(['1', '12', '2'].map((called) => seenInFile(file, called))).toEqual([...parts.values(), null]);
    const sized = (run: string, bytes: number) => ({ name: seenFileName(run), bytes });
    const [old, newer, newest] = [
      sized('20261227-091500-zzzz-1', 200_000_000),
      sized('20261228-091500-k3f9-7', 600_000_000),
      sized('20261229-091500-a0b1-1', 300_000_000),
    ];
    expect(seenToDrop([newest!, newer!])).toEqual([]);
    expect(seenToDrop([newest!, old!, newer!])).toEqual([old!.name]);
  });
});

describe('ASIM: What-if', () => {
  const counts = { tactical: 25, quick: 25 };

  it('fights the same two sides each time, each of its Combats on a seed of its own', () => {
    const fight = (n: number): CombatEnd =>
      endOfResult(ok(fightQuickCombat(setupSeedOf({ setupSeed, seed: 'again', counts }, { n })!)).result);
    const ends = [1, 2, 3, 4, 5].map(fight);
    expect(fight(1)).toEqual(ends[0]);
    const [first] = ends;
    for (const end of ends) {
      expect([end.agents.length, end.enemies.length]).toEqual([first!.agents.length, first!.enemies.length]);
    }
    expect(new Set(ends.map((end) => JSON.stringify(end))).size).toBe(ends.length);
  });

  it('never has more than 50 Combats of both kinds together', () => {
    expect(countsWith({ tactical: 25, quick: 25 }, 'tactical', 40)).toEqual({ tactical: 40, quick: 10 });
    expect(countsWith({ tactical: 5, quick: 5 }, 'quick', 99)).toEqual({ tactical: 0, quick: 50 });
    expect(choicesOf('{"whatIf":{"tactical":30,"quick":30}}').whatIf).toEqual({ tactical: 30, quick: 20 });
  });

  /** The Combats of a kind, each by its Combat outcome and how many of its ten Agents are out of the fight. */
  const fought = (
    kind: CombatKind,
    ends: readonly (readonly [CombatOutcome, number])[],
  ): readonly WhatIfCombat[] =>
    ends.map(([outcome, out], place) => ({ kind, n: place + 1, end: ended(outcome, out), ms: 1 }));
  const asked = { run: 'k3f9-7', n: 12, turn: 40, name: 'Raid safehouse', kind: 'tactical' } as const;
  /** What a What-if says, by what it is about: `good` for as expected, else that chance or the kind of Combat matters. */
  const saidOf = (own: CombatEnd, combats: readonly WhatIfCombat[]): Readonly<Record<string, string>> =>
    Object.fromEntries(verdictsOf({ ...asked, end: own }, combats, 500).map(({ id, tone }) => [id, tone]));

  it('tells Combats that all end alike from those that chance decides, and a usual one from an unusual one', () => {
    const alike = fought(
      'tactical',
      [2, 2, 2, 3, 2, 2, 1, 2, 2, 2].map((out) => ['Won', out]),
    );
    expect(saidOf(ended('Won', 2), alike)).toEqual({ tactical: 'good', asked: 'good' });
    expect(saidOf(ended('Wiped', 10), alike)).toEqual({ tactical: 'good', asked: 'warning' });
    const apart = fought(
      'tactical',
      [0, 10, 1, 9, 2, 10, 0, 8, 10, 1].map((out) => [out > 5 ? 'Wiped' : 'Won', out]),
    );
    expect(saidOf(ended('Won', 2), apart)).toEqual({ tactical: 'bad', asked: 'good' });
  });

  it('says that the two kinds of Combat differ only where chance does not explain it', () => {
    const some = [2, 3, 2, 4, 3, 2, 3, 2, 3, 4];
    const kindsOf = (quick: readonly number[]): string | undefined =>
      saidOf(ended('Won', 2), [
        ...fought(
          'tactical',
          some.map((out) => ['Won', out]),
        ),
        ...fought(
          'quick',
          quick.map((out) => ['Won', out]),
        ),
      ])['between'];
    expect(kindsOf([3, 2, 3, 2, 4, 3, 2, 3, 3, 2])).toBe('good');
    expect(kindsOf([7, 8, 6, 7, 9, 8, 7, 6, 8, 7])).toBe('warning');
    // Two of a kind are too few to tell.
    expect(kindsOf([9, 9])).toBeUndefined();
  });
});

describe('ASIM: Names and addresses', () => {
  it('finds a Combat again by its short name and by its address', () => {
    const run = { kind: 'run', id: '20261228-091500-k3f9-7', combat: '12' } as const;
    expect(shortNameOf(run)).toBe('k3f9-7/12');
    expect(namedByText('k3f9-7/12')).toEqual({ ...run, id: 'k3f9-7' });
    const whatIf = { kind: 'whatIf', id: '20261228-101500-p2w8', combat: 'T7' } as const;
    expect(shortNameOf(whatIf)).toBe('p2w8/T7');
    expect(namedByText('p2w8/T7')).toEqual({ ...whatIf, id: 'p2w8' });
    for (const named of [run, whatIf, { ...run, combat: null }]) {
      expect(namedByAddress(new URL(addressOf(named), 'https://example.org/').hash)).toEqual(named);
    }
    expect(namedByAddress('#tactical-recording=20261228-091500-k3f9')).toBeNull();
  });

  it('reads what was persisted to disk from its file, and nothing from a file that is damaged', () => {
    const combats = [{ kind: 'quick', n: 1, end: ended('Won', 1), ms: 3 }] as const;
    const whatIf = { head: { id: '20261228-101500-p2w8' }, body: { combats } } as unknown as WhatIf;
    const text = fileTextOf({ kind: 'whatIf', ...whatIf });
    expect(keptInFile(text)).toEqual({ kind: 'whatIf', ...whatIf });
    expect(heldIn(fileNameOf('whatIf', whatIf.head.id))).toEqual({ kind: 'whatIf', id: whatIf.head.id });
    expect(keptInFile(text.slice(0, -5))).toBeNull();
    expect(keptInFile('{"format":2}')).toBeNull();
  });
});
