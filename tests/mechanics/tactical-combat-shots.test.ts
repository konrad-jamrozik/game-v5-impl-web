/**
 * Tests of TCOMBAT: Shots, Shot types, Spread, Unsteadiness, what a shot hits, the Effects of a shot, the Line of
 * sight of a Combatant, and the shots and the outlook a Combatant would have on a Tile.
 *
 * Every time and factor of a Tactical combat is a Retunable value, so the tests set them as Fixture values, those of
 * the worked examples of the specification, and derive each expected value from the rule. The scenes turn the Tactical
 * AI of both sides off, so that each Combatant does only what an Order input has it do.
 */
import { describe, expect, it } from 'vite-plus/test';
import { damageBounds, resolveHit } from '../../src/engine/mechanics/combat/combat.ts';

import {
  BODY_HEIGHTS,
  HIP_VOXELS,
  TILE_VOXELS,
  UPRIGHT,
  figureIndex,
  WEAPON_VOXELS,
  bodyOf as bodyAt,
  holdsWeapon,
  weaponPoint,
} from '../../src/engine/mechanics/tactical-combat/bodies.ts';
import { hitChanceOf, sightOf, traceShot } from '../../src/engine/mechanics/tactical-combat/fire.ts';
import { angleBetween, inFront, inFrontScoped } from '../../src/engine/mechanics/tactical-combat/geometry.ts';
import { bodyOn, groundOf, weaponOn } from '../../src/engine/mechanics/tactical-combat/ground.ts';
import {
  allTiles,
  edgeOf,
  type CombatMap,
  type TilePosition,
} from '../../src/engine/mechanics/tactical-combat/map.ts';
import {
  PLAIN_SHOT,
  TICK,
  TIME_UNIT,
  aimPace,
  aimTime,
  bestSpread,
  carryOfShot,
  carryTime,
  fireSpreads,
  isFromHip,
  kicked,
  narrowed,
  shotSpread,
  shotTime,
  startSpread,
  unsteadinessOf,
  type AimConditions,
  type ShotType,
  type WeaponHandling,
} from '../../src/engine/mechanics/tactical-combat/shots.ts';
import {
  sightLines,
  tacticalBodies,
  tacticalOutlook,
  tacticalShots,
  tacticalVoxelsOfFire,
  sightTiles,
  type SightTile,
  type CombatantVoxelsOfFire,
  type SightLine,
  type TacticalBody,
  type TacticalContent,
  type TacticalOutlook,
  type TacticalShotOption,
} from '../../src/engine/mechanics/tactical-combat/tactical-combat.ts';
import {
  tacticalRulesOf,
  type TacticalCombatState,
  type TacticalCombatant,
} from '../../src/engine/mechanics/tactical-combat/tactical-state.ts';
import type { ShotRandom } from '../../src/engine/mechanics/tactical-combat/tactical-ticks.ts';
import { gdrs } from '../helpers/game.ts';
import {
  GROUND_RULES,
  CONTENT,
  PARAMETERS,
  RULES,
  TEST_CARBINE,
  TEST_DAMAGE,
  TEST_RIFLE,
  TEST_SCOPED_RIFLE,
  TEST_SHOTGUN,
  after,
  applied,
  at,
  begunByHand,
  bodiesOf,
  combatant,
  combatants,
  face,
  field,
  firesOf,
  fixedShots,
  goTo,
  ordered,
  reasonOf,
  rejected,
  scene,
  shootAt,
  started,
  startedWith,
  walled,
  withPiece,
  withValues,
  withObject,
  PIECES,
  HALF_WALL_TOP,
  LINTEL_FROM,
  SANDBAGS_TOP,
  WALL_TOP,
  STEPS,
  toughnessFor,
  wouldHaveInSight,
} from '../helpers/tactical-combat.ts';

const A1 = 'agents-1';
const A2 = 'agents-2';
const E1 = 'enemies-1';
const E2 = 'enemies-2';

/** The least and the greatest damage outcome of a hit by a Combatant as `combatants` makes them. */
const BOUNDS = damageBounds(TEST_DAMAGE, gdrs.combatParameters);

/** A Combatant that the least damage outcome of such a hit leaves dead. */
const FRAIL = { attributes: { toughness: toughnessFor(BOUNDS.lo) } };

const HITS = fixedShots(true, BOUNDS.lo);
const MISSES = fixedShots(false);

/**
 * The random outcomes of every shot, fixed: each strays the whole Firing cone of its shot from the line to the Aim point,
 * toward a bearing in degrees round that line, e.g. 90 for straight up and 270 for straight down.
 */
const straying =
  (bearing: number): ShotRandom =>
  () => ({
    chance: () => false,
    uniform: (outcome, lo) =>
      outcome === 'tcombat.shot.distance'
        ? 999_999
        : outcome === 'tcombat.shot.bearing'
          ? bearing * 1000
          : lo,
    weighted: (outcome) => {
      throw new Error(`No value is fixed for ${outcome}.`);
    },
  });

/** The time of the Aim of a Snap shot with the Test rifle. */
const SNAP_AIM = aimTime(RULES, TEST_RIFLE, 'snapShot');

/** When the first Snap shot of a Shoot given at the time 0 to a Combatant with a lowered Test rifle is made. */
const FIRST_FIRE = TEST_RIFLE.raise + SNAP_AIM + TICK;

/** How long a Combatant takes to bring a lowered Test rifle to the hip, and to bring a raised one there. */
const TO_HIP = carryTime(RULES, TEST_RIFLE, 'lowered', 'atHip');
const BACK_TO_HIP = carryTime(RULES, TEST_RIFLE, 'raised', 'atHip');

/** The Shot types of the Test rifle that are made with it raised. */
const NOT_FROM_HIP = TEST_RIFLE.shotTypes.filter((shotType) => !isFromHip(shotType));

/** The Spread of a Snap shot of a Combatant with a Shooting accuracy of 5, their Test rifle settled on no target before. */
const SNAP_SPREAD = 1.5 + 12.5 * 0.5;

/** What the Spreads of such a Combatant are worked out from, their Test rifle settled on no target before. */
const ANEW: AimConditions = {
  ...PLAIN_SHOT,
  kneeling: false,
  settled: null,
  lastStep: null,
};

/** The Spread of the weapon after an Aim of some Ticks that starts from a Spread, at a pace. */
function aimed(from: number, ticks: number, pace = 1, handling: WeaponHandling = TEST_RIFLE): number {
  let spread = from;
  for (let tick = 0; tick < ticks; tick += 1) {
    spread = narrowed(spread, bestSpread(handling), pace, handling);
  }
  return spread;
}

/** The shots the first Agent would have from a Tile, or from the Tile it stands on. */
const shotsOf = (state: TacticalCombatState, tile?: TilePosition): readonly TacticalShotOption[] =>
  tacticalShots(CONTENT, state, A1, tile ?? combatant(state, A1).tile) as readonly TacticalShotOption[];

/**
 * A field with a line of Walls from north to south on the east side of column 3, from the north rim down to row
 * `last`: a Combatant east of the line shows itself to one west of it by stepping south past its end.
 */
function walledTo(last: number): CombatMap {
  let map = field();
  for (let y = 0; y <= last; y += 1) {
    map = withPiece(map, at(3, y), 'east', 'wall');
  }
  return map;
}

/**
 * A field with a line of Walls from north to south on the east side of column 3, from row 2 down to the south rim: a
 * Combatant on (3,2) stands behind its north end.
 */
function walledFrom(width?: number): CombatMap {
  let map = field(width);
  for (let y = 2; y < map.height; y += 1) {
    map = withPiece(map, at(3, y), 'east', 'wall');
  }
  return map;
}

describe('TCOMBAT: Shots', () => {
  // The Agent stands at (0,0) and faces east; the two Enemies stand at (10,0) and (11,0) and face west.
  const state = begunByHand(started(field(), 1, 2));
  const raised = TEST_RIFLE.raise;
  const aimedAt = raised + SNAP_AIM;
  /** The time from one Fire to the next at the same target: the Recover, the Aim, and the Tick of the Fire. */
  const cycle = TEST_RIFLE.recover + SNAP_AIM + TICK;

  it('the worked example: the first shot is made in the Tick that ends at the time 61', () => {
    const shooting = ordered(state, A1, shootAt(E1));
    expect(combatant(after(shooting, TICK), A1).action).toEqual({
      kind: 'raise',
      started: 0,
      ends: raised,
      to: 'raised',
    });
    expect(combatant(after(shooting, raised), A1)).toMatchObject({ carry: 'raised', action: null });
    expect(combatant(after(shooting, raised + TICK), A1).action).toEqual({
      kind: 'aim',
      started: raised,
      ends: aimedAt,
      target: E1,
      shotType: 'snapShot',
      startSpread: expect.any(Number),
    });
    // The first Fire follows a completed Aim at once, and lasts one Tick.
    const ready = combatant(after(shooting, aimedAt), A1);
    expect(ready.action).toEqual({
      kind: 'fire',
      started: aimedAt,
      ends: aimedAt + TICK,
      target: E1,
      shotType: 'snapShot',
      fire: 0,
    });
    expect(ready.settled!.target).toBe(E1);
    const fired = after(shooting, aimedAt + TICK, MISSES);
    expect(FIRST_FIRE).toBe(61);
    expect(firesOf(fired).map((fire) => [fire.shooter, fire.target, fire.shotType, fire.time])).toEqual([
      [A1, E1, 'snapShot', FIRST_FIRE],
    ]);
    // The Recover follows the last Fire, and the Shoot ends after it.
    expect(combatant(fired, A1).action).toEqual({
      kind: 'recover',
      started: FIRST_FIRE,
      ends: FIRST_FIRE + TEST_RIFLE.recover,
    });
    expect(combatant(after(fired, TEST_RIFLE.recover - TICK), A1).order).not.toBeNull();
    expect(combatant(after(fired, TEST_RIFLE.recover), A1)).toMatchObject({
      order: null,
      action: null,
      carry: 'raised',
    });
  });

  it('the worked example: each further shot at the same target is made 51 Ticks after the last', () => {
    expect(cycle).toBe(51);
    let shooting = after(ordered(state, A1, shootAt(E1)), FIRST_FIRE, MISSES);
    for (let shot = 2; shot <= 3; shot += 1) {
      shooting = after(ordered(shooting, A1, shootAt(E1)), cycle, MISSES);
      expect(firesOf(shooting)).toHaveLength(shot);
      expect(firesOf(shooting).at(-1)!.time).toBe(FIRST_FIRE + (shot - 1) * cycle);
    }
  });

  it('Shoot: Rotations the shorter way round until the Tile of the target lies in front of it, then the Raise', () => {
    // The Agent faces west, away from its target, so it turns clockwise, and after 3 Rotations it faces north-east.
    const away = ordered(withValues(state, A1, { facing: 'west' }), A1, shootAt(E1));
    const turned = 3 * RULES.rotationTime;
    expect(combatant(after(away, turned), A1)).toMatchObject({ facing: 'northEast', action: null });
    expect(combatant(after(away, turned + TICK), A1).action).toMatchObject({
      kind: 'raise',
      started: turned,
    });
    // In every Tick of the Aim it has the Facing nearest to the direction of its target.
    expect(combatant(after(away, turned + raised + TICK), A1)).toMatchObject({
      facing: 'east',
      action: { kind: 'aim' },
    });
  });

  it('Shoot: names a Shot type that the Weapon handling of the Combatant offers', () => {
    expect(TEST_RIFLE.shotTypes).not.toContain('scopedShot');
    expect(rejected(state, { kind: 'order', combatant: A1, order: shootAt(E1, 'scopedShot') })).toBe(
      'shot_type_not_offered',
    );
    expect(rejected(state, { kind: 'order', combatant: A1, order: shootAt(E1, 'fullAuto') })).toBe(
      'shot_type_not_offered',
    );
    for (const shotType of TEST_RIFLE.shotTypes) {
      expect(combatant(ordered(state, A1, shootAt(E1, shotType)), A1).order).toMatchObject({
        kind: 'shoot',
        shotType,
      });
    }
    // A Shoot names a Shot type, and none of the rules that are gone is one.
    expect(rejected(state, { kind: 'order', combatant: A1, order: { kind: 'shoot', target: E1 } })).toBe(
      'malformed_input',
    );
    expect(
      rejected(state, {
        kind: 'order',
        combatant: A1,
        order: { kind: 'shoot', target: E1, shotType: 'standard' },
      }),
    ).toBe('malformed_input');
  });

  it('Shoot: its body stays as it is', () => {
    const kneeling = withValues(state, A1, { kneeling: true });
    const fired = after(ordered(kneeling, A1, shootAt(E1)), FIRST_FIRE + TEST_RIFLE.recover, MISSES);
    expect(combatant(fired, A1)).toMatchObject({ kneeling: true, lean: null, order: null });
    expect(firesOf(fired)).toHaveLength(1);
  });

  it('Shoot fails when the Aim cannot start, for want of a Line of fire', () => {
    const hidden = begunByHand(scene(walled(), [{ tile: at(1, 1) }], [{ tile: at(4, 4) }]));
    const failed = after(ordered(hidden, A1, shootAt(E1)), raised + TICK);
    expect(combatant(failed, A1)).toMatchObject({ carry: 'raised', order: null, action: null });
    expect(firesOf(after(failed, 10 * SNAP_AIM, MISSES))).toEqual([]);
  });

  it('Shoot fails, too, at a Combatant whose Tile lies farther than the Sight range of the shooter', () => {
    // Over open ground somebody with a Perception of 5 sees 30 Tiles far: 30 columns east lies in reach; 31 columns east
    // does not, nor 22 columns east and 22 rows south, at a distance of 31. Each level more or less is a Tile.
    const fires = (target: TilePosition, perception = 500): number => {
      const facing = begunByHand(
        scene(
          field(50, 23),
          [{ tile: at(0, 0), setup: { attributes: { perception } }, values: { facing: 'east' } }],
          [{ tile: target }],
        ),
      );
      return firesOf(after(ordered(facing, A1, shootAt(E1)), FIRST_FIRE, MISSES)).length;
    };
    expect(fires(at(30, 0))).toBe(1);
    expect(fires(at(31, 0))).toBe(0);
    expect(fires(at(22, 22))).toBe(0);
    expect([27, 28].map((x) => fires(at(x, 0), 290))).toEqual([1, 0]);
    expect([48, 49].map((x) => fires(at(x, 0), 2300))).toEqual([1, 0]);
  });

  it('a Line of fire is a question about bodies: a shot reaches a Combatant whose Tile has no Line of sight', () => {
    // The Agent stands behind the north end of a Wall, which hides the Enemy from its Tile, and leans past that end.
    const beside = begunByHand(
      scene(
        walledFrom(),
        [{ tile: at(3, 2), values: { facing: 'east', lean: 'north' } }],
        [{ tile: at(7, 2) }],
      ),
    );
    expect(wouldHaveInSight(beside.map, at(3, 2), at(7, 2))).toBe(false);
    const fired = after(ordered(beside, A1, shootAt(E1)), FIRST_FIRE, MISSES);
    expect(firesOf(fired).map((fire) => [fire.shooter, fire.target, fire.time])).toEqual([
      [A1, E1, FIRST_FIRE],
    ]);
    expect(firesOf(fired)[0]!.hitChance).toBeGreaterThan(0);
  });

  describe('at the end of a Wall', () => {
    // The Agent stands with its weapon raised and has the end of the Wall in front of it; the Enemy stands
    // behind the Wall with its weapon lowered, and makes a Step past its end.
    const map = walledTo(2);
    const behind = begunByHand(
      scene(map, [{ tile: at(1, 1), values: { carry: 'raised' } }], [{ tile: at(4, 2) }]),
    );
    const stepTime = STEPS.standard.straight;
    const stepped = after(ordered(behind, E1, goTo(at(4, 3))), stepTime);

    it('the Enemy is hidden behind the Wall, and shows itself past its end', () => {
      expect(shotsOf(behind)).toEqual([]);
      expect(shotsOf(stepped).length).toBeGreaterThan(0);
      expect(combatant(stepped, E1)).toMatchObject({ tile: at(4, 3), facing: 'south', carry: 'lowered' });
    });

    it('a Combatant with its weapon raised needs only the Aim, and one that made a Standard step a Raise and an Aim', () => {
      const both = ordered(ordered(stepped, A1, shootAt(E1)), E1, shootAt(A1));
      expect(firesOf(after(both, 20 * stepTime, MISSES)).map((fire) => [fire.shooter, fire.time])).toEqual([
        [A1, stepTime + SNAP_AIM + TICK],
        // The Enemy faces south after its Step, so it also needs 2 Rotations until the Agent lies in its Field of
        // view.
        [E1, stepTime + 2 * RULES.rotationTime + raised + SNAP_AIM + TICK],
      ]);
    });

    it('and one that made a Cautious step only the Aim', () => {
      // The Go to has it make the Raise first, and it keeps its weapon raised throughout the Step.
      const cautious = raised + STEPS.cautious.straight;
      const there = after(ordered(behind, E1, goTo(at(4, 3), 'cautious')), cautious);
      expect(combatant(there, E1)).toMatchObject({ tile: at(4, 3), carry: 'raised' });
      const fired = after(ordered(there, E1, shootAt(A1)), 20 * stepTime, MISSES);
      expect(firesOf(fired).map((fire) => [fire.shooter, fire.time])).toEqual([
        [E1, cautious + 2 * RULES.rotationTime + SNAP_AIM + TICK],
      ]);
    });

    it('Aim: is broken off in the Tick in which the shooter has no Line of fire to its target, and the Shoot fails', () => {
      // The Enemy steps back behind the Wall while the Aim of an Aimed shot lasts.
      const leaving = after(ordered(stepped, E1, goTo(at(4, 2))), TICK);
      const aiming = after(ordered(leaving, A1, shootAt(E1, 'aimedShot')), TICK);
      expect(combatant(aiming, A1).action).toMatchObject({ kind: 'aim', target: E1 });
      const gone = after(aiming, stepTime - 2 * TICK, MISSES);
      expect(combatant(gone, E1).tile).toEqual(at(4, 2));
      expect(combatant(after(gone, TICK), A1)).toMatchObject({ action: null, order: null, carry: 'raised' });
      expect(firesOf(after(gone, 20 * stepTime, MISSES))).toEqual([]);
    });

    it('Aim: is broken off in the Tick in which the target is not Able to fight', () => {
      // The second Agent, its weapon raised, shoots first, while the first is still making its Raise and its Aim.
      const two = begunByHand(
        scene(
          field(),
          [{ tile: at(0, 0) }, { tile: at(0, 2), values: { carry: 'raised' } }],
          [{ tile: at(10, 0), setup: FRAIL }, { tile: at(10, 4) }],
        ),
      );
      const both = ordered(ordered(two, A1, shootAt(E1)), A2, shootAt(E1));
      const aiming = after(both, SNAP_AIM + TICK, HITS);
      expect(combatant(aiming, E1).condition).toBe('dead');
      expect(aiming.stage).toBe('fight');
      const on = after(aiming, 2 * TICK, HITS);
      expect(combatant(on, A1)).toMatchObject({ action: null, order: null, carry: 'raised' });
      expect(firesOf(after(on, 10 * SNAP_AIM, HITS)).map((fire) => fire.shooter)).toEqual([A2]);
    });

    it('Time, One state for all: a Fire is made at the target as the Tick finds it, though it then leaves', () => {
      // The Sprint step of the Enemy takes effect in the Tick of the Fire, which finds it past the end of the Wall
      // still.
      const sprintTime = STEPS.sprint.straight;
      const aiming = ordered(stepped, A1, shootAt(E1));
      const leaving = ordered(after(aiming, SNAP_AIM + TICK - sprintTime), E1, goTo(at(4, 2), 'sprint'));
      const fired = after(leaving, sprintTime, HITS);
      expect(combatant(fired, E1).tile).toEqual(at(4, 2));
      const fires = firesOf(fired);
      expect(fires.map((fire) => [fire.shooter, fire.to, fire.time])).toEqual([
        [A1, at(4, 3), stepTime + SNAP_AIM + TICK],
      ]);
      expect(fires[0]!.shots.map((shot) => shot.hit)).toEqual(['target']);
    });
  });
});

describe('TCOMBAT: Shot types', () => {
  const state = begunByHand(started(field(), 1, 2));
  const raised = withValues(state, A1, { carry: 'raised' });

  it('Time of the Aim: the aim of the Shot type × the aim_half_time of the Weapon handling', () => {
    expect(aimTime(RULES, TEST_RIFLE, 'hipShot')).toBe(0);
    expect(aimTime(RULES, TEST_RIFLE, 'snapShot')).toBe(30);
    expect(aimTime(RULES, TEST_RIFLE, 'aimedShot')).toBe(90);
    expect(aimTime(RULES, TEST_SCOPED_RIFLE, 'scopedShot')).toBe(6 * 35);
    expect(aimTime(RULES, TEST_RIFLE, 'burst')).toBe(30);
    for (const shotType of TEST_RIFLE.shotTypes) {
      const ready = withValues(state, A1, { carry: carryOfShot(shotType) });
      const fired = after(ordered(ready, A1, shootAt(E1, shotType)), 200, MISSES);
      expect(firesOf(fired)[0]).toMatchObject({
        shotType,
        fire: 0,
        time: aimTime(RULES, TEST_RIFLE, shotType) + TICK,
      });
    }
  });

  it('an Aim that lasts no time takes effect in the Tick in which it starts', () => {
    // A Hip shot with the weapon at the hip is made in the first Tick, and with a lowered one right after the Raise.
    const ready = withValues(state, A1, { carry: 'atHip' });
    expect(firesOf(after(ordered(ready, A1, shootAt(E1, 'hipShot')), TICK, MISSES))).toHaveLength(1);
    const lowered = after(ordered(state, A1, shootAt(E1, 'hipShot')), TO_HIP + TICK, MISSES);
    expect(firesOf(lowered).map((fire) => fire.time)).toEqual([TO_HIP + TICK]);
    // It settles the weapon on its target with the Spread the weapon starts with.
    expect(firesOf(lowered)[0]!.spread).toBeCloseTo(14, 9);
  });

  it('Hip shot: a Raise or a Lower brings the weapon to the hip first, and from there up again for every other shot', () => {
    // With a hip_raise_share of 0.3 the hip is 9 of the 30 Ticks of a Raise up from a lowered weapon.
    expect([TO_HIP, BACK_TO_HIP]).toEqual([9, 21]);
    const starts = (carry: TacticalCombatant['carry'], shotType: ShotType) =>
      combatant(after(ordered(withValues(state, A1, { carry }), A1, shootAt(E1, shotType)), TICK), A1).action;
    expect(starts('lowered', 'hipShot')).toEqual({ kind: 'raise', started: 0, ends: 9, to: 'atHip' });
    expect(starts('raised', 'hipShot')).toEqual({ kind: 'lower', started: 0, ends: 21, to: 'atHip' });
    expect(starts('atHip', 'snapShot')).toEqual({ kind: 'raise', started: 0, ends: 21, to: 'raised' });
    // The weapon stays at the hip for the next one, and an Aim made before gains nothing for it.
    const settled = after(ordered(raised, A1, shootAt(E1, 'aimedShot')), 91 + TEST_RIFLE.recover, MISSES);
    const next = after(ordered(settled, A1, shootAt(E1, 'hipShot')), BACK_TO_HIP + TICK, MISSES);
    expect(firesOf(next)[1]!.spread).toBeCloseTo(14, 9);
    expect(combatant(next, A1).carry).toBe('atHip');
  });

  it('Hip shot: a Combatant who kneels behind a Half-wall has every shot over it but the Hip shot', () => {
    const kneeling = begunByHand(
      scene(
        withPiece(field(), at(0, 0), 'east', 'half_wall'),
        [{ tile: at(0, 0), values: { kneeling: true, carry: 'atHip' } }],
        [{ tile: at(10, 0) }],
      ),
    );
    const standing = withValues(kneeling, A1, { kneeling: false });
    const typesOf = (from: TacticalCombatState) => shotsOf(from).map((shot) => shot.shotType);
    expect(typesOf(standing)).toEqual(['hipShot', 'snapShot', 'aimedShot', 'burst']);
    expect(typesOf(kneeling)).toEqual(['snapShot', 'aimedShot', 'burst']);
    // A Shoot that names it fails, while that of one who stands leaves from the hip.
    const failed = after(ordered(kneeling, A1, shootAt(E1, 'hipShot')), TICK, HITS);
    expect(combatant(failed, A1)).toMatchObject({ order: null, action: null });
    expect(firesOf(failed)).toEqual([]);
    const fired = after(ordered(standing, A1, shootAt(E1, 'hipShot')), TICK, HITS);
    expect(firesOf(fired)[0]!.muzzle!.z).toBe(HIP_VOXELS.standing - 0.5);
  });

  it('Fires: the worked example of a Burst, whose three shots are made 31, 34, and 37 Ticks after its Aim started', () => {
    const shooting = ordered(raised, A1, shootAt(E1, 'burst'));
    const fired = after(shooting, 37, MISSES);
    expect(firesOf(fired).map((fire) => [fire.fire, fire.time])).toEqual([
      [0, 31],
      [1, 34],
      [2, 37],
    ]);
    // Each further Fire lasts burst_interval.
    const between = after(shooting, 32, MISSES);
    expect(combatant(between, A1).action).toEqual({
      kind: 'fire',
      started: 31,
      ends: 31 + RULES.burstInterval,
      target: E1,
      shotType: 'burst',
      fire: 1,
    });
    // The Recover follows the last Fire.
    expect(combatant(fired, A1).action).toEqual({
      kind: 'recover',
      started: 37,
      ends: 37 + TEST_RIFLE.recover,
    });
    expect(combatant(after(fired, TEST_RIFLE.recover), A1)).toMatchObject({ order: null, action: null });
    expect(shotTime(RULES, TEST_RIFLE, 'burst')).toBe(30 + 1 + 2 * 3 + TEST_RIFLE.recover);
  });

  it('a Fire with nothing to shoot at makes no shot, and no further Fire follows it', () => {
    // The first shot of the Burst leaves its target dead.
    const frail = begunByHand(
      scene(
        field(),
        [{ tile: at(0, 0), values: { carry: 'raised' } }],
        [{ tile: at(10, 0), setup: FRAIL }, { tile: at(10, 4) }],
      ),
    );
    const fired = after(ordered(frail, A1, shootAt(E1, 'burst')), 60, HITS);
    expect(combatant(fired, E1).condition).toBe('dead');
    expect(firesOf(fired).map((fire) => [fire.fire, fire.time, fire.shots.length])).toEqual([
      [0, 31, 1],
      [1, 34, 0],
    ]);
    // A Fire that made no shot has neither a Spread nor a Hit chance, and the Recover follows it.
    expect(firesOf(fired)[1]).toMatchObject({ spread: null, hitChance: null, muzzle: null, shots: [] });
    expect(combatant(fired, A1)).toMatchObject({ order: null, action: null });
    // The number of Fires made is kept, from which the next random outcomes derive.
    expect(fired.shots).toBe(2);
  });

  it('a Weapon handling with pellets makes that many shots with each Fire, each a shot of its own', () => {
    const armed = begunByHand(
      scene(
        field(),
        [{ tile: at(0, 0), setup: { weapon: TEST_SHOTGUN.weapon }, values: { carry: 'atHip' } }],
        [{ tile: at(4, 0) }],
      ),
    );
    const fired = after(ordered(armed, A1, shootAt(E1, 'hipShot')), TICK);
    const fire = firesOf(fired)[0]!;
    expect(fire.shots).toHaveLength(8);
    // Each has its own random direction, so they end at different points.
    expect(new Set(fire.shots.map((shot) => `${shot.at.x},${shot.at.y},${shot.at.z}`)).size).toBe(8);
    // One Fire counts once.
    expect(fired.shots).toBe(1);
  });
});

describe('TCOMBAT: Spread', () => {
  const state = begunByHand(started(field(), 1, 2));
  const raised = withValues(state, A1, { carry: 'raised' });
  /** The Firing cone of each Fire of the Tactical log, in order. */
  const spreadsOf = (of: TacticalCombatState): number[] => firesOf(of).map((fire) => fire.spread!);

  it('the worked example: an Aim of 30 Ticks brings the Spread from 14 to 7.75, and one of 90 Ticks to 3.06…', () => {
    expect(startSpread(TEST_RIFLE)).toBe(14);
    expect(bestSpread(TEST_RIFLE)).toBe(1.5);
    expect(aimPace(RULES, TEST_RIFLE, false, 0)).toBe(1);
    expect(aimed(14, 30)).toBeCloseTo(7.75, 9);
    expect(aimed(14, 90)).toBeCloseTo(1.5 + 12.5 * 0.125, 9);
    // For a Kneeling shooter, at a kneeling_aim_factor of 1.5, the Aim of 30 Ticks brings it to 5.91….
    expect(aimPace(RULES, TEST_RIFLE, true, 0)).toBe(1.5);
    expect(aimed(14, 30, 1.5)).toBeCloseTo(1.5 + 12.5 * 0.5 ** 1.5, 9);
    // The fight gives each shot that Spread.
    expect(spreadsOf(after(ordered(raised, A1, shootAt(E1)), 31, MISSES))[0]).toBeCloseTo(7.75, 9);
    expect(spreadsOf(after(ordered(raised, A1, shootAt(E1, 'aimedShot')), 91, MISSES))[0]).toBeCloseTo(
      3.0625,
      9,
    );
    const kneeling = withValues(raised, A1, { kneeling: true });
    expect(spreadsOf(after(ordered(kneeling, A1, shootAt(E1)), 31, MISSES))[0]).toBeCloseTo(
      1.5 + 12.5 * 0.5 ** 1.5,
      9,
    );
  });

  it('Narrowing: each Tick of an Aim narrows the Spread of the weapon', () => {
    let aiming = after(ordered(raised, A1, shootAt(E1, 'aimedShot')), TICK);
    let last = 14;
    for (let tick = 1; tick <= 20; tick += 1) {
      const settled = combatant(aiming, A1).settled!;
      expect(settled.target).toBe(E1);
      expect(settled.spread).toBeCloseTo(aimed(14, tick), 9);
      expect(settled.spread).toBeLessThan(last);
      last = settled.spread;
      aiming = after(aiming, TICK);
    }
  });

  it('Firing cone: a weapon settles alike in every hand, and a shot strays by its Spread times the Level factor of the Shooting accuracy', () => {
    for (const [level, factor] of [
      [1000, 0.5],
      [500, 1],
      [300, 1.4],
    ] as const) {
      // The exhaustion takes nothing from it.
      const shooters = begunByHand(
        startedWith(
          field(),
          combatants(1, { attributes: { shootingAccuracy: level }, exhaustion: 30 }),
          combatants(1),
        ),
      );
      const aiming = after(ordered(withValues(shooters, A1, { carry: 'raised' }), A1, shootAt(E1)), 30);
      expect(combatant(aiming, A1).settled!.spread, `${level}`).toBeCloseTo(SNAP_SPREAD, 9);
      expect(spreadsOf(after(aiming, TICK, MISSES))[0], `${level}`).toBeCloseTo(SNAP_SPREAD * factor, 9);
    }
  });

  it('Wounds: each quarter of their Health that a shooter has lost widens their Firing cone as a level less would', () => {
    const hurt = withValues(raised, A1, { healthHundredths: 1500 });
    // Half of it takes 2 levels, so a Combatant with a level of 5 shoots like one with a level of 3.
    expect(spreadsOf(after(ordered(hurt, A1, shootAt(E1)), 31, MISSES))[0]).toBeCloseTo(SNAP_SPREAD * 1.4, 9);
  });

  it('Aim point: everybody aims where a shooter with a level of 5 aims the same shot', () => {
    const aimed = [1000, 500, 100].map((level) => {
      const shooters = begunByHand(
        startedWith(field(), combatants(1, { attributes: { shootingAccuracy: level } }), combatants(1)),
      );
      const fired = after(
        ordered(withValues(shooters, A1, { carry: 'raised' }), A1, shootAt(E1)),
        31,
        fixedShots(true, BOUNDS.lo),
      );
      return firesOf(fired)[0]!.shots[0]!.at;
    });
    // A shot that strays by nothing ends on the Aim point.
    expect(aimed[0]).toEqual(aimed[1]);
    expect(aimed[2]).toEqual(aimed[1]);
  });

  it('Where an Aim starts: from the Spread the weapon has at the target it is settled on, and anew at another', () => {
    const first = after(ordered(raised, A1, shootAt(E1)), 31 + TEST_RIFLE.recover, MISSES);
    // The Fire widened the Spread by the kick, and nothing narrowed it since.
    expect(combatant(first, A1).settled!.target).toBe(E1);
    expect(combatant(first, A1).settled!.spread).toBeCloseTo(SNAP_SPREAD + 3, 9);
    const again = after(ordered(first, A1, shootAt(E1)), 31, MISSES);
    expect(spreadsOf(again)[1]).toBeCloseTo(aimed(SNAP_SPREAD + 3, 30), 9);
    expect(spreadsOf(again)[1]).toBeLessThan(SNAP_SPREAD);
    // A shot at another target starts anew.
    const apart = withValues(first, E2, { tile: at(10, 3) });
    const other = after(ordered(apart, A1, shootAt(E2)), 31, MISSES);
    expect(spreadsOf(other)[1]).toBeCloseTo(SNAP_SPREAD, 9);
    expect(combatant(other, A1).settled!.target).toBe(E2);
    // At most from the Spread the weapon starts with.
    const hip = after(ordered(apart, A1, shootAt(E2, 'hipShot')), BACK_TO_HIP + TICK, MISSES);
    expect(spreadsOf(hip)[1]).toBeCloseTo(14, 9);
  });

  it('a weapon is settled no more once its Combatant starts a Step, a Kneel, a Stand up, a Lean out, a Lean back, a Raise, or a Lower', () => {
    const settled = after(ordered(raised, A1, shootAt(E1)), 31 + TEST_RIFLE.recover, MISSES);
    expect(combatant(settled, A1).settled).not.toBeNull();
    const starts = (
      from: TacticalCombatState,
      order: Parameters<typeof ordered>[2],
      kind: string,
    ): TacticalCombatant => {
      const next = combatant(after(ordered(from, A1, order), TICK), A1);
      expect(next.action).toMatchObject({ kind });
      return next;
    };
    expect(starts(settled, goTo(at(1, 0), 'cautious'), 'step').settled).toBeNull();
    expect(starts(settled, goTo(at(1, 0)), 'lower').settled).toBeNull();
    expect(starts(settled, shootAt(E1, 'hipShot'), 'lower').settled).toBeNull();
    const hip = withValues(settled, A1, { carry: 'atHip' });
    expect(starts(hip, shootAt(E1), 'raise').settled).toBeNull();
    expect(starts(settled, face('east', true), 'kneel').settled).toBeNull();
    expect(starts(settled, face('east', false, 'south'), 'leanOut').settled).toBeNull();
    const down = withValues(settled, A1, { kneeling: true });
    expect(starts(down, face('east', false), 'standUp').settled).toBeNull();
    const leaning = withValues(settled, A1, { lean: 'south' });
    expect(starts(leaning, face('east', false), 'leanBack').settled).toBeNull();
    // A Rotation leaves it settled.
    expect(starts(settled, face('northEast'), 'rotation').settled).toEqual(combatant(settled, A1).settled);
  });

  it('Kick: each Fire, once its shot is made, widens the Spread by the kick, and at most to the Spread it starts with', () => {
    const burst = after(ordered(raised, A1, shootAt(E1, 'burst')), 37, MISSES);
    expect(spreadsOf(burst)[0]).toBeCloseTo(SNAP_SPREAD, 9);
    expect(spreadsOf(burst)[1]).toBeCloseTo(SNAP_SPREAD + 3, 9);
    expect(spreadsOf(burst)[2]).toBeCloseTo(SNAP_SPREAD + 6, 9);
    expect(combatant(burst, A1).settled!.spread).toBeCloseTo(14, 9);
    expect(kicked(RULES, TEST_RIFLE, 12, 14, false)).toBe(14);
    expect(kicked(RULES, TEST_RIFLE, 5, 14, false)).toBe(8);
    // Times kneeling_kick_factor for a Kneeling shooter.
    expect(kicked(RULES, TEST_RIFLE, 5, 14, true)).toBeCloseTo(5 + 3 * 0.7, 9);
    const kneeling = after(
      ordered(withValues(raised, A1, { kneeling: true }), A1, shootAt(E1, 'burst')),
      37,
      MISSES,
    );
    const from = 1.5 + 12.5 * 0.5 ** 1.5;
    expect(spreadsOf(kneeling)[1]).toBeCloseTo(from + 2.1, 9);
    expect(spreadsOf(kneeling)[2]).toBeCloseTo(from + 4.2, 9);
    // A Fire narrows no Spread: nothing but an Aim does.
    expect(kicked(RULES, { ...TEST_RIFLE, kick: 0 }, 5, 14, false)).toBe(5);
  });

  it('Crossing: a target that crosses the view of the shooter slows the Aim', () => {
    // The Enemy at (10,0) makes a Standard step to (10,1), which the Agent at (0,0) sees cross its view.
    const stepping = after(ordered(raised, E1, goTo(at(10, 1))), TICK);
    expect(combatant(stepping, E1).action).toMatchObject({ kind: 'step' });
    const angle = angleBetween(0.5, 0.5, 10.5, 0.5, 10.5, 1.5);
    expect(angle).toBeCloseTo((Math.atan(0.1) * 180) / Math.PI, 9);
    const crossing = angle / (STEPS.standard.straight / TIME_UNIT);
    const pace = aimPace(RULES, TEST_RIFLE, false, crossing);
    expect(pace).toBeCloseTo(1 / (1 + crossing / 3), 9);
    // A target that crosses at `tracking` halves the pace.
    expect(aimPace(RULES, TEST_RIFLE, false, 3)).toBe(0.5);
    // Every Tick of the Aim finds the target making its Step.
    const aiming = after(ordered(stepping, A1, shootAt(E1)), 30, MISSES);
    expect(combatant(aiming, A1).settled!.spread).toBeCloseTo(aimed(14, 30, pace), 9);
    expect(combatant(aiming, A1).settled!.spread).toBeGreaterThan(SNAP_SPREAD);
    const fired = after(aiming, TICK, MISSES);
    expect(combatant(fired, E1).action).toMatchObject({ kind: 'step' });
    // The target faces the way it goes, so the shooter is an Unseen attacker.
    expect(spreadsOf(fired)[0]).toBeCloseTo(aimed(14, 30, pace) * 0.85, 9);
    // A target that goes straight away from the shooter crosses nothing.
    const apart = withValues(raised, E2, { tile: at(10, 3) });
    const away = after(ordered(apart, E1, goTo(at(11, 0), 'cautious')), TEST_RIFLE.raise + TICK);
    expect(combatant(away, E1).action).toMatchObject({ kind: 'step' });
    expect(combatant(after(ordered(away, A1, shootAt(E1)), 30, MISSES), A1).settled!.spread).toBeCloseTo(
      SNAP_SPREAD,
      9,
    );
  });

  it('Firing cone of a shot: times unseen_attacker_spread where the shooter is an Unseen attacker', () => {
    // The Enemy looks away from the Agent, whose Tile so does not lie in front of it.
    const unseen = withValues(raised, E1, { facing: 'east' });
    expect(spreadsOf(after(ordered(unseen, A1, shootAt(E1)), 31, MISSES))[0]).toBeCloseTo(
      SNAP_SPREAD * 0.85,
      9,
    );
    const unseenShot = { ...PLAIN_SHOT, unseenAttacker: true };
    expect(shotSpread(RULES, TEST_RIFLE, 10, 1, unseenShot).spread).toBe(8.5);
    expect(shotSpread(RULES, TEST_RIFLE, 10, 1.5, unseenShot).spread).toBeCloseTo(12.75, 9);
    // The Spread of the weapon is the same, whoever looks.
    expect(combatant(after(ordered(unseen, A1, shootAt(E1)), 30, MISSES), A1).settled!.spread).toBeCloseTo(
      SNAP_SPREAD,
      9,
    );
  });

  it('Firing cone of a shot: at least the pellet_spread of a Weapon handling that has one', () => {
    expect(shotSpread(RULES, TEST_SHOTGUN, 3.2, 1, PLAIN_SHOT).spread).toBe(4);
    expect(shotSpread(RULES, TEST_SHOTGUN, 3.2, 1, { ...PLAIN_SHOT, unseenAttacker: true }).spread).toBe(4);
    expect(shotSpread(RULES, TEST_SHOTGUN, 6, 1, PLAIN_SHOT).spread).toBe(6);
    expect(shotSpread(RULES, TEST_RIFLE, 3.2, 1, PLAIN_SHOT).spread).toBe(3.2);
    // No Shooting accuracy brings the shots closer together than the weapon throws them.
    const armed = begunByHand(
      scene(
        field(),
        [
          {
            tile: at(0, 0),
            setup: { weapon: TEST_SHOTGUN.weapon, attributes: { shootingAccuracy: 1000 } },
            values: { carry: 'raised' },
          },
        ],
        [{ tile: at(4, 0) }],
      ),
    );
    const aim = aimTime(RULES, TEST_SHOTGUN, 'snapShot');
    expect(0.5 * combatant(after(ordered(armed, A1, shootAt(E1)), aim), A1).settled!.spread).toBeLessThan(4);
    expect(spreadsOf(after(ordered(armed, A1, shootAt(E1)), aim + TICK))[0]).toBe(4);
  });

  it('the Firing cones of the Fires of a Shot type, before its Aim starts', () => {
    const spreads = (shotType: ShotType, conditions = ANEW): number[] =>
      fireSpreads(RULES, TEST_RIFLE, shotType, conditions).map(({ spread }) => spread);
    expect(spreads('hipShot')).toEqual([14]);
    const burst = spreads('burst');
    expect(burst).toHaveLength(3);
    [SNAP_SPREAD, SNAP_SPREAD + 3, SNAP_SPREAD + 6].forEach((spread, fire) => {
      expect(burst[fire]).toBeCloseTo(spread, 9);
    });
    expect(spreads('snapShot', { ...ANEW, settled: 5 })[0]).toBeCloseTo(aimed(5, 30), 9);
    expect(spreads('snapShot', { ...ANEW, settled: 20 })[0]).toBeCloseTo(SNAP_SPREAD, 9);
  });
});

describe('TCOMBAT: Unsteadiness', () => {
  const state = begunByHand(started(field(), 1, 2));

  it('the worked example: 2 as a Sprint step takes effect, 1.5 after 30 Ticks, and 1.25 after 60', () => {
    expect(RULES.sprintStep.unsteadiness).toBe(200);
    expect(RULES.unsteadinessHalfTime).toBe(30);
    expect(unsteadinessOf(RULES, 'sprint', 0)).toBe(2);
    expect(unsteadinessOf(RULES, 'sprint', 30)).toBe(1.5);
    expect(unsteadinessOf(RULES, 'sprint', 60)).toBe(1.25);
    // The greater the faster its Step type, and 1 for a Combatant that has made no Step.
    expect(unsteadinessOf(RULES, 'standard', 0)).toBe(1.5);
    expect(unsteadinessOf(RULES, 'cautious', 0)).toBe(1);
    expect(unsteadinessOf(RULES, null, 0)).toBe(1);
  });

  it('is a factor on the Firing cone of the shots of a Combatant, counted from the Tick in which its last Step took effect', () => {
    const stepTime = STEPS.sprint.straight;
    const there = after(ordered(state, A1, goTo(at(1, 0), 'sprint')), stepTime);
    expect(combatant(there, A1)).toMatchObject({
      tile: at(1, 0),
      lastStep: { stepType: 'sprint', at: stepTime },
    });
    const fired = after(ordered(there, A1, shootAt(E1)), FIRST_FIRE, MISSES);
    const fire = firesOf(fired)[0]!;
    expect(fire.time).toBe(stepTime + FIRST_FIRE);
    expect(fire.spread).toBeCloseTo(SNAP_SPREAD * unsteadinessOf(RULES, 'sprint', FIRST_FIRE), 9);
    // The Spread of the weapon is the same: the Unsteadiness widens the shot only.
    const aiming = after(ordered(there, A1, shootAt(E1)), FIRST_FIRE - TICK, MISSES);
    expect(combatant(aiming, A1).settled!.spread).toBeCloseTo(SNAP_SPREAD, 9);
    // It steadies by itself, whatever the Combatant does meanwhile.
    const later = after(ordered(after(there, 600), A1, shootAt(E1)), FIRST_FIRE, MISSES);
    expect(firesOf(later)[0]!.spread).toBeCloseTo(SNAP_SPREAD, 4);
  });

  it('is that of the Step type of the last Step, and a Cautious step leaves none above 1', () => {
    const raise = TEST_RIFLE.raise;
    const there = after(ordered(state, A1, goTo(at(1, 0), 'cautious')), raise + STEPS.cautious.straight);
    expect(combatant(there, A1)).toMatchObject({
      tile: at(1, 0),
      carry: 'raised',
      lastStep: { stepType: 'cautious' },
    });
    const fired = after(ordered(there, A1, shootAt(E1)), SNAP_AIM + TICK, MISSES);
    expect(firesOf(fired)[0]!.spread).toBeCloseTo(SNAP_SPREAD, 9);
    // A Standard step after it leaves the Unsteadiness of the Standard step.
    const on = after(ordered(there, A1, goTo(at(2, 0))), TEST_RIFLE.lower + STEPS.standard.straight);
    expect(combatant(on, A1).lastStep).toEqual({
      stepType: 'standard',
      at: raise + STEPS.cautious.straight + TEST_RIFLE.lower + STEPS.standard.straight,
    });
  });
});

describe('TCOMBAT: What a shot hits', () => {
  /** What each shot of the Tactical log hit, in order. */
  const hitsOf = (state: TacticalCombatState): (string | null)[][] =>
    firesOf(state).flatMap((fire) => fire.shots.map((shot) => [shot.hit, shot.combatant, shot.piece]));
  /** A scene in which the Agent, its weapon raised, stands at the west end of row 3 and faces east. */
  const range = (map: CombatMap, enemies: Parameters<typeof scene>[2]): TacticalCombatState =>
    begunByHand(scene(map, [{ tile: at(0, 3), values: { carry: 'raised' } }], enemies));

  it('Aim point: a shot along the line to it hits the target, at the point the Tactical log gives', () => {
    const fired = after(ordered(range(field(14), [{ tile: at(10, 3) }]), A1, shootAt(E1)), 31, HITS);
    const fire = firesOf(fired)[0]!;
    expect(fire.shots).toHaveLength(1);
    expect(fire.shots[0]).toMatchObject({ hit: 'target', combatant: E1, piece: null });
    // It left the middle of the Weapon voxel: over the middle of the Tile, the 22nd Voxel from the ground.
    const middle = TILE_VOXELS / 2;
    expect(fire.muzzle).toEqual({ x: middle, y: 3 * TILE_VOXELS + middle, z: WEAPON_VOXELS.standing - 0.5 });
    // It ended on the near side of the body of its target, which faces the shooter: west of the middle of its Tile,
    // or just west of the Tile where a hand reaches out of it.
    const { at: end } = fire.shots[0]!;
    expect(end.x).toBeGreaterThan(10 * TILE_VOXELS - 2);
    expect(end.x).toBeLessThan(10 * TILE_VOXELS + middle);
    expect(Math.abs(end.y - (3 * TILE_VOXELS + middle))).toBeLessThan(middle);
    expect(end.z).toBeGreaterThan(0);
    expect(end.z).toBeLessThan(BODY_HEIGHTS.standing);
  });

  it('Hit chance: follows from the Aim point, the Firing cone of the shot, and what stands in the way', () => {
    const state = range(field(14), [{ tile: at(10, 3) }]);
    const fire = firesOf(after(ordered(state, A1, shootAt(E1)), 31, MISSES))[0]!;
    const ground = groundOf(state.map, [], GROUND_RULES, [], PIECES);
    const seen = sightOf(
      ground.fire,
      weaponOn(ground, at(0, 3), UPRIGHT, combatant(state, A1).facing),
      // In plain clothes, with its long weapon lowered.
      bodyOn(
        ground,
        at(10, 3),
        { ...UPRIGHT, figure: figureIndex({ build: 'uniform', hold: 'longWeapon', carry: 'lowered' }) },
        combatant(state, E1).facing,
      ),
      [],
    );
    expect(fire.spread).toBeCloseTo(SNAP_SPREAD, 9);
    expect(fire.hitChance).toBe(hitChanceOf(seen, fire.spread!));
    expect(fire.hitChance).toBeGreaterThan(0);
    expect(fire.hitChance).toBeLessThan(1000);
    // Nothing is rolled against it: the shot that left far outside its Spread hit nothing.
    expect(fire.shots[0]).toMatchObject({ hit: 'nothing', combatant: null, damage: null });
  });

  it('What it hits: the worked example of a target that kneels behind Sandbags', () => {
    const map = withObject(field(14), at(4, 3));
    const state = range(map, [
      { tile: at(5, 3), values: { kneeling: true } },
      // Another Enemy stands behind the target.
      { tile: at(7, 3) },
    ]);
    const shot = (randomOf: ShotRandom) => hitsOf(after(ordered(state, A1, shootAt(E1)), 31, randomOf))[0];
    // Aimed at the middle of the half that shows over them, it hits the target.
    expect(shot(HITS)).toEqual(['target', E1, null]);
    // One that strays low ends in the Sandbags.
    expect(shot(straying(270))).toEqual(['piece', null, 'sandbags']);
    // One that strays high flies on, and hits the Combatant that stands behind the target in its way.
    expect(shot(straying(90))).toEqual(['combatant', E2, null]);
    // One that strays wide passes both.
    expect(['ground', 'nothing']).toContain(shot(straying(0))![0]);
  });

  it('What it hits: any Combatant Able to fight but the shooter, of either side', () => {
    // Another Agent kneels in the line of the shot, which is aimed over its head at a target far behind it.
    const state = begunByHand(
      scene(
        field(14),
        [
          { tile: at(0, 3), values: { carry: 'raised' } },
          { tile: at(4, 3), values: { kneeling: true } },
        ],
        [{ tile: at(12, 3) }],
      ),
    );
    const before = combatant(state, A2);
    const low = after(ordered(state, A1, shootAt(E1)), 31, straying(270));
    expect(hitsOf(low)[0]).toEqual(['combatant', A2, null]);
    // It takes the effects of a shot, as an opponent would.
    expect(combatant(low, A2).healthHundredths).toBeLessThan(before.healthHundredths);
    expect(firesOf(low)[0]!.shots[0]!.damage).toBe(BOUNDS.lo);
    // A Combatant that is not Able to fight has no body: no shot hits it, and none is stopped by it.
    const fallen = withValues(state, A2, { healthHundredths: 0 });
    expect(hitsOf(after(ordered(fallen, A1, shootAt(E1)), 31, straying(270)))[0]![0]).not.toBe('combatant');
  });

  it('Bodies: a Combatant that leans over the Tile on which another stands does not shoot into it, and keeps its Line of fire', () => {
    // The first Agent leans east, over the Tile on which the second stands in a vest, its long weapon raised, and
    // faces it: its Weapon voxel lies in that body.
    const state = begunByHand(
      scene(
        field(14),
        [
          { tile: at(0, 3), values: { carry: 'raised', lean: 'east', facing: 'east' } },
          { tile: at(1, 3), values: { facing: 'west', carry: 'raised', effectiveArmor: 20 } },
        ],
        [{ tile: at(10, 3) }],
      ),
    );
    const [leaner, other] = [combatant(state, A1), combatant(state, A2)];
    expect(
      holdsWeapon(
        bodyAt(other.tile, { kneeling: false, lean: null }, other.facing, false),
        weaponPoint(leaner.tile, { kneeling: false, lean: 'east' }, leaner.facing, false),
      ),
    ).toBe(true);
    // They would have each shot of their Weapon handling at the Enemy but the Hip shot, since their hips stay behind the
    // second Agent.
    expect(shotsOf(state).map((shot) => shot.shotType)).toEqual(NOT_FROM_HIP);
    expect(shotsOf(state).every((shot) => shot.target === E1)).toBe(true);
    // Its shot along the line to the Aim point hits the Enemy, and one that strays never ends in the second Agent.
    expect(hitsOf(after(ordered(state, A1, shootAt(E1)), 31, HITS))[0]).toEqual(['target', E1, null]);
    for (const bearing of [0, 90, 180, 270]) {
      const strayed = hitsOf(after(ordered(state, A1, shootAt(E1)), 31, straying(bearing)))[0]!;
      expect(strayed[1]).not.toBe(A2);
    }
    // Without the Lean its Weapon voxel stands over its own Tile, and the body of the second Agent hides the Enemy.
    expect(shotsOf(withValues(state, A1, { lean: null }))).toEqual([]);
  });

  it('What it hits: a Piece, the ground, or nothing', () => {
    const wall = withPiece(field(14), at(6, 3), 'east', 'wall');
    const state = withValues(range(wall, [{ tile: at(5, 3) }]), A1, { carry: 'atHip' });
    // High over the target, the shot ends at the Wall behind it.
    expect(hitsOf(after(ordered(state, A1, shootAt(E1, 'hipShot')), TICK, straying(90)))[0]).toEqual([
      'piece',
      null,
      'wall',
    ]);
    const open = withValues(range(field(14), [{ tile: at(10, 3) }]), A1, { carry: 'atHip' });
    // Low before it, on the ground, and high over it, at the rim of the Combat map.
    const grounded = after(ordered(open, A1, shootAt(E1, 'hipShot')), TICK, straying(270));
    expect(hitsOf(grounded)[0]).toEqual(['ground', null, null]);
    expect(firesOf(grounded)[0]!.shots[0]!.at.z).toBeCloseTo(0, 6);
    const flown = after(ordered(open, A1, shootAt(E1, 'hipShot')), TICK, straying(90));
    expect(hitsOf(flown)[0]).toEqual(['nothing', null, null]);
    expect(firesOf(flown)[0]!.shots[0]!.at.x).toBeCloseTo(14 * TILE_VOXELS, 6);
  });

  it('pellets: near its target most of the shots of a Fire hit, and far from it few do', () => {
    const hits = (distance: number): number => {
      let state = begunByHand(
        scene(
          field(22),
          [
            {
              tile: at(0, 3),
              setup: { weapon: TEST_SHOTGUN.weapon, effectiveWeaponDamage: 1 },
              values: { carry: 'atHip' },
            },
          ],
          // Each shot that hits removes 1 health, which leaves the target standing.
          [{ tile: at(distance, 3), setup: { attributes: { toughness: 5000 } } }],
        ),
      );
      // 12 Fires, each of 8 shots.
      for (let fire = 0; fire < 12; fire += 1) {
        state = after(ordered(state, A1, shootAt(E1, 'hipShot')), TICK + TEST_SHOTGUN.recover);
      }
      expect(firesOf(state)).toHaveLength(12);
      return hitsOf(state).filter(([hit]) => hit === 'target').length;
    };
    expect(hits(2)).toBeGreaterThan(80);
    expect(hits(18)).toBeLessThan(30);
  });

  describe('many seeded shots hit their target as often as the Hit chance says', () => {
    // A Weapon that makes 50 Fires for each Aim of no time, without a kick, so that every shot has the same Spread.
    const SHOTS = 4000;
    const RANGE_GUN: WeaponHandling = {
      ...TEST_RIFLE,
      weapon: 'test_range_gun',
      magazine: SHOTS,
      recover: 1,
      startSpread: 500,
      bestSpread: 500,
      kick: 0,
      shotTypes: ['fullAuto'],
    };
    const RANGE: TacticalContent = {
      ...CONTENT,
      rules: tacticalRulesOf({
        ...PARAMETERS,
        shotTypes: { ...PARAMETERS.shotTypes, fullAuto: { aim: 0, fires: 50 } },
        burstInterval: 1,
      }),
      handlings: [RANGE_GUN, TEST_RIFLE],
    };
    type Standing = { tile: TilePosition; values?: Partial<TacticalCombatant> };

    /**
     * The share of 4,000 shots that hit the target, with the Hit chance of those shots, both from 0 to 1. No hit
     * removes anything of an invincible target, so that each shot finds the target as the last did.
     */
    function shares(map: CombatMap, shooter: Standing, target: Standing): { hit: number; chance: number } {
      const placed = startedWith(
        map,
        combatants(1, { weapon: RANGE_GUN.weapon, effectiveWeaponDamage: 1 }),
        combatants(1, { invincible: true }),
        'tactical-many-shots',
        RANGE,
      );
      let state: TacticalCombatState = {
        ...placed,
        combatants: placed.combatants.map((item) => {
          const there = item.id === A1 ? shooter : target;
          return {
            ...item,
            tile: there.tile,
            carry: item.id === A1 ? 'raised' : 'lowered',
            ...there.values,
          };
        }),
      };
      state = applied(state, { kind: 'begin' }, RANGE);
      state = applied(state, { kind: 'setTacticalAi', side: 'agents', on: false }, RANGE);
      state = applied(state, { kind: 'setTacticalAi', side: 'enemies', on: false }, RANGE);
      for (let order = 0; order < SHOTS / 50; order += 1) {
        state = applied(state, { kind: 'order', combatant: A1, order: shootAt(E1, 'fullAuto') }, RANGE);
        state = after(state, 50 + RANGE_GUN.recover, undefined, RANGE);
      }
      const fires = firesOf(state);
      expect(fires).toHaveLength(SHOTS);
      expect(fires.every((fire) => fire.shots.length === 1 && fire.spread === 5)).toBe(true);
      // Every shot has the one Hit chance.
      expect(new Set(fires.map((fire) => fire.hitChance)).size).toBe(1);
      return {
        hit: fires.filter((fire) => fire.shots[0]!.hit === 'target').length / SHOTS,
        chance: fires[0]!.hitChance! / 1000,
      };
    }

    it('at a target in the open', () => {
      const { hit, chance } = shares(field(16), { tile: at(1, 3) }, { tile: at(13, 3) });
      expect(chance).toBeGreaterThan(0.2);
      expect(chance).toBeLessThan(0.9);
      expect(Math.abs(hit - chance)).toBeLessThan(0.02);
    });

    it('at a target that kneels behind Sandbags', () => {
      const map = withObject(field(16), at(12, 3));
      const kneeling = { tile: at(13, 3), values: { kneeling: true } };
      const { hit, chance } = shares(map, { tile: at(1, 3) }, kneeling);
      expect(chance).toBeGreaterThan(0.05);
      expect(chance).toBeLessThan(0.9);
      expect(Math.abs(hit - chance)).toBeLessThan(0.02);
      // They hide a part of it: such a shot hits less often than one at the same target in the open.
      expect(chance).toBeLessThan(shares(field(16), { tile: at(1, 3) }, kneeling).chance);
    });

    it('at a target seen past a corner', () => {
      // The shooter stands behind the north end of the Wall and leans past it, and the corner hides a part of the
      // target.
      const leaning: Standing = { tile: at(3, 2), values: { lean: 'north', facing: 'east' } };
      const { hit, chance } = shares(walledFrom(16), leaning, { tile: at(8, 3) });
      expect(chance).toBeGreaterThan(0.05);
      expect(chance).toBeLessThan(0.9);
      // So near, and past a corner, the slices by which the Hit chance is worked out give it up to 3 hundredths off.
      expect(Math.abs(hit - chance)).toBeLessThan(0.04);
      // With no Wall there, the shot hits more often.
      expect(chance).toBeLessThan(shares(field(16), leaning, { tile: at(8, 3) }).chance);
    });
  });
});

describe('TCOMBAT: Effects of a shot', () => {
  it('the worked example: a hit takes the Armor removed and then the Health removed', () => {
    // A target with current health 12 and current armor 4 that is hit with the damage outcome 13.
    const state = begunByHand(
      startedWith(
        field(),
        combatants(1, { effectiveWeaponDamage: 13 }),
        combatants(1, { attributes: { toughness: 120 }, effectiveArmor: 4 }),
      ),
    );
    const shooting = after(ordered(state, A1, shootAt(E1)), FIRST_FIRE - TICK);
    const hit = after(shooting, TICK, fixedShots(true, 13));
    const target = combatant(hit, E1);
    expect(target).toMatchObject({ currentArmor: 0, healthHundredths: 300, effectiveArmor: 4 });
    const fire = firesOf(hit)[0]!;
    expect(fire).toEqual({
      time: FIRST_FIRE,
      kind: 'fire',
      shooter: A1,
      target: E1,
      shotType: 'snapShot',
      fire: 0,
      from: at(0, 0),
      to: at(10, 0),
      muzzle: { x: TILE_VOXELS / 2, y: TILE_VOXELS / 2, z: WEAPON_VOXELS.standing - 0.5 },
      spread: fire.spread,
      // The Hit chance is that of a Snap shot from a weapon settled on no target before.
      hitChance: shotsOf(state).find((shot) => shot.shotType === 'snapShot')!.fires[0]!.hitChance,
      shots: [
        {
          at: fire.shots[0]!.at,
          hit: 'target',
          combatant: E1,
          piece: null,
          damage: 13,
          armorRemoved: 4,
          healthRemovedHundredths: 900,
          left: target.condition,
          fell: target.condition !== 'ableToFight',
        },
      ],
    });
    expect(fire.spread).toBeCloseTo(SNAP_SPREAD, 9);
    // A shot adds no exhaustion, and the number of Fires made is kept, from which the next random outcomes derive.
    expect(target.exhaustionHundredths).toBe(combatant(state, E1).exhaustionHundredths);
    expect(hit.shots).toBe(1);
  });

  it('a hit does what a hit of an attack of a Combat does', () => {
    for (const [armor, health, damage] of [
      [4, 12, 13],
      [0, 30, 7],
      [20, 30, 9],
      [2, 5, 11],
    ] as const) {
      const state = begunByHand(
        startedWith(
          field(),
          combatants(1, { effectiveWeaponDamage: 10 }),
          combatants(1, { currentHealth: health, effectiveArmor: armor }),
        ),
      );
      const hit = after(ordered(state, A1, shootAt(E1)), FIRST_FIRE, fixedShots(true, damage));
      const inCombat = resolveHit(
        { attacker: A1, damageBounds: BOUNDS, currentArmor: armor, currentHealthHundredths: health * 100 },
        fixedShots(true, damage)('seed', 0),
      );
      expect(firesOf(hit)[0]!.shots[0]).toMatchObject(inCombat);
      expect(combatant(hit, E1)).toMatchObject({
        currentArmor: armor - inCombat.armorRemoved,
        healthHundredths: health * 100 - inCombat.healthRemovedHundredths,
      });
    }
  });

  it('a shot that hits no Combatant changes neither a current armor nor a current health', () => {
    const state = begunByHand(startedWith(field(), combatants(1), combatants(1, { effectiveArmor: 4 })));
    const missed = after(ordered(state, A1, shootAt(E1)), FIRST_FIRE, MISSES);
    expect(combatant(missed, E1)).toMatchObject({ currentArmor: 4, healthHundredths: 3000 });
    expect(firesOf(missed)[0]!.shots).toEqual([
      {
        at: firesOf(missed)[0]!.shots[0]!.at,
        hit: 'nothing',
        combatant: null,
        piece: null,
        damage: null,
        armorRemoved: 0,
        healthRemovedHundredths: 0,
        left: null,
        fell: false,
      },
    ]);
  });

  it('a target at current health 0 is dead, has no Tactical order, and holds its Tile no longer', () => {
    const state = begunByHand(startedWith(field(), combatants(1), combatants(2, FRAIL)));
    const kneeling = ordered(ordered(state, A1, shootAt(E1)), E1, face('west', true, 'south'));
    const hit = after(kneeling, FIRST_FIRE, HITS);
    // The Tactical action it was making ended without taking effect.
    expect(combatant(hit, E1)).toMatchObject({
      condition: 'dead',
      healthHundredths: 0,
      order: null,
      action: null,
      tile: at(10, 0),
    });
    expect(firesOf(hit)[0]!.shots[0]).toMatchObject({ hit: 'target', left: 'dead', fell: true });
    expect(hit.stage).toBe('fight');
    // Another Combatant goes to the Tile it lies on.
    const over = after(ordered(hit, E2, goTo(at(10, 0))), 20 * STEPS.standard.straight, MISSES);
    expect(combatant(over, E2).tile).toEqual(at(10, 0));
    // It has no body: a shot at the Combatant behind it passes over where it lies.
    const through = after(ordered(hit, A1, shootAt(E2)), TEST_RIFLE.recover + SNAP_AIM + TICK, HITS);
    expect(firesOf(through).at(-1)!.shots[0]).toMatchObject({ hit: 'target', combatant: E2 });
  });

  it('Time, Effects together: two Fires in one Tick are both made, though each leaves the other shooter dead', () => {
    const state = begunByHand(startedWith(field(), combatants(1, FRAIL), combatants(1, FRAIL)));
    const both = ordered(ordered(state, A1, shootAt(E1)), E1, shootAt(A1));
    const ended = after(both, FIRST_FIRE, HITS);
    expect(
      firesOf(ended).map((fire) => [fire.shooter, fire.time, fire.shots[0]!.hit, fire.shots[0]!.left]),
    ).toEqual([
      [A1, FIRST_FIRE, 'target', 'dead'],
      [E1, FIRST_FIRE, 'target', 'dead'],
    ]);
    expect(ended.shots).toBe(2);
    // The checks of the end are made in their order, and Won comes first.
    expect(ended).toMatchObject({ stage: 'ended', outcome: 'Won', time: FIRST_FIRE });
  });

  it('pellets share the damage of the Weapon: each has the effective weapon damage divided by pellets', () => {
    const armed = (weaponDamage: number): TacticalCombatState =>
      begunByHand(
        scene(
          field(),
          [
            {
              tile: at(0, 0),
              setup: { weapon: TEST_SHOTGUN.weapon, effectiveWeaponDamage: weaponDamage },
              values: { carry: 'atHip' },
            },
          ],
          [{ tile: at(3, 0), setup: { attributes: { toughness: 2000 } } }],
        ),
      );
    for (const weaponDamage of [40, 10, 3]) {
      const state = armed(weaponDamage);
      const bounds = damageBounds(weaponDamage, gdrs.combatParameters, TEST_SHOTGUN.pellets!);
      expect(combatant(state, A1)).toMatchObject({
        leastDamage: bounds.lo,
        greatestDamage: Math.max(bounds.lo, bounds.hi),
        weaponDamage,
      });
      const fired = after(ordered(state, A1, shootAt(E1, 'hipShot')), TICK, fixedShots(true, bounds.lo));
      const shots = firesOf(fired)[0]!.shots;
      expect(shots).toHaveLength(8);
      // Each is a shot of its own with the effects of a shot.
      expect(shots.map((shot) => [shot.hit, shot.damage])).toEqual(shots.map(() => ['target', bounds.lo]));
      expect(combatant(fired, E1).healthHundredths).toBe(20000 - 8 * bounds.lo * 100);
    }
    // 40 / 8 = 5, from which the damage outcome ranges as that of an attack with a weapon damage of 5 does.
    expect(damageBounds(40, gdrs.combatParameters, 8)).toEqual(damageBounds(5, gdrs.combatParameters));
    // Where that leaves no whole number from lo to hi, the damage outcome is lo.
    const least = damageBounds(3, gdrs.combatParameters, 8);
    expect(least.hi).toBeLessThan(least.lo);
    const random = after(ordered(armed(3), A1, shootAt(E1, 'hipShot')), TICK);
    const struck = firesOf(random)[0]!.shots.filter((item) => item.combatant !== null);
    expect(struck.length).toBeGreaterThan(0);
    for (const shot of struck) {
      expect(shot.damage).toBe(least.lo);
    }
  });
});

describe('TCOMBAT: the Line of sight of a Combatant', () => {
  // Two Agents stand west of the line of Walls and face east; the first has the Doorway straight ahead. One Enemy
  // stands in the Doorway and faces south, and the other stands behind the Wall beside it and faces west.
  const state = scene(
    walled(),
    [{ tile: at(1, 1) }, { tile: at(1, 3) }],
    [
      { tile: at(4, 1), values: { facing: 'south' } },
      { tile: at(4, 0), values: { facing: 'west' } },
    ],
  );
  /**
   * By the rule, for a Combatant without a Lean: it has in sight a Tile that lies in front of it and is not hidden
   * from the Tile it stands on.
   */
  const inSight = (id: string, tile: TilePosition): boolean => {
    const seer = combatant(state, id);
    return inFront(seer.tile, seer.facing, tile) && wouldHaveInSight(state.map, seer.tile, tile);
  };
  /** What `getSightTiles` returns: each Tile in sight, with how many of those asked about have it in sight. */
  const tilesOf = (who: unknown, of: TacticalCombatState = state): { tile: TilePosition; count: number }[] =>
    (sightTiles(CONTENT, of, who) as readonly SightTile[]).map(({ tile, count }) => ({ tile, count }));
  const has = (tiles: readonly { tile: TilePosition }[], x: number, y: number): boolean =>
    tiles.some((item) => item.tile.x === x && item.tile.y === y);

  it('getSightTiles: each Tile in sight of a Combatant or a side, with how many of them have it in sight', () => {
    /** By the rule, for Combatants without a Lean: the Tiles in sight of them, each with how many have it in sight. */
    const expected = (ids: readonly string[]): { tile: TilePosition; count: number }[] =>
      allTiles(state.map)
        .map((tile) => ({ tile, count: ids.filter((id) => inSight(id, tile)).length }))
        .filter((item) => item.count > 0);
    const one = tilesOf({ combatant: A1 });
    expect(one).toEqual(expected([A1]));
    // A Tile behind its back does not lie in front of it, so it is not in sight; the Tile beyond the Doorway is; and
    // a Tile behind the Wall that lies in front of it is hidden from it.
    expect(inFront(at(1, 1), 'east', at(0, 1))).toBe(false);
    expect(has(one, 0, 1)).toBe(false);
    expect(one).toContainEqual({ tile: at(4, 1), count: 1 });
    expect(inFront(at(1, 1), 'east', at(4, 0))).toBe(true);
    expect(has(one, 4, 0)).toBe(false);
    const side = tilesOf({ side: 'agents' });
    expect(side).toEqual(expected([A1, A2]));
    // Both have the Tile between them and the Wall in sight, and only the first a Tile of its own row beyond the
    // Doorway.
    expect(side).toContainEqual({ tile: at(3, 2), count: 2 });
    expect(side).toContainEqual({ tile: at(8, 1), count: 1 });
    // A Combatant that is not Able to fight has nothing in sight.
    const fallen = withValues(state, A2, { healthHundredths: 0 });
    expect(tilesOf({ side: 'agents' }, fallen)).toEqual(tilesOf({ combatant: A1 }));
    expect(tilesOf({ combatant: A2 }, fallen)).toEqual([]);
  });

  it('getSightTiles is asked for one Combatant or for one side', () => {
    expect(reasonOf(sightTiles(CONTENT, state, { combatant: 'agents-9' }))).toBe('unknown_combatant');
    for (const who of [null, {}, { side: 'north' }, { side: 'agents', combatant: A1 }]) {
      expect(reasonOf(sightTiles(CONTENT, state, who))).toBe('malformed_input');
    }
  });

  it('Sight lines: each opponent Able to fight that a Combatant has in sight or that has it in sight, with which holds', () => {
    // The first Agent has the Enemy in the Doorway in sight, which looks south and so has only the second Agent in
    // sight.
    expect(sightLines(CONTENT, state, A1)).toEqual([{ combatant: E1, hasInSight: true, inSightOf: false }]);
    expect(sightLines(CONTENT, state, E1)).toEqual([
      { combatant: A1, hasInSight: false, inSightOf: true },
      { combatant: A2, hasInSight: inSight(E1, at(1, 3)), inSightOf: inSight(A2, at(4, 1)) },
    ]);
    // Once that Enemy faces west, each has the other in sight.
    const facing = withValues(state, E1, { facing: 'west' });
    expect(sightLines(CONTENT, facing, A1)).toEqual([{ combatant: E1, hasInSight: true, inSightOf: true }]);
    // The Wall hides the other Enemy and the first Agent from each other.
    const ofOther = sightLines(CONTENT, state, E2) as readonly SightLine[];
    expect(ofOther.map((line) => line.combatant)).not.toContain(A1);
    // A Combatant that is not Able to fight has none, and is in none.
    expect(sightLines(CONTENT, withValues(state, E1, { healthHundredths: 0 }), A1)).toEqual([]);
    expect(sightLines(CONTENT, withValues(state, A1, { healthHundredths: 0 }), A1)).toEqual([]);
    expect(reasonOf(sightLines(CONTENT, state, 'agents-9'))).toBe('unknown_combatant');
  });

  describe('with a Lean', () => {
    // The Agent stands behind the north end of the Wall on (3,2) and faces east; the Enemy stands along the Wall on
    // (5,3) and faces north-west.
    const map = walledFrom();
    const behind = scene(
      map,
      [{ tile: at(3, 2), values: { facing: 'east' } }],
      [{ tile: at(5, 3), values: { facing: 'northWest' } }],
    );
    const leaning = withValues(behind, A1, { lean: 'north' });

    it('a Combatant looks also from the Tile toward which it leans, and so has the Tiles along the Wall in sight', () => {
      expect(wouldHaveInSight(map, at(3, 2), at(5, 3))).toBe(false);
      expect(wouldHaveInSight(map, at(3, 1), at(5, 3))).toBe(true);
      expect(has(tilesOf({ combatant: A1 }, behind), 5, 3)).toBe(false);
      expect(has(tilesOf({ combatant: A1 }, leaning), 5, 3)).toBe(true);
      // What lies in front of it is counted from the Tile it stands on: the Tile toward which it leans does not.
      expect(has(tilesOf({ combatant: A1 }, leaning), 3, 1)).toBe(false);
      // Every Tile it had in sight before, it still has in sight.
      for (const { tile } of tilesOf({ combatant: A1 }, behind)) {
        expect(has(tilesOf({ combatant: A1 }, leaning), tile.x, tile.y)).toBe(true);
      }
    });

    it('and is in sight from them: a Combatant has another in sight when it has the Tile toward which that one leans in sight', () => {
      expect(sightLines(CONTENT, behind, A1)).toEqual([]);
      expect(sightLines(CONTENT, leaning, A1)).toEqual([
        { combatant: E1, hasInSight: true, inSightOf: true },
      ]);
      expect(sightLines(CONTENT, leaning, E1)).toEqual([
        { combatant: A1, hasInSight: true, inSightOf: true },
      ]);
      // Once the Enemy looks away, only the Agent still has it in sight, and the Sight line between them stays.
      const away = withValues(leaning, E1, { facing: 'east' });
      expect(sightLines(CONTENT, away, A1)).toEqual([{ combatant: E1, hasInSight: true, inSightOf: false }]);
    });
  });

  it('during the Aim of a Scoped shot only the Tiles near the direction to the target lie in front of the shooter', () => {
    const scoped = begunByHand(
      scene(
        field(),
        [{ tile: at(0, 3), setup: { weapon: TEST_SCOPED_RIFLE.weapon }, values: { carry: 'raised' } }],
        [{ tile: at(10, 3) }],
      ),
    );
    const wide = tilesOf({ combatant: A1 }, scoped);
    const aiming = after(ordered(scoped, A1, shootAt(E1, 'scopedShot')), TICK);
    expect(combatant(aiming, A1).action).toMatchObject({ kind: 'aim', shotType: 'scopedShot' });
    const narrow = tilesOf({ combatant: A1 }, aiming);
    expect(narrow).toEqual(
      allTiles(scoped.map)
        .filter((tile) => inFrontScoped(at(0, 3), at(10, 3), tile, RULES.scopedSightAngle / 100))
        .map((tile) => ({ tile, count: 1 })),
    );
    expect(narrow.length).toBeLessThan(wide.length);
    expect([has(narrow, 0, 3), has(narrow, 10, 3), has(narrow, 10, 5)]).toEqual([true, true, true]);
    expect([has(wide, 10, 7), has(narrow, 10, 7), has(narrow, 2, 2)]).toEqual([true, false, false]);
    // The Aim of another Shot type narrows nothing, and neither does the Scoped shot once its Aim is over.
    const snap = after(ordered(scoped, A1, shootAt(E1, 'snapShot')), TICK);
    expect(tilesOf({ combatant: A1 }, snap)).toEqual(wide);
    const over = after(aiming, aimTime(RULES, TEST_SCOPED_RIFLE, 'scopedShot') + TICK, MISSES);
    expect(firesOf(over)).toHaveLength(1);
    expect(tilesOf({ combatant: A1 }, over)).toEqual(wide);
  });
});

describe('TCOMBAT: the shots a Combatant would have from a Tile', () => {
  // The Agent stands at (0,0) and faces east; the two Enemies stand at (10,0) and (10,3) and face west.
  const state = withValues(begunByHand(started(field(), 1, 2)), E2, { tile: at(10, 3) });

  it('for each opponent to which it would have a Line of fire, each Shot type its Weapon handling offers', () => {
    const shots = shotsOf(state);
    expect(shots.map((shot) => [shot.target, shot.shotType])).toEqual(
      [E1, E2].flatMap((target) => TEST_RIFLE.shotTypes.map((shotType) => [target, shotType])),
    );
    const snap = shots[1]!;
    expect(snap).toEqual({
      target: E1,
      shotType: 'snapShot',
      aimTime: 30,
      time: 30 + TICK + TEST_RIFLE.recover,
      fires: [{ spread: snap.fires[0]!.spread, hitChance: snap.fires[0]!.hitChance }],
      distance: 10,
      unseenAttacker: false,
      leastDamage: BOUNDS.lo,
      greatestDamage: BOUNDS.hi,
    });
    expect(snap.fires[0]!.spread).toBeCloseTo(SNAP_SPREAD, 9);
    // The time of the Aim, and the Spread and the Hit chance of each of its Fires.
    expect(shots.slice(0, 4).map((shot) => [shot.aimTime, shot.fires.length])).toEqual([
      [0, 1],
      [30, 1],
      [90, 1],
      [30, 3],
    ]);
    const burst = shots[3]!.fires;
    expect(burst.map((fire) => fire.spread)).toEqual(
      fireSpreads(RULES, TEST_RIFLE, 'burst', ANEW).map(({ spread }) => spread),
    );
    // The narrower the Spread, the greater the Hit chance.
    expect(shots[2]!.fires[0]!.hitChance).toBeGreaterThan(shots[1]!.fires[0]!.hitChance);
    expect(shots[1]!.fires[0]!.hitChance).toBeGreaterThan(shots[0]!.fires[0]!.hitChance);
    expect(burst[0]!.hitChance).toBeGreaterThan(burst[2]!.hitChance);
    // The distance is rounded down.
    expect(shots.find((shot) => shot.target === E2)!.distance).toBe(10);
    expect(shotsOf(state, at(0, 3)).find((shot) => shot.target === E1)!.distance).toBe(10);
  });

  it('the body of another Combatant in the way leaves no Line of fire', () => {
    // The second Enemy stands on the Tile east of the Agent, in the row of the first, and hides all of it.
    const row = withValues(state, E2, { tile: at(1, 0) });
    expect(new Set(shotsOf(row).map((shot) => shot.target))).toEqual(new Set([E2]));
  });

  it('the Weapon handling of the Combatant decides the Shot types', () => {
    const armed = begunByHand(
      startedWith(field(), combatants(1, { weapon: TEST_CARBINE.weapon }), combatants(1)),
    );
    expect(shotsOf(armed).map((shot) => shot.shotType)).toEqual(['hipShot', 'snapShot']);
    expect(shotsOf(armed)[1]!.aimTime).toBe(TEST_CARBINE.aimHalfTime);
  });

  it('Unseen attacker: where the shooter would stand on a Tile that does not lie in front of the target', () => {
    const away = withValues(state, E1, { facing: 'east' });
    expect(shotsOf(away)[1]!.unseenAttacker).toBe(true);
    expect(shotsOf(away)[1]!.fires[0]!.spread).toBeCloseTo(SNAP_SPREAD * 0.85, 9);
    expect(shotsOf(state)[1]!.unseenAttacker).toBe(false);
    // A Tile in front of one that faces south-west, and one that is not.
    const turned = withValues(state, E1, { facing: 'southWest' });
    expect(inFront(at(10, 0), 'southWest', at(6, 4))).toBe(true);
    expect(inFront(at(10, 0), 'southWest', at(6, 0))).toBe(true);
    expect(inFront(at(10, 0), 'southWest', at(11, 2))).toBe(false);
    expect(shotsOf(turned, at(6, 4))[0]!.unseenAttacker).toBe(false);
    expect(shotsOf(turned, at(11, 2))[0]!.unseenAttacker).toBe(true);
  });

  it('the Spreads: with the weapon settled as it is on its own Tile, and settled on no target elsewhere', () => {
    const settled = after(ordered(state, A1, shootAt(E1)), FIRST_FIRE + TEST_RIFLE.recover, MISSES);
    expect(combatant(settled, A1).settled!.spread).toBeCloseTo(SNAP_SPREAD + 3, 9);
    expect(shotsOf(settled)[1]!.fires[0]!.spread).toBeCloseTo(aimed(SNAP_SPREAD + 3, 30), 9);
    // To the hip the weapon has to be brought first, which unsettles it.
    expect(shotsOf(settled)[0]!.fires[0]!.spread).toBeCloseTo(14, 9);
    expect(shotsOf(settled, at(0, 1))[1]!.fires[0]!.spread).toBeCloseTo(SNAP_SPREAD, 9);
    // The Unsteadiness it has on its own Tile, and an Unsteadiness of 1 elsewhere.
    const stepTime = STEPS.sprint.straight;
    const run = after(ordered(state, A1, goTo(at(1, 0), 'sprint')), stepTime + 9);
    expect(shotsOf(run)[0]!.fires[0]!.spread).toBeCloseTo(14 * unsteadinessOf(RULES, 'sprint', 9 + TICK), 9);
    expect(shotsOf(run, at(2, 0))[0]!.fires[0]!.spread).toBe(14);
  });

  it('with its body as it is: a Kneeling shooter settles faster, and a Lean reaches past a corner', () => {
    const kneeling = withValues(state, A1, { kneeling: true });
    expect(shotsOf(kneeling)[1]!.fires[0]!.spread).toBeCloseTo(1.5 + 12.5 * 0.5 ** 1.5, 9);
    expect(shotsOf(kneeling, at(2, 2))[1]!.fires[0]!.spread).toBeCloseTo(1.5 + 12.5 * 0.5 ** 1.5, 9);
    // Behind the end of a Wall, a Lean past it gives the shots that the Tile itself does not, but for the Hip shot,
    // since the hips stay behind the Wall.
    const behind = begunByHand(
      scene(walledFrom(), [{ tile: at(3, 2), values: { facing: 'east' } }], [{ tile: at(7, 2) }]),
    );
    expect(shotsOf(behind)).toEqual([]);
    const leaning = withValues(behind, A1, { lean: 'north' });
    expect(shotsOf(leaning).map((shot) => shot.shotType)).toEqual(NOT_FROM_HIP);
    expect(shotsOf(leaning).every((shot) => shot.target === E1)).toBe(true);
    expect(shotsOf(leaning, at(3, 3))).toEqual([]);
  });

  it('none at an opponent to which it would have no Line of fire, and none for a Combatant not Able to fight', () => {
    const hidden = scene(walled(), [{ tile: at(1, 1) }], [{ tile: at(4, 4) }]);
    expect(shotsOf(hidden)).toEqual([]);
    expect(shotsOf(hidden, at(3, 4))).toEqual([]);
    expect(shotsOf(hidden, at(5, 1)).length).toBeGreaterThan(0);
    expect(shotsOf(withValues(state, A1, { healthHundredths: 0 }))).toEqual([]);
    const alone = withValues(withValues(state, E1, { healthHundredths: 0 }), E2, { healthHundredths: 0 });
    expect(shotsOf(alone)).toEqual([]);
    expect(reasonOf(tacticalShots(CONTENT, state, 'agents-9', at(0, 0)))).toBe('unknown_combatant');
    expect(reasonOf(tacticalShots(CONTENT, state, A1, at(99, 0)))).toBe('malformed_input');
  });
});

describe('TCOMBAT: the Voxels in the Line of fire of a Combatant', () => {
  const voxelsOf = (state: TacticalCombatState, id = A1): readonly CombatantVoxelsOfFire[] =>
    tacticalVoxelsOfFire(CONTENT, state, id) as readonly CombatantVoxelsOfFire[];
  const of = (voxels: readonly CombatantVoxelsOfFire[], id: string): CombatantVoxelsOfFire =>
    voxels.find((item) => item.combatant === id)!;
  const heights = (corners: readonly number[]): number[] => corners.filter((_, place) => place % 3 === 2);

  it('in the open every Voxel turned toward the weapon is in it, of either side', () => {
    const state = begunByHand(
      scene(field(), [{ tile: at(0, 0) }, { tile: at(5, 3) }], [{ tile: at(10, 0) }, { tile: at(10, 4) }]),
    );
    const voxels = voxelsOf(state);
    expect(voxels.map((item) => item.combatant)).toEqual([A2, E1, E2]);
    for (const { reached, hidden } of voxels) {
      expect(reached.length).toBeGreaterThan(0);
      expect(hidden).toEqual([]);
    }
  });

  it('behind a Half-wall only what stands over it is in it, and a shot at each Voxel tells the same', () => {
    const state = begunByHand(
      scene(
        withPiece(field(), at(10, 0), 'west', 'half_wall'),
        [{ tile: at(0, 0), values: { carry: 'raised' } }],
        [{ tile: at(10, 0) }],
      ),
    );
    const { reached, hidden } = of(voxelsOf(state), E1);
    expect(Math.min(...heights(reached))).toBeGreaterThan(Math.min(...heights(hidden)));
    expect(Math.max(...heights(hidden))).toBeLessThanOrEqual(HALF_WALL_TOP);
    const ground = groundOf(state.map, [], GROUND_RULES, [], PIECES);
    const weapon = weaponOn(ground, at(0, 0), UPRIGHT, 'east');
    const { facing } = combatant(state, E1);
    const figure = figureIndex({ build: 'uniform', hold: 'longWeapon', carry: combatant(state, E1).carry });
    const body = bodyOn(ground, at(10, 0), { ...UPRIGHT, figure }, facing);
    const stopsAtBody = (corners: readonly number[]): Set<boolean> => {
      const met = new Set<boolean>();
      for (let place = 0; place < corners.length; place += 3) {
        const line = {
          dx: corners[place]! + 0.5 - weapon.x,
          dy: corners[place + 1]! + 0.5 - weapon.y,
          dz: corners[place + 2]! + 0.5 - weapon.z,
        };
        met.add(traceShot(ground.fire, weapon, line, [body]).stop.kind === 'body');
      }
      return met;
    };
    expect([...stopsAtBody(reached)]).toEqual([true]);
    expect([...stopsAtBody(hidden)]).toEqual([false]);
  });

  it('whoever stands in the way hides those behind them, and is told as in it themselves', () => {
    const state = begunByHand(
      scene(field(), [{ tile: at(0, 0) }, { tile: at(9, 0) }], [{ tile: at(10, 0) }]),
    );
    const voxels = voxelsOf(state);
    expect(of(voxels, A2).hidden).toEqual([]);
    const behind = of(voxels, E1);
    expect(behind.hidden.length).toBeGreaterThan(behind.reached.length);
  });

  it('there is nobody for one who is not Able to fight, nor any Voxel of others who are not', () => {
    const state = begunByHand(
      scene(field(), [{ tile: at(0, 0) }, { tile: at(5, 3) }], [{ tile: at(10, 0) }]),
    );
    expect(voxelsOf(withValues(state, A1, { healthHundredths: 0 }))).toEqual([]);
    const fallen = voxelsOf(withValues(state, A2, { healthHundredths: 0 }));
    expect(fallen.map((item) => item.combatant)).toEqual([E1]);
    expect(reasonOf(tacticalVoxelsOfFire(CONTENT, state, 'agents-9'))).toBe('unknown_combatant');
  });
});

describe('TCOMBAT: the outlook a Combatant would have on a Tile', () => {
  const outlookOf = (state: TacticalCombatState, tile: TilePosition, id = A1): TacticalOutlook =>
    tacticalOutlook(CONTENT, state, id, tile) as TacticalOutlook;

  it('the sides of the Tile: the top of the Piece on each, and whether the rules allow a Lean out across it', () => {
    let map = withPiece(field(), at(5, 3), 'north', 'half_wall');
    map = withPiece(map, at(5, 3), 'east', 'wall');
    map = withObject(map, at(5, 4));
    const state = begunByHand(started(map, 1, 1));
    expect(outlookOf(state, at(5, 3)).sides).toEqual({
      north: { top: HALF_WALL_TOP, leanOut: false },
      east: { top: WALL_TOP, leanOut: false },
      south: { top: SANDBAGS_TOP, leanOut: false },
      west: { top: 0, leanOut: true },
    });
    // At the rim of the Combat map no side has a Piece, and no Lean out goes past it.
    expect(outlookOf(state, at(0, 0)).sides).toEqual({
      north: { top: 0, leanOut: false },
      east: { top: 0, leanOut: true },
      south: { top: 0, leanOut: true },
      west: { top: 0, leanOut: false },
    });
  });

  it('each opponent that would have a Line of fire to it, with the share of its body that one would see', () => {
    const map = withObject(field(), at(4, 0));
    const state = begunByHand(
      scene(
        map,
        [{ tile: at(0, 0) }],
        [{ tile: at(10, 0) }, { tile: at(10, 4), values: { facing: 'east' } }],
      ),
    );
    const open = outlookOf(state, at(0, 3)).sighted;
    expect(open.map((item) => [item.combatant, item.inFrontOfIt])).toEqual([
      [E1, true],
      [E2, false],
    ]);
    expect(open[0]!.share).toBeCloseTo(1, 6);
    // Behind the Sandbags the first Enemy sees less of it, and of a Kneeling body less still.
    const behind = outlookOf(state, at(3, 0)).sighted;
    expect(behind[0]!.share).toBeLessThan(open[0]!.share);
    const kneeling = outlookOf(withValues(state, A1, { kneeling: true }), at(3, 0)).sighted;
    expect(kneeling[0]!.share).toBeLessThan(behind[0]!.share);
    for (const item of [...open, ...behind, ...kneeling]) {
      expect(item.share).toBeGreaterThan(0);
      expect(item.share).toBeLessThanOrEqual(1);
    }
    // One that would have no Line of fire to it is not among them.
    const hidden = begunByHand(scene(walled(), [{ tile: at(1, 1) }], [{ tile: at(4, 4) }]));
    expect(outlookOf(hidden, at(1, 1)).sighted).toEqual([]);
    expect(outlookOf(hidden, at(5, 1)).sighted.map((item) => item.combatant)).toEqual([E1]);
    // A Combatant that is not Able to fight sees nothing.
    const fallen = withValues(state, E1, { healthHundredths: 0 });
    expect(outlookOf(fallen, at(0, 3)).sighted.map((item) => item.combatant)).toEqual([E2]);
    expect(reasonOf(tacticalOutlook(CONTENT, state, 'agents-9', at(0, 0)))).toBe('unknown_combatant');
    expect(reasonOf(tacticalOutlook(CONTENT, state, A1, at(99, 0)))).toBe('malformed_input');
  });
});

describe('TCOMBAT: what the rules hold of the body and the weapon of each Combatant', () => {
  const A3 = 'agents-3';
  const bodyOf = (state: TacticalCombatState, id = A1): TacticalBody =>
    bodiesOf(state).find((body) => body.combatant === id)!;

  /** Agent 1 in the open, Agent 2 behind a Half-wall, Agent 3 behind Sandbags, and an Enemy east of Agent 1. */
  const stood = (): TacticalCombatState => {
    let map = withPiece(field(), at(5, 3), 'north', 'half_wall');
    map = withObject(map, at(5, 6));
    return begunByHand(
      scene(
        map,
        [
          { tile: at(0, 0), values: { facing: 'east' } },
          { tile: at(5, 3), values: { facing: 'north' } },
          { tile: at(5, 5), values: { facing: 'south' } },
        ],
        [{ tile: at(10, 0), values: { facing: 'west' } }],
      ),
    );
  };

  /** A state with a helmet on every Combatant. */
  const withHelmets = (state: TacticalCombatState): TacticalCombatState => ({
    ...state,
    combatants: state.combatants.map((item) => ({ ...item, effectiveArmor: 20 })),
  });

  /** The state at the first Tick from a state on at which Agent 1 makes a Tactical action of a kind. */
  const doing = (
    state: TacticalCombatState,
    kind: 'step' | 'aim' | 'fire' | 'recover',
  ): TacticalCombatState => {
    let now = state;
    for (let tick = 0; tick < 600 && combatant(now, A1).action?.kind !== kind; tick += 1) {
      now = after(now, TICK, MISSES);
    }
    expect(combatant(now, A1).action).toMatchObject({ kind });
    return now;
  };

  it('Bodies: how high its body is, and whether it kneels up, or would while Kneeling on its Tile', () => {
    const bare = stood();
    const state = withHelmets(bare);
    // One for each Combatant, in their order.
    expect(bodiesOf(state).map((body) => body.combatant)).toEqual(state.combatants.map((item) => item.id));
    // In the open a body is 27 Voxels high, and a Kneeling Combatant would not kneel up.
    expect(BODY_HEIGHTS).toEqual({ standing: 27, kneeling: 17, kneelingUp: 20, low: 12 });
    expect(bodyOf(state)).toMatchObject({ height: BODY_HEIGHTS.standing, kneelsUp: false });
    // Without a helmet it is a Voxel lower.
    expect(bodyOf(bare).height).toBe(BODY_HEIGHTS.standing - 1);
    // Beside a Half-wall, of whose Voxel columns the 12th Voxel from the ground stops a shot and the 15th does not, a
    // Kneeling Combatant kneels up. Beside Sandbags, which are lower than 12 Voxels, it does not.
    expect(HALF_WALL_TOP).toBeGreaterThanOrEqual(12);
    expect(HALF_WALL_TOP).toBeLessThan(15);
    expect(SANDBAGS_TOP).toBeLessThan(12);
    expect(bodyOf(state, A2)).toMatchObject({ height: BODY_HEIGHTS.standing, kneelsUp: true });
    expect(bodyOf(state, A3).kneelsUp).toBe(false);
    // The body of a Kneeling Combatant is 17 Voxels high, and 20 where it kneels up.
    const kneeling = withValues(withValues(state, A1, { kneeling: true }), A2, { kneeling: true });
    expect(bodyOf(kneeling).height).toBe(BODY_HEIGHTS.kneeling);
    expect(bodyOf(kneeling, A2).height).toBe(BODY_HEIGHTS.kneelingUp);
    expect(bodyOf(withValues(state, A3, { lean: 'east' }), A3).height).toBe(BODY_HEIGHTS.standing);
  });

  it('Kneeling up: a Kneeling Combatant kneels up under the sill of a Wall with window, while a Voxel column under its pane stands', () => {
    // The Fixture Wall with window stops a shot up to its sill and from its lintel up, and its pane between them stops
    // none: of each Voxel column under the pane the 12th Voxel from the ground stops a shot and the 15th does not. Of
    // a Wall both do.
    expect(HALF_WALL_TOP).toBeGreaterThanOrEqual(12);
    expect(HALF_WALL_TOP).toBeLessThan(15);
    expect(LINTEL_FROM).toBeGreaterThanOrEqual(15);
    const edge = edgeOf(at(5, 3), 'north');
    const map = withPiece(
      withPiece(field(), at(5, 3), 'north', 'wall_with_window'),
      at(5, 6),
      'north',
      'wall',
    );
    const state = withHelmets(
      begunByHand(
        scene(map, [{ tile: at(0, 0) }, { tile: at(5, 3) }, { tile: at(5, 6) }], [{ tile: at(10, 0) }]),
      ),
    );
    expect(bodyOf(state, A2).kneelsUp).toBe(true);
    expect(bodyOf(withValues(state, A2, { kneeling: true }), A2).height).toBe(BODY_HEIGHTS.kneelingUp);
    expect(bodyOf(state, A3).kneelsUp).toBe(false);
    expect(bodyOf(withValues(state, A3, { kneeling: true }), A3).height).toBe(BODY_HEIGHTS.kneeling);
    // Once every Voxel column under the pane is broken, the posts beside it are left, which stop a shot at both.
    const underPane = PIECES.form('wall_with_window')
      .voxels.columns.filter(({ l }) => l >= 2 && l < 13)
      .map(({ column }) => column);
    const opened = { ...state, broken: [{ edge, columns: underPane }] };
    expect(bodyOf(opened, A2).kneelsUp).toBe(false);
  });

  it('Unsteadiness: that of its Step type while it makes a Step, and 1 for a Combatant that has made none', () => {
    const state = stood();
    expect(bodiesOf(state).map((body) => body.unsteadiness)).toEqual([1, 1, 1, 1]);
    const stepping = doing(ordered(state, A1, goTo(at(0, 2), 'sprint')), 'step');
    expect(bodyOf(stepping).unsteadiness).toBe(unsteadinessOf(RULES, 'sprint', 0));
    expect(bodyOf(stepping).unsteadiness).toBeGreaterThan(1);
    expect(bodyOf(stepping, A2).unsteadiness).toBe(1);
  });

  it('Aim point: from the start of an Aim to the end of the Recover after it, while its target is Able to fight', () => {
    const state = stood();
    expect(bodiesOf(state).every((body) => body.aimPoint === null)).toBe(true);
    const aiming = doing(ordered(state, A1, shootAt(E1)), 'aim');
    // It lies on the body of its target, as far forward as the middle of that body.
    const point = bodyOf(aiming).aimPoint!;
    expect(Math.abs(point.x - (10 * TILE_VOXELS + TILE_VOXELS / 2))).toBeLessThan(0.5);
    expect(Math.abs(point.y - TILE_VOXELS / 2)).toBeLessThan(TILE_VOXELS / 2);
    expect(point.z).toBeGreaterThan(0);
    expect(point.z).toBeLessThan(BODY_HEIGHTS.standing);
    // Reading it draws no random outcome: the same state gives the same point.
    expect(bodyOf(aiming).aimPoint).toEqual(point);
    expect(bodyOf(aiming, E1).aimPoint).toBeNull();
    expect(bodyOf(withValues(aiming, E1, { healthHundredths: 0 })).aimPoint).toBeNull();
    expect(bodyOf(withValues(aiming, E1, { healthHundredths: 0 })).spread).toBeNull();
    // The Fire after the Aim is made at that target too, and its Kick leaves the Recover a wider Spread.
    const firing = doing(aiming, 'fire');
    expect(bodyOf(firing).aimPoint).not.toBeNull();
    const recovering = doing(firing, 'recover');
    expect(bodyOf(recovering).aimPoint).not.toBeNull();
    expect(bodyOf(recovering).spread!).toBeGreaterThan(bodyOf(firing).spread!);
    const recovered = after(recovering, combatant(recovering, A1).action!.ends - recovering.time, MISSES);
    expect(bodyOf(recovered)).toMatchObject({ aimPoint: null, spread: null });
    // What is not the state of a Tactical combat is rejected.
    expect(reasonOf(tacticalBodies(CONTENT, {}))).toBe('malformed_input');
  });

  it('Spread: that which a Fire at the target of its Aim would give a shot in this Tick', () => {
    const aiming = doing(ordered(stood(), A1, shootAt(E1)), 'aim');
    // A Sprint step one Tick ago leaves it unsteady, and with its target facing away it is an Unseen attacker.
    const unsteady = withValues(
      withValues(aiming, A1, { lastStep: { stepType: 'sprint', at: aiming.time - TICK } }),
      E1,
      {
        facing: 'east',
      },
    );
    const spread = bodyOf(unsteady).spread!;
    expect(spread).toBeGreaterThan(combatant(unsteady, A1).settled!.spread);
    expect(bodyOf(unsteady, E1).spread).toBeNull();
    // A Fire that takes effect in this Tick in place of the Aim records that Spread for its shot.
    const firing = withValues(unsteady, A1, {
      action: {
        kind: 'fire',
        started: unsteady.time,
        ends: unsteady.time + TICK,
        target: E1,
        shotType: 'snapShot',
        fire: 0,
      },
    });
    expect(firesOf(after(firing, TICK, MISSES)).at(-1)!.spread).toBe(spread);
  });

  it('Spreads of an Aim: that in the Tick in which it started, and that which its first Fire then has', () => {
    // Its last Step leaves it unsteady, so that the Spread narrows with the Unsteadiness too.
    const ready = withValues(stood(), A1, {
      carry: 'raised',
      facing: 'east',
      lastStep: { stepType: 'sprint', at: 0 },
    });
    const aiming = after(ordered(ready, A1, shootAt(E1)), TICK);
    const { action } = combatant(aiming, A1);
    expect(action).toMatchObject({ kind: 'aim', started: ready.time });
    const { aim, spread } = bodyOf(aiming);
    // A Fire in the Tick in which the Aim started would have had the Spread that the Aim started from.
    const firing = withValues(ready, A1, {
      action: {
        kind: 'fire',
        started: ready.time,
        ends: ready.time + TICK,
        target: E1,
        shotType: 'snapShot',
        fire: 0,
      },
    });
    expect(aim!.startSpread).toBe(bodyOf(firing).spread);
    expect(spread!).toBeLessThan(aim!.startSpread!);
    expect(aim!.fireSpread).toBeLessThan(spread!);
    const fired = after(aiming, action!.ends - aiming.time, MISSES);
    expect(combatant(fired, A1).action).toMatchObject({ kind: 'fire', fire: 0 });
    expect(bodyOf(fired).spread!).toBeCloseTo(aim!.fireSpread, 9);
    expect(bodyOf(fired).aim).toBeNull();
  });
});
