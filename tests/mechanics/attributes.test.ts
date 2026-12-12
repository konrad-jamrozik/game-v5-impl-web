/**
 * Tests of ATTR, the twelve Attributes of a Combatant and the AttributeProfile GDRs, and of TCOMBAT: the Attributes of
 * the Combatants of a Tactical combat, and their Attribute factors.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  DEFAULT_ATTRIBUTES,
  PROFILE_ATTRIBUTES,
  attributeFactor,
  attributeFactorsOf,
} from '../../src/engine/mechanics/combat-v2/attributes.ts';
import { startTacticalCombat } from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';
import { RAW_GDR_FILES, buildGdrCatalog } from '../../src/gdr/index.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import { gdrs } from '../helpers/game.ts';
import { CONTENT, RULES, SEED, combatants, field, reasonOf } from '../helpers/tactical-combat.ts';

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
    const factors = attributeFactorsOf(RULES, {
      attributes: DEFAULT_ATTRIBUTES,
      skillHundredths: 10_000,
      healthHundredths: 750,
      maxHealth: 30,
    });
    expect(factors).toEqual({
      ...DEFAULT_ATTRIBUTES,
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

  it('are those it is supplied with, and 100 for each that is not, with a terror of 0', () => {
    expect(started({})).toMatchObject({ combatants: [{ attributes: DEFAULT_ATTRIBUTES, terror: 0 }, {}] });
    expect(Object.values(DEFAULT_ATTRIBUTES)).toEqual(PROFILE_ATTRIBUTES.map(() => 100));
    expect(started({ attributes: { speed: 150, stealth: 1000 }, terror: 25 })).toMatchObject({
      combatants: [{ attributes: { ...DEFAULT_ATTRIBUTES, speed: 150, stealth: 1000 }, terror: 25 }, {}],
    });
  });

  it('are whole numbers from 1 to 1,000, and a terror is one from 0 to 100', () => {
    for (const values of [
      { attributes: { speed: 0 } },
      { attributes: { speed: 1001 } },
      { attributes: { speed: 99.5 } },
      { attributes: { health: 100 } },
      { attributes: 100 },
      { terror: -1 },
      { terror: 101 },
      { terror: 0.5 },
    ]) {
      expect(reasonOf(started(values)), JSON.stringify(values)).toBe('value_out_of_range');
    }
  });
});

describe('ATTR: AttributeProfile', () => {
  /** Builds the Game build with some properties of one of its Attribute profiles set to other values, or removed. */
  const profileWith = (id: string, values: Record<string, unknown>) => () => {
    const files = (RAW_GDR_FILES as readonly { path: string; gdrs: Record<string, unknown>[] }[]).map(
      (file) =>
        file.gdrs.some((item) => item['type'] === 'AttributeProfile') ? structuredClone(file) : file,
    );
    const gdr = files.flatMap((file) => file.gdrs).find((item) => item['id'] === id)!;
    for (const [property, value] of Object.entries(values)) {
      if (value === undefined) {
        delete gdr[property];
      } else {
        gdr[property] = value;
      }
    }
    return buildGdrCatalog(files);
  };
  const regular = gdrs.attributeProfiles.find((profile) => profile.enemyArchetype === null)!;
  const [first, second] = gdrs.attributeProfiles.filter((profile) => profile.enemyArchetype !== null);

  it('each EnemyArchetype is named by exactly one Attribute profile', () => {
    expect(profileWith(regular.id, {})).not.toThrow();
    expect(profileWith(first!.id, { enemy_archetype: undefined })).toThrow(
      new RegExp(`EnemyArchetype ${first!.enemyArchetype}: no AttributeProfile names it`),
    );
    expect(profileWith(regular.id, { enemy_archetype: second!.enemyArchetype })).toThrow(
      /has an Attribute profile already/,
    );
    expect(profileWith(regular.id, { enemy_archetype: regular.id })).toThrow(/is not an EnemyArchetype/);
  });

  it('each Attribute is a whole number from 1 to 1,000, a terror one from 0 to 100, and a name is non-empty text', () => {
    const limits: [Record<string, unknown>, boolean][] = [
      [{ perception: 1, strength: 1000 }, true],
      [{ perception: 0 }, false],
      [{ strength: 1001 }, false],
      [{ strength: { $decimal: '99.5' } }, false],
      [{ strength: undefined }, false],
      [{ terror: 100 }, true],
      [{ terror: 101 }, false],
      [{ terror: -1 }, false],
      [{ terror: undefined }, true],
      [{ name: '' }, false],
      // The two that a Combat has a value for are no properties of an Attribute profile.
      [{ health: 100 }, false],
      [{ shooting_accuracy: 100 }, false],
    ];
    for (const [values, builds] of limits) {
      const build = profileWith(regular.id, values);
      if (builds) {
        expect(build, JSON.stringify(values)).not.toThrow();
      } else {
        expect(build, JSON.stringify(values)).toThrow(/AttributeProfile/);
      }
    }
  });

  it('getAttributeProfiles returns every Attribute profile with all its properties, in their authored order', async () => {
    const { engine } = await startEngine();
    const profiles = ok(engine.session.combatSimulator.getAttributeProfiles());
    expect(profiles).toEqual(gdrs.attributeProfiles);
    expect(profiles.map((profile) => profile.id)).toContain(regular.id);
    expect(Object.keys(profiles[0]!.attributes)).toEqual([...PROFILE_ATTRIBUTES]);
  });
});
