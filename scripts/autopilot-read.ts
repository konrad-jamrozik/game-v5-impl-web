/**
 * ASIM, Keeping: reads what the Autopilot simulator of the game wrote into a folder of this computer, and tells it in
 * text: the launches with their Autopilot runs, the Combats of a run, and the What-ifs. So the Game designer names what
 * they saw, by the names and the addresses that the game gives them, and somebody else, e.g. an LLM, looks into it.
 *
 * Usage:
 *   npm run autopilot:read                     what the folder holds, that made last first
 *   npm run autopilot:read -- k3f9             a launch: what its runs came to all together, and one by one
 *   npm run autopilot:read -- k3f9 m2x1        two launches beside each other, and where chance does not explain the gap
 *   npm run autopilot:read -- k3f9-7           an Autopilot run: how it went, and its Combats in their order
 *   npm run autopilot:read -- k3f9-7/12        a Combat of a run, and how it left everybody
 *   npm run autopilot:read -- p2w8             a What-if: what its Combats came to, all together and one by one
 *   npm run autopilot:read -- p2w8/T7          a Combat of a What-if
 *   npm run autopilot:read -- "<address>"      any of them by the address at which the game opens it
 *
 * - `--folder <folder>`: the folder that was chosen in the game; `recordings-folder.ts` says where it is looked for
 *   without it.
 * - `--runs`: the runs of a launch one by one also where they are more than 50.
 * - `--turns`: a run Turn by Turn as well.
 * - `--log`: what went on in a Combat, as it went, and whether the code of this checkout fights it the same, or else from
 *   when on it goes otherwise. Where the Combat is not kept from beginning to end, it tells how the code here fights it.
 * - `--json`: what is named as the JSON that its file holds, for a script that computes with it.
 *
 * `npm run ai:flag` and `npm run ai:look -- --recording` take the name of a Tactical combat too, e.g. `k3f9-7/12@57.5`
 * for the time 57.5 TU of it, and tell who stood where and why they decided as they did.
 */
import { parseArgs } from 'node:util';
import { AUTOPILOT_AIS } from '../src/ai/index.ts';
import {
  TIME_UNIT,
  decodeTacticalSetupSeed,
  fightAgain,
  tacticalCombatResultOf,
  type QuickCombatReport,
  type TacticalCombatantSetup,
} from '../src/engine/index.ts';
import { bootstrapGdrCatalog } from '../src/gdr/index.ts';
import {
  MEASURES,
  endsOf,
  fateOf,
  healthLostOf,
  roundsOf,
  spreadOf,
  type Measure,
} from '../src/simulators/runs/comparing.ts';
import { otherwiseFrom } from '../src/simulators/recordings/seen.ts';
import { quickOtherwiseFrom, quickSeen, tacticalSeen } from '../src/simulators/runs/fighting.ts';
import { RUNS_FOLDER, fileNameOf, type KeptHead } from '../src/simulators/runs/run-files.ts';
import { digestOf, type RunDigest } from '../src/simulators/runs/summary.ts';
import {
  durationText,
  endLine,
  factionCardsOf,
  missionDetails,
  playedWithFacts,
  several,
  shareText,
  speedUpText,
  standingText,
  statGroupsOf,
  textOf,
} from '../src/web/autopilot-runs/run-lines.ts';
import {
  CONDITIONS,
  COMBAT_KINDS,
  COMBAT_KIND_NAMES,
  endOfResult,
  gainOf,
  sameEnd,
  setupOf,
  shortRunId,
  type CombatEnd,
  type CombatKind,
  type LaunchHead,
  type PersonAfter,
  type Run,
  type RunCombat,
  type RunHead,
} from '../src/simulators/runs/run.ts';
import {
  GAP_KEY,
  cellText,
  leftOutText,
  summaryTables,
  type Side,
  type SummaryTable,
} from '../src/web/autopilot-runs/summary-lines.ts';
import {
  combatLine,
  countsText,
  gapsOf,
  namesText,
  valueText,
  verdictsOf,
} from '../src/web/autopilot-runs/what-if-lines.ts';
import { combatCalled, type WhatIf, type WhatIfHead } from '../src/simulators/runs/what-if.ts';
import { logLines } from '../src/web/tactical-combat/combat-model.ts';
import { decimalText, groupDigits, wholeText } from '../src/web/format.ts';
import { attackFateText, attackOddsText, attackResultText } from '../src/web/quick-combat/attack-list.ts';
import { buildReplay } from '../src/web/quick-combat/replay.ts';
import { momentText, whenText } from '../src/web/recordings/recording-lines.ts';
import { statesSeen } from '../src/web/recordings/states-seen.ts';
import { answered, openArena, type Arena } from '../src/web/tactics/test-fights.ts';
import {
  filesIn,
  keptNamed,
  mapNameOf,
  readHead,
  readKept,
  seenKept,
  type FoundKept,
  type KeptCombat,
} from './autopilot-files.ts';
import { buildHere } from './build-here.ts';
import { recordingsFolder } from './recordings-folder.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    folder: { type: 'string' },
    runs: { type: 'boolean', default: false },
    turns: { type: 'boolean', default: false },
    log: { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
  },
});
const say = (...lines: readonly string[]): void => {
  console.log(lines.join('\n'));
};

const gdrs = bootstrapGdrCatalog();
const roundTime = gdrs.tacticalCombatParameters.phaseTime;
const aiName = (ai: string): string => AUTOPILOT_AIS.find(({ id }) => id === ai)?.name ?? ai;

/** Rows of cells as lines whose columns stand under each other; those in `right` end where the others end. */
function columns(rows: readonly (readonly string[])[], right: readonly number[] = []): string[] {
  const widths = rows.reduce<number[]>((most, row) => {
    row.forEach((cell, place) => {
      most[place] = Math.max(most[place] ?? 0, cell.length);
    });
    return most;
  }, []);
  return rows.map((row) =>
    row
      .map((cell, place) =>
        right.includes(place) ? cell.padStart(widths[place] ?? 0) : cell.padEnd(widths[place] ?? 0),
      )
      .join('  ')
      .trimEnd(),
  );
}
const indented = (lines: readonly string[]): string[] => lines.map((line) => `  ${line}`);

/* Lists */

const kindsFought = (kind: CombatKind): string => `${COMBAT_KIND_NAMES[kind]}s`;

const launchLine = (launch: LaunchHead): string =>
  [
    whenText(launch.begun),
    shortRunId(launch.id),
    `${several(launch.runs, 'Autopilot run')} with ${kindsFought(launch.combats)}`,
    ...playedWithFacts(launch).map(({ text }) => text),
    aiName(launch.ai),
    `Game build ${launch.gameBuild}`,
  ].join(' · ');

/** What the Variant changes with which something was played; nothing for the game as it is. */
const variantLines = ({ variant }: Pick<LaunchHead, 'variant'>): readonly string[] =>
  variant === undefined
    ? []
    : playedWithFacts({ variant }).flatMap(({ text, help }) => [
        `Variant ${text}`,
        ...indented(help.split('\n')),
      ]);

/** Who launched runs by a command, and what for; null for those of the Autopilot simulator. */
const launchedBy = ({ by, why }: LaunchHead): string | null =>
  by === undefined ? null : `Launched by ${by}${why === undefined ? '' : `: ${why}`}`;

/** What the runs of a launch gained by going on at once; null where that was not measured. */
function gainLine({ times, runs }: LaunchHead): string | null {
  const gain = times === null ? null : gainOf(times, runs);
  return times === null || gain === null
    ? null
    : [
        `Over in ${durationText(times.elapsed)} with ${several(times.threads, 'thread')}, one by one in ${durationText(times.alone ?? 0)}`,
        `saved ${durationText(Math.max(0, gain.saved))}`,
        `speed-up ${speedUpText(gain.speedUp)}`,
        `efficiency ${shareText(gain.efficiency, 1)}${gain.perThread === null ? '' : `, or ${shareText(gain.perThread, 1)} per thread`}`,
      ].join(', ');
}

const runRow = (run: RunHead): readonly string[] => [
  shortRunId(run.id),
  standingText(run),
  countsText(run.outcomes),
  `seed ${run.seed}`,
  run.replayOf === null
    ? ''
    : `plays ${shortRunId(run.replayOf.run)} again${run.replayOf.otherwiseFrom === null ? '' : `, otherwise from Turn ${run.replayOf.otherwiseFrom} on`}`,
  run.failure ?? '',
];

const whatIfLine = ({ id, begun, asked, setup, outcomes }: WhatIfHead): string =>
  [
    whenText(begun),
    shortRunId(id),
    `of ${shortRunId(asked.run)}/${asked.n} ${asked.name}`,
    ...COMBAT_KINDS.filter((kind) => setup.counts[kind] > 0).map(
      (kind) => `${several(setup.counts[kind], COMBAT_KIND_NAMES[kind])}: ${countsText(outcomes[kind])}`,
    ),
  ].join(' · ');

/** The heads of all files of a folder, and the names of those that cannot be read. */
function headsIn(folder: string): {
  readonly heads: readonly KeptHead[];
  readonly unread: readonly string[];
} {
  const heads: KeptHead[] = [];
  const unread: string[] = [];
  for (const file of filesIn(folder)) {
    const head = readHead(folder, file);
    if (head === null) {
      unread.push(file.name);
    } else {
      heads.push(head);
    }
  }
  return { heads, unread };
}

const headsOf = <Kind extends KeptHead['kind']>(
  heads: readonly KeptHead[],
  kind: Kind,
): readonly KeptHead<Kind>['head'][] =>
  heads.flatMap((each) => (each.kind === kind ? [each.head as KeptHead<Kind>['head']] : []));

/** From how many runs on the list of the folder tells only how often a launch came to each end. */
const MANY_IN_LIST = 10;
/** The same for the launch by itself, unless all of its runs are asked for. */
const MANY = 50;

/** How often some runs came to each end, e.g. "Victory 12, Defeat 7, stopped 1". */
function endsText(runs: readonly RunHead[]): string {
  const counts = new Map<string, number>();
  for (const { state, ending } of runs) {
    const end = ending?.ending ?? state;
    counts.set(end, (counts.get(end) ?? 0) + 1);
  }
  return [...counts].map(([end, count]) => `${end} ${count}`).join(', ');
}

function tellLaunchInList(launch: LaunchHead, runs: readonly RunHead[]): void {
  const own = runs.filter((run) => run.launch === launch.id);
  say(
    launchLine(launch),
    ...indented([launchedBy(launch), gainLine(launch)].filter((line) => line !== null)),
    ...indented(own.length > MANY_IN_LIST ? [endsText(own)] : columns(own.map(runRow))),
  );
}

/* What the runs of a launch came to, all together */

/** The runs of a launch, each reduced to its digest as soon as it was read. */
function runsOf(
  folder: string,
  launch: LaunchHead,
): { readonly heads: readonly RunHead[]; readonly digests: readonly RunDigest[] } {
  const heads: RunHead[] = [];
  const digests: RunDigest[] = [];
  for (const file of filesIn(folder)) {
    if (file.kind === 'run' && file.id.startsWith(`${launch.id}-`)) {
      const kept = readKept(folder, file);
      if (kept?.kind === 'run') {
        heads.push(kept.head);
        digests.push(digestOf(kept));
      }
    }
  }
  return { heads, digests };
}

function tableLines({ title, help, columns: heads, rows }: SummaryTable): readonly string[] {
  const right = heads.flatMap(({ words }, place) => (words === true ? [] : [place]));
  const heading = heads.map(({ name, side }) => (side === undefined ? name : `${side} ${name}`));
  return [
    title,
    `  ${help}`,
    ...indented(columns([heading, ...rows.map((cells) => cells.map(cellText))], right)),
  ];
}

/** One launch, or two of them beside each other. */
function tellLaunches(folder: string, launches: readonly LaunchHead[]): void {
  const sides = launches.map((launch) => {
    const { heads, digests } = runsOf(folder, launch);
    const work = heads.reduce((sum, { ms }) => sum + ms.turns + ms.combats, 0);
    const side: Side = { name: shortRunId(launch.id), digests };
    say(
      launchLine(launch),
      ...indented(
        [
          launchedBy(launch),
          ...variantLines(launch),
          gainLine(launch),
          heads.length === 0 ? null : `The computer worked ${durationText(work / heads.length)} on a run`,
          leftOutText(side),
        ].filter((line) => line !== null),
      ),
      '',
    );
    return { side, heads };
  });
  if (sides.length > 1) {
    say(GAP_KEY, '');
  }
  for (const table of summaryTables(sides.map(({ side }) => side))) {
    say(...tableLines(table), '');
  }
  for (const { side, heads } of sides) {
    if (heads.length <= MANY || values.runs) {
      say(`The runs of ${side.name}`, ...indented(columns(heads.map(runRow))), '');
    } else {
      say(`The ${groupDigits(heads.length)} runs of ${side.name} one by one: --runs`, '');
    }
  }
}

function tellFolder(folder: string): void {
  const { heads, unread } = headsIn(folder);
  const [launches, runs, whatIfs] = [
    headsOf(heads, 'launch'),
    headsOf(heads, 'run'),
    headsOf(heads, 'whatIf'),
  ];
  say(
    `${several(launches.length, 'launch', 'launches')} with ${several(runs.length, 'Autopilot run')}, and ${several(whatIfs.length, 'What-if')} in ${folder}, folder ${RUNS_FOLDER}`,
  );
  for (const launch of launches) {
    say('');
    tellLaunchInList(launch, runs);
  }
  // A run whose launch was deleted, or not written, still is one.
  const alone = runs.filter((run) => !launches.some(({ id }) => id === run.launch));
  if (alone.length > 0) {
    say('', 'Autopilot runs whose launch is not here', ...indented(columns(alone.map(runRow))));
  }
  if (whatIfs.length > 0) {
    say('', 'What-ifs', ...whatIfs.map(whatIfLine));
  }
  if (unread.length > 0) {
    say('', `Not read, since they are damaged or of another format: ${unread.join(', ')}`);
  }
}

/* An Autopilot run */

const combatRow = ({ n, turn, name, faction, kind, end, ratings }: RunCombat): readonly string[] => [
  String(n),
  `T${turn}`,
  [name, faction, kind].filter((part) => part !== '').join(' · '),
  `${end.agents.length} v ${end.enemies.length}`,
  `${groupDigits(ratings.start.agents)} v ${groupDigits(ratings.start.enemies)}`,
  endLine(end, roundsOf(end, roundTime)),
];

/** A run Turn by Turn, by what the charts of the game read of it. */
function turnLines({ body: { turns } }: Run): string[] {
  const heading = ['Turn', 'Panic', 'Money', 'Funding', 'Income', 'Upkeep', 'Agents', 'Rating', 'Deployable'];
  const rows = turns.map(({ entry: { turn, turnEnd, report }, panicAfterHundredths }) => [
    String(turn),
    `${decimalText(panicAfterHundredths)}%`,
    ...[
      turnEnd.money,
      turnEnd.funding,
      report.income,
      report.upkeep,
      turnEnd.servingAgents,
      turnEnd.servingCombatRating,
      turnEnd.deployableCombatRating,
    ].map((value) => groupDigits(value)),
  ]);
  return columns(
    [heading, ...rows],
    heading.map((_, place) => place),
  );
}

function tellRun(folder: string, run: Run): void {
  const { head, body } = run;
  const { stats, game, combats } = body;
  const name = shortRunId(head.id);
  const launch = readKept(folder, { name: fileNameOf('launch', head.launch) });
  const launched = launch?.kind === 'launch' ? launchedBy(launch.head) : null;
  say(
    `Autopilot run ${name}, ID ${head.id}`,
    standingText(head) + (head.failure === null ? '' : `: ${head.failure}`),
    `Seed ${head.seed} · ${kindsFought(head.combats)} · ${aiName(head.ai)} · Game build ${head.gameBuild} · ended ${whenText(head.ended)}`,
    ...(launched === null ? [] : [launched]),
    ...variantLines(head),
    `Campaign setup seed: ${head.campaignSetupSeed}`,
    `The computer worked on it for ${durationText(head.ms.turns + head.ms.combats)}${head.ms.combats === 0 ? '' : `, ${durationText(head.ms.combats)} of that on its Tactical combats`}.`,
    ...(head.replayOf === null
      ? []
      : [
          `It plays ${shortRunId(head.replayOf.run)} again${head.replayOf.otherwiseFrom === null ? '' : `, and goes otherwise from Turn ${head.replayOf.otherwiseFrom} on`}.`,
        ]),
  );
  if (stats !== null) {
    say('', 'The Agency at the end');
    for (const { name: group, lines } of statGroupsOf(stats, body)) {
      say(
        ...indented([group, ...indented(columns(lines.map(({ label, parts }) => [label, textOf(parts)])))]),
      );
    }
    say('', 'What a Winning team needs against each Faction, ✓ where the Agency has it');
    say(
      ...indented(
        columns(
          factionCardsOf(stats, game).map(({ name: faction, next, level, checks }) => [
            faction,
            `${next.text}${level === null ? '' : `, Initiative operation level ${level}`}`,
            ...checks.map(({ label, parts, holds }) => `${holds ? '✓' : '✗'} ${label} ${textOf(parts)}`),
          ]),
        ),
      ),
    );
  }
  if (values.turns) {
    say('', 'Turn by Turn, as each ended', ...indented(turnLines(run)));
  }
  say(
    '',
    `${several(combats.length, 'Combat')}, by number, Turn, Mission, Agents v Enemies, Combat ratings, and end`,
    ...indented(columns(combats.map(combatRow), [0])),
    '',
    `One of them: npm run autopilot:read -- ${name}/${combats[0]?.n ?? 1}. ${values.turns ? '' : 'Turn by Turn: --turns.'}`,
  );
}

/* A Combat */

const carried = ({ weapon, armor, explosives = {} }: TacticalCombatantSetup): string =>
  [
    gdrs.weapons.get(weapon)?.name ?? weapon,
    gdrs.armors.get(armor)?.name ?? armor,
    ...Object.entries(explosives).map(
      ([id, count]) => `${count} × ${gdrs.explosives.find((explosive) => explosive.id === id)?.name ?? id}`,
    ),
  ].join(', ');

const CONDITION_NAMES = {
  ableToFight: 'Able to fight',
  incapacitated: 'Incapacitated',
  dead: 'dead',
} as const;

function personRow(setup: TacticalCombatantSetup | undefined, person: PersonAfter): readonly string[] {
  const [condition, health, taken, dealt] = person;
  return [
    setup?.name ?? '?',
    setup === undefined ? '' : carried(setup),
    CONDITION_NAMES[CONDITIONS[condition] ?? 'dead'],
    `Health ${wholeText(health)}`,
    `lost ${wholeText(taken)}, ${shareText(healthLostOf([person]))}`,
    `did ${wholeText(dealt)}`,
  ];
}

/** How the code here fights a Combat once more: how it ends, or why it cannot. */
type FoughtHere = { readonly end: CombatEnd } | { readonly refused: string };

/**
 * What the code here makes of a Combat. `from` is from when on it fights it otherwise than it went, e.g. "from 57 TU on";
 * null where it does not, or where only the end of the Combat is known.
 */
function comparedLine({ end }: KeptCombat, here: FoughtHere, from: string | null): string {
  const { name, changed } = buildHere();
  const code = `The code here, ${name}${changed ? ' with changes that are not committed' : ''},`;
  if ('refused' in here) {
    return `${code} cannot fight it again: ${here.refused}`;
  }
  return from === null && sameEnd(here.end, end)
    ? `${code} fights it just as it went.`
    : `${code} fights it otherwise${from === null ? '' : ` ${from}`}: ${endLine(here.end, roundsOf(here.end, roundTime))}.`;
}

const NOT_KEPT = 'It is not kept from beginning to end, so this is how the code here fights it.';

/** What went on in a Tactical combat. */
async function tellTacticalLog(folder: string, combat: KeptCombat): Promise<void> {
  const { tools, pieces } = await openArena();
  const { end, setupSeed, wholeName } = combat;
  const held = answered(decodeTacticalSetupSeed(setupSeed));
  const bytes = seenKept(folder, wholeName);
  const seen = bytes === null ? null : await tacticalSeen(bytes);
  const fought = fightAgain(held, { trace: true });
  const here = fought.ok ? fought.value : null;
  const time = seen === null || here === null ? null : otherwiseFrom(seen, here);
  const went = seen === null ? null : (statesSeen(tools, pieces, held, seen, end.time)?.(end.time) ?? null);
  const shown = went ?? here;
  say(
    '',
    comparedLine(
      combat,
      fought.ok
        ? { end: endOfResult(tacticalCombatResultOf(fought.value)) }
        : { refused: fought.error.message },
      time === null ? null : `from ${momentText(time)} on`,
    ),
  );
  if (shown === null) {
    return;
  }
  say('', `The Tactical log, by the time in TU.${went === null ? ` ${NOT_KEPT}` : ''}`);
  say(
    ...logLines(shown, pieces).map(
      ({ time: at, text }) =>
        `${(at / TIME_UNIT).toFixed(1).padStart(7)} · ${text.slice(text.indexOf('·') + 2)}`,
    ),
  );
}

/** What went on in a Quick combat. */
async function tellQuickLog(folder: string, combat: KeptCombat): Promise<void> {
  const arena = await openArena();
  const { setupSeed, wholeName } = combat;
  const bytes = seenKept(folder, wholeName);
  const went = bytes === null ? null : await quickSeen(bytes);
  const fought = arena.tools.fightQuickCombat(setupSeed);
  const round = went === null || !fought.ok ? null : quickOtherwiseFrom(went, fought.value);
  const shown = went ?? (fought.ok ? fought.value : null);
  say(
    '',
    comparedLine(
      combat,
      fought.ok ? { end: endOfResult(fought.value.result) } : { refused: fought.error.message },
      round === null ? null : `from Combat round ${round} on`,
    ),
  );
  if (shown !== null) {
    say('', `Its attacks, by Combat round.${went === null ? ` ${NOT_KEPT}` : ''}`);
    tellAttacks(arena, shown);
  }
}

function tellAttacks({ tools, content }: Arena, report: QuickCombatReport): void {
  const replay = buildReplay(report, {
    ...answered(tools.getContent()),
    explosives: content.explosives,
  });
  const name = (place: number): string => {
    const { side, fullName } = replay.figures[place] ?? { side: 'agents', fullName: '?' };
    return `${side === 'agents' ? 'Agent' : 'Enemy'} ${fullName}`;
  };
  replay.rounds.forEach(({ distance, ratings }, place) => {
    say(
      `Combat round ${place + 1}, ${Math.round(distance)} Tiles apart, Combat ratings at its end ${groupDigits(ratings.agents)} v ${groupDigits(ratings.enemies)}`,
    );
    replay.attacks.forEach((attack, index) => {
      if (attack.round === place + 1) {
        const fate = attackFateText(replay, index);
        say(
          `  ${name(attack.by)} → ${name(attack.target)}: ${attackOddsText(replay, index)}; ${attackResultText(replay, index)}${fate === null ? '' : `; ${fate}`}`,
        );
      }
    });
  });
}

async function tellCombat(folder: string, { kept }: FoundKept, combat: KeptCombat): Promise<void> {
  const { shortName, kind, setupSeed, end, ofRun, gameBuild } = combat;
  const setup = setupOf(setupSeed);
  const asked = kept.kind === 'whatIf' ? kept.head.asked : null;
  const map = setup === null ? '' : typeof setup.map === 'string' ? mapNameOf(setup.map) : setup.map.name;
  const side = (of: 'agents' | 'enemies'): string[] =>
    indented(columns(end[of].map((person, place) => personRow(setup?.[of][place], person))));
  say(
    `${shortName}, a ${COMBAT_KIND_NAMES[kind]} on ${map}: ${asked?.name ?? ofRun?.name ?? ''}`,
    ofRun === null
      ? `Of the What-if ${shortRunId(kept.head.id)}, which fights ${shortRunId(asked?.run ?? '')}/${asked?.n ?? 0} of Turn ${asked?.turn ?? 0} again`
      : `${missionDetails(ofRun)} · the Mission was ${ofRun.result}`,
    `${endLine(end, roundsOf(end, roundTime))}, after ${end.time / TIME_UNIT} TU`,
    ...(ofRun === null
      ? []
      : [
          `Combat ratings: Agents ${groupDigits(ofRun.ratings.start.agents)} to ${groupDigits(ofRun.ratings.end.agents)}, Enemies ${groupDigits(ofRun.ratings.start.enemies)} to ${groupDigits(ofRun.ratings.end.enemies)}`,
        ]),
    '',
    `${several(end.agents.length, 'Agent')}: what they carried, their condition at the end, the Health that was left, that they lost, and that they took from the Enemies`,
    ...side('agents'),
    '',
    several(end.enemies.length, 'Enemy', 'Enemies'),
    ...side('enemies'),
    '',
    `Seed ${setup?.seed ?? '?'} · fought by the Game build ${gameBuild}`,
    `Tactical setup seed: ${setupSeed}`,
  );
  if (values.log) {
    await (kind === 'tactical' ? tellTacticalLog : tellQuickLog)(folder, combat);
    return;
  }
  say('', `What went on in it: npm run autopilot:read -- ${shortName} --log`);
  if (kind === 'tactical') {
    say(
      `Who stood where at a time in TU, and why somebody decided so: npm run ai:flag -- ${shortName}@50 --who agents-1`,
    );
  }
}

/* A What-if */

/** How a measure came out for one kind: the least, the quarters, the median, the most, and the mean. */
function spreadRow(whatIf: WhatIf, measure: Measure, kind: CombatKind): readonly string[] | null {
  const spread = spreadOf(endsOf(whatIf.body.combats, kind).map((end) => measure.of(end, roundTime)));
  const text = (value: number): string => valueText(measure, Math.round(value * 100) / 100);
  return spread === null
    ? null
    : [
        measure.name,
        COMBAT_KIND_NAMES[kind],
        ...[
          spread.least,
          spread.lowerQuarter,
          spread.median,
          spread.upperQuarter,
          spread.most,
          spread.mean,
        ].map(text),
        kind === whatIf.head.asked.kind
          ? `in the run ${text(measure.of(whatIf.head.asked.end, roundTime))}`
          : '',
      ];
}

/** What became of each Agent, for each kind of Combat. */
function agentRows({ head, body }: WhatIf): string[][] {
  const agents = setupOf(head.setup.setupSeed)?.agents ?? [];
  return agents.map((agent, place) => [
    agent.name,
    carried(agent),
    ...COMBAT_KINDS.flatMap((kind) => {
      const fate = fateOf(endsOf(body.combats, kind), place);
      return fate === null
        ? []
        : [
            `${COMBAT_KIND_NAMES[kind]}s: dead ${shareText(fate.dead)}, Incapacitated ${shareText(fate.incapacitated)}, Health lost ${shareText(fate.healthLost)}`,
          ];
    }),
  ]);
}

function tellWhatIf(whatIf: WhatIf): void {
  const { head, body } = whatIf;
  const { asked, setup } = head;
  const name = shortRunId(head.id);
  const gaps = gapsOf(body.combats, roundTime);
  say(
    `What-if ${name}, ID ${head.id}, begun ${whenText(head.begun)} with the Game build ${head.gameBuild}`,
    `It fights ${shortRunId(asked.run)}/${asked.n} again: ${asked.name} in Turn ${asked.turn}, a ${COMBAT_KIND_NAMES[asked.kind]}: ${endLine(asked.end, roundsOf(asked.end, roundTime))}`,
    ...COMBAT_KINDS.filter((kind) => setup.counts[kind] > 0).map(
      (kind) => `${several(setup.counts[kind], COMBAT_KIND_NAMES[kind])}: ${countsText(head.outcomes[kind])}`,
    ),
    `Seed ${setup.seed}, with the number of the Combat after it`,
    '',
    ...verdictsOf(asked, body.combats, roundTime).flatMap(({ title, text }) => [title, `  ${text}`]),
    '',
    'The measures: least, lower quarter, median, upper quarter, most, mean',
    ...indented(
      columns(
        MEASURES.flatMap((measure) =>
          COMBAT_KINDS.map((kind) => spreadRow(whatIf, measure, kind)).filter((row) => row !== null),
        ),
        [2, 3, 4, 5, 6, 7],
      ),
    ),
    ...(gaps.length === 0
      ? []
      : [
          `The two kinds differ for certain in: ${
            gaps
              .filter(({ difference }) => difference === 'certain')
              .map(({ measure }) => measure.name)
              .join(', ') || 'nothing'
          }; probably in: ${
            gaps
              .filter(({ difference }) => difference === 'probable')
              .map(({ measure }) => measure.name)
              .join(', ') || 'nothing'
          }`,
        ]),
    '',
    'What became of each Agent',
    ...indented(columns(agentRows(whatIf))),
    '',
    `The Combats, ${namesText(whatIf)}`,
    ...indented(body.combats.map((combat) => combatLine(head.id, combat, roundTime))),
    '',
    ...body.combats
      .slice(0, 1)
      .map((first) => `One of them: npm run autopilot:read -- ${name}/${combatCalled(first)}`),
  );
}

/* What is asked for */

const folder = recordingsFolder(values.folder);
const [name, other] = positionals;
if (name === undefined) {
  tellFolder(folder);
} else if (other !== undefined) {
  tellLaunches(
    folder,
    [name, other].map((each) => {
      const { kept } = keptNamed(folder, each);
      if (kept.kind !== 'launch') {
        throw new Error(`${each} is no launch, and only two launches are told beside each other.`);
      }
      return kept.head;
    }),
  );
} else {
  const found = keptNamed(folder, name);
  const { kept, combat } = found;
  if (values.json) {
    say(JSON.stringify(combat ?? { head: kept.head, body: kept.body }, null, 1));
  } else if (combat !== null) {
    await tellCombat(folder, found, combat);
  } else if (kept.kind === 'launch') {
    tellLaunches(folder, [kept.head]);
  } else if (kept.kind === 'run') {
    tellRun(folder, kept);
  } else {
    tellWhatIf(kept);
  }
}
