/**
 * ODDS, Aftermath: what a fight leaves behind that nobody fights, i.e. who of both sides is dead, Incapacitated, or hurt, how
 * tired they are, and which rounds and Explosives they have used. It is drawn by the Aftermath model, whose numbers were
 * found in Tactical combats. The command that finds them reads a side by the same functions as the game.
 *
 * All chance comes from the seed. Everybody has draws of their own, so many whatever becomes of them. So of two teams that
 * differ in one Agent, all others have the same luck, and whoever is better off by the numbers never fares worse for it.
 */
import { exp, exp2, log2, must, nextU32, seedRng } from '../../../kernel/index.ts';
import type { FightEnd, GdrCatalog, SideFares } from '../../../gdr/index.ts';
import type { CombatOutcome } from '../../state/types.ts';
import { ratingOfPerson, type RatedPerson } from '../combat/combat-rating.ts';
import type { CombatantResult, TacticalCombatResult } from '../tactical-combat/combat-result.ts';
import type { Side } from '../tactical-combat/map.ts';
import { ratedOf, type SuppliedPerson, type SuppliedSides } from '../tactical-combat/supplied-sides.ts';
import type { TacticalContent } from '../tactical-combat/tactical-combat.ts';

/** What a Combat outcome is called in the Aftermath model. */
export const END_OF: Readonly<Record<CombatOutcome, FightEnd>> = {
  Won: 'won',
  Retreated: 'retreated',
  Wiped: 'wiped',
};

/** ODDS, Aftermath: whether a side has nobody left who is Able to fight, which is what decides how a fight ends. */
export const isBeaten = (side: Side, outcome: CombatOutcome): boolean =>
  outcome === (side === 'agents' ? 'Wiped' : 'Won');

/** Numbers above 0 and below 1, always the same ones for the same text. */
export function drawsOf(text: string): () => number {
  const state = seedRng(text);
  return () => (nextU32(state) + 0.5) / 2 ** 32;
}

/** The odds of a chance, as the power of two that they are; without an end for one of 0 or 1. */
const powerOf = (chance: number): number => log2(chance / (1 - chance));
const chanceOf = (power: number): number => 1 / (1 + exp2(-power));

/** ODDS, Aftermath: how much a team is like a single Agent, i.e. 1 where it is one, and the less the more Agents it has. */
export const alonenessOf = (agents: number): number => 1 / Math.sqrt(agents);

/**
 * ODDS, Aftermath: how many times each of the numbers counts for somebody: that on the strength of their team by the power of
 * two that it is beside what wins every second Mission, that on how alone they are, and that on their own Health and armor by
 * the power of two that these are beside those of their side.
 */
export type FareParts = Readonly<Record<'strength' | 'alone' | 'toughness', number>>;

/** ODDS, Aftermath: what the Aftermath model reads of everybody of one side, in their order, for or against a team. */
export function farePartsOf(
  side: readonly Pick<RatedPerson, 'healthHundredths' | 'armorPoints'>[],
  { agents, above }: { readonly agents: number; readonly above: number },
): readonly FareParts[] {
  const toughness = side.map(({ healthHundredths, armorPoints }) =>
    log2(healthHundredths / 100 + armorPoints),
  );
  const usual = toughness.reduce((sum, each) => sum + each, 0) / toughness.length;
  const alone = alonenessOf(agents);
  return toughness.map((each) => ({ strength: above, alone, toughness: each - usual }));
}

/**
 * ODDS, Aftermath: how likely somebody is to be at least hurt, to be out of the fight, and to be dead, in a fight that `harsh`
 * says to be harsh or mild for their whole side: a draw above 0 and below 1.
 */
function faresOf(
  fares: SideFares,
  { strength, alone, toughness }: FareParts,
  harsh: number,
): Readonly<Record<'hurt' | 'out' | 'dead', number>> {
  const push =
    log2(fares.strength) * strength + log2(fares.toughness) * toughness + fares.harshness * powerOf(harsh);
  const atMost = push + log2(fares.alone) * alone;
  return {
    hurt: chanceOf(powerOf(fares.hurt) + push + log2(fares.aloneHurt) * alone),
    out: chanceOf(powerOf(fares.out) + atMost),
    dead: chanceOf(powerOf(fares.dead) + atMost),
  };
}

/** ODDS, Aftermath: how likely it is that a team of so many Agents that has Lost was Wiped: the smaller, the likelier. */
export const wipedOf = (ofLargest: number, agents: number): number =>
  ofLargest + (1 - ofLargest) / (agents * agents);

/**
 * ODDS, Aftermath: how likely each Explosive of a team is to be used that carries so many. A team has a use for some, so that
 * it uses nearly all of a few and a small part of many.
 */
export const useOfExplosives = (forOne: number, carried: number, agents: number): number =>
  carried === 0 ? 0 : 1 - exp(-(forOne * Math.sqrt(agents)) / carried);

/** Whom a draw picks, where each has a chance by their weight. */
function picked(weights: readonly number[], draw: number): number {
  let left = draw * weights.reduce((sum, weight) => sum + weight, 0);
  const place = weights.findIndex((weight) => {
    left -= weight;
    return left < 0;
  });
  return place === -1 ? weights.length - 1 : place;
}

/** What became of somebody. */
type Fate = 'unhurt' | 'hurt' | 'out' | 'dead';

/** What is known of the person at a place of their side. */
const at = <T>(side: readonly T[], place: number): T => must(side[place], `Somebody at place ${place}`);

/** The luck of one person: the draws that they have whatever becomes of them. */
interface Luck {
  readonly fate: number;
  readonly health: number;
  readonly by: number;
  readonly rounds: number;
  /** One more draw each time, for each Explosive. */
  readonly next: () => number;
}

/** A fight that nobody fights. */
interface UnfoughtFight {
  readonly sides: SuppliedSides;
  /** The `id` of the MissionSiteArchetype. */
  readonly site: string;
  /** ODDS, Odds strength: that of the team beside the one that wins every second Mission there, as a power of two. */
  readonly above: number;
  readonly outcome: CombatOutcome;
  readonly seed: string;
}

/** ODDS, Aftermath: draws what a fight leaves behind that ends in a Combat outcome. */
export function aftermathOf(
  { sides, site, above, outcome, seed }: UnfoughtFight,
  { aftermathModel: model }: Pick<GdrCatalog, 'aftermathModel'>,
  { rules, strain, rating }: Pick<TacticalContent, 'rules' | 'strain' | 'rating'>,
): TacticalCombatResult {
  const isWon = outcome === 'Won';
  const agents = sides.agents.length;
  const ofFight = drawsOf(`${seed}\u0000aftermath`);
  const harsh = { agents: ofFight(), enemies: ofFight() };
  const { missionSites, strength, lost, out: ofOut, spread } = model.exhaustion;
  const tires =
    must(missionSites[site], `The Aftermath model on ${site}`) *
    (isWon ? 1 : lost) *
    exp2(log2(strength) * above + spread * powerOf(ofFight()));

  const luckOf = (side: Side): readonly Luck[] =>
    sides[side].map((_, place) => {
      const next = drawsOf(`${seed}\u0000aftermath\u0000${side}\u0000${place}`);
      return { fate: next(), health: next(), by: next(), rounds: next(), next };
    });
  const luck = { agents: luckOf('agents'), enemies: luckOf('enemies') };

  const fatesOf = (side: Side): readonly Fate[] => {
    const parts = farePartsOf(sides[side].map(ratedOf), { agents, above });
    const fates = parts.map((part, place): Fate => {
      const { hurt, out, dead } = faresOf(model[side][END_OF[outcome]], part, harsh[side]);
      const { fate } = at(luck[side], place);
      return fate < dead ? 'dead' : fate < out ? 'out' : fate < hurt ? 'hurt' : 'unhurt';
    });
    const isUp = (fate: Fate): boolean => fate === 'hurt' || fate === 'unhurt';
    if (isBeaten(side, outcome) || fates.some(isUp)) {
      return fates;
    }
    // A side that is not beaten has somebody left who is Able to fight: whoever had the most luck.
    const most = Math.max(...luck[side].map(({ fate }) => fate));
    const lucky = luck[side].findIndex(({ fate }) => fate === most);
    return fates.map((fate, place) => (place === lucky ? 'hurt' : fate));
  };
  const fates = { agents: fatesOf('agents'), enemies: fatesOf('enemies') };

  /** The Health that somebody has left, in hundredths. */
  const healthOf = (
    { healthHundredths: start, mostHealthHundredths: most }: SuppliedPerson,
    fate: Fate,
    draw: number,
  ): number => {
    // TCOMBAT, Combatants out of the fight: with so much Health they are Incapacitated, and with more they fight on.
    const outAt = Math.floor((rules.incapacitatedHealthShare * most) / 100);
    if (fate === 'unhurt' || fate === 'dead') {
      return fate === 'dead' ? 0 : start;
    }
    if (fate === 'out') {
      // A whole point is left at least, where they can have one: damage is done in whole points.
      return Math.max(1, Math.min(100, outAt), Math.round(outAt * draw));
    }
    // Of a draw to the power of p, the mean is 1 ÷ (1 + p).
    const left = exp2((1 / model.healthLeft - 1) * log2(draw));
    return Math.max(outAt + 1, Math.min(start - 1, outAt + Math.round((start - outAt) * left)));
  };

  /** Who of the other side harmed whom: the higher their Combat rating, the likelier. */
  const other = { agents: 'enemies', enemies: 'agents' } as const;
  const weights = (side: Side): readonly number[] =>
    sides[side].map((person) => ratingOfPerson(ratedOf(person), rating));
  const strikers = { agents: weights('enemies'), enemies: weights('agents') };

  const harmOf = (side: Side) =>
    sides[side].map((person, place) => {
      const fate = at(fates[side], place);
      const { health: draw, by } = at(luck[side], place);
      const health = healthOf(person, fate, draw);
      const taken = person.healthHundredths - health;
      return { fate, health, taken, by: taken > 0 ? picked(strikers[side], by) : null };
    });
  const harm = { agents: harmOf('agents'), enemies: harmOf('enemies') };

  const carriedBy = ({ explosives }: SuppliedPerson): number =>
    Object.values(explosives).reduce((sum, count) => sum + count, 0);
  const uses = {
    agents: useOfExplosives(
      model.explosives.agents,
      sides.agents.reduce((sum, person) => sum + carriedBy(person), 0),
      agents,
    ),
    enemies: model.explosives.enemies,
  };

  // Often few rounds and now and then many, i.e. as many as chance lets them shoot before something ends it.
  const shots = exp2(log2(model.rounds.alone) * alonenessOf(agents)) * (isWon ? 1 : model.rounds.lost);
  const shotWith = (weapon: string): number =>
    must(model.rounds.weapons[weapon], `The Aftermath model on ${weapon}`);

  const resultsOf = (side: Side): readonly CombatantResult[] =>
    sides[side].map((person, place): CombatantResult => {
      const { fate, health, taken, by } = at(harm[side], place);
      const { rounds: draw, next } = at(luck[side], place);
      const isAble = fate === 'hurt' || fate === 'unhurt';
      const tired = person.exhaustionHundredths + Math.round(100 * tires * (isAble ? 1 : ofOut));
      return {
        healthHundredths: health,
        // Armor keeps the Health whole for as long as it lasts.
        armorPoints: taken > 0 ? 0 : person.effectiveArmor,
        // TCOMBAT, Combatants out of the fight: whoever is so tired would drop.
        exhaustionHundredths: isAble
          ? Math.max(person.exhaustionHundredths, Math.min(tired, 100 * strain.collapseExhaustion - 1))
          : tired,
        condition: isAble ? 'ableToFight' : fate === 'dead' ? 'dead' : 'incapacitated',
        unconscious: false,
        killedBy: fate === 'dead' && by !== null ? { side: other[side], place: by } : null,
        damageDealtHundredths: harm[other[side]].reduce(
          (sum, { taken: dealt, by: striker }) => sum + (striker === place ? dealt : 0),
          0,
        ),
        damageTakenHundredths: taken,
        rounds:
          person.rounds === null
            ? null
            : Math.max(
                0,
                person.rounds - Math.round(shots * shotWith(person.weapon) * -log2(draw) * Math.LN2),
              ),
        explosives: Object.fromEntries(
          Object.entries(person.explosives).flatMap(([id, count]) => {
            const left = Array.from({ length: count }, next).filter((each) => each >= uses[side]).length;
            return left === 0 ? [] : [[id, left]];
          }),
        ),
      };
    });

  return { outcome, time: 0, agents: resultsOf('agents'), enemies: resultsOf('enemies') };
}
