/**
 * Tests of ASIM, Autopilot Simulator, on the modules that decide it without a page: what a Launch tells of its own speed,
 * what its Summary counts, from when on a Replay goes otherwise, what is kept of a Combat and what is told of it once it
 * goes otherwise, what a What-if fights and what it says of its Combats, and by which names all of it is found again. That
 * Campaigns are played, kept, and opened by their address is checked in `e2e/autopilot-simulator.spec.ts`.
 */
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import {
  encodeTacticalSetupSeed,
  fightQuickCombat,
  type CombatOutcome,
  type Engine,
} from '../../src/engine/index.ts';
import { seenOf } from '../../src/simulators/recordings/seen.ts';
import { addressOf, namedByAddress, namedByText, shortNameOf } from '../../src/simulators/runs/addresses.ts';
import { choicesOf, chosenToPlay } from '../../src/web/autopilot-runs/choices.ts';
import { foughtWhole, tacticalSeen } from '../../src/simulators/runs/fighting.ts';
import { NOTHING_PLAYED } from '../../src/simulators/runs/playing.ts';
import { fileNameOf, fileTextOf, heldIn, keptInFile } from '../../src/simulators/runs/run-files.ts';
import {
  endOfResult,
  gainOf,
  goesOnAfter,
  otherwiseIn,
  setupOf,
  shortRunId,
  withNote,
  type CombatEnd,
  type LaunchHead,
  type PersonAfter,
  type RunCombat,
  type RunHead,
  type RunTurn,
  type SettledSite,
} from '../../src/simulators/runs/run.ts';
import { seenFileName, seenFileOf, seenInFile, seenToDrop } from '../../src/simulators/runs/seen-file.ts';
import { digestOf, lossShareOf } from '../../src/simulators/runs/summary.ts';
import {
  LOOKING_FOR_ALL,
  RECORDED_COLUMNS,
  choicesIn,
  foundAmong,
  recordedRuns,
  type Looking,
} from '../../src/web/autopilot-runs/recorded-runs.ts';
import { summaryTables } from '../../src/web/autopilot-runs/summary-lines.ts';
import { verdictsOf } from '../../src/web/autopilot-runs/what-if-lines.ts';
import { setupSeedOf, type WhatIf, type WhatIfCombat } from '../../src/simulators/runs/what-if.ts';
import type { Changes } from '../../src/simulators/variants/variant.ts';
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

describe('ASIM: Recordings', () => {
  const launch: LaunchHead = {
    ...{ id: '20270131-120000-k3f9', begun: '2027-01-31T12:00:00.000Z', gameBuild: 'test', times: null },
    ...{ combats: 'settled', ai: 'basic', runs: 12, why: 'Whether cheaper Armor helps' },
    pass: {
      name: 'b-p2w8',
      number: 2,
      date: '2027-01-31',
      step: 6,
      part: 'Whole Campaigns, the full sample',
    },
  };
  const run = (place: number, turn: number): RunHead => ({
    ...{
      id: `${launch.id}-${place}`,
      launch: launch.id,
      place,
      seed: `k3f9-${place}`,
      campaignSetupSeed: '',
    },
    ...{ combats: 'settled', ai: 'basic', gameBuild: 'test', ended: launch.begun, failure: null },
    ...{ state: 'stopped', turn, ending: null, replayOf: null },
    outcomes: { Won: 0, Retreated: 0, Wiped: 0 },
    ms: { turns: 1_000, combats: 0 },
  });
  const noted = [
    { place: 2, text: 'Bad luck' },
    { place: 2, combat: 7, text: 'One Lieutenant' },
  ].reduce(withNote, launch);
  const others = { ...launch, id: '20270130-120000-m2x1' };
  delete (others as { pass?: unknown }).pass;
  const all = recordedRuns([
    { head: noted, runs: [run(1, 30), run(2, 200), run(10, 9)] },
    { head: others, runs: [{ ...run(1, 50), id: `${others.id}-1`, launch: others.id }] },
  ]);
  const found = (looking: Partial<Looking>): readonly string[] =>
    foundAmong(all, { ...LOOKING_FOR_ALL, by: 'run', down: false, ...looking }).map(({ head }) =>
      shortRunId(head.id),
    );

  it('are searched by words, and stand in the order of any column', () => {
    expect(found({})).toEqual(['m2x1-1', 'k3f9-1', 'k3f9-2', 'k3f9-10']);
    expect(found({ by: 'turns', down: true })).toEqual(['k3f9-2', 'm2x1-1', 'k3f9-1', 'k3f9-10']);
    expect(found({ words: 'armor LIEUTENANT' })).toEqual(['k3f9-2']);
    // What has nothing in a column stands last, whichever way the others stand.
    expect(found({ by: 'notes', down: true })[0]).toBe('k3f9-2');
  });

  it('are filtered by what stands in any column, and each filter offers what the others leave', () => {
    const offered = (key: string, chosen: Looking['chosen'] = {}) =>
      choicesIn(
        RECORDED_COLUMNS.find((column) => column.key === key)!,
        all,
        { ...LOOKING_FOR_ALL, chosen },
      ).map(({ text, runs }) => `${text}: ${runs}`);
    // Of one column a run needs one of the choices, and it has to pass the filters of all columns.
    expect(found({ chosen: { run: ['m2x1', 'k3f9'], notes: ['Without notes'] } })).toEqual([
      ...['m2x1-1', 'k3f9-1', 'k3f9-10'],
    ]);
    expect(offered('step')).toEqual(['6. Play Campaigns: 3', 'None: 1']);
    expect(offered('run', { step: ['6. Play Campaigns'] })).toEqual(['k3f9: 3']);
    // What is chosen is still offered where nothing is left of it, so that it can be taken back.
    expect(offered('run', { run: ['m2x1'], notes: ['With notes'] })).toEqual(['k3f9: 1', 'm2x1: 0']);
  });

  it('have one note of each run and of each Combat, and an empty one takes it away', () => {
    expect(withNote(noted, { place: 2, text: 'Worse luck' }).notes).toEqual([
      { place: 2, text: 'Worse luck' },
      { place: 2, combat: 7, text: 'One Lieutenant' },
    ]);
    expect(withNote(withNote(noted, { place: 2, text: '' }), { place: 2, combat: 7, text: '' })).toEqual(
      launch,
    );
  });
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

describe('ASIM: Launch', () => {
  const settled = choicesOf('{"combats":"settled"}');
  const playedWith = (changes: Changes) =>
    chosenToPlay(settled, 'basic', { name: 'tried', why: '', ...changes }).combats;

  it('settles the Missions quickly where it was chosen', () => {
    expect(chosenToPlay(settled, 'basic', null).combats).toBe('settled');
  });

  // ODDS, When it has to learn anew: the odds know nothing of what a Variant changes in a fight.
  it.each<readonly [string, Changes]>([
    ['the damage of a Weapon', { values: { 'weapons.rifle': { base_weapon_damage: 1 } } }],
    ['how good an Enemy is', { values: { 'enemy_archetypes.initiate': { level: 12.5 } } }],
    ['the Tactical AI', { values: { 'tactical_ai.weigh': { to_post: 0 } } }],
    ['who always hits', { values: {}, cheats: { always_hit: 'agents' } }],
  ])('has them fought with a Variant that changes %s', (_what, changes) => {
    expect(playedWith(changes)).toBe('tactical');
  });

  it.each<readonly [string, Changes]>([
    ['a price', { values: { 'weapons.rifle': { price: 1 } } }],
    ['the formula of the Combat rating', { values: { 'weapons.rifle': { combat_rating: 90 } } }],
    [
      'a Weapon, and the odds with it',
      { values: { 'weapons.rifle': { base_weapon_damage: 1 }, odds_model: { level: 1.5 } } },
    ],
  ])('settles them quickly with a Variant that changes only %s', (_what, changes) => {
    expect(playedWith(changes)).toBe('settled');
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
    const { seen } = await foughtWhole({ setupSeed: few });
    expect(await tacticalSeen(seen)).toEqual(seenOf(ok(workedOut(few, Infinity)).seen));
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
  it('fights the same two sides each time, each of its Combats on a seed of its own', () => {
    const fight = (n: number): CombatEnd =>
      endOfResult(ok(fightQuickCombat(setupSeedOf({ setupSeed, seed: 'again', count: 5 }, { n })!)).result);
    const ends = [1, 2, 3, 4, 5].map(fight);
    expect(fight(1)).toEqual(ends[0]);
    const [first] = ends;
    for (const end of ends) {
      expect([end.agents.length, end.enemies.length]).toEqual([first!.agents.length, first!.enemies.length]);
    }
    expect(new Set(ends.map((end) => JSON.stringify(end))).size).toBe(ends.length);
  });

  it('has from 1 to 50 Combats', () => {
    const countOf = (whatIf: unknown) => choicesOf(JSON.stringify({ whatIf })).whatIf;
    expect([0, 30, 99].map(countOf)).toEqual([1, 30, 50]);
  });

  /** Some Combats, each by its Combat outcome and how many of its ten Agents are out of the fight. */
  const fought = (ends: readonly (readonly [CombatOutcome, number])[]): readonly WhatIfCombat[] =>
    ends.map(([outcome, out], place) => ({ n: place + 1, end: ended(outcome, out), ms: 1 }));
  const asked = { run: 'k3f9-7', n: 12, turn: 40, name: 'Raid safehouse', kind: 'tactical' } as const;
  /** What a What-if says, by what it is about: `good` for as expected, else that chance matters. */
  const saidOf = (own: CombatEnd, combats: readonly WhatIfCombat[]): Readonly<Record<string, string>> =>
    Object.fromEntries(verdictsOf({ ...asked, end: own }, combats).map(({ id, tone }) => [id, tone]));

  it('tells Combats that all end alike from those that chance decides, and a usual one from an unusual one', () => {
    const alike = fought([2, 2, 2, 3, 2, 2, 1, 2, 2, 2].map((out) => ['Won', out]));
    expect(saidOf(ended('Won', 2), alike)).toEqual({ steadiness: 'good', asked: 'good' });
    expect(saidOf(ended('Wiped', 10), alike)).toEqual({ steadiness: 'good', asked: 'warning' });
    const apart = fought([0, 10, 1, 9, 2, 10, 0, 8, 10, 1].map((out) => [out > 5 ? 'Wiped' : 'Won', out]));
    expect(saidOf(ended('Won', 2), apart)).toEqual({ steadiness: 'bad', asked: 'good' });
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
    const combats = [{ n: 1, end: ended('Won', 1), ms: 3 }] as const;
    const whatIf = { head: { id: '20261228-101500-p2w8' }, body: { combats } } as unknown as WhatIf;
    const text = fileTextOf({ kind: 'whatIf', ...whatIf });
    expect(keptInFile(text)).toEqual({ kind: 'whatIf', ...whatIf });
    expect(heldIn(fileNameOf('whatIf', whatIf.head.id))).toEqual({ kind: 'whatIf', id: whatIf.head.id });
    expect(keptInFile(text.slice(0, -5))).toBeNull();
    expect(keptInFile('{"format":2}')).toBeNull();
  });
});
