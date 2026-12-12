/**
 * ATTR, The twelve Attributes, and TCOMBAT, Attribute factors: what a Combatant is good at, and the one number every
 * rule reads of it. A Tactical combat alone reads any of it.
 */
import { PROFILE_ATTRIBUTES, type ProfileAttribute } from '../../../gdr/index.ts';

export { PROFILE_ATTRIBUTES, type ProfileAttribute };

/**
 * ATTR, The twelve Attributes: the ten that whoever starts a Tactical combat supplies apart from the values of a
 * Combat, each a whole number from 1 to ATTRIBUTE_MAX. The `health` of a Combatant is its effective max health, and
 * its `shooting_accuracy` its base skill.
 */
export type SuppliedAttributes = Readonly<Record<ProfileAttribute, number>>;

/** ATTR, The twelve Attributes: the greatest an Attribute may be. */
export const ATTRIBUTE_MAX = 1000;

/** TCOMBAT, Combatants: what an Attribute that is not supplied is. */
export const ATTRIBUTE_DEFAULT = 100;

/** ATTR, AttributeProfile: the greatest a `terror` may be. */
export const TERROR_MAX = 100;

/** The ten Attributes as ATTR names them. */
export const ATTRIBUTE_NAMES: Readonly<Record<ProfileAttribute, string>> = {
  strength: 'Strength',
  speed: 'Speed',
  endurance: 'Endurance',
  throwingAccuracy: 'Throwing accuracy',
  meleeSkill: 'Melee skill',
  stealth: 'Stealth',
  composure: 'Composure',
  willpower: 'Willpower',
  reflexes: 'Reflexes',
  perception: 'Perception',
};

/** TCOMBAT, Combatants: the ten Attributes of a Combatant for which none is supplied. */
export const DEFAULT_ATTRIBUTES: SuppliedAttributes = Object.fromEntries(
  PROFILE_ATTRIBUTES.map((attribute) => [attribute, ATTRIBUTE_DEFAULT]),
) as Record<ProfileAttribute, number>;

/** TCOMBAT, TacticalCombatParameters: what an Attribute factor is formed with, the exponent in hundredths. */
export interface AttributeRules {
  readonly referenceAttribute: number;
  readonly attributeExponent: number;
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** The Attribute factors worked out so far of Attributes that no wound spoils, by the values they are formed with. */
const factorsKept = new WeakMap<AttributeRules, Map<number, number>>();

/**
 * TCOMBAT, Attribute factors: `Round down to hundredths((Attribute / reference_attribute) ^ attribute_exponent)`, at
 * least 0.01, as its whole number of hundredths. Where a wound spoils the Attribute, it counts times `health /
 * maxHealth`, both whole numbers of one unit.
 *
 * A machine number would round the power, so its floor is checked exactly: for the exponent a / b in lowest terms, k
 * hundredths are at most (p / q) ^ (a / b) exactly when k ^ b × q ^ a is at most 100 ^ b × p ^ a.
 */
export function attributeFactor(rules: AttributeRules, attribute: number, health = 1, maxHealth = 1): number {
  if (health !== maxHealth) {
    return powerOf(rules, attribute, health, maxHealth);
  }
  let kept = factorsKept.get(rules);
  if (kept === undefined) {
    kept = new Map();
    factorsKept.set(rules, kept);
  }
  let factor = kept.get(attribute);
  if (factor === undefined) {
    factor = powerOf(rules, attribute, 1, 1);
    kept.set(attribute, factor);
  }
  return factor;
}

function powerOf(rules: AttributeRules, attribute: number, health: number, maxHealth: number): number {
  const p = attribute * Math.max(0, health);
  const q = rules.referenceAttribute * maxHealth;
  if (p === 0) {
    return 1;
  }
  if (p === q) {
    return 100;
  }
  const common = gcd(rules.attributeExponent, 100);
  const a = BigInt(rules.attributeExponent / common);
  const b = BigInt(100 / common);
  const left = BigInt(q) ** a;
  const right = 100n ** b * BigInt(p) ** a;
  const reached = (k: number) => BigInt(k) ** b * left <= right;
  let factor = Math.max(1, Math.floor(100 * Math.pow(p / q, rules.attributeExponent / 100)));
  while (factor > 1 && !reached(factor)) {
    factor -= 1;
  }
  while (reached(factor + 1)) {
    factor += 1;
  }
  return factor;
}

/**
 * TCOMBAT, Attribute factors: those of one Combatant, each in hundredths. That of its `health` is read by no rule, so
 * there is none.
 */
export type AttributeFactors = Readonly<Record<ProfileAttribute | 'shootingAccuracy', number>>;

/** What the Attribute factors of a Combatant follow from. */
export interface AttributeValues {
  readonly attributes: SuppliedAttributes;
  /** Its base skill and its current health, each in hundredths, and its effective max health. */
  readonly skillHundredths: number;
  readonly healthHundredths: number;
  readonly maxHealth: number;
}

/**
 * TCOMBAT, Attribute factors: every Attribute factor of a Combatant with the health it has: a wound spoils its
 * `shooting_accuracy`, its `throwing_accuracy`, and its `melee_skill`.
 */
export function attributeFactorsOf(rules: AttributeRules, values: AttributeValues): AttributeFactors {
  const { attributes } = values;
  const whole = (attribute: number): number => attributeFactor(rules, attribute);
  const steady = (attribute: number): number =>
    attributeFactor(rules, attribute, values.healthHundredths, values.maxHealth * 100);
  return {
    strength: whole(attributes.strength),
    speed: whole(attributes.speed),
    endurance: whole(attributes.endurance),
    shootingAccuracy: steady(Math.floor(values.skillHundredths / 100)),
    throwingAccuracy: steady(attributes.throwingAccuracy),
    meleeSkill: steady(attributes.meleeSkill),
    stealth: whole(attributes.stealth),
    composure: whole(attributes.composure),
    willpower: whole(attributes.willpower),
    reflexes: whole(attributes.reflexes),
    perception: whole(attributes.perception),
  };
}
