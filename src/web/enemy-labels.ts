/**
 * GUI, Enemy labels: the name by which the GUI shows an Enemy, the `name` of their EnemyArchetype in lower case with
 * each space replaced by a hyphen, then a hyphen and their number among the Enemies of that EnemyArchetype at their
 * Mission site, counted from 1 in the Mission site's list of Enemies. Pure presentation; no gameplay rule.
 */

/** An Enemy of a Mission site's list of Enemies, in that list's order. */
export interface LabelledEnemy {
  readonly id: string;
  readonly archetype: string;
  readonly archetypeName: string;
}

/** The Enemy label of every Enemy of one Mission site, keyed by their Instance ID, e.g. enemy-19 → initiate-1. */
export function enemyLabels(enemies: readonly LabelledEnemy[]): ReadonlyMap<string, string> {
  const counts = new Map<string, number>();
  const labels = new Map<string, string>();
  for (const { id, archetype, archetypeName } of enemies) {
    const number = (counts.get(archetype) ?? 0) + 1;
    counts.set(archetype, number);
    labels.set(id, `${archetypeName.toLowerCase().replaceAll(' ', '-')}-${number}`);
  }
  return labels;
}
