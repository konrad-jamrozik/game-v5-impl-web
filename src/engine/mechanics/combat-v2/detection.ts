/**
 * TDETECT: how each side of a Tactical combat comes to know of the Combatants of the other: by looking, by hearing, and
 * by what gives one away; and how what it knew of one ends. What a side knows of a Combatant is kept with that
 * Combatant: its Detection, whether it is Spotted, and the Contact that the other side has of it.
 *
 * All of it happens after a Tick, by the state that the Tick left. A Detection is a whole number of hundredths, and so
 * is a Noise, in hundredths of a Tile.
 */
import { ATTRIBUTE_DEFAULT, attributeFactor } from './attributes.ts';
import { facingNearest } from './geometry.ts';
import { sheltered, tileIndex } from './ground.ts';
import { otherSide, type TilePosition } from './map.ts';
import type { StepType } from './movement.ts';
import { floorDiv, tileDistance } from './shots.ts';
import { endsTimeUnit } from './strain.ts';
import { contactChanged, hasTileInSight, hasUnitInSight, type Sim, type Unit } from './tactical-sim.ts';
import { isDucking, type ContactSense } from './tactical-state.ts';

/** A Detection of 100, at which a Combatant is Spotted, in hundredths. */
const FULL = 10_000;

/** TDETECT, Hearing: a Tactical action that took effect, as it is heard. */
export interface Noise {
  readonly maker: Unit;
  /** How far off it is heard where the Attribute factors do not matter, in hundredths of a Tile. */
  readonly reach: number;
  /** Whether it is as loud whoever makes it and whoever listens, as a shot is. */
  readonly loud: boolean;
}

export const shotNoise = (sim: Sim, maker: Unit): Noise => ({
  maker,
  reach: sim.detection.fireNoise,
  loud: true,
});

export const blowNoise = (sim: Sim, maker: Unit): Noise => ({
  maker,
  reach: sim.detection.blowNoise,
  loud: false,
});

export function stepNoise(sim: Sim, maker: Unit, stepType: StepType, opensDoor: boolean): Noise {
  const { sprintNoise, standardNoise, cautiousNoise, doorNoise } = sim.detection;
  const step = stepType === 'sprint' ? sprintNoise : stepType === 'standard' ? standardNoise : cautiousNoise;
  return { maker, reach: opensDoor ? Math.max(step, doorNoise) : step, loud: false };
}

/** TDETECT, Hearing: whether a Combatant is near enough to hear a Noise. */
function hears({ maker, reach, loud }: Noise, listener: Unit): boolean {
  const distance = 100 * tileDistance(maker.c.tile, listener.c.tile);
  return loud ? distance <= reach : distance * maker.factors.stealth <= reach * listener.factors.perception;
}

/** How what is looked at shows itself, for the Detection it gains. */
interface Shown {
  readonly at: number;
  readonly tile: TilePosition;
  /** What its motion multiplies the Detection by, in hundredths. */
  readonly motion: number;
  readonly kneeling: boolean;
  /** The Attribute factor of its `stealth`. */
  readonly stealth: number;
}

/**
 * TDETECT, Noticing: the Detection that a Combatant which shows itself so gains in a Time Unit from one opponent that
 * has it in sight.
 */
function detectionGained(sim: Sim, seer: Unit, shown: Shown): number {
  const { detection, rules } = sim;
  const posture =
    (shown.kneeling ? detection.kneelingDetection : 100) *
    (sheltered(sim.ground, shown.at, seer.at) ? detection.coverDetection : 100);
  return floorDiv(
    detection.detectionRate * seer.factors.perception * rules.sightRange * shown.motion * posture,
    shown.stealth * Math.max(1, tileDistance(seer.c.tile, shown.tile)) * 1_000_000,
  );
}

/**
 * TDETECT, Noticing, Motion: what the Step that a Combatant is making, the one that took effect in this Tick, or none,
 * multiplies its Detection by.
 */
function motionOf(sim: Sim, unit: Unit): number {
  const { action, lastStep } = unit.c;
  const step =
    action !== null && action.kind === 'step' ? action : lastStep?.at === sim.time ? lastStep : null;
  if (step === null) {
    return 100;
  }
  const { sprintDetection, standardDetection, cautiousDetection } = sim.detection;
  return step.stepType === 'sprint'
    ? sprintDetection
    : step.stepType === 'standard'
      ? standardDetection
      : cautiousDetection;
}

/** TDETECT, Detection in the state and the Tactical log: a side comes to have a Contact of which it had none. */
function logContact(sim: Sim, unit: Unit, by: ContactSense): void {
  sim.log.push({
    time: sim.time,
    kind: 'contact',
    side: otherSide(unit.c.side),
    combatant: unit.c.id,
    by,
    tile: unit.c.tile,
  });
}

/** TDETECT, Noticing: a Combatant comes to be Spotted. `first` gathers those Spotted for the first time. */
function spot(sim: Sim, unit: Unit, first: Unit[]): void {
  const { c } = unit;
  if (c.contact === null) {
    logContact(sim, unit, 'saw');
  }
  if (!c.spottedBefore) {
    first.push(unit);
  }
  c.spotted = true;
  c.spottedBefore = true;
  c.detectionHundredths = FULL;
  c.contact = null;
  contactChanged(sim, unit);
}

/**
 * TCOMBAT, Contacts, Spotted: a Combatant ceases to be Spotted, and its Contact keeps what it showed last, on the Tile
 * on which the Combatant stands, or on the one to which it is making a Step.
 */
function loseSight(sim: Sim, unit: Unit): void {
  const { c } = unit;
  const goes = c.action !== null && c.action.kind === 'step' ? c.action.to : null;
  c.spotted = false;
  c.detectionHundredths = Math.max(0, FULL - sim.detection.detectionFade);
  c.contact = {
    tile: goes ?? c.tile,
    facing: c.facing,
    kneeling: c.kneeling,
    lean: c.lean,
    ducking: isDucking(c),
    healthHundredths: c.healthHundredths,
    currentArmor: c.currentArmor,
    at: sim.time,
    by: 'saw',
    lookedHundredths: 0,
  };
  contactChanged(sim, unit);
}

/** TDETECT, How a Contact ends: the Contact that the other side has of a Combatant ends, on the Tile it showed. */
function endContact(sim: Sim, unit: Unit): void {
  // TAI, Search, Where a search starts: at the Tile of the Contact that ended last.
  sim.tacticians[otherSide(unit.c.side)].lost = unit.c.contact?.tile ?? unit.c.tile;
  unit.c.contact = null;
  contactChanged(sim, unit);
}

/**
 * TDETECT, How a Contact ends, Seen to fall: a Combatant ceased to be Able to fight. Where it was Spotted the Contact
 * of it ends, and otherwise the other side goes on with the Contact it has, or with none.
 */
export function fallFromSight(sim: Sim, unit: Unit): void {
  const { c } = unit;
  c.detectionHundredths = 0;
  if (c.spotted) {
    c.spotted = false;
    endContact(sim, unit);
  }
}

/**
 * TDETECT, Plain view: every Combatant Able to fight is Spotted throughout, from Begin, and from when it comes to.
 * Nothing else of these rules applies in it, so nobody sees it for the first time.
 */
export function showInPlainView(sim: Sim, unit: Unit): void {
  if (sim.from.plainView) {
    unit.c.spotted = true;
    unit.c.spottedBefore = true;
    unit.c.detectionHundredths = FULL;
    contactChanged(sim, unit);
  }
}

/**
 * TDETECT, Hearing: each Noise of a Tick that an opponent of a Combatant which is not Spotted hears gives the side of
 * that opponent a Contact of it. It is heard where nobody sees it, whether or not it outlives the Tick.
 */
function hear(sim: Sim, noises: readonly Noise[]): void {
  for (const noise of noises) {
    const { maker } = noise;
    if (maker.c.spotted) {
      continue;
    }
    let nearest: Unit | null = null;
    let least = Infinity;
    for (const unit of sim.units) {
      if (unit.able && unit.c.side !== maker.c.side && hears(noise, unit)) {
        const dx = unit.c.tile.x - maker.c.tile.x;
        const dy = unit.c.tile.y - maker.c.tile.y;
        if (dx * dx + dy * dy < least) {
          least = dx * dx + dy * dy;
          nearest = unit;
        }
      }
    }
    if (nearest === null) {
      continue;
    }
    const { tile, contact } = maker.c;
    if (contact === null) {
      logContact(sim, maker, 'heard');
    }
    // What a shot can take from it stays as the Contact before showed it, or is what it was at Begin.
    const known = contact ?? sim.from.begun?.[maker.place] ?? maker.c;
    maker.c.contact = {
      tile,
      facing: facingNearest(nearest.c.tile.x - tile.x, nearest.c.tile.y - tile.y),
      kneeling: false,
      lean: null,
      ducking: false,
      healthHundredths: known.healthHundredths,
      currentArmor: known.currentArmor,
      at: sim.time,
      by: 'heard',
      lookedHundredths: 0,
    };
    contactChanged(sim, maker);
  }
}

/**
 * TDETECT, Noticing and How a Contact ends, Found gone: what happens to a Combatant once in each Time Unit. `opponents`
 * are those of it Able to fight.
 */
function lookFor(sim: Sim, unit: Unit, opponents: readonly Unit[], first: Unit[]): void {
  const { c } = unit;
  if (unit.able) {
    const seers = opponents.filter((seer) => hasUnitInSight(sim, seer, unit));
    if (c.spotted) {
      if (seers.length === 0) {
        loseSight(sim, unit);
      }
      return;
    }
    if (seers.length === 0) {
      c.detectionHundredths = Math.max(0, c.detectionHundredths - sim.detection.detectionFade);
    } else {
      const shown: Shown = {
        at: unit.at,
        tile: c.tile,
        motion: motionOf(sim, unit),
        kneeling: c.kneeling,
        stealth: unit.factors.stealth,
      };
      let detection = c.detectionHundredths;
      for (const seer of seers) {
        detection += detectionGained(sim, seer, shown);
      }
      c.detectionHundredths = Math.min(FULL, detection);
      if (detection >= FULL) {
        spot(sim, unit, first);
        return;
      }
    }
  }
  const { contact } = c;
  if (contact === null) {
    return;
  }
  // Found gone: the side looks at the Tile of the Contact as long as it would take to notice one that kept still on it,
  // Kneeling, with a `stealth` of 100.
  const kept: Shown = {
    at: tileIndex(sim.ground, contact.tile),
    tile: contact.tile,
    motion: 100,
    kneeling: true,
    stealth: attributeFactor(sim.rules, ATTRIBUTE_DEFAULT),
  };
  let looked = contact.lookedHundredths;
  for (const seer of opponents) {
    if (hasTileInSight(sim, seer, kept.at)) {
      looked += detectionGained(sim, seer, kept);
    }
  }
  if (looked >= FULL) {
    endContact(sim, unit);
  } else if (looked !== contact.lookedHundredths) {
    c.contact = { ...contact, lookedHundredths: looked };
  }
}

/**
 * TDETECT: what each side comes to know after a Tick, and what it knows no longer: the Combatants that `shown` names
 * give themselves away, the opponents of those that made `noises` hear them, a Contact grows old, and once in each Time
 * Unit each side looks. Gives the Combatants that are Spotted for the first time.
 */
export function detect(sim: Sim, shown: Iterable<Unit>, noises: readonly Noise[]): Unit[] {
  const first: Unit[] = [];
  if (sim.from.plainView) {
    return first;
  }
  for (const unit of shown) {
    if (unit.able && !unit.c.spotted) {
      spot(sim, unit, first);
    }
  }
  hear(sim, noises);
  for (const unit of sim.units) {
    const { contact } = unit.c;
    if (contact !== null && sim.time >= contact.at + sim.detection.contactTime) {
      endContact(sim, unit);
    }
  }
  if (endsTimeUnit(sim.time)) {
    const able = {
      agents: sim.units.filter((unit) => unit.able && unit.c.side === 'agents'),
      enemies: sim.units.filter((unit) => unit.able && unit.c.side === 'enemies'),
    };
    for (const unit of sim.units) {
      lookFor(sim, unit, able[otherSide(unit.c.side)], first);
    }
  }
  return first;
}

/** The Combatant that stands on a Tile, or is making a Step to it, and that the other side does not see there. */
export const hiddenOn = (sim: Sim, side: Unit['c']['side'], tile: number): Unit | undefined =>
  sim.units.find(
    (unit) =>
      unit.able &&
      unit.c.side !== side &&
      !unit.c.spotted &&
      (unit.at === tile ||
        (unit.c.action !== null &&
          unit.c.action.kind === 'step' &&
          tileIndex(sim.ground, unit.c.action.to) === tile)),
  );
