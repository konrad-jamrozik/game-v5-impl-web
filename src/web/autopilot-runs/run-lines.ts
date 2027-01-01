/**
 * ASIM: what the screens of the Autopilot simulator and `npm run autopilot:read` say of a run, of its Combats, and of
 * what the runs of a launch gained by going on at once. Nothing here reads a browser.
 */
import type { CombatOutcome } from '../../engine/index.ts';
import { endingReasonsText, groupDigits, panicText } from '../format.ts';
import { ableOf, deadOf, incapacitatedOf } from '../../simulators/runs/comparing.ts';
import {
  DECIDED_BY_NAMES,
  isFought,
  isPlayedToItsLimit,
  type CombatEnd,
  type DecidedBy,
  type PersonAfter,
  type PlayedWith,
  type RunBody,
  type RunCombat,
  type RunEnding,
  type RunGame,
  type RunState,
} from '../../simulators/runs/run.ts';
import { variantLines } from '../../simulators/variants/variant.ts';
import type { FactionStats, RunStats } from '../../simulators/runs/run-stats.ts';

export type Tone = 'good' | 'warning' | 'bad' | 'accent' | 'muted';

/** A piece of a text in a tone of its own. */
export interface Part {
  readonly text: string;
  readonly tone?: Tone;
}

export const textOf = (parts: readonly Part[]): string => parts.map(({ text }) => text).join('');

/* Numbers */

/** How long something took, e.g. "8.3 s", "1 min 10 s", or "2 h 4 min". */
export function durationText(ms: number): string {
  const tenths = Math.round(ms / 100);
  if (tenths < 600) {
    return `${(tenths / 10).toFixed(1)} s`;
  }
  const seconds = Math.round(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  return minutes < 60
    ? `${minutes} min ${seconds % 60} s`
    : `${groupDigits(Math.floor(minutes / 60))} h ${minutes % 60} min`;
}

/** How long a Web Worker worked on a Combat, e.g. "3 ms" or "4.2 s". */
export const workText = (ms: number): string =>
  ms < 995 ? `${Math.max(1, Math.round(ms))} ms` : durationText(ms);

export const speedUpText = (speedUp: number): string => `${speedUp.toFixed(2)}×`;

/** A share from 0 to 1 as a percentage, e.g. "88%", or "85.7%" with one decimal. */
export const shareText = (share: number, decimals = 0): string => `${(share * 100).toFixed(decimals)}%`;

export const sizeText = (bytes: number): string =>
  bytes < 1e6 ? `${groupDigits(Math.ceil(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(1)} MB`;

export const several = (count: number, one: string, more = `${one}s`): string =>
  `${groupDigits(count)} ${count === 1 ? one : more}`;

/* Combats */

export const OUTCOME_TONES: Readonly<Record<CombatOutcome, Tone>> = {
  Won: 'good',
  Retreated: 'warning',
  Wiped: 'bad',
};

/** How many of a side were out of the fight at the end, e.g. "2 dead, 3 Incapacitated"; "nobody" for none. */
function outText(side: readonly PersonAfter[]): string {
  const [dead, incapacitated] = [deadOf(side), incapacitatedOf(side)];
  const parts = [
    ...(dead === 0 ? [] : [`${dead} dead`]),
    ...(incapacitated === 0 ? [] : [`${incapacitated} Incapacitated`]),
  ];
  return parts.length === 0 ? 'nobody' : parts.join(', ');
}

/**
 * What it came to beside its Combat outcome, e.g. "in 7 Combat rounds, Agents out: 2 dead, Enemies Able to fight: 0 of 18".
 * Only what nobody fought takes no time at all.
 */
export const endDetails = (end: CombatEnd, rounds: number): string =>
  `${rounds === 0 ? 'without a fight' : `in ${several(rounds, 'Combat round')}`}, Agents out: ${outText(end.agents)}, Enemies Able to fight: ${ableOf(end.enemies)} of ${end.enemies.length}`;

/** How a Combat ended in one line, e.g. "Won in 7 Combat rounds, Agents out: 2 dead, Enemies Able to fight: 0 of 18". */
export const endLine = (end: CombatEnd, rounds: number): string =>
  `${end.outcome} ${endDetails(end, rounds)}`;

/** As what a Combat of a run was fought, or what decided it without a fight, after its name. */
export const foughtAs = (kind: DecidedBy): string =>
  isFought(kind) ? ', as a Tactical combat' : `, by ${DECIDED_BY_NAMES[kind]}`;

/** GUI, Mission site titles: what a Mission was, without its name, e.g. "Red Dawn · Initiative · Turn 45". */
export const missionDetails = ({
  faction,
  kind,
  turn,
}: Pick<RunCombat, 'faction' | 'kind' | 'turn'>): string =>
  [faction, kind, `Turn ${groupDigits(turn)}`].filter((part) => part !== '').join(' · ');

/* A run */

/** How a run stands, or how it came to its end. */
export interface Standing extends Pick<PlayedWith, 'turns'> {
  /** `waiting` until it has begun. */
  readonly state: 'waiting' | 'playing' | RunState;
  readonly ending: RunEnding | null;
  /** The Current Turn. */
  readonly turn: number;
}

/** The limit of Turns that a run was played to; null for one that ended otherwise or still goes on. */
const limitOf = ({ state, turn, turns }: Standing): number | null =>
  turns !== undefined && state === 'stopped' && isPlayedToItsLimit({ state, turn, turns }) ? turns : null;

/** How a run stands or how it ended, e.g. "Defeat T148", or "T100" for one that was to be played for 100 Turns. */
export function standingOf(standing: Standing): Part {
  const { state, ending } = standing;
  switch (state) {
    case 'waiting':
      return { text: 'waiting', tone: 'muted' };
    case 'playing':
      return { text: 'playing', tone: 'accent' };
    case 'failed':
      return { text: 'failed', tone: 'bad' };
    case 'stopped': {
      const limit = limitOf(standing);
      return limit === null ? { text: 'stopped', tone: 'muted' } : { text: `to T${groupDigits(limit)}` };
    }
    case 'ended':
      return ending === null
        ? { text: 'ended' }
        : {
            text: `${ending.ending} T${groupDigits(ending.turn)}`,
            tone: ending.ending === 'Victory' ? 'good' : 'bad',
          };
  }
}

/** The same in a sentence, e.g. "Defeat in Turn 148: Panic reached its limit". */
export function standingText(standing: Standing): string {
  const { state, ending, turn } = standing;
  if (state === 'ended' && ending !== null) {
    return `${ending.ending} in Turn ${groupDigits(ending.turn)}: ${endingReasonsText(ending.reasons)}`;
  }
  const limit = limitOf(standing);
  if (limit !== null) {
    return `Played for ${several(limit, 'Turn')}`;
  }
  const at = `in Turn ${groupDigits(turn)}`;
  return {
    waiting: 'Waiting for its turn',
    playing: `Playing, ${at}`,
    stopped: `Stopped ${at}`,
    failed: `Failed ${at}`,
    ended: `Ended ${at}`,
  }[state];
}

/** To which end a run came, whatever the Turn was: a Campaign ending, the Turns it was to be played, or its state. */
export const endOf = (run: Standing): string =>
  run.ending?.ending ?? (limitOf(run) === null ? run.state : standingOf(run).text);

/** How often some runs came to each end, e.g. "Victory 12, Defeat 7, stopped 1". */
export function endsText(runs: readonly Standing[]): string {
  const counts = new Map<string, number>();
  for (const run of runs) {
    const end = endOf(run);
    counts.set(end, (counts.get(end) ?? 0) + 1);
  }
  return [...counts].map(([end, count]) => `${end} ${groupDigits(count)}`).join(', ');
}

/**
 * With what runs are played beside what decides their Missions, e.g. "for 100 Turns" and "combat-margin-110"; nothing for
 * the game as it is until the Campaign ending.
 */
export function playedWithFacts({
  turns,
  variant,
}: Pick<PlayedWith, 'turns' | 'variant'>): readonly { readonly text: string; readonly help: string }[] {
  return [
    ...(turns === undefined
      ? []
      : [{ text: `for ${several(turns, 'Turn')}`, help: 'After so many Turns a run is stopped' }]),
    ...(variant === undefined ? [] : [{ text: variant.name, help: variantLines(variant).join('\n') }]),
  ];
}

/** A line of the stats of a run. */
interface StatLine {
  readonly label: string;
  readonly tooltip: string;
  readonly parts: readonly Part[];
  /** For a list, which may be long: on how many lines of the screen it goes on at most. */
  readonly rows?: number;
}

interface StatGroup {
  readonly name: string;
  readonly lines: readonly StatLine[];
}

const muted = (text: string): Part => ({ text, tone: 'muted' });

const line = (label: string, tooltip: string, ...parts: readonly (Part | string)[]): StatLine => ({
  label,
  tooltip,
  parts: parts.map((part) => (typeof part === 'string' ? { text: part } : part)),
});

/** How many Missions were Won, Lost, and Expired, e.g. "12 / 3 / 1". */
export const missionCounts = ({ won, lost, expired }: RunStats['missions']['Response']): readonly Part[] => [
  { text: groupDigits(won), tone: 'good' },
  muted(' / '),
  { text: groupDigits(lost), tone: lost > 0 ? 'bad' : 'muted' },
  muted(' / '),
  { text: groupDigits(expired), tone: expired > 0 ? 'warning' : 'muted' },
];

const mean = (value: number): string => (Math.floor(value * 10) / 10).toFixed(1);
/** An Odds strength; a run that an earlier Game build kept has none. */
const strengthText = (strength: number | null | undefined): string =>
  strength === null || strength === undefined ? '–' : mean(strength);

/**
 * ASIM, An Autopilot run while it goes on: how the Campaign of a run stands, in four groups: its Agency, the work of
 * its Agents, its strength, and its Missions.
 */
export function statGroupsOf(
  stats: RunStats,
  { game, combats }: Pick<RunBody, 'game' | 'combats'>,
): readonly StatGroup[] {
  const at = (kind: string): number => stats.assignments[kind] ?? 0;
  const resting = (kind: 'Standby' | 'Training', tooltip: string): StatLine =>
    line(
      kind,
      `${tooltip}, and after it how many of them are Deployable Agents who are Fit to start work`,
      groupDigits(at(kind)),
      muted(` (${groupDigits(stats.restedDeployable[kind] ?? 0)} fit)`),
    );
  const { strike } = stats;
  const upgrades = (game?.upgrades ?? []).flatMap(({ id, name }) => {
    const times = stats.upgrades[id] ?? 0;
    return times === 0 ? [] : [`${name}\u00a0×${groupDigits(times)}`];
  });
  const outcomes = (outcome: CombatOutcome): number =>
    combats.filter(({ end }) => end.outcome === outcome).length;
  return [
    {
      name: 'Agency',
      lines: [
        line(
          'Panic',
          game === null ? 'Panic' : `Panic; the Campaign is lost at ${groupDigits(game.panicLimit)}%`,
          panicText(stats.panicHundredths),
        ),
        line('Money', 'Money', {
          text: groupDigits(stats.money),
          ...(stats.money < 0 ? { tone: 'bad' } : {}),
        }),
        line('Funding', 'Funding', groupDigits(stats.funding)),
        line('Income', 'Projected income', groupDigits(stats.projectedIncome)),
        line('Upkeep', 'Projected upkeep', groupDigits(stats.projectedUpkeep)),
        line(
          'Agents',
          'Serving Agents of the Agent cap',
          groupDigits(stats.agents),
          muted(` / ${groupDigits(stats.agentCap)}`),
        ),
        line('Hired', 'Agents hired, beyond those with whom the Campaign started', groupDigits(stats.hired)),
        line('Killed', 'Agents Killed', {
          text: groupDigits(stats.killed),
          ...(stats.killed > 0 ? { tone: 'bad' } : {}),
        }),
        line('Dismissed', 'Agents Dismissed', groupDigits(stats.dismissed)),
      ],
    },
    {
      name: 'Work',
      lines: [
        resting('Standby', 'Agents on Standby, those In transit to it included'),
        resting('Training', 'Agents on Training, those In transit to it included'),
        line(
          'Contracting',
          'Agents on Contracting, those In transit to it included',
          groupDigits(at('Contracting')),
        ),
        line(
          'Investigation',
          'Agents on an Investigation, those In transit to one included',
          groupDigits(at('Investigation')),
        ),
        line('Recovery', 'Agents on Recovery', groupDigits(at('Recovery'))),
        line(
          'Deployed',
          'Agents who are Deployed',
          groupDigits(at('Deployed')),
          muted(` / ${groupDigits(stats.transportCap)}`),
        ),
        line(
          'Research',
          'The projected progress gain of every Active Investigation together, in progress points per Turn',
          mean(stats.research),
          muted(' per Turn'),
        ),
        {
          ...line(
            'Leads',
            'The Lead of each Active Investigation, and after it the Agents of its team',
            ...(stats.investigatedLeads.length === 0
              ? [muted('none')]
              : stats.investigatedLeads.flatMap(({ name, agents }, place) => [
                  { text: `${place === 0 ? '' : ', '}${name}` },
                  muted(`\u00a0${groupDigits(agents)}`),
                ])),
          ),
          rows: 2,
        },
      ],
    },
    {
      name: 'Strength',
      lines: [
        line(
          'All Agents',
          'The Combat rating of all Serving Agents together, if they were Rested and unhurt',
          { text: groupDigits(stats.ratingFresh), tone: 'accent' },
        ),
        line(
          'Deployable',
          'The Combat rating of the Deployable Agents as they are now, and how many they are',
          groupDigits(stats.ratingReady),
          muted(` (${groupDigits(stats.ready)})`),
        ),
        line('Average level', 'The mean Average level of the Serving Agents', mean(stats.averageLevel)),
        line(
          'Strike team',
          'For how many Standard Agents the Strike team counts when it is rested, against the Strike goal, and its Agents of as many as the Strike goal asks for',
          ...(strike === null
            ? [muted('no Strike goal')]
            : [
                {
                  text: strengthText(strike.strength),
                  tone: strike.gap ? ('bad' as const) : ('good' as const),
                },
                muted(
                  ` / ${strengthText(strike.goalStrength)} (${groupDigits(strike.size)} / ${groupDigits(strike.wanted)})`,
                ),
              ]),
        ),
        line(
          'Threat',
          'For how many Standard Agents a team has to count against what the Basic Autopilot AI expects of the Factions next',
          ...(strike === null || strike.threatStrength === null
            ? [muted('–')]
            : [strengthText(strike.threatStrength)]),
        ),
        line(
          'Next rung',
          'The weakest Next rung: the weakest kind of Initiative Mission site still to be Won against a Faction, and for how many Standard Agents a team has to count there',
          ...(strike === null || strike.rung === null
            ? [muted('–')]
            : [strike.rung.name, muted(` ${strengthText(strike.rung.strength)}`)]),
        ),
        {
          ...line(
            'Ammo short',
            'The AmmoTypes that are Ammo short',
            ...(stats.ammoShort.length === 0
              ? [muted('none')]
              : [{ text: stats.ammoShort.join(', '), tone: 'bad' as const }]),
          ),
          rows: 3,
        },
      ],
    },
    {
      name: 'Missions',
      lines: [
        line(
          'Response',
          'Response Mission sites: Won / Lost / Expired',
          ...missionCounts(stats.missions.Response),
        ),
        line(
          'Initiative',
          'Initiative Mission sites: Won / Lost / Expired',
          ...missionCounts(stats.missions.Initiative),
        ),
        line(
          'Combats',
          'Combats by their Combat outcome: Won / Retreated / Wiped',
          { text: groupDigits(outcomes('Won')), tone: 'good' },
          muted(' / '),
          { text: groupDigits(outcomes('Retreated')), tone: outcomes('Retreated') > 0 ? 'warning' : 'muted' },
          muted(' / '),
          { text: groupDigits(outcomes('Wiped')), tone: outcomes('Wiped') > 0 ? 'bad' : 'muted' },
        ),
        line(
          'Factions',
          'Eliminated Factions',
          groupDigits(eliminatedOf(stats)),
          muted(` / ${groupDigits(stats.factions.length)} Eliminated`),
        ),
        {
          ...line(
            'Upgrades',
            'How often each Upgrade was bought',
            upgrades.length === 0 ? muted('none') : upgrades.join(', '),
          ),
          rows: 5,
        },
      ],
    },
  ];
}

export const eliminatedOf = ({ factions }: RunStats): number =>
  factions.filter(({ eliminated }) => eliminated).length;

/** What `factionCardsOf` tells of each Faction, in this order. */
export const CHECK_NAMES = ['Odds', 'Agents', 'Transport', 'Site'] as const;

/** One thing that a Winning team needs, and whether the Agency has it. */
interface Check extends StatLine {
  readonly holds: boolean;
}

/** What stands between the Agency and the next Initiative Mission site to be Won against a Faction. */
interface FactionCard {
  readonly id: string;
  readonly name: string;
  /** What comes next, e.g. "Raid outpost", with its Initiative operation level; or that the Faction is Eliminated. */
  readonly next: Part;
  readonly level: number | null;
  readonly checks: readonly Check[];
}

function leadLine({ lead, site }: NonNullable<FactionStats['next']>): readonly Part[] {
  if (site !== null) {
    return [{ text: 'Active' }, muted(`, expires in ${several(site.turnsUntilExpiration, 'Turn')}`)];
  }
  if (lead === null) {
    return [muted('Lead not discovered')];
  }
  if (lead.completions > 0) {
    return [
      { text: `Lead completed ×${groupDigits(lead.completions)}` },
      ...(lead.investigating ? [muted(', investigated again')] : []),
    ];
  }
  return [
    {
      text: lead.investigating
        ? 'Lead investigated'
        : lead.available
          ? 'Lead available'
          : `Lead ${lead.status.toLowerCase()}`,
    },
  ];
}

/** BASICAI, Winning team: whether the Agency could send one to the next Initiative Mission site of each Faction. */
export function factionCardsOf(stats: RunStats, game: RunGame | null): readonly FactionCard[] {
  return stats.factions.map(({ id, name, eliminated, next }) => {
    if (eliminated || next === null || game === null) {
      return {
        id,
        name,
        next: eliminated ? { text: 'Eliminated', tone: 'good' } : muted('nothing left'),
        level: null,
        checks: [],
      };
    }
    const needed = Math.max(1, Math.ceil(next.enemies / game.enemiesPerAgent - 1e-9));
    const free = stats.transportCap - (stats.assignments['Deployed'] ?? 0);
    const { odds } = next;
    const { leastOddsPct } = game;
    const check = (
      label: (typeof CHECK_NAMES)[number],
      tooltip: string,
      holds: boolean,
      ...parts: readonly (Part | string)[]
    ): Check => ({
      ...line(label, tooltip, ...parts),
      holds,
    });
    return {
      id,
      name,
      next: { text: next.name },
      level: next.level,
      checks: [
        check(
          'Odds',
          `The odds of the strongest Deployable Agents for whom there is room, against ${several(next.enemies, 'Enemy', 'Enemies')}, and the Least odds`,
          odds !== undefined && leastOddsPct !== undefined && 100 * odds >= leastOddsPct,
          odds === undefined ? '–' : shareText(odds),
          muted(leastOddsPct === undefined ? '' : ` / ${leastOddsPct}%`),
        ),
        check(
          'Agents',
          `The Deployable Agents against those needed: one for every ${game.enemiesPerAgent} Enemies`,
          stats.ready >= needed,
          groupDigits(stats.ready),
          muted(` / ${groupDigits(needed)}`),
        ),
        check(
          'Transport',
          'The places left of the Transport cap against the Agents needed',
          free >= needed,
          groupDigits(free),
          muted(` / ${groupDigits(needed)}`),
        ),
        check(
          'Site',
          'Whether a Mission site of it is Active, or how the Lead stands that creates it',
          next.site !== null,
          ...leadLine(next),
        ),
      ],
    };
  });
}
