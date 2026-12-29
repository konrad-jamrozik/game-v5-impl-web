/**
 * ASIM, Summary of a Launch: what the runs of a Launch came to, all together. Each run is first reduced to a digest, so
 * that of another Launch beside which this one is laid no more is held than that. The tables and the charts that show
 * it are made by `src/web/autopilot-runs/summary-lines.ts`, for the screen and for `npm run autopilot:read` alike.
 * Nothing here reads a browser.
 */
import type { CombatOutcome } from '../../engine/index.ts';
import { ableOf, deadOf, incapacitatedOf } from './comparing.ts';
import {
  isPlayedToItsLimit,
  type Run,
  type RunBody,
  type RunCombat,
  type RunEnding,
  type RunTurn,
  type SettledSite,
} from './run.ts';

const partOf = (part: number, whole: number): number | null => (whole === 0 ? null : (100 * part) / whole);

/* Over time */

/** What the summary follows from Turn to Turn. */
export interface TimeMeasure {
  readonly id: string;
  readonly name: string;
  readonly help: string;
  readonly unit: '' | '%';
  readonly decimals: 0 | 1;
  /** Its value of a Turn that has ended; null where the Turn has none, e.g. no Strike goal. */
  readonly of: (turn: RunTurn) => number | null;
  /** Whether each value is added to those of the Turns before. */
  readonly adds?: boolean;
}

export const TIME_MEASURES: readonly TimeMeasure[] = [
  {
    id: 'panic',
    name: 'Panic',
    help: 'Panic after the Turn',
    unit: '%',
    decimals: 0,
    of: ({ panicAfterHundredths }) => panicAfterHundredths / 100,
  },
  {
    id: 'money',
    name: 'Money',
    help: 'Money at the start of the Turn',
    unit: '',
    decimals: 0,
    of: ({ moneyAtStart }) => moneyAtStart,
  },
  {
    id: 'income',
    name: 'Income after upkeep',
    help: 'The income of the Turn, its funding included, less its upkeep',
    unit: '',
    decimals: 0,
    of: ({ entry: { report } }) => report.income - report.upkeep,
  },
  {
    id: 'agents',
    name: 'Agents',
    help: 'Serving Agents',
    unit: '',
    decimals: 0,
    of: ({ entry: { turnEnd } }) => turnEnd.servingAgents,
  },
  {
    id: 'killed',
    name: 'Agents Killed so far',
    help: 'Agents Killed from the start of the Campaign to the Turn',
    unit: '',
    decimals: 0,
    of: ({ entry: { report } }) => report.missions.reduce((sum, { killed }) => sum + killed.length, 0),
    adds: true,
  },
  {
    id: 'averageLevel',
    name: 'Average level',
    help: 'The mean Average level of the Serving Agents',
    unit: '',
    decimals: 1,
    of: ({ entry: { turnEnd } }) =>
      turnEnd.averageLevels.length === 0
        ? null
        : turnEnd.averageLevels.reduce((sum, level) => sum + level, 0) / turnEnd.averageLevels.length / 100,
  },
  {
    id: 'rating',
    name: 'Combat rating of all Agents',
    help: 'The Combat rating of all Serving Agents taken as one side, as they are',
    unit: '',
    decimals: 0,
    of: ({ entry: { turnEnd } }) => turnEnd.servingCombatRating,
  },
  {
    id: 'strike',
    name: 'Strike team against the Strike goal',
    help: 'The Rested strength of the Strike team as a percentage of the Strike goal',
    unit: '%',
    decimals: 0,
    of: ({ measures }) =>
      measures === undefined
        ? null
        : partOf(measures.strikeStrength ?? measures.strikeRating ?? 0, measures.strikeGoal),
  },
  {
    id: 'strikeDamage',
    name: 'Weapon damage of the Strike team',
    help: 'The damage of the Weapons of the Strike team, on average',
    unit: '',
    decimals: 1,
    of: ({ measures }) => measures?.strikeDamage ?? null,
  },
  {
    id: 'strikeArmor',
    name: 'Armor of the Strike team',
    help: 'The Armor points of the Strike team, on average',
    unit: '',
    decimals: 1,
    of: ({ measures }) => measures?.strikeArmor ?? null,
  },
  {
    id: 'armored',
    name: 'Agents who wear Armor',
    help: 'The Agents with an Armor other than the Fallback Armor as a percentage of the Serving Agents',
    unit: '%',
    decimals: 0,
    of: ({ measures }) => measures?.armoredPct ?? null,
  },
  {
    id: 'recovery',
    name: 'Agents on Recovery',
    help: 'The Agents on Recovery as a percentage of the Serving Agents',
    unit: '%',
    decimals: 0,
    of: ({ entry: { turnEnd } }) => partOf(turnEnd.wornAgents.recovering, turnEnd.servingAgents),
  },
  {
    id: 'contracting',
    name: 'Agents on Contracting',
    help: 'The Agents on Contracting as a percentage of the Contracting cap',
    unit: '%',
    decimals: 0,
    of: ({ entry: { turnEnd } }) => partOf(turnEnd.agentActivity.contracting, turnEnd.caps.contractingCap),
  },
  {
    id: 'research',
    name: 'Research',
    help: 'The Projected progress gain of every Active Investigation together, in progress points per Turn',
    unit: '',
    decimals: 1,
    of: ({ measures }) => (measures === undefined ? null : measures.researchHundredths / 100),
  },
];

/** The values of a measure, that of Turn 1 first; NaN where a Turn has none. */
function overTime(turns: readonly RunTurn[], { of, adds = false }: TimeMeasure): Float64Array {
  let sum = 0;
  return Float64Array.from(turns, (turn) => {
    const value = of(turn);
    sum += value ?? 0;
    return value === null ? NaN : adds ? sum : value;
  });
}

/* Signs of a defect */

/** The worst that a run shows of a sign of a defect, and the last Turn of it. */
interface Worst {
  readonly value: number;
  readonly turn: number;
}

/** What points at a defect of the Autopilot AI rather than at the balance of the game. */
interface DefectSign {
  readonly id: string;
  readonly name: string;
  readonly help: string;
  /** From which value on a run shows it, and what the value counts. */
  readonly least: number;
  readonly counts: 'Turns' | 'times' | 'Player actions';
  readonly worstOf: (turns: readonly RunTurn[]) => Worst | null;
}

/** The most Turns in a row for which something holds. */
const longestRow =
  (holds: (turn: RunTurn) => boolean): DefectSign['worstOf'] =>
  (turns) => {
    let worst: Worst | null = null;
    let row = 0;
    for (const turn of turns) {
      row = holds(turn) ? row + 1 : 0;
      if (row > (worst?.value ?? 0)) {
        worst = { value: row, turn: turn.entry.turn };
      }
    }
    return worst;
  };

/** The Turn with the highest value. */
const highest =
  (of: (turn: RunTurn) => number): DefectSign['worstOf'] =>
  (turns) => {
    let worst: Worst | null = null;
    for (const turn of turns) {
      const value = of(turn);
      if (value > (worst?.value ?? 0)) {
        worst = { value, turn: turn.entry.turn };
      }
    }
    return worst;
  };

const argOf = (args: unknown, name: string): unknown =>
  typeof args === 'object' && args !== null ? (args as Readonly<Record<string, unknown>>)[name] : undefined;

/** How often the Upgrade that was bought most often in a Turn was bought in it. */
function mostOfOneUpgrade({ entry: { actions } }: RunTurn): number {
  const times = new Map<unknown, number>();
  for (const { operation, args } of actions) {
    if (operation === 'purchaseUpgrade') {
      const upgrade = argOf(args, 'upgrade');
      times.set(upgrade, (times.get(upgrade) ?? 0) + 1);
    }
  }
  return Math.max(0, ...times.values());
}

export const DEFECT_SIGNS: readonly DefectSign[] = [
  {
    id: 'contractingIdle',
    name: 'Nobody on Contracting',
    help: 'At least 10 Turns in a row with no Agent on Contracting, although the Contracting cap is above 0',
    least: 10,
    counts: 'Turns',
    worstOf: longestRow(
      ({ entry: { turnEnd } }) =>
        turnEnd.caps.contractingCap > 0 &&
        turnEnd.agentActivity.contracting === 0 &&
        turnEnd.agentActivity.inTransit === 0,
    ),
  },
  {
    id: 'incomeBelowUpkeep',
    name: 'Income below upkeep',
    help: 'At least 10 Turns in a row with an income below the upkeep',
    least: 10,
    counts: 'Turns',
    worstOf: longestRow(({ entry: { report } }) => report.income < report.upkeep),
  },
  {
    id: 'strengthGap',
    name: 'Strength gap stays open',
    help: 'At least 50 Turns in a row with an open Strength gap',
    least: 50,
    counts: 'Turns',
    worstOf: longestRow(({ measures }) => measures?.strengthGap === true),
  },
  {
    id: 'unarmed',
    name: 'Fallback Weapon beside Weapons in Storage',
    help: 'At least 10 Turns in a row in which an Agent had only the Fallback Weapon although a Weapon lay in Storage',
    least: 10,
    counts: 'Turns',
    worstOf: longestRow(({ measures }) => (measures?.unarmed ?? 0) > 0),
  },
  {
    id: 'sameUpgrade',
    name: 'One Upgrade again and again',
    help: 'One Upgrade that was bought at least 3 times in one Turn',
    least: 3,
    counts: 'times',
    worstOf: highest(mostOfOneUpgrade),
  },
  {
    id: 'manyActions',
    name: 'Very many Player actions',
    help: 'At least 200 Player actions in one Turn',
    least: 200,
    counts: 'Player actions',
    worstOf: highest(({ measures }) => measures?.actions ?? 0),
  },
];

/* What was bought */

/** Something that a run counted from its start to its end. */
interface Amount {
  readonly of: 'Leads' | 'Upgrades' | 'Money';
  readonly name: string;
  readonly value: number;
}

/** For what money was spent, by the Player action; what Items were sold for is money that came in. */
function spendingOf(
  { operation, args }: RunTurn['entry']['actions'][number],
  ammoTypes: ReadonlySet<unknown>,
): string | null {
  switch (operation) {
    case 'hireAgents':
    case 'hireAgent':
      return 'Spent on hiring Agents';
    case 'purchaseUpgrade':
      return 'Spent on Upgrades';
    case 'sellItems':
      return 'Earned by selling Items';
    case 'buyItems': {
      const items = argOf(args, 'items');
      const isAmmo = Array.isArray(items) && items.every((item) => ammoTypes.has(argOf(item, 'id')));
      return isAmmo ? 'Spent on Ammo' : 'Spent on Items';
    }
    default:
      return null;
  }
}

const SPENDINGS = [
  'Spent on hiring Agents',
  'Spent on Upgrades',
  'Spent on Items',
  'Spent on Ammo',
  'Earned by selling Items',
] as const;

function amountsOf({ stats, game, turns }: RunBody): readonly Amount[] {
  const ammoTypes = new Set<unknown>(game?.ammoTypes ?? []);
  const money = new Map<string, number>(SPENDINGS.map((name) => [name, 0]));
  for (const action of turns.flatMap(({ entry }) => entry.actions)) {
    const name = spendingOf(action, ammoTypes);
    if (name !== null) {
      money.set(name, (money.get(name) ?? 0) + Math.abs(action.moneyChange));
    }
  }
  return [
    { of: 'Leads', name: 'Leads discovered', value: stats?.leads?.discovered ?? 0 },
    { of: 'Leads', name: 'Leads completed', value: stats?.leads?.completed ?? 0 },
    ...(game?.upgrades ?? []).map(({ id, name }): Amount => ({
      of: 'Upgrades',
      name,
      value: stats?.upgrades[id] ?? 0,
    })),
    ...[...money].map(([name, value]): Amount => ({ of: 'Money', name, value })),
  ];
}

/* A run */

/** What is read of a Combat of a run. */
export interface DigestCombat extends Pick<RunCombat, 'n' | 'turn' | 'name' | 'kind' | 'result'> {
  /** The Combat rating of the Agents at the start, in percent of that of the Enemies. */
  readonly ratio: number;
  /** ODDS, Odds of a Mission: with which it began, in percent; null where nobody told any. */
  readonly odds: number | null;
  readonly outcome: CombatOutcome;
  readonly agents: number;
  readonly dead: number;
  readonly incapacitated: number;
  readonly enemies: number;
  readonly enemiesAble: number;
}

const combatOf = ({
  n,
  turn,
  name,
  kind,
  result,
  ratings: { start },
  odds,
  end,
}: RunCombat): DigestCombat => ({
  n,
  turn,
  name,
  kind,
  result,
  ratio: partOf(start.agents, start.enemies) ?? Infinity,
  odds: typeof odds === 'number' ? 100 * odds : null,
  outcome: end.outcome,
  agents: end.agents.length,
  dead: deadOf(end.agents),
  incapacitated: incapacitatedOf(end.agents),
  enemies: end.enemies.length,
  enemiesAble: ableOf(end.enemies),
});

/** All that the summary reads of a run. */
export interface RunDigest {
  readonly id: string;
  /**
   * Why the summary does not count it; null where it does. A run that was stopped by somebody, or that failed, says
   * nothing of how a Campaign goes on, and one that an earlier Game build kept lacks what is measured now.
   */
  readonly leftOut: 'stopped' | 'failed' | 'earlier' | null;
  readonly failure: string | null;
  readonly turns: number;
  /** Null where it was played to its limit of Turns. */
  readonly ending: RunEnding | null;
  /** The values of each of `TIME_MEASURES`, by its identifier. */
  readonly overTime: ReadonlyMap<string, Float64Array>;
  readonly sites: readonly SettledSite[];
  readonly combats: readonly DigestCombat[];
  /** BASICAI, Tuning parameters: the Least odds with which it was played, in percent. */
  readonly leastOddsPct: number;
  readonly amounts: readonly Amount[];
  /** The worst that it shows of each of `DEFECT_SIGNS`, where that is one. */
  readonly signs: ReadonlyMap<string, Worst>;
}

const digests = new WeakMap<RunBody, RunDigest>();

/** The digest of a run that is over. */
export function digestOf({ head, body }: Run): RunDigest {
  const before = digests.get(body);
  if (before !== undefined) {
    return before;
  }
  const { turns, settled, game } = body;
  const isWhole = head.state === 'ended' || isPlayedToItsLimit(head);
  const digest: RunDigest = {
    id: head.id,
    leftOut:
      head.state === 'failed' ? 'failed' : !isWhole ? 'stopped' : settled === undefined ? 'earlier' : null,
    failure: head.failure,
    turns: turns.length,
    ending: head.ending,
    overTime: new Map(TIME_MEASURES.map((measure) => [measure.id, overTime(turns, measure)])),
    sites: settled ?? [],
    combats: body.combats.map(combatOf),
    leastOddsPct: game?.leastOddsPct ?? 0,
    amounts: amountsOf(body),
    signs: new Map(
      DEFECT_SIGNS.flatMap(({ id, least, worstOf }) => {
        const worst = worstOf(turns);
        return worst === null || worst.value < least ? [] : [[id, worst] as const];
      }),
    ),
  };
  digests.set(body, digest);
  return digest;
}

/** AIEXPECT, Loss share: that of a run, from 0 to 1; null where none of its Mission sites is over. */
export const lossShareOf = ({ sites }: Pick<RunDigest, 'sites'>): number | null =>
  sites.length === 0 ? null : sites.filter(({ result }) => result !== 'Won').length / sites.length;
