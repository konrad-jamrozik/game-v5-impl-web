/**
 * QCOMBAT: how a Quick combat is fought, i.e. a fight by numbers alone, in which nobody stands anywhere. It starts from
 * the Tactical setup seed of a Tactical combat and comes to a Result of the same form, so whoever has Tactical combats
 * fought can have Quick combats fought in their place.
 *
 * Both sides fight in Combat rounds. In each of them one side has its Phase and then the other, and in its Phase each
 * member of a side does one thing: they use an Explosive, shoot, or strike, unless they are Ducking or Unnerved or find
 * no place to shoot from. The numbers of a QuickCombatGround stand for the Combat map. They and those of the
 * QuickCombatModel are measured from Tactical combats with `npm run quick:fit`, and `npm run quick:compare` tells
 * how far Quick combats lie from them. What a shot, a Blast, a Blow, a wound, or a fright does to somebody follows the
 * rules and the values of a Tactical combat.
 */
import {
  EngineDefect,
  atan,
  exp,
  exp2,
  log2,
  must,
  nextU32,
  pow,
  seedRng,
  valueAt,
} from '../../../kernel/index.ts';
import { ratingOfWorth, worthOf } from '../combat/combat-rating.ts';
import { damageBounds, damageEffects, retreatedCheckHolds, type SideHealth } from '../combat/combat.ts';
import {
  averageLevel,
  levelFactor,
  levelWounded,
  strikeChanceOf,
  type Attributes,
} from '../tactical-combat/attributes.ts';
import type { CombatantResult, TacticalCombatResult } from '../tactical-combat/combat-result.ts';
import {
  lengthPlaceOf,
  openChance,
  spreadPlace,
  tableInTheOpen,
} from '../tactical-combat/tactical-ai/estimate.ts';
import { chanceToPass } from '../tactical-combat/fire.ts';
import type { Side } from '../tactical-combat/map.ts';
import type { TacticalSetupSeed } from '../tactical-combat/setup-seed.ts';
import { TIME_UNIT, blowDamageOf } from '../tactical-combat/shots.ts';
import { alwaysHits, statsOf, type Stats } from '../tactical-combat/stats.ts';
import { suppliedOf, type TacticalContent } from '../tactical-combat/tactical-combat.ts';
import type { Explosive } from '../tactical-combat/explosives.ts';
import {
  explosiveTokensAtBegin,
  type TacticalCombatSetup,
  type TacticalCondition,
} from '../tactical-combat/tactical-state.ts';
import type { QuickCombatGroundGdr, QuickCombatModelGdr, QuickShooting } from '../../../gdr/index.ts';
import { reject, type Rejection } from '../../result.ts';
import type { CombatOutcome } from '../../state/types.ts';

const SIDES = ['agents', 'enemies'] as const;
const other = (side: Side): Side => (side === 'agents' ? 'enemies' : 'agents');

/** What a Quick combat is fought with. */
export interface QuickBuild {
  readonly content: TacticalContent;
  readonly model: QuickCombatModelGdr;
  /** By the `id` of the Combat map. */
  readonly grounds: ReadonlyMap<string, QuickCombatGroundGdr>;
}

/**
 * Who fights a Quick combat, on the numbers of which Combat map, and what its random outcomes derive from; and with the
 * values of which Variant, as a TacticalCombatSetup says it.
 */
export type QuickSetup = Pick<TacticalSetupSeed, 'agents' | 'enemies' | 'map' | 'seed'> &
  Pick<TacticalCombatSetup, 'variant'>;

/** How somebody is at a moment of a Quick combat. */
export interface QuickState {
  readonly healthHundredths: number;
  readonly armorPoints: number;
  readonly exhaustionHundredths: number;
  readonly condition: TacticalCondition;
  /** Whether it is their Stun that has them Incapacitated. */
  readonly unconscious: boolean;
  readonly ducking: boolean;
  readonly unnerved: boolean;
  /** What they count for in the Combat rating of their side, 0 unless they are Able to fight. */
  readonly rating: number;
}

/** How somebody is once an attack or the end of a Combat round has changed them. */
export interface QuickChange {
  readonly combatant: number;
  readonly now: QuickState;
}

/** What somebody did in their turn in a Phase. */
export interface QuickAttack {
  readonly round: number;
  readonly by: number;
  readonly target: number;
  readonly kind: 'shots' | 'blast' | 'blows';
  readonly explosive: string | null;
  readonly distance: number;
  /** Whether the target had cover or was Ducking. */
  readonly covered: boolean;
  /** The Hit chance of a Fire or of a Blow, from 0 to 1. */
  readonly chance: number;
  /** What it would be at somebody standing in the open. */
  readonly open: number;
  readonly fires: number;
  readonly harmed: readonly QuickHarm[];
  /** Everybody whom it changed, whoever saw somebody fall among them. */
  readonly changed: readonly QuickChange[];
}

export interface QuickHarm {
  readonly combatant: number;
  readonly hits: number;
  readonly armorRemoved: number;
  readonly healthRemovedHundredths: number;
  readonly stun: number;
}

/** One Combat round, and how the Combatants are as it ends. */
export interface QuickRound {
  readonly first: Side;
  /** How far apart the sides are in it, in Tiles. */
  readonly distance: number;
  /** Who has cover in it. */
  readonly covered: readonly boolean[];
  /** Who would have attacked in it and found no place to do so from. */
  readonly placeless: readonly boolean[];
  readonly able: readonly boolean[];
  readonly ducking: readonly boolean[];
  readonly unnerved: readonly boolean[];
  /** The Combat rating of each side as it ends. */
  readonly ratings: Readonly<Record<Side, number>>;
  /** Everybody whom its end changed, e.g. who gets up again. */
  readonly changed: readonly QuickChange[];
}

/** How a Quick combat went. A Combatant is named by their place among the Agents and then the Enemies, from 0 on. */
export interface QuickRecord {
  /** How everybody is before the first Combat round. */
  readonly start: readonly QuickState[];
  readonly attacks: readonly QuickAttack[];
  readonly rounds: readonly QuickRound[];
}

/** Somebody in a Quick combat. */
interface Fighter {
  readonly place: number;
  readonly inSide: number;
  readonly side: Side;
  readonly attributes: Attributes;
  readonly weaponId: string;
  /** Null for who has nothing to shoot with. */
  readonly weapon: QuickShooting | null;
  /** What the odds of finding a place to shoot from are multiplied by. */
  readonly eagerness: number;
  /** How much of the other side's fire they draw, against everybody else of their side. */
  readonly drawsFire: number;
  /** The Fires they make in a Combat round in which they shoot, on average. */
  readonly fires: number;
  /** Whom they last meant to harm. */
  aimsAt: Fighter | null;
  readonly pellets: number;
  readonly bounds: { readonly lo: number; readonly hi: number };
  readonly blowBounds: { readonly lo: number; readonly hi: number };
  readonly stats: Stats;
  readonly mostHealth: number;
  /** The Terror they do to whoever sees them for the first time; 0 once they have shown. */
  terror: number;
  readonly explosives: { readonly explosive: Explosive; count: number }[];
  health: number;
  armor: number;
  exhaustion: number;
  rounds: number | null;
  condition: TacticalCondition;
  unconscious: boolean;
  able: boolean;
  /** Stun, in points. */
  stun: number;
  /** Composure damage, as a share of their Ducking threshold. */
  pressed: number;
  ducking: boolean;
  /** Morale damage, in hundredths, and until which Combat round they are Unnerved. */
  morale: number;
  unnervedUntil: number;
  /** The part of the place in an Open Hit chance table that their Firing cone gives. */
  conePlace: number;
  dealt: number;
  taken: number;
  killedBy: number | null;
  /** What they count for in a Combat rating, before what they have lost is taken off it. */
  worth: number;
}

/** At each place of an Open Hit chance table: which share of its whole Composure damage a Fire does to its target. */
let closeness: Float64Array | null = null;
/** The width at the target, in Tiles, at the first place of an Open Hit chance table, and the places for a doubling. */
const LEAST_WIDTH = 0.25 / 15;
const PLACES_EACH = 4;
function closenessAt(place: number, reach: number): number {
  if (closeness === null) {
    closeness = new Float64Array(64);
    const parts = 20;
    for (let at = 0; at < closeness.length; at += 1) {
      const width = LEAST_WIDTH * exp2(at / PLACES_EACH);
      let sum = 0;
      for (let part = 0; part < parts; part += 1) {
        // A distance of one Tile, at which the Spread is as wide as asked for.
        sum += chanceToPass((atan(width) * 180) / Math.PI, (reach * (part + 0.5)) / parts);
      }
      closeness[at] = sum / parts;
    }
  }
  return closeness[Math.max(0, Math.min(closeness.length - 1, Math.round(place)))] as number;
}

/** The `id` of the Combat map on whose numbers a Quick combat is fought. */
export const mapOfQuickSetup = ({ map }: Pick<QuickSetup, 'map'>): string =>
  typeof map === 'string' ? map : map.id;

/**
 * Fights the Quick combat of a Tactical setup seed to its end. Whether it is `recorded` changes nothing of it; the
 * record of one that is not is empty.
 */
export function foughtQuickly(
  build: QuickBuild,
  held: QuickSetup,
  recorded = false,
): { readonly result: TacticalCombatResult; readonly record: QuickRecord } | Rejection {
  const { content, model } = build;
  const { rules, strain, combatParameters: combat } = content;
  const read = { rules, strain, mode: 'simultaneous' } as const;
  const mapId = mapOfQuickSetup(held);
  const ground = build.grounds.get(mapId);
  if (ground === undefined) {
    return reject(
      'no_quick_combat_ground',
      `No Quick combat can be fought on the Combat map ${mapId}, because it has no numbers for one.`,
    );
  }
  const rng = seedRng(`${held.seed}#quick`);
  const draw = (): number => nextU32(rng) / 4_294_967_296;
  const between = ({ lo, hi }: { readonly lo: number; readonly hi: number }): number =>
    hi <= lo ? lo : lo + Math.floor(draw() * (hi - lo + 1));
  /** A whole number that is as large as `amount` on average. */
  const wholeOf = (amount: number): number => Math.floor(amount) + (draw() < amount % 1 ? 1 : 0);

  const fighters: Fighter[] = [];
  const able: Record<Side, number> = { agents: 0, enemies: 0 };
  for (const side of SIDES) {
    const supplied = suppliedOf(held[side], side, Infinity, content.handlings, content, read);
    if (!Array.isArray(supplied)) {
      return supplied;
    }
    supplied.forEach((entry, inSide) => {
      const { handling, attributes, mostHealthHundredths, healthHundredths } = entry;
      const stats = statsOf(read, { attributes, healthHundredths, mostHealthHundredths });
      const pellets = handling.pellets ?? 1;
      const weapon =
        handling.shotTypes.length === 0
          ? null
          : must(
              model.weapons[entry.weapon],
              `How somebody shoots with the ${entry.weapon} in a Quick combat`,
            );
      const above = (level: number): number => (level - rules.exactLevel) / 100;
      const eagerness =
        (weapon?.often ?? 1) *
        pow(stats.quickness, -model.reflexesExponent) *
        exp(
          model.boldness[side] * above(averageLevel(attributes)) +
            model.alertness * above(attributes.perception),
        );
      const fighter: Fighter = {
        place: fighters.length,
        inSide,
        side,
        attributes,
        weaponId: entry.weapon,
        weapon,
        eagerness,
        drawsFire:
          pow(eagerness, model.drawnFireExponent) * exp(-model.alertness * above(attributes.stealth)),
        aimsAt: null,
        fires: weapon?.fires ?? 0,
        pellets,
        bounds: damageBounds(entry.weaponDamage, combat, pellets),
        blowBounds: damageBounds(blowDamageOf(rules, handling), combat),
        stats,
        mostHealth: mostHealthHundredths,
        terror: entry.terror,
        explosives: Object.entries(entry.explosives).map(([id, count]) => ({
          explosive: must(
            content.explosives.find((each) => each.id === id),
            id,
          ),
          count,
        })),
        health: healthHundredths,
        armor: entry.effectiveArmor,
        exhaustion: entry.exhaustionHundredths,
        rounds: entry.rounds,
        condition: 'ableToFight',
        unconscious: false,
        able: false,
        stun: 0,
        pressed: 0,
        ducking: false,
        morale: 0,
        unnervedUntil: 0,
        conePlace: 0,
        dealt: 0,
        taken: 0,
        killedBy: null,
        worth: 0,
      };
      fighters.push(fighter);
      weigh(fighter);
      aim(fighter);
      settle(fighter);
    });
  }
  const members = {
    agents: fighters.filter(({ side }) => side === 'agents'),
    enemies: fighters.filter(({ side }) => side === 'enemies'),
  };
  const table = tableInTheOpen(0);

  /** Works out what somebody counts for in a Combat rating, once they have used an Explosive. */
  function weigh(fighter: Fighter): void {
    fighter.worth = worthOf(
      fighter.attributes,
      fighter.weaponId,
      fighter.explosives.map(({ explosive, count }) => [explosive.id, count]),
      content.rating,
    );
  }
  /** VARIANT, Cheats, Always hitting: whether every shot of somebody hits whom they shoot at, also behind cover. */
  function neverMisses({ side }: Fighter): boolean {
    return alwaysHits(content.variant, side);
  }
  /** Works out the Firing cone of somebody, once they have been wounded. */
  function aim(fighter: Fighter): void {
    if (fighter.weapon !== null) {
      const level = levelWounded(
        rules,
        fighter.attributes.shootingAccuracy,
        fighter.health,
        fighter.mostHealth,
      );
      fighter.conePlace = spreadPlace(
        neverMisses(fighter) ? 0 : fighter.weapon.spread * levelFactor(rules, level),
      );
    }
  }
  /** Works out whether somebody is Able to fight. */
  function settle(fighter: Fighter): void {
    const { health, mostHealth } = fighter;
    fighter.condition =
      health <= 0
        ? 'dead'
        : 100 * health <= rules.incapacitatedHealthShare * mostHealth ||
            fighter.exhaustion >= 100 * strain.collapseExhaustion
          ? 'incapacitated'
          : 'ableToFight';
    const now = fighter.condition === 'ableToFight' && !fighter.unconscious;
    if (now !== fighter.able) {
      fighter.able = now;
      able[fighter.side] += now ? 1 : -1;
    }
  }
  const ratingOfFighter = ({ able: isAble, worth, health, armor, exhaustion }: Fighter): number =>
    isAble ? Math.round(ratingOfWorth(worth, health, armor, exhaustion, content.rating)) : 0;
  const ratingOf = (side: Side): number =>
    members[side].reduce((sum, fighter) => sum + ratingOfFighter(fighter), 0);
  const healthOf = (side: Side): number =>
    members[side].reduce((sum, fighter) => sum + (fighter.able ? fighter.health : 0), 0);
  const startHealth = { agents: healthOf('agents'), enemies: healthOf('enemies') };
  const sideHealth = (side: Side): SideHealth => ({ start: startHealth[side], left: healthOf(side) });

  let round = 0;
  /** Of one who is dead, nothing else counts any more. */
  const isUnconscious = ({ unconscious, condition }: Fighter): boolean => unconscious && condition !== 'dead';
  const conditionOf = (fighter: Fighter): TacticalCondition =>
    isUnconscious(fighter) ? 'incapacitated' : fighter.condition;
  const stateOf = (fighter: Fighter): QuickState => ({
    healthHundredths: fighter.health,
    armorPoints: fighter.armor,
    exhaustionHundredths: fighter.exhaustion,
    condition: conditionOf(fighter),
    unconscious: isUnconscious(fighter),
    ducking: fighter.able && fighter.ducking,
    unnerved: fighter.able && fighter.unnervedUntil >= round && round > 0,
    rating: ratingOfFighter(fighter),
  });
  let known = recorded ? fighters.map(stateOf) : [];
  const start = known;
  /** Everybody who is otherwise than when this was last asked. */
  const changes = (): QuickChange[] => {
    const now = fighters.map(stateOf);
    const changed = now.flatMap((state, combatant) => {
      const before = known[combatant] as QuickState;
      return (Object.keys(state) as (keyof QuickState)[]).every((key) => state[key] === before[key])
        ? []
        : [{ combatant, now: state }];
    });
    known = now;
    return changed;
  };
  const attacks: QuickAttack[] = [];
  const roundsHeld: QuickRound[] = [];
  const recordAttack = (attack: Omit<QuickAttack, 'round' | 'changed'>): void => {
    attacks.push({ round, ...attack, changed: changes() });
  };
  /** Who found no place to attack from in the present Combat round, by their places. */
  const placeless = new Set<number>();

  /** Who has cover is drawn apart from everything else, so that it can be told of somebody nobody shoots at too. */
  const { key: coverKey } = seedRng(`${held.seed}#cover`);
  const isCovered = ({ place, side }: Fighter): boolean =>
    valueAt(coverKey, round * fighters.length + place) / 4_294_967_296 < ground.cover[side];

  const shake = (fighter: Fighter, damage: number): void => {
    const { nerveThreshold } = fighter.stats;
    fighter.morale = Math.max(0, Math.min(2 * nerveThreshold, fighter.morale + damage));
    const tired =
      Math.max(0, fighter.exhaustion / 100 - strain.exhaustionFree) * strain.exhaustionMoraleDamage;
    const above = fighter.morale + tired - nerveThreshold;
    if (damage > 0 && above > 0 && fighter.unnervedUntil < round && draw() < above / nerveThreshold) {
      fighter.unnervedUntil = round + Math.round(strain.unnervedTime / rules.phaseTime);
      fighter.morale = Math.min(fighter.morale, (strain.rallyShare * nerveThreshold) / 100);
    }
  };
  /** What everybody of a side feels on average who is Able to fight, i.e. what those feel who see it. */
  const shakeSide = (side: Side, damage: number): void => {
    for (const each of members[side]) {
      if (each.able) {
        shake(each, model.witnessShare * damage);
      }
    }
  };
  /** TSTRAIN, Morale damage: an Enemy shows for the first time, as they do something or as something is done to them. */
  const shown = (fighter: Fighter): void => {
    if (fighter.terror > 0) {
      const damage = 100 * fighter.terror;
      fighter.terror = 0;
      shakeSide(other(fighter.side), damage);
    }
  };
  const press = (fighter: Fighter, hundredths: number): void => {
    fighter.pressed = Math.min(2, fighter.pressed + hundredths / fighter.stats.duckingThreshold);
    if (fighter.pressed >= 1) {
      fighter.ducking = true;
    }
  };
  /** What damage outcomes and Stun, all at once, do to somebody; gives what they took. */
  const harm = (by: Fighter, target: Fighter, damages: readonly number[], stun: number): QuickHarm => {
    const was = target.able;
    let armorRemoved = 0;
    let healthRemovedHundredths = 0;
    for (const damage of damages) {
      const done = damageEffects(damage, target.armor, target.health);
      target.armor -= done.armorRemoved;
      target.health -= done.healthRemovedHundredths;
      armorRemoved += done.armorRemoved;
      healthRemovedHundredths += done.healthRemovedHundredths;
    }
    target.taken += healthRemovedHundredths;
    if (by.side !== target.side) {
      by.dealt += healthRemovedHundredths;
    }
    if (target.health <= 0 && target.killedBy === null) {
      target.killedBy = by.place;
    }
    target.stun += stun;
    if (target.stun > 0 && 100 * target.stun >= target.health) {
      target.unconscious = true;
    }
    if (healthRemovedHundredths > 0) {
      aim(target);
    }
    settle(target);
    if (was && !target.able) {
      // What one fall does, by how many the side of the fallen had at the start.
      const of = members[target.side].length;
      shakeSide(target.side, Math.min(strain.fallMoraleDamageMost, Math.floor(strain.fallMoraleDamage / of)));
      shakeSide(
        other(target.side),
        -Math.min(strain.winMoraleDamageMost, Math.floor(strain.winMoraleDamage / of)),
      );
    } else if (was && healthRemovedHundredths > 0) {
      shake(target, Math.floor((strain.woundMoraleDamage * healthRemovedHundredths) / target.mostHealth));
    }
    return {
      combatant: target.place,
      hits: damages.length,
      armorRemoved,
      healthRemovedHundredths,
      stun,
    };
  };
  /** How many of some tries succeed, each with the same chance, from one draw. */
  const successesOf = (tries: number, chance: number): number => {
    if (chance >= 1) {
      return tries;
    }
    let none = 1;
    for (let each = 0; each < tries; each += 1) {
      none *= 1 - chance;
    }
    let left = draw();
    let share = none;
    let successes = 0;
    while (left >= share && successes < tries) {
      left -= share;
      successes += 1;
      share *= (chance * (tries - successes + 1)) / ((1 - chance) * successes);
    }
    return successes;
  };
  /** The damage outcomes of so many hits, up to the one that brings the target down: the others hit nobody any more. */
  const damagesOf = (hits: number, bounds: Fighter['bounds'], target: Fighter): number[] => {
    const downAt = (rules.incapacitatedHealthShare * target.mostHealth) / 100;
    let left = 100 * target.armor + target.health;
    const damages: number[] = [];
    while (damages.length < hits && left > downAt) {
      const damage = between(bounds);
      damages.push(damage);
      left -= 100 * damage;
    }
    return damages;
  };

  const shoot = (shooter: Fighter, target: Fighter, far: number): void => {
    const place =
      shooter.conePlace +
      lengthPlaceOf(far * far) +
      PLACES_EACH * log2(1 + (strain.duckingSpread / 100) * Math.min(1, shooter.pressed));
    const sure = neverMisses(shooter);
    const open = sure ? 1 : openChance(table, place) / 1000;
    const covered = target.ducking || isCovered(target);
    const chance = covered && !sure ? open * model.coverShare : open;
    const fires = Math.min(shooter.rounds ?? Infinity, Math.max(1, wholeOf(shooter.fires)));
    if (shooter.rounds !== null) {
      shooter.rounds -= fires;
    }
    let harmed: QuickHarm | null = null;
    if (target.able) {
      const near =
        model.pressure * closenessAt(place, strain.composureDamageRadius / 100) * strain.shotComposureDamage;
      for (let fire = 0; fire < fires; fire += 1) {
        press(target, target.ducking ? (near * strain.duckingComposureShare) / 100 : near);
      }
      const damages = damagesOf(successesOf(fires * shooter.pellets, chance), shooter.bounds, target);
      if (damages.length > 0) {
        harmed = harm(shooter, target, damages, 0);
      }
    }
    if (recorded) {
      recordAttack({
        by: shooter.place,
        target: target.place,
        kind: 'shots',
        explosive: null,
        distance: far,
        covered,
        chance,
        open,
        fires,
        harmed: harmed === null ? [] : [harmed],
      });
    }
  };

  const explode = (by: Fighter, target: Fighter, explosive: Explosive, far: number): void => {
    const radius = explosive.blastRadius / 100;
    const others = members[target.side].filter((each) => each !== target && each.able);
    // How many others stand near, by chance, each as likely as the next.
    const share = Math.min(
      1,
      (model.blastNeighbours[target.side] * radius * radius) / Math.max(1, others.length),
    );
    const reached = [target];
    for (const each of others) {
      const at = draw();
      if (at < share) {
        reached.push(each);
      } else if (at < 4 * share) {
        // TSTRAIN, Composure damage of a Blast: evenly less up to twice its radius, i.e. in three times as large a ring.
        press(each, (strain.blastComposureDamage * draw()) / 2);
      }
    }
    const harmed: QuickHarm[] = [];
    for (const each of reached) {
      if (each.condition === 'dead') {
        continue;
      }
      const near = model.blastLeast + (model.blastMost - model.blastLeast) * draw();
      const damages = [Math.round(explosive.damage * near)];
      if (explosive.burnRadius !== null) {
        damages.push(wholeOf(2 * draw() * model.burns) * rules.burnDamage);
      }
      press(each, strain.blastComposureDamage * Math.min(1, (1 + near) / 2));
      harmed.push(harm(by, each, damages, Math.round((explosive.stun ?? 0) * near)));
    }
    if (recorded) {
      recordAttack({
        by: by.place,
        target: target.place,
        kind: 'blast',
        explosive: explosive.id,
        distance: far,
        covered: isCovered(target),
        chance: 1,
        open: 1,
        fires: 1,
        harmed,
      });
    }
  };

  const strike = (by: Fighter, target: Fighter): void => {
    const chance = strikeChanceOf(rules, by.stats.meleeSkill, target.stats.meleeSkill) / 1000;
    const blows = Math.max(1, wholeOf(model.blows));
    const hits = successesOf(blows, chance);
    const harmed =
      hits === 0 ? [] : [harm(by, target, damagesOf(hits, by.blowBounds, target), hits * strain.blowStun)];
    if (recorded) {
      recordAttack({
        by: by.place,
        target: target.place,
        kind: 'blows',
        explosive: null,
        distance: 1,
        covered: false,
        chance,
        open: chance,
        fires: blows,
        harmed,
      });
    }
  };

  /** From how far off somebody can use an Explosive, in Tiles; what is set where they stand reaches who is beside them. */
  const rangeOf = (fighter: Fighter, { delivery, range }: Explosive): number =>
    delivery === 'thrown' ? Math.min(range ?? 1, fighter.stats.throwRange / 100) : (range ?? 1);

  const first: Side = draw() < ground.first ? 'agents' : 'enemies';
  const luck = {
    agents: exp(model.luck * (2 * draw() - 1)),
    enemies: exp(model.luck * (2 * draw() - 1)),
  };
  /** TAI, Explosive tokens: how many Explosives each side may use at once, and when those it has used count no more. */
  const tokens = {
    agents: explosiveTokensAtBegin(content.ai, members.agents.length),
    enemies: explosiveTokensAtBegin(content.ai, members.enemies.length),
  };
  const spent: Record<Side, number[]> = { agents: [], enemies: [] };

  /** The Phase of a side, in which each member of it does one thing at most. */
  const phaseOf = (side: Side, distance: number, apart: number): void => {
    const foes = other(side);
    const standing = members[foes].filter((each) => each.able);
    // Up to where each of them reaches on a line on which everybody is as long as they draw fire.
    let long = 0;
    const reaches = standing.map(({ drawsFire }) => (long += drawsFire));
    const pick = (): Fighter => {
      const at = draw() * long;
      let low = 0;
      let high = standing.length - 1;
      while (low < high) {
        const middle = (low + high) >> 1;
        if ((reaches[middle] as number) > at) {
          high = middle;
        } else {
          low = middle + 1;
        }
      }
      return standing[low] as Fighter;
    };
    const time = round * rules.phaseTime;
    spent[side] = spent[side].filter((back) => back > time);
    // As the sides meet only the first few of them are in the fight, and the others join it.
    const joined = 1 - pow(apart, 1.5) * Math.max(0, 1 - model.vanguard / members[side].length);
    const room =
      joined *
      ground.room[side] *
      luck[side] *
      pow(standing.length / ground.people, model.opponentsExponent[side]) *
      pow(Math.max(1, able[side]) / ground.people, -model.crowdingExponent[side]);
    for (const fighter of members[side]) {
      if (!fighter.able || fighter.ducking || fighter.unnervedUntil >= round) {
        continue;
      }
      if (able[foes] === 0) {
        return;
      }
      // They keep to the target they have as long as that one is Able to fight.
      const target = fighter.aimsAt?.able === true ? fighter.aimsAt : pick();
      const far = Math.max(1, Math.round(distance * (1 + model.distanceSpread * (2 * draw() - 1))));
      const carried =
        target.able && spent[side].length < tokens[side]
          ? fighter.explosives.find(({ count }) => count > 0)
          : undefined;
      if (carried !== undefined && draw() < joined * model.explosiveUse) {
        carried.count -= 1;
        weigh(fighter);
        spent[side].push(time + content.ai.explosiveTokenTime);
        shown(fighter);
        shown(target);
        // Whoever means to use an Explosive goes as near as they have to.
        explode(
          fighter,
          target,
          carried.explosive,
          Math.min(far, Math.floor(rangeOf(fighter, carried.explosive))),
        );
        continue;
      }
      const shoots = fighter.weapon !== null && fighter.rounds !== 0;
      const chances = room * fighter.eagerness;
      if (draw() >= (shoots ? chances / (1 + chances) : model.strikeReach)) {
        placeless.add(fighter.place);
        continue;
      }
      // Whoever has fallen in this Phase is no target any more.
      let aimedAt = target;
      while (!aimedAt.able) {
        aimedAt = pick();
      }
      fighter.aimsAt = aimedAt;
      shown(fighter);
      shown(aimedAt);
      if (shoots) {
        shoot(fighter, aimedAt, far);
      } else {
        strike(fighter, aimedAt);
      }
    }
  };

  const ended = (): CombatOutcome | null => (able.enemies === 0 ? 'Won' : able.agents === 0 ? 'Wiped' : null);
  const fade = (strain.composureFade / 10_000) * (rules.phaseTime / TIME_UNIT);
  const stunFade = (strain.stunFade / 100) * (rules.phaseTime / TIME_UNIT);
  const exhaustion = Math.round(100 * model.exhaustion);
  let outcome = ended();
  /** For how many Combat rounds more the Agents retreat; null while they fight. */
  let retreating: number | null = null;
  while (outcome === null) {
    round += 1;
    const apart = Math.max(0, 1 - (round - 1) / model.meetingRounds);
    const distance = ground.distance * (1 + model.meetingDistance * (apart - 0.5));
    placeless.clear();
    for (const side of retreating === null ? [first, other(first)] : (['enemies'] as const)) {
      phaseOf(side, distance, apart);
    }
    for (const fighter of fighters) {
      if (fighter.condition === 'dead') {
        continue;
      }
      if (fighter.able) {
        fighter.exhaustion += exhaustion;
        fighter.pressed = Math.max(0, fighter.pressed - fade);
        if (fighter.ducking && 100 * fighter.pressed <= strain.duckingEnd) {
          fighter.ducking = false;
        }
      }
      if (fighter.stun > 0) {
        fighter.stun = Math.max(0, fighter.stun - stunFade);
        if (fighter.unconscious && 10_000 * fighter.stun <= strain.wakingShare * fighter.health) {
          fighter.unconscious = false;
        }
      }
      settle(fighter);
    }
    if (recorded) {
      roundsHeld.push({
        first: retreating === null ? first : 'enemies',
        distance,
        covered: fighters.map(isCovered),
        placeless: fighters.map(({ place }) => placeless.has(place)),
        able: fighters.map((fighter) => fighter.able),
        ducking: fighters.map(({ ducking }) => ducking),
        unnerved: fighters.map(({ unnervedUntil }) => unnervedUntil >= round),
        ratings: { agents: ratingOf('agents'), enemies: ratingOf('enemies') },
        changed: changes(),
      });
    }
    outcome = ended();
    if (outcome !== null) {
      break;
    }
    if (retreating !== null) {
      retreating -= 1;
    } else if (retreatedCheckHolds(sideHealth('agents'), sideHealth('enemies'), combat)) {
      retreating = wholeOf(ground.retreatRounds);
    }
    if (retreating === 0 || round * rules.phaseTime >= rules.timeLimit) {
      outcome = 'Retreated';
    }
  }

  const resultOf = (fighter: Fighter): CombatantResult => {
    const killer =
      fighter.condition === 'dead' && fighter.killedBy !== null ? fighters[fighter.killedBy] : undefined;
    return {
      healthHundredths: fighter.health,
      armorPoints: fighter.armor,
      exhaustionHundredths: fighter.exhaustion,
      condition: conditionOf(fighter),
      unconscious: isUnconscious(fighter),
      killedBy: killer === undefined ? null : { side: killer.side, place: killer.inSide },
      damageDealtHundredths: fighter.dealt,
      damageTakenHundredths: fighter.taken,
      rounds: fighter.rounds,
      explosives: Object.fromEntries(
        fighter.explosives
          .filter(({ count }) => count > 0)
          .map(({ explosive, count }) => [explosive.id, count]),
      ),
    };
  };
  if (outcome === null) {
    throw new EngineDefect('A Quick combat has a Combat outcome once it has ended');
  }
  return {
    result: {
      outcome,
      time: round * rules.phaseTime,
      agents: members.agents.map(resultOf),
      enemies: members.enemies.map(resultOf),
    },
    record: { start, attacks, rounds: roundsHeld },
  };
}
