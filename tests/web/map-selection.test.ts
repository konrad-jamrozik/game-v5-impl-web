/** CSIM2, Map selection: in which order the Combat maps are offered, and which Mission is told of each. */
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import type { CombatMap, CombatSimulatorContent } from '../../src/engine/index.ts';
import { mapGroupsOf, type MapEntry, type MapGroup } from '../../src/web/map-selection.ts';
import { ok, startEngine } from '../helpers/engine.ts';

let content: CombatSimulatorContent;
let builtIn: readonly CombatMap[];
let groups: readonly MapGroup[];

beforeAll(async () => {
  const { engine } = await startEngine();
  content = ok(engine.session.combatSimulator.getContent());
  builtIn = ok(engine.session.combatSimulator.getCombatMaps());
  groups = mapGroupsOf(content, builtIn, [{ ...builtIn[0]!, id: 'custom:1', name: 'My yard' }]);
});

const entriesOf = (group: MapGroup['id']): readonly MapEntry[] =>
  groups.find(({ id }) => id === group)?.entries ?? [];

describe('CSIM2: Map selection', () => {
  it('offers the Combat maps of the Missions first, then those of no Mission, and the Custom ones last', () => {
    expect(groups.map(({ id }) => id)).toEqual(['initiative', 'response', 'none', 'custom']);
    expect(entriesOf('custom').map(({ map }) => map.name)).toEqual(['My yard']);
    const fought = new Set(content.missionSiteArchetypes.map(({ combatMap }) => combatMap));
    expect(entriesOf('none').map(({ map }) => map.id)).toEqual(
      builtIn.map(({ id }) => id).filter((id) => !fought.has(id)),
    );
  });

  it('tells the Mission of a Combat map with its Enemies, Response Missions by their Faction operation level', () => {
    const missions = [...entriesOf('initiative'), ...entriesOf('response')];
    expect(missions.map(({ id }) => id).toSorted()).toEqual(
      content.missionSiteArchetypes.map(({ id }) => id).toSorted(),
    );
    for (const { id, map, mission } of missions) {
      const site = content.missionSiteArchetypes.find((each) => each.id === id)!;
      expect([map.id, mission!.name, mission!.teamLimit]).toEqual([
        site.combatMap,
        site.name,
        site.teamLimit,
      ]);
      expect(mission!.enemyCount).toBe(site.enemies.reduce((sum, { count }) => sum + count, 0));
    }
    const levels = entriesOf('response').map(({ mission }) => mission!.operationLevel!);
    expect(levels).toEqual(levels.toSorted((a, b) => a - b));
  });
});
