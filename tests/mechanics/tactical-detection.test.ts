/**
 * Tests of TDETECT, how each side of a Tactical combat comes to know of the Combatants of the other, and of TCOMBAT:
 * Contacts, what each side may do with what it knows.
 *
 * The Fixture values are those of the worked examples of TDETECT. The scenes turn the Tactical AI of both sides off, so
 * that each Combatant does only what an Order input has it do, and nothing strains them.
 */
import { describe, expect, it } from 'vite-plus/test';
import { attributeFactor } from '../../src/engine/mechanics/combat-v2/attributes.ts';
import type { CombatMap } from '../../src/engine/mechanics/combat-v2/map.ts';
import { shotPicture } from '../../src/engine/mechanics/combat-v2/shooting.ts';
import { TICK, TIME_UNIT, tileDistance } from '../../src/engine/mechanics/combat-v2/shots.ts';
import {
  startTacticalCombat,
  tacticalShots,
  type TacticalShotOption,
} from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';
import type {
  TacticalCombatState,
  TacticalLogEntry,
} from '../../src/engine/mechanics/combat-v2/tactical-state.ts';
import { isRejection } from '../../src/engine/result.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import { gdrs } from '../helpers/game.ts';
import {
  CONTENT,
  DETECTION,
  RULES,
  SEED,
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
  withObject,
  withPiece,
  withValues,
  type Placed,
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
): TacticalCombatState =>
  begunByHand(scene(map, agents, enemies, SEED, CONTENT, { plainView: false, detectionParameters }));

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
  // The Agent looks east over open ground at a Tile 15 Tiles away, and the Enemy looks away from it, at nothing.
  const watcher: Placed = { tile: at(0, 3), values: { facing: 'east' } };

  it('the worked example: a Combatant that makes Standard steps 15 Tiles away gains 15 in each Time Unit and is Spotted in the 7th', () => {
    const state = hidden(field(20, 8), [watcher], [{ tile: at(15, 1), values: { facing: 'south' } }]);
    const walking = ordered(state, E1, goTo(at(15, 6)));
    expect(tileDistance(at(0, 3), at(15, 6))).toBe(15);
    for (let units = 1; units <= 6; units += 1) {
      const now = combatant(after(walking, units * TIME_UNIT), E1);
      expect(now.detectionHundredths).toBe(units * 1500);
      expect(now.spotted).toBe(false);
    }
    expect(combatant(after(walking, 7 * TIME_UNIT - TICK), E1).spotted).toBe(false);
    const seen = after(walking, 7 * TIME_UNIT);
    expect(combatant(seen, E1)).toMatchObject({ spotted: true, detectionHundredths: 10_000, contact: null });
    // Detection in the state and the Tactical log: a Contact of a Combatant of which the side had none.
    expect(contactsOf(seen)).toEqual([
      {
        time: 7 * TIME_UNIT,
        kind: 'contact',
        side: 'agents',
        combatant: E1,
        by: 'saw',
        tile: combatant(seen, E1).tile,
      },
    ]);
  });

  it('the worked example: one that keeps still behind Sandbags there, Kneeling, gains 1.8 and is Spotted in the 56th', () => {
    const map = withObject(field(20, 8), at(14, 3));
    const state = hidden(map, [watcher], [{ tile: at(15, 3), values: { facing: 'east', kneeling: true } }]);
    expect(combatant(after(state, TIME_UNIT), E1).detectionHundredths).toBe(180);
    expect(combatant(after(state, 55 * TIME_UNIT), E1)).toMatchObject({
      detectionHundredths: 55 * 180,
      spotted: false,
    });
    expect(combatant(after(state, 56 * TIME_UNIT), E1).spotted).toBe(true);
  });

  it('the Attribute factors of the perception of the opponent and of the stealth of the Combatant, and each opponent that has it in sight', () => {
    const gained = (agents: readonly Placed[], enemy: Placed): number =>
      combatant(after(hidden(field(20, 8), agents, [enemy]), TIME_UNIT), E1).detectionHundredths;
    const still: Placed = { tile: at(15, 3), values: { facing: 'east' } };
    // 3 × 2 in the open, standing still.
    expect(gained([watcher], still)).toBe(600);
    expect(attributeFactor(RULES, 144)).toBe(120);
    expect(attributeFactor(RULES, 400)).toBe(200);
    expect(gained([{ ...watcher, setup: { attributes: { perception: 144 } } }], still)).toBe(720);
    expect(gained([watcher], { ...still, setup: { attributes: { stealth: 400 } } })).toBe(300);
    // Two that look at it add up, and one that looks away adds nothing.
    const second: Placed = { tile: at(0, 4), values: { facing: 'east' } };
    expect(gained([watcher, second], still)).toBe(1200);
    expect(gained([watcher, { ...second, values: { facing: 'west' } }], still)).toBe(600);
  });

  it('a Combatant that no opponent has in sight ceases to be Spotted, and its Detection falls by detection_fade in each Time Unit', () => {
    const state = hidden(field(20, 8), [watcher], [{ tile: at(5, 3), values: { facing: 'east' } }]);
    const seen = until(state, isSpotted(E1));
    expect(seen.time % TIME_UNIT).toBe(0);
    const away = withValues(seen, A1, { facing: 'west' });
    expect(combatant(after(away, TIME_UNIT - TICK), E1).spotted).toBe(true);
    const lost = after(away, TIME_UNIT);
    expect(combatant(lost, E1)).toMatchObject({ spotted: false, detectionHundredths: 9800 });
    expect(combatant(after(lost, 3 * TIME_UNIT), E1).detectionHundredths).toBe(9800 - 3 * 200);
    // Down to 0, and its Contact stays.
    const old = after(lost, 60 * TIME_UNIT);
    expect(combatant(old, E1)).toMatchObject({ detectionHundredths: 0, spottedBefore: true });
    expect(combatant(old, E1).contact).not.toBeNull();
    // Coming into sight again, it is soon Spotted anew, with no new entry of the Tactical log.
    const again = until(withValues(lost, A1, { facing: 'east' }), isSpotted(E1));
    expect(again.time - lost.time).toBe(TIME_UNIT);
    expect(contactsOf(again).filter((entry) => entry.side === 'agents')).toHaveLength(1);
  });

  it('Given away: a Fire in sight of an opponent shows its shooter in that Tick, and one that nobody has in sight does not', () => {
    // The Enemy shoots at the Agent, which it has Spotted: its Aim and its Fire last 61 Ticks from a lowered weapon.
    const facing = hidden(field(20, 8), [watcher], [{ tile: at(15, 3), values: { facing: 'west' } }]);
    const aiming = ordered(
      withValues(facing, A1, { spotted: true, spottedBefore: true, detectionHundredths: 10_000 }),
      E1,
      shootAt(A1),
    );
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
    expect(combatant(bumped, E1).spotted).toBe(true);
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

  it('the worked example: with a standard_noise of 5, an opponent whose perception has the Attribute factor 1.2 hears Standard steps from 6 Tiles away, through any wall', () => {
    const steps = (perception: number, from: number): TacticalCombatState =>
      after(
        ordered(
          hidden(walls, [listener(perception)], [{ tile: at(from, 3), values: { facing: 'south' } }]),
          E1,
          goTo(at(from - 1, 3)),
        ),
        RULES.standardStep.stepTime,
      );
    expect(attributeFactor(RULES, 144)).toBe(120);
    const heard = steps(144, 7);
    expect(combatant(heard, E1).tile).toEqual(at(6, 3));
    // Not Kneeling, with no Lean, and with the Facing toward the opponent that hears it.
    expect(combatant(heard, E1)).toMatchObject({
      spotted: false,
      detectionHundredths: 0,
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
      { time: heard.time, kind: 'contact', side: 'agents', combatant: E1, by: 'heard', tile: at(6, 3) },
    ]);
    // One with the Attribute factor 1 hears it from 5 Tiles away and no further.
    expect(combatant(steps(100, 7), E1).contact).toBeNull();
    expect(combatant(steps(100, 6), E1).contact).toMatchObject({ tile: at(5, 3), by: 'heard' });
  });

  it('a Step has the Noise of its Step type, at least door_noise where it opens a Door, divided by the stealth factor', () => {
    /** How far from its listener a Step is heard: the greatest distance at which it gives a Contact. */
    const heardFrom = (
      stepType: 'cautious' | 'standard' | 'sprint',
      stealth = 100,
      piece: string | null = null,
    ): number => {
      let reach = 0;
      for (let distance = 4; distance <= 12; distance += 1) {
        const map = withPiece(walls, at(distance, 3), 'east', piece);
        const state = hidden(
          map,
          [listener(100)],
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
    // Its stealth has the Attribute factor 2, so a Sprint step is heard half as far.
    expect(heardFrom('sprint', 400)).toBe(4);
    expect(heardFrom('cautious')).toBe(0);
    expect(heardFrom('cautious', 100, 'door')).toBe(8);
  });

  it('a Contact that is heard keeps what a shot can take from the Combatant as the Contact before showed it', () => {
    const state = hidden(walls, [listener(144)], [{ tile: at(7, 3), values: { facing: 'south' } }]);
    const heard = after(ordered(state, E1, goTo(at(6, 3))), RULES.standardStep.stepTime);
    // It is wounded where nobody sees it, and heard again.
    const wounded = withValues(heard, E1, { healthHundredths: 1200 });
    const again = after(ordered(wounded, E1, goTo(at(5, 3))), RULES.standardStep.stepTime);
    expect(combatant(again, E1).contact).toMatchObject({ tile: at(5, 3), healthHundredths: 3000 });
  });
});

describe('TCOMBAT: Contacts', () => {
  it('the worked example: a Combatant runs behind a wall, and the other side goes on with a Contact of it on the first Tile where it was seen to go', () => {
    // The Walls stand on the east side of column 8 from row 3 down, so that the Enemy, which runs south in column 9, is
    // out of the sight of the Agent once it stands in row 4.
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
    const goes = combatant(lost, E1).action;
    expect(goes?.kind).toBe('step');
    // On the Tile to which it was making a Step when the side lost sight of it.
    expect(shown).toMatchObject({
      tile: goes?.kind === 'step' ? goes.to : null,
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
    // The Enemy was seen on (10,3), and has gone to (10,6) since, where nobody looks.
    const map = field();
    const state = hidden(
      map,
      [{ tile: at(0, 3), values: { facing: 'east', raised: true } }],
      [{ tile: at(10, 6), values: { facing: 'west' } }],
    );
    const gone = withValues(state, E1, {
      spottedBefore: true,
      contact: {
        tile: at(10, 3),
        facing: 'west',
        kneeling: false,
        lean: null,
        ducking: false,
        healthHundredths: 3000,
        currentArmor: 0,
        at: 0,
        by: 'saw',
        lookedHundredths: 0,
      },
    });
    const shots = tacticalShots(CONTENT, gone, A1, at(0, 3)) as readonly TacticalShotOption[];
    const snap = shots.find((shot) => shot.shotType === 'snapShot')!;
    expect(snap.distance).toBe(10);
    const { spread, hitChance } = snap.fires[0]!;
    expect(shotPicture(CONTENT, gone, A1, E1, [spread], null)).toMatchObject({
      seesTarget: true,
      distance: 10,
      ends: [{ hitChance }],
    });
    const fired = after(ordered(gone, A1, shootAt(E1)), TEST_RIFLE.aimHalfTime + TICK, fixedShots(true, 5));
    const fire = firesOf(fired)[0]!;
    // The Spread after an Aim of 30 Ticks is 7.75, and it is 1.5 times that at a target that is not Spotted.
    expect(fire.spread).toBeCloseTo(7.75 * 1.5, 9);
    expect(snap.fires[0]!.spread).toBeCloseTo(7.75 * 1.5, 9);
    expect(fire).toMatchObject({ target: E1, to: at(10, 3), hitChance: snap.fires[0]!.hitChance });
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

  it('Seen to fall: the Contact of a Combatant that falls while it is Spotted ends, and that of one whose fall nobody sees does not', () => {
    const state = hidden(
      field(),
      [{ tile: at(0, 3), values: { facing: 'east', raised: true } }],
      [{ tile: at(6, 3), values: { facing: 'east' }, setup: { currentHealth: 5, effectiveMaxHealth: 5 } }],
    );
    const seen = until(state, isSpotted(E1));
    const shot = after(ordered(seen, A1, shootAt(E1)), TEST_RIFLE.aimHalfTime + TICK, fixedShots(true, 5));
    expect(combatant(shot, E1)).toMatchObject({ condition: 'dead', spotted: false, contact: null });
    // One that bleeds out where nobody sees it goes on as a Contact.
    const unseen = after(withValues(lostSight(), E1, { healthHundredths: 0 }), TICK);
    expect(combatant(unseen, E1).condition).toBe('dead');
    expect(combatant(unseen, E1).contact).not.toBeNull();
  });

  it('Found gone: the Contact ends once the side has looked at its Tile as long as it would take to notice one there', () => {
    // The Enemy has gone out of sight for good, and the Agent looks at the Tile where it was, 6 Tiles away: one that
    // kept still there, Kneeling, would gain 3 × 30 / 6 × 0.6 = 9 in each Time Unit.
    const gone = withValues(lostSight(), E1, { tile: at(0, 7), facing: 'south' });
    const looking = withValues(gone, A1, { facing: 'east' });
    const once = after(looking, TIME_UNIT);
    expect(combatant(once, E1).contact).toMatchObject({ tile: at(6, 3), lookedHundredths: 900 });
    expect(combatant(after(looking, 11 * TIME_UNIT), E1).contact).not.toBeNull();
    const found = after(looking, 12 * TIME_UNIT);
    expect(combatant(found, E1).contact).toBeNull();
    // Nobody is there to shoot at any more.
    expect(rejected(found, { kind: 'order', combatant: A1, order: shootAt(E1) })).toBe('no_contact');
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
      { detectionRate: 0 },
      { cautiousDetection: 99 },
      { sprintDetection: DETECTION.standardDetection - 1 },
      { kneelingDetection: 101 },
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
