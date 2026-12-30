/** How the Tactical combat of a Mission stands while a Web Worker fights it, as much of it as the screen shows. */
import type { Side, TacticalCombatState, TacticalCondition, TacticalLogEntry } from '../../engine/index.ts';

/** A place on the Combat map, in Tiles from its north-west corner. */
export interface PlaceLook {
  readonly x: number;
  readonly y: number;
}

/** One Combatant, at the middle of the Tile they are on. */
export interface CombatantLook extends PlaceLook {
  /** What they have left of their Health, from 0 to 1. */
  readonly health: number;
  readonly armor: number;
  readonly condition: TacticalCondition;
}

/** Somebody shot at somebody, or hit them hand to hand. */
export interface ShotLook {
  readonly side: Side;
  readonly from: PlaceLook;
  readonly to: PlaceLook;
}

export interface FightLook {
  /** In Ticks. */
  readonly time: number;
  /** The Combatants of each side in the order of the Tactical setup seed. */
  readonly sides: Readonly<Record<Side, readonly CombatantLook[]>>;
  /** What was shot since the look before. */
  readonly shots: readonly ShotLook[];
  /** Where Explosives burst since the look before. */
  readonly blasts: readonly PlaceLook[];
}

const middleOf = ({ x, y }: PlaceLook): PlaceLook => ({ x: x + 0.5, y: y + 0.5 });

/**
 * What the screen shows of a Tactical combat that stands as `state`, which may change after the call. `told` is how many
 * entries its Tactical log had at the look before.
 */
export function lookOf(
  { time, combatants, log }: Pick<TacticalCombatState, 'time' | 'combatants' | 'log'>,
  told: number,
): FightLook {
  const sideOf = new Map(combatants.map(({ id, side }) => [id, side]));
  const news: readonly TacticalLogEntry[] = log.slice(told);
  const ofSide = (side: Side): CombatantLook[] =>
    combatants
      .filter((combatant) => combatant.side === side)
      .map((combatant) => ({
        ...middleOf(combatant.tile),
        health: combatant.healthHundredths / combatant.mostHealthHundredths,
        armor: combatant.currentArmor,
        condition: combatant.condition,
      }));
  return {
    time,
    sides: { agents: ofSide('agents'), enemies: ofSide('enemies') },
    shots: news.flatMap((entry) => {
      if (entry.kind !== 'blow' && (entry.kind !== 'fire' || entry.shots.length === 0)) {
        return [];
      }
      const side = sideOf.get(entry.kind === 'blow' ? entry.striker : entry.shooter);
      return side === undefined ? [] : [{ side, from: middleOf(entry.from), to: middleOf(entry.to) }];
    }),
    blasts: news.flatMap((entry) => (entry.kind === 'blast' ? [middleOf(entry.tile)] : [])),
  };
}

/** Whether somebody is out of the fight. */
export const isOut = ({ condition }: Pick<CombatantLook, 'condition'>): boolean =>
  condition !== 'ableToFight';

/** The condition of everybody of each side, by a look or by a Result. */
export type Standing = Readonly<Record<Side, readonly Pick<CombatantLook, 'condition'>[]>>;

/** How many of each side are out of the fight; nobody where nothing has begun. */
export const outOfTheFight = (standing: Standing | null): Readonly<Record<Side, number>> => ({
  agents: standing?.agents.filter(isOut).length ?? 0,
  enemies: standing?.enemies.filter(isOut).length ?? 0,
});
