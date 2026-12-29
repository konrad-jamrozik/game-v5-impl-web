/**
 * ODDS, Odds sample: what a command keeps of the many Tactical combats from which the Odds model learns, and of those by
 * which it is tested. It is plain data, which goes into one file of the folder; see `odds-sample-files.ts`. Nothing here
 * reads a browser.
 */
import type { CombatantResult } from '../../engine/index.ts';
import type { MatchUpCombat, QuickWins } from '../match-ups/match-up.ts';
import type { AlikeAgents } from '../teams.ts';
import type { Variant } from '../variants/variant.ts';

/** ODDS, Which teams fight: about when in a Campaign a Player could have the team; see `team-kinds.ts`. */
export const STAGES = ['turn20', 'turn50', 'turn100', 'turn150', 'turn250', 'beyond'] as const;
export type StageId = (typeof STAGES)[number];

/** ODDS, Which teams fight: in which way it is put together; see `team-kinds.ts`. */
export const TEAM_KINDS = [
  'alike',
  'elite',
  'few',
  'crowd',
  'oneWeapon',
  'twoWeapons',
  'armored',
  'armed',
  'grenades',
  'tired',
  'drawn',
] as const;
export type TeamKindId = (typeof TEAM_KINDS)[number];

/** ODDS, Fights to learn from and fights to test by. */
type SamplePart = 'learn' | 'test';

/** What is kept of a Tactical combat: also what became of each Combatant, those of a side in the order of its setup. */
interface SampleCombat extends MatchUpCombat {
  readonly fates: {
    readonly agents: readonly CombatantResult[];
    readonly enemies: readonly CombatantResult[];
  };
}

/** A team that was drawn for a Mission site, and its one Tactical combat there. */
export interface SampleFight {
  /** Its number in the sample, from 1 on. */
  readonly n: number;
  /** With which number it was drawn. Teams of the same number are the same but for the Weapon that everybody has. */
  readonly draw: number;
  readonly part: SamplePart;
  /** The MissionSiteArchetype of its Mission site. */
  readonly site: string;
  readonly stage: StageId;
  readonly kind: TeamKindId;
  readonly team: readonly AlikeAgents[];
  /** Its Quick combats, by which its size was found. */
  readonly quick: QuickWins;
  /** Null until it has been fought. */
  readonly combat: SampleCombat | null;
}

/** What the command spent its time with, so that a report can tell where the time went. */
export interface TimeSpent {
  readonly on: 'drawing' | 'fighting';
  /** An ISO time. */
  readonly began: string;
  /** How long it took by the clock, in milliseconds, how much of it at once, and how many fights came of it. */
  readonly took: number;
  readonly threads: number;
  readonly fights: number;
}

export interface OddsSample {
  readonly head: {
    readonly id: string;
    /** When it was begun, as an ISO time. */
    readonly begun: string;
    readonly gameBuild: string;
    /** Who had it fought, e.g. "Claude", and what it is for. */
    readonly by: string;
    readonly why: string;
    /** VARIANT: absent for the game as it is. */
    readonly variant?: Variant;
    /** From which the teams are drawn, and by which the luck of the Tactical combats differs from that of another one. */
    readonly seed: string;
    readonly spent: readonly TimeSpent[];
  };
  readonly fights: readonly SampleFight[];
  /** Where no team was found that is worth a fight, by the number of the draw. */
  readonly leftOut: readonly { readonly draw: number; readonly site: string }[];
}

/** The seed of the Tactical combat of a team that was drawn with a number: the same for all teams of that number. */
export const seedOfDraw = ({ seed }: Pick<OddsSample['head'], 'seed'>, draw: number): string =>
  `${seed}-${draw}`;
