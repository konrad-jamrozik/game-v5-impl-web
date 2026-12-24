/**
 * TBENCH, Benchmark expectations: what a fight of a Tactical AI benchmark came to, as these read it, whichever Combat
 * mode it was fought in. `scripts/ai-benchmark-record.ts` writes one while the fight is played. Nothing here reads a
 * browser.
 *
 * A Combat round is one of the Turn-based Tactical combat; in a Simultaneous one, as much time as a Phase has counts as
 * one, since that is what each Combatant can do in either.
 */
import type { CombatMode, Direction, Facing, Side, TilePosition } from '../../engine/index.ts';

/** One Combatant of the fight. */
export interface RecordedCombatant {
  readonly id: string;
  readonly side: Side;
  readonly name: string;
  readonly start: TilePosition;
  /** The Combat round in which it stopped being Able to fight, and who brought it down; null where nobody did. */
  readonly out: { readonly round: number; readonly time: number; readonly by: string | null } | null;
}

/** One shot of a Shot type, with all its Fires. */
export interface RecordedShot {
  readonly round: number;
  readonly time: number;
  readonly by: string;
  readonly side: Side;
  readonly from: TilePosition;
  readonly target: string;
  readonly to: TilePosition;
  readonly reaction: boolean;
  /** The Combatants it hit, and those that fell by it. */
  readonly hits: readonly string[];
  readonly fell: readonly string[];
}

/** One Step. */
export interface RecordedStep {
  readonly round: number;
  readonly time: number;
  readonly by: string;
  readonly side: Side;
  readonly from: TilePosition;
  readonly to: TilePosition;
}

/** Where a Combatant Able to fight stood at the end of a Phase of its side, or of a Combat round where it then stood still. */
export interface RecordedStop {
  readonly round: number;
  readonly by: string;
  readonly side: Side;
  readonly tile: TilePosition;
  readonly kneeling: boolean;
  readonly lean: Direction | null;
  readonly facing: Facing;
  readonly ducking: boolean;
  /** What of its body, from 0 to 1, the known opponent shows that sees the most of it; null where its side knows of none. */
  readonly shown: number | null;
  /** The least that a Kneeling body would show to the same opponents on a Tile that it reaches with a few Steps. */
  readonly shelter: number | null;
  /** Whether the nearest known opponent that has it in sight stands behind its back. */
  readonly backTurned: boolean;
  /** How far off the nearest of its own side stood, in Tiles; null where nobody was left. */
  readonly nearest: number | null;
}

/** What no Tactical AI may do in any fight, whatever the benchmark; `NONSENSE` says what each is. */
export type NonsenseKind =
  | 'fidget'
  | 'toAndFro'
  | 'wanders'
  | 'walksIntoFire'
  | 'inTheOpen'
  | 'backTurned'
  | 'bunched'
  | 'idle'
  | 'bystander'
  | 'friendlyFire'
  | 'atTheFallen';

/** One time that a Combatant did something of that kind. */
export interface RecordedNonsense {
  readonly kind: NonsenseKind;
  readonly round: number;
  /** Who, by its name; null where it was a whole side. */
  readonly who: string | null;
  readonly side: Side;
  /** Where and what, for whoever looks it up in the fight. */
  readonly what: string;
}

/** What a fight came to. */
export interface FightRecord {
  readonly mode: CombatMode;
  readonly seed: string;
  /** The Combat round in which it ended or was stopped. */
  readonly rounds: number;
  /** Whether it ended by itself, e.g. by a retreat, and was not stopped. */
  readonly ended: boolean;
  /** The side that had somebody Able to fight left when the other had nobody; null where it was stopped. */
  readonly won: Side | null;
  readonly combatants: readonly RecordedCombatant[];
  readonly shots: readonly RecordedShot[];
  readonly steps: readonly RecordedStep[];
  readonly stops: readonly RecordedStop[];
  readonly nonsense: readonly RecordedNonsense[];
  /** How long the engine took over the fight, in milliseconds. */
  readonly took: number;
}
