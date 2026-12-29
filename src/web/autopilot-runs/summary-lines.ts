/**
 * ASIM, Summary of a Launch: the tables and the charts that tell what the runs of a Launch came to, for the Autopilot
 * simulator and for `npm run autopilot:read` alike. Beside another Launch each value has that of the other next to it,
 * and a mark where chance does not explain the gap between them. Nothing here reads a browser.
 */
import {
  chanceOfGap,
  differenceOf,
  quantile,
  spreadOf,
  type Difference,
} from '../../simulators/runs/comparing.ts';
import type { Named } from '../../simulators/runs/addresses.ts';
import { shortNameOf } from '../../simulators/runs/addresses.ts';
import { shortRunId, type SettledSite } from '../../simulators/runs/run.ts';
import {
  DEFECT_SIGNS,
  TIME_MEASURES,
  lossShareOf,
  type DigestCombat,
  type RunDigest,
  type TimeMeasure,
} from '../../simulators/runs/summary.ts';
import type { AgencyChart, LineSeries } from '../agency-charts.ts';
import { endingReasonsText, groupDigits } from '../format.ts';
import { OUTCOME_TONES, several, shareText, type Tone } from './run-lines.ts';

/** A Launch of which the summary tells. */
export interface Side {
  /** Its short name, e.g. "k3f9". */
  readonly name: string;
  /** Its runs that are over. */
  readonly digests: readonly RunDigest[];
}

/** How a value lies apart from that of the Launch before it. */
interface Gap {
  readonly higher: boolean;
  readonly difference: Exclude<Difference, 'none'>;
}

export interface SummaryCell {
  readonly text: string;
  readonly tone?: Tone;
  /** Absent where chance alone may explain how it lies apart, or where there is nothing beside it. */
  readonly gap?: Gap;
  /** The run, or the Combat of one, that it names. */
  readonly names?: Named;
}

interface SummaryColumn {
  readonly name: string;
  readonly help?: string;
  /** The Launch that it is about, where a table has several columns for each. */
  readonly side?: string;
  /** Whether its name is that of a Launch. */
  readonly isLaunch?: boolean;
  /** Whether it holds words, which begin below each other, and no numbers, which end below each other. */
  readonly words?: boolean;
}

export interface SummaryTable {
  readonly id: string;
  readonly title: string;
  readonly help: string;
  readonly columns: readonly SummaryColumn[];
  readonly rows: readonly (readonly SummaryCell[])[];
}

/* Texts */

const NONE: SummaryCell = { text: '–', tone: 'muted' };

const numberText = (value: number, decimals = 0): string => {
  const factor = 10 ** decimals;
  return groupDigits(Math.round(value * factor) / factor);
};

/** What stands in the middle of some values, and between which two the half of them lies that is nearest to it. */
export function spreadText(values: readonly number[], decimals = 0, unit = ''): string | null {
  const spread = spreadOf(values);
  if (spread === null) {
    return null;
  }
  const text = (value: number): string => numberText(value, decimals);
  const [lower, upper] = [text(spread.lowerQuarter), text(spread.upperQuarter)];
  const median = `${text(spread.median)}${unit}`;
  return lower === upper ? median : `${median} (${lower}–${upper})`;
}

/** A mark for a gap: filled where chance does not explain it, and empty where it hardly does. */
export const gapMark = ({ higher, difference }: Gap): string =>
  difference === 'certain' ? (higher ? '▲' : '▼') : higher ? '△' : '▽';

export const GAP_KEY =
  '▲ ▼ higher or lower than beside it, which chance does not explain; △ ▽ hardly explains';

/** A cell as text alone. */
export const cellText = ({ text, gap }: SummaryCell): string =>
  gap === undefined ? text : `${text} ${gapMark(gap)}`;

/* Two Launches beside each other */

/** How often the values of two Launches are dealt out anew: many of them are compared, and a mark needs no more. */
const SHUFFLES = 1_000;

const meanOf = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

/** How the values of the second Launch lie apart from those of the first; null where chance alone may explain it. */
function gapOf(first: readonly number[], second: readonly number[]): Gap | null {
  const chance = chanceOfGap(first, second, SHUFFLES);
  const difference = chance === null ? 'none' : differenceOf(chance);
  return difference === 'none' ? null : { higher: meanOf(second) > meanOf(first), difference };
}

/** A cell for each Launch out of the values of its runs, those of the second one with how they lie apart. */
function cellsOf(
  values: readonly (readonly number[])[],
  textOf: (values: readonly number[]) => string | null,
  tone?: Tone,
): readonly SummaryCell[] {
  return values.map((own, place): SummaryCell => {
    const text = textOf(own);
    const before = place === 0 ? undefined : values[place - 1];
    const gap = before === undefined ? null : gapOf(before, own);
    return text === null
      ? NONE
      : { text, ...(tone === undefined ? {} : { tone }), ...(gap === null ? {} : { gap }) };
  });
}

const word = (text: string): SummaryCell => ({ text });
const wordColumn = (name: string, help?: string): SummaryColumn => ({
  name,
  words: true,
  ...(help === undefined ? {} : { help }),
});

/** A column for each Launch. */
const launchColumns = (sides: readonly Side[]): readonly SummaryColumn[] =>
  sides.map(({ name }) => ({ name, isLaunch: true }));

/** Some columns for each Launch; with one of them alone nothing has to say which it is. */
const columnsOfEach = (sides: readonly Side[], columns: readonly SummaryColumn[]): readonly SummaryColumn[] =>
  sides.flatMap(({ name }) =>
    columns.map((column) => (sides.length === 1 ? column : { ...column, side: name })),
  );

const counted = ({ digests }: Side): readonly RunDigest[] =>
  digests.filter(({ leftOut }) => leftOut === null);
const runNamed = (id: string, combat: number | null = null): Named => ({
  kind: 'run',
  id,
  combat: combat === null ? null : String(combat),
});

/* Does it win? */

const endingText = ({ ending, turns }: RunDigest): string =>
  ending === null
    ? `Played to Turn ${groupDigits(turns)}`
    : ending.ending === 'Victory'
      ? 'Victory'
      : `${ending.ending}: ${endingReasonsText(ending.reasons)}`;

function endingsTable(sides: readonly Side[]): SummaryTable {
  const texts = sides.map((side) => counted(side).map(endingText));
  const others = [...new Set(texts.flat())]
    .filter((text) => text !== 'Victory')
    .map((text) => ({ text, runs: texts.flat().filter((each) => each === text).length }))
    .sort((a, b) => b.runs - a.runs);
  const countRow = (label: string, tone: Tone | undefined): readonly SummaryCell[] => [
    word(label),
    ...cellsOf(
      texts.map((own) => own.map((text) => (text === label ? 1 : 0))),
      (own) => {
        const runs = own.reduce((sum, value) => sum + value, 0);
        return own.length === 0 ? null : `${groupDigits(runs)} (${shareText(runs / own.length)})`;
      },
      tone,
    ),
  ];
  const turnsOf = (isVictory: boolean): readonly (readonly number[])[] =>
    sides.map((side) =>
      counted(side).flatMap(({ ending }) =>
        ending !== null && (ending.ending === 'Victory') === isVictory ? [ending.turn] : [],
      ),
    );
  const losses = sides.map((side) =>
    counted(side)
      .filter(({ ending }) => ending?.ending === 'Victory')
      .flatMap((run) => {
        const share = lossShareOf(run);
        return share === null ? [] : [{ id: run.id, percent: share * 100 }];
      }),
  );
  return {
    id: 'endings',
    title: 'Campaign endings',
    help: 'How the runs ended, how many of them and which share; and for a value of each run what stands in the middle, with the range of the middle half of the runs',
    columns: [wordColumn(''), ...launchColumns(sides)],
    rows: [
      [word('Runs'), ...sides.map((side) => ({ text: groupDigits(counted(side).length) }))],
      countRow('Victory', 'good'),
      ...others.map(({ text }) => countRow(text, text.startsWith('Defeat') ? 'bad' : undefined)),
      [word('Turn of a Victory'), ...cellsOf(turnsOf(true), (own) => spreadText(own))],
      [word('Turn of a Defeat'), ...cellsOf(turnsOf(false), (own) => spreadText(own))],
      [
        word('Loss share of a Victory'),
        ...cellsOf(
          losses.map((own) => own.map(({ percent }) => percent)),
          (own) => spreadText(own, 0, '%'),
        ),
      ],
      [
        word('Highest Loss share of a Victory'),
        ...losses.map((own): SummaryCell => {
          const [most] = [...own].sort((a, b) => b.percent - a.percent);
          return most === undefined
            ? NONE
            : { text: `${numberText(most.percent)}% in ${shortRunId(most.id)}`, names: runNamed(most.id) };
        }),
      ],
    ],
  };
}

/* Where does it stand over time? */

/** The Turns at which a table tells how the runs stand. */
const TIMES = [10, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500] as const;

/** The values of a measure in the runs of a Launch that still went on in a Turn. */
const valuesAt = (side: Side, measure: TimeMeasure, turn: number): readonly number[] =>
  counted(side).flatMap(({ overTime }) => {
    const value = overTime.get(measure.id)?.[turn - 1];
    return value === undefined || Number.isNaN(value) ? [] : [value];
  });

function timeTable(sides: readonly Side[]): SummaryTable {
  const longest = Math.max(0, ...sides.flatMap((side) => counted(side).map(({ turns }) => turns)));
  // Where every run was stopped at a limit of Turns, that one is told as well.
  const limits = sides.flatMap((side) =>
    counted(side).flatMap(({ ending, turns }) => (ending === null ? [turns] : [])),
  );
  const times = [...new Set([...TIMES.filter((turn) => turn <= longest), ...limits])].sort((a, b) => a - b);
  const isAlone = sides.length === 1;
  const rowOf = (label: string, side: Side, cells: readonly SummaryCell[]): readonly SummaryCell[] => [
    word(label),
    ...(isAlone ? [] : [word(side.name)]),
    ...cells,
  ];
  return {
    id: 'time',
    title: 'Over time',
    help: 'What stands in the middle of the runs that still went on in the Turn, with the range of the middle half of them',
    columns: [
      wordColumn(''),
      ...(isAlone ? [] : [wordColumn('Launch')]),
      ...times.map((turn) => ({ name: `T${groupDigits(turn)}` })),
    ],
    rows: [
      ...sides.map((side) =>
        rowOf(
          'Runs that went on',
          side,
          times.map((turn) => ({
            text: groupDigits(counted(side).filter(({ turns }) => turns >= turn).length),
          })),
        ),
      ),
      ...TIME_MEASURES.flatMap((measure) => {
        // By Turn, and then by Launch.
        const cells = times.map((turn) =>
          cellsOf(
            sides.map((side) => valuesAt(side, measure, turn)),
            (own) => spreadText(own, measure.decimals, measure.unit),
          ),
        );
        return sides.map((side, place) =>
          rowOf(
            place === 0 ? measure.name : '',
            side,
            cells.map((own) => own[place] ?? NONE),
          ),
        );
      }),
    ],
  };
}

/** The colours of the lines of the shown Launch, which stands last, and of the one before it. */
const LINE_COLORS = ['#4A86D9', '#E3C43A'] as const;
const lineColor = (sides: readonly Side[], place: number): string =>
  LINE_COLORS[sides.length - 1 - place] ?? LINE_COLORS[0];
/** How a line shows between which values the middle half of the runs lies: the last two digits are its opacity. */
const QUARTER = '66';

/**
 * ASIM, Summary of a Launch: a chart of each measure over the Turns: what stands in the middle of the runs, and the
 * range of the middle half of them. A line ends where fewer than a tenth of the runs still go on, or fewer than 3 of
 * them.
 */
export function timeCharts(sides: readonly Side[]): readonly AgencyChart[] {
  const runs = sides.map(counted);
  return TIME_MEASURES.map((measure): AgencyChart => {
    const lines = runs.flatMap((own, place): readonly LineSeries[] => {
      const { name } = sides[place] ?? { name: '' };
      const color = lineColor(sides, place);
      const series = own.map(({ overTime }) => overTime.get(measure.id) ?? new Float64Array());
      const least = Math.min(own.length, Math.max(3, Math.ceil(own.length / 10)));
      const longest = Math.max(0, ...series.map(({ length }) => length));
      const factor = 10 ** measure.decimals;
      const points: { turn: number; value: number; range: readonly [number, number] }[] = [];
      for (let at = 0; at < longest; at += 1) {
        const values = Float64Array.from(
          series.flatMap((each) => {
            const value = each[at];
            return value === undefined || Number.isNaN(value) ? [] : [value];
          }),
        ).sort();
        if (values.length === 0 || values.length < least) {
          continue;
        }
        const valueAt = (share: number): number => Math.round(quantile(values, share) * factor) / factor;
        points.push({ turn: at + 1, value: valueAt(0.5), range: [valueAt(0.25), valueAt(0.75)] });
      }
      const edge = (which: string, end: 0 | 1): LineSeries => ({
        name: `${name} ${which} quarter`,
        color: `${color}${QUARTER}`,
        isEdge: true,
        points: points.map(({ turn, range }) => ({ turn, value: range[end] })),
      });
      return [edge('lower', 0), edge('upper', 1), { name, color, points }];
    });
    return {
      key: `auto-time-${measure.id}`,
      title: measure.unit === '' ? measure.name : `${measure.name}, ${measure.unit}`,
      barSeries: [],
      bars: [],
      lines,
      total: false,
    };
  });
}

/** What the lines of the charts mean. */
export const chartKey = (
  sides: readonly Side[],
): readonly { readonly name: string; readonly color: string }[] =>
  sides.map(({ name }, place) => ({ name, color: lineColor(sides, place) }));

/* What goes wrong, and why? */

const mean = (values: readonly number[], decimals = 1, unit = ''): string | null =>
  values.length === 0 ? null : `${numberText(meanOf(values), decimals)}${unit}`;

function missionsTable(sides: readonly Side[]): SummaryTable {
  const kinds = new Map<string, Pick<SettledSite, 'archetype' | 'name' | 'kind' | 'level' | 'rating'>>();
  for (const site of sides.flatMap(counted).flatMap(({ sites }) => sites)) {
    kinds.set(site.archetype, site);
  }
  const ordered = [...kinds.values()].sort(
    (a, b) => a.kind.localeCompare(b.kind) || (a.level ?? 0) - (b.level ?? 0) || a.rating - b.rating,
  );
  const cellsFor = (archetype: string): readonly SummaryCell[] => {
    const own = sides.map((side) =>
      counted(side).map(({ sites }) => sites.filter((site) => site.archetype === archetype)),
    );
    const often = (result: SettledSite['result'], tone: Tone): readonly SummaryCell[] =>
      cellsOf(
        own.map((runs) => runs.map((sites) => sites.filter((site) => site.result === result).length)),
        (values) => mean(values),
      ).map((cell) => (cell.text === '0' ? { ...cell, tone: 'muted' } : { ...cell, tone }));
    const [won, lost, expired] = [often('Won', 'good'), often('Lost', 'bad'), often('Expired', 'warning')];
    const firstWins = own.map((runs) =>
      runs.map((sites) =>
        Math.min(
          ...sites.flatMap(({ result, deployed }) =>
            result === 'Won' && deployed !== null ? [deployed] : [],
          ),
        ),
      ),
    );
    const wonIn = cellsOf(
      firstWins.map((turns) => turns.map((turn) => (Number.isFinite(turn) ? 1 : 0))),
      (values) => (values.length === 0 ? null : shareText(meanOf(values))),
    );
    const first = cellsOf(
      firstWins.map((turns) => turns.filter(Number.isFinite)),
      (values) => spreadText(values),
    );
    return sides.flatMap((_, place) =>
      [won, lost, expired, wonIn, first].map((cells) => cells[place] ?? NONE),
    );
  };
  return {
    id: 'missions',
    title: 'Missions by Mission site',
    help: 'For each kind of Mission site how often a run Won a Mission there, Lost one, or let it Expire, on average',
    columns: [
      wordColumn('Mission site'),
      wordColumn('Kind'),
      { name: 'Level', help: 'The Initiative operation level or the Faction operation level' },
      { name: 'Rating', help: 'The Combat rating of its Enemies' },
      ...columnsOfEach(sides, [
        { name: 'Won', help: 'Missions Won in a run, on average' },
        { name: 'Lost', help: 'Missions Lost in a run, on average' },
        { name: 'Expired', help: 'Mission sites that Expired in a run, on average' },
        { name: 'Won in', help: 'The share of the runs that Won at least one' },
        { name: 'First', help: 'The Turn in which the first Mission that was Won there was Deployed' },
      ]),
    ],
    rows: ordered.map(({ archetype, name, kind, level, rating }) => [
      word(name),
      word(kind),
      level === null ? NONE : { text: String(level) },
      { text: groupDigits(rating) },
      ...cellsFor(archetype),
    ]),
  };
}

function panicTable(sides: readonly Side[]): SummaryTable {
  /** What changed Panic, in the order of the rows. */
  const causeOf = ({ kind, level, result }: SettledSite): { readonly text: string; readonly order: number } =>
    result === 'Won'
      ? { text: 'Taken away by Won Missions', order: 1_000 }
      : {
          text: `${kind} Mission sites${level === null ? '' : ` of level ${level}`} ${result}`,
          order: (level ?? 0) * 2 + (result === 'Lost' ? 0 : 1) + (kind === 'Response' ? 0 : 500),
        };
  const causes = new Map<string, number>();
  for (const site of sides.flatMap(counted).flatMap(({ sites }) => sites)) {
    if (site.panicHundredths !== 0) {
      const { text, order } = causeOf(site);
      causes.set(text, order);
    }
  }
  return {
    id: 'panic',
    title: 'Where Panic came from',
    help: 'By how much a run had its Panic changed by each cause from its start to its end, on average',
    columns: [wordColumn(''), ...launchColumns(sides)],
    rows: [...causes]
      .sort(([, a], [, b]) => a - b)
      .map(([cause]) => [
        word(cause),
        ...cellsOf(
          sides.map((side) =>
            counted(side).map(
              ({ sites }) =>
                sites
                  .filter((site) => causeOf(site).text === cause)
                  .reduce((sum, { panicHundredths }) => sum + panicHundredths, 0) / 100,
            ),
          ),
          (values) => mean(values, 1, '%'),
        ),
      ]),
  };
}

function readyTable(sides: readonly Side[]): SummaryTable {
  const appeared = sides.map((side) =>
    counted(side)
      .flatMap(({ sites }) => sites)
      .filter(({ ready }) => ready !== null),
  );
  const rowOf = ({ level, result }: SettledSite): string => `Level ${level ?? '?'} ${result}`;
  const rows = [...new Set(appeared.flat().map(rowOf))].sort((a, b) =>
    a.localeCompare(b, 'en', { numeric: true }),
  );
  return {
    id: 'ready',
    title: 'Response Mission sites as they appeared',
    help: 'How ready the Agency was in the Turn in which a Response Mission site appeared, by its Faction operation level and by what came of it',
    columns: [
      wordColumn('Mission site'),
      ...columnsOfEach(sides, [
        { name: 'Number', help: 'How many there were in all runs together' },
        {
          name: 'Ready odds',
          help: 'The odds of the strongest Deployable Agents for whom there was room',
        },
        { name: 'Agents', help: 'The Deployable Agents' },
        { name: 'Needed', help: 'How many Agents a Winning team has against its Enemies' },
      ]),
    ],
    rows: rows.map((row) => [
      word(row),
      ...appeared.flatMap((own) => {
        const sites = own.filter((site) => rowOf(site) === row);
        const spread = (
          of: (ready: NonNullable<SettledSite['ready']>) => number | undefined,
          unit = '',
        ): SummaryCell => {
          const text = spreadText(
            sites.flatMap(({ ready }) => (ready === null ? [] : (of(ready) ?? []))),
            0,
            unit,
          );
          return text === null ? NONE : { text };
        };
        return [
          { text: groupDigits(sites.length) },
          spread(({ odds }) => (odds === undefined ? undefined : 100 * odds), '%'),
          spread(({ agents }) => agents),
          spread(({ needed }) => needed),
        ];
      }),
    ]),
  };
}

/** Into which parts the Missions are sorted by something that was foretold of them, in percent. */
interface ForetoldPart {
  readonly name: string;
  readonly from: number;
  readonly below: number;
}
/** By how the Combat rating of the Agents compares with that of the Enemies. */
const RATIOS: readonly ForetoldPart[] = [
  { name: 'below 100%', from: 0, below: 100 },
  { name: '100% to 150%', from: 100, below: 150 },
  { name: '150% to 200%', from: 150, below: 200 },
  { name: '200% to 300%', from: 200, below: 300 },
  { name: '300% to 400%', from: 300, below: 400 },
  { name: '400% and more', from: 400, below: Infinity },
];

/** By their odds. */
const ODDS: readonly ForetoldPart[] = [
  { name: 'below 50%', from: 0, below: 50 },
  { name: '50% to 70%', from: 50, below: 70 },
  { name: '70% to 80%', from: 70, below: 80 },
  { name: '80% to 90%', from: 80, below: 90 },
  { name: '90% to 95%', from: 90, below: 95 },
  { name: '95% and more', from: 95, below: Infinity },
];

/** All Missions by what was foretold of them, `of`, and what came of them. */
function foretoldTable(
  sides: readonly Side[],
  { id, title, help }: Pick<SummaryTable, 'id' | 'title' | 'help'>,
  head: string,
  parts: readonly ForetoldPart[],
  of: (combat: DigestCombat) => number | null,
): SummaryTable {
  return {
    id,
    title,
    help,
    columns: [
      wordColumn(head),
      ...columnsOfEach(sides, [
        { name: 'Missions' },
        { name: 'On average', help: 'What was foretold of these Missions, on average' },
        { name: 'Won', help: 'The share of these Missions that were Won' },
        { name: 'Dead', help: 'The share of the Agents who were dead at the end of the Combat' },
        {
          name: 'Incapacitated',
          help: 'The share of the Agents who were Incapacitated at the end of the Combat',
        },
      ]),
    ],
    rows: parts.map(({ name, from, below }) => [
      word(name),
      ...sides.flatMap((side) => {
        const combats = counted(side)
          .flatMap((run) => run.combats)
          .filter((combat) => {
            const foretold = of(combat);
            return foretold !== null && foretold >= from && (foretold < below || below === Infinity);
          });
        const sum = (of: (combat: DigestCombat) => number): number =>
          combats.reduce((total, combat) => total + of(combat), 0);
        const agents = sum((combat) => combat.agents);
        const share = (some: number, all: number): SummaryCell =>
          all === 0 ? NONE : { text: shareText(some / all) };
        const mean = sum((combat) => of(combat) ?? 0) / combats.length;
        return [
          { text: groupDigits(combats.length) },
          Number.isFinite(mean) ? { text: `${numberText(mean)}%` } : NONE,
          share(
            sum(({ result }) => (result === 'Won' ? 1 : 0)),
            combats.length,
          ),
          share(
            sum(({ dead }) => dead),
            agents,
          ),
          share(
            sum(({ incapacitated }) => incapacitated),
            agents,
          ),
        ];
      }),
    ]),
  };
}

const oddsTable = (sides: readonly Side[]): SummaryTable =>
  foretoldTable(
    sides,
    {
      id: 'odds',
      title: 'Missions by their odds',
      help: 'All Missions of all runs, by the odds with which the Agents set out',
    },
    'Odds of the Mission',
    ODDS,
    ({ odds }) => odds,
  );

const ratiosTable = (sides: readonly Side[]): SummaryTable =>
  foretoldTable(
    sides,
    {
      id: 'ratios',
      title: 'Missions by the ratio of the Combat ratings',
      help: 'All Missions of all runs, by the Combat rating of the Agents as a percentage of that of the Enemies at the start of the Combat',
    },
    'Agents against Enemies',
    RATIOS,
    ({ ratio }) => ratio,
  );

/** How many Lost Missions of a Launch are told one by one. */
const MOST_LOST = 12;

function lostTable(sides: readonly Side[]): SummaryTable {
  return {
    id: 'lost',
    title: 'Lost against the odds',
    help: `The Missions that were Lost although their odds reached the Least odds of the Basic Autopilot AI, the best odds first, at most ${MOST_LOST} of a Launch`,
    columns: [
      wordColumn('Combat'),
      { name: 'Turn' },
      wordColumn('Mission site'),
      { name: 'Odds', help: 'The odds with which the Agents set out' },
      { name: 'Sides', help: 'Agents against Enemies' },
      wordColumn('Outcome'),
      { name: 'Dead', help: 'Agents dead at the end' },
      { name: 'Incapacitated', help: 'Agents Incapacitated at the end' },
      { name: 'Left', help: 'Enemies still Able to fight at the end' },
    ],
    rows: sides.flatMap((side) =>
      counted(side)
        .flatMap(({ id, combats, leastOddsPct }) =>
          combats.flatMap(({ odds, ...combat }) =>
            combat.result === 'Lost' && odds !== null && odds >= leastOddsPct ? [{ id, combat, odds }] : [],
          ),
        )
        .sort((a, b) => b.odds - a.odds)
        .slice(0, MOST_LOST)
        .map(({ id, combat, odds }): readonly SummaryCell[] => [
          { text: shortNameOf({ id, combat: String(combat.n) }), names: runNamed(id, combat.n) },
          { text: groupDigits(combat.turn) },
          word(combat.name),
          { text: `${numberText(odds)}%` },
          { text: `${combat.agents} v ${combat.enemies}` },
          { text: combat.outcome, tone: OUTCOME_TONES[combat.outcome] },
          { text: String(combat.dead) },
          { text: String(combat.incapacitated) },
          { text: String(combat.enemiesAble) },
        ]),
    ),
  };
}

function amountsTable(sides: readonly Side[]): SummaryTable {
  const names = new Map(
    sides
      .flatMap(counted)
      .flatMap(({ amounts }) => amounts)
      .map(({ of, name }) => [`${of}/${name}`, { of, name }]),
  );
  return {
    id: 'amounts',
    title: 'Leads, Upgrades, and money',
    help: 'What a run came to from its start to its end, on average: its Leads, how often it bought each Upgrade, and what it spent its money on',
    columns: [wordColumn(''), ...launchColumns(sides)],
    rows: [...names.values()].map(({ of, name }) => [
      word(of === 'Upgrades' ? `Upgrade ${name}` : name),
      ...cellsOf(
        sides.map((side) =>
          counted(side).map(
            ({ amounts }) => amounts.find((amount) => amount.of === of && amount.name === name)?.value ?? 0,
          ),
        ),
        (values) => mean(values, of === 'Money' ? 0 : 1),
      ),
    ]),
  };
}

/* Is it a defect rather than balance? */

function signsTable(sides: readonly Side[]): SummaryTable {
  return {
    id: 'signs',
    title: 'Signs of a defect',
    help: 'What points at a defect of the Autopilot AI or of the game rather than at its balance: how many runs show it, and the one that shows it most',
    columns: [
      wordColumn(''),
      ...columnsOfEach(sides, [
        { name: 'Runs' },
        { ...wordColumn('Worst'), help: 'The run that shows it most' },
      ]),
    ],
    rows: [
      [
        word('Failed'),
        ...sides.flatMap(({ digests }): readonly SummaryCell[] => {
          const failed = digests.filter(({ leftOut }) => leftOut === 'failed');
          const [first] = failed;
          return first === undefined
            ? [{ text: '0', tone: 'muted' }, NONE]
            : [
                { text: groupDigits(failed.length), tone: 'bad' },
                { text: `${shortRunId(first.id)}: ${first.failure ?? 'failed'}`, names: runNamed(first.id) },
              ];
        }),
      ],
      ...DEFECT_SIGNS.map(({ id, name, counts }) => [
        word(name),
        ...sides.flatMap((side): readonly SummaryCell[] => {
          const shown = counted(side).flatMap((run) => {
            const worst = run.signs.get(id);
            return worst === undefined ? [] : [{ run: run.id, ...worst }];
          });
          const [worst] = [...shown].sort((a, b) => b.value - a.value);
          return worst === undefined
            ? [{ text: '0', tone: 'muted' }, NONE]
            : [
                { text: groupDigits(shown.length), tone: 'warning' },
                {
                  text: `${shortRunId(worst.run)}: ${groupDigits(worst.value)} ${counts}, T${groupDigits(worst.turn)}`,
                  names: runNamed(worst.run),
                },
              ];
        }),
      ]),
    ],
  };
}

/* All of it */

const LEFT_OUT: Readonly<Record<NonNullable<RunDigest['leftOut']>, string>> = {
  stopped: 'stopped before',
  failed: 'failed',
  earlier: 'kept by an earlier Game build',
};

/** How many runs of a Launch the summary does not count, and why; null where it counts all of them. */
export function leftOutText({ digests }: Side): string | null {
  const reasons = (Object.keys(LEFT_OUT) as (keyof typeof LEFT_OUT)[]).flatMap((reason) => {
    const runs = digests.filter(({ leftOut }) => leftOut === reason).length;
    return runs === 0 ? [] : [`${groupDigits(runs)} ${LEFT_OUT[reason]}`];
  });
  const all = digests.filter(({ leftOut }) => leftOut !== null).length;
  return all === 0 ? null : `${several(all, 'run')} left out: ${reasons.join(', ')}`;
}

/**
 * ASIM, Summary of a Launch: what the runs of one Launch, or of two beside each other, came to, in the order of its
 * questions: does it win, where does it stand over time, what goes wrong and why, and is it a defect rather than
 * balance. A table without a row is left out, and so are all of them where no run counts.
 */
export function summaryTables(sides: readonly Side[]): readonly SummaryTable[] {
  return sides.every((side) => counted(side).length === 0)
    ? [signsTable(sides)]
    : [
        endingsTable(sides),
        timeTable(sides),
        missionsTable(sides),
        panicTable(sides),
        readyTable(sides),
        oddsTable(sides),
        ratiosTable(sides),
        lostTable(sides),
        amountsTable(sides),
        signsTable(sides),
      ].filter(({ rows }) => rows.length > 0);
}
