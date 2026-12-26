/**
 * TDETECT: how each side of a Tactical combat comes to know of the Combatants of the other: by looking, by hearing, and
 * by what gives one away; and how what it knew of one ends. What a side knows of a Combatant is kept with that
 * Combatant: who of it looked for that Combatant and failed to notice it, whether it is Spotted, and the Contact that
 * the side has of it.
 *
 * All of it happens after a Tick, by the state that the Tick left. A Detection chance is a whole number of percent, and
 * a Noise a whole number of hundredths of a Tile.
 */
import { atan2, ratio, seedRng } from '../../../kernel/index.ts';
import { seededRandom } from '../../random.ts';
import { ATTRIBUTE_DEFAULT, attributeFactor } from './attributes.ts';
import { beginAnew } from './been.ts';
import type { Body, Posture } from './bodies.ts';
import { sightOf } from './fire.ts';
import { facingNearest, facingStep, type Facing } from './geometry.ts';
import { bodyOn, tileAt, tileIndex } from './ground.ts';
import { otherSide, type Side, type TilePosition } from './map.ts';
import type { StepType } from './movement.ts';
import { distanceOf, floorDiv, tileDistance } from './shots.ts';
import {
  bodyOfUnit,
  clearShareOf,
  contactChanged,
  hasTileInSight,
  isInSight,
  leanTileOf,
  lineOfFire,
  postureOf,
  weaponOfUnit,
  type Sim,
  type Unit,
} from './tactical-sim.ts';
import { isDucking, type ContactSense, type TacticalLook } from './tactical-state.ts';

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

/** A share from 0 to 1 as a whole number of percent, where `over` / `under` gives it in percent before it is limited. */
const percent = (over: number, under: number): number => Math.min(100, Math.max(0, floorDiv(over, under)));

/**
 * The angle, rounded down to a whole degree, between a Facing and the direction that goes `dx` columns east and `dy`
 * rows south.
 */
function degreesAside(facing: Facing, dx: number, dy: number): number {
  const step = facingStep(facing);
  const across = Math.abs(dx * step.y - dy * step.x);
  const along = dx * step.x + dy * step.y;
  // A machine number may fall short of an angle that is a whole degree, e.g. 45.
  return Math.floor((atan2(across, along) * 180) / Math.PI + 1e-9);
}

/** What a Detection chance is formed of before it counts what is hidden of the one looked at, each in percent. */
interface OpenLook {
  readonly distance: number;
  readonly angle: number;
  /** The cover share: how much of what is hidden counts. */
  readonly cover: number;
}

/**
 * TDETECT, Detection chance: the distance chance and the angle chance with which a Combatant notices one with the
 * stealth factor `stealth` that shows itself with the motion `motion` on a Tile, both in hundredths, and how much of
 * what is hidden of that one counts from there.
 */
function openLook(sim: Sim, seer: Unit, tile: TilePosition, motion: number, stealth: number): OpenLook {
  const { detection, rules } = sim;
  const dx = tile.x - seer.c.tile.x;
  const dy = tile.y - seer.c.tile.y;
  const distance = distanceOf(dx, dy);
  const cone = floorDiv(motion * seer.factors.perception, stealth);
  const { certainDistance, distanceFade, certainAngle, angleFade, closeDistance, farDistance } = detection;
  // Where x and y are the hundredths of X and Y, 1 − (distance − X × Y) / Z is (z × 100 − (distance × 10⁴ − x × y)) / z
  // percent.
  const distanceChance = percent(
    100 * distanceFade - (10_000 * distance - certainDistance * cone),
    distanceFade,
  );
  // The side loss is rounded up, so what it leaves is rounded down.
  const sideLoss =
    100 -
    percent(
      100 * angleFade - (10_000 * degreesAside(seer.c.facing, dx, dy) - certainAngle * cone),
      angleFade,
    );
  const sideShare = percent(100 * (100 * distance - closeDistance), farDistance - closeDistance);
  const excess = Math.max(0, seer.c.attributes.perception - rules.referenceAttribute);
  const coverStart = closeDistance + detection.closeDistancePerPerception * excess;
  const coverEnd = farDistance + detection.farDistancePerPerception * excess;
  return {
    distance: distanceChance,
    angle: floorDiv(10_000 - sideLoss * sideShare, 100),
    cover: percent(100 * (100 * distance - coverStart), coverEnd - coverStart),
  };
}

/** The Detection chance of such a look where nothing is hidden, which is the greatest it may be. */
const uncovered = ({ distance, angle }: OpenLook): number => floorDiv(distance * angle, 100);

/** The Detection chance of such a look at a body of which the share `seen` is seen, from 0 to 1. */
function covered({ distance, angle, cover }: OpenLook, seen: number): number {
  if (seen <= 0) {
    return 0;
  }
  // The hidden share is rounded up, past what a machine number may stray from a whole percent.
  const hidden = Math.max(0, Math.ceil(100 * (1 - seen) - 1e-9));
  const coverChance = floorDiv(10_000 - hidden * cover, 100);
  return floorDiv(distance * angle * coverChance, 10_000);
}

/**
 * TDETECT, Detection chance: the Detection chance, in percent, that a Combatant has for one with the stealth factor
 * `stealth` that shows itself with the motion `motion` on a Tile, both in hundredths, and of whose body it sees the
 * share `seen`, from 0 to 1.
 */
export const detectionChance = (
  sim: Sim,
  seer: Unit,
  tile: TilePosition,
  motion: number,
  stealth: number,
  seen: number,
): number => covered(openLook(sim, seer, tile, motion, stealth), seen);

/**
 * TCOMBAT, Tactical combat in the Session API, `getSightTiles`: the Detection chance that a Combatant has for one with a
 * `stealth` of 100 that makes a Standard step onto a Tile, in the open.
 */
export const openDetectionChance = (sim: Sim, seer: Unit, tile: TilePosition): number =>
  detectionChance(
    sim,
    seer,
    tile,
    sim.detection.standardDetection,
    attributeFactor(sim.rules, ATTRIBUTE_DEFAULT),
    1,
  );

/**
 * Whether a Step of a Combatant has just taken effect. In a Turn-based Tactical combat each Combatant counts its own
 * time, so there only the one whose Tactical action takes effect has just made one.
 */
const hasJustStepped = (sim: Sim, unit: Unit): boolean =>
  unit.c.lastStep?.at === sim.time && (!sim.turnBased || sim.acting === unit);

/**
 * TDETECT, Detection chance, Motion: that of the Step that a Combatant is making, of the one that took effect in this
 * Tick, or of none.
 */
function motionOf(sim: Sim, unit: Unit): number {
  const { action, lastStep } = unit.c;
  const { sprintDetection, standardDetection, cautiousDetection } = sim.detection;
  const step =
    action !== null && action.kind === 'step' ? action : hasJustStepped(sim, unit) ? lastStep : null;
  return step?.stepType === 'sprint'
    ? sprintDetection
    : step?.stepType === 'standard'
      ? standardDetection
      : cautiousDetection;
}

/** Where a Combatant stood and how it held itself, from which it looked. */
export interface Stood {
  readonly at: number;
  readonly facing: Facing;
  readonly kneeling: boolean;
  readonly lean: Posture['lean'];
}

export const stoodOf = ({ at, c }: Unit): Stood => ({
  at,
  facing: c.facing,
  kneeling: c.kneeling,
  lean: c.lean,
});

/**
 * TDETECT, When a Detection roll is made, A better look: whether a Combatant looks from another place than before: a
 * Step, a Rotation, a Kneel, a Stand up, or a Lean took effect, or it turned.
 */
const looksAnew = (unit: Unit, { at, facing, kneeling, lean }: Stood): boolean =>
  unit.at !== at || unit.c.facing !== facing || unit.c.kneeling !== kneeling || unit.c.lean !== lean;

/** What one opponent has in sight, for the Detection roll it may make. */
interface Sighted {
  /** The Combatant that a roll looks for, and whether it looks for it or for nobody on the Tile of its Contact. */
  readonly unit: Unit;
  readonly of: 'notice' | 'gone';
  readonly open: OpenLook;
  /** The share of the body, from 0 to 1, that the opponent would see if nobody else stood in the way; soon found. */
  readonly clear: () => number;
  /** The share of the body that the opponent sees, from 0 to 1; asked only where it matters, as it takes long. */
  readonly seen: () => number;
  /** A roll is made whatever was rolled before, e.g. after a throw. */
  readonly always: boolean;
  /** The opponent looks from another place than before. */
  readonly anew: boolean;
}

/** What came of one opponent that has something in sight. */
interface Looked {
  /** The greatest Detection chance it has had. */
  readonly greatest: number;
  /** The Detection chance of its Detection roll, where one was made and succeeded; null otherwise. */
  readonly noticed: number | null;
}

/**
 * TDETECT, When a Detection roll is made: one opponent that has something in sight makes a Detection roll where it has
 * made none yet (`greatest` is undefined), where one is made in any case, or where it looks from another place and its
 * Detection chance is greater than any it has had.
 */
function look(sim: Sim, seer: Unit, sighted: Sighted, greatest: number | undefined): Looked {
  const { unit, of, open, clear, seen, always, anew } = sighted;
  const due = always || greatest === undefined;
  // In most Ticks nobody moves who matters to a look, and its chance is none greater than before.
  if (!due && (uncovered(open) <= greatest || covered(open, clear()) <= greatest)) {
    return { greatest, noticed: null };
  }
  const chance = uncovered(open) === 0 ? 0 : covered(open, seen());
  const most = Math.max(greatest ?? 0, chance);
  if (!due && (!anew || chance <= greatest)) {
    return { greatest: most, noticed: null };
  }
  const succeeds =
    chance >= 100 ||
    (chance > 0 &&
      seededRandom(seedRng(`${sim.seed}#${of}#${sim.time}#${unit.c.id}#${seer.c.id}`), []).chance(
        `tdetect.${of}`,
        ratio(chance, 100),
      ));
  return { greatest: most, noticed: succeeds ? chance : null };
}

/** The list `looks` with the greatest Detection chance of one opponent, or `looks` itself where it holds it already. */
function withLook(
  looks: readonly TacticalLook[],
  combatant: string,
  chance: number,
): readonly TacticalLook[] {
  const place = looks.findIndex((each) => each.combatant === combatant);
  if (place >= 0 && looks[place]?.chance === chance) {
    return looks;
  }
  const entry: TacticalLook = { combatant, chance };
  return place < 0 ? [...looks, entry] : looks.with(place, entry);
}

/** What `looks` holds of one opponent: the greatest Detection chance it has had; undefined where it made no roll. */
const greatestOf = (looks: readonly TacticalLook[], combatant: string): number | undefined =>
  looks.find((each) => each.combatant === combatant)?.chance;

/**
 * The Tile by which a Combatant has another in sight: the one on which that one stands, or else the one toward which
 * that one leans; -1 where it has neither in sight.
 */
function sightedOn(sim: Sim, seer: Unit, unit: Unit): number {
  // A quick answer for those too far apart, however either leans.
  const dx = unit.c.tile.x - seer.c.tile.x;
  const dy = unit.c.tile.y - seer.c.tile.y;
  const most = seer.sightRange + 2;
  if (dx * dx + dy * dy > most * most) {
    return -1;
  }
  if (hasTileInSight(sim, seer, unit.at)) {
    return unit.at;
  }
  const leansOver = leanTileOf(sim, unit);
  return leansOver >= 0 && hasTileInSight(sim, seer, leansOver) ? leansOver : -1;
}

/** TDETECT, Detection in the state and the Tactical log: the Detection roll that brought a Contact. */
type Noticed = { readonly combatant: string; readonly chance: number };

/** TDETECT, Detection in the state and the Tactical log: a side comes to have a Contact of which it had none. */
function logContact(sim: Sim, unit: Unit, by: ContactSense, noticed: Noticed | null): void {
  sim.log.push({
    time: sim.time,
    kind: 'contact',
    side: otherSide(unit.c.side),
    combatant: unit.c.id,
    by,
    noticed,
    tile: unit.c.tile,
  });
  for (const other of sim.units) {
    if (other.c.side !== unit.c.side) {
      beginAnew(other);
    }
  }
}

/**
 * TDETECT, Noticing: a Combatant comes to be Spotted, by the Detection roll `noticed`, or with null, as it gave itself
 * away. `first` gathers those Spotted for the first time.
 */
function spot(sim: Sim, unit: Unit, noticed: Noticed | null, first: Unit[]): void {
  const { c } = unit;
  if (c.contact === null) {
    logContact(sim, unit, 'saw', noticed);
  }
  if (!c.spottedBefore) {
    first.push(unit);
  }
  c.spotted = true;
  c.spottedBefore = true;
  c.overlookedBy = [];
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
    lookedBy: [],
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
 * TDETECT, How a Contact ends, Fallen: a Combatant ceased to be Able to fight. The Contact of it ends, whether or not
 * anybody saw it fall, so that nobody goes on looking for it or shooting at it, e.g. through a Hedge.
 */
export function fallFromSight(sim: Sim, unit: Unit): void {
  const { c } = unit;
  c.overlookedBy = [];
  if (c.spotted || c.contact !== null) {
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
    contactChanged(sim, unit);
  }
}

/**
 * TDETECT, Hearing: each Noise of a Tick that an opponent of a Combatant which is not Spotted hears gives the side of
 * that opponent a Contact of it. It is heard where nobody sees it, unless it falls in the same Tick.
 */
function hear(sim: Sim, noises: readonly Noise[]): void {
  for (const noise of noises) {
    const { maker } = noise;
    if (maker.c.spotted || !maker.able) {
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
      logContact(sim, maker, 'heard', null);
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
      lookedBy: [],
    };
    contactChanged(sim, maker);
  }
}

/** What the looks after one Tick are made with. */
interface Looking {
  /** The Combatants of each side that are Able to fight. */
  readonly able: Readonly<Record<Side, readonly Unit[]>>;
  /** For each Combatant, by its place: whether it looks from another place than before the Tick. */
  readonly anew: readonly boolean[];
}

/**
 * TDETECT, Noticing: each opponent that has a Combatant in sight that is not Spotted looks for it, where a Detection
 * roll is due. `throws` says whether a throw of the Combatant took effect in this Tick.
 */
function lookFor(sim: Sim, unit: Unit, looking: Looking, throws: boolean, first: Unit[]): void {
  const { c } = unit;
  if (hasJustStepped(sim, unit)) {
    // New to it: a Step of the Combatant took effect, so what was rolled for it on the Tile before counts no more.
    c.overlookedBy = [];
  }
  const motion = throws ? sim.detection.standardDetection : motionOf(sim, unit);
  for (const seer of looking.able[otherSide(c.side)]) {
    const on = sightedOn(sim, seer, unit);
    if (on < 0) {
      continue;
    }
    const { greatest, noticed } = look(
      sim,
      seer,
      {
        unit,
        of: 'notice',
        open: openLook(sim, seer, tileAt(sim.ground, on), motion, unit.factors.stealth),
        clear: () => clearShareOf(sim, seer, c.tile, postureOf(unit), c.facing),
        seen: () => lineOfFire(sim, seer, unit).share,
        always: throws,
        anew: looking.anew[seer.place] === true,
      },
      greatestOf(c.overlookedBy, seer.c.id),
    );
    if (noticed !== null) {
      spot(sim, unit, { combatant: seer.c.id, chance: noticed }, first);
      return;
    }
    c.overlookedBy = withLook(c.overlookedBy, seer.c.id, greatest);
  }
}

/** Whether a Combatant Able to fight stands on a Tile or is making a Step to it. */
const isOnOrGoesTo = (sim: Sim, unit: Unit, tile: number): boolean =>
  unit.able &&
  (unit.at === tile ||
    (unit.c.action !== null &&
      unit.c.action.kind === 'step' &&
      tileIndex(sim.ground, unit.c.action.to) === tile));

/**
 * TDETECT, How a Contact ends, Found gone: each opponent of a Combatant that is not Spotted looks at the Tile of its
 * Contact, where it neither stands nor goes, as if a Combatant with a `stealth` of 100 stood there Kneeling.
 */
function lookAtContact(sim: Sim, unit: Unit, looking: Looking): void {
  const { contact } = unit.c;
  if (contact === null) {
    return;
  }
  const { tile } = contact;
  const at = tileIndex(sim.ground, tile);
  if (isOnOrGoesTo(sim, unit, at)) {
    return;
  }
  const { ground } = sim;
  const posture: Posture = { kneeling: true, lean: null, ducking: false, figure: unit.figure };
  let body: Body | null = null;
  let { lookedBy } = contact;
  for (const seer of looking.able[otherSide(unit.c.side)]) {
    if (!hasTileInSight(sim, seer, at)) {
      continue;
    }
    const { greatest, noticed } = look(
      sim,
      seer,
      {
        unit,
        of: 'gone',
        open: openLook(
          sim,
          seer,
          tile,
          sim.detection.cautiousDetection,
          attributeFactor(sim.rules, ATTRIBUTE_DEFAULT),
        ),
        clear: () => clearShareOf(sim, seer, tile, posture, contact.facing),
        seen: () => {
          body ??= bodyOn(ground, tile, posture, contact.facing);
          // Whoever stands on that Tile stands where the one looked for would.
          const others = sim.units.filter((other) => other.able && other !== seer && other.at !== at);
          return sightOf(
            ground.fire,
            weaponOfUnit(sim, seer, tile),
            body,
            others.map((other) => bodyOfUnit(sim, other)),
          ).share;
        },
        always: false,
        anew: looking.anew[seer.place] === true,
      },
      greatestOf(lookedBy, seer.c.id),
    );
    if (noticed !== null) {
      endContact(sim, unit);
      return;
    }
    lookedBy = withLook(lookedBy, seer.c.id, greatest);
  }
  if (lookedBy !== contact.lookedBy) {
    unit.c.contact = { ...contact, lookedBy };
  }
}

/**
 * TDETECT: what each side comes to know after a Tick, and what it knows no longer: the Combatants that `shown` names
 * give themselves away; the opponents of each other Combatant look for it, where it was in `before` gives them a better
 * look or it is among `throwers`, those of which a throw took effect; the opponents of those that made `noises` hear
 * them; one that nobody has in sight is Spotted no more; a Contact grows old; and each side looks whether the one it
 * has a Contact of is gone. `before` is where each Combatant stood before the Tick, by its place. Gives the Combatants
 * that are Spotted for the first time.
 */
export function detect(
  sim: Sim,
  before: readonly Stood[],
  shown: Iterable<Unit>,
  throwers: ReadonlySet<Unit>,
  noises: readonly Noise[],
): Unit[] {
  const first: Unit[] = [];
  if (sim.from.plainView) {
    return first;
  }
  const able = (side: Side): Unit[] => sim.units.filter((unit) => unit.able && unit.c.side === side);
  const looking: Looking = {
    able: { agents: able('agents'), enemies: able('enemies') },
    anew: sim.units.map((unit) => looksAnew(unit, before[unit.place] as Stood)),
  };
  for (const unit of shown) {
    if (unit.able && !unit.c.spotted) {
      spot(sim, unit, null, first);
    }
  }
  for (const unit of sim.units) {
    if (unit.able && !unit.c.spotted) {
      lookFor(sim, unit, looking, throwers.has(unit), first);
    }
  }
  hear(sim, noises);
  for (const unit of sim.units) {
    const { contact, spotted } = unit.c;
    if (spotted && !isInSight(sim, unit)) {
      loseSight(sim, unit);
    } else if (contact !== null && sim.time >= contact.at + sim.detection.contactTime) {
      endContact(sim, unit);
    }
    lookAtContact(sim, unit, looking);
  }
  return first;
}

/** The Combatant that stands on a Tile, or is making a Step to it, and that the other side does not see there. */
export const hiddenOn = (sim: Sim, side: Unit['c']['side'], tile: number): Unit | undefined =>
  sim.units.find((unit) => unit.c.side !== side && !unit.c.spotted && isOnOrGoesTo(sim, unit, tile));
