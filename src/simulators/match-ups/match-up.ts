/**
 * VALUES, Match-up and Match-up run: a team of Agents set against the Enemies of one Mission site, which fights the same
 * Combats again and again with a single thing changed, and what a command keeps of many of them that were fought at once.
 * It is plain data, which goes into a file of the folder; see `match-up-files.ts`. Nothing here reads a browser.
 */
import type { CombatOutcome } from '../../engine/index.ts';
import type { AlikeAgents } from '../teams.ts';
import type { Variant } from '../variants/variant.ts';

/** BPASS, Which Match-ups count: about when in a Campaign the team could be there; see `moments.ts`. */
export type MomentId = 'early' | 'middle' | 'late';

/** BPASS, Which Match-ups count: in which way the team uses what a Player could have by then; see `moments.ts`. */
export type WayId = 'many' | 'few' | 'more';

/** The kinds of things that can be changed in a Match-up. */
export const CHANGED_KINDS = [
  'weapons',
  'armors',
  'explosives',
  'attributes',
  'exhaustion',
  'numbers',
] as const;
export type ChangedKind = (typeof CHANGED_KINDS)[number];

/**
 * Who has the thing: everybody in the team, or a third of them, the best first, while the others keep the usual one. How
 * many Agents go is only a matter of all of them.
 */
export type HeldBy = 'all' | 'third';

/** The single thing that is changed. */
export interface Change {
  readonly kind: ChangedKind;
  /**
   * The identifier of the Weapon, the Armor, or the Explosive that they have, or that of the Attribute in which they are
   * better, each empty for none; or their exhaustion in points; or how many of them go, in percent of the usual number.
   */
  readonly what: string;
  readonly by: HeldBy;
}

/** What was left of a side when a Combat ended. */
export interface Losses {
  readonly dead: number;
  readonly incapacitated: number;
  /** The Health and the armor that those of it who were still Able to fight had left, as a share of all it began with. */
  readonly left: number;
}

/** What a Match-up run keeps of a Tactical combat. */
export interface MatchUpCombat {
  readonly outcome: CombatOutcome;
  /** How long it took, in Ticks. */
  readonly time: number;
  readonly agents: Losses;
  readonly enemies: Losses;
  /** What it cost to compute, in milliseconds, while others were computed beside it. */
  readonly took: number;
}

/** So many of its Quick combats a team won. */
export interface QuickWins {
  readonly fought: number;
  readonly won: number;
}

/** A team of a Match-up: the usual one with a single thing changed. */
export interface MatchUpTeam {
  /** What was changed. The same team may stand for several changes, e.g. where a third gets what all of them have. */
  readonly shows: readonly Change[];
  readonly team: readonly AlikeAgents[];
  /** QCOMBAT, Quick win rate: of how many Quick combats it is, and how many of them were Won. */
  readonly quick: QuickWins;
  /** Its Tactical combats by their numbers: the first of each team of the run has the same luck, and so on. */
  readonly combats: readonly MatchUpCombat[];
}

export interface MatchUp {
  /** Its number in the run, from 1 on. */
  readonly n: number;
  readonly moment: MomentId;
  readonly way: WayId;
  /** The MissionSiteArchetype of its Mission site. */
  readonly site: string;
  /** The team before anything is changed. */
  readonly usual: readonly AlikeAgents[];
  readonly teams: readonly MatchUpTeam[];
}

/** A Match-up that was thought of and left out, and why. */
export interface LeftOut extends Pick<MatchUp, 'moment' | 'way' | 'site'> {
  /**
   * Even as many Agents as could be sent win too seldom, no change can still decide who wins, or it would be the same team
   * as in another way.
   */
  readonly why: 'tooHard' | 'settled' | 'same';
}

/** What a list tells of a Match-up run. */
interface MatchUpRunHead {
  readonly id: string;
  /** When it was begun, as an ISO time. */
  readonly begun: string;
  readonly gameBuild: string;
  /** Who had it fought, e.g. "Claude", and what it is to show. */
  readonly by: string;
  readonly why: string;
  /** VARIANT: absent for the game as it is. */
  readonly variant?: Variant;
  readonly kinds: readonly ChangedKind[];
  /** By which the luck of its Tactical combats differs from that of another run. */
  readonly seed: string;
  /** How many Tactical combats each team was to fight; the time may have been up before. */
  readonly combats: number;
}

export interface MatchUpRun {
  readonly head: MatchUpRunHead;
  readonly matchUps: readonly MatchUp[];
  readonly leftOut: readonly LeftOut[];
}

/** The seed of a Tactical combat of a run by its number, from 1 on. */
export const seedOfCombat = ({ seed }: Pick<MatchUpRunHead, 'seed'>, n: number): string => `${seed}-${n}`;

/** The team of a Match-up that shows a change; undefined where the run has none. */
export const teamThatShows = ({ teams }: MatchUp, { kind, what, by }: Change): MatchUpTeam | undefined =>
  teams.find(({ shows }) => shows.some((each) => each.kind === kind && each.what === what && each.by === by));
