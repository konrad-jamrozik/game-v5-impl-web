/**
 * Tests of TDETECT, how each side of a Tactical combat comes to know of the Combatants of the other, and of TCOMBAT:
 * Contacts, what each side may do with what it knows.
 *
 * The scenes turn the Tactical AI of both sides off, so that each Combatant does only what an Order input has it do, and
 * nothing strains them.
 */
import { describe, expect, it } from 'vite-plus/test';
import type { CombatMap, TilePosition } from '../../src/engine/mechanics/tactical-combat/map.ts';
import { shotPicture } from '../../src/engine/mechanics/tactical-combat/shooting.ts';
import {
  bareDetectionChance,
  detectionChance,
} from '../../src/engine/mechanics/tactical-combat/detection.ts';
import { TICK, TIME_UNIT } from '../../src/engine/mechanics/tactical-combat/shots.ts';
import {
  sightTiles,
  startTacticalCombat,
  tacticalShots,
  type SightTile,
  type TacticalShotOption,
} from '../../src/engine/mechanics/tactical-combat/tactical-combat.ts';
import { simOf } from '../../src/engine/mechanics/tactical-combat/tactical-sim.ts';
import type {
  TacticalCombatState,
  TacticalLogEntry,
} from '../../src/engine/mechanics/tactical-combat/tactical-state.ts';
import { isRejection } from '../../src/engine/result.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import { gdrs } from '../helpers/game.ts';
import {
  CONTENT,
  DETECTION,
  RULES,
  SEED,
  TEST_FRAG,
  TEST_RIFLE,
  after,
  at,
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
  withPiece,
  withValues,
  type Placed,
  STEPS,
} from '../helpers/tactical-combat.ts';

const A1 = 'agents-1';
const E1 = 'enemies-1';
const MISSES = fixedShots(false);

/** A fight that is not in Plain view, in which no Tactical AI decides. */
const hidden = (
  map: CombatMap,
  agents: readonly Placed[],
  enemies: readonly Placed[],
  detectionParameters = DETECTION,
  seed = SEED,
): TacticalCombatState =>
  begunByHand(scene(map, agents, enemies, seed, CONTENT, { plainView: false, detectionParameters }));

/** A Combat map with a line of Walls on the east side of a column, from one row down to another. */
function wallsEast(map: CombatMap, column: number, from: number, to: number): CombatMap {
  let walls = map;
  for (let y = from; y <= to; y += 1) {
    walls = withPiece(walls, at(column, y), 'east', 'wall');
  }
  return walls;
}

/** A Combat map with such a line from rim to rim, which has a closed Door in its last row. */
const closedOff = (map: CombatMap, column: number): CombatMap =>
  withPiece(wallsEast(map, column, 0, map.height - 2), at(column, map.height - 1), 'east', 'door');

type ContactEntry = Extract<TacticalLogEntry, { kind: 'contact' }>;

const contactsOf = (state: TacticalCombatState): ContactEntry[] =>
  state.log.filter((entry): entry is ContactEntry => entry.kind === 'contact');

/**
 * Takes a fight on until something holds, at most `most` Ticks, and gives the state after each Tick of it, the last one
 * last.
 */
function until(state: TacticalCombatState, holds: (now: TacticalCombatState) => boolean, most = 2000) {
  let now = state;
  for (let tick = 0; tick < most && !holds(now); tick += 1) {
    now = after(now, TICK, MISSES);
  }
  expect(holds(now)).toBe(true);
  return now;
}

const isSpotted = (id: string) => (now: TacticalCombatState) => combatant(now, id).spotted;

describe('TDETECT: Noticing', () => {
  // The Agent looks east over open ground. They notice an opponent whose Stealth is their Perception from 16 Tiles away
  // while that one makes no Step, from 20 as they make a Standard step, and from 25 as they make a Sprint step.
  const watcher: Placed = { tile: at(0, 3), values: { facing: 'east' } };
  const still = (x: number): Placed => ({ tile: at(x, 3), values: { facing: 'south' } });

  /** A fight on a field 32 Tiles wide, with the first seed with which the Agent has not noticed the Enemy after a Tick. */
  function overlooked(enemy: Placed, map = field(32, 8)): TacticalCombatState {
    for (let seed = 0; seed < 100; seed += 1) {
      const state = after(hidden(map, [watcher], [enemy], DETECTION, `seed ${seed}`), TICK);
      if (!combatant(state, E1).spotted) {
        return state;
      }
    }
    throw new Error('The Agent notices the Enemy with every seed.');
  }

  /** The Detection chance of the Agent for somebody on a Tile, of a body that they see whole unless `seen` says less. */
  const chance = (
    tile: TilePosition,
    { perception = 500, stealth = 500, motion = DETECTION.standardNoticingDistance, seen = 1 } = {},
  ): number => {
    const state = hidden(field(32, 20), [{ ...watcher, setup: { attributes: { perception } } }], [still(30)]);
    const sim = simOf(state, CONTENT);
    return detectionChance(sim, sim.byId.get(A1)!, tile, motion, stealth, seen);
  };

  it('Noticing distance: in the open straight ahead everybody within it is noticed for certain, and nobody beyond it', () => {
    /** The last Tile straight ahead on which somebody is noticed, all before it being noticed for certain. */
    const reach = (values: Parameters<typeof chance>[1]): number => {
      const chances = Array.from({ length: 31 }, (_, x) => chance(at(x + 1, 3), values));
      const last = chances.lastIndexOf(100);
      expect(chances.every((each, place) => each === (place <= last ? 100 : 0))).toBe(true);
      return last + 1;
    };
    expect(reach({ motion: DETECTION.cautiousNoticingDistance })).toBe(16);
    expect(reach({})).toBe(20);
    expect(reach({ motion: DETECTION.sprintNoticingDistance })).toBe(25);
    // 2 Tiles for each level that the Perception lies above the Stealth.
    expect(reach({ perception: 700 })).toBe(24);
    expect(reach({ stealth: 750 })).toBe(15);
    // Nobody passes unnoticed up close.
    expect(reach({ stealth: 5000 })).toBe(3);
  });

  it('Detection chance: less to the side, and less behind cover the farther off it is up to the Hiding distance', () => {
    // 52° to the side at a distance of 11: of a side loss of 47%, 80% counts.
    expect(chance(at(7, 12))).toBe(62);
    // Behind a Piece that hides half: nothing of that counts 3 Tiles away, half of it at 8, and all of it from 13 on.
    expect([3, 8, 13, 20].map((x) => chance(at(x, 3), { seen: 0.5 }))).toEqual([100, 75, 50, 50]);
    // The Hiding distance of a Perception of 8 is 19 Tiles.
    expect([11, 19].map((x) => chance(at(x, 3), { perception: 800, seen: 0.5 }))).toEqual([75, 50]);
    // 3 Tiles away neither the side nor cover hides anyone of whom something is seen.
    expect(chance(at(2, 6), { seen: 0.1 })).toBe(100);
    expect(chance(at(2, 6), { seen: 0 })).toBe(0);
  });

  it('a Detection roll is made as a Combatant is first in sight, and one that fails is made again only from a better place', () => {
    const certain = after(hidden(field(32, 8), [watcher], [still(16)]), TICK);
    expect(combatant(certain, E1)).toMatchObject({ spotted: true, contact: null, overlookedBy: [] });
    expect(contactsOf(certain)).toEqual([
      {
        time: TICK,
        kind: 'contact',
        side: 'agents',
        combatant: E1,
        by: 'saw',
        noticed: { combatant: A1, chance: 100 },
        tile: at(16, 3),
      },
    ]);
    // 11 Tiles away and 52° to the side the Agent may overlook the Enemy.
    const failed = overlooked({ tile: at(7, 12), values: { facing: 'south' } }, field(32, 20));
    const looks = [{ combatant: A1, chance: 62 }];
    expect(combatant(failed, E1).overlookedBy).toEqual(looks);
    // Neither time, nor what the Combatant does on its Tile, nor a step back of the opponent brings another.
    const turned = ordered(failed, E1, { kind: 'face', facing: 'east', kneeling: true, lean: null });
    const later = after(turned, 100 * TIME_UNIT);
    expect(combatant(later, E1)).toMatchObject({ kneeling: true, spotted: false, overlookedBy: looks });
    // From where they look straight at the Enemy it is certain.
    const nearer = until(ordered(later, A1, goTo(at(2, 5))), (now) => combatant(now, A1).order === null);
    expect(combatant(nearer, E1).spotted).toBe(true);
    expect(contactsOf(nearer)[0]!.noticed!.chance).toBeGreaterThan(62);
  });

  it('a Detection roll is made anew for each Tile that the Combatant enters, by the motion of its Step', () => {
    // 24 Tiles away no Step in the open is noticed but a Sprint step.
    const far = overlooked(still(24));
    expect(combatant(far, E1).overlookedBy).toEqual([{ combatant: A1, chance: 0 }]);
    const stepped = (stepType: 'standard' | 'sprint') =>
      until(ordered(far, E1, goTo(at(24, 4), stepType)), (now) => combatant(now, E1).tile.y === 4);
    expect(combatant(stepped('standard'), E1).spotted).toBe(false);
    expect(contactsOf(stepped('sprint'))[0]!.noticed).toEqual({ combatant: A1, chance: 100 });
  });

  it('a throw brings another Detection roll, with the motion of a Standard step', () => {
    // 20 Tiles away that makes it certain.
    const failed = overlooked({ ...still(20), setup: { explosives: { [TEST_FRAG.id]: 1 } } });
    const throwing = ordered(failed, E1, { kind: 'bomb', explosive: TEST_FRAG.id, tile: at(20, 7) });
    const thrown = until(throwing, (now) => now.underWay.length > 0);
    expect(combatant(after(failed, thrown.time - failed.time), E1).spotted).toBe(false);
    expect(combatant(thrown, E1).spotted).toBe(true);
  });

  it('a Combatant ceases to be Spotted after the first Tick in which no opponent has it in sight, and must be noticed anew', () => {
    const seen = after(hidden(field(20, 8), [watcher], [still(5)]), TICK);
    const lost = after(withValues(seen, A1, { facing: 'west' }), TICK);
    expect(combatant(lost, E1)).toMatchObject({
      spotted: false,
      spottedBefore: true,
      contact: { tile: at(5, 3), at: lost.time, by: 'saw' },
    });
    // Coming into sight again brings no new entry of the Tactical log, since the side has a Contact of it.
    const again = after(withValues(lost, A1, { facing: 'east' }), TICK);
    expect(combatant(again, E1).spotted).toBe(true);
    expect(contactsOf(again)).toHaveLength(1);
  });

  it('getSightTiles: the greatest Detection chance on each Tile in sight for a Standard step in the open', () => {
    const state = hidden(field(32, 8), [watcher, { ...watcher, tile: at(2, 3) }], [still(30)]);
    const chanceAt = (who: object, x: number): number | undefined =>
      (sightTiles(CONTENT, state, who) as readonly SightTile[]).find(
        ({ tile }) => tile.x === x && tile.y === 3,
      )?.chance;
    expect([20, 21, 30, 31].map((x) => chanceAt({ combatant: A1 }, x))).toEqual([100, 0, 0, undefined]);
    expect([22, 23].map((x) => chanceAt({ side: 'agents' }, x))).toEqual([100, 0]);
  });

  it('bareDetectionChance: on bare ground, that of getSightTiles on every Tile, and none where a Tile is out of sight', () => {
    const width = 40;
    const state = hidden(
      field(width, 40),
      [watcher],
      [{ tile: at(width - 1, 0), values: { facing: 'south' } }],
    );
    const looking = combatant(state, A1);
    const listed = new Map(
      (sightTiles(CONTENT, state, { combatant: A1 }) as readonly SightTile[]).map(({ tile, chance }) => [
        `${String(tile.x)},${String(tile.y)}`,
        chance,
      ]),
    );
    const look = {
      perception: looking.attributes.perception,
      stealth: looking.attributes.perception,
      motion: DETECTION.standardNoticingDistance,
      facing: looking.facing,
    };
    for (let y = 0; y < 40; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const bare = bareDetectionChance(DETECTION, RULES, look, 1, x - looking.tile.x, y - looking.tile.y);
        expect([x, y, bare]).toEqual([x, y, listed.get(`${String(x)},${String(y)}`) ?? null]);
      }
    }
  });

  it('Given away: a Fire in sight of an opponent shows its shooter in that Tick, and one that nobody has in sight does not', () => {
    // The Enemy shoots at the Agent, which it has Spotted: its Aim and its Fire last 61 Ticks from a lowered weapon. So
    // far off the Agent does not notice it.
    const facing = hidden(field(32, 8), [watcher], [{ tile: at(27, 3), values: { facing: 'west' } }]);
    const aiming = ordered(withValues(facing, A1, { spotted: true, spottedBefore: true }), E1, shootAt(A1));
    const fireAt = TEST_RIFLE.raise + TEST_RIFLE.aimHalfTime + TICK;
    expect(combatant(after(aiming, fireAt - TICK, MISSES), E1).spotted).toBe(false);
    expect(combatant(after(aiming, fireAt, MISSES), E1).spotted).toBe(true);
    // Where the Agent looks away, it only hears the shot.
    const unseen = after(withValues(aiming, A1, { facing: 'west' }), fireAt, MISSES);
    expect(firesOf(unseen)).toHaveLength(1);
    expect(combatant(unseen, E1)).toMatchObject({ spotted: false, contact: { by: 'heard' } });
  });

  it('Given away: one that keeps an opponent from a Step shows itself, and the Step does not start', () => {
    // The Enemy stands behind one of two closed Doors, the one on the way of the Agent.
    const map = withPiece(closedOff(field(20, 8), 5), at(5, 3), 'east', 'door');
    const state = hidden(
      map,
      [{ tile: at(3, 7), values: { facing: 'east' } }],
      [{ tile: at(6, 7), values: { facing: 'east' } }],
    );
    const atDoor = until(ordered(state, A1, goTo(at(9, 7))), (now) => combatant(now, A1).tile.x === 5);
    expect(combatant(atDoor, E1).spotted).toBe(false);
    const bumped = after(atDoor, TICK);
    // Through the closed Door nobody goes on seeing it, so the side keeps a Contact of it.
    expect(combatant(bumped, E1)).toMatchObject({
      spottedBefore: true,
      contact: { tile: at(6, 7), by: 'saw' },
    });
    expect(combatant(bumped, A1)).toMatchObject({ tile: at(5, 7), action: null });
    // Then its Path leads around the Combatant it knows of, through the other Door.
    const there = until(bumped, (now) => combatant(now, A1).order === null);
    expect(combatant(there, A1).tile).toEqual(at(9, 7));
    expect(there.openDoors).toHaveLength(1);
  });
});

describe('TDETECT: Hearing', () => {
  // A line of Walls with a Door stands between the Agent and the Enemy, from rim to rim, so that neither sees the
  // other.
  const walls = closedOff(field(20, 8), 3);
  const listener = (perception: number): Placed => ({
    tile: at(0, 3),
    setup: { attributes: { perception } },
    values: { facing: 'west' },
  });

  it('with a standard_noise of 5, an opponent whose Perception is 2 levels above the Stealth of the other hears their Standard steps from 6 Tiles away, through any wall', () => {
    const steps = (perception: number, from: number): TacticalCombatState =>
      after(
        ordered(
          hidden(walls, [listener(perception)], [{ tile: at(from, 3), values: { facing: 'south' } }]),
          E1,
          goTo(at(from - 1, 3)),
        ),
        STEPS.standard.straight,
      );
    const heard = steps(700, 7);
    expect(combatant(heard, E1).tile).toEqual(at(6, 3));
    // Not Kneeling, with no Lean, and with the Facing toward the opponent that hears it.
    expect(combatant(heard, E1)).toMatchObject({
      spotted: false,
      contact: {
        tile: at(6, 3),
        facing: 'west',
        kneeling: false,
        lean: null,
        ducking: false,
        healthHundredths: 3000,
        currentArmor: 0,
        at: heard.time,
        by: 'heard',
      },
    });
    expect(contactsOf(heard)).toEqual([
      {
        time: heard.time,
        kind: 'contact',
        side: 'agents',
        combatant: E1,
        by: 'heard',
        noticed: null,
        tile: at(6, 3),
      },
    ]);
    // One whose Perception is that Stealth hears it from 5 Tiles away and no further.
    expect(combatant(steps(500, 7), E1).contact).toBeNull();
    expect(combatant(steps(500, 6), E1).contact).toMatchObject({ tile: at(5, 3), by: 'heard' });
  });

  it('a Step has the Noise of its Step type, at least door_noise where it opens a Door, and less for each level of Stealth above the Perception', () => {
    /** How far from its listener a Step is heard: the greatest distance at which it gives a Contact. */
    const heardFrom = (
      stepType: 'cautious' | 'standard' | 'sprint',
      stealth = 500,
      piece: string | null = null,
    ): number => {
      let reach = 0;
      for (let distance = 4; distance <= 12; distance += 1) {
        const map = withPiece(walls, at(distance, 3), 'east', piece);
        const state = hidden(
          map,
          [listener(500)],
          [{ tile: at(distance + 1, 3), setup: { attributes: { stealth } }, values: { facing: 'east' } }],
        );
        const stepped = until(
          ordered(state, E1, goTo(at(distance, 3), stepType)),
          (now) => combatant(now, E1).tile.x === distance,
        );
        if (combatant(stepped, E1).contact !== null) {
          reach = distance;
        }
      }
      return reach;
    };
    expect(heardFrom('sprint')).toBe(8);
    expect(heardFrom('standard')).toBe(5);
    // 8 levels above the Perception of the listener take 4 Tiles off.
    expect(heardFrom('sprint', 1300)).toBe(4);
    expect(heardFrom('cautious')).toBe(0);
    expect(heardFrom('cautious', 500, 'door')).toBe(8);
  });

  it('a Contact that is heard keeps what a shot can take from the Combatant as the Contact before showed it', () => {
    const state = hidden(walls, [listener(700)], [{ tile: at(7, 3), values: { facing: 'south' } }]);
    const heard = after(ordered(state, E1, goTo(at(6, 3))), STEPS.standard.straight);
    // It is wounded where nobody sees it, and heard again.
    const wounded = withValues(heard, E1, { healthHundredths: 1200 });
    const again = after(ordered(wounded, E1, goTo(at(5, 3))), STEPS.standard.straight);
    expect(combatant(again, E1).contact).toMatchObject({ tile: at(5, 3), healthHundredths: 3000 });
  });
});

describe('TCOMBAT: Contacts', () => {
  it('a Combatant runs behind a wall, and the other side goes on with a Contact of it on the first Tile where it was seen to go', () => {
    // The Walls stand on the east side of column 8 from row 3 down, so that the Enemy, which runs south in column 9, is
    // out of the sight of the Agent once it stands in row 3.
    const map = wallsEast(field(20, 14), 8, 3, 13);
    const state = hidden(
      map,
      [{ tile: at(0, 2), values: { facing: 'east' } }],
      [{ tile: at(9, 2), values: { facing: 'south' } }],
    );
    const seen = until(state, isSpotted(E1));
    const running = ordered(seen, E1, goTo(at(9, 12), 'sprint'));
    const lost = until(running, (now) => !combatant(now, E1).spotted);
    const shown = combatant(lost, E1).contact!;
    expect(shown).toMatchObject({
      tile: at(9, 3),
      facing: 'south',
      kneeling: false,
      healthHundredths: 3000,
      at: lost.time,
      by: 'saw',
    });
    const there = until(lost, (now) => combatant(now, E1).order === null);
    expect(combatant(there, E1).tile).toEqual(at(9, 12));
    expect(combatant(there, E1).contact).toMatchObject({ tile: shown.tile, at: lost.time });
  });

  it('What a side acts on: a Shoot and a Strike name only a Combatant of which the side has a Contact', () => {
    const state = hidden(
      field(),
      [{ tile: at(0, 3), values: { facing: 'east' } }],
      [{ tile: at(10, 3), values: { facing: 'west' } }],
    );
    expect(rejected(state, { kind: 'order', combatant: A1, order: shootAt(E1) })).toBe('no_contact');
    expect(rejected(state, { kind: 'order', combatant: A1, order: { kind: 'strike', target: E1 } })).toBe(
      'no_contact',
    );
    expect(tacticalShots(CONTENT, state, A1, at(0, 3))).toEqual([]);
    expect(reasonOf(shotPicture(CONTENT, state, A1, E1, [1], null))).toBe('no_contact');
    const seen = until(state, isSpotted(E1));
    expect(combatant(ordered(seen, A1, shootAt(E1)), A1).order).toMatchObject({ kind: 'shoot' });
  });

  it('a shot at a Contact is aimed at what it shows with unspotted_spread, and hits what truly stands in its way', () => {
    // The Enemy was seen 18 Tiles away, where nobody notices them as long as they make no Step, and has gone since.
    const state = hidden(
      field(24),
      [{ tile: at(0, 3), values: { facing: 'east', carry: 'raised' } }],
      [{ tile: at(18, 6), values: { facing: 'west' } }],
    );
    const gone = withValues(state, E1, {
      spottedBefore: true,
      contact: {
        tile: at(18, 3),
        facing: 'west',
        kneeling: false,
        lean: null,
        ducking: false,
        healthHundredths: 3000,
        currentArmor: 0,
        at: 0,
        by: 'saw',
        lookedBy: [],
      },
    });
    const shots = tacticalShots(CONTENT, gone, A1, at(0, 3)) as readonly TacticalShotOption[];
    const snap = shots.find((shot) => shot.shotType === 'snapShot')!;
    expect(snap.distance).toBe(18);
    const { spread, hitChance } = snap.fires[0]!;
    expect(shotPicture(CONTENT, gone, A1, E1, [spread], null)).toMatchObject({
      seesTarget: true,
      distance: 18,
      ends: [{ hitChance }],
    });
    const fired = after(ordered(gone, A1, shootAt(E1)), TEST_RIFLE.aimHalfTime + TICK, fixedShots(true, 5));
    const fire = firesOf(fired)[0]!;
    // The Spread after an Aim of 30 Ticks is 7.75, and it is 1.5 times that at a target that is not Spotted.
    expect(fire.spread).toBeCloseTo(7.75 * 1.5, 9);
    expect(snap.fires[0]!.spread).toBeCloseTo(7.75 * 1.5, 9);
    expect(fire).toMatchObject({ target: E1, to: at(18, 3), hitChance: snap.fires[0]!.hitChance });
    expect(fire.hitChance).toBeGreaterThan(0);
    expect(fire.shots[0]!.hit).not.toBe('target');
    expect(combatant(fired, E1).healthHundredths).toBe(3000);
  });
});

describe('TDETECT: How a Contact ends', () => {
  /** A fight in which the Agent has just lost sight of the Enemy, which stands behind it. */
  const lostSight = (detectionParameters = DETECTION): TacticalCombatState => {
    const state = hidden(
      field(),
      [{ tile: at(0, 3), values: { facing: 'east' } }],
      [{ tile: at(6, 3), values: { facing: 'east' } }],
      detectionParameters,
    );
    const seen = until(state, isSpotted(E1));
    return until(withValues(seen, A1, { facing: 'west' }), (now) => !combatant(now, E1).spotted);
  };

  it('Fallen: the Contact of a Combatant ends as it falls, whether or not anybody sees it', () => {
    const state = hidden(
      field(),
      [{ tile: at(0, 3), values: { facing: 'east', carry: 'raised' } }],
      [{ tile: at(6, 3), values: { facing: 'east' }, setup: { attributes: { toughness: 50 } } }],
    );
    const seen = until(state, isSpotted(E1));
    const shot = after(ordered(seen, A1, shootAt(E1)), TEST_RIFLE.aimHalfTime + TICK, fixedShots(true, 5));
    expect(combatant(shot, E1)).toMatchObject({ condition: 'dead', spotted: false, contact: null });
    const lost = lostSight();
    expect(combatant(lost, E1).contact).not.toBeNull();
    const burning = [{ tile: at(6, 3), since: 0, until: 10 * TIME_UNIT }];
    const burned = after({ ...withValues(lost, E1, { healthHundredths: 400 }), burning }, 6 * TIME_UNIT);
    expect(combatant(burned, E1)).toMatchObject({ condition: 'dead', spotted: false, contact: null });
  });

  it('Found gone: the Contact ends once an opponent notices that nobody is on its Tile, and not while the Combatant is there', () => {
    // So hard to notice is the Enemy that the Agent never does 16 Tiles away, where they would notice for certain one
    // with a Stealth of 5 who kept still there.
    const state = hidden(
      field(32, 8),
      [{ tile: at(0, 3), values: { facing: 'east' } }],
      [{ tile: at(16, 3), values: { facing: 'south' }, setup: { attributes: { stealth: 1000 } } }],
    );
    const contact = {
      tile: at(16, 3),
      facing: 'south',
      kneeling: false,
      lean: null,
      ducking: false,
      healthHundredths: 3000,
      currentArmor: 0,
      at: 0,
      by: 'saw',
      lookedBy: [],
    } as const;
    const there = after(withValues(state, E1, { spottedBefore: true, contact }), TIME_UNIT);
    expect(combatant(there, E1)).toMatchObject({ spotted: false, contact });
    const gone = after(withValues(there, E1, { tile: at(16, 7) }), TICK);
    expect(combatant(gone, E1)).toMatchObject({ spotted: false, contact: null });
    // Nobody is there to shoot at any more.
    expect(rejected(gone, { kind: 'order', combatant: A1, order: shootAt(E1) })).toBe('no_contact');
    // 27 Tiles away nobody can tell.
    const far = withValues(there, E1, { tile: at(16, 7), contact: { ...contact, tile: at(27, 3) } });
    expect(combatant(after(far, TIME_UNIT), E1).contact).toMatchObject({
      lookedBy: [{ combatant: A1, chance: 0 }],
    });
  });

  it('Grown old: it ends contact_time after the side last saw or heard the Combatant', () => {
    const lost = lostSight({ ...DETECTION, contactTime: 40 });
    expect(combatant(after(lost, 39 * TICK), E1).contact).not.toBeNull();
    expect(combatant(after(lost, 40 * TICK), E1).contact).toBeNull();
  });
});

describe('TDETECT: Plain view and the TacticalDetectionParameters', () => {
  it('in Plain view every Combatant Able to fight is Spotted throughout, and the Tactical log holds no Contact', () => {
    const map = closedOff(field(), 5);
    const state = begunByHand(
      scene(map, [{ tile: at(0, 3) }], [{ tile: at(10, 3) }], SEED, CONTENT, { plainView: true }),
    );
    const later = after(state, 5 * TIME_UNIT);
    for (const now of [state, later]) {
      expect(now.plainView).toBe(true);
      expect(now.combatants.every((item) => item.spotted && item.contact === null)).toBe(true);
      expect(contactsOf(now)).toEqual([]);
    }
    const fallen = after(withValues(later, E1, { healthHundredths: 0 }), TICK);
    expect(combatant(fallen, E1)).toMatchObject({ spotted: false, contact: null });
  });

  it('a Tactical combat is not in Plain view unless its setup asks for it, and plays by the parameters the setup holds', () => {
    const setup = { map: field(), agents: combatants(1), enemies: combatants(1), seed: SEED };
    const plain = startTacticalCombat(CONTENT, setup);
    expect(plain).toMatchObject({ plainView: false, detection: DETECTION });
    const loud = { ...DETECTION, fireNoise: 1000 };
    expect(startTacticalCombat(CONTENT, { ...setup, detectionParameters: loud })).toMatchObject({
      detection: loud,
    });
    expect(reasonOf(startTacticalCombat(CONTENT, { ...setup, plainView: 'yes' }))).toBe('malformed_input');
    for (const wrong of [
      { angleFade: 0 },
      { cautiousNoticingDistance: DETECTION.standardNoticingDistance + 1 },
      { sprintNoticingDistance: DETECTION.standardNoticingDistance - 1 },
      { closeDistance: DETECTION.sideDistance },
      { standardNoise: DETECTION.sprintNoise + 1 },
      { contactTime: 0 },
    ]) {
      const rejectedSetup = startTacticalCombat(CONTENT, {
        ...setup,
        detectionParameters: { ...DETECTION, ...wrong },
      });
      expect(reasonOf(rejectedSetup), JSON.stringify(wrong)).toBe('value_not_permitted');
    }
  });

  it('getTacticalDetectionParameters returns those of the Game build', async () => {
    const { engine } = await startEngine();
    const { type: _type, id: _id, ...values } = gdrs.tacticalDetectionParameters;
    const given = ok(engine.session.combatSimulator.getTacticalDetectionParameters());
    expect(given).toEqual(values);
    expect(isRejection(given)).toBe(false);
  });
});
