/**
 * Tests of TAI: Stance, Caution, Body on a Tile, Damage rate, the Tile score and its terms, the Tactical order of a
 * decision, the Step type of a Go to, Decisions, the retreat of the Agents' side, and whole Tactical combats that the
 * Tactical AI plays.
 *
 * Every number the Tactical AI decides with is a Retunable value, so the tests set them as Fixture values, those of
 * the worked examples of the specification, and derive each expected value from the rule. A whole Tactical combat is
 * played only to see that it ends and how its Combatants walk; nothing of who wins is expected.
 */
import { describe, expect, it } from 'vite-plus/test';
import { damageBounds, retreatedCheckHolds } from '../../src/engine/mechanics/combat/combat.ts';
import { estimateOf, openChance, spreadPlace } from '../../src/engine/mechanics/combat-v2/estimate.ts';
import { hitChanceOf } from '../../src/engine/mechanics/combat-v2/fire.ts';
import { facingNearest, leansPastCorner } from '../../src/engine/mechanics/combat-v2/geometry.ts';
import { hasSight, postureIndex, tileIndex } from '../../src/engine/mechanics/combat-v2/ground.ts';
import {
  DIRECTIONS,
  allTiles,
  edgeOf,
  startingAreaAt,
  type CombatMap,
  type Direction,
  type TilePosition,
} from '../../src/engine/mechanics/combat-v2/map.ts';
import {
  PLAIN_SHOT,
  TICK,
  TIME_UNIT,
  aimTime,
  fireSpreads,
  shotTime,
  tileDistance,
  type ShotType,
  type WeaponHandling,
} from '../../src/engine/mechanics/combat-v2/shots.ts';
import {
  damageRate,
  damageRateOf,
  decide,
  type CombatantExposure,
  type Decision,
  type ShotPlan,
  type TileScore,
  type TileScores,
} from '../../src/engine/mechanics/combat-v2/tactical-ai.ts';
import {
  exposures,
  tacticalPath,
  tileScores,
  type TacticalContent,
  type TacticalPath,
} from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';
import {
  inFrontOf,
  lineOfFire,
  simOf,
  type Sim,
  type Unit,
} from '../../src/engine/mechanics/combat-v2/tactical-sim.ts';
import type {
  Stance,
  TacticalAiRules,
  TacticalCombatant,
  TacticalCombatState,
  TacticalInput,
  Task,
} from '../../src/engine/mechanics/combat-v2/tactical-state.ts';
import { ratingOf } from '../../src/engine/mechanics/combat-v2/tactical-ticks.ts';
import { RAW_GDR_FILES, buildGdrCatalog } from '../../src/gdr/index.ts';
import { q, ratio } from '../../src/kernel/index.ts';
import { gdrs } from '../helpers/game.ts';
import {
  AI,
  CONTENT,
  RULES,
  SEED,
  TEST_CARBINE,
  TEST_DAMAGE,
  TEST_RIFLE,
  after,
  applied,
  at,
  begun,
  begunByHand,
  combatant,
  combatants,
  field,
  firesOf,
  fixedShots,
  goTo,
  ordered,
  reasonOf,
  rejected,
  scene,
  shootAt,
  standing,
  started,
  gameMapOfPieces,
  startedWith,
  walled,
  withPiece,
  withValues,
  layout,
  withObject,
  boxPart,
  piecesWith,
} from '../helpers/tactical-combat.ts';
import { TILE_VOXELS, type PieceKind } from '../../src/engine/mechanics/combat-v2/pieces.ts';

const A1 = 'agents-1';
const A2 = 'agents-2';
const E1 = 'enemies-1';
const E2 = 'enemies-2';

const MISSES = fixedShots(false);

/** Every shot hits, with the least damage outcome of a hit by a Combatant as `combatants` makes them. */
const HITS = fixedShots(true, damageBounds(TEST_DAMAGE, gdrs.combatParameters).lo);

/** When the first Snap shot of a Shoot given at the time 0 to a Combatant with a lowered Test rifle is made. */
const FIRST_FIRE = TEST_RIFLE.raise + aimTime(RULES, TEST_RIFLE, 'snapShot') + TICK;

const ENEMIES_BY_HAND = { kind: 'setTacticalAi', side: 'enemies', on: false } as const;

/** Fixture values with which no side is in Bounding overwatch, so that each Combatant decides by its Tile scores alone. */
const UNBOUND: TacticalContent = { ...CONTENT, ai: { ...AI, boundingOverwatchDistance: 0 } };

/** The places, among the bodies a Combatant may have, of the one that neither kneels nor leans, and of the Kneeling one with no Lean. */
const UPRIGHT = postureIndex({ kneeling: false, lean: null });
const KNEELING = postureIndex({ kneeling: true, lean: null });

/** The place of the Kneeling body with a Lean. */
const leaning = (lean: Direction): number => postureIndex({ kneeling: true, lean });

/** What a Combatant that kneels with its weapon raised has. */
const READY = { kneeling: true, raised: true } as const;

const scoresOf = (state: TacticalCombatState, id: string, content: TacticalContent = CONTENT): TileScores =>
  tileScores(content, state, id) as TileScores;

const sameTile = (a: TilePosition, b: TilePosition): boolean => a.x === b.x && a.y === b.y;

/** The Tile score of a Candidate Tile, which must be one. */
const scoreAt = (scores: TileScores, tile: TilePosition): TileScore =>
  scores.tiles.find((item) => sameTile(item.tile, tile))!;

const isCandidate = (scores: TileScores, tile: TilePosition): boolean =>
  scores.tiles.some((item) => sameTile(item.tile, tile));

/** A fight in which a Set Stance input gave the first Agent a Stance. */
const withStance = (state: TacticalCombatState, stance: Stance, id = A1): TacticalCombatState =>
  applied(state, { kind: 'setStance', combatant: id, stance });

const unitOf = (sim: Sim, id: string): Unit => sim.byId.get(id)!;

/** The body a Combatant has, as its place among the bodies. */
const bodyOf = (unit: Unit): number => postureIndex({ kneeling: unit.c.kneeling, lean: unit.c.lean });

/** The decision the Tactical AI would make for a Combatant on a state, which it leaves as it is. */
function decisionOf(state: TacticalCombatState, id: string, content: TacticalContent = CONTENT): Decision {
  const sim = simOf(state, content);
  return decide(sim, unitOf(sim, id));
}

/**
 * A scene as a fight with other values of the Tactical AI than the Fixture values, in which no Tactical AI decides,
 * with the content that holds those values.
 */
function byHandWith(
  placed: TacticalCombatState,
  values: Partial<TacticalAiRules>,
): { readonly state: TacticalCombatState; readonly content: TacticalContent } {
  const content: TacticalContent = { ...CONTENT, ai: { ...AI, ...values } };
  const inputs: TacticalInput[] = [
    { kind: 'begin' },
    { kind: 'setTacticalAi', side: 'agents', on: false },
    { kind: 'setTacticalAi', side: 'enemies', on: false },
  ];
  const state = inputs.reduce((now, input) => applied(now, input, content), { ...placed, ai: content.ai });
  return { state, content };
}

/** The Spread of each Fire of a Shot type, for a shot of a Combatant that starts anew and that nothing disturbs. */
const undisturbed = (unit: Unit, shotType: ShotType, kneeling: boolean): number[] =>
  fireSpreads(RULES, unit.c.handling, shotType, {
    ...PLAIN_SHOT,
    accuracy: unit.factors.shootingAccuracy,
    kneeling,
    settled: null,
    lastStep: null,
  });

/**
 * The Damage rate by its formula, in hundredths, of a Combatant on a Tile with a body against a Combatant on another
 * Tile with a body: the greatest that a Shot type of its Weapon handling gives, by the Estimated Hit chance of each of
 * its Fires, Round down(Open Hit chance × shown share).
 */
function rateOf(sim: Sim, shooter: Unit, from: number, fromBody: number, to: number, toBody: number): number {
  const { table, length, shown } = estimateOf(
    sim.ground,
    from,
    fromBody,
    to,
    toBody,
    'shooter',
    shooter.sightRange,
  );
  const { handling, weaponDamage } = shooter.c;
  return Math.max(
    ...handling.shotTypes.map((shotType) => {
      const hits = undisturbed(shooter, shotType, fromBody >= KNEELING).reduce(
        (sum, spread) => sum + Math.floor((openChance(table, spreadPlace(spread) + length) * shown) / 100),
        0,
      );
      return Math.floor((hits * weaponDamage) / shotTime(RULES, handling, shotType));
    }),
  );
}

/**
 * A field with a line of Walls on the north side of its row 3, from the west rim to the Tile (4,3), south of which
 * the east end of the line lies.
 */
function cornered(): CombatMap {
  let map = field();
  for (let x = 0; x <= 4; x += 1) {
    map = withPiece(map, at(x, 3), 'north', 'wall');
  }
  return map;
}
const CORNER = at(4, 3);

describe('TAI: Stance', () => {
  const state = begunByHand(started(field(), 2, 2));
  const stances = (of: TacticalCombatState, ids: readonly string[]): Stance[] =>
    ids.map((id) => combatant(of, id).stance);
  const tasks = (of: TacticalCombatState, ids: readonly string[]): Task[] =>
    ids.map((id) => combatant(of, id).task);

  it('is Advance when left to the Tactical AI, and the Task is Falling back at a current health of at most fall_back_health_fraction of the health', () => {
    const max = 20;
    const most = (AI.fallBackHealthFraction * max) / 100;
    expect(Number.isInteger(most)).toBe(true);
    const fight = begun(
      startedWith(
        field(),
        [
          ...combatants(1, { attributes: { health: max }, currentHealth: most }),
          ...combatants(1, { attributes: { health: max }, currentHealth: most + 1 }),
        ],
        combatants(1),
      ),
    );
    expect(stances(fight, [A1, A2, E1])).toEqual(['advance', 'advance', 'advance']);
    // The two sides begin near each other, so each is in Bounding overwatch. Nobody of the first Fire team of the Agents
    // goes forward, so the second Agent, of the second Fire team, makes the first Bound, as the Enemy, of the first Fire
    // team of its side, does.
    expect(tasks(fight, [A1, A2, E1])).toEqual(['fallingBack', 'bounding', 'bounding']);
    // A Stance that was set keeps a wounded Combatant in the fight: the first Agent is Overwatching while the second makes
    // its Bound.
    expect(tasks(applied(fight, { kind: 'setStance', combatant: A1, stance: 'advance' }), [A1])).toEqual([
      'overwatching',
    ]);
    expect(tasks(applied(fight, { kind: 'setStance', combatant: A1, stance: 'holdPosition' }), [A1])).toEqual(
      ['holding'],
    );
  });

  it('Set Stance: gives one Combatant or each Combatant of a side a Stance, or leaves it to the Tactical AI', () => {
    const one = withStance(state, 'holdPosition');
    expect(stances(one, [A1, A2])).toEqual(['holdPosition', 'advance']);
    const side = applied(one, { kind: 'setStance', side: 'enemies', stance: 'fallBack' });
    expect(stances(side, [E1, E2])).toEqual(['fallBack', 'fallBack']);
    expect(stances(applied(side, { kind: 'setStance', side: 'enemies', stance: null }), [E1, E2])).toEqual([
      'advance',
      'advance',
    ]);
    expect(rejected(state, { kind: 'setStance', combatant: A1, stance: 'charge' })).toBe('malformed_input');
    expect(rejected(state, { kind: 'setStance', combatant: 'agents-9', stance: 'fallBack' })).toBe(
      'unknown_combatant',
    );
  });

  it('a Combatant comes to have a Stance on the Tile it stands on, and decides after its reaction delay', () => {
    // The Tactical AI of both sides is on, and every Combatant made its first decision in the first Tick.
    const decided = after(begun(started(field(), 2, 2)), TICK);
    const held = withStance(decided, 'holdPosition');
    expect(combatant(held, A1)).toMatchObject({
      stance: 'holdPosition',
      taskTile: combatant(decided, A1).tile,
      ai: { decideAt: TICK + AI.reactionDelay },
    });
  });

  it('an Agent has Fall back while the Agents retreat, whatever a Set Stance input gave it', () => {
    const held = applied(state, { kind: 'setStance', side: 'agents', stance: 'holdPosition' });
    const retreating = applied(held, { kind: 'startRetreat' });
    expect(stances(retreating, [A1, A2, E1, E2])).toEqual(['fallBack', 'fallBack', 'advance', 'advance']);
    expect(tasks(retreating, [A1, A2])).toEqual(['fallingBack', 'fallingBack']);
    // A change of Task to or from Falling back that no Set Stance input made is entered in the Tactical log.
    expect(retreating.log.filter((entry) => entry.kind === 'task')).toEqual([
      { time: 0, kind: 'task', combatant: A1, task: 'fallingBack' },
      { time: 0, kind: 'task', combatant: A2, task: 'fallingBack' },
    ]);
    const fightingOn = applied(retreating, { kind: 'cancelRetreat' });
    expect(stances(fightingOn, [A1, A2])).toEqual(['holdPosition', 'holdPosition']);
    expect(tasks(fightingOn, [A1, A2])).toEqual(['holding', 'holding']);
  });

  it('the last Combatants of a side fight on: none is Falling back by its health while no other of its side is above the fraction', () => {
    const max = 20;
    const most = (AI.fallBackHealthFraction * max) / 100;
    const fight = begun(
      startedWith(
        field(),
        combatants(2, { attributes: { health: max }, currentHealth: most }),
        combatants(1),
      ),
    );
    expect(tasks(fight, [A1, A2])).toEqual(['bounding', 'overwatching']);
  });

  it('a Combatant that a hit leaves at or below the fraction keeps its Stance and is Falling back', () => {
    // With a fraction of 0.99, any hit on an unhurt Combatant does, while the other Agent is not hit.
    const content = { ...CONTENT, ai: { ...AI, fallBackHealthFraction: 99 } };
    const fight = begunByHand(startedWith(field(), combatants(2), combatants(1), SEED, content));
    expect(combatant(fight, A2)).toMatchObject({ stance: 'advance', task: 'overwatching' });
    const hit = after(ordered(fight, E1, shootAt(A2)), FIRST_FIRE, HITS);
    expect(combatant(hit, A2)).toMatchObject({
      stance: 'advance',
      task: 'fallingBack',
      condition: 'ableToFight',
    });
    expect(hit.log.at(-1)).toEqual({ time: FIRST_FIRE, kind: 'task', combatant: A2, task: 'fallingBack' });
  });
});

describe('TAI: Caution', () => {
  /** Caution by its formula, in hundredths, evaluated exactly and rounded down once. */
  const expected = (health: number, max: number, stanceFactor: number): number =>
    Number(
      (BigInt(AI.caution) *
        BigInt(stanceFactor) *
        (10_000n * BigInt(max) + BigInt(AI.woundedCaution) * BigInt(100 * (max - health)))) /
        (1_000_000n * BigInt(max)),
    );
  const fight = (health: number): TacticalCombatState =>
    begunByHand(startedWith(field(), combatants(1, { currentHealth: health }), combatants(1)));

  it('the worked example: 0.91', () => {
    // A caution of 1, a wounded_caution of 1.5, the Task factor 0.7 of Advancing, and a current health of 24
    // of 30.
    expect(scoresOf(fight(24), A1).caution).toBe(91);
    expect(expected(24, 30, AI.advanceCaution)).toBe(91);
  });

  it('a damaged Combatant has a higher Caution, and each Stance has its factor', () => {
    for (const health of [30, 27, 24]) {
      for (const [stance, factor] of [
        ['advance', AI.advanceCaution],
        ['holdPosition', AI.holdPositionCaution],
        ['fallBack', AI.fallBackCaution],
      ] as const) {
        const scores = scoresOf(withStance(fight(health), stance), A1);
        expect([scores.stance, scores.caution]).toEqual([stance, expected(health, 30, factor)]);
      }
    }
    expect(scoresOf(fight(24), A1).caution).toBeGreaterThan(scoresOf(fight(27), A1).caution);
    expect(scoresOf(fight(27), A1).caution).toBeGreaterThan(scoresOf(fight(30), A1).caution);
  });
});

describe('TAI: Body on a Tile', () => {
  /** A scene as a fight by hand in which the first Agent holds its position, so that it weighs the Tile it stands on first. */
  const holding = (placed: TacticalCombatState): TacticalCombatState =>
    withStance(begunByHand(placed), 'holdPosition');

  /** The Tile score of the Tile the first Agent stands on. */
  const own = (state: TacticalCombatState): TileScore => scoresOf(state, A1).tiles[0]!;

  /** The Damage rate of the first Agent from its Tile, with each of some bodies, against the first Enemy as it stands. */
  const rates = (state: TacticalCombatState, bodies: readonly number[]): number[] => {
    const sim = simOf(state, CONTENT);
    const [agent, enemy] = [unitOf(sim, A1), unitOf(sim, E1)];
    return bodies.map((body) => damageRate(sim, agent, agent.at, body, enemy.at, bodyOf(enemy)));
  };

  it('Kneeling, with no Lean: in the open, and where no body gives an Offence', () => {
    const open = holding(scene(field(), [{ tile: at(2, 3) }], [{ tile: at(10, 3) }]));
    // A Kneeling Combatant narrows its Spread faster, so in the open it deals more on its knees than on its feet.
    const [kneeling, upright] = rates(open, [KNEELING, UPRIGHT]) as [number, number];
    expect(kneeling).toBeGreaterThan(upright);
    expect(own(open)).toMatchObject({ tile: at(2, 3), kneeling: true, lean: null, offence: kneeling });
    // Behind a line of Walls no body gives an Offence, and the first of them is the Kneeling one with no Lean.
    const hidden = holding(scene(walled(6), [{ tile: at(1, 4) }], [{ tile: at(10, 4) }]));
    expect(rates(hidden, [KNEELING, UPRIGHT, ...DIRECTIONS.map(leaning)])).toEqual([0, 0, 0, 0, 0, 0]);
    expect(own(hidden)).toMatchObject({ tile: at(1, 4), kneeling: true, lean: null, offence: 0 });
  });

  it('Kneeling, with a Lean past a corner of the Tile: where that alone lets it shoot', () => {
    // The Agent stands south of the east end of the Wall, and the Enemy north of the Wall, a Tile further east.
    const state = holding(scene(cornered(), [{ tile: CORNER }], [{ tile: at(5, 0) }]));
    const [kneeling, upright, east] = rates(state, [KNEELING, UPRIGHT, leaning('east')]) as [
      number,
      number,
      number,
    ];
    expect([kneeling, upright]).toEqual([0, 0]);
    expect(east).toBeGreaterThan(0);
    expect(own(state)).toMatchObject({ tile: CORNER, kneeling: true, lean: 'east', offence: east });
    // Against an Enemy in view on the other side, the Lean deals no more than the body with no Lean, so the Tile is
    // weighed with the body with no Lean.
    const inView = holding(scene(cornered(), [{ tile: CORNER }], [{ tile: at(0, 6) }]));
    const [plain, leant] = rates(inView, [KNEELING, leaning('east')]) as [number, number];
    expect(plain).toBeGreaterThan(0);
    expect(leant).toBeLessThanOrEqual(plain);
    expect(own(inView)).toMatchObject({ kneeling: true, lean: null, offence: plain });
  });

  it('not Kneeling, with no Lean: the worked example of a Piece beside its Tile that stops a shot up to its 18th Voxel', () => {
    // The Piece stands on the east side of the Agent's Tile, and the Enemy beyond it. Kneeling, the Weapon voxel is the
    // 12th, one of the cover heights toward the Piece, so the Estimated Hit chance at the Enemy is 0; standing, it is
    // the 22nd, over the Piece.
    const top = 18;
    const kind: PieceKind = {
      id: 'low_wall',
      name: 'Low wall',
      standsOn: 'edge',
      size: null,
      movement: 'blocked',
      sight: 'open',
      shelters: true,
      opensAs: null,
      parts: [boxPart([-1, 0, -1], [TILE_VOXELS + 1, top, 1], 'test_stone')],
      variants: [],
    };
    const content: TacticalContent = { ...CONTENT, pieces: piecesWith([kind]) };
    const map = withPiece(field(), at(2, 3), 'east', kind.id);
    const inputs: TacticalInput[] = [
      { kind: 'begin' },
      { kind: 'setTacticalAi', side: 'agents', on: false },
      { kind: 'setTacticalAi', side: 'enemies', on: false },
      { kind: 'setStance', combatant: A1, stance: 'holdPosition' },
    ];
    const state = inputs.reduce(
      (now, input) => applied(now, input, content),
      scene(map, [{ tile: at(2, 3) }], [{ tile: at(10, 3) }], SEED, content),
    );
    const sim = simOf(state, content);
    const [agent, enemy] = [unitOf(sim, A1), unitOf(sim, E1)];
    const [kneeling, upright] = [KNEELING, UPRIGHT].map((body) =>
      damageRate(sim, agent, agent.at, body, enemy.at, bodyOf(enemy)),
    ) as [number, number];
    expect(kneeling).toBe(0);
    expect(upright).toBeGreaterThan(0);
    expect(scoresOf(state, A1, content).tiles[0]).toMatchObject({
      tile: at(2, 3),
      kneeling: false,
      lean: null,
      offence: upright,
    });
  });

  it('Clear weapon, the worked example: beside a Wall with window, one that kneels up and one that stands shoot through its opening', () => {
    // The Wall with window stands on the east side of the Agent's Tile, and the Enemy beyond it. Its sill stops a shot
    // up to its 13th Voxel and its lintel from its 31st, so the Weapon voxels at the 15th and the 22nd are clear.
    const map = withPiece(field(), at(2, 3), 'east', 'wall_with_window');
    const sim = simOf(begunByHand(scene(map, [{ tile: at(2, 3) }], [{ tile: at(10, 3) }])), CONTENT);
    const [agent, enemy] = [unitOf(sim, A1), unitOf(sim, E1)];
    for (const body of [KNEELING, UPRIGHT]) {
      expect(damageRate(sim, agent, agent.at, body, enemy.at, bodyOf(enemy))).toBeGreaterThan(0);
    }
  });

  /**
   * The Tile score of the Tile the first Agent stands on, holding its position, where the body_offence_share is
   * another than the Fixture value: in hundredths.
   */
  const ownAt = (placed: TacticalCombatState, bodyOffenceShare: number): TileScore => {
    const { state, content } = byHandWith(placed, { bodyOffenceShare });
    const holds = applied(state, { kind: 'setStance', combatant: A1, stance: 'holdPosition' }, content);
    return scoresOf(holds, A1, content).tiles[0]!;
  };

  it('the first body, in their order, whose Offence is at least body_offence_share of the greatest that any of them gives', () => {
    // A Kneeling Enemy past the east end of the Wall, with Sandbags on the Tile west of it: the Lean toward east looks
    // at it from the Tile south of it, round the Sandbags, so it deals more than the Kneeling body with no Lean, which
    // deals more than the one not Kneeling.
    const placed = scene(
      withObject(cornered(), at(5, 2)),
      [{ tile: CORNER }],
      [{ tile: at(6, 2), values: { kneeling: true } }],
    );
    const [kneeling, upright, east] = rates(holding(placed), [KNEELING, UPRIGHT, leaning('east')]) as [
      number,
      number,
      number,
    ];
    expect(east).toBeGreaterThan(kneeling);
    expect(kneeling).toBeGreaterThan(upright);
    expect(upright).toBeGreaterThan(0);
    // With a share of 1 only the greatest Offence is enough, so the Tile is weighed with the Lean.
    expect(ownAt(placed, 100)).toMatchObject({ kneeling: true, lean: 'east', offence: east });
    // The greatest share that the Kneeling body with no Lean reaches, in hundredths: at it no Lean is taken, and the
    // Offence of the Tile is that of the body it is weighed with.
    const reached = Math.floor((100 * kneeling) / east);
    expect(reached).toBeLessThan(100);
    expect(ownAt(placed, reached)).toMatchObject({ kneeling: true, lean: null, offence: kneeling });
    expect(ownAt(placed, 0)).toMatchObject({ kneeling: true, lean: null, offence: kneeling });
    // A share above it is not reached by the first body, nor by the second, which deals less: the Lean is taken.
    expect(ownAt(placed, reached + 1)).toMatchObject({ kneeling: true, lean: 'east', offence: east });
  });

  it('where no body gives an Offence, the first of them is taken whatever the share', () => {
    const hidden = scene(walled(6), [{ tile: at(1, 4) }], [{ tile: at(10, 4) }]);
    for (const share of [0, 70, 100]) {
      expect(ownAt(hidden, share)).toMatchObject({ kneeling: true, lean: null, offence: 0 });
    }
  });

  it('body_offence_share is a share from 0 to 1, with at most two digits after the decimal point', () => {
    /** Builds the Game build with another body_offence_share, as a GDR file holds the number. */
    const buildWith = (value: unknown) => () => {
      const files = (RAW_GDR_FILES as readonly { path: string; gdrs: Record<string, unknown>[] }[]).map(
        (file) =>
          file.gdrs.some((item) => item['type'] === 'TacticalAiParameters') ? structuredClone(file) : file,
      );
      const gdr = files.flatMap((file) => file.gdrs).find((item) => item['type'] === 'TacticalAiParameters')!;
      if (value === undefined) {
        delete gdr['body_offence_share'];
      } else {
        gdr['body_offence_share'] = value;
      }
      return buildGdrCatalog(files);
    };
    expect(buildWith(0)).not.toThrow();
    expect(buildWith(1)).not.toThrow();
    expect(buildWith({ $decimal: '0.75' })).not.toThrow();
    expect(buildWith({ $decimal: '1.01' })).toThrow(
      /TacticalAiParameters: body_offence_share must be from 0 to 1/,
    );
    expect(buildWith(2)).toThrow(/TacticalAiParameters: body_offence_share must be from 0 to 1/);
    expect(buildWith({ $decimal: '0.755' })).toThrow();
    expect(buildWith(-1)).toThrow();
    expect(buildWith(undefined)).toThrow();
    // The Game build holds one, and a Tactical combat starts with it.
    const held = gdrs.tacticalAiParameters.bodyOffenceShare;
    expect(Number.isInteger(held) && held >= 0 && held <= 100).toBe(true);
    // A state holds it as the Tactical combat started with it, and one that holds none of them is no state.
    const state = begunByHand(started(field(), 1, 1));
    expect(state.ai.bodyOffenceShare).toBe(AI.bodyOffenceShare);
    for (const bodyOffenceShare of [101, -1, 0.5, undefined]) {
      const other = { ...state, ai: { ...state.ai, bodyOffenceShare } };
      expect(reasonOf(tileScores(CONTENT, other as TacticalCombatState, A1))).toBe('malformed_input');
    }
  });

  it('a Tile has a Lean past a corner where a Piece with Sight Blocked stands on a side of it, and none on that side of the Tile toward which the Lean goes', () => {
    const leans = (map: CombatMap, tile: TilePosition): Direction[] =>
      DIRECTIONS.filter((direction) => leansPastCorner(layout(map), tile, direction));
    const map = cornered();
    // The Tile south of the east end of a Wall has a Lean past a corner toward east: the Wall stands north of it, and
    // nothing stands north of the Tile east of it.
    expect(leans(map, CORNER)).toEqual(['east']);
    // So has the Tile north of that end, south of which the Wall stands.
    expect(leans(map, at(4, 2))).toEqual(['east']);
    // Under the middle of the Wall, the Wall stands north of the Tile on either side as well.
    expect(leans(map, at(3, 3))).toEqual([]);
    // Past the end of the Wall no Piece stands on a side of the Tile.
    expect(leans(map, at(5, 3))).toEqual([]);
    // A Piece with Sight Open hides nothing, so it gives a Tile no Lean past a corner, and takes none from it.
    const low = withPiece(field(), at(4, 3), 'north', 'half_wall');
    expect(leans(low, CORNER)).toEqual([]);
    expect(leans(withPiece(map, at(5, 3), 'north', 'half_wall'), CORNER)).toEqual(['east']);
    // The rules allow no Lean out toward a Tile that holds a Tile object, or across an Edge piece of a Height.
    expect(leans(withObject(map, at(5, 3)), CORNER)).toEqual([]);
    expect(leans(withPiece(map, CORNER, 'east', 'half_wall'), CORNER)).toEqual([]);
    // The Tile object of the Tile beyond an Edge stands on that side of a Tile as its Edge piece does.
    expect(leans(withPiece(field(), at(4, 3), 'north', 'door'), CORNER)).toEqual(['east', 'west']);
  });
});

describe('TAI: Damage rate', () => {
  /**
   * One Shot type as a shooter makes it, each of whose Fires reads the Open Hit chance at its place in `opens`, the
   * first Fire the first place.
   */
  const plan = (shotType: ShotType): ShotPlan => ({
    time: shotTime(RULES, TEST_RIFLE, shotType),
    places: Float64Array.from({ length: RULES.shotTypes[shotType].fires }, (_, fire) => fire),
  });
  const opens = Uint16Array.of(450, 300, 200, 0);

  it('the worked example: 1.23 health per Time Unit by a Snap shot, and 2.33 by a Burst', () => {
    // A Snap shot with a Hit chance of 450, an effective weapon damage of 14, an Aim of 30 Ticks, and a recover of
    // 20: Round down to hundredths(0.45 × 14 × 10 / 51). A target that shows whole has a shown share of 1.
    expect(shotTime(RULES, TEST_RIFLE, 'snapShot')).toBe(30 + TICK + 20);
    expect(damageRateOf([plan('snapShot')], 14, opens, 0, 100)).toBe(123);
    // A Burst of three Fires with Hit chances of 450, 300, and 200, at a burst_interval of 3: Round down to
    // hundredths(0.95 × 14 × 10 / 57).
    expect(shotTime(RULES, TEST_RIFLE, 'burst')).toBe(30 + TICK + 2 * RULES.burstInterval + 20);
    expect(damageRateOf([plan('burst')], 14, opens, 0, 100)).toBe(233);
    // It is the greatest that a Shot type gives.
    expect(damageRateOf([plan('snapShot'), plan('burst')], 14, opens, 0, 100)).toBe(233);
    expect(damageRateOf([plan('burst'), plan('snapShot')], 14, opens, 0, 100)).toBe(233);
    // A shown share of 0.50 halves each Hit chance, Round down(450 × 0.50) = 225, before the sum: Round down to
    // hundredths(0.225 × 14 × 10 / 51); and a shown share of 0 leaves none.
    expect(damageRateOf([plan('snapShot')], 14, opens, 0, 50)).toBe(61);
    expect(damageRateOf([plan('burst')], 14, opens, 0, 0)).toBe(0);
  });

  it('time: aim × aim_half_time + 1 + (fires − 1) × burst_interval + recover', () => {
    for (const handling of [TEST_RIFLE, TEST_CARBINE]) {
      for (const shotType of handling.shotTypes) {
        const { aim, fires } = RULES.shotTypes[shotType];
        expect(shotTime(RULES, handling, shotType)).toBe(
          aim * handling.aimHalfTime + TICK + (fires - 1) * RULES.burstInterval + handling.recover,
        );
      }
    }
  });

  /** The Agent with the Test rifle, and the Enemy with the Test carbine and an effective weapon damage of 14. */
  const fight = (map: CombatMap, agent: TilePosition, enemy: TilePosition): Sim =>
    simOf(
      begunByHand(
        scene(
          map,
          [{ tile: agent }],
          [{ tile: enemy, setup: { weapon: TEST_CARBINE.weapon, effectiveWeaponDamage: 14 } }],
        ),
      ),
      CONTENT,
    );

  it('is the greatest that a Shot type of the Weapon handling gives, by the Estimated Hit chance of each of its Fires for a shot that nothing disturbs', () => {
    const sim = fight(field(16), at(1, 3), at(13, 5));
    const [agent, enemy] = [unitOf(sim, A1), unitOf(sim, E1)];
    for (const [shooter, target] of [
      [agent, enemy],
      [enemy, agent],
    ] as const) {
      for (const from of [UPRIGHT, KNEELING]) {
        for (const to of [UPRIGHT, KNEELING]) {
          const expected = rateOf(sim, shooter, shooter.at, from, target.at, to);
          expect(expected).toBeGreaterThan(0);
          // The Aim narrows the Spread Tick by Tick in a fight, and at once here, so the two may differ in the last
          // digit.
          expect(
            Math.abs(damageRate(sim, shooter, shooter.at, from, target.at, to) - expected),
          ).toBeLessThanOrEqual(1);
        }
      }
    }
    // A Kneeling shooter narrows its Spread faster.
    const rate = (from: number, to: number): number => damageRate(sim, agent, agent.at, from, enemy.at, to);
    expect(rate(KNEELING, UPRIGHT)).toBeGreaterThan(rate(UPRIGHT, UPRIGHT));
    // The effective weapon damage is that of the shooter.
    const twice = simOf(withValues(sim.from, A1, { weaponDamage: 2 * agent.c.weaponDamage }), CONTENT);
    const stronger = unitOf(twice, A1);
    expect(
      Math.abs(
        damageRate(twice, stronger, stronger.at, UPRIGHT, enemy.at, UPRIGHT) - 2 * rate(UPRIGHT, UPRIGHT),
      ),
    ).toBeLessThanOrEqual(1);
  });

  it('Estimated Hit chance: the Open Hit chance cut by the share of the body that the Cover table of the Tile of the target shows toward the shooter', () => {
    // A Kneeling Enemy with Sandbags on the Tile east of it, and the Agent, holding its position, 6 Tiles from it,
    // straight east or straight north: the Offence of the Tile the Agent stands on, as getTileScores gives it.
    const target = at(8, 6);
    const offenceFrom = (map: CombatMap, tile: TilePosition): number => {
      const placed = scene(map, [{ tile }], [{ tile: target, values: { kneeling: true } }]);
      const state = withStance(begunByHand(placed), 'holdPosition');
      return scoreAt(scoresOf(state, A1), tile).offence;
    };
    const sandbags = withObject(field(16), at(9, 6));
    const east = offenceFrom(sandbags, at(14, 6));
    const north = offenceFrom(sandbags, at(8, 0));
    // From the side the Sandbags face, they hide the lower part of the body; from the north they hide nothing.
    expect(east).toBeGreaterThan(0);
    expect(east).toBeLessThan(north);
    expect(offenceFrom(field(16), at(8, 0))).toBe(north);
    // In the open the body shows whole from either side, so the two are alike.
    expect(offenceFrom(field(16), at(14, 6))).toBe(north);
  });

  it('counts the body of no third Combatant, and is 0 where no Tile from which the shooter looks would have the target in sight', () => {
    // The second Agent stands between the first and the Enemy, and hides the Enemy from it.
    const state = begunByHand(started(field(), 2, 1));
    const sim = simOf(state, CONTENT);
    const [agent, enemy] = [unitOf(sim, A1), unitOf(sim, E1)];
    expect(lineOfFire(sim, agent, enemy).visible).toBe(false);
    const alone = simOf(begunByHand(started(field(), 1, 1)), CONTENT);
    expect(damageRate(sim, agent, agent.at, UPRIGHT, enemy.at, UPRIGHT)).toBe(
      damageRate(alone, unitOf(alone, A1), agent.at, UPRIGHT, enemy.at, UPRIGHT),
    );
    expect(damageRate(sim, agent, agent.at, UPRIGHT, enemy.at, UPRIGHT)).toBeGreaterThan(0);
    // Behind a line of Walls, away from its Doorway, the shooter sees nothing of the target.
    const hidden = fight(walled(6), at(1, 4), at(10, 4));
    const [from, to] = [unitOf(hidden, A1), unitOf(hidden, E1)];
    for (const body of [UPRIGHT, KNEELING, ...DIRECTIONS.map(leaning)]) {
      expect(damageRate(hidden, from, from.at, body, to.at, UPRIGHT)).toBe(0);
      expect(damageRate(hidden, to, to.at, body, from.at, KNEELING)).toBe(0);
    }
  });
});

/**
 * The Agent stands in the open at (2,3), with an Enemy in view 8 Tiles east of it whose Weapon does twice the damage,
 * and for which the Tactical AI does not decide. A Half-wall stands on the east side of the Tile 2 Tiles north of
 * the Agent.
 */
const HALF_WALL = at(2, 1);
const inTheOpen = (): TacticalCombatState =>
  applied(
    begun(
      scene(
        withPiece(field(), HALF_WALL, 'east', 'half_wall'),
        [{ tile: at(2, 3) }],
        [{ tile: at(10, 3), setup: { effectiveWeaponDamage: 20 } }],
      ),
    ),
    ENEMIES_BY_HAND,
  );

/**
 * Exposure by its formula, in hundredths, of a Combatant on the Tile it stands on, with the body it has: the sum, over
 * each opponent, of its Damage rate against the Combatant / (1 + others seen), evaluated exactly and rounded down once.
 */
function exposureOf(sim: Sim, unit: Unit): number {
  const able = sim.units.filter((other) => other.able && other !== unit);
  const others = able.filter((other) => other.c.side === unit.c.side);
  let over = 0n;
  let under = 1n;
  for (const foe of able.filter((other) => other.c.side !== unit.c.side)) {
    const shared = BigInt(
      1 + others.filter((other) => hasSight(sim.ground, foe.at, other.at, foe.sightRange)).length,
    );
    const rate = BigInt(damageRate(sim, foe, foe.at, bodyOf(foe), unit.at, bodyOf(unit)));
    over = over * shared + rate * under;
    under *= shared;
  }
  return Number(over / under);
}

describe('TAI: Tile score', () => {
  it('is Offence − Caution × Exposure − Travel + Pull − Spacing + Shelter, rounded down once, for each Candidate Tile', () => {
    for (const state of [inTheOpen(), after(begun(started(field(), 3, 3)), 40 * TICK)]) {
      for (const { id } of state.combatants) {
        const scores = scoresOf(state, id);
        // A Combatant that keeps its Tile weighs only the Tile it stands on.
        expect(scores.tiles.length).toBeGreaterThan(scores.bound === 'keepsTile' ? 0 : 1);
        // Tactical AI in the Session API: every other Tile in reach is returned apart from the Candidate Tiles, scored
        // the same way, so one that keeps its Tile still shows what it would find around it.
        const weighed = new Set(scores.tiles.map((tile) => `${tile.tile.x},${tile.tile.y}`));
        expect(scores.others.some((tile) => weighed.has(`${tile.tile.x},${tile.tile.y}`))).toBe(false);
        if (scores.bound === 'keepsTile') {
          expect(scores.others.length).toBeGreaterThan(0);
        }
        // Where the whole Combat map is asked for, the Candidate Tiles are the same, and no Tile is left out.
        const whole = tileScores(CONTENT, state, id, true) as TileScores;
        expect(whole.tiles).toEqual(scores.tiles);
        expect(whole.chosen).toEqual(scores.chosen);
        expect(whole.others.length).toBeGreaterThanOrEqual(scores.others.length);
        for (const tile of [...scores.tiles, ...scores.others]) {
          const hundredths = 100 * (tile.offence - tile.travel + tile.pull - tile.spacing + tile.shelter);
          if (tile.score !== Math.floor((hundredths - scores.caution * tile.exposure) / 100)) {
            throw new Error(
              `The Tile score of ${id} at ${tile.tile.x},${tile.tile.y} is not that of its terms.`,
            );
          }
        }
      }
    }
  });

  it('Offence and Exposure: the Damage rate of the Combatant with the body of the Tile, and that of each opponent against it', () => {
    const state = inTheOpen();
    const scores = scoresOf(state, A1);
    const sim = simOf(state, CONTENT);
    const [agent, enemy] = [unitOf(sim, A1), unitOf(sim, E1)];
    const index = (tile: TilePosition): number => tileIndex(sim.ground, tile);
    /** What the Agent deals from a Tile, Kneeling, to the Enemy on the Tile on which it stands and with the body it has. */
    const dealt = (tile: TilePosition): number =>
      damageRate(sim, agent, index(tile), KNEELING, enemy.at, bodyOf(enemy));
    /** What the Enemy so deals to the Agent on a Tile with a body. */
    const taken = (tile: TilePosition, body: number): number =>
      damageRate(sim, enemy, enemy.at, bodyOf(enemy), index(tile), body);
    // The Tile it stands on comes first, and it costs no Travel. Each Tile is weighed with its body: here Kneeling.
    expect(scores.tiles[0]).toMatchObject({
      tile: at(2, 3),
      kneeling: true,
      lean: null,
      offence: dealt(at(2, 3)),
      exposure: taken(at(2, 3), KNEELING),
      travel: 0,
      pull: 0,
      spacing: 0,
    });
    expect(scores.tiles[0]!.offence).toBeGreaterThan(0);
    // Behind the Half-wall the Enemy sees less of it.
    const behind = scoreAt(scores, HALF_WALL);
    expect(behind).toMatchObject({
      kneeling: true,
      lean: null,
      offence: dealt(HALF_WALL),
      exposure: taken(HALF_WALL, KNEELING),
    });
    expect(behind.exposure).toBeLessThan(scores.tiles[0]!.exposure);
    // Travel: travel_weight × the time, and route_exposure_weight × Caution × the Exposure of each Step for its time,
    // where the Combatant is not Kneeling and has no Lean. The Path is 2 straight Steps, of which the second ends
    // behind the Half-wall, and the time is that of the Path and of the Raise.
    const stepTime = RULES.standardStep.stepTime;
    const underFire = (taken(at(2, 2), UPRIGHT) + taken(HALF_WALL, UPRIGHT)) * stepTime;
    const travelOf = (time: number): number =>
      Math.floor(
        (AI.travelWeight * time * 10_000 + AI.routeExposureWeight * scores.caution * underFire) /
          (10_000 * TIME_UNIT),
      );
    expect(taken(HALF_WALL, UPRIGHT)).toBeGreaterThan(taken(HALF_WALL, KNEELING));
    expect(behind.travel).toBe(travelOf(2 * stepTime + TEST_RIFLE.raise));
    // The time is longer by the Lower of a raised weapon, by stand_up_time for a Kneeling Combatant, and by lean_time
    // for one that has a Lean.
    const settled = scoresOf(withValues(state, A1, { ...READY, lean: 'south' }), A1);
    expect(scoreAt(settled, HALF_WALL).travel).toBe(
      travelOf(2 * stepTime + TEST_RIFLE.raise + TEST_RIFLE.lower + RULES.standUpTime + RULES.leanTime),
    );
  });

  it('Exposure: an opponent that has several of the side in view counts for each by its share', () => {
    // Two Agents stand in view of one Enemy, neither in the way of the other, and the Tactical AI decides for none of
    // them.
    const state = begunByHand(
      scene(field(), [{ tile: at(0, 0) }, { tile: at(0, 1) }], [{ tile: at(10, 0) }]),
    );
    const alone = begunByHand(scene(field(), [{ tile: at(0, 0) }], [{ tile: at(10, 0) }]));
    expect(scoresOf(state, A1).tiles[0]!.exposure).toBe(
      Math.floor(scoresOf(alone, A1).tiles[0]!.exposure / 2),
    );
  });

  it('Exposure: max(Damage rate, foresight_weight × Damage rate a few Tiles on), from foresight_distance Tiles along the line, or from where a Step cannot pass', () => {
    // The Agent kneels 9 Tiles west of the Enemy, which stands in the open. A few Tiles on, the Enemy stands
    // foresight_distance = 3 Tiles nearer, on the line between them, upright and with no Lean.
    const [AGENT, ENEMY, ON] = [at(3, 3), at(12, 3), at(9, 3)];
    const exposureWith = (map: CombatMap, foresightWeight: number) => {
      const placed = scene(map, [{ tile: AGENT, values: READY }], [{ tile: ENEMY }]);
      const { state, content } = byHandWith(placed, { foresightDistance: 3, foresightWeight });
      const sim = simOf(state, content);
      const index = (tile: TilePosition): number => tileIndex(sim.ground, tile);
      const rate = (from: TilePosition): number =>
        damageRate(sim, unitOf(sim, E1), index(from), UPRIGHT, index(AGENT), KNEELING);
      const exposure = (exposures(content, state) as readonly CombatantExposure[]).find(
        (item) => item.combatant === A1,
      )!.exposure;
      return { exposure, rate };
    };
    const open = field(16);
    const { exposure, rate } = exposureWith(open, 50);
    // Nearer, it deals more.
    expect(rate(ON)).toBeGreaterThan(rate(ENEMY));
    // The Enemy sees no other of the side, so it counts whole: Round down to hundredths(max(rate, 0.5 × rate on)).
    expect(exposure).toBe(Math.floor(Math.max(100 * rate(ENEMY), 50 * rate(ON)) / 100));
    expect(exposureWith(open, 100).exposure).toBe(Math.max(rate(ENEMY), rate(ON)));
    // With no foresight_weight only the Damage rate from where it stands counts.
    expect(exposureWith(open, 0).exposure).toBe(rate(ENEMY));
    // A long Wall on the west side of the column 2 Tiles west of the Enemy, with a Doorway at its north end, hides the
    // Agent from it, and no Step crosses it on the line: the line stops on the last Tile before the Wall, from which
    // the Agent is hidden too, though the Enemy would deal to it from 3 Tiles on.
    let walled = field(16);
    for (let y = 0; y < walled.height; y += 1) {
      walled = withPiece(walled, at(ENEMY.x - 2, y), 'west', y === 0 ? 'doorway' : 'wall');
    }
    const stopped = exposureWith(walled, 100);
    expect(stopped.rate(ENEMY)).toBe(0);
    expect(stopped.rate(at(ENEMY.x - 2, ENEMY.y))).toBe(0);
    expect(stopped.rate(ON)).toBeGreaterThan(0);
    expect(stopped.exposure).toBe(0);
  });

  it('Candidate Tiles: the Tile it stands on, and each other Tile to which a Path of at most reach_time leads', () => {
    const content = {
      ...CONTENT,
      ai: { ...AI, reachTime: RULES.standardStep.stepTime },
    };
    const state = begun(startedWith(field(), combatants(1), combatants(1), SEED, content));
    const tiles = scoresOf(state, A1).tiles.map((item) => item.tile);
    // A diagonal Step lasts longer than step_time.
    expect(tiles[0]).toEqual(at(0, 0));
    expect(tiles).toHaveLength(3);
    expect(tiles).toEqual(expect.arrayContaining([at(1, 0), at(0, 1)]));
  });

  it('Candidate Tiles: the most_candidate_tiles of the greatest Rough score, and the Tile that the Go to names', () => {
    // The Agent stands at (0,0), and a Half-wall on the east side of (5,3) shelters that Tile against the Enemy. One of
    // the others of its side stands at (1,0), so that the Tiles beside it lose Spacing.
    const weights = { pullWeight: 2, travelWeight: 1, shelterBonus: 100, spacingPenalty: 40 };
    const placed = scene(
      withPiece(field(), at(5, 3), 'east', 'half_wall'),
      [{ tile: at(0, 0) }, { tile: at(1, 0) }],
      [{ tile: at(10, 3) }],
    );
    const weighedWith = (
      mostCandidateTiles: number,
      going: TilePosition | null = null,
    ): { readonly scores: TileScores; readonly roughOf: (tile: TileScore) => number } => {
      const content: TacticalContent = { ...UNBOUND, ai: { ...UNBOUND.ai, ...weights, mostCandidateTiles } };
      const begunWith = applied(begun({ ...placed, ai: content.ai }, content), ENEMIES_BY_HAND, content);
      const state = going === null ? begunWith : ordered(begunWith, A1, goTo(going));
      return {
        scores: scoresOf(state, A1, content),
        // Rough score = Round down to hundredths(Pull − travel_weight × time of the Path / 10 − Spacing + Shelter).
        roughOf: ({ tile, pull, spacing, shelter }) =>
          pull +
          Math.floor(
            (-weights.travelWeight *
              (tacticalPath(content, state, A1, tile, 'standard') as TacticalPath).time) /
              10,
          ) -
          spacing +
          shelter,
      };
    };
    const all = weighedWith(100_000);
    const ranked = all.scores.tiles.slice(1).sort((a, b) => all.roughOf(b) - all.roughOf(a));
    const few = weighedWith(4);
    expect(few.scores.tiles).toHaveLength(5);
    expect(few.scores.tiles[0]?.tile).toEqual(at(0, 0));
    expect(isCandidate(few.scores, at(5, 3))).toBe(true);
    expect(
      few.scores.tiles
        .slice(1)
        .map(few.roughOf)
        .sort((a, b) => b - a),
    ).toEqual(ranked.slice(0, 4).map(all.roughOf));
    // The Tile that its Go to names is one besides, however low its Rough score is.
    const behind = (ranked[ranked.length - 1] as TileScore).tile;
    expect(isCandidate(few.scores, behind)).toBe(false);
    expect(isCandidate(weighedWith(4, behind).scores, behind)).toBe(true);
    expect(weighedWith(4, behind).scores.tiles).toHaveLength(6);
  });

  const besideEachOther = (): TacticalCombatState =>
    scene(field(), [{ tile: at(0, 0) }, { tile: at(0, 1) }], [{ tile: at(10, 0) }]);

  it('Spacing: with a spacing_distance of 1, spacing_penalty for each of the others of its side that stands around the Tile or goes there', () => {
    // The second Agent stands at (0,1), beside the first and not between it and the Enemy.
    const state = begun(besideEachOther());
    const scores = scoresOf(state, A1);
    expect(scoreAt(scores, at(0, 0)).spacing).toBe(AI.spacingPenalty);
    expect(scoreAt(scores, at(1, 2)).spacing).toBe(AI.spacingPenalty);
    expect(scoreAt(scores, at(0, 3)).spacing).toBe(0);
    // No Tile on which another Combatant stands is a Candidate Tile.
    expect(isCandidate(scores, at(0, 1))).toBe(false);
    // The Tiles around the Tile that its Go to names count as well, and that Tile is no Candidate Tile.
    const going = scoresOf(ordered(state, A2, goTo(at(5, 5))), A1);
    expect(scoreAt(going, at(4, 4)).spacing).toBe(AI.spacingPenalty);
    expect(scoreAt(going, at(0, 0)).spacing).toBe(AI.spacingPenalty);
    expect(isCandidate(going, at(5, 5))).toBe(false);
  });

  it('Spacing: each of the others of its side takes the more the nearer it is, out to spacing_distance', () => {
    // The second Agent stands at (0,1), beside the first and not between it and the Enemy.
    const begin = begun(besideEachOther());
    // A state holds the values of the fight.
    const state = { ...begin, ai: { ...begin.ai, spacingPenalty: 30, spacingDistance: 4 } };
    const scores = scoresOf(state, A1);
    expect(scoreAt(scores, at(0, 0)).spacing).toBe(30);
    // At a distance of 2 it takes 0.3 × (1 − 1 / 4), rounded down, and at one of 4 it takes 0.3 × (1 − 3 / 4).
    expect(scoreAt(scores, at(0, 3)).spacing).toBe(22);
    expect(scoreAt(scores, at(0, 5)).spacing).toBe(7);
    expect(scoreAt(scores, at(0, 6)).spacing).toBe(0);
    // The distance to the Tile that its Go to names counts when that is less.
    const going = scoresOf(ordered(state, A2, goTo(at(5, 5))), A1);
    expect(scoreAt(going, at(4, 4)).spacing).toBe(30);
    expect(scoreAt(going, at(0, 3)).spacing).toBe(22);
  });

  it('Shelter: shelter_bonus × the share of the opponents that count against which the Tile shelters the Combatant', () => {
    const state = inTheOpen();
    const scores = scoresOf({ ...state, ai: { ...state.ai, shelterBonus: 50 } }, A1);
    // The Half-wall beside the Tile shelters it against its only opponent, and no Piece stands beside the Tile it
    // stands on.
    expect(scoreAt(scores, HALF_WALL).shelter).toBe(50);
    expect(scores.tiles[0]!.shelter).toBe(0);
    const without = scoresOf(state, A1);
    expect(scoreAt(scores, HALF_WALL).score - scoreAt(without, HALF_WALL).score).toBe(50);
  });

  it('Pull: Advance draws toward the Tiles from which it would see an opponent within the range of its Weapon handling', () => {
    // The Enemy stands at (10,0), and the range of the Test carbine is 3 Tiles, so the nearest such Tile of the row
    // is (7,0). No side is in Bounding overwatch, so the Agent weighs every Tile it reaches.
    const state = begun(
      startedWith(field(), combatants(1, { weapon: TEST_CARBINE.weapon }), combatants(1), SEED, UNBOUND),
    );
    const scores = scoresOf(state, A1);
    expect(scores.bound).toBeNull();
    const wayLeft = (x: number): number =>
      Math.max(0, 10 - TEST_CARBINE.range - x) * RULES.standardStep.stepTime;
    for (const x of [0, 1, 4, 7, 9]) {
      expect(scoreAt(scores, at(x, 0)).pull).toBe(
        Math.floor((AI.pullWeight * (wayLeft(0) - wayLeft(x))) / TIME_UNIT),
      );
    }
  });

  it('Pull: Fall back draws toward the Starting area of its side, and weighs only Tiles that take it there', () => {
    const map = field();
    const out = withStance(begun(scene(map, [{ tile: at(5, 0) }], [{ tile: at(10, 0) }])), 'fallBack');
    const scores = scoresOf(out, A1);
    const pullOf = (steps: number): number =>
      Math.floor((AI.pullWeight * steps * RULES.standardStep.stepTime) / TIME_UNIT);
    expect(scoreAt(scores, at(4, 0)).pull).toBe(pullOf(1));
    expect(scoreAt(scores, at(1, 0)).pull).toBe(pullOf(4));
    // Neither the Tile it stands on nor a Tile further from the Starting area is weighed.
    expect(scores.tiles.every((item) => item.pull > 0)).toBe(true);
    expect([isCandidate(scores, at(5, 0)), isCandidate(scores, at(6, 0))]).toEqual([false, false]);
    // Once it stands on its Starting area, it weighs only Tiles of it.
    const home = withStance(begun(scene(map, [{ tile: at(1, 1) }], [{ tile: at(10, 0) }])), 'fallBack');
    const tiles = scoresOf(home, A1).tiles.map((item) => item.tile);
    expect(tiles[0]).toEqual(at(1, 1));
    expect(tiles.every((tile) => startingAreaAt(layout(map), tile) === 'agents')).toBe(true);
    expect(tiles).toHaveLength(8);
  });

  it('Pull: the way left is a Concealed way, in which each Step counts (1 + seen_step_weight × the opponents that would see the Tile it goes to) times', () => {
    // Two Enemies see every Tile of the open field, so with a seen_step_weight of 2 each Step counts 5 times its time.
    const out = withStance(
      begun(scene(field(), [{ tile: at(5, 0) }], [{ tile: at(10, 0) }, { tile: at(10, 2) }])),
      'fallBack',
    );
    const pullOf = (state: TacticalCombatState, x: number): number =>
      scoreAt(scoresOf(state, A1), at(x, 0)).pull;
    const seen = { ...out, ai: { ...out.ai, seenStepWeight: 200 } };
    const step = Math.floor((AI.pullWeight * RULES.standardStep.stepTime) / TIME_UNIT);
    expect(pullOf(out, 4)).toBe(step);
    expect(pullOf(seen, 4)).toBe(Math.floor((AI.pullWeight * 5 * RULES.standardStep.stepTime) / TIME_UNIT));
    expect(pullOf(seen, 2)).toBe(
      Math.floor((AI.pullWeight * 3 * 5 * RULES.standardStep.stepTime) / TIME_UNIT),
    );
  });

  it('Hold position: weighs only Tiles within hold_radius of the Tile on which it came to have the Stance', () => {
    const map = field();
    const state = withStance(begun(scene(map, [{ tile: at(5, 4) }], [{ tile: at(10, 0) }])), 'holdPosition');
    const scores = scoresOf(state, A1);
    expect(scores.tiles).toHaveLength(
      allTiles(map).filter((tile) => tileDistance(tile, at(5, 4)) <= AI.holdRadius).length,
    );
    expect(scores.tiles.every((item) => tileDistance(item.tile, at(5, 4)) <= AI.holdRadius)).toBe(true);
    // Hold position has no Pull.
    expect(scores.tiles.every((item) => item.pull === 0)).toBe(true);
  });

  it('Hold position: weighs no Tile to which the Path opens a Door, unless it stands on a Burning Tile', () => {
    // A line of Walls on the east side of column 5, with a Doorway or a Door beside the Agent in row 4.
    const holding = (gap: string): TacticalCombatState => {
      let map = field();
      for (let y = 0; y < map.height; y += 1) {
        map = withPiece(map, at(5, y), 'east', y === 4 ? gap : 'wall');
      }
      return withStance(begun(scene(map, [{ tile: at(5, 4) }], [{ tile: at(10, 0) }])), 'holdPosition');
    };
    const tilesOf = (state: TacticalCombatState): TilePosition[] =>
      scoresOf(state, A1).tiles.map((item) => item.tile);
    const through = tilesOf(holding('doorway'));
    expect(through.some((tile) => tile.x > 5)).toBe(true);
    const shut = holding('door');
    expect(tilesOf(shut)).toEqual(through.filter((tile) => tile.x <= 5));
    // A Path through an Open Door opens none.
    expect(tilesOf({ ...shut, openDoors: [edgeOf(at(5, 4), 'east')] })).toEqual(through);
    const burning = { tile: at(5, 4), since: 0, until: 1000 };
    expect(tilesOf({ ...shut, burning: [burning] }).some((tile) => tile.x > 5)).toBe(true);
  });

  it('Fall back: where no Path takes it nearer, it weighs every Tile it reaches, and not its own beside one of its side', () => {
    // A line of Walls on the east side of column 3 with a Doorway in row 1, before which the other Agent stands.
    const map = walled();
    const back = withStance(
      begun(scene(map, [{ tile: at(5, 1) }, { tile: at(4, 1) }], [{ tile: at(10, 0) }])),
      'fallBack',
    );
    const tiles = scoresOf(back, A1).tiles.map((item) => item.tile);
    const taken = [at(5, 1), at(4, 1), at(10, 0)];
    const reached = allTiles(map).filter((tile) => tile.x > 3 && !taken.some((one) => sameTile(one, tile)));
    expect(tiles).toHaveLength(reached.length);
    expect(tiles.every((tile) => reached.some((one) => sameTile(one, tile)))).toBe(true);
    // Once the other has gone on, it weighs only Tiles that take it nearer to the Starting area again.
    const gone = scoresOf(standing(back, A2, at(0, 0)), A1);
    expect(gone.tiles.every((item) => item.pull > 0)).toBe(true);
  });

  it('Candidate Tiles: the others of a Fire team weigh only Tiles within team_radius of their Team leader, or all of them where none is left', () => {
    // Three Agents in Fire teams of at most 4: the first and the third make the first Fire team, whose Team leader is
    // the first. No side is in Bounding overwatch, so all three are Advancing.
    const placed = scene(
      field(),
      [{ tile: at(2, 2) }, { tile: at(0, 7) }, { tile: at(6, 5) }],
      [{ tile: at(11, 0) }],
    );
    const third = 'agents-3';
    const tilesOf = (
      fight: { readonly state: TacticalCombatState; readonly content: TacticalContent },
      id: string,
      leaderGoesTo: TilePosition | null = null,
    ): TilePosition[] => {
      const state = leaderGoesTo === null ? fight.state : ordered(fight.state, A1, goTo(leaderGoesTo));
      return scoresOf(state, id, fight.content).tiles.map((item) => item.tile);
    };
    const values = { boundingOverwatchDistance: 0, fireTeamSize: 4 };
    const wide = byHandWith(placed, values);
    const narrow = byHandWith(placed, { ...values, teamRadius: 3 });
    // The Tile it stands on, and those within team_radius of the Tile on which its Team leader stands: at most 45.
    const near = (around: TilePosition) => (tile: TilePosition) =>
      sameTile(tile, at(6, 5)) || tileDistance(tile, around) <= narrow.content.ai.teamRadius;
    const kept = tilesOf(narrow, third);
    expect(kept).toEqual(tilesOf(wide, third).filter(near(at(2, 2))));
    expect(kept.length - 1).toBeGreaterThan(0);
    expect(kept.length - 1).toBeLessThanOrEqual(45);
    // Or of the Tile that the Go to of its Team leader names.
    expect(tilesOf(narrow, third, at(4, 6))).toEqual(tilesOf(wide, third, at(4, 6)).filter(near(at(4, 6))));
    // The Team leader weighs every Tile.
    expect(tilesOf(narrow, A1)).toEqual(tilesOf(wide, A1));
    // With a reach_time of 2 Steps no Tile within a team_radius of 2 of the Team leader is left, so it weighs them all.
    const short = { ...values, reachTime: 2 * RULES.standardStep.stepTime };
    const all = tilesOf(byHandWith(placed, short), third);
    expect(all.length).toBeGreaterThan(1);
    expect(tilesOf(byHandWith(placed, { ...short, teamRadius: 2 }), third)).toEqual(all);
  });

  it('is had by a Combatant Able to fight in the fight', () => {
    const state = begun(started(field(), 1, 2));
    expect(reasonOf(tileScores(CONTENT, started(field(), 1, 1), A1))).toBe('not_in_the_fight');
    expect(reasonOf(tileScores(CONTENT, state, 'agents-9'))).toBe('unknown_combatant');
    expect(reasonOf(tileScores(CONTENT, withValues(state, E2, { healthHundredths: 0 }), E2))).toBe(
      'not_able_to_fight',
    );
  });
});

/**
 * The Agent kneels in the open at (1,3) with its weapon raised, and the Enemy stands in view of it `distance` Tiles
 * east of it. The Tactical AI decides for neither, and the Agent holds its position within a hold_radius of 0, so
 * that a decision has it keep the Tile it stands on.
 */
function keeping(
  distance: number,
  handling: WeaponHandling = TEST_RIFLE,
  agents: readonly TilePosition[] = [],
): { readonly state: TacticalCombatState; readonly content: TacticalContent } {
  const placed = scene(
    field(32),
    [at(1, 3), ...agents].map((tile) => ({ tile, values: { ...READY, handling } })),
    [{ tile: at(1 + distance, 3) }],
  );
  const { state, content } = byHandWith(placed, { holdRadius: 0 });
  return {
    state: applied(state, { kind: 'setStance', side: 'agents', stance: 'holdPosition' }, content),
    content,
  };
}

/**
 * The shot value of each Shot type the Weapon handling of a Combatant offers against a target, without the effective
 * weapon damage and with no own side chance: the sum of the Hit chance of each of its Fires, were its Aim to start
 * now, divided by the time of the Shot type.
 */
function shotValues(state: TacticalCombatState, id: string, target: string): [ShotType, number][] {
  const sim = simOf(state, CONTENT);
  const [unit, foe] = [unitOf(sim, id), unitOf(sim, target)];
  const seen = lineOfFire(sim, unit, foe);
  const { handling, kneeling, tile } = unit.c;
  return handling.shotTypes.map((shotType) => {
    const spreads = fireSpreads(RULES, handling, shotType, {
      ...PLAIN_SHOT,
      accuracy: unit.factors.shootingAccuracy,
      kneeling,
      settled: null,
      lastStep: null,
      unseenAttacker: !inFrontOf(sim, foe, tile),
    });
    const hits = spreads.reduce((sum, spread) => sum + hitChanceOf(seen, spread), 0);
    return [shotType, hits / shotTime(RULES, handling, shotType)];
  });
}

/** The Shot type with the greatest shot value, the first of several. */
const bestOf = (values: readonly [ShotType, number][]): ShotType =>
  values.reduce((best, value) => (value[1] > best[1] ? value : best))[0];

describe('TAI: Tactical order of a decision', () => {
  it('a Combatant in the open with an opponent in view goes to the Half-wall two Tiles away', () => {
    const state = inTheOpen();
    const scores = scoresOf(state, A1);
    // Behind the Half-wall the Tile score is greater by at least commitment_margin, so it takes that Tile.
    expect(scoreAt(scores, HALF_WALL).score - scores.tiles[0]!.score).toBeGreaterThanOrEqual(
      AI.commitmentMargin,
    );
    expect(scores.chosen).toEqual(HALF_WALL);
    // It is Bounding, so its Go to names the Sprint step.
    expect(combatant(state, A1).task).toBe('bounding');
    expect(combatant(after(state, TICK), A1).order).toEqual({
      kind: 'goTo',
      tile: HALF_WALL,
      stepType: 'sprint',
      by: 'ai',
      given: 0,
      fired: false,
    });
    // Once its Go to ends there, a decision falls due at once and keeps the Tile: it kneels behind the Half-wall.
    const arrived = 2 * RULES.sprintStep.stepTime;
    const there = after(state, arrived + 2 * TICK, MISSES);
    expect(combatant(there, A1)).toMatchObject({
      tile: HALF_WALL,
      order: { kind: 'face', kneeling: true, by: 'ai' },
      ai: { decided: arrived },
    });
    // Its next decision keeps the Tile too, so it stays there.
    expect(scoresOf(there, A1).chosen).toEqual(HALF_WALL);
    const later = after(there, 20 * RULES.standardStep.stepTime, MISSES);
    expect(combatant(later, A1)).toMatchObject({ tile: HALF_WALL, kneeling: true });
    expect(combatant(later, A1).ai.decided).toBeGreaterThanOrEqual(AI.rethinkTime);
  });

  it('getExposures gives each Combatant Able to fight its Exposure on the Tile it stands on, with the body it has', () => {
    const placed = startedWith(gameMapOfPieces(), combatants(3), combatants(3));
    // Outside the fight no Combatant has one.
    expect(exposures(CONTENT, placed)).toEqual([]);
    const state = after(begun(placed), 6 * TIME_UNIT, MISSES);
    const given = exposures(CONTENT, state) as readonly CombatantExposure[];
    const able = state.combatants.filter((item) => item.condition === 'ableToFight');
    expect(given.map((item) => item.combatant)).toEqual(able.map((item) => item.id));
    const sim = simOf(state, CONTENT);
    for (const { combatant: id, exposure } of given) {
      expect(exposure).toBe(exposureOf(sim, unitOf(sim, id)));
    }
    // A Combatant in view of an opponent in the open has one: on its knees less than on its feet.
    const open = begunByHand(started(field(), 1, 1));
    const [standingUp, onItsKnees] = [open, withValues(open, A1, { kneeling: true })].map(
      (fight) => (exposures(CONTENT, fight) as readonly CombatantExposure[])[0]!,
    ) as [CombatantExposure, CombatantExposure];
    expect(standingUp.combatant).toBe(A1);
    expect(onItsKnees.exposure).toBeGreaterThan(0);
    expect(onItsKnees.exposure).toBeLessThan(standingUp.exposure);
    // The Tile it stands on is weighed Kneeling, so its Exposure there is that of the Kneeling Combatant.
    expect(scoresOf(open, A1).tiles[0]!.exposure).toBe(onItsKnees.exposure);
  });

  it('what getTileScores shows is what the Tactical AI decides with', () => {
    const state = begun(startedWith(gameMapOfPieces(), combatants(3), combatants(3)));
    for (const { id, tile } of state.combatants) {
      // Only this Combatant makes a decision in the first Tick, so it decides on the state as Begin left it, and
      // counts no Tactical order that a decision made before its own gave.
      const alone = {
        ...state,
        combatants: state.combatants.map((item) =>
          item.id === id ? item : { ...item, ai: { decided: 0, decideAt: null, reactAt: null } },
        ),
      };
      const { chosen } = scoresOf(alone, id);
      const order = combatant(after(alone, TICK), id).order;
      if (sameTile(chosen, tile)) {
        // It keeps its Tile, and shoots or turns from where it stands.
        expect(order?.kind).not.toBe('goTo');
      } else {
        expect(order).toMatchObject({ kind: 'goTo', tile: chosen, by: 'ai' });
      }
    }
  });

  it('keeps its Tile unless another has a Tile score greater by at least commitment_margin', () => {
    // In the open a Tile nearer the Enemy scores more than the one the Agent stands on: it stays while that lead is
    // less than commitment_margin, and goes once it is not.
    const state = applied(begun(started(field(), 1, 1)), ENEMIES_BY_HAND);
    const scores = scoresOf(state, A1);
    const lead = Math.max(...scores.tiles.map((item) => item.score)) - scores.tiles[0]!.score;
    expect(lead).toBeGreaterThan(0);
    const chosenWith = (commitmentMargin: number): TilePosition =>
      scoresOf({ ...state, ai: { ...state.ai, commitmentMargin } }, A1).chosen;
    expect(chosenWith(lead + 1)).toEqual(at(0, 0));
    expect(chosenWith(lead)).not.toEqual(at(0, 0));
    // With no commitment_margin it takes a Tile with the greatest Tile score, the first of them in their order.
    const content = { ...CONTENT, ai: { ...AI, commitmentMargin: 0, spacingPenalty: 9000 } };
    const crowded = begun(startedWith(field(), combatants(2), combatants(1), SEED, content));
    const moved = tileScores(content, crowded, A1) as TileScores;
    const top = Math.max(...moved.tiles.map((item) => item.score));
    expect(moved.chosen).toEqual(moved.tiles.find((item) => item.score === top)!.tile);
    expect(moved.chosen).not.toEqual(at(0, 0));
  });

  it('the Tile it stands on, with another body: a Face that names the body of the Tile, toward the opponent it deals most to', () => {
    // In the open the Tile is weighed Kneeling, so a Combatant on its feet is told to kneel, and one that kneels to
    // shoot.
    const { state, content } = keeping(9);
    const onItsFeet = withValues(state, A1, { kneeling: false });
    expect(decisionOf(onItsFeet, A1, content)).toEqual({
      order: { kind: 'face', facing: 'east', kneeling: true, lean: null },
      keepsTile: true,
    });
    expect(decisionOf(state, A1, content).order).toMatchObject({ kind: 'shoot', target: E1 });
    // The Facing is the one nearest to the direction to the Tile of the opponent.
    const south = withValues(onItsFeet, E1, { tile: at(3, 7) });
    expect(decisionOf(south, A1, content).order).toEqual({
      kind: 'face',
      facing: 'southEast',
      kneeling: true,
      lean: null,
    });
    // Where only a Lean past a corner lets it shoot, it is told to lean out: the Agent stands south of the east end
    // of a Wall, and the Enemy north of the Wall.
    const corner = byHandWith(scene(cornered(), [{ tile: CORNER, values: READY }], [{ tile: at(5, 0) }]), {
      holdRadius: 0,
    });
    const held = applied(
      corner.state,
      { kind: 'setStance', combatant: A1, stance: 'holdPosition' },
      corner.content,
    );
    expect(decisionOf(held, A1, corner.content)).toEqual({
      order: { kind: 'face', facing: 'north', kneeling: true, lean: 'east' },
      keepsTile: true,
    });
    // Once it has that body, it shoots.
    const leant = withValues(held, A1, { lean: 'east', facing: 'north' });
    expect(decisionOf(leant, A1, corner.content).order).toMatchObject({ kind: 'shoot', target: E1 });
  });

  it('the Tile it stands on, with a target: the Shoot with the greatest shot value among the Shot types its Weapon handling offers', () => {
    // A Weapon handling as that of the Test rifle, which offers no Burst.
    const single: WeaponHandling = { ...TEST_RIFLE, shotTypes: ['hipShot', 'snapShot', 'aimedShot'] };
    // Near, a shot from the hip hits often enough, and the further the target, the longer an Aim is worth its time.
    const chosen = [3, 6, 20].map((distance) => {
      const { state, content } = keeping(distance, single);
      const order = decisionOf(state, A1, content).order;
      expect(order).toEqual({ kind: 'shoot', target: E1, shotType: bestOf(shotValues(state, A1, E1)) });
      return order?.kind === 'shoot' ? order.shotType : null;
    });
    expect(chosen).toEqual(['hipShot', 'snapShot', 'aimedShot']);
    // The three Fires of a Burst take little more time than one, so the Test rifle fires a Burst.
    const { state, content } = keeping(9);
    expect(bestOf(shotValues(state, A1, E1))).toBe('burst');
    expect(decisionOf(state, A1, content).order).toEqual({ kind: 'shoot', target: E1, shotType: 'burst' });
    // The hit chance is that of the shot as things stand: against a target that does not see it, its Spread is less.
    const unseen = withValues(state, E1, { facing: 'east' });
    const [seenValue, unseenValue] = [state, unseen].map(
      (fight) => shotValues(fight, A1, E1).find(([shotType]) => shotType === 'burst')![1],
    ) as [number, number];
    expect(unseenValue).toBeGreaterThan(seenValue);
  });

  it('the Tile it stands on, with a target: friendly_fire_weight × the chance to hit one of the others of its side is taken off', () => {
    // The second Agent kneels beside the line from the first to the Enemy, 5 Tiles ahead: a wide shot may hit it.
    const { state, content } = keeping(9, TEST_RIFLE, [at(6, 2)]);
    const order = (weight: number): unknown =>
      decisionOf({ ...state, ai: { ...state.ai, friendlyFireWeight: weight } }, A1, {
        ...content,
        ai: { ...content.ai, friendlyFireWeight: weight },
      }).order;
    // What the first Agent sees of the Enemy is the same with the second Agent there, which hides nothing of it.
    expect(shotValues(state, A1, E1)).toEqual(shotValues(keeping(9).state, A1, E1));
    expect(order(0)).toEqual({ kind: 'shoot', target: E1, shotType: 'burst' });
    // The more that chance weighs, the narrower the shot it takes: an Aimed shot is narrower than the Fires of a
    // Burst.
    expect(order(5000)).toEqual({ kind: 'shoot', target: E1, shotType: 'aimedShot' });
    // Without the second Agent the weight changes nothing.
    const alone = keeping(9);
    expect(
      decisionOf({ ...alone.state, ai: { ...alone.state.ai, friendlyFireWeight: 5000 } }, A1, alone.content)
        .order,
    ).toEqual({ kind: 'shoot', target: E1, shotType: 'burst' });
  });

  it('counts focus_bonus percent more against a target that a Shoot of another of its side names', () => {
    // The second Agent kneels midway between two Enemies in the open. A body is not the same from either side, so its
    // shot values against the two differ, yet by less than focus_bonus percent.
    const placed = scene(
      field(),
      [
        { tile: at(1, 0), values: READY },
        { tile: at(1, 3), values: READY },
      ],
      [{ tile: at(10, 2) }, { tile: at(10, 4) }],
    );
    const { state, content } = byHandWith(placed, { holdRadius: 0 });
    const held = applied(state, { kind: 'setStance', side: 'agents', stance: 'holdPosition' }, content);
    const greatest = (target: string): number =>
      Math.max(...shotValues(held, A2, target).map(([, value]) => value));
    expect(greatest(E1)).toBeGreaterThan(greatest(E2));
    expect(greatest(E2) * (1 + content.ai.focusBonus / 100)).toBeGreaterThan(greatest(E1));
    // So it shoots at the first of them, unless the Shoot of the first Agent names the other.
    expect(decisionOf(held, A2, content).order).toMatchObject({ kind: 'shoot', target: E1 });
    expect(decisionOf(ordered(held, A1, shootAt(E2)), A2, content).order).toMatchObject({
      kind: 'shoot',
      target: E2,
    });
    expect(decisionOf(ordered(held, A1, shootAt(E1)), A2, content).order).toMatchObject({
      kind: 'shoot',
      target: E1,
    });
  });

  it('the Tile it stands on, without a target: it kneels, turns to the nearest opponent, and then is given no Tactical order', () => {
    // A line of Walls with a closed Door stands between the Agent and the Enemy, and the Agent holds its position.
    let map = field();
    for (let y = 0; y < map.height; y += 1) {
      map = withPiece(map, at(5, y), 'east', y === 0 ? 'door' : 'wall');
    }
    const placed = scene(map, [{ tile: at(1, 4), values: { facing: 'north' } }], [{ tile: at(10, 4) }]);
    const state = withStance(applied(begun(placed), ENEMIES_BY_HAND), 'holdPosition');
    expect(combatant(after(state, TICK), A1).order).toMatchObject({
      kind: 'face',
      facing: 'east',
      kneeling: true,
      lean: null,
      by: 'ai',
    });
    const turned = after(state, RULES.kneelTime + 2 * RULES.rotationTime + TEST_RIFLE.raise + 10 * TICK);
    expect(combatant(turned, A1)).toMatchObject({
      facing: 'east',
      kneeling: true,
      lean: null,
      raised: true,
      order: null,
      action: null,
    });
    // A Combatant that is so already, with a raised weapon, is given no Tactical order, and waits.
    expect(decisionOf(turned, A1)).toEqual({ order: null, keepsTile: true });
  });

  it('the Tile it stands on, without a target: it looks round a corner with the Lean toward the first Step of the way to the nearest opponent', () => {
    // The Agent stands south of the east end of a Wall, and the Enemy north of the Wall, out of view further west: the
    // way to it leads east, round the end of the Wall.
    const { state, content } = byHandWith(scene(cornered(), [{ tile: CORNER }], [{ tile: at(2, 1) }]), {
      holdRadius: 0,
    });
    const held = applied(state, { kind: 'setStance', combatant: A1, stance: 'holdPosition' }, content);
    expect(scoresOf(held, A1, content).tiles[0]).toMatchObject({ offence: 0, kneeling: true, lean: null });
    expect(decisionOf(held, A1, content)).toEqual({
      order: { kind: 'face', facing: 'northWest', kneeling: true, lean: 'east' },
      keepsTile: true,
    });
    const watching = withValues(held, A1, { ...READY, lean: 'east', facing: 'northWest' });
    expect(decisionOf(watching, A1, content)).toEqual({ order: null, keepsTile: true });
    // Where the Tile has no Lean past a corner that way, the Face names none: a Tile further west the Wall goes on.
    const under = withValues(held, A1, { tile: at(3, 3), taskTile: at(3, 3) });
    expect(decisionOf(under, A1, content).order).toEqual({
      kind: 'face',
      facing: 'northWest',
      kneeling: true,
      lean: null,
    });
  });
});

describe('TAI: Step type of a Go to', () => {
  /**
   * The Agent stands west of a line of Walls with a Doorway, and the Enemy east of it, away from the Doorway, so that
   * neither is in view of the other on a Tile the Agent reaches: with a reach_time of 3 Standard steps it weighs
   * only Tiles west of the line. With a pull_weight of 0.1 a Tile nearer to the Doorway is worth its Travel.
   */
  const apart = (
    values: Partial<TacticalAiRules> = {},
  ): { readonly state: TacticalCombatState; readonly content: TacticalContent } =>
    byHandWith(scene(walled(6), [{ tile: at(1, 4) }], [{ tile: at(10, 6) }]), {
      reachTime: 3 * RULES.standardStep.stepTime,
      pullWeight: 10,
      ...values,
    });

  /** The Go to a decision gives the Agent, with the number of Steps of the Path to the Tile it names. */
  const going = (
    { state, content }: { readonly state: TacticalCombatState; readonly content: TacticalContent },
    stance?: Stance,
  ): { readonly stepType: string; readonly steps: number; readonly task: Task } => {
    const fight =
      stance === undefined ? state : applied(state, { kind: 'setStance', combatant: A1, stance }, content);
    const order = decisionOf(fight, A1, content).order;
    if (order === null || order.kind !== 'goTo') {
      throw new Error('The decision gives no Go to.');
    }
    const path = tacticalPath(content, fight, A1, order.tile, 'standard') as TacticalPath;
    return { stepType: order.stepType, steps: path.tiles.length, task: combatant(fight, A1).task };
  };

  it('Standard step: an Advancing Combatant far from every opponent', () => {
    const calm = apart({ boundingOverwatchDistance: 0 });
    // No Tile it weighs lies under the weapon of the Enemy.
    expect(scoresOf(calm.state, A1, calm.content).tiles.every((tile) => tile.exposure === 0)).toBe(true);
    expect(going(calm)).toMatchObject({ stepType: 'standard', task: 'advancing' });
  });

  it('Cautious step: the Path has at most cautious_reach Steps, the Task is not Falling back, and no opponent is in sight', () => {
    const { steps } = going(apart({ boundingOverwatchDistance: 0 }));
    expect(steps).toBeGreaterThan(1);
    expect(going(apart({ boundingOverwatchDistance: 0, cautiousReach: steps }))).toMatchObject({
      stepType: 'cautious',
      steps,
    });
    expect(going(apart({ boundingOverwatchDistance: 0, cautiousReach: steps - 1 }))).toMatchObject({
      stepType: 'standard',
      steps,
    });
    // It comes first: a Bounding Combatant that only shifts to a Tile so near keeps its weapon raised.
    const bounding = going(apart());
    expect(bounding).toMatchObject({ stepType: 'sprint', task: 'bounding' });
    expect(going(apart({ cautiousReach: bounding.steps }))).toMatchObject({
      stepType: 'cautious',
      task: 'bounding',
    });
    // A Falling back Combatant makes no Cautious step.
    const back = going(apart({ boundingOverwatchDistance: 0, cautiousReach: 20 }), 'fallBack');
    expect(back).toMatchObject({ stepType: 'sprint', task: 'fallingBack' });
    // Neither does one whose Tile would have the Tile of an opponent in sight: it does not creep while it may be shot at.
    const inSight = byHandWith(scene(field(32), [{ tile: at(1, 3) }], [{ tile: at(29, 3) }]), {
      boundingOverwatchDistance: 0,
      cautiousReach: 20,
    });
    expect(going(inSight).stepType).not.toBe('cautious');
  });

  it('Sprint step: its Task is Bounding or Falling back, or some Step of the Path goes to a Tile with an Exposure above 0', () => {
    expect(going(apart())).toMatchObject({ stepType: 'sprint', task: 'bounding' });
    expect(going(apart({ boundingOverwatchDistance: 0 }), 'fallBack')).toMatchObject({
      stepType: 'sprint',
      task: 'fallingBack',
    });
    // An Advancing Combatant in the open, in view of an Enemy beyond the range of its Weapon handling, runs toward
    // it: nobody jogs under fire.
    const exposed = byHandWith(scene(field(32), [{ tile: at(1, 3) }], [{ tile: at(29, 3) }]), {
      boundingOverwatchDistance: 0,
    });
    expect(combatant(exposed.state, A1).task).toBe('advancing');
    const order = decisionOf(exposed.state, A1, exposed.content).order;
    expect(order).toMatchObject({ kind: 'goTo', stepType: 'sprint' });
    const tile = order?.kind === 'goTo' ? order.tile : at(1, 3);
    const path = tacticalPath(exposed.content, exposed.state, A1, tile, 'standard') as TacticalPath;
    const sim = simOf(exposed.state, exposed.content);
    const enemy = unitOf(sim, E1);
    const exposureOn = path.tiles.map((step) =>
      damageRate(sim, enemy, enemy.at, UPRIGHT, tileIndex(sim.ground, step), UPRIGHT),
    );
    expect(Math.max(...exposureOn)).toBeGreaterThan(0);
  });
});

describe('TAI: Decisions', () => {
  it('are made for a Combatant only while the Tactical AI of its side is on', () => {
    // Each side decides for one Combatant in each Tick.
    const decided = after(begun(started(field(), 2, 2)), 2 * TICK);
    for (const item of decided.combatants) {
      expect(item.order?.by).toBe('ai');
    }
    expect([A1, A2, E1, E2].map((id) => combatant(decided, id).ai.decided)).toEqual([0, TICK, 0, TICK]);
    // Turning it off takes from each Combatant of the side the Tactical order that the Tactical AI gave it.
    const off = applied(decided, { kind: 'setTacticalAi', side: 'agents', on: false });
    expect(off.aiOn).toEqual({ agents: false, enemies: true });
    expect([A1, A2, E1, E2].map((id) => combatant(off, id).order?.by ?? null)).toEqual([
      null,
      null,
      'ai',
      'ai',
    ]);
    expect(rejected(off, { kind: 'setTacticalAi', side: 'agents', on: false })).toBe('already_set');
    // A Tactical order that an Order input gave stays.
    const sent = applied(ordered(decided, A1, goTo(at(3, 3))), {
      kind: 'setTacticalAi',
      side: 'agents',
      on: false,
    });
    expect(combatant(sent, A1).order).toMatchObject({ kind: 'goTo', by: 'input' });
    // While it is off, no Agent is given a Tactical order; once it is on again, a decision of each falls due at once.
    const idle = after(off, 30 * TICK, MISSES);
    expect([A1, A2].map((id) => combatant(idle, id).order)).toEqual([null, null]);
    const on = after(applied(idle, { kind: 'setTacticalAi', side: 'agents', on: true }), 2 * TICK, MISSES);
    expect([A1, A2].map((id) => combatant(on, id).order?.by)).toEqual(['ai', 'ai']);
  });

  it('a side makes at most one decision in a Tick, and none in a Tick less than decision_interval after its last', () => {
    // With a decision_interval of 2, the 4 Agents decide at the times 0, 2, 4, and 6 when the fight begins.
    const content: TacticalContent = { ...CONTENT, ai: { ...AI, decisionInterval: 2 * TICK } };
    const state = applied(
      begun(startedWith(field(), combatants(4), combatants(1), SEED, content), content),
      ENEMIES_BY_HAND,
      content,
    );
    const agents = [A1, A2, 'agents-3', 'agents-4'];
    const decidedBy = (time: number): string[] => {
      const now = after(state, time, MISSES, content);
      return agents.filter((id) => combatant(now, id).ai.decideAt === null);
    };
    expect(decidedBy(TICK)).toEqual([A1]);
    expect(decidedBy(2 * TICK)).toEqual([A1]);
    expect(decidedBy(3 * TICK)).toEqual([A1, A2]);
    const all = after(state, 7 * TICK, MISSES, content);
    expect(agents.map((id) => combatant(all, id).ai.decided)).toEqual(
      [0, 2, 4, 6].map((time) => time * TICK),
    );
    expect(agents.map((id) => combatant(all, id).order?.by)).toEqual(['ai', 'ai', 'ai', 'ai']);
  });

  it('the decision that fell due first is made first, and of those that fell due in the same Tick, that of the first Combatant', () => {
    // The Tactical AI of the Agents is turned on at the time 10, and their decisions are then due since 8, 5, 5, and 9.
    const idle = after(begunByHand(started(field(), 4, 1)), 10 * TICK, MISSES);
    const on = applied(idle, { kind: 'setTacticalAi', side: 'agents', on: true });
    const agents = [A1, A2, 'agents-3', 'agents-4'];
    const due = agents.reduce(
      (now, id, place) =>
        withValues(now, id, { ai: { decided: 0, decideAt: [8, 5, 5, 9][place]! * TICK, reactAt: null } }),
      on,
    );
    const decided = after(due, 4 * TICK, MISSES);
    expect(agents.map((id) => combatant(decided, id).ai.decided)).toEqual(
      [12, 10, 11, 13].map((time) => time * TICK),
    );
  });

  it('a Tactical order that an Order input gave is carried out to its end before the Tactical AI decides', () => {
    // The Tactical AI of the Agents' side is on, and gives the Agent a Tactical order in the first Tick, but an Order
    // input sends it across the field before that.
    const state = applied(begun(started(field(), 1, 1)), ENEMIES_BY_HAND);
    expect(combatant(after(state, TICK), A1).order).toMatchObject({ by: 'ai' });
    const target = at(4, 6);
    const going = ordered(state, A1, goTo(target));
    const time = (tacticalPath(CONTENT, going, A1, target, 'standard') as TacticalPath).time;
    for (let passed = TICK; passed < time; passed += 25 * TICK) {
      expect(combatant(after(going, passed), A1).order).toMatchObject({
        kind: 'goTo',
        tile: target,
        by: 'input',
      });
    }
    const there = after(going, time);
    expect(combatant(there, A1)).toMatchObject({ tile: target, order: null });
    // Then a decision falls due at once.
    const next = combatant(after(there, TICK), A1);
    expect(next.ai.decided).toBe(there.time);
    expect(next.order?.by).toBe('ai');
  });

  it('a decision that gives the Tactical order the Combatant already has changes nothing', () => {
    // The Agent kneels with its weapon raised. With a rethink_time of 1 Time Unit it decides again 3 times before
    // the first Fire of its Burst, each time for the Shoot it has, which goes on as it was given at the start.
    const placed = scene(field(), [{ tile: at(0, 0), values: READY }], [{ tile: at(10, 0) }]);
    const content: TacticalContent = { ...CONTENT, ai: { ...AI, rethinkTime: 10 * TICK } };
    const state = applied(begun({ ...placed, ai: content.ai }, content), ENEMIES_BY_HAND, content);
    const aim = aimTime(RULES, TEST_RIFLE, 'burst');
    const aiming = combatant(after(state, aim - 5 * TICK, MISSES, content), A1);
    expect(aiming).toMatchObject({
      order: { kind: 'shoot', target: E1, shotType: 'burst', given: 0 },
      action: { kind: 'aim', started: 0 },
    });
    expect(aiming.ai.decided).toBeGreaterThan(0);
    const last = aim + TICK + 2 * RULES.burstInterval;
    expect(firesOf(after(state, last, MISSES, content)).map((fire) => fire.time)).toEqual([
      aim + TICK,
      aim + TICK + RULES.burstInterval,
      last,
    ]);
  });

  /**
   * TAI, Reactions, the worked example: the second Agent kneels west of a line of Walls with its weapon raised, and
   * the Enemy stands behind the Wall beside the Doorway, out of its view. The first Agent, of the odd Fire team, which
   * makes the first Bound, holds its position, and bound_pause is so long that the Bound never ends, so the second
   * Agent is Overwatching throughout. Its last decision is at the time 250, and the Enemy steps into the Doorway, into
   * its sight, at 300, while it looks `facing`.
   */
  const comesIntoSight = (
    facing: 'east' | 'west',
  ): { readonly state: TacticalCombatState; readonly content: TacticalContent } => {
    const content: TacticalContent = { ...CONTENT, ai: { ...AI, boundPause: 10_000, holdRadius: 0 } };
    const placed = scene(
      walled(6),
      [{ tile: at(0, 7) }, { tile: at(2, 1), values: READY }],
      [{ tile: at(7, 0) }],
    );
    const fight = applied(
      applied(begun({ ...placed, ai: content.ai }, content), ENEMIES_BY_HAND, content),
      { kind: 'setStance', combatant: A1, stance: 'holdPosition' },
      content,
    );
    const stepTime = RULES.standardStep.stepTime;
    const decided = withValues(after(fight, 250, MISSES, content), A2, {
      facing,
      ai: { decided: 250, decideAt: null, reactAt: null },
    });
    const stepping = ordered(after(decided, 300 - stepTime - 250, MISSES, content), E1, goTo(at(7, 1)));
    return { state: after(stepping, stepTime, MISSES, content), content };
  };

  it('Reactions, the worked example: an Overwatching Combatant that comes to see an opponent at 300 shoots at it by a Reaction from 320 on, and decides again from 450 on', () => {
    const { state, content } = comesIntoSight('east');
    expect(state.time).toBe(300);
    expect(combatant(state, E1).tile).toEqual(at(7, 1));
    expect(combatant(state, A2)).toMatchObject({ task: 'overwatching', order: null });
    // A Reaction falls due reaction_delay after, and no decision does.
    const reaction = 300 + AI.reactionDelay;
    expect(combatant(state, A2).ai).toEqual({ decided: 250, decideAt: null, reactAt: reaction });
    const shooting = combatant(after(state, reaction + TICK - 300, MISSES, content), A2);
    expect(shooting.order).toMatchObject({ kind: 'shoot', target: E1, by: 'ai', given: reaction });
    expect(shooting.ai.decided).toBe(250);
    // Its next decision falls due rethink_time after its last one, and waits, as decisions do, until the Recover
    // after its Fire then under way ends.
    const next = 250 + AI.rethinkTime;
    const waiting = combatant(after(state, next + TICK - 300, MISSES, content), A2);
    expect(waiting.ai.decided).toBe(250);
    expect(waiting.action?.kind).toBe('recover');
    const recovered = waiting.action?.kind === 'recover' ? waiting.action.ends : 0;
    expect(combatant(after(state, recovered + TICK - 300, MISSES, content), A2).ai.decided).toBe(recovered);
    // A Combatant that looks away answers after unseen_reaction_delay.
    expect(combatant(comesIntoSight('west').state, A2).ai).toEqual({
      decided: 250,
      decideAt: null,
      reactAt: 300 + AI.unseenReactionDelay,
    });
  });

  it('Reactions: a Shoot at the nearest opponent in Line of fire, else a Face toward the nearest in Line of sight, else nothing', () => {
    // The first Agent kneels with its weapon raised. The first Enemy stands in the open at a distance of 12, and the
    // second kneels at a distance of 7 behind a Half-wall on the west side of its Tile and behind the second Agent,
    // out of the Line of fire of the first Agent but in its Line of sight. A Reaction of the first Agent falls due, and
    // no decision.
    const map = withPiece(field(16), at(8, 6), 'west', 'half_wall');
    const placed = scene(
      map,
      [{ tile: at(1, 6), values: READY }, { tile: at(6, 6) }],
      [{ tile: at(13, 3) }, { tile: at(8, 6), values: { kneeling: true } }],
    );
    expect(tileDistance(at(1, 6), at(13, 3))).toBe(12);
    expect(tileDistance(at(1, 6), at(8, 6))).toBe(7);
    const fight = applied(begun(placed), ENEMIES_BY_HAND);
    const due = (state: TacticalCombatState, values: Partial<TacticalCombatant> = {}): TacticalCombatState =>
      withValues(state, A1, { ...values, ai: { decided: state.time, decideAt: null, reactAt: state.time } });
    // It shoots at the first Enemy, the nearest to which it has a Line of fire.
    const shooting = after(due(fight), TICK, MISSES);
    expect(combatant(shooting, A1)).toMatchObject({
      order: { kind: 'shoot', target: E1, by: 'ai' },
      ai: { decided: 0, reactAt: null },
    });
    // Once the first falls, it turns from the north toward the second, Kneeling and with no Lean as it is. A Face
    // toward where it already looks would change nothing, so it is not given.
    const turning = after(
      due(withValues(shooting, E1, { healthHundredths: 0 }), { facing: 'north' }),
      TICK,
      MISSES,
    );
    expect(combatant(turning, A1).order).toMatchObject({
      kind: 'face',
      facing: facingNearest(8 - 1, 0),
      kneeling: true,
      lean: null,
      by: 'ai',
    });
    const facing = withValues(withValues(shooting, E1, { healthHundredths: 0 }), A1, { order: null });
    expect(combatant(after(due(facing), TICK, MISSES), A1).order).toBeNull();
    // Where no opponent is in its Line of sight either, it goes on with the Tactical order it has.
    const walledOff = { ...turning, map: withPiece(map, at(8, 6), 'west', 'wall') };
    const kept = combatant(walledOff, A1).order;
    expect(combatant(after(due(walledOff), TICK, MISSES), A1).order).toEqual(kept);
  });

  it('a Reaction falls due for the target of a Fire that has no Go to, after its reaction delay, the longer one when the shooter is not in front of it', () => {
    // The Agent stands in view of the Enemy. The Tactical AI decides for no one, so no Reaction that falls due is made.
    const state = begunByHand(scene(field(), [{ tile: at(1, 1) }], [{ tile: at(10, 1) }]));
    const quiet = {
      ...state,
      combatants: state.combatants.map((item) => ({
        ...item,
        ai: { decided: 0, decideAt: null, reactAt: null },
      })),
    };
    const missed = after(ordered(quiet, E1, shootAt(A1)), FIRST_FIRE, MISSES);
    expect(combatant(missed, A1).ai).toEqual({
      decided: 0,
      decideAt: null,
      reactAt: FIRST_FIRE + AI.reactionDelay,
    });
    const behind = withValues(quiet, A1, { facing: 'west' });
    expect(combatant(after(ordered(behind, E1, shootAt(A1)), FIRST_FIRE, MISSES), A1).ai.reactAt).toBe(
      FIRST_FIRE + AI.unseenReactionDelay,
    );
  });

  it('a Combatant that has a Doorway in sight with its weapon raised fires before the one that steps into it', () => {
    // The Tactical AI decides for the Agent, which kneels north of the row of the Doorway, where it sees nothing of
    // the Enemy behind the Wall, and holds its position within a hold_radius of 0. The Enemy steps into the Doorway
    // and is at once told to shoot.
    const content: TacticalContent = { ...CONTENT, ai: { ...AI, holdRadius: 0 } };
    const placed = scene(walled(6), [{ tile: at(2, 0), values: READY }], [{ tile: at(7, 0) }]);
    const state = applied(
      applied(begun({ ...placed, ai: content.ai }, content), ENEMIES_BY_HAND, content),
      { kind: 'setStance', combatant: A1, stance: 'holdPosition' },
      content,
    );
    const stepTime = RULES.standardStep.stepTime;
    const stepped = after(ordered(state, E1, goTo(at(7, 1))), stepTime, MISSES, content);
    // Until then the Agent knelt as it was, facing east.
    expect(combatant(stepped, A1)).toMatchObject({
      tile: at(2, 0),
      facing: 'east',
      kneeling: true,
      raised: true,
      order: null,
    });
    const shooting = ordered(stepped, E1, shootAt(A1));
    // The Agent reacts, and needs only the Aim of the Shot type it takes.
    const reacted = combatant(after(shooting, AI.reactionDelay + TICK, MISSES, content), A1);
    expect(reacted.order).toMatchObject({ kind: 'shoot', target: E1, by: 'ai' });
    const shotType = reacted.order?.kind === 'shoot' ? reacted.order.shotType : 'snapShot';
    const fires = firesOf(after(shooting, 30 * stepTime, MISSES, content));
    const firstOf = (id: string): number => fires.find((fire) => fire.shooter === id)!.time;
    expect(firstOf(A1)).toBe(stepTime + AI.reactionDelay + aimTime(RULES, TEST_RIFLE, shotType) + TICK);
    // The Enemy needs a Rotation until the Agent lies in front of it, the Raise, and the Aim.
    expect(firstOf(E1)).toBe(
      stepTime + RULES.rotationTime + TEST_RIFLE.raise + aimTime(RULES, TEST_RIFLE, 'snapShot') + TICK,
    );
    expect(firstOf(A1)).toBeLessThan(firstOf(E1));
  });
});

describe('TAI: Masked opponents', () => {
  const FROM = at(1, 3);
  const ENEMY = at(21, 3);
  /**
   * One of the others of its side on a Tile ahead of the first Agent, in a vest and with its weapon raised, so that one
   * that stands right in front leaves no Line of fire, and an Enemy in the open 20 Tiles from the first Agent.
   */
  const ahead = (tile: TilePosition, kneeling: boolean, enemyKneels = false): TacticalCombatState =>
    scene(
      field(40),
      [
        { tile: FROM, values: READY },
        { tile, values: { kneeling, raised: true, effectiveArmor: 20 } },
      ],
      [{ tile: ENEMY, values: { kneeling: enemyKneels } }],
    );
  const own = (state: TacticalCombatState, content: TacticalContent): TileScore =>
    scoresOf(state, A1, content).tiles.find((item) => sameTile(item.tile, FROM))!;

  it('the worked example: one that is not Kneeling shoots at a Kneeling opponent 20 Tiles away over one that kneels up to 7 Tiles ahead, and nobody shoots over one that stands', () => {
    const bodyWith = (tile: TilePosition, kneeling: boolean): TileScore => {
      const { state, content } = byHandWith(ahead(tile, kneeling, true), { holdRadius: 0 });
      return own(withStance(state, 'holdPosition'), content);
    };
    // Kneeling shoots over nobody, so the Tile has the body that is not Kneeling.
    const over = bodyWith(at(8, 3), true);
    expect(over.kneeling).toBe(false);
    expect(over.offence).toBeGreaterThan(0);
    expect(bodyWith(at(9, 3), true).offence).toBe(0);
    expect(bodyWith(at(2, 3), false).offence).toBe(0);
    // One that stands beside the line of the shot is not in the way.
    expect(bodyWith(at(2, 4), false)).toMatchObject({ kneeling: true, offence: expect.any(Number) });
    expect(bodyWith(at(2, 4), false).offence).toBeGreaterThan(0);
  });

  it('each of the others counts with the body that its Face names, and as Kneeling on the Tile that its Go to names', () => {
    const { state, content } = byHandWith(ahead(at(2, 3), false), { holdRadius: 0 });
    const held = withStance(state, 'holdPosition');
    expect(own(held, content).offence).toBe(0);
    const kneels = applied(
      held,
      { kind: 'order', combatant: A2, order: { kind: 'face', facing: 'east', kneeling: true, lean: null } },
      content,
    );
    expect(own(kneels, content)).toMatchObject({ kneeling: false });
    expect(own(kneels, content).offence).toBeGreaterThan(0);
    // It goes to a Tile right in front of the Enemy, over which no shot passes.
    const aside = byHandWith(ahead(at(2, 5), true), { holdRadius: 0 });
    const goes = applied(
      withStance(aside.state, 'holdPosition'),
      { kind: 'order', combatant: A2, order: goTo(at(19, 3)) },
      aside.content,
    );
    expect(own(withStance(aside.state, 'holdPosition'), aside.content).offence).toBeGreaterThan(0);
    expect(own(goes, aside.content).offence).toBe(0);
  });

  it('Candidate Tiles: one behind its own side goes to a Tile within shelter_reach from which it can shoot, and stays where it shoots over it', () => {
    const behind = (kneeling: boolean): TileScores => {
      const { state, content } = byHandWith(ahead(at(2, 3), kneeling), {
        boundingOverwatchDistance: 0,
        firingPositionOffence: 1,
        shelterReach: 2 * RULES.standardStep.stepTime,
      });
      return scoresOf(state, A1, content);
    };
    const aside = behind(false);
    expect(aside.tiles.length).toBeGreaterThan(0);
    expect(isCandidate(aside, FROM)).toBe(false);
    for (const { tile, offence } of aside.tiles) {
      expect(tileDistance(FROM, tile)).toBeLessThanOrEqual(2);
      expect(offence).toBeGreaterThanOrEqual(1);
    }
    expect(behind(true).chosen).toEqual(FROM);
  });

  /** Values with which nobody shoots past one right in front of it through a gap beside its body. */
  const CAREFUL: TacticalContent = { ...CONTENT, ai: { ...AI, friendlyFireWeight: 1000 } };
  /** The fight by the Tactical AI of the Agents, in which a Reaction alone falls due for the first Agent, at once. */
  const reacting = (placed: TacticalCombatState): TacticalCombatState => {
    const fight = applied(begun({ ...placed, ai: CAREFUL.ai }, CAREFUL), ENEMIES_BY_HAND, CAREFUL);
    return {
      ...fight,
      combatants: fight.combatants.map((item) => ({
        ...item,
        ai: { decided: 0, decideAt: null, reactAt: item.id === A1 ? 0 : null },
      })),
    };
  };

  it('Decisions: one falls due reaction_delay after a Reaction that gives no shot at a Masked opponent', () => {
    const { ai } = combatant(after(reacting(ahead(at(2, 3), false)), TICK, MISSES, CAREFUL), A1);
    expect(ai).toMatchObject({ decided: 0, decideAt: AI.reactionDelay, reactAt: null });
    // With nobody in the way the Reaction gives a Shoot, and no decision falls due.
    const clear = combatant(after(reacting(ahead(at(2, 5), false)), TICK, MISSES, CAREFUL), A1);
    expect(clear.order).toMatchObject({ kind: 'shoot', target: E1 });
    expect(clear.ai.decideAt).toBeNull();
  });

  it('Reactions: one falls due reaction_delay after the one in the way has gone on', () => {
    const fight = reacting(ahead(at(2, 3), false));
    const quiet = withValues(fight, A1, { ai: { decided: 0, decideAt: null, reactAt: null } });
    let state = applied(quiet, { kind: 'order', combatant: A2, order: goTo(at(2, 4)) }, CAREFUL);
    while (sameTile(combatant(state, A2).tile, at(2, 3)) && state.time < AI.rethinkTime) {
      expect(combatant(state, A1).ai.reactAt).toBeNull();
      state = after(state, TICK, MISSES, CAREFUL);
    }
    expect(combatant(state, A2).tile).toEqual(at(2, 4));
    expect(combatant(state, A1).ai.reactAt).toBe(state.time + AI.reactionDelay);
  });
});

describe('TAI: Held Fire', () => {
  it('a Fire whose shot may hit one of its side, and that adds nothing to a shot value, makes no shot, and its target does not react', () => {
    // The second Agent kneels beside the line from the first to the Enemy, close to the Enemy: a shot may hit it.
    const shooting = (friendlyFireWeight: number, by: 'ai' | 'input'): TacticalCombatState => {
      const content: TacticalContent = { ...CONTENT, ai: { ...AI, friendlyFireWeight } };
      const placed = scene(
        field(32),
        [
          { tile: at(1, 3), values: READY },
          { tile: at(9, 2), values: READY },
        ],
        [{ tile: at(10, 3) }],
      );
      const fight = applied(begun({ ...placed, ai: content.ai }, content), ENEMIES_BY_HAND, content);
      const given = applied(fight, { kind: 'order', combatant: A1, order: shootAt(E1, 'burst') }, content);
      const { order } = combatant(given, A1);
      const quiet = { decided: 0, decideAt: null, reactAt: null };
      const ready = {
        ...given,
        combatants: given.combatants.map((item) => ({
          ...item,
          order: item.id === A1 && order !== null ? { ...order, by } : item.order,
          ai: quiet,
        })),
      };
      return after(ready, aimTime(RULES, TEST_RIFLE, 'burst') + TICK, MISSES, content);
    };
    expect(firesOf(shooting(0, 'ai')).length).toBeGreaterThan(0);
    const held = shooting(10_000, 'ai');
    expect(firesOf(held)).toEqual([]);
    expect(combatant(held, A1).action?.kind).toBe('recover');
    expect(combatant(held, E1).ai.reactAt).toBeNull();
    // A Shoot that an Order input gave holds no Fire.
    expect(firesOf(shooting(10_000, 'input')).length).toBeGreaterThan(0);
  });
});

describe('TAI: Stance Fall back', () => {
  it('takes a Combatant to the Starting area of its side, where it stays', () => {
    // The Agent stands in the open, 6 Tiles from the Starting area of its side, with an Enemy in view.
    const map = field();
    const placed = scene(map, [{ tile: at(7, 5) }], [{ tile: at(10, 0) }]);
    const state = withStance(applied(begun(placed), ENEMIES_BY_HAND), 'fallBack');
    const wayHome = (tile: TilePosition): number =>
      Math.min(
        ...allTiles(map)
          .filter((home) => startingAreaAt(layout(map), home) === 'agents')
          .map((home) => Math.max(Math.abs(home.x - tile.x), Math.abs(home.y - tile.y))),
      );
    // It never steps away from its Starting area.
    let last = wayHome(at(7, 5));
    let fight = state;
    for (let passed = 0; passed < 60 * RULES.standardStep.stepTime; passed += RULES.standardStep.stepTime) {
      fight = after(fight, RULES.standardStep.stepTime, MISSES);
      const now = wayHome(combatant(fight, A1).tile);
      expect(now).toBeLessThanOrEqual(last);
      last = now;
    }
    expect(last).toBe(0);
    expect(fight.stage).toBe('fight');
  });
});

describe('TAI: Retreat of the Agents side', () => {
  // The Retreated check as Fixture values: the Agents retreat below half the Combat rating they started with, when
  // the Combat rating of the Enemies is at least theirs.
  const content: TacticalContent = {
    ...CONTENT,
    combatParameters: {
      ...gdrs.combatParameters,
      retreatBelowAgentRatingFraction: ratio(1, 2),
      retreatAtEnemyToAgentRating: q(1),
    },
  };
  const holds = (state: TacticalCombatState): boolean => {
    const sim = simOf(state, content);
    return retreatedCheckHolds(
      ratingOf(sim, 'agents'),
      ratingOf(sim, 'enemies'),
      state.startRating,
      content.combatParameters,
    );
  };
  /**
   * A fight of 4 Agents and 4 Enemies, the Enemies by hand, in which only `alive` Agents are still alive, and the
   * first Agent stands outside the Starting area of its side.
   */
  const outnumbered = (alive: number): TacticalCombatState => {
    let state = applied(begun(started(field(), 4, 4), content), ENEMIES_BY_HAND, content);
    state = standing(state, A1, at(4, 5));
    for (let place = alive + 1; place <= 4; place += 1) {
      state = withValues(state, `agents-${place}`, { healthHundredths: 0 });
    }
    return state;
  };
  const next = (state: TacticalCombatState, time = TICK): TacticalCombatState =>
    after(state, time, MISSES, content);

  it('the Tactical AI starts it after the first Tick after which the Retreated check of a Combat holds', () => {
    const even = outnumbered(4);
    expect(holds(even)).toBe(false);
    expect(next(even).retreating).toBe(false);
    const lost = outnumbered(1);
    expect(holds(lost)).toBe(true);
    const retreating = next(lost);
    expect(retreating.retreating).toBe(true);
    expect(retreating.log.slice(-2)).toEqual([
      { time: TICK, kind: 'retreat' },
      { time: TICK, kind: 'task', combatant: A1, task: 'fallingBack' },
    ]);
    // The Agent that is left goes back to the Starting area of its side, and the Combat outcome is Retreated.
    const ended = next(retreating, 100 * RULES.standardStep.stepTime);
    expect(ended).toMatchObject({ stage: 'ended', outcome: 'Retreated' });
    expect(startingAreaAt(layout(ended.map), combatant(ended, A1).tile)).toBe('agents');
  });

  it('only while the Tactical AI of the Agents side is on, and not again after a Cancel retreat input', () => {
    const off = applied(outnumbered(1), { kind: 'setTacticalAi', side: 'agents', on: false }, content);
    expect(next(off, 20 * TICK).retreating).toBe(false);
    const on = applied(next(off, 20 * TICK), { kind: 'setTacticalAi', side: 'agents', on: true }, content);
    expect(next(on).retreating).toBe(true);
    const cancelled = applied(next(on), { kind: 'cancelRetreat' }, content);
    expect(cancelled).toMatchObject({ retreating: false, aiMayRetreat: false });
    expect(next(cancelled, 50 * TICK).retreating).toBe(false);
  });
});

/** A Tile a Combatant stood on, with the time it was first seen there and the Stance it then had. */
interface Stood {
  readonly tile: TilePosition;
  readonly time: number;
  readonly stance: Stance;
}

/**
 * Plays a Tactical combat to its end, and returns it with the Tiles each Combatant stood on, in order, each with the
 * time it was first seen there and the Stance it then had. A Step lasts longer than the time between two looks, so no
 * Tile is missed.
 */
function played(
  start: TacticalCombatState,
  content: TacticalContent = CONTENT,
): { end: TacticalCombatState; walks: Map<string, Stood[]> } {
  const walks = new Map<string, Stood[]>();
  for (const item of start.combatants) {
    walks.set(item.id, [{ tile: item.tile, time: 0, stance: item.stance }]);
  }
  let state = start;
  while (state.stage === 'fight') {
    state = after(state, 10 * TICK, undefined, content);
    for (const item of state.combatants) {
      const walk = walks.get(item.id)!;
      if (!sameTile(walk.at(-1)!.tile, item.tile)) {
        walk.push({ tile: item.tile, time: state.time, stance: item.stance });
      }
    }
  }
  return { end: state, walks };
}

describe('TAI: a Tactical combat that the Tactical AI plays', () => {
  const fights: [string, () => TacticalCombatState][] = [
    ['2 against 2 on an open field', () => begun(started(field(), 2, 2))],
    ['3 against 3 around a line of Walls with a Doorway', () => begun(started(walled(5), 3, 3))],
    [
      '3 against 3 on a Combat map of the Game build',
      () => begun(startedWith(gameMapOfPieces(), combatants(3), combatants(3))),
    ],
  ];

  for (const [name, start] of fights) {
    it(`${name}: ends long before the time limit, and no Combatant walks back and forth`, () => {
      const { end, walks } = played(start());
      expect(end.stage).toBe('ended');
      expect(end.time).toBeLessThan(RULES.timeLimit / 4);
      for (const walk of walks.values()) {
        for (let place = 2; place < walk.length; place += 1) {
          const [from, to, back] = [walk[place - 2]!, walk[place - 1]!, walk[place]!];
          if (!sameTile(from.tile, back.tile)) {
            continue;
          }
          // It is back on the Tile it last left: only rethink_time after it left it, or with another Stance.
          expect(back.stance !== to.stance || back.time - to.time >= AI.rethinkTime).toBe(true);
          // And it does not go on to the other Tile again.
          const again = walk[place + 1];
          expect(again !== undefined && sameTile(again.tile, to.tile)).toBe(false);
        }
      }
    });
  }
});
