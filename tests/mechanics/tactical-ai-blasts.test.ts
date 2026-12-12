/**
 * Tests of TAI with Explosives and flames: the Use explosive of a decision and its Blast value, the Candidate Tiles of a
 * Combatant on a Burning Tile and around one, the decision that falls due when its Tile comes to burn, and whole
 * Tactical combats in which the Combatants carry Explosives.
 *
 * Every value of an Explosive and of the Tactical AI is a Retunable value, so the tests set them as Fixture values and
 * derive each expected value from the rule. A whole Tactical combat is played only to see that it ends; nothing of who
 * wins is expected.
 */
import { describe, expect, it } from 'vite-plus/test';
import type { Explosive } from '../../src/engine/mechanics/combat-v2/explosives.ts';
import { hitChanceOf } from '../../src/engine/mechanics/combat-v2/fire.ts';
import { sheltersAgainst } from '../../src/engine/mechanics/combat-v2/geometry.ts';
import { builtInCombatMaps, layoutOf, type TilePosition } from '../../src/engine/mechanics/combat-v2/map.ts';
import {
  PLAIN_SHOT,
  TICK,
  TIME_UNIT,
  fireSpreads,
  shotTime,
} from '../../src/engine/mechanics/combat-v2/shots.ts';
import { decide, type Decision, type TileScores } from '../../src/engine/mechanics/combat-v2/tactical-ai.ts';
import {
  tacticalBlast,
  tacticalContentOf,
  tacticalStateAt,
  tileScores,
  type TacticalContent,
} from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';
import { inFrontOf, lineOfFire, simOf } from '../../src/engine/mechanics/combat-v2/tactical-sim.ts';
import {
  explosiveTokensAtBegin,
  explosiveTokensHeld,
  type TacticalCombatState,
  type TacticalInput,
  type TacticalLogEntry,
  type TacticalOrderRequest,
} from '../../src/engine/mechanics/combat-v2/tactical-state.ts';
import { isRejection } from '../../src/engine/result.ts';
import { RAW_GDR_FILES, buildGdrCatalog } from '../../src/gdr/index.ts';
import { gdrs } from '../helpers/game.ts';
import {
  AI,
  CONTENT,
  RULES,
  SEED,
  TEST_CHARGE,
  TEST_FRAG,
  TEST_INCENDIARY,
  TEST_RIFLE,
  TEST_ROCKET,
  after,
  applied,
  at,
  begun,
  combatant,
  combatants,
  field,
  fixedShots,
  ordered,
  reasonOf,
  scene,
  startedWith,
  walled,
  withPiece,
  withValues,
  type Placed,
  GAME_PIECES,
  PIECES,
} from '../helpers/tactical-combat.ts';

const A1 = 'agents-1';
const A2 = 'agents-2';
const E1 = 'enemies-1';
const E2 = 'enemies-2';

const MISSES = fixedShots(false);

const ENEMIES_BY_HAND = { kind: 'setTacticalAi', side: 'enemies', on: false } as const;

/** What a Combatant that kneels with its weapon raised has. */
const READY = { kneeling: true, raised: true } as const;

/** Fixture values with which a Combatant that holds its position keeps the Tile it stands on. */
const HOLDING: TacticalContent = { ...CONTENT, ai: { ...AI, holdRadius: 0 } };

const sameTile = (a: TilePosition, b: TilePosition): boolean => a.x === b.x && a.y === b.y;

/** A Use explosive with an Explosive at a Tile. */
const useExplosive = (explosive: Explosive, tile: TilePosition): TacticalOrderRequest => ({
  kind: 'bomb',
  explosive: explosive.id,
  tile,
});

/** One of each of some Explosives, as a setup names what a Combatant carries. */
const carrying = (...explosives: readonly Explosive[]): Readonly<Record<string, number>> =>
  Object.fromEntries(explosives.map((explosive) => [explosive.id, 1]));

type Entry<Kind extends TacticalLogEntry['kind']> = Extract<TacticalLogEntry, { kind: Kind }>;

const entriesOf = <Kind extends TacticalLogEntry['kind']>(
  state: TacticalCombatState,
  kind: Kind,
): Entry<Kind>[] => state.log.filter((entry): entry is Entry<Kind> => entry.kind === kind);

/** The decision the Tactical AI would make for a Combatant on a state, which it leaves as it is. */
function decisionOf(state: TacticalCombatState, id: string, content: TacticalContent = HOLDING): Decision {
  const sim = simOf(state, content);
  return decide(sim, sim.byId.get(id)!);
}

const scoresOf = (state: TacticalCombatState, id: string, content: TacticalContent = CONTENT): TileScores =>
  tileScores(content, state, id) as TileScores;

const isBurning = (state: TacticalCombatState, tile: TilePosition): boolean =>
  state.burning.some((entry) => sameTile(entry.tile, tile));

/** The Tile on which the first Agent of `keeping` kneels, and the row in which its opponents stand. */
const HOME = at(1, 3);

/**
 * The first Agent kneels in the open with its weapon raised, and each Enemy stands on its Tile. The Tactical AI decides
 * for no one, and the Agents hold their position within a hold_radius of 0, so that a decision has each keep the Tile
 * it stands on.
 */
function keeping(
  agent: NonNullable<Placed['setup']>,
  enemies: readonly TilePosition[],
  others: readonly Placed[] = [],
): TacticalCombatState {
  const placed = scene(
    field(32),
    [{ tile: HOME, setup: agent, values: READY }, ...others],
    enemies.map((tile) => ({ tile })),
  );
  const inputs: TacticalInput[] = [
    { kind: 'begin' },
    { kind: 'setTacticalAi', side: 'agents', on: false },
    { kind: 'setTacticalAi', side: 'enemies', on: false },
    { kind: 'setStance', side: 'agents', stance: 'holdPosition' },
  ];
  return inputs.reduce((now, input) => applied(now, input, HOLDING), { ...placed, ai: HOLDING.ai });
}

/**
 * The greatest shot value of a Combatant against a target, among the Shot types its Weapon handling offers, with no
 * own side chance and no focus_bonus: Σ over each Fire of hit chance / 1000 × effective weapon damage × 10 / time.
 */
function shotValue(state: TacticalCombatState, id: string, target: string): number {
  const sim = simOf(state, HOLDING);
  const [unit, foe] = [sim.byId.get(id)!, sim.byId.get(target)!];
  const seen = lineOfFire(sim, unit, foe);
  if (!seen.visible) {
    return 0;
  }
  const { handling, kneeling, tile, weaponDamage } = unit.c;
  return Math.max(
    ...handling.shotTypes.map((shotType) => {
      const spreads = fireSpreads(RULES, handling, shotType, {
        ...PLAIN_SHOT,
        accuracy: unit.factors.shootingAccuracy,
        kneeling,
        settled: null,
        lastStep: null,
        unseenAttacker: !inFrontOf(sim, foe, tile),
      });
      const hits = spreads.reduce((sum, spread) => sum + hitChanceOf(seen, spread), 0);
      return ((hits / 1000) * weaponDamage * TIME_UNIT) / shotTime(RULES, handling, shotType);
    }),
  );
}

/** What a Use explosive that the rules would let start would bring, as `getTacticalBlast` gives it. */
function foreseen(state: TacticalCombatState, id: string, explosive: Explosive, tile: TilePosition) {
  const blast = tacticalBlast(HOLDING, state, id, explosive.id, tile);
  if (isRejection(blast) || !blast.allowed) {
    throw new Error('The rules would not let the Release start.');
  }
  return blast;
}

/**
 * The Blast value of a Use explosive: Σ over each opponent of (damage outcome + burns) × 10 / time, where the damage outcomes
 * and the Tiles that would burn are those of the Blast as `getTacticalBlast` gives them, the burns are expected_burns
 * × burn_damage for an opponent on such a Tile, and the time is lower + release_time + raise, what the Use explosive takes from
 * the shooting of the Combatant.
 */
function blastValue(
  state: TacticalCombatState,
  id: string,
  explosive: Explosive,
  tile: TilePosition,
): number {
  const blast = foreseen(state, id, explosive, tile);
  const { side, handling } = combatant(state, id);
  const damage = blast.harmed
    .filter((harm) => combatant(state, harm.combatant).side !== side)
    .reduce((sum, harm) => sum + harm.damage, 0);
  const caught = state.combatants.filter(
    (item) => item.side !== side && blast.burning.some((burning) => sameTile(burning, item.tile)),
  ).length;
  const burns = caught * state.ai.expectedBurns * RULES.burnDamage;
  return ((damage + burns) * TIME_UNIT) / (handling.lower + explosive.releaseTime + handling.raise);
}

/** A state whose Tactical AI counts so many burns for an opponent that the flames of a Blast would catch. */
const counting = (state: TacticalCombatState, expectedBurns: number): TacticalCombatState => ({
  ...state,
  ai: { ...state.ai, expectedBurns },
});

describe('TAI: Tactical order of a decision, with an Explosive', () => {
  /** The Tile of an Enemy that stands in view of the first Agent, 5 Tiles east of it. */
  const NEAR = at(HOME.x + 5, HOME.y);
  /** A weapon so weak that every shot value is less than a Blast value, and one so strong that none is. */
  const WEAK = { effectiveWeaponDamage: 1 };
  const STRONG = { effectiveWeaponDamage: 100 };

  it('the worked measure: a Blast value is the damage outcomes of the Blast × 10 / the time the Use explosive takes from its shooting', () => {
    const state = keeping({ ...WEAK, explosives: carrying(TEST_FRAG) }, [NEAR]);
    // The Enemy stands on the Blast point and takes the whole damage of 40. The time is a Lower of 30, a
    // release_time of 50, and a Raise of 30: the flight and the fuse take nothing from its shooting.
    const time = TEST_RIFLE.lower + TEST_FRAG.releaseTime + TEST_RIFLE.raise;
    expect(time).toBe(110);
    expect(blastValue(state, A1, TEST_FRAG, NEAR)).toBe((TEST_FRAG.damage * TIME_UNIT) / time);
  });

  it('the Use explosive with the greatest Blast value, where that is greater than every shot value, and the Shoot otherwise', () => {
    const weak = keeping({ ...WEAK, explosives: carrying(TEST_FRAG) }, [NEAR]);
    expect(shotValue(weak, A1, E1)).toBeGreaterThan(0);
    expect(blastValue(weak, A1, TEST_FRAG, NEAR)).toBeGreaterThan(shotValue(weak, A1, E1));
    expect(decisionOf(weak, A1)).toEqual({ order: useExplosive(TEST_FRAG, NEAR), keepsTile: true });

    const strong = keeping({ ...STRONG, explosives: carrying(TEST_FRAG) }, [NEAR]);
    expect(blastValue(strong, A1, TEST_FRAG, NEAR)).toBeLessThan(shotValue(strong, A1, E1));
    expect(decisionOf(strong, A1).order).toMatchObject({ kind: 'shoot', target: E1 });
    // Without an Explosive it shoots, whatever its weapon.
    expect(decisionOf(keeping(WEAK, [NEAR]), A1).order).toMatchObject({ kind: 'shoot', target: E1 });
  });

  it('weighs each Explosive it carries, and each opponent, and gives the one with the greatest Blast value', () => {
    // The launched one bursts on the body of the Enemy, with more damage.
    const both = keeping({ ...WEAK, explosives: carrying(TEST_FRAG, TEST_ROCKET) }, [NEAR]);
    expect(blastValue(both, A1, TEST_ROCKET, NEAR)).toBeGreaterThan(blastValue(both, A1, TEST_FRAG, NEAR));
    expect(decisionOf(both, A1).order).toEqual(useExplosive(TEST_ROCKET, NEAR));
    // Two Enemies side by side and one alone, 4 Tiles south of them: the Blast at either of the two harms both.
    const [first, second, alone] = [NEAR, at(NEAR.x + 1, NEAR.y), at(NEAR.x, NEAR.y + 4)];
    const three = keeping({ ...WEAK, explosives: carrying(TEST_FRAG) }, [alone, first, second]);
    const values = [alone, first, second].map((tile) => blastValue(three, A1, TEST_FRAG, tile));
    expect(values[1]).toBeGreaterThan(values[0]!);
    // The two are worth the same, and of Blast values that are the same the first, in the order of the opponents,
    // is given.
    expect(values[1]).toBe(values[2]);
    expect(decisionOf(three, A1).order).toEqual(useExplosive(TEST_FRAG, first));
  });

  it('weighs no Explosive whose delivery is set', () => {
    const state = keeping({ ...WEAK, explosives: carrying(TEST_CHARGE) }, [NEAR]);
    expect(decisionOf(state, A1).order).toMatchObject({ kind: 'shoot', target: E1 });
  });

  it('weighs it at the Tile of an opponent only where the rules would let the Release start once it has turned and lowered its weapon', () => {
    // Beyond the range of 10 of the thrown one, as is each Tile beside it, and within that of the Test rifle.
    const far = at(HOME.x + 12, HOME.y);
    const beyond = keeping({ ...WEAK, explosives: carrying(TEST_FRAG) }, [far]);
    expect(decisionOf(beyond, A1).order).toMatchObject({ kind: 'shoot', target: E1 });
    // A Combatant that looks away with its weapon raised could not start the Release as it stands. It weighs the
    // Use explosive all the same, which turns it round and lowers its weapon first.
    const away = withValues(keeping({ ...WEAK, explosives: carrying(TEST_FRAG) }, [NEAR]), A1, {
      facing: 'west',
    });
    expect(combatant(away, A1)).toMatchObject({ facing: 'west', raised: true });
    expect(decisionOf(away, A1).order).toEqual(useExplosive(TEST_FRAG, NEAR));
    const lead = 3 * RULES.rotationTime + TEST_RIFLE.lower;
    const sent = after(
      ordered(away, A1, useExplosive(TEST_FRAG, NEAR)),
      lead + TEST_FRAG.releaseTime,
      MISSES,
      HOLDING,
    );
    expect(entriesOf(sent, 'release')).toMatchObject([
      { time: lead + TEST_FRAG.releaseTime, combatant: A1, explosive: TEST_FRAG.id, tile: NEAR },
    ]);
  });

  it('weighs no Use explosive whose Blast would harm the Combatant or one of the others of its side', () => {
    // A second Agent 2 Tiles south of the Enemy, within the blast_radius of 3.5: the first Agent shoots.
    const beside: Placed = { tile: at(NEAR.x, NEAR.y + 2), values: READY };
    const close = keeping({ ...WEAK, explosives: carrying(TEST_FRAG) }, [NEAR], [beside]);
    expect(decisionOf(close, A1).order).toMatchObject({ kind: 'shoot', target: E1 });
    // 4 Tiles south of it, beyond the blast_radius, it is not harmed: the first Agent throws.
    const apart = keeping(
      { ...WEAK, explosives: carrying(TEST_FRAG) },
      [NEAR],
      [{ ...beside, tile: at(NEAR.x, NEAR.y + 4) }],
    );
    expect(decisionOf(apart, A1).order).toEqual(useExplosive(TEST_FRAG, NEAR));
    // An Enemy 2 Tiles from the Combatant itself: its own Blast would harm it.
    const own = keeping({ ...WEAK, explosives: carrying(TEST_FRAG) }, [at(HOME.x + 2, HOME.y)]);
    expect(decisionOf(own, A1).order).toMatchObject({ kind: 'shoot', target: E1 });
  });

  it('Burns: an opponent on a Tile that the Blast would set burning counts expected_burns × burn_damage more', () => {
    // The first Enemy stands on the Blast point of the Explosive that leaves flames, and takes its whole damage of 12.
    // The second stands 2 Tiles east of it: beyond the blast_radius of 1.5, and within the burn_radius of 2.4, so that
    // the flames alone would catch it.
    const caught = at(NEAR.x + 2, NEAR.y);
    const state = keeping({ ...WEAK, explosives: carrying(TEST_FRAG, TEST_INCENDIARY) }, [NEAR, caught]);
    const time = TEST_RIFLE.lower + TEST_INCENDIARY.releaseTime + TEST_RIFLE.raise;
    // With no expected_burns the flames count for nothing, and the Explosive that harms both Enemies is worth more.
    // It is thrown at a Tile between them, beside the first Enemy, where its Blast harms both the most.
    expect(blastValue(state, A1, TEST_INCENDIARY, NEAR)).toBe((TEST_INCENDIARY.damage * TIME_UNIT) / time);
    expect(blastValue(state, A1, TEST_INCENDIARY, NEAR)).toBeLessThan(blastValue(state, A1, TEST_FRAG, NEAR));
    expect(decisionOf(state, A1).order).toMatchObject({ kind: 'bomb', explosive: TEST_FRAG.id });
    // With an expected_burns of 6, each of the two Enemies counts 6 burns of a burn_damage of 4 more.
    const burns = 6 * RULES.burnDamage;
    const counted = counting(state, 6);
    expect(blastValue(counted, A1, TEST_INCENDIARY, NEAR)).toBe(
      ((TEST_INCENDIARY.damage + 2 * burns) * TIME_UNIT) / time,
    );
    expect(blastValue(counted, A1, TEST_INCENDIARY, NEAR)).toBeGreaterThan(
      blastValue(counted, A1, TEST_FRAG, NEAR),
    );
    expect(decisionOf(counted, A1).order).toMatchObject({ kind: 'bomb', explosive: TEST_INCENDIARY.id });
    // An opponent on a Tile that would not burn counts none: with the second Enemy 3 Tiles east of the first, beyond
    // the burn_radius, the same expected_burns leave the other Explosive worth more.
    const apart = counting(
      keeping({ ...WEAK, explosives: carrying(TEST_FRAG, TEST_INCENDIARY) }, [NEAR, at(NEAR.x + 3, NEAR.y)]),
      6,
    );
    expect(blastValue(apart, A1, TEST_INCENDIARY, NEAR)).toBe(
      ((TEST_INCENDIARY.damage + burns) * TIME_UNIT) / time,
    );
    expect(blastValue(apart, A1, TEST_INCENDIARY, NEAR)).toBeLessThan(blastValue(apart, A1, TEST_FRAG, NEAR));
  });

  it('weighs no Use explosive whose Blast would set burning a Tile on which the Combatant or one of the others of its side stands', () => {
    /** The first Agent throws the Explosive that leaves flames beside the Enemy on `enemy`, and its flames spare `spared`. */
    const expectThrownBeside = (
      state: TacticalCombatState,
      enemy: TilePosition,
      spared: TilePosition,
    ): void => {
      const given = decisionOf(state, A1).order;
      expect(given).toMatchObject({ kind: 'bomb', explosive: TEST_INCENDIARY.id });
      const { tile } = given as Extract<TacticalOrderRequest, { kind: 'bomb' }>;
      expect(Math.max(Math.abs(tile.x - enemy.x), Math.abs(tile.y - enemy.y))).toBe(1);
      expect(foreseen(state, A1, TEST_INCENDIARY, tile).burning).not.toContainEqual(spared);
    };
    // A second Agent 2 Tiles south of the Enemy: beyond the blast_radius of 1.5 of the Explosive that leaves flames,
    // which would not harm it, and within its burn_radius of 2.4. The first Agent throws at a Tile beside the Enemy
    // instead, from which the flames do not reach the second Agent.
    const beside: Placed = { tile: at(NEAR.x, NEAR.y + 2), values: READY };
    const close = keeping({ ...WEAK, explosives: carrying(TEST_INCENDIARY) }, [NEAR], [beside]);
    const blast = foreseen(close, A1, TEST_INCENDIARY, NEAR);
    expect(blast.harmed.map((harm) => harm.combatant)).toEqual([E1]);
    expect(blast.burning).toContainEqual(beside.tile);
    expectThrownBeside(close, NEAR, beside.tile);
    // 3 Tiles south of it, beyond the burn_radius, its Tile would not burn: the first Agent throws.
    const apart = keeping(
      { ...WEAK, explosives: carrying(TEST_INCENDIARY) },
      [NEAR],
      [{ ...beside, tile: at(NEAR.x, NEAR.y + 3) }],
    );
    expect(decisionOf(apart, A1).order).toEqual(useExplosive(TEST_INCENDIARY, NEAR));
    // An Enemy 2 Tiles from the Combatant itself: the Blast would not harm it, and would set its own Tile burning.
    const own = keeping({ ...WEAK, explosives: carrying(TEST_INCENDIARY) }, [at(HOME.x + 2, HOME.y)]);
    const near = foreseen(own, A1, TEST_INCENDIARY, at(HOME.x + 2, HOME.y));
    expect(near.harmed.map((harm) => harm.combatant)).toEqual([E1]);
    expect(near.burning).toContainEqual(HOME);
    expect(decisionOf(own, A1).order).toMatchObject({ kind: 'shoot', target: E1 });
  });

  it('expected_burns is a whole number from 0 to 20', () => {
    /** Builds the Game build with another expected_burns, as a GDR file holds the number. */
    const buildWith = (value: unknown) => () => {
      const files = (RAW_GDR_FILES as readonly { path: string; gdrs: Record<string, unknown>[] }[]).map(
        (file) =>
          file.gdrs.some((item) => item['type'] === 'TacticalAiParameters') ? structuredClone(file) : file,
      );
      const gdr = files.flatMap((file) => file.gdrs).find((item) => item['type'] === 'TacticalAiParameters')!;
      if (value === undefined) {
        delete gdr['expected_burns'];
      } else {
        gdr['expected_burns'] = value;
      }
      return buildGdrCatalog(files);
    };
    expect(buildWith(0)).not.toThrow();
    expect(buildWith(20)).not.toThrow();
    expect(buildWith(21)).toThrow(/TacticalAiParameters: expected_burns must be from 0 to 20/);
    expect(buildWith({ $decimal: '2.5' })).toThrow();
    expect(buildWith(-1)).toThrow();
    expect(buildWith(undefined)).toThrow();
    // The Game build holds one, and a Tactical combat starts with it.
    const held = gdrs.tacticalAiParameters.expectedBurns;
    expect(Number.isInteger(held) && held >= 0 && held <= 20).toBe(true);
    expect(tacticalContentOf(gdrs).ai.expectedBurns).toBe(held);
    // A state holds it as the Tactical combat started with it, and one that holds none of them is no state.
    const state = keeping(WEAK, [NEAR]);
    expect(state.ai.expectedBurns).toBe(AI.expectedBurns);
    for (const expectedBurns of [21, -1, 0.5, undefined]) {
      const other = { ...state, ai: { ...state.ai, expectedBurns } };
      expect(reasonOf(tileScores(HOLDING, other as TacticalCombatState, A1))).toBe('malformed_input');
    }
  });

  it('an opponent within the blast_radius of the Explosive of a Use explosive that one of the others of its side has counts for nothing', () => {
    // Both Agents would throw at the Enemy.
    const second: Placed = {
      tile: at(HOME.x, HOME.y + 2),
      setup: { ...WEAK, explosives: carrying(TEST_FRAG) },
      values: READY,
    };
    const state = keeping({ ...WEAK, explosives: carrying(TEST_FRAG) }, [NEAR], [second]);
    expect(decisionOf(state, A1).order).toEqual(useExplosive(TEST_FRAG, NEAR));
    expect(decisionOf(state, A2).order).toEqual(useExplosive(TEST_FRAG, NEAR));
    // Once the second Agent has that Use explosive, before its Release has started, the first Agent shoots.
    const given = ordered(state, A2, useExplosive(TEST_FRAG, NEAR));
    expect(combatant(given, A2).order).toMatchObject({ kind: 'bomb', tile: NEAR });
    expect(combatant(given, A2).action?.kind).not.toBe('release');
    expect(given.underWay).toEqual([]);
    expect(decisionOf(given, A1).order).toMatchObject({ kind: 'shoot', target: E1 });
    // The Use explosive the Combatant has itself takes nothing from its Blast value: the second Agent keeps it.
    expect(decisionOf(given, A2).order).toEqual(useExplosive(TEST_FRAG, NEAR));
    // The distance is that from the middle of the Tile the Use explosive names. A Use explosive at a Tile 3 Tiles south of the Enemy,
    // within the blast_radius of 3.5, leaves the Enemy counting for nothing, and one 4 Tiles south of it does not.
    const within = ordered(state, A2, useExplosive(TEST_FRAG, at(NEAR.x, NEAR.y + 3)));
    expect(decisionOf(within, A1).order).toMatchObject({ kind: 'shoot', target: E1 });
    const beyond = ordered(state, A2, useExplosive(TEST_FRAG, at(NEAR.x, NEAR.y + 4)));
    expect(decisionOf(beyond, A1).order).toEqual(useExplosive(TEST_FRAG, NEAR));
    // A second Enemy beyond that blast_radius still counts: the first Agent throws at it.
    const farther = at(NEAR.x, NEAR.y + 4);
    const two = keeping({ ...WEAK, explosives: carrying(TEST_FRAG) }, [NEAR, farther], [second]);
    expect(decisionOf(two, A1).order).toEqual(useExplosive(TEST_FRAG, NEAR));
    expect(decisionOf(ordered(two, A2, useExplosive(TEST_FRAG, NEAR)), A1).order).toEqual(
      useExplosive(TEST_FRAG, farther),
    );
  });

  it('an opponent within the blast_radius of an Explosive under way counts for nothing', () => {
    // The second Agent throws at the Enemy by an Order input. Before it is given that Use explosive the first Agent would throw
    // too. Once the Release has taken effect the Use explosive has ended, the Explosive is under way, and the first Agent shoots.
    const thrower: Placed = {
      tile: at(HOME.x, HOME.y + 2),
      setup: { explosives: carrying(TEST_FRAG) },
      values: { facing: 'east' },
    };
    const state = keeping({ ...WEAK, explosives: carrying(TEST_FRAG) }, [NEAR], [thrower]);
    expect(decisionOf(state, A1).order).toEqual(useExplosive(TEST_FRAG, NEAR));
    const releasing = after(
      ordered(state, A2, useExplosive(TEST_FRAG, NEAR)),
      TEST_FRAG.releaseTime - TICK,
      MISSES,
      HOLDING,
    );
    expect(releasing.underWay).toEqual([]);
    const released = after(releasing, TICK, MISSES, HOLDING);
    expect(released.underWay).toHaveLength(1);
    expect(combatant(released, A2).order).toBeNull();
    expect(decisionOf(released, A1).order).toMatchObject({ kind: 'shoot', target: E1 });
    // A second Enemy 4 Tiles south of the first, beyond the blast_radius of 3.5 of that Explosive, still counts: the
    // first Agent, which would throw at the first Enemy, the first of the two of the same Blast value in the order of
    // the opponents, throws at the second once the first counts for nothing.
    const farther = at(NEAR.x, NEAR.y + 4);
    const two = keeping({ ...WEAK, explosives: carrying(TEST_FRAG) }, [NEAR, farther], [thrower]);
    expect(blastValue(two, A1, TEST_FRAG, NEAR)).toBe(blastValue(two, A1, TEST_FRAG, farther));
    expect(decisionOf(two, A1).order).toEqual(useExplosive(TEST_FRAG, NEAR));
    const sent = after(
      ordered(two, A2, useExplosive(TEST_FRAG, NEAR)),
      TEST_FRAG.releaseTime,
      MISSES,
      HOLDING,
    );
    expect(sent.underWay).toMatchObject([{ tile: NEAR }]);
    expect(decisionOf(sent, A1).order).toEqual(useExplosive(TEST_FRAG, farther));
  });

  it('a decision that gives the Use explosive the Combatant already has changes nothing, and none is made during the Release', () => {
    // With a rethink_time of 1 Time Unit the Agent decides again while it lowers its weapon, each time for the Use explosive
    // it has, which goes on as it was given at the start.
    const content: TacticalContent = { ...HOLDING, ai: { ...HOLDING.ai, rethinkTime: TIME_UNIT } };
    const placed = scene(
      field(32),
      [{ tile: HOME, setup: { ...WEAK, explosives: carrying(TEST_FRAG) }, values: READY }],
      [{ tile: NEAR }],
    );
    const inputs: TacticalInput[] = [
      { kind: 'begin' },
      ENEMIES_BY_HAND,
      { kind: 'setStance', side: 'agents', stance: 'holdPosition' },
    ];
    const state = inputs.reduce((now, input) => applied(now, input, content), { ...placed, ai: content.ai });
    const lowering = combatant(after(state, TEST_RIFLE.lower - 5 * TICK, MISSES, content), A1);
    expect(lowering).toMatchObject({
      order: { kind: 'bomb', explosive: TEST_FRAG.id, tile: NEAR, by: 'ai', given: 0 },
      action: { kind: 'lower', started: 0 },
    });
    expect(lowering.ai.decided).toBeGreaterThan(0);
    // A decision that falls due during the Release waits until it has taken effect.
    const releasing = combatant(
      after(state, TEST_RIFLE.lower + TEST_FRAG.releaseTime - TICK, MISSES, content),
      A1,
    );
    expect(releasing.action).toMatchObject({ kind: 'release', started: TEST_RIFLE.lower });
    expect(releasing.ai.decided).toBeLessThanOrEqual(TEST_RIFLE.lower);
    const released = after(state, TEST_RIFLE.lower + TEST_FRAG.releaseTime + TICK, MISSES, content);
    expect(entriesOf(released, 'release').map((entry) => entry.time)).toEqual([
      TEST_RIFLE.lower + TEST_FRAG.releaseTime,
    ]);
    // Then it decides at once, and the Enemy under its Explosive counts for nothing: it shoots.
    expect(combatant(released, A1).ai.decided).toBe(TEST_RIFLE.lower + TEST_FRAG.releaseTime);
    expect(combatant(released, A1).order).toMatchObject({ kind: 'shoot', target: E1, by: 'ai' });
  });

  it('weighs it also at each Tile beside an opponent, e.g. beside one whose own Tile lies beyond its range', () => {
    // The Enemy stands 11 Tiles east of the Agent, beyond the range of 10 of the thrown one, so the rules would not let
    // the Release start at its Tile. They would at the Tile beside it toward the Agent, whose Blast reaches the Enemy,
    // and of the Tiles beside it in range that one lies nearest to the Enemy, so its Blast harms the Enemy the most.
    const [far, beside] = [at(HOME.x + 11, HOME.y), at(HOME.x + 10, HOME.y)];
    const placed = scene(
      field(32),
      [{ tile: HOME, setup: { ...WEAK, explosives: carrying(TEST_FRAG) }, values: READY }],
      [{ tile: far }],
    );
    const inputs: TacticalInput[] = [
      { kind: 'begin' },
      ENEMIES_BY_HAND,
      { kind: 'setStance', side: 'agents', stance: 'holdPosition' },
    ];
    const state = inputs.reduce((now, input) => applied(now, input, HOLDING), { ...placed, ai: HOLDING.ai });
    const refused = tacticalBlast(HOLDING, state, A1, TEST_FRAG.id, far);
    expect(!isRejection(refused) && refused.allowed).toBe(false);
    expect(foreseen(state, A1, TEST_FRAG, beside).harmed.map((harm) => harm.combatant)).toEqual([E1]);
    expect(combatant(after(state, TICK, MISSES, HOLDING), A1).order).toMatchObject({
      ...useExplosive(TEST_FRAG, beside),
      by: 'ai',
    });
  });

  it('another Tile than it stands on: a Use explosive comes first where its Blast value is greater than every shot value, and the next decision falls due once it ends', () => {
    // The Agent stands in the open with a weapon so weak that every shot value is less than the Blast value, and the
    // Tile behind a Half-wall two Tiles north of it has a Tile score greater by at least commitment_margin.
    const cover = at(2, 1);
    const placed = scene(
      withPiece(field(), cover, 'east', 'half_wall'),
      [{ tile: at(2, 3), setup: { ...WEAK, explosives: carrying(TEST_FRAG) } }],
      [{ tile: at(10, 3), setup: { effectiveWeaponDamage: 20 } }],
    );
    const state = applied(begun(placed), ENEMIES_BY_HAND);
    expect(scoresOf(state, A1).chosen).toEqual(cover);
    // It throws first, and has made no move of the Bound.
    expect(combatant(after(state, TICK, MISSES), A1)).toMatchObject({
      order: { kind: 'bomb', explosive: TEST_FRAG.id, tile: at(10, 3), by: 'ai', given: 0, decision: true },
      boundFrom: at(2, 3),
    });
    // Once its Release takes effect the Use explosive ends, and its next decision is made at once, long before rethink_time:
    // it goes.
    const [release] = entriesOf(after(state, AI.rethinkTime - TICK, MISSES), 'release');
    expect(release!.time).toBeLessThan(AI.rethinkTime - 2 * TICK);
    const going = combatant(after(state, release!.time + 2 * TICK, MISSES), A1);
    expect(going).toMatchObject({ order: { kind: 'goTo', tile: cover, by: 'ai' } });
    expect(going.ai.decided).toBe(release!.time);
  });
});

describe('TAI: Explosive tokens', () => {
  /** One Explosive token for a side of up to 1000, which comes back 1000 Ticks after its Release. */
  const TOKENS: TacticalContent = {
    ...HOLDING,
    ai: {
      ...HOLDING.ai,
      leastExplosiveTokens: 1,
      combatantsPerExplosiveToken: 1000,
      explosiveTokenTime: 1000,
    },
  };
  const NEAR = at(HOME.x + 5, HOME.y);
  const heldBy = (state: TacticalCombatState): number =>
    explosiveTokensHeld(state.ai, state.combatants, 'agents', state.tacticians.agents, state.time);

  /**
   * The Agent kneels with a weapon so weak that every shot value is less than a Blast value, and carries 2 Explosives;
   * the Enemy stands 5 Tiles east of it with so much health that no Blast brings it down.
   */
  const placed = scene(
    field(32),
    [{ tile: HOME, setup: { effectiveWeaponDamage: 1, explosives: { [TEST_FRAG.id]: 2 } }, values: READY }],
    [{ tile: NEAR, setup: { currentHealth: 1000, effectiveMaxHealth: 1000 } }],
  );
  const inputs: TacticalInput[] = [
    { kind: 'begin' },
    ENEMIES_BY_HAND,
    { kind: 'setStance', side: 'agents', stance: 'holdPosition' },
  ];
  const state = inputs.reduce((now, input) => applied(now, input, TOKENS), { ...placed, ai: TOKENS.ai });
  const released = TEST_RIFLE.lower + TEST_FRAG.releaseTime;

  it('the worked example: as many at Begin as the most of least_explosive_tokens and the Combatants divided by combatants_per_explosive_token', () => {
    const ai = { ...AI, leastExplosiveTokens: 2, combatantsPerExplosiveToken: 8 };
    expect([6, 30, 99].map((count) => explosiveTokensAtBegin(ai, count))).toEqual([2, 4, 13]);
    expect(heldBy(state)).toBe(1);
  });

  it('a Use explosive the Tactical AI gives spends one, which comes back explosive_token_time after its Release, and none is given meanwhile', () => {
    const throwing = after(state, TICK, MISSES, TOKENS);
    expect(combatant(throwing, A1).order).toMatchObject({
      kind: 'bomb',
      by: 'ai',
      decision: true,
      token: true,
    });
    expect(heldBy(throwing)).toBe(0);
    const away = after(state, released + TICK, MISSES, TOKENS);
    expect(entriesOf(away, 'release').map((entry) => entry.time)).toEqual([released]);
    expect(away.tacticians.agents.tokensBack).toEqual([released + TOKENS.ai.explosiveTokenTime]);
    expect(heldBy(away)).toBe(0);
    // While the side holds none, the Agent carries an Explosive and gives no Use explosive: it shoots.
    let now = away;
    let comesBack = -1;
    while (now.time < released + TOKENS.ai.explosiveTokenTime + 3 * AI.rethinkTime) {
      now = after(now, TICK, MISSES, TOKENS);
      const order = combatant(now, A1).order;
      if (order !== null && order.kind === 'bomb') {
        comesBack = order.given;
        break;
      }
      expect(heldBy(now)).toBe(now.time >= released + TOKENS.ai.explosiveTokenTime ? 1 : 0);
    }
    expect(combatant(away, A1).explosives).toEqual({ [TEST_FRAG.id]: 1 });
    // Once it has come back, a decision gives the next Use explosive.
    expect(comesBack).toBeGreaterThanOrEqual(released + TOKENS.ai.explosiveTokenTime);
    expect(combatant(now, A1).order).toMatchObject({ kind: 'bomb', by: 'ai', token: true });
    expect(now.tacticians.agents.tokensBack).toEqual([]);
  });

  it('an Order input sends an Explosive without an Explosive token, and spends none', () => {
    const away = after(state, released + TICK, MISSES, TOKENS);
    expect(heldBy(away)).toBe(0);
    const sent = ordered(away, A1, useExplosive(TEST_FRAG, NEAR));
    expect(combatant(sent, A1).order).toMatchObject({ kind: 'bomb', by: 'input' });
    expect(combatant(sent, A1).order).not.toHaveProperty('token');
    const twice = after(sent, 2 * (TEST_RIFLE.lower + TEST_FRAG.releaseTime), MISSES, TOKENS);
    expect(entriesOf(twice, 'release')).toHaveLength(2);
    expect(twice.tacticians.agents.tokensBack).toEqual([released + TOKENS.ai.explosiveTokenTime]);
  });
});

describe('TAI: Blast value, cover', () => {
  it('counts cover_value for an opponent whose Tile shelters it against the Combatant and would shelter it no more once the Blast breaks what it breaks', () => {
    // The first Enemy stands in the open and the second kneels behind a Half-wall on the west side of its Tile, which
    // shelters it against the Agent. A Blast on the Tile of either deals each the whole damage of the Explosive, and
    // the one on the Tile of the second makes its Half-wall fall.
    const [open, covered] = [at(7, 6), at(7, 1)];
    const map = withPiece(field(32), covered, 'west', 'half_wall');
    const placed = scene(
      map,
      [{ tile: HOME, setup: { effectiveWeaponDamage: 1, explosives: carrying(TEST_FRAG) }, values: READY }],
      [{ tile: open }, { tile: covered, values: { kneeling: true } }],
    );
    const inputs: TacticalInput[] = [
      { kind: 'begin' },
      { kind: 'setTacticalAi', side: 'agents', on: false },
      ENEMIES_BY_HAND,
      { kind: 'setStance', side: 'agents', stance: 'holdPosition' },
    ];
    const state = inputs.reduce((now, input) => applied(now, input, HOLDING), { ...placed, ai: HOLDING.ai });
    expect(sheltersAgainst(layoutOf(map, PIECES), covered, HOME)).toBe(true);
    expect(sheltersAgainst(layoutOf(withPiece(map, covered, 'west', null), PIECES), covered, HOME)).toBe(
      false,
    );
    expect(foreseen(state, A1, TEST_FRAG, covered).pieces).toMatchObject([
      { piece: 'half_wall', falls: true },
    ]);
    expect(foreseen(state, A1, TEST_FRAG, open).pieces).toEqual([]);
    expect(blastValue(state, A1, TEST_FRAG, covered)).toBe(blastValue(state, A1, TEST_FRAG, open));
    // With no cover_value the two Blast values are the same, and of those the first in the order of the opponents is
    // given; with a cover_value of only 0.01 the Blast that brings the Half-wall down is worth more.
    const withCover = (coverValue: number): TacticalContent => ({
      ...HOLDING,
      ai: { ...HOLDING.ai, coverValue },
    });
    const coverOf = (coverValue: number): TacticalCombatState => ({ ...state, ai: withCover(coverValue).ai });
    expect(decisionOf(coverOf(0), A1, withCover(0)).order).toEqual(useExplosive(TEST_FRAG, open));
    expect(decisionOf(coverOf(1), A1, withCover(1)).order).toEqual(useExplosive(TEST_FRAG, covered));
    // The open Enemy counts for no cover, whatever the cover_value: with the second Enemy away, the Blast at the first
    // is given as without it.
    const alone = withValues(coverOf(1000), E2, { healthHundredths: 0, condition: 'dead' });
    expect(decisionOf(alone, A1, withCover(1000)).order).toEqual(useExplosive(TEST_FRAG, open));
  });
});

describe('TAI: Reactions, with an Explosive', () => {
  it('a Use explosive at the nearest opponent it sees and to which it has no Line of fire, at its Tile or a Tile beside it; a Face where it carries none', () => {
    // The first Agent kneels with its weapon raised, looking north. The Enemy kneels 7 Tiles east of it behind a
    // Half-wall on the west side of its Tile, and the second Agent stands two Tiles east of the first, beyond the
    // blast_radius from the Tile of the Enemy and from each Tile beside it: the Enemy is out of the Line of fire of the
    // first Agent, and in its sight. A Reaction of the first Agent falls due, and no decision.
    const enemy = at(8, 6);
    const map = withPiece(field(16), enemy, 'west', 'half_wall');
    const fight = (setup: NonNullable<Placed['setup']>): TacticalCombatState => {
      const state = applied(
        begun(
          scene(
            map,
            [
              { tile: at(1, 6), setup, values: { ...READY, facing: 'north' } },
              { tile: at(3, 6), values: { facing: 'east' } },
            ],
            [{ tile: enemy, values: { kneeling: true } }],
          ),
        ),
        ENEMIES_BY_HAND,
      );
      return withValues(state, A1, { ai: { decided: state.time, decideAt: null, reactAt: state.time } });
    };
    const throwing = fight({ explosives: carrying(TEST_FRAG) });
    const sim = simOf(throwing, CONTENT);
    expect(lineOfFire(sim, sim.byId.get(A1)!, sim.byId.get(E1)!).visible).toBe(false);
    const thrown = combatant(after(throwing, TICK, MISSES), A1);
    expect(thrown).toMatchObject({
      order: { kind: 'bomb', explosive: TEST_FRAG.id, by: 'ai' },
      ai: { decided: 0, reactAt: null },
    });
    const { tile } = thrown.order as Extract<TacticalOrderRequest, { kind: 'bomb' }>;
    expect(Math.max(Math.abs(tile.x - enemy.x), Math.abs(tile.y - enemy.y))).toBeLessThanOrEqual(1);
    // A Reaction gave it, so its end brings no decision at once.
    expect(thrown.order).not.toHaveProperty('decision');
    // Without an Explosive it turns toward the Enemy.
    expect(combatant(after(fight({}), TICK, MISSES), A1).order).toMatchObject({
      kind: 'face',
      facing: 'east',
      by: 'ai',
    });
  });
});

describe('TAI: Burning Tiles', () => {
  // The first Agent throws an Explosive that leaves flames, by an Order input, at a Tile 5 Tiles east of it. The first
  // Enemy stands 2 Tiles east of that Tile: within the burn_radius of 2.4, and beyond the blast_radius of 1.5.
  const BLAST = at(6, 5);
  const IN_FLAMES = at(8, 5);
  const burstTime = TEST_INCENDIARY.releaseTime + TEST_INCENDIARY.flightTime! * 5 + TEST_INCENDIARY.fuse;
  const thrower: Placed = {
    tile: at(1, 5),
    setup: { explosives: carrying(TEST_INCENDIARY) },
    values: { facing: 'east' },
  };
  /** Fixture values with which no side is in Bounding overwatch, so that each Combatant decides by its Tile scores alone. */
  const UNBOUND: TacticalContent = { ...CONTENT, ai: { ...AI, boundingOverwatchDistance: 0 } };
  const byHand: TacticalInput[] = [
    { kind: 'begin' },
    { kind: 'setTacticalAi', side: 'agents', on: false },
    { kind: 'setTacticalAi', side: 'enemies', on: false },
  ];
  const placed = byHand.reduce((now, input) => applied(now, input, UNBOUND), {
    ...scene(field(), [thrower], [{ tile: IN_FLAMES }, { tile: at(11, 0) }]),
    ai: UNBOUND.ai,
  });
  /** No decision has fallen due, so that what falls due is seen. */
  const state: TacticalCombatState = {
    ...placed,
    combatants: placed.combatants.map((item) => ({
      ...item,
      ai: { decided: 0, decideAt: null, reactAt: null },
    })),
  };
  const burst = after(
    applied(state, { kind: 'order', combatant: A1, order: useExplosive(TEST_INCENDIARY, BLAST) }, UNBOUND),
    burstTime,
    MISSES,
    UNBOUND,
  );

  it('a decision falls due reaction_delay after the Tile on which the Combatant stands comes to be a Burning Tile', () => {
    expect(isBurning(burst, IN_FLAMES)).toBe(true);
    expect(entriesOf(burst, 'blast')).toMatchObject([{ time: burstTime, harmed: [] }]);
    expect(combatant(burst, E1).ai.decideAt).toBe(burstTime + AI.reactionDelay);
    // None falls due for a Combatant whose Tile does not burn.
    expect(isBurning(burst, combatant(burst, E2).tile)).toBe(false);
    expect(combatant(burst, E2).ai.decideAt).toBeNull();
  });

  it('In flames: a Combatant on a Burning Tile has it as a Candidate Tile only when it has no other, and no other Burning Tile is one', () => {
    const scores = scoresOf(burst, E1, UNBOUND);
    expect(scores.tiles.length).toBeGreaterThan(1);
    expect(scores.tiles.some((item) => isBurning(burst, item.tile))).toBe(false);
    expect(isBurning(burst, scores.chosen)).toBe(false);
    const decision = decisionOf(burst, E1, UNBOUND);
    expect(decision).toMatchObject({ order: { kind: 'goTo', tile: scores.chosen }, keepsTile: false });
    // Before the Blast it weighed the Tile it stood on, and Tiles that burn now.
    const before = scoresOf(state, E1, UNBOUND);
    expect(before.tiles[0]!.tile).toEqual(IN_FLAMES);
    expect(before.tiles.some((item) => !sameTile(item.tile, IN_FLAMES) && isBurning(burst, item.tile))).toBe(
      true,
    );
    // One that holds its position within a hold_radius of 0 has no other Candidate Tile, and stays.
    const held = applied(burst, { kind: 'setStance', combatant: E1, stance: 'holdPosition' }, HOLDING);
    expect(scoresOf({ ...held, ai: HOLDING.ai }, E1, HOLDING).tiles.map((item) => item.tile)).toEqual([
      IN_FLAMES,
    ]);
  });

  it('no Burning Tile is a Candidate Tile of a Combatant that stands outside the flames', () => {
    // The Agent that threw stands 3 Tiles west of the nearest Burning Tile, which it weighed before the Blast.
    const nearest = at(BLAST.x - 2, BLAST.y);
    expect(isBurning(burst, nearest)).toBe(true);
    expect(scoresOf(state, A1, UNBOUND).tiles.some((item) => sameTile(item.tile, nearest))).toBe(true);
    const scores = scoresOf(burst, A1, UNBOUND);
    expect(scores.tiles.some((item) => isBurning(burst, item.tile))).toBe(false);
    // It still weighs the Tile beside that one, which does not burn.
    expect(scores.tiles.some((item) => sameTile(item.tile, at(nearest.x - 1, nearest.y)))).toBe(true);
  });

  it('a Combatant in flames gets out once its decision is made', () => {
    // The Tactical AI of the Enemies is turned on when the Explosive has burst.
    const deciding = applied(burst, { kind: 'setTacticalAi', side: 'enemies', on: true }, UNBOUND);
    const going = combatant(after(deciding, TICK, MISSES, UNBOUND), E1);
    expect(going.order).toMatchObject({ kind: 'goTo', by: 'ai' });
    expect(going.order?.kind === 'goTo' && isBurning(burst, going.order.tile)).toBe(false);
    // The Sprint steps of that Go to, one for each Tile of the way over open ground, take it out of the flames.
    const target = going.order?.kind === 'goTo' ? going.order.tile : IN_FLAMES;
    const steps = Math.max(Math.abs(target.x - IN_FLAMES.x), Math.abs(target.y - IN_FLAMES.y));
    expect(steps).toBeGreaterThan(0);
    const out = after(deciding, steps * RULES.sprintStep.diagonalStepTime + TICK, MISSES, UNBOUND);
    expect(isBurning(out, combatant(out, E1).tile)).toBe(false);
  });

  it('No Combatant keeps a Burning Tile: an Overwatching one on it has the Candidate Tiles of a Combatant that keeps no Tile', () => {
    // Two Agents 24 Tiles from an Enemy that stands still: the second is Overwatching and keeps its Tile.
    const covering = at(5, 6);
    const fight = applied(
      begun(scene(field(32), [{ tile: at(5, 3) }, { tile: covering }], [{ tile: at(29, 3) }])),
      ENEMIES_BY_HAND,
    );
    const kept = scoresOf(fight, A2);
    expect(combatant(fight, A2).task).toBe('overwatching');
    expect(kept.bound).toBe('keepsTile');
    expect(kept.tiles.map((item) => item.tile)).toEqual([covering]);
    // Its Tile and the Tiles beside it in its row come to burn.
    const tiles = [covering, at(covering.x - 1, covering.y), at(covering.x + 1, covering.y)];
    const burning: TacticalCombatState = {
      ...fight,
      burning: tiles.map((tile) => ({ tile, since: fight.time, until: fight.time + 700 })),
    };
    const scores = scoresOf(burning, A2);
    expect(scores.bound).toBeNull();
    expect(scores.tiles.length).toBeGreaterThan(1);
    expect(scores.tiles.some((item) => tiles.some((tile) => sameTile(tile, item.tile)))).toBe(false);
    expect(decisionOf(burning, A2, CONTENT)).toMatchObject({ order: { kind: 'goTo' }, keepsTile: false });
  });
});

describe('TAI: a Tactical combat in which the Combatants carry Explosives', () => {
  it('3 against 3 around a line of Walls with a Doorway: it ends, and what it left is what its Tactical inputs give', () => {
    const explosives = {
      [TEST_FRAG.id]: 2,
      [TEST_INCENDIARY.id]: 1,
      [TEST_ROCKET.id]: 1,
      [TEST_CHARGE.id]: 1,
    };
    const start = begun(startedWith(walled(5), combatants(3, { explosives }), combatants(3, { explosives })));
    const end = after(start, RULES.timeLimit);
    expect(end.stage).toBe('ended');
    expect(['Won', 'Wiped', 'Retreated']).toContain(end.outcome);
    // The Tactical AI sends Explosives, and none that is set.
    const releases = entriesOf(end, 'release');
    expect(releases.length).toBeGreaterThan(0);
    expect(releases.some((entry) => entry.explosive === TEST_CHARGE.id)).toBe(false);
    // Each Explosive released burst, or was under way when the Tactical combat ended.
    expect(entriesOf(end, 'blast').length + end.underWay.length).toBe(releases.length);
    // No Combatant carries more than it started with, and each Release took one.
    for (const item of end.combatants) {
      const sent = releases.filter((entry) => entry.combatant === item.id);
      for (const [id, count] of Object.entries(explosives)) {
        expect((item.explosives[id] ?? 0) + sent.filter((entry) => entry.explosive === id).length).toBe(
          count,
        );
      }
    }
    // The state at a time is the state that its Tactical inputs give, through every Blast.
    const blast = entriesOf(end, 'blast')[0];
    for (const time of [blast?.time ?? 0, Math.floor(end.time / 2), end.time]) {
      const stood = tacticalStateAt(CONTENT, end, time);
      expect(stood).toEqual(time === 0 ? start : after(start, time));
    }
  });

  it('with what the Game build holds: a Tactical combat ends', () => {
    const content = tacticalContentOf(gdrs);
    const weapon = content.handlings[0]!.weapon;
    const explosives = Object.fromEntries(content.explosives.map((explosive) => [explosive.id, 1]));
    expect(content.explosives.length).toBeGreaterThan(0);
    const map = builtInCombatMaps(gdrs, GAME_PIECES)[0]!;
    const start = begun(
      startedWith(
        map,
        combatants(2, { weapon, explosives }),
        combatants(2, { weapon, explosives }),
        SEED,
        content,
      ),
      content,
    );
    const end = after(start, content.rules.timeLimit, undefined, content);
    expect(end.stage).toBe('ended');
    expect(['Won', 'Wiped', 'Retreated']).toContain(end.outcome);
  });
});
