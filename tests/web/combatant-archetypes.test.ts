/**
 * Tests of CSIM2, Combatant archetypes, on the module that decides the tab without a browser: the values changed for a
 * whole kind of Combatant, and Copy as GDR text, which copies `combatant_archetypes.yaml` with them in it.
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
} from '../../src/web/combat-v2/archetypes.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import { authored, documentsOf, filesOf } from '../helpers/gdr-text.ts';

const archetypesOfBuild = async () =>
  ok((await startEngine()).engine.session.combatSimulator.getCombatantArchetypes());

describe('CSIM2: Combatant archetypes', () => {
  it('a value changed stands in place of that of the Game build until it is that again or Reset is pressed', async () => {
    const archetypes = await archetypesOfBuild();
    const [first, second, ...rest] = archetypes;
    const speed = first!.attributes.speed + 5;
    const changed = withArchetypeEdit(first!, NO_ARCHETYPE_EDITS, 'speed', speed);
    const both = withArchetypeEdit(second!, changed, 'terror', 7);
    expect(archetypesWith(archetypes, both)).toEqual([
      { ...first!, attributes: { ...first!.attributes, speed } },
      { ...second!, terror: 7 },
      ...rest,
    ]);
    expect(archetypeEditCount(both)).toBe(2);
    expect(withArchetypeEdit(first!, both, 'speed', first!.attributes.speed)).toEqual(
      withoutArchetypeEdits(both, first!.id),
    );
    expect(withoutArchetypeEdits(changed, first!.id)).toEqual(NO_ARCHETYPE_EDITS);
  });

  it('a field takes only a value that a CombatantArchetype permits', () => {
    expect(
      ['1', '1000', '0', '1001', '99.5', '', 'fast'].map((text) => archetypeValueOfText('speed', text)),
    ).toEqual([1, 1000, null, null, null, null, null]);
    expect(['0', '100', '101'].map((text) => archetypeValueOfText('terror', text))).toEqual([0, 100, null]);
  });

  it('drops what is kept of a Combatant archetype that the Game build no longer has, and what is now its own value', async () => {
    const archetypes = await archetypesOfBuild();
    const [first] = archetypes;
    const kept = keptArchetypeEdits(archetypes, {
      gone_archetype: { speed: 120 },
      [first!.id]: { speed: first!.attributes.speed, stealth: first!.attributes.stealth + 1 },
    });
    expect(kept).toEqual({ [first!.id]: { stealth: first!.attributes.stealth + 1 } });
  });

  it('Copy as GDR text copies the GDR file after a line naming it, with the changed values in it', async () => {
    const archetypes = await archetypesOfBuild();
    const path = 'attributes/combatant_archetypes.yaml';
    const gdrs = authored(path) as Record<string, unknown>[];
    const unchanged = filesOf(archetypesCopyText(archetypes, NO_ARCHETYPE_EDITS));
    expect([...unchanged.keys()]).toEqual([path]);
    expect(documentsOf(unchanged.get(path) ?? '')).toEqual(gdrs);

    const edits = { [archetypes[0]!.id]: { shootingAccuracy: 133, terror: 12 } };
    const changed = filesOf(archetypesCopyText(archetypes, edits));
    expect(documentsOf(changed.get(path) ?? '')).toEqual(
      gdrs.map((gdr) =>
        gdr['id'] === archetypes[0]!.id ? { ...gdr, shooting_accuracy: 133, terror: 12 } : gdr,
      ),
    );
  });
});
