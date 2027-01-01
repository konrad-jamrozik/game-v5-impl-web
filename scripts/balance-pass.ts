/**
 * BPASS, Commands and judgement: takes an agent through a Balance pass while nobody watches. It holds what the Game designer
 * approved, plays every run itself, and writes everything down as one Balance pass of the folder, e.g. `b-k3f9`. Whatever
 * goes beyond the approval is refused: a value of a Balance category that is not open, more Variants, runs, or time, another
 * Balance target, and another fight to test by. It changes nothing in the game.
 *
 * Usage: npm run balance:pass -- <step> [options]
 *
 * - `begin <file>`: begins a Balance pass with the Balancing request that a YAML file holds; `requestInText` in `pass.ts`
 *   says what stands in it. All steps after it belong to this Balance pass, until it ends.
 * - `trial`: finds out in a few minutes how much it helps to play side by side, with Tactical combats that are kept.
 * - `measure --tiers 3,4 --expect "<what>"`: plays these Balance tiers with the game as it is, where the folder does not hold
 *   them yet, and tells of all Balance targets. Without `--tiers` it plays nothing.
 * - `try --variant <name> --for <target> --expect "<what>"`: lets a Variant pass the three gates, for the Balance target that
 *   it is to bring closer, e.g. `panic`; `targets.ts` names them. With `--beside <name>` it is laid beside a Variant that was
 *   kept before, in place of the game.
 * - `learn --variant <name> --fights 1000 --expect "<what>"`: has an Odds sample fought with a Variant with which a fight goes
 *   otherwise, finds the numbers of the Odds model in it, and writes them into another Variant beside its values. Without
 *   them the odds know nothing of it, so no whole Campaign can be played with it.
 * - `confirm --variant <name> --expect "<what>"`: plays a Variant that was kept once more with other seeds.
 * - `wait --why "<for what>"`: from here to the next step the Game designer is waited for.
 * - `end`: ends the Balance pass.
 * - `[name]`, i.e. no step: prints the report of the Balance pass so far, also while a step goes on.
 *
 * `--expect` is what whoever works on it foretells, so that it can be laid beside what came out. `--by <name>` and
 * `--folder <folder>` are as for `npm run autopilot:run`.
 *
 * It is a Balancing run, which nobody starts before the Game designer has approved the Balancing request for it.
 */
import './name-build.ts';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { parse } from 'yaml';
import { deepEqual, type ValueGroups } from '../src/engine/index.ts';
import { keptName } from '../src/simulators/kept-files.ts';
import { ODDS_SAMPLES, oddsSampleName } from '../src/simulators/odds-sample/odds-sample-files.ts';
import { doOddsHold, isFoughtAsInGame } from '../src/simulators/odds-sample/odds-hold.ts';
import { VARIANTS_FOLDER, variantFileName } from '../src/simulators/variants/variant-files.ts';
import { textOfVariant } from '../src/simulators/variants/variant-text.ts';
import { rulesVariantOf, type Variant } from '../src/simulators/variants/variant.ts';
import { several } from '../src/web/autopilot-runs/run-lines.ts';
import { LEARNED } from './balance-categories.ts';
import { countOption } from './count-option.ts';
import { headNow } from './head-now.ts';
import { JOURNAL_VARIABLE, PASS_VARIABLE, writtenDown } from './journal.ts';
import { keepRun, keptIds, keptIn, keptRunNamed } from './kept-files.ts';
import type { MatchUpDone, TacticalJob } from './match-ups-fight.ts';
import { missionFightOf } from './odds-fights.ts';
import { myTurn } from './one-at-a-time.ts';
import { byEstimate, estimateText, estimatesOf, missedBy, nearer } from './pass-gates.ts';
import { reportLines } from './pass-report.ts';
import {
  BALANCE_PASSES,
  beyondApproval,
  examChanges,
  reasonsToStop,
  refusalsOf,
  passOfRuns,
  requestInText,
  testsIn,
  timeLeft,
  usedRuns,
  warningOf,
  type BalancePass,
  type PartPlayed,
  type GateDone,
  type PassStep,
  type Played,
  type ToldTarget,
} from './pass.ts';
import { recordingsFolder } from './recordings-folder.ts';
import { FIGHT_THREADS, openThreads } from './side-by-side.ts';
import {
  limitCheckLines,
  measuredText,
  targetTable,
  targetText,
  targetsTold,
  verdictText,
  type Asked,
  type Size,
  type TargetsTold,
} from './target-lines.ts';
import { TARGETS, TIERS, targetOf, tiersGiven, type TargetId, type Tier } from './targets.ts';
import { indented } from './text-columns.ts';
import { LIMITED_KINDS, QUICKEST_FIRST, ended, playOf, type LimitedKind, type Play } from './tier-plays.ts';
import { gdrsWith, variantWithoutCheat } from './variant-file.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    tiers: { type: 'string' },
    variant: { type: 'string' },
    for: { type: 'string' },
    beside: { type: 'string' },
    expect: { type: 'string' },
    fights: { type: 'string', default: '1000' },
    why: { type: 'string' },
    by: { type: 'string' },
    folder: { type: 'string' },
  },
});
const folder = recordingsFolder(values.folder);
const [asked, given] = positionals;

const say = (...lines: readonly string[]): void => {
  console.log(lines.join('\n'));
};

/** Something that is not done, since it goes beyond what was approved. */
class Refusal extends Error {}

/** Refuses something for all the reasons that there are; nothing happens where there is none. */
function refuse(what: string, reasons: readonly string[]): void {
  if (reasons.length > 0) {
    throw new Refusal([`${what}:`, ...reasons.map((reason) => `- ${reason}`)].join('\n'));
  }
}

function needed(option: 'variant' | 'expect' | 'why' | 'for', what: string): string {
  const text = values[option]?.trim() ?? '';
  if (text === '') {
    throw new Error(`--${option} says ${what}.`);
  }
  return text;
}
const foretold = (): string =>
  needed('expect', 'what you foretell, so that it can be laid beside what comes out');

/* The Balance pass */

/** How often a step that goes on is written down, in milliseconds. */
const EVERY = 60_000;

let pass: BalancePass;
/** One write follows the other, and whatever fails fails the command. */
let writing: Promise<void> = Promise.resolve();
const keep = (): Promise<void> => {
  const now = pass;
  writing = writing.then(() => keepRun(folder, BALANCE_PASSES, now));
  return writing;
};
const lastStep = (): PassStep | undefined => pass.steps.at(-1);
const change = (more: Partial<PassStep>): Promise<void> => {
  const last = lastStep();
  pass = {
    ...pass,
    steps: [...pass.steps.slice(0, -1), ...(last === undefined ? [] : [{ ...last, ...more }])],
  };
  return keep();
};
const sinceThen = (time: string): number => Date.now() - Date.parse(time);

const targetsNow = (): BalancePass['head']['targets'] =>
  Object.fromEntries(Object.entries(TARGETS).map(([id, { target }]) => [id, target]));

/** Takes up the Balance pass that is not over yet, once whatever the step before it was at has ended. */
async function takeUp(): Promise<void> {
  pass = keptRunNamed(folder, BALANCE_PASSES);
  const name = keptName(BALANCE_PASSES, pass.head.id);
  if (pass.head.ended !== null) {
    throw new Error(
      `${name} is over. Another one begins with begin <file>, once the Game designer has approved it.`,
    );
  }
  const last = lastStep();
  if (last?.state === 'on') {
    if (last.kind === 'wait') {
      await change({ took: sinceThen(last.began), state: 'done' });
    } else if (sinceThen(last.began) - last.took < 2 * EVERY) {
      throw new Error(`${name} is still at it. If its command was stopped, try again in two minutes.`);
    } else {
      await change({ state: 'cutShort' });
    }
  }
  refuse(
    'Nobody but the Game designer changes the exam',
    examChanges(pass, { targets: targetsNow(), tests: testsIn(folder) }),
  );
}

/** Does a step, and writes down how long it takes, also where it fails. */
async function during(
  step: Omit<PassStep, 'began' | 'took' | 'state'>,
  work: () => Promise<void>,
): Promise<void> {
  const began = new Date().toISOString();
  pass = { ...pass, steps: [...pass.steps, { ...step, began, took: 0, state: 'on' }] };
  await keep();
  const timer = setInterval(() => void change({ took: sinceThen(began) }), EVERY);
  try {
    await work();
    await change({ took: sinceThen(began), state: 'done' });
  } catch (error) {
    if (error instanceof Refusal && lastStep()?.plays.length === 0) {
      // It never came to anything.
      pass = { ...pass, steps: pass.steps.slice(0, -1) };
      await keep();
    } else {
      await change({ took: sinceThen(began), state: 'cutShort' });
    }
    throw error;
  } finally {
    clearInterval(timer);
  }
}

/** Has something played, or numbers found, and keeps with the step what was written down meanwhile. */
async function writtenDownOf(
  what: string,
  work: () => Promise<boolean>,
  kind: Pick<Played, 'findsNumbers'> = {},
  part?: PartPlayed,
): Promise<Played> {
  const own = mkdtempSync(join(tmpdir(), 'balance-pass-'));
  const journal = join(own, 'journal.jsonl');
  process.env[JOURNAL_VARIABLE] = journal;
  if (part !== undefined) {
    process.env[PASS_VARIABLE] = JSON.stringify(passOfRuns(pass, part));
  }
  const began = new Date().toISOString();
  say(`${what} …`, '');
  try {
    const isDone = await work();
    const entries = writtenDown(journal);
    const played: Played = {
      what,
      began,
      took: sinceThen(began),
      isDone,
      kept: entries.flatMap((entry) => ('kept' in entry ? [entry.kept] : [])),
      work: entries.flatMap((entry) => ('work' in entry ? [entry.work] : [])),
      ...kind,
    };
    await change({ plays: [...(lastStep()?.plays ?? []), played] });
    if (!isDone) {
      throw new Error(`${what}: it could not be played as it should have been; see above.`);
    }
    return played;
  } finally {
    delete process.env[JOURNAL_VARIABLE];
    delete process.env[PASS_VARIABLE];
    rmSync(own, { recursive: true, force: true });
  }
}

/** Has a command play, within what is left of the approval. */
async function played(what: string, { command, options, needs }: Play, part?: PartPlayed): Promise<Played> {
  const now = Date.now();
  refuse(`${what}: this goes beyond the approval`, beyondApproval(pass, needs, now));
  const { runs } = pass.head.request;
  const work = async (): Promise<boolean> => {
    const code = await ended(command, [
      ...options,
      ...['--minutes', String(Math.floor(timeLeft(pass, now) / 60_000))],
      ...['--by', pass.head.by],
      ...(command === 'match-ups'
        ? ['--most', String(Math.max(0, runs.tacticalCombats - usedRuns(pass, 'tacticalCombats')))]
        : []),
    ]);
    say('');
    return code === 0;
  };
  return await writtenDownOf(what, work, {}, part);
}

/* What is measured */

/** The game as it is, or a Variant with the name by which a command is told of it. */
interface Who {
  readonly tried?: Variant;
  readonly variantOption?: string;
}
const variantGiven = (named: string): Who & { readonly tried: Variant } => ({
  tried: variantWithoutCheat(named, folder),
  variantOption: named,
});

const SIZES: Readonly<Record<Size, string>> = { small: 'the small sample', full: 'the full sample' };

interface Measuring {
  readonly size: Size;
  readonly who: Who;
  /** Those that are played where the folder does not hold them; the others are only told of. */
  readonly played: readonly Tier[];
  /** With other seeds than those of the Balance pass so far. */
  readonly again?: boolean;
}

/** What is asked of a tier, and with what it is played. */
function askedOf(
  tier: Tier,
  { size, who, played: toPlay, again = false }: Measuring,
): Asked & Who & { readonly since: string } {
  const { seed, begun } = pass.head;
  return {
    folder,
    ...who,
    size,
    tiers: [tier],
    since: begun,
    // Campaigns meet the same luck in every step. Combats that would go the same way are taken over with their own seed.
    ...(again
      ? { seed: `${seed}-again` }
      : toPlay.includes(tier) && (tier === '3' || tier === '4')
        ? { seed }
        : {}),
  };
}

/** Those of the tiers to be played that the folder does not hold yet, the quickest first. */
async function missingOf(measuring: Measuring): Promise<readonly Tier[]> {
  const missing: Tier[] = [];
  for (const tier of QUICKEST_FIRST.filter((each) => measuring.played.includes(each))) {
    if (!(await targetsTold(askedOf(tier, measuring))).whole.has(tier)) {
      missing.push(tier);
    }
  }
  return missing;
}

/** Refuses it all before the first run where the approval does not reach to the last one. */
async function refuseBeyond(all: readonly Measuring[]): Promise<void> {
  const needs: Partial<Record<LimitedKind, number>> = {};
  for (const measuring of all) {
    const missing = await missingOf(measuring);
    for (const tier of missing) {
      const own = (await playOf(tier, askedOf(tier, measuring))).needs;
      for (const kind of LIMITED_KINDS) {
        needs[kind] = (needs[kind] ?? 0) + (own[kind] ?? 0);
      }
    }
  }
  if (Object.values(needs).some((need) => need > 0)) {
    refuse('This goes beyond the approval', beyondApproval(pass, needs, Date.now()));
  }
}

/** What is told of some tiers, once whatever the folder does not hold of them has been played. */
async function measured(tiers: readonly Tier[], measuring: Measuring): Promise<TargetsTold> {
  const { size, who } = measuring;
  for (const tier of await missingOf(measuring)) {
    const name = who.tried?.name ?? 'the game as it is';
    await played(
      `${TIERS[tier]}, ${SIZES[size]}, with ${name}`,
      await playOf(tier, askedOf(tier, measuring)),
      { tier, size: SIZES[size] },
    );
  }
  const told: TargetsTold[] = [];
  for (const tier of tiers) {
    told.push(await targetsTold(askedOf(tier, measuring)));
  }
  return {
    lines: told.flatMap(({ lines }) => lines),
    whole: new Set(told.flatMap(({ whole }) => [...whole])),
    campaigns: {
      3: told.flatMap(({ campaigns }) => campaigns[3]),
      4: told.flatMap(({ campaigns }) => campaigns[4]),
    },
    limitCases: told.flatMap(({ limitCases }) => limitCases),
    notes: [...new Set(told.flatMap(({ notes }) => notes))],
    outOfLine: told.flatMap(({ outOfLine }) => outOfLine),
  };
}

/** What was measured as the Balance pass keeps it, beside what an estimate says. */
function toldTargets({ lines }: TargetsTold, tried?: Variant): readonly ToldTarget[] {
  const estimates = estimatesOf(gdrsWith(rulesVariantOf(tried)));
  return lines.map((line) => {
    const { id, by = '', gameBuild } = line;
    const estimate = targetOf(id).tier === '1' ? undefined : estimates.get(id);
    return {
      id,
      by,
      ...(gameBuild === undefined ? {} : { gameBuild }),
      measured: measuredText(line),
      target: targetText(id),
      verdict: verdictText(line),
      ...(estimate === undefined ? {} : { estimated: estimateText(id, estimate) }),
    };
  });
}

const ALL_TIERS = Object.keys(TIERS) as readonly Tier[];
/** BPASS: after a change its tier is measured again, and so is every tier above it. */
const tiersFrom = (tier: Tier): readonly Tier[] => {
  const inOrder: readonly Tier[] = ['limits', '1', '2', '3', '4'];
  return inOrder.slice(inOrder.indexOf(tier));
};

/* The steps */

const nothingYet = { plays: [], told: [], gates: [] } as const;

async function begin(): Promise<void> {
  if (given === undefined) {
    throw new Error('begin takes the file with the Balancing request that the Game designer has approved.');
  }
  const [last] = keptIds(folder, BALANCE_PASSES);
  if (last !== undefined && keptIn(folder, BALANCE_PASSES, last)?.head.ended === null) {
    throw new Error(
      `${keptName(BALANCE_PASSES, last)} is not over yet. An approval holds for one Balance pass.`,
    );
  }
  const asked = requestInText(readFileSync(given, 'utf8'));
  // A further lap of a Balance pass has a name of its own, so that its request has to say which Balance pass it is.
  const request = { ...asked, number: asked.number ?? keptIds(folder, BALANCE_PASSES).length + 1 };
  const now = headNow(values.by);
  pass = {
    head: {
      ...now,
      request,
      seed: now.id.slice(now.id.lastIndexOf('-') + 1),
      targets: targetsNow(),
      tests: testsIn(folder),
      ended: null,
    },
    steps: [],
  };
  await keep();
  report();
}

/** So many kept Tactical combats of usual length are fought again, and each so often when all threads work. */
const TRIED_AGAIN = 4;

async function trial(): Promise<void> {
  await myTurn();
  await takeUp();
  const sample = keptRunNamed(folder, ODDS_SAMPLES);
  const byLength = sample.fights
    .flatMap((fight) => (fight.combat === null ? [] : [{ fight, took: fight.combat.took }]))
    .sort((a, b) => a.took - b.took);
  const from = Math.max(0, Math.floor((byLength.length - TRIED_AGAIN) / 2));
  const jobs = byLength
    .slice(from, from + TRIED_AGAIN)
    .map(({ fight }): TacticalJob => ({ fight: missionFightOf(sample.head, fight), until: Infinity }));
  await during({ kind: 'trial', ...nothingYet }, async () => {
    const speeds: number[] = [];
    for (const threads of [1, FIGHT_THREADS]) {
      const own = Array.from({ length: Math.max(1, Math.round(threads / jobs.length)) }, () => jobs).flat();
      const { work } = await writtenDownOf(
        `${several(own.length, 'kept Tactical combat')} on ${several(threads, 'thread')}`,
        async () => {
          const opened = openThreads<MatchUpDone>(new URL('./match-ups-fight.ts', import.meta.url), threads);
          await opened.run(own, undefined, { kind: 'foughtAgain' });
          await opened.close();
          return true;
        },
      );
      // What the last ones made the other threads wait for says nothing of a long run.
      speeds.push(...work.map(({ jobs: count, busy }) => (60_000 * threads * count) / busy));
    }
    const [alone = 0, together = 0] = speeds;
    await change({ speed: { alone, together, threads: FIGHT_THREADS } });
    say(
      `${together.toFixed(1)} Tactical combats in a minute with ${several(FIGHT_THREADS, 'thread')}, and ${alone.toFixed(1)} with one`,
    );
  });
}

async function measure(): Promise<void> {
  const tiers = values.tiers === undefined ? [] : tiersGiven('tiers', values.tiers);
  const expected = tiers.length === 0 ? undefined : foretold();
  await myTurn();
  await takeUp();
  await during(
    { kind: 'measure', ...nothingYet, ...(expected === undefined ? {} : { expected }) },
    async () => {
      const measuring: Measuring = { size: 'full', who: {}, played: tiers };
      await refuseBeyond([measuring]);
      const told = await measured(ALL_TIERS, measuring);
      await change({ told: toldTargets(told) });
      const { lines, notes, outOfLine } = told;
      say(...targetTable(lines), '', ...notes, ...outOfLine, ...limitCheckLines(folder, told));
    },
  );
}

/** Whether an Odds sample of a name was fought with some values. */
const wasFoughtWith = (sample: string, held: ValueGroups): boolean => {
  const id = keptIds(folder, ODDS_SAMPLES).find((each) => oddsSampleName(each) === sample);
  const head = id === undefined ? undefined : keptIn(folder, ODDS_SAMPLES, id)?.head;
  return head !== undefined && deepEqual(head.variant?.values ?? {}, held);
};

/** Every so many times a Variant that the small sample has dropped is measured in full anyway. */
const CHECKED_EVERY = 3;

/** A Variant, what it is laid beside, and the Balance target that it is to bring closer. */
interface Comparison {
  readonly aim: TargetId;
  readonly own: Who & { readonly tried: Variant };
  readonly beside: Who;
  readonly again?: boolean;
}
type Sample = Extract<GateDone['gate'], Size>;

/** The tiers that a sample tells of, and how each of the two is measured in it. */
function sampleOf(gate: Sample, { aim, own, beside, again = false }: Comparison) {
  const holds = doOddsHold(own.tried);
  const { tier } = targetOf(aim);
  // With Modeled odds, the Missions of a Variant of which these know nothing would go as if nothing were otherwise.
  const tiers = (gate === 'small' ? [tier] : tiersFrom(tier)).filter((each) => each !== '4' || holds);
  const isTouched = ![own, beside].every(({ tried }) => tried === undefined || isFoughtAsInGame(tried));
  const toPlay = tiers.filter((each) => isTouched || again || (each !== '1' && each !== '2'));
  const measuringOf = (who: Who): Measuring => ({ size: gate, who, played: toPlay, again });
  return { tiers, its: measuringOf(beside), ofOwn: measuringOf(own), holds };
}

/** Whether a small sample can tell anything of a Variant. */
const hasSmallSample = ({ aim, own }: Comparison): boolean =>
  targetOf(aim).tier !== '3' || doOddsHold(own.tried);

/** What a sample says of a Variant, and which Balance targets it would lose. */
async function compared(
  gate: Sample,
  comparison: Comparison,
): Promise<{ readonly done: GateDone; readonly lost: readonly string[] }> {
  const { aim, own } = comparison;
  const { tiers, its, ofOwn, holds } = sampleOf(gate, comparison);
  const others = await measured(tiers, its);
  const ones = await measured(tiers, ofOwn);
  await change({ told: toldTargets(ones, own.tried) });
  say(...targetTable(ones.lines), '', ...ones.notes, ...ones.outOfLine, '');
  const [one, other] = [ones, others].map(({ lines }) => lines.find(({ id }) => id === aim));
  const lost = missedBy(ones, others)
    .filter(({ id }) => id !== 'odds-off' || holds)
    .map((line) => `${targetOf(line.id).what}: ${measuredText(line)}, and ${targetText(line.id)} is wanted`);
  return {
    done: {
      gate,
      nearer: nearer(aim, ones, others),
      says: [one, other].map((line) => (line === undefined ? '–' : measuredText(line))).join(', beside '),
    },
    lost,
  };
}

const passed = (gate: GateDone): Promise<void> => change({ gates: [...(lastStep()?.gates ?? []), gate] });

async function tryOut(): Promise<void> {
  const own = variantGiven(needed('variant', 'which Variant is tried'));
  const named = needed(
    'for',
    `which Balance target it is to bring closer: ${Object.keys(TARGETS).join(', ')}`,
  );
  const aim = (Object.keys(TARGETS) as TargetId[]).find((id) => id === named);
  if (aim === undefined) {
    throw new Error(`There is no Balance target ${named}. There are ${Object.keys(TARGETS).join(', ')}.`);
  }
  const beside: Who = values.beside === undefined ? {} : variantGiven(values.beside);
  const expected = foretold();
  await myTurn();
  await takeUp();
  const { tried } = own;
  refuse(`${tried.name} may not be tried`, [
    ...refusalsOf(tried, pass.head.request, wasFoughtWith),
    ...reasonsToStop(pass, tried),
    ...(beside.tried === undefined ||
    pass.steps.some(
      ({ verdict, variant }) => verdict === 'kept' && deepEqual(variant?.values, beside.tried?.values),
    )
      ? []
      : [`${beside.tried.name} was not kept before, so nothing is laid beside it.`]),
    ...(targetOf(aim).tier === '4' && !doOddsHold(tried)
      ? [
          'The odds know nothing of what it changes in a fight, so no whole Campaigns can be played with it. The Odds model has to learn with it first: learn.',
        ]
      : []),
  ]);
  const warning = warningOf(tried);
  if (warning !== null) {
    say(warning, '');
  }
  await during(
    {
      kind: 'try',
      ...nothingYet,
      expected,
      variant: tried,
      aim,
      ...(beside.tried === undefined ? {} : { beside: beside.tried }),
    },
    async () => {
      const dropped = (because: string): Promise<void> => change({ verdict: 'dropped', because });
      const [gdrs, gdrsBeside] = [own, beside].map((each) => gdrsWith(rulesVariantOf(each.tried)));
      const estimate = byEstimate(aim, gdrs ?? gdrsWith(undefined), gdrsBeside ?? gdrsWith(undefined));
      await passed(estimate);
      if (estimate.nearer === 'farther') {
        return await dropped('An estimate already says that it makes things worse.');
      }
      const comparison: Comparison = { aim, own, beside };
      const samples: readonly Sample[] = hasSmallSample(comparison) ? ['small', 'full'] : ['full'];
      await refuseBeyond(
        samples.flatMap((gate) => {
          const { its, ofOwn } = sampleOf(gate, comparison);
          return [its, ofOwn];
        }),
      );
      if (samples.includes('small')) {
        const { done } = await compared('small', comparison);
        await passed(done);
        const dropsBefore = pass.steps
          .flatMap(({ gates }) => gates)
          .filter(({ gate, nearer: is }) => gate === 'small' && is === 'farther').length;
        if (done.nearer === 'farther' && dropsBefore % CHECKED_EVERY !== 0) {
          return await dropped('It is clearly worse in a small sample.');
        }
        if (done.nearer === 'farther') {
          say('It is measured in full anyway, to find out whether the small sample is too strict.', '');
        }
      }
      const { done, lost } = await compared('full', comparison);
      await passed(done);
      return done.nearer !== 'closer'
        ? await dropped('The full sample does not show that it helps.')
        : lost.length > 0
          ? await dropped(`It helps, but other Balance targets are missed with it. ${lost.join('. ')}.`)
          : await change({ verdict: 'kept', because: 'It helps, and no other Balance target is lost.' });
    },
  );
  tellVerdict();
}

function tellVerdict(): void {
  const { variant, verdict, gates = [], because } = lastStep() ?? {};
  say(
    `${variant?.name ?? ''}: ${verdict ?? 'not over'}. ${because ?? ''}`,
    ...indented(gates.map(({ gate, nearer: is, says }) => `${gate}: ${is}. ${says}`)),
  );
}

async function learn(): Promise<void> {
  const own = variantGiven(needed('variant', 'with which Variant the Odds model learns'));
  const fights = countOption('fights', values.fights);
  const expected = foretold();
  await myTurn();
  await takeUp();
  const { tried, variantOption = '' } = own;
  refuse(`${tried.name} may not be tried`, [
    ...refusalsOf(tried, pass.head.request, wasFoughtWith),
    ...reasonsToStop(pass, tried),
    ...(doOddsHold(tried) ? ['The odds hold with it, so there is nothing to learn anew.'] : []),
  ]);
  await during({ kind: 'learn', ...nothingYet, expected, variant: tried }, async () => {
    const { kept } = await played(`An Odds sample with ${tried.name}`, {
      command: 'odds-sample',
      options: [
        ...['--why', `The Odds model with ${tried.name}`, '--fights', String(fights)],
        ...['--variant', variantOption, '--folder', folder],
      ],
      needs: { tacticalCombats: fights },
    });
    const [sample = ''] = kept;
    const out = mkdtempSync(join(tmpdir(), 'balance-pass-'));
    try {
      await writtenDownOf(
        `Finding the numbers in ${sample}`,
        async () => {
          const options = [sample, '--variant', variantOption, '--out', out, '--folder', folder];
          return (await ended('odds-fit', options)) === 0;
        },
        { findsNumbers: true },
      );
      const learned: Variant = {
        ...tried,
        name: `${tried.name}-${sample.slice(sample.indexOf('-') + 1)}`,
        values: { ...tried.values, ...numbersIn(out) },
      };
      mkdirSync(join(folder, VARIANTS_FOLDER), { recursive: true });
      writeFileSync(join(folder, VARIANTS_FOLDER, variantFileName(learned.name)), textOfVariant(learned));
      await change({ because: `Its numbers are in the Variant ${learned.name}.` });
      say('', `The Variant ${learned.name} has them beside the values of ${tried.name}.`);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
}

/** The groups of the learned numbers in the files that `npm run odds:fit` writes, as a Variant holds them. */
const numbersIn = (from: string): ValueGroups =>
  Object.fromEntries(
    LEARNED.map((group) => {
      const {
        id: _id,
        type: _type,
        ...held
      } = parse(readFileSync(join(from, `${group}.yaml`), 'utf8')) as ValueGroups[string];
      return [group, held];
    }),
  );

async function confirm(): Promise<void> {
  const own = variantGiven(needed('variant', 'which Variant is played once more'));
  const expected = foretold();
  await myTurn();
  await takeUp();
  const before = pass.steps.findLast(
    ({ verdict, variant }) => verdict === 'kept' && deepEqual(variant?.values, own.tried.values),
  );
  const aim = before?.aim;
  if (before === undefined || aim === undefined) {
    throw new Error(`${own.tried.name} was not kept in this Balance pass, so there is nothing to confirm.`);
  }
  const { beside: laid } = before;
  if (laid !== undefined && values.beside === undefined) {
    throw new Error(`It was laid beside ${laid.name}, so name that again with --beside.`);
  }
  const beside: Who = values.beside === undefined ? {} : variantGiven(values.beside);
  await during(
    {
      kind: 'confirm',
      ...nothingYet,
      expected,
      variant: own.tried,
      aim,
      ...(laid === undefined ? {} : { beside: laid }),
    },
    async () => {
      const comparison: Comparison = { aim, own, beside, again: true };
      const { its, ofOwn } = sampleOf('full', comparison);
      await refuseBeyond([its, ofOwn]);
      const { done, lost } = await compared('full', comparison);
      await passed(done);
      await change(
        done.nearer === 'closer' && lost.length === 0
          ? { verdict: 'confirmed', because: 'It also helps with other seeds.' }
          : {
              verdict: 'not confirmed',
              because:
                lost.length > 0
                  ? `Other Balance targets are missed with it. ${lost.join('. ')}.`
                  : 'With other seeds it does not show that it helps.',
            },
      );
    },
  );
  tellVerdict();
}

async function wait(): Promise<void> {
  const expected = needed('why', 'for what the Game designer is waited for');
  await takeUp();
  pass = {
    ...pass,
    steps: [
      ...pass.steps,
      { kind: 'wait', began: new Date().toISOString(), took: 0, state: 'on', expected, ...nothingYet },
    ],
  };
  await keep();
}

async function end(): Promise<void> {
  await takeUp();
  pass = { ...pass, head: { ...pass.head, ended: new Date().toISOString() } };
  await keep();
  report();
}

function report(): void {
  say(...reportLines(pass, Date.now()));
}

const STEPS: Readonly<Record<string, () => Promise<void>>> = {
  begin,
  trial,
  measure,
  try: tryOut,
  learn,
  confirm,
  wait,
  end,
};
const step = asked === undefined || !Object.hasOwn(STEPS, asked) ? undefined : STEPS[asked];
if (step === undefined) {
  pass = keptRunNamed(folder, BALANCE_PASSES, asked);
  const last = lastStep();
  if (last?.state === 'on' && last.kind === 'wait') {
    pass = { ...pass, steps: [...pass.steps.slice(0, -1), { ...last, took: sinceThen(last.began) }] };
  }
  report();
} else {
  try {
    await step();
  } catch (error) {
    if (!(error instanceof Refusal)) {
      throw error;
    }
    console.error(error.message);
    process.exitCode = 1;
  }
}
