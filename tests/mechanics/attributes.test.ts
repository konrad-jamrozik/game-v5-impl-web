/**
 * Tests of ATTR: the levels of the twelve Attributes, the Attribute points that raise them, their words, and the Stats
 * that come from them, the Combatant archetypes, the AttributeParameters and TacticalCombatTeam GDRs, and of TCOMBAT:
 * the levels of the Combatants of a Tactical combat.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  allAt,
  averageLevel,
  levelAfter,
  levelAfterMissions,
  pointsOfMissions,
  levelFactor,
  levelOfPoints,
  levelWord,
  mostHealthOf,
  pointsOfLevel,
  type Attributes,
} from '../../src/engine/mechanics/tactical-combat/attributes.ts';
import { statsOf } from '../../src/engine/mechanics/tactical-combat/stats.ts';
import { startTacticalCombat } from '../../src/engine/mechanics/tactical-combat/tactical-combat.ts';
import { rawGdrFiles, buildGdrCatalog } from '../../src/gdr/index.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import { gdrs } from '../helpers/game.ts';
import { CONTENT, RULES, SEED, STRAIN, combatants, field, reasonOf } from '../helpers/tactical-combat.ts';

/** The first level costs 100 Attribute points, each further one 1.5 times as many, and a Mission brings 200. */
const COSTS = { levelCost: 100, levelCostGrowth: 150, missionPoints: [200] };

/** The Attributes of a trained soldier. */
const TRAINED = allAt(500);

describe('ATTR: Attribute points', () => {
  it('level 1 costs 100 and each further level 1.5 times what the one before it did, evenly within a level', () => {
    expect([0, 100, 200, 300, 350, 400].map((level) => pointsOfLevel(COSTS, level))).toEqual([
      0, 100, 250, 475, 643.75, 812.5,
    ]);
    expect([0, 24, 99.99, 100, 475, 643.75].map((points) => levelOfPoints(COSTS, points))).toEqual([
      0, 24, 99, 100, 300, 350,
    ]);
    for (let whole = 0; whole <= 20; whole += 1) {
      expect(levelOfPoints(COSTS, pointsOfLevel(COSTS, 100 * whole)), `${whole}`).toBe(100 * whole);
    }
  });

  it('somebody who starts at level 3 is at 5.20 after 5 Missions, and each Mission raises them less than the one before', () => {
    const after = (missions: number): number => levelAfterMissions(COSTS, 300, missions);
    expect([0, 1, 5].map(after)).toEqual([300, 359, 520]);
    const gains = [5, 10, 15, 20, 25].map((missions) => after(missions) - after(missions - 5));
    expect(gains.every((gain, place) => place === 0 || gain < gains[place - 1]!)).toBe(true);
    // The last Mission that has Attribute points of its own stands for every later one.
    const falling = { ...COSTS, missionPoints: [500, 300, 200] };
    expect([0, 1, 2, 3, 5].map((missions) => pointsOfMissions(falling, missions))).toEqual([
      0, 500, 800, 1000, 1400,
    ]);
    // Without any Attribute points a level stays as it is, however it came about.
    expect(levelAfter(COSTS, 527, 0)).toBe(527);
  });
});

describe('ATTR: Words and the average level', () => {
  it('a level has the word of its whole number, the Combat skills words of their own, and above 13 the last word goes on in numbers', () => {
    expect([0, 520, 599, 1399, 1400, 1700].map((level) => levelWord('toughness', level))).toEqual([
      'Abysmal',
      'Average',
      'Average',
      'Superhuman',
      'Superhuman II',
      'Superhuman V',
    ]);
    expect([0, 520, 1000].map((level) => levelWord('stealth', level))).toEqual([
      'Nonexistent',
      'Average professional',
      'Master',
    ]);
  });

  it('the average level is that of all twelve, rounded down to hundredths', () => {
    expect(averageLevel({ ...allAt(300), toughness: 420, stealth: 305 })).toBe(310);
  });
});

describe('ATTR: Level factor and Stats', () => {
  const statsAt = (
    levels: Partial<Attributes>,
    share = 1,
    mode: 'simultaneous' | 'turnBased' = 'simultaneous',
  ) => {
    const attributes = { ...TRAINED, ...levels };
    const mostHealthHundredths = mostHealthOf(RULES, attributes.toughness);
    return statsOf(
      { rules: RULES, strain: STRAIN, mode },
      { attributes, healthHundredths: share * mostHealthHundredths, mostHealthHundredths },
    );
  };

  it('the Level factor is 1 at level 5, 5 divided by the level above it, and a fifth more for each level below it', () => {
    expect([500, 520, 800, 1000, 2500].map((level) => levelFactor(RULES, level))).toEqual([
      1, 0.962, 0.625, 0.5, 0.2,
    ]);
    expect([450, 300, 0].map((level) => levelFactor(RULES, level))).toEqual([1.1, 1.4, 2]);
  });

  it('each Stat follows from the level of one Attribute alone', () => {
    const plain = statsAt({});
    const others: [Partial<Attributes>, Partial<typeof plain>][] = [
      [{ toughness: 450 }, { mostHealth: 4500 }],
      [{ strength: 600 }, { carryingCapacity: 3000, throwRange: 1600 }],
      [{ speed: 800 }, { standardPace: 37 }],
      [{ endurance: 600 }, { energyCapacity: 6000, energyRecovery: 30 }],
      [{ shootingAccuracy: 1000 }, { cone: 0.5 }],
      [{ throwingAccuracy: 300 }, { scatter: 1.4 }],
      [{ meleeSkill: 620 }, { meleeSkill: 620 }],
      [{ stealth: 900 }, {}],
      [{ perception: 750 }, { sightRange: 32 }],
      [{ composure: 400 }, { duckingThreshold: 2000 }],
      [{ willpower: 600 }, { nerveThreshold: 6000 }],
      [{ reflexes: 1000 }, { quickness: 0.5, rotationTime: Math.ceil(RULES.rotationTime / 2) }],
    ];
    for (const [levels, changed] of others) {
      expect(statsAt(levels), JSON.stringify(levels)).toEqual({ ...plain, ...changed });
    }
  });

  it('a wound takes levels of Shooting accuracy, Throwing accuracy, and Melee skill, one for each quarter of the Health gone', () => {
    const { cone, scatter, meleeSkill, ...others } = statsAt({}, 0.5);
    expect({ cone, scatter, meleeSkill }).toEqual({ cone: 1.4, scatter: 1.4, meleeSkill: 300 });
    expect(statsAt({})).toMatchObject(others);
    expect(statsAt({ meleeSkill: 100 }, 0.25).meleeSkill).toBe(0);
  });

  it('in a Turn-based Tactical combat Reflexes make nobody quicker with a weapon', () => {
    expect(statsAt({ reflexes: 1000 }, 1, 'turnBased')).toEqual(statsAt({}, 1, 'turnBased'));
  });
});

describe('TCOMBAT: the levels of a Combatant', () => {
  const started = (values: object) =>
    startTacticalCombat(CONTENT, {
      map: field(),
      agents: [{ ...combatants(1)[0]!, ...values }],
      enemies: combatants(1),
      seed: SEED,
    });

  it('are those they are supplied with, and 5 for each Attribute that is not, with a terror of 0', () => {
    expect(started({ attributes: {} })).toMatchObject({
      combatants: [{ attributes: TRAINED, terror: 0, mostHealthHundredths: 5000 }, {}],
    });
    const levels = { toughness: 450, speed: 620, stealth: 0 };
    expect(started({ attributes: levels, terror: 25 })).toMatchObject({
      combatants: [
        {
          attributes: { ...TRAINED, ...levels },
          terror: 25,
          mostHealthHundredths: 4500,
          healthHundredths: 4500,
        },
        {},
      ],
    });
  });

  it('are whole hundredths from 0 to 100 levels, that of Toughness more than 0, and a terror is a whole number from 0 to 100', () => {
    for (const values of [
      { attributes: { toughness: 0 } },
      { attributes: { speed: -1 } },
      { attributes: { speed: 10_001 } },
      { attributes: { speed: 99.5 } },
      { attributes: { courage: 100 } },
      { attributes: 'trained' },
      { terror: -1 },
      { terror: 101 },
      { terror: 0.5 },
    ]) {
      expect(reasonOf(started(values)), JSON.stringify(values)).toBe('value_out_of_range');
    }
  });
});

describe('ATTR: AttributeParameters, Combatant archetypes, and TacticalCombatTeam', () => {
  type RawFile = { path: string; gdrs: Record<string, unknown>[] };

  /** Builds the Game build with some properties of the GDRs that `of` picks set to other values, or removed. */
  const buildWith =
    (of: (gdr: Record<string, unknown>) => boolean, values: Record<string, unknown>) => (): unknown => {
      const files = (rawGdrFiles() as readonly RawFile[]).map((file) =>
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
  const limitsOf = (
    id: string,
    limits: readonly [Record<string, unknown>, boolean][],
    named: RegExp,
  ): void => {
    for (const [values, builds] of limits) {
      const build = gdrWith(id, values);
      if (builds) {
        expect(build, JSON.stringify(values)).not.toThrow();
      } else {
        expect(build, JSON.stringify(values)).toThrow(named);
      }
    }
  };

  const { combatantArchetypes: archetypes, tacticalCombatTeams: teams } = gdrs;
  const ofSide = (side: 'agents' | 'enemies') => archetypes.filter((archetype) => archetype.side === side);
  const [agent] = ofSide('agents');
  const [enemy, otherEnemy] = ofSide('enemies');
  const [team, otherTeam] = teams.filter((item) => item.side === 'agents');
  const mapping = (values: Record<string, unknown>) => ({ $entries: Object.entries(values) });

  it('a level costs at least 1 Attribute point and no less than the level before it, and a Mission brings a whole number', () => {
    limitsOf(
      gdrs.attributeParameters.id,
      [
        [{ level_cost: 1 }, true],
        [{ level_cost: 0 }, false],
        [{ level_cost_growth: 1 }, true],
        [{ level_cost_growth: { $decimal: '0.99' } }, false],
        [{ mission_points: [0, 0, 0, 0, 0, 0] }, true],
        [{ mission_points: [] }, false],
        [{ mission_points: [{ $decimal: '0.5' }] }, false],
      ],
      /AttributeParameters/,
    );
  });

  it('the Combatant archetypes are the AgentArchetype, without a terror or Explosives, and each EnemyArchetype', () => {
    expect(archetypes.map(({ id, side }) => [id, side])).toEqual([
      [gdrs.agentArchetype.id, 'agents'],
      ...[...gdrs.enemyArchetypes.keys()].map((id) => [id, 'enemies']),
    ]);
    expect(agent).toMatchObject({ level: gdrs.agentArchetype.level, terror: 0, explosives: {} });
    limitsOf(
      agent!.id,
      [
        [{ level: 99, level_spread: 1 }, true],
        [{ level: 101, level_spread: 0 }, false],
        [{ terror: 1 }, false],
        [{ explosives: mapping({ [gdrs.explosives[0]!.id]: 1 }) }, false],
      ],
      /AgentArchetype|Combatant archetype \w+: /,
    );
  });

  it('an EnemyArchetype has one level from above 0 to 100, a terror from 0 to 100, and equipment of the Game build', () => {
    limitsOf(
      enemy!.id,
      [
        [{}, true],
        [{ level: { $decimal: '0.01' } }, true],
        [{ level: { $decimal: '5.25' } }, true],
        [{ level: 100 }, true],
        [{ level: 0 }, false],
        [{ level: 101 }, false],
        [{ level: { $decimal: '5.255' } }, false],
        [{ level: undefined }, false],
        [{ terror: 100 }, true],
        [{ terror: 101 }, false],
        [{ terror: -1 }, false],
        [{ terror: undefined }, true],
        [{ name: '' }, false],
        [{ name: otherEnemy!.name }, false],
        [{ weapon: otherEnemy!.armor }, false],
        [{ armor: gdrs.combatParameters.fallbackWeapon }, false],
        [{ explosives: mapping({ [gdrs.explosives[0]!.id]: 9 }) }, true],
        [{ explosives: mapping({ [gdrs.explosives[0]!.id]: 10 }) }, false],
        [{ explosives: mapping({ [gdrs.explosives[0]!.id]: 0 }) }, false],
        [{ explosives: mapping({ [enemy!.weapon]: 1 }) }, false],
        [{ explosives: undefined }, true],
      ],
      /\(EnemyArchetype\): |Combatant archetype \w+: /,
    );
  });

  it('a Tactical combat team has Combatant archetypes of its side, each line in a count of at least 1, and with a level that somebody can have', () => {
    const line = (values: Record<string, unknown> = {}) => ({
      combatants: [mapping({ archetype: agent!.id, count: 2, ...values })],
    });
    limitsOf(
      team!.id,
      [
        [line(), true],
        [{ combatants: [...line().combatants, ...line({ level: 5 }).combatants] }, true],
        [line({ weapon: enemy!.weapon, armor: enemy!.armor, explosives: mapping({}) }), true],
        [line({ count: 0 }), false],
        [line({ level: 0 }), false],
        [line({ level: 101 }), false],
        [line({ archetype: enemy!.id }), false],
        [line({ archetype: agent!.weapon }), false],
        [line({ weapon: agent!.armor }), false],
        [line({ armor: agent!.weapon }), false],
        [line({ explosives: mapping({ [agent!.weapon]: 1 }) }), false],
        [{ combatants: [] }, false],
        [{ name: otherTeam!.name }, false],
        [{ side: 'enemies' }, false],
      ],
      /TacticalCombatTeam/,
    );
  });

  it('each side has at least one Tactical combat team', () => {
    const ofAgents = (gdr: Record<string, unknown>) =>
      gdr['type'] === 'TacticalCombatTeam' && gdr['side'] === 'agents';
    expect(buildWith(ofAgents, { side: 'enemies' })).toThrow(
      /at least one TacticalCombatTeam with the side agents/,
    );
  });

  it('getCombatantArchetypes and getTacticalCombatTeams return every one with all its properties, in their authored order', async () => {
    const { engine } = await startEngine();
    const tools = engine.session.combatSimulator;
    expect(ok(tools.getCombatantArchetypes())).toEqual(archetypes);
    expect(ok(tools.getTacticalCombatTeams())).toEqual(teams);
  });
});
