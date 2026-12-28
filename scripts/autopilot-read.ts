/**
 * ASIM, Keeping: reads what the Autopilot simulator of the game wrote into a folder of this computer, and tells it in
 * text: the launches with their Autopilot runs, the Combats of a run, and the What-ifs. So the Game designer names what
 * they saw, by the names and the addresses that the game gives them, and somebody else, e.g. an LLM, looks into it.
 *
 * Usage:
 *   npm run autopilot:read                     what the folder holds, that made last first
 *   npm run autopilot:read -- k3f9             a launch: its runs, and what they gained by going on at once
 *   npm run autopilot:read -- k3f9-7           an Autopilot run: how it went, and its Combats in their order
 *   npm run autopilot:read -- k3f9-7/12        a Combat of a run, and how it left everybody
 *   npm run autopilot:read -- p2w8             a What-if: what its Combats came to, all together and one by one
 *   npm run autopilot:read -- p2w8/T7          a Combat of a What-if
 *   npm run autopilot:read -- "<address>"      any of them by the address at which the game opens it
 *
 * - `--folder <folder>`: the folder that was chosen in the game; `recordings-folder.ts` says where it is looked for
 *   without it.
 * - `--turns`: a run Turn by Turn as well.
 * - `--again`: the code of this checkout fights a Combat once more, says whether that goes the same, and tells what went
 *   on in it.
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
} from '../src/web/autopilot-runs/comparing.ts';
import { RUNS_FOLDER, type KeptHead } from '../src/web/autopilot-runs/run-files.ts';
import {
  durationText,
  endLine,
  factionCardsOf,
  missionDetails,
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
} from '../src/web/autopilot-runs/run.ts';
import {
  combatLine,
  countsText,
  gapsOf,
  namesText,
  valueText,
  verdictsOf,
} from '../src/web/autopilot-runs/what-if-lines.ts';
import { combatCalled, type WhatIf, type WhatIfHead } from '../src/web/autopilot-runs/what-if.ts';
import { logLines } from '../src/web/combat-v2/combat-model.ts';
import { decimalText, groupDigits, wholeText } from '../src/web/format.ts';
import { attackFateText, attackOddsText, attackResultText } from '../src/web/quick-combat/attack-list.ts';
import { buildReplay } from '../src/web/quick-combat/replay.ts';
import { whenText } from '../src/web/recordings/recording-lines.ts';
import { answered, openArena } from '../src/web/tactics/test-fights.ts';
import {
  filesIn,
  keptNamed,
  mapNameOf,
  readKept,
  type FoundKept,
  type KeptCombat,
} from './autopilot-files.ts';
import { recordingsFolder } from './recordings-folder.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    folder: { type: 'string' },
    turns: { type: 'boolean', default: false },
    again: { type: 'boolean', default: false },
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

const launchLine = ({ id, begun, combats, ai, runs, gameBuild }: LaunchHead): string =>
  `${whenText(begun)} · ${shortRunId(id)} · ${several(runs, 'Autopilot run')} with ${kindsFought(combats)} · ${aiName(ai)} · Game build ${gameBuild}`;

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

const runRow = ({
  id,
  state,
  ending,
  turn,
  outcomes,
  seed,
  replayOf,
  failure,
}: RunHead): readonly string[] => [
  shortRunId(id),
  standingText(state, ending, turn),
  countsText(outcomes),
  `seed ${seed}`,
  replayOf === null
    ? ''
    : `plays ${shortRunId(replayOf.run)} again${replayOf.otherwiseFrom === null ? '' : `, otherwise from Turn ${replayOf.otherwiseFrom} on`}`,
  failure ?? '',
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
    const kept = readKept(folder, file);
    if (kept === null) {
      unread.push(file.name);
    } else {
      heads.push(kept);
    }
  }
  return { heads, unread };
}

const headsOf = <Kind extends KeptHead['kind']>(
  heads: readonly KeptHead[],
  kind: Kind,
): readonly KeptHead<Kind>['head'][] =>
  heads.flatMap((each) => (each.kind === kind ? [each.head as KeptHead<Kind>['head']] : []));

function tellRunsOf(launch: LaunchHead, runs: readonly RunHead[]): void {
  const gain = gainLine(launch);
  say(
    launchLine(launch),
    ...(gain === null ? [] : [`  ${gain}`]),
    ...indented(columns(runs.filter((run) => run.launch === launch.id).map(runRow))),
  );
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
    tellRunsOf(launch, runs);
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

function tellRun(run: Run): void {
  const { head, body } = run;
  const { stats, game, combats } = body;
  const name = shortRunId(head.id);
  say(
    `Autopilot run ${name}, ID ${head.id}`,
    standingText(head.state, head.ending, head.turn) + (head.failure === null ? '' : `: ${head.failure}`),
    `Seed ${head.seed} · ${kindsFought(head.combats)} · ${aiName(head.ai)} · Game build ${head.gameBuild} · ended ${whenText(head.ended)}`,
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

/** What goes on in a Combat when the code of this checkout fights it once more, and whether that is what went on then. */
async function tellAgain({ kind, setupSeed, end }: KeptCombat): Promise<void> {
  const told = (now: CombatEnd): string =>
    sameEnd(now, end)
      ? 'The code here fights it just the same.'
      : `The code here fights it otherwise: ${endLine(now, roundsOf(now, roundTime))}.`;
  if (kind === 'tactical') {
    const { pieces } = await openArena();
    const state = answered(fightAgain(answered(decodeTacticalSetupSeed(setupSeed))));
    say('', `${told(endOfResult(tacticalCombatResultOf(state)))} The Tactical log, by the time in TU:`);
    say(
      ...logLines(state, pieces).map(
        ({ time, text }) =>
          `${(time / TIME_UNIT).toFixed(1).padStart(7)} · ${text.slice(text.indexOf('·') + 2)}`,
      ),
    );
    return;
  }
  const { tools, content } = await openArena();
  const report = answered(tools.fightQuickCombat(setupSeed));
  const replay = buildReplay(report, {
    ...answered(tools.getContent()),
    explosives: content.explosives,
  });
  const name = (place: number): string => {
    const { side, fullName } = replay.figures[place] ?? { side: 'agents', fullName: '?' };
    return `${side === 'agents' ? 'Agent' : 'Enemy'} ${fullName}`;
  };
  say('', `${told(endOfResult(report.result))} Its attacks, by Combat round:`);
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

async function tellCombat({ kept }: FoundKept, combat: KeptCombat): Promise<void> {
  const { shortName, kind, setupSeed, end, ofRun } = combat;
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
    `Seed ${setup?.seed ?? '?'} · fought by the Game build ${setup?.gameBuild ?? '?'}`,
    `Tactical setup seed: ${setupSeed}`,
  );
  if (values.again) {
    await tellAgain(combat);
    return;
  }
  say('', `What went on in it: npm run autopilot:read -- ${shortName} --again`);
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
const [name] = positionals;
if (name === undefined) {
  tellFolder(folder);
} else {
  const found = keptNamed(folder, name);
  const { kept, combat } = found;
  if (values.json) {
    say(JSON.stringify(combat ?? { head: kept.head, body: kept.body }, null, 1));
  } else if (combat !== null) {
    await tellCombat(found, combat);
  } else if (kept.kind === 'launch') {
    tellRunsOf(kept.head, headsOf(headsIn(folder).heads, 'run'));
  } else if (kept.kind === 'run') {
    tellRun(kept);
  } else {
    tellWhatIf(kept);
  }
}
