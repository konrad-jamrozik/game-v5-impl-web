/** MVIEW, Selected Mission site: the Enemies counted by EnemyArchetype. */
import { describe, expect, it } from 'vite-plus/test';
import { enemiesText, enemyGroups } from '../../src/web/enemy-groups.ts';

const ORDER = ['initiate', 'operative', 'handler', 'soldier', 'commander'];
const enemy = (archetype: string, archetypeName: string, combatRating: number, level = 500) => ({
  archetype,
  archetypeName,
  combatRating,
  level,
});

describe('MVIEW: Enemy lines of a Mission site', () => {
  it('counts the Enemies of each EnemyArchetype, in ascending order of one Enemy’s Combat rating', () => {
    const enemies = [
      enemy('soldier', 'Soldier', 200),
      ...Array.from({ length: 17 }, () => enemy('initiate', 'Initiate', 80, 200)),
      enemy('commander', 'Commander', 300, 900),
      enemy('soldier', 'Soldier', 200),
    ];
    const groups = enemyGroups(enemies, ORDER);
    expect(groups).toEqual([
      { archetype: 'initiate', count: 17, level: 200, combatRating: 80, name: '17 Initiates' },
      { archetype: 'soldier', count: 2, level: 500, combatRating: 200, name: '2 Soldiers' },
      { archetype: 'commander', count: 1, level: 900, combatRating: 300, name: '1 Commander' },
    ]);
    expect(enemiesText(groups)).toBe('20 Enemies: 17 Initiates, 2 Soldiers, 1 Commander');
  });

  it('breaks ties of Combat rating by the EnemyArchetype order, not by the Enemies’ order', () => {
    const enemies = [enemy('handler', 'Handler', 100), enemy('operative', 'Operative', 100)];
    expect(enemyGroups(enemies, ORDER).map((group) => group.archetype)).toEqual(['operative', 'handler']);
  });
});
