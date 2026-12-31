/**
 * ATTR, The twelve Attributes: what a person is good at, as one level for each Attribute, the words for the levels, the
 * Attribute points that raise them, and what a level comes to in a Tactical combat.
 *
 * The level of an Attribute is held in whole hundredths, e.g. a level of 5.2 is 520. What follows from a level is a
 * floating-point number unless its function says how it is rounded.
 */
import { pow } from '../../../kernel/index.ts';
import {
  ATTRIBUTES,
  LEVEL_MAX,
  type Attribute,
  type AttributeParametersGdr,
  type TacticalCombatParametersGdr,
} from '../../../gdr/index.ts';

export { ATTRIBUTES, LEVEL_MAX, type Attribute };

/** ATTR, The twelve Attributes: the levels of one person, each a whole number of hundredths from 0 to LEVEL_MAX. */
export type Attributes = Readonly<Record<Attribute, number>>;

/** TCOMBAT, Combatants: the level of an Attribute that is not supplied: that of a trained soldier. */
export const LEVEL_DEFAULT = 500;

/** ATTR, CombatantArchetype: the greatest a `terror` may be. */
export const TERROR_MAX = 100;

/** Somebody who has one level in each of the twelve Attributes. */
export const allAt = (level: number): Attributes =>
  Object.fromEntries(ATTRIBUTES.map((attribute) => [attribute, level])) as Record<Attribute, number>;

/** The twelve Attributes as ATTR names them. */
export const ATTRIBUTE_NAMES: Readonly<Record<Attribute, string>> = {
  toughness: 'Toughness',
  strength: 'Strength',
  speed: 'Speed',
  endurance: 'Endurance',
  shootingAccuracy: 'Shooting accuracy',
  throwingAccuracy: 'Throwing accuracy',
  meleeSkill: 'Melee skill',
  stealth: 'Stealth',
  perception: 'Perception',
  composure: 'Composure',
  willpower: 'Willpower',
  reflexes: 'Reflexes',
};

/** ATTR, The twelve Attributes: the short form of each, where a whole name has no room. */
export const ATTRIBUTE_ABBREVIATIONS: Readonly<Record<Attribute, string>> = {
  toughness: 'TGH',
  strength: 'STR',
  speed: 'SPD',
  endurance: 'END',
  shootingAccuracy: 'SHT',
  throwingAccuracy: 'THR',
  meleeSkill: 'MEL',
  stealth: 'STL',
  perception: 'PER',
  composure: 'CMP',
  willpower: 'WIL',
  reflexes: 'RFX',
};

/** ATTR, The twelve Attributes: the three groups, each with its Attributes in their order. */
export const ATTRIBUTE_GROUPS: readonly {
  readonly name: string;
  readonly attributes: readonly Attribute[];
}[] = [
  { name: 'Physical', attributes: ['toughness', 'strength', 'speed', 'endurance'] },
  { name: 'Combat skills', attributes: ['shootingAccuracy', 'throwingAccuracy', 'meleeSkill', 'stealth'] },
  { name: 'Mental and sensory', attributes: ['perception', 'composure', 'willpower', 'reflexes'] },
];

/** ATTR, Words: the word for each whole level from 0 on; a level above the last is the last with a number. */
const LEVEL_WORDS: readonly string[] = [
  'Abysmal',
  'Feeble',
  'Poor',
  'Weak',
  'Subpar',
  'Average',
  'Solid',
  'Superb',
  'Elite',
  'Super-elite',
  'World-class',
  'Epic',
  'Legendary',
  'Superhuman',
];
/** ATTR, Words: those for the Combat skills, which nobody has without having learned them. */
const COMBAT_SKILL_WORDS: readonly string[] = [
  'Nonexistent',
  'Dabbling',
  'Amateur',
  'Aspirant',
  'Junior professional',
  'Average professional',
  'Solid professional',
  'Superb professional',
  'Elite',
  'Super-elite',
  'Master',
  'Grandmaster',
  'Legend',
  'Superhuman',
];

const ROMAN: readonly (readonly [number, string])[] = [
  [50, 'L'],
  [40, 'XL'],
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I'],
];

function romanOf(number: number): string {
  let left = number;
  let text = '';
  for (const [value, letters] of ROMAN) {
    while (left >= value) {
      text += letters;
      left -= value;
    }
  }
  return text;
}

/** ATTR, Words: the word for a level of an Attribute, e.g. "Average" for 5.2 and "Superhuman II" for 14. */
export function levelWord(attribute: Attribute, level: number): string {
  const words =
    ATTRIBUTE_GROUPS[1]?.attributes.includes(attribute) === true ? COMBAT_SKILL_WORDS : LEVEL_WORDS;
  const whole = Math.floor(level / 100);
  const last = words.length - 1;
  const word = words[Math.min(whole, last)] ?? '';
  return whole <= last ? word : `${word} ${romanOf(whole - last + 1)}`;
}

/** ATTR, Average level: the average of the twelve levels of a person, Round down to hundredths. */
export const averageLevel = (attributes: Attributes): number =>
  Math.floor(ATTRIBUTES.reduce((sum, attribute) => sum + attributes[attribute], 0) / ATTRIBUTES.length);

/** ATTR, Attribute points: how many a person of a level needs from its whole level to the next one. */
type LevelCosts = Pick<AttributeParametersGdr, 'levelCost' | 'levelCostGrowth'>;

/** ATTR, Attribute points: how many Attribute points from level 0 on a level stands for. */
export function pointsOfLevel(costs: LevelCosts, level: number): number {
  let cost = costs.levelCost;
  let points = 0;
  for (let whole = 0; whole < Math.floor(level / 100); whole += 1) {
    points += cost;
    cost *= costs.levelCostGrowth / 100;
  }
  return points + (cost * (level % 100)) / 100;
}

/**
 * ATTR, Attribute points: the level that so many Attribute points from level 0 on give, Round down to hundredths: each
 * whole level costs `level_cost_growth` times what the one before it did, and within a level each point counts alike.
 */
export function levelOfPoints(costs: LevelCosts, points: number): number {
  let cost = costs.levelCost;
  let left = points;
  let whole = 0;
  while (left >= cost && whole * 100 < LEVEL_MAX) {
    left -= cost;
    cost *= costs.levelCostGrowth / 100;
    whole += 1;
  }
  return Math.min(LEVEL_MAX, whole * 100 + Math.floor((100 * left) / cost));
}

/** ATTR, Attribute points: the level of somebody who started at a level, after so many more Attribute points. */
export const levelAfter = (costs: LevelCosts, level: number, points: number): number =>
  points === 0 ? level : levelOfPoints(costs, pointsOfLevel(costs, level) + points);

/** AGENT, Mission growth: the Attribute points that a Mission brings to somebody who survived so many before it. */
export const pointsOfNextMission = (
  { missionPoints }: Pick<AttributeParametersGdr, 'missionPoints'>,
  survivedBefore: number,
): number => missionPoints[survivedBefore] ?? missionPoints.at(-1) ?? 0;

/** AGENT, Mission growth: the Attribute points that the first so many Missions that somebody survives bring together. */
export function pointsOfMissions(
  parameters: Pick<AttributeParametersGdr, 'missionPoints'>,
  missions: number,
): number {
  const { missionPoints } = parameters;
  const first = missionPoints.slice(0, missions).reduce((sum, points) => sum + points, 0);
  return first + Math.max(0, missions - missionPoints.length) * pointsOfNextMission(parameters, missions);
}

/** ATTR, Attribute points: the level of somebody who started at a level and has survived so many Missions since. */
export const levelAfterMissions = (
  parameters: Pick<AttributeParametersGdr, 'levelCost' | 'levelCostGrowth' | 'missionPoints'>,
  level: number,
  missions: number,
): number => levelAfter(parameters, level, pointsOfMissions(parameters, missions));

/** TCOMBAT, TacticalCombatParameters: what a level of an Attribute is read with. */
export type LevelRules = Pick<
  TacticalCombatParametersGdr,
  | 'exactLevel'
  | 'lowLevelPenalty'
  | 'healthPerLevel'
  | 'woundLevels'
  | 'standardPace'
  | 'standardPacePerLevel'
  | 'throwRange'
  | 'throwRangePerLevel'
  | 'strikeGrowth'
  | 'sightRange'
  | 'sightRangePerLevel'
>;

/**
 * ATTR, Level factor: what a Spread, a Throw scatter, and a time are multiplied by for a level: 1 at the `exact_level`,
 * the `exact_level` divided by the level above it, and `low_level_penalty` more for each level below it. Rounded to
 * thousandths, so that two people who are alike to the eye are alike to the rules.
 */
export function levelFactor(rules: LevelRules, level: number): number {
  const factor =
    level >= rules.exactLevel
      ? rules.exactLevel / level
      : 1 + (rules.lowLevelPenalty * (rules.exactLevel - level)) / 10_000;
  return Math.round(1000 * factor) / 1000;
}

/** ATTR, Stats, Most Health: that of a Toughness, in hundredths of a point. */
export const mostHealthOf = (rules: LevelRules, toughness: number): number =>
  Math.max(1, rules.healthPerLevel * toughness);

/**
 * TCOMBAT, Wounds: what is left of a level of Shooting accuracy, Throwing accuracy, or Melee skill for somebody with so
 * much of their Health: the loss of all of it would take `wound_levels`, and a part of it takes that part.
 */
export const levelWounded = (
  rules: LevelRules,
  level: number,
  healthHundredths: number,
  mostHealth: number,
): number => Math.max(0, level - rules.woundLevels * (1 - Math.max(0, healthHundredths) / mostHealth));

/** ATTR, Stats, Standard pace: how far a Speed goes in a Time Unit by Standard steps, in hundredths of a Tile. */
export const standardPaceOf = (rules: LevelRules, speed: number): number =>
  rules.standardPace + (rules.standardPacePerLevel * speed) / 100;

/** ATTR, Stats, Throw range: how far a Strength throws, in hundredths of a Tile. */
export const throwRangeOf = (rules: LevelRules, strength: number): number =>
  rules.throwRange + (rules.throwRangePerLevel * strength) / 100;

/** ATTR, Stats, Sight range: how far a Perception sees, in whole Tiles, Round down. */
export const sightRangeOfLevel = (rules: LevelRules, perception: number): number =>
  Math.floor((rules.sightRange + (rules.sightRangePerLevel * perception) / 100) / 100);

/**
 * TCOMBAT, Strikes, Strike chance: the Probability, Round down to thousandths, that somebody of a Melee skill hits
 * somebody who wards the Blow off with theirs: a² / (a² + d²), where a and d are `strike_growth` to the power of the
 * two levels.
 */
export function strikeChanceOf(rules: LevelRules, striker: number, target: number): number {
  const odds = pow(rules.strikeGrowth / 100, (2 * (striker - target)) / 100);
  return Math.floor(1000 * (odds / (1 + odds)) + 1e-9);
}
