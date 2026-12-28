/**
 * MVIEW, Selected Mission site: a Mission site's Enemies counted by EnemyArchetype, one line each, in ascending order
 * of one Enemy's Combat rating, and those of equal Combat rating in the EnemyArchetype order of GUI, EnemyArchetype
 * order: the authored order of the EnemyArchetype GDR file.
 */
import { groupDigits } from './format.ts';

export interface EnemyGroup {
  readonly archetype: string;
  readonly count: number;
  /** The level of each of the twelve Attributes of the Enemies of the group. */
  readonly level: number;
  /** The Combat rating of one Enemy of the group; Enemies of one EnemyArchetype have equal values until they fight. */
  readonly combatRating: number;
  /** How many there are of whom, as the Player reads it, e.g. "17 Initiates" or "1 Commander". */
  readonly name: string;
}

/**
 * Groups `enemies` by EnemyArchetype. `archetypeOrder` lists the EnemyArchetype IDs in their GDR file order; an
 * EnemyArchetype missing from it comes after those in it.
 */
export function enemyGroups(
  enemies: readonly {
    readonly archetype: string;
    readonly archetypeName: string;
    readonly level: number;
    readonly combatRating: number;
  }[],
  archetypeOrder: readonly string[],
): EnemyGroup[] {
  const groups = new Map<string, { name: string; count: number; level: number; combatRating: number }>();
  for (const { archetype, archetypeName, level, combatRating } of enemies) {
    const group = groups.get(archetype);
    if (group === undefined) {
      groups.set(archetype, { name: archetypeName, count: 1, level, combatRating });
    } else {
      group.count += 1;
    }
  }
  const rank = (archetype: string) => {
    const at = archetypeOrder.indexOf(archetype);
    return at < 0 ? archetypeOrder.length : at;
  };
  return [...groups.entries()]
    .sort(([a, x], [b, y]) => x.combatRating - y.combatRating || rank(a) - rank(b))
    .map(([archetype, { name, count, level, combatRating }]) => ({
      archetype,
      count,
      level,
      combatRating,
      name: `${groupDigits(count)} ${name}${count === 1 ? '' : 's'}`,
    }));
}

/** MVIEW, Deploy table: the Enemies in one line, e.g. "9 Enemies: 4 Initiates, 4 Operatives, 1 Handler". */
export function enemiesText(groups: readonly EnemyGroup[]): string {
  const count = groups.reduce((sum, group) => sum + group.count, 0);
  return `${groupDigits(count)} ${count === 1 ? 'Enemy' : 'Enemies'}: ${groups.map((group) => group.name).join(', ')}`;
}
