/**
 * Tests of BPASS, Balance pass, and of BALANCE, Permission levels: that a Balance pass refuses whatever the Game designer has
 * not approved, that chance does not count as a Variant that helps, and that its report counts every moment once. Nothing
 * is played for them; made-up results serve.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { categoriesOf, type Category } from '../../scripts/balance-categories.ts';
import { nearerByBounds, nearerInPairs } from '../../scripts/pass-gates.ts';
import { reportLines, timeSpent } from '../../scripts/pass-report.ts';
import {
  beyondApproval,
  examChanges,
  passOfRuns,
  reasonsToStop,
  refusalsOf,
  requestInText,
  warningOf,
  type BalancePass,
  type PassStep,
} from '../../scripts/pass.ts';
import type { CountedCampaign } from '../../scripts/target-lines.ts';
import { groupsInGame, valuesOf } from '../../src/simulators/variants/values.ts';
import type { Variant } from '../../src/simulators/variants/variant.ts';

const REQUEST = `
why: Whether a cheaper rifle helps
approved: "yes"
levels: { prices: 2, equipment: 1, money: 2 }
variants: 2
runs: { settled_campaigns: 80 }
minutes: 10
`;

const MINUTE = 60_000;
const began = '2027-01-31T12:00:00.000Z';
const after = (minutes: number): number => Date.parse(began) + minutes * MINUTE;

/** ASIM, Recordings: of a further lap, the request says which Balance pass it belongs to. */
const lap = { ...requestInText(`${REQUEST}number: 2\n`) };

const passWith = (steps: readonly Partial<PassStep>[]): BalancePass => ({
  head: {
    id: '20270131-120000-k3f9',
    begun: began,
    gameBuild: 'test',
    by: 'test',
    request: requestInText(REQUEST),
    seed: 'k3f9',
    targets: { panic: { most: 20 } },
    tests: { 'o-k3f9': 'as it was' },
    ended: null,
  },
  steps: steps.map((step): PassStep => ({
    kind: 'measure',
    began,
    took: 0,
    state: 'done',
    plays: [],
    told: [],
    gates: [],
    ...step,
  })),
});

const playedFor = (
  took: number,
  more: Partial<PassStep['plays'][number]> = {},
): PassStep['plays'][number] => ({
  what: 'Whole Campaigns',
  kept: ['k3f9'],
  began,
  took,
  isDone: true,
  work: [],
  ...more,
});
const settled = (jobs: number, took: number) =>
  ({
    kind: 'settledCampaigns',
    began,
    took,
    threads: 12,
    jobs,
    busy: 10 * took,
    idle: took,
    slowest: [],
  }) as const;

const variant = (values: Variant['values']): Variant => ({ name: 'tried', why: '', values });

describe('BALANCE: a Variant that is tried', () => {
  it('has only values that belong to a Balance category, or that are said to belong to none', () => {
    const notSorted = Object.keys(groupsInGame()).flatMap((group) =>
      valuesOf(group)
        .filter((place) => categoriesOf(place).includes(undefined))
        .map(({ path }) => [group, ...path].join('.')),
    );
    expect(notSorted).toEqual([]);
  });

  const levels: Partial<Record<Category, number>> = requestInText(REQUEST).levels;
  const wasFoughtWith = (sample: string, values: Variant['values']): boolean =>
    sample === 'o-k3f9' && JSON.stringify(values) === JSON.stringify({ 'weapons.rifle': { price: 8 } });

  it.each<readonly [string, Variant, readonly RegExp[]]>([
    ['may change a value of an open Balance category', variant({ 'weapons.rifle': { price: 8 } }), []],
    [
      'may not change one of a category on which an agent may only comment',
      variant({ 'weapons.rifle': { price: 8, base_weapon_damage: 99 } }),
      [/^Rifle, base weapon damage: 99 .*What equipment does: the Permission level is 1, Comment/],
    ],
    [
      'may not change one of a category that is not named',
      variant({ economy_parameters: { base_training_cap: 99 } }),
      [/Attribute points: the Permission level is 0, Fixed/],
    ],
    [
      'may not change what belongs to no Balance category',
      variant({ 'weapons.rifle': { name: 'Gun' } }),
      [/belongs to no Balance category/],
    ],
    [
      'may not change the Panic that comes with money',
      variant({ 'faction_operation_levels.level_1': { on_win: [{ money: 99 }, { panic: -99 }] } }),
      [/Panic: the Permission level is 0, Fixed/],
    ],
    ['changes something', variant({}), [/changes nothing/]],
    [
      'has no Cheat',
      { ...variant({ 'weapons.rifle': { price: 8 } }), cheats: { always_hit: 'agents' } },
      [/Cheat/],
    ],
    [
      'may have numbers that the Odds model has learned with it',
      variant({ 'weapons.rifle': { price: 8 }, odds_model: { learned_from: 'o-k3f9', slope: 99 } }),
      [],
    ],
    [
      'may not have numbers that somebody chose',
      variant({ odds_model: { slope: 99 } }),
      [/Nobody chooses the numbers of odds_model/],
    ],
  ])('%s', (_what, tried, refusals) => {
    expect(refusalsOf(tried, { levels }, wasFoughtWith)).toEqual(
      refusals.map((refusal) => expect.stringMatching(refusal)),
    );
  });

  it('is told of when it changes several Balance categories, but for what the Odds model has learned with it', () => {
    const stronger = { 'weapons.rifle': { base_weapon_damage: 99 } };
    expect(warningOf(variant({ ...stronger, odds_model: { learned_from: 'o-k3f9' } }))).toBeNull();
    expect(warningOf(variant({ ...stronger, 'weapons.knife': { combat_rating: 9 } }))).toMatch(
      /2 Balance categories at once/,
    );
  });
});

describe('BPASS: a Balance pass', () => {
  it('plays no more, and no longer, than was approved', () => {
    const pass = passWith([{ plays: [playedFor(4 * MINUTE, { work: [settled(40, 4 * MINUTE)] })] }]);
    expect(beyondApproval(pass, { settledCampaigns: 40 }, after(5))).toEqual([]);
    expect(beyondApproval(pass, { settledCampaigns: 41 }, after(5))).toEqual([
      expect.stringContaining('41 are needed, and 40 of 80 are left'),
    ]);
    expect(beyondApproval(pass, { foughtCampaigns: 1 }, after(5))).toHaveLength(1);
    const played = passWith([{ plays: [playedFor(10 * MINUTE)] }]);
    expect(beyondApproval(played, {}, after(11))).toEqual([expect.stringContaining('The time is up')]);
  });

  it('tries no more Variants than were approved, and stops after three in a row that did not help', () => {
    const tries = (...verdicts: readonly NonNullable<PassStep['verdict']>[]): BalancePass =>
      passWith(
        verdicts.map((verdict, at) => ({
          kind: 'try',
          verdict,
          variant: variant({ 'weapons.rifle': { price: at % 2 } }),
        })),
      );
    const another = variant({ 'weapons.rifle': { price: 9 } });
    expect(reasonsToStop(tries('dropped'), another)).toEqual([]);
    expect(reasonsToStop(tries('dropped', 'dropped'), another)).toEqual([
      expect.stringContaining('2 Variants may be tried'),
    ]);
    const again = variant({ 'weapons.rifle': { price: 0 } });
    expect(reasonsToStop(tries('dropped', 'dropped'), again)).toEqual([]);
    expect(reasonsToStop(tries('dropped', 'kept', 'dropped', 'dropped'), again)).toEqual([]);
    expect(reasonsToStop(tries('kept', 'dropped', 'dropped', 'dropped'), again)).toEqual([
      expect.stringContaining('3 Variants in a row have not helped'),
    ]);
  });

  it('notices that somebody changed a Balance target, or the fights to test by', () => {
    const pass = passWith([]);
    const { targets, tests } = pass.head;
    expect(examChanges(pass, { targets, tests: { ...tests, 'o-new1': 'one more' } })).toEqual([]);
    expect(examChanges(pass, { targets: { panic: { most: 40 } }, tests })).toHaveLength(1);
    expect(examChanges(pass, { targets, tests: { 'o-k3f9': 'otherwise' } })).toHaveLength(1);
    expect(examChanges(pass, { targets, tests: {} })).toHaveLength(1);
  });

  it('counts every moment once in its report', () => {
    const pass = passWith([
      {
        took: 10 * MINUTE,
        plays: [
          playedFor(6 * MINUTE, { work: [settled(40, 5 * MINUTE)] }),
          playedFor(3 * MINUTE, {
            findsNumbers: true,
            work: [{ ...settled(20, MINUTE), kind: 'foughtAgain' }],
          }),
        ],
      },
      { took: 4 * MINUTE, state: 'cutShort', plays: [playedFor(3 * MINUTE, { isDone: false })] },
      { kind: 'wait', took: 7 * MINUTE },
    ]);
    const { whole, playing, ...others } = timeSpent(pass, after(30));
    expect(whole).toBe(30 * MINUTE);
    expect(playing).toMatchObject({ settledCampaigns: 5 * MINUTE, foughtAgain: MINUTE });
    expect(others).toEqual({
      findingNumbers: 2 * MINUTE,
      beside: 2 * MINUTE,
      failed: 4 * MINUTE,
      agent: 9 * MINUTE,
      waiting: 7 * MINUTE,
    });
  });

  it('tells how many threads a command asked for, how many were free, and how many it got', () => {
    const processor = { has: 32, allowed: 30, free: 5.2, got: 3.1 };
    const pass = passWith([
      { plays: [playedFor(MINUTE, { work: [{ ...settled(20, MINUTE), processor }] })] },
    ]);
    const lines = reportLines(pass, after(5));
    expect(lines).toContainEqual(expect.stringMatching(/ 12 +5\.2 +10\.0 +3\.1 /));
    expect(lines).toContainEqual(expect.stringContaining('has 32 threads, and a command may ask for 30'));
  });
});

describe('BPASS, Three gates for a Variant: it helps', () => {
  it.each([
    ['closer', { value: 30, from: 28, to: 32 }],
    ['open', { value: 36, from: 30, to: 42 }],
    ['farther', { value: 60, from: 55, to: 65 }],
  ] as const)('is %s where chance leaves a Panic of $value beside one of 45 to a target of 20', (is, own) => {
    expect(nearerByBounds('panic', own, { value: 45, from: 40, to: 50 })).toBe(is);
  });

  it('only where so many more Campaigns end better than with the same luck in the game', () => {
    const campaigns = (panics: readonly number[]): readonly CountedCampaign[] =>
      panics.map((panic, place) => ({
        place,
        earned: null,
        digest: { overTime: new Map([['panic', [panic]]]) } as unknown as CountedCampaign['digest'],
      }));
    const inGame = [40, 60, 50, 70, 45, 55, 65, 80, 75, 35];
    const lessBy = (points: number, worse = 0): readonly number[] =>
      inGame.map((panic, at) => (at < worse ? panic + points : panic - points));
    expect(nearerInPairs('panic', campaigns(lessBy(5)), campaigns(inGame))).toBe('closer');
    expect(nearerInPairs('panic', campaigns(lessBy(-5)), campaigns(inGame))).toBe('farther');
    expect(nearerInPairs('panic', campaigns(lessBy(5, 4)), campaigns(inGame))).toBe('open');
    expect(nearerInPairs('panic', campaigns(lessBy(0)), campaigns(inGame))).toBe('open');
  });
});

describe('npm run balance:pass', () => {
  let folder = '';
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'game-v5-balance-pass-'));
  });
  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  /** It takes no turn, so that it waits for no other command. */
  const pass = (...options: readonly string[]): { readonly code: number | null; readonly said: string } => {
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [join(import.meta.dirname, '../../scripts/balance-pass.ts'), ...options, '--folder', folder],
      { encoding: 'utf8', env: { ...process.env, GAME_V5_TURN: 'test' } },
    );
    return { code: status, said: `${stdout}${stderr}` };
  };

  it('refuses a Variant and a run that were not approved, before it plays anything', () => {
    const request = join(folder, 'request.yaml');
    writeFileSync(request, REQUEST);
    mkdirSync(join(folder, 'variants'));
    writeFileSync(
      join(folder, 'variants', 'stronger-rifle.yaml'),
      'variant: stronger-rifle\nvalues:\n  weapons.rifle: { base_weapon_damage: 99 }\n',
    );
    expect(pass('begin', request)).toMatchObject({ code: 0 });
    const tried = pass(
      ...['try', '--variant', 'stronger-rifle', '--for', 'weapons-win-less', '--expect', 'It wins more'],
    );
    expect(tried).toEqual({
      code: 1,
      said: expect.stringContaining('What equipment does: the Permission level is 1'),
    });
    const measured = pass('measure', '--tiers', '3', '--expect', 'As before');
    expect(measured).toEqual({
      code: 1,
      said: expect.stringContaining('Campaigns with Tactical combats: 12 are needed, and 0 of 0 are left'),
    });
    expect(readdirSync(folder).sort()).toEqual(['balance_passes', 'request.yaml', 'variants']);
    expect(pass().said).toMatch(/Tactical combats +0 +of 0/);
  });
});

describe('ASIM: Recordings', () => {
  it('have every launch of a Balance pass say which step and which part of it was played', () => {
    const { head } = passWith([]);
    const part = passOfRuns(
      { head: { ...head, request: lap } },
      { tier: 'limits', size: 'the small sample' },
    );
    expect(part).toMatchObject({ name: 'b-k3f9', number: 2, step: 4, part: 'Limit cases, the small sample' });
    expect(passOfRuns({ head }, { tier: '4', size: 'the full sample' })).toMatchObject({
      step: 6,
      part: 'Whole Campaigns, the full sample',
    });
  });
});
