/**
 * Tests of CSIM, Combatant archetypes, on the module that decides the tab without a browser: the values changed for a
 * whole kind of Combatant, and Copy as GDR text, which copies `agent_archetypes.yaml` and `enemy_archetypes.yaml` with
 * them in them.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  NO_ARCHETYPE_EDITS,
  archetypeEditCount,
  archetypeValueOfText,
  archetypesCopyText,
  archetypesWith,
  keptArchetypeEdits,
  withArchetypeEdit,
  withoutArchetypeEdits,
} from '../../src/web/tactical-combat/archetypes.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import { authored, documentsOf, filesOf } from '../helpers/gdr-text.ts';

const archetypesOfBuild = async () =>
  ok((await startEngine()).engine.session.combatSimulator.getCombatantArchetypes());

describe('CSIM: Combatant archetypes', () => {
  it('a value changed stands in place of that of the Game build until it is that again or Reset is pressed', async () => {
    const archetypes = await archetypesOfBuild();
    const [first, second, ...rest] = archetypes;
    const level = first!.level + 5;
    const changed = withArchetypeEdit(first!, NO_ARCHETYPE_EDITS, 'level', level);
    const both = withArchetypeEdit(second!, changed, 'terror', 7);
    expect(archetypesWith(archetypes, both)).toEqual([
      { ...first!, level },
      { ...second!, terror: 7 },
      ...rest,
    ]);
    expect(archetypeEditCount(both)).toBe(2);
    expect(withArchetypeEdit(first!, both, 'level', first!.level)).toEqual(
      withoutArchetypeEdits(both, first!.id),
    );
    expect(withoutArchetypeEdits(changed, first!.id)).toEqual(NO_ARCHETYPE_EDITS);
  });

  it('a field takes only a value that a Combatant archetype permits', () => {
    expect(
      ['0', '5.2', '5.25', '100', '100.01', '5.255', '-1', '', 'fast'].map((text) =>
        archetypeValueOfText('level', text),
      ),
    ).toEqual([0, 520, 525, 10_000, null, null, null, null, null]);
    expect(['0', '100', '101'].map((text) => archetypeValueOfText('terror', text))).toEqual([0, 100, null]);
  });

  it('drops what is kept of a Combatant archetype that the Game build no longer has, and what is now its own value', async () => {
    const archetypes = await archetypesOfBuild();
    const agent = archetypes.find((archetype) => archetype.side === 'agents')!;
    const enemy = archetypes.find((archetype) => archetype.side === 'enemies')!;
    const kept = keptArchetypeEdits(archetypes, {
      gone_archetype: { level: 120 },
      [agent.id]: { terror: 1 },
      [enemy.id]: { level: enemy.level, terror: enemy.terror + 1 },
    });
    expect(kept).toEqual({ [enemy.id]: { terror: enemy.terror + 1 } });
  });

  it('Copy as GDR text copies each GDR file after a line naming it, with the changed values in it', async () => {
    const archetypes = await archetypesOfBuild();
    const paths = ['agents/agent_archetypes.yaml', 'combat/enemy_archetypes.yaml'];
    const unchanged = filesOf(archetypesCopyText(archetypes, NO_ARCHETYPE_EDITS));
    expect([...unchanged.keys()]).toEqual(paths);

    const enemy = archetypes.find((archetype) => archetype.side === 'enemies')!;
    const changed = filesOf(archetypesCopyText(archetypes, { [enemy.id]: { level: 640, terror: 12 } }));
    for (const path of paths) {
      const gdrs = authored(path) as Record<string, unknown>[];
      expect(documentsOf(unchanged.get(path) ?? '')).toEqual(gdrs);
      expect(documentsOf(changed.get(path) ?? '')).toEqual(
        gdrs.map((gdr) => (gdr['id'] === enemy.id ? { ...gdr, level: 6.4, terror: 12 } : gdr)),
      );
    }
  });
});
