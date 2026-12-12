/**
 * Tests of ATTR, the twelve Attributes of a Combatant and the CombatantArchetype and TacticalCombatTeam GDRs, and of
 * TCOMBAT: the Attributes of the Combatants of a Tactical combat, and their Attribute factors.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  ATTRIBUTES,
  attributeFactor,
  attributeFactorsOf,
  type Attributes,
} from '../../src/engine/mechanics/combat-v2/attributes.ts';
import { startTacticalCombat } from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';
import { RAW_GDR_FILES, buildGdrCatalog } from '../../src/gdr/index.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import { gdrs } from '../helpers/game.ts';
import { CONTENT, RULES, SEED, combatants, field, reasonOf } from '../helpers/tactical-combat.ts';

/** The Attributes of a trained soldier: a `health` of 30, and 100 of every other. */
const TRAINED = {
  ...Object.fromEntries(ATTRIBUTES.map((attribute) => [attribute, 100])),
  health: 30,
} as Attributes;

describe('TCOMBAT: Attribute factors', () => {
  it('the worked example: at a reference_attribute of 100 and an exponent of 0.5, 400 has the factor 2, 120 has 1.09, and 25 has 0.5', () => {
    expect(RULES).toMatchObject({ referenceAttribute: 100, attributeExponent: 50 });
    expect([400, 120, 100, 25].map((attribute) => attributeFactor(RULES, attribute))).toEqual([
      200, 109, 100, 50,
    ]);
  });

  it('rounds down to hundredths exactly, and is at least 0.01', () => {
    const steep = { referenceAttribute: 100, attributeExponent: 100 };
    expect([1, 2, 99, 101, 1000].map((attribute) => attributeFactor(steep, attribute))).toEqual([
      1, 2, 99, 101, 1000,
    ]);
    expect(attributeFactor({ referenceAttribute: 1000, attributeExponent: 100 }, 1)).toBe(1);
    // The square of each factor is at most the Attribute, and that of the next one is more.
    for (let attribute = 1; attribute <= 1000; attribute += 1) {
      const factor = attributeFactor(RULES, attribute);
      expect(factor * factor <= attribute * 100 && (factor + 1) ** 2 > attribute * 100, `${attribute}`).toBe(
        true,
      );
    }
  });

  it('the worked example: a Combatant left with a quarter of its health strikes with the factor 0.5, and a wound spoils only what takes a steady hand', () => {
    const { health: _health, ...whole } = TRAINED;
    expect(attributeFactorsOf(RULES, { attributes: TRAINED, healthHundredths: 750 })).toEqual({
      ...whole,
      shootingAccuracy: 50,
      throwingAccuracy: 50,
      meleeSkill: 50,
    });
  });
});

describe('TCOMBAT: the Attributes of a Combatant', () => {
  const started = (values: object) =>
    startTacticalCombat(CONTENT, {
      map: field(),
      agents: [{ ...combatants(1)[0]!, ...values }],
      enemies: combatants(1),
      seed: SEED,
    });

  it('are those it is supplied with, and 100 for each but its health that is not, with a terror of 0', () => {
    expect(started({ attributes: { health: 30 } })).toMatchObject({
      combatants: [{ attributes: TRAINED, terror: 0 }, {}],
    });
    expect(started({ attributes: { health: 45, speed: 150, stealth: 1000 }, terror: 25 })).toMatchObject({
      combatants: [{ attributes: { ...TRAINED, health: 45, speed: 150, stealth: 1000 }, terror: 25 }, {}],
    });
  });

  it('are whole numbers from 1 to 1,000 with the health always supplied, and a terror is one from 0 to 100', () => {
    for (const values of [
      { attributes: {} },
      { attributes: undefined },
      { attributes: { health: 0 } },
      { attributes: { health: 30, speed: 0 } },
      { attributes: { health: 30, speed: 1001 } },
      { attributes: { health: 30, speed: 99.5 } },
      { attributes: { health: 30, courage: 100 } },
      { terror: -1 },
      { terror: 101 },
      { terror: 0.5 },
    ]) {
      expect(reasonOf(started(values)), JSON.stringify(values)).toBe('value_out_of_range');
    }
  });
});

describe('ATTR: CombatantArchetype and TacticalCombatTeam', () => {
  type RawFile = { path: string; gdrs: Record<string, unknown>[] };

  /** Builds the Game build with some properties of the GDRs that `of` picks set to other values, or removed. */
  const buildWith =
    (of: (gdr: Record<string, unknown>) => boolean, values: Record<string, unknown>) => (): unknown => {
      const files = (RAW_GDR_FILES as readonly RawFile[]).map((file) =>
        file.gdrs.some(of) ? structuredClone(file) : file,
      );
      for (const gdr of files.flatMap((file) => file.gdrs).filter(of)) {
        for (const [property, value] of Object.entries(values)) {
          if (value === undefined) {
            delete gdr[property];
          } else {
            gdr[property] = value;
          }
        }
      }
      return buildGdrCatalog(files);
    };
  const gdrWith = (id: string, values: Record<string, unknown>) =>
    buildWith((gdr) => gdr['id'] === id, values);

  const { combatantArchetypes: archetypes, tacticalCombatTeams: teams } = gdrs;
  const ofSide = (side: 'agents' | 'enemies') => archetypes.filter((archetype) => archetype.side === side);
  const [agent, otherAgent] = ofSide('agents');
  const [enemy] = ofSide('enemies');
  const [team, otherTeam] = teams.filter((item) => item.side === 'agents');
  const mapping = (...entries: readonly (readonly [string, unknown])[]) => ({ $entries: entries });

  it('a Combatant archetype has each Attribute from 1 to 1,000, a terror from 0 to 100, and equipment of the Game build', () => {
    const limits: [Record<string, unknown>, boolean][] = [
      [{}, true],
      [{ perception: 1, strength: 1000 }, true],
      [{ perception: 0 }, false],
      [{ strength: 1001 }, false],
      [{ strength: { $decimal: '99.5' } }, false],
      [{ strength: undefined }, false],
      [{ health: undefined }, false],
      [{ terror: 100 }, true],
      [{ terror: 101 }, false],
      [{ terror: -1 }, false],
      [{ terror: undefined }, true],
      [{ name: '' }, false],
      [{ name: otherAgent!.name }, false],
      [{ side: 'civilians' }, false],
      [{ weapon: gdrs.combatParameters.fallbackWeapon }, false],
      [{ armor: gdrs.combatParameters.fallbackWeapon }, false],
      [{ explosives: mapping([gdrs.explosives[0]!.id, 9]) }, true],
      [{ explosives: mapping([gdrs.explosives[0]!.id, 10]) }, false],
      [{ explosives: mapping([gdrs.explosives[0]!.id, 0]) }, false],
      [{ explosives: mapping([agent!.weapon, 1]) }, false],
      [{ explosives: undefined }, true],
    ];
    for (const [values, builds] of limits) {
      const build = gdrWith(agent!.id, values);
      if (builds) {
        expect(build, JSON.stringify(values)).not.toThrow();
      } else {
        expect(build, JSON.stringify(values)).toThrow(/CombatantArchetype/);
      }
    }
  });

  it('a Tactical combat team is made of Combatant archetypes of its side, each in a count of at least 1', () => {
    const limits: [Record<string, unknown>, boolean][] = [
      [{ combatants: mapping([agent!.id, 2], [otherAgent!.id, 1]) }, true],
      [{ combatants: mapping([agent!.id, 0]) }, false],
      [{ combatants: mapping() }, false],
      [{ combatants: mapping([enemy!.id, 1]) }, false],
      [{ combatants: mapping([agent!.weapon, 1]) }, false],
      [{ name: otherTeam!.name }, false],
      [{ side: 'enemies' }, false],
    ];
    for (const [values, builds] of limits) {
      const build = gdrWith(team!.id, values);
      if (builds) {
        expect(build, JSON.stringify(values)).not.toThrow();
      } else {
        expect(build, JSON.stringify(values)).toThrow(/TacticalCombatTeam/);
      }
    }
  });

  it('each side has at least one Combatant archetype and at least one Tactical combat team', () => {
    const ofAgents = (type: string) => (gdr: Record<string, unknown>) =>
      gdr['type'] === type && gdr['side'] === 'agents';
    expect(buildWith(ofAgents('CombatantArchetype'), { side: 'enemies' })).toThrow(
      /at least one CombatantArchetype with the side agents/,
    );
    expect(buildWith(ofAgents('TacticalCombatTeam'), { side: 'enemies' })).toThrow(
      /at least one TacticalCombatTeam with the side agents/,
    );
  });

  it('getCombatantArchetypes and getTacticalCombatTeams return every one with all its properties, in their authored order', async () => {
    const { engine } = await startEngine();
    const tools = engine.session.combatSimulator;
    const returned = ok(tools.getCombatantArchetypes());
    expect(returned).toEqual(archetypes);
    expect(Object.keys(returned[0]!.attributes)).toEqual([...ATTRIBUTES]);
    expect(ok(tools.getTacticalCombatTeams())).toEqual(teams);
  });
});
