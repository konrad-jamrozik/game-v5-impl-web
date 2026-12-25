/**
 * COMBAT: how one Combat is fought. A Combat is a function of its two sides, their current values, the GDR values,
 * and its named random outcomes, and of nothing else; see COMBAT, Combat inputs and outputs.
 *
 * COMBAT, Fighting a Combat, and REUSE, Shared implementation: `fight` is the one implementation of Fighting a Combat,
 * and building the Combat report is an option of it (COMBAT, Fighting a Combat, Recording). `fightCombat` calls it with
 * the option on and `fightCombatSummary` with it off; they differ in nothing else. Exactly three callers have a Combat
 * fought: the Mission resolution step (TURN, `applyAdvanceTurn`), which builds its inputs from the World state and
 * applies its outputs, and `developer.tools.fightCombat(setup)`, both with the Combat report; and
 * `developer.tools.fightCombatBatch(setup, count)`, without it. The two Developer tools (`detached-combat.ts`) build
 * their inputs from their setup, derive their random outcomes from the Detached seed, and return their outputs.
 */
import {
  EngineDefect,
  floorDivSafe,
  fromHundredths,
  must,
  q,
  ratio,
  roundDown,
  roundUp,
  toStored,
  type Rational,
} from '../../../kernel/index.ts';
import type { AgentParametersGdr, CombatParametersGdr } from '../../../gdr/index.ts';
import type { Random } from '../../random.ts';
import type {
  AgentState,
  AttackRecord,
  CombatOutcome,
  CombatParticipantReport,
  CombatReport,
  CombatantCondition,
  EnemyState,
} from '../../state/types.ts';
import {
  agentCombatantValues,
  clampExhaustion,
  effectiveArmor,
  effectiveSkill,
  effectiveWeaponDamage,
  enemyCombatantValues,
  exhaustionOf,
  type AgentUpgradeBonus,
} from '../agents/agents.ts';

/**
 * The values of a Combatant that a Combat reads and changes, in the form of an Agent: base skill, current
 * health, and Exact exhaustion in hundredths, under NUMBERS, Decimal quantities, with the effective values. An Agent's
 * current health and Exact exhaustion are written back to its health lost and Exact exhaustion after the Combat; an
 * Enemy's whole values are multiplied by 100 before the Combat and divided back after it, which is exact because
 * every change a Combat makes is a whole number of points.
 */
export interface CombatantState {
  readonly skillHundredths: number;
  currentHealthHundredths: number;
  /** The effective max health. */
  readonly maxHealth: number;
  exactExhaustionHundredths: number;
  /** The effective weapon damage. */
  readonly weaponDamage: number;
  /**
   * The effective armor: the current armor the Combatant starts the Combat with. The current armor itself is a
   * Combat-only property, kept by the Combat and never written back; see COMBAT, Combat-only properties.
   */
  readonly armor: number;
}

export interface Combatant {
  readonly id: string;
  readonly state: CombatantState;
  /**
   * COMBAT, Ammo in a Combat: the `ammo_type` of an Agent's Weapon, whose rounds each of its attacks spends; null for
   * a Weapon without one, for an Agent of explicit values, and for every Enemy, which never runs out.
   */
  readonly ammoType?: string | null;
  /**
   * COMBAT, Combat report, Starting values: the Weapon the Combatant is equipped with, which only the Combat report
   * reads; absent or null for a Combatant given as explicit values.
   */
  readonly weapon?: string | null;
}

/**
 * COMBAT, Combat inputs and outputs, item 3: an Agent's current values as a Combat reads them, with its effective max
 * health, current health, effective weapon damage, and effective armor.
 */
export function agentCombatantState(agent: AgentState, bonus: AgentUpgradeBonus): CombatantState {
  return {
    ...agentCombatantValues(agent, bonus),
    weaponDamage: effectiveWeaponDamage(agent),
    armor: effectiveArmor(agent),
  };
}

/**
 * COMBAT, Combat inputs and outputs, item 3: an Enemy's current values in the hundredths form of an Agent; its whole
 * values are written back after the Combat. Its effective armor is its base armor.
 */
export function enemyCombatantState(enemy: EnemyState): CombatantState {
  return { ...enemyCombatantValues(enemy), weaponDamage: enemy.baseWeaponDamage, armor: enemy.baseArmor };
}

/** COMBAT, Combat inputs and outputs: every input of a Combat other than its random outcomes. */
export interface CombatInputs {
  /** The Agents' side, in its fixed order. */
  readonly agents: readonly Combatant[];
  /** The Enemies' side, in its fixed order. */
  readonly enemies: readonly Combatant[];
  readonly combat: CombatParametersGdr;
  readonly agentParameters: AgentParametersGdr;
  /**
   * COMBAT, Combat inputs and outputs, item 5: the rounds at hand of each AmmoType when the Combat begins. An AmmoType
   * that is absent has no limit, and so has every AmmoType when the whole map is absent.
   */
  readonly ammo?: ReadonlyMap<string, number>;
  /** COMBAT, Ammo in a Combat: the `base_weapon_damage` of the Fallback Weapon; needed only with `ammo`. */
  readonly fallbackWeaponDamage?: number;
}

/**
 * COMBAT, Combat report: every fact of the Combat report but the Mission, which influences nothing in the Combat and
 * which the Mission resolution step supplies.
 */
export type FoughtCombatReport = Omit<CombatReport, 'mission'>;

/** COMBAT, Combat summary: how a Combat ended, which fighting it always produces. */
export interface CombatSummary {
  readonly outcome: CombatOutcome;
  /** The number of Agents that are dead when the Combat ends. */
  readonly agentsDead: number;
}

/** COMBAT, Combat inputs and outputs: the outputs of a Combat fought with its Combat report. */
export interface CombatOutputs {
  readonly summary: CombatSummary;
  readonly report: FoughtCombatReport;
  /** The final values of the Agents' side, in its fixed order: the changed current health and Exact exhaustion. */
  readonly agents: readonly CombatantState[];
  /** The final values of the Enemies' side, in its fixed order. */
  readonly enemies: readonly CombatantState[];
  /** COMBAT, Combat inputs and outputs: the rounds of each limited AmmoType left when the Combat ends. */
  readonly ammoLeft: ReadonlyMap<string, number>;
}

/**
 * COMBAT, Incapacitation condition: alive and either effective skill ≤ incapacitation_skill_fraction × skill (the
 * skill clause) or exhaustion ≥ exhaustion_incapacitation (the exhaustion clause).
 */
export function meetsIncapacitationCondition(
  combatant: CombatantState,
  combat: CombatParametersGdr,
  agentParameters: AgentParametersGdr,
): boolean {
  return (
    combatant.currentHealthHundredths > 0 &&
    (exhaustionOf(combatant) >= agentParameters.exhaustionIncapacitation ||
      q(effectiveSkill(combatant, agentParameters)).lte(
        combat.incapacitationSkillFraction.mul(fromHundredths(combatant.skillHundredths)),
      ))
  );
}

/** Able to fight outside a Combat: alive and not meeting the incapacitation condition. */
export function isAbleToFight(
  combatant: CombatantState,
  combat: CombatParametersGdr,
  agentParameters: AgentParametersGdr,
): boolean {
  return (
    combatant.currentHealthHundredths > 0 && !meetsIncapacitationCondition(combatant, combat, agentParameters)
  );
}

/** COMBAT, Combat rating: the base Combat rating of a side, the sum of the effective skill of its Combatants able to fight. */
export function baseCombatRating(
  side: readonly CombatantState[],
  combat: CombatParametersGdr,
  agentParameters: AgentParametersGdr,
): number {
  let total = 0;
  for (const combatant of side) {
    if (isAbleToFight(combatant, combat, agentParameters)) {
      total += effectiveSkill(combatant, agentParameters);
    }
  }
  return total;
}

/**
 * COMBAT, Combat rating: the rating factor of a Combatant, half the sum of its attack term, effective weapon damage /
 * rating_base_weapon_damage, its health term, effective max health / rating_base_health, and its armor term, effective
 * armor / rating_base_armor, exact and never rounded. It reads the effective armor, never the current armor. COMBAT,
 * CombatParameters, keeps every divisor at least 1.
 */
export function ratingFactor(combatant: CombatantState, combat: CombatParametersGdr): Rational {
  const attack = q(combatant.weaponDamage).div(combat.ratingBaseWeaponDamage);
  const health = q(combatant.maxHealth).div(combat.ratingBaseHealth);
  const armor = q(combatant.armor).div(combat.ratingBaseArmor);
  return attack.add(health).add(armor).div(2);
}

/**
 * COMBAT, Combat rating: the numerator of the exhaustion factor of a Combatant, max(0, s − max(0, exhaustion − f)),
 * whose denominator is s = rating_exhaustion_span, with f = rating_exhaustion_free_points; a whole number from 0 to s.
 */
export function exhaustionFactorPoints(combatant: CombatantState, combat: CombatParametersGdr): number {
  const above = Math.max(0, exhaustionOf(combatant) - combat.ratingExhaustionFreePoints);
  return Math.max(0, combat.ratingExhaustionSpan - above);
}

/** COMBAT, Combat rating: the exhaustion factor of a Combatant, from 0 to 1, exact. */
export function exhaustionFactor(combatant: CombatantState, combat: CombatParametersGdr): Rational {
  return q(exhaustionFactorPoints(combatant, combat)).div(combat.ratingExhaustionSpan);
}

/** One Combatant able to fight, as the Combat rating of its side reads it. */
export interface RatedCombatant {
  readonly effectiveSkill: number;
  readonly state: CombatantState;
}

/** COMBAT, Combat rating: which side a Combat rating rates, which decides its Team Combat rating adjustment. */
export type RatedSide = 'agents' | 'enemies';

/**
 * COMBAT, Combat rating: the skill evenness factor of a side, exact: 1 − rating_agent_skill_gini_penalty × G for an
 * Agents' side, where G = Σ over every ordered pair |e(c) − e(d)| / (2 × n × Σ e(c)) over its n Combatants able to
 * fight, and G = 0 when Σ e(c) = 0; 1 for an Enemies' side.
 */
export function skillEvennessFactor(
  members: readonly RatedCombatant[],
  combat: CombatParametersGdr,
  side: RatedSide,
): Rational {
  if (side !== 'agents' || members.length < 2 || combat.ratingAgentSkillGiniPenalty.n === 0n) {
    return q(1);
  }
  let total = 0n;
  let differences = 0n;
  for (const a of members) {
    total += BigInt(a.effectiveSkill);
    for (const b of members) {
      differences += BigInt(Math.abs(a.effectiveSkill - b.effectiveSkill));
    }
  }
  if (total === 0n) {
    return q(1);
  }
  return q(1).sub(
    combat.ratingAgentSkillGiniPenalty.mul(ratio(differences, 2n * BigInt(members.length) * total)),
  );
}

/**
 * COMBAT, Combat rating: ⌊Team Combat rating adjustment × S⌋, where S = Σ effective skill × rating factor ×
 * exhaustion factor over the n Combatants able to fight, given here, and the adjustment is the team size factor
 * n ^ (rating_team_size_exponent − 1), times the skill evenness factor E for an Agents' side. The team size factor is
 * in general irrational, so it is never computed: with rating_team_size_exponent − 1 = p / q in lowest terms, the
 * result is the largest whole R ≥ 0 with R^q ≤ (E × S)^q × n^p, decided in whole numbers. A side with none has a
 * Combat rating of 0.
 */
export function rateSide(
  members: readonly RatedCombatant[],
  combat: CombatParametersGdr,
  side: RatedSide = 'enemies',
): number {
  if (members.length === 0) {
    return 0;
  }
  const evenness = skillEvennessFactor(members, combat, side);
  const fast = rateSideInWholeNumbers(members, combat, evenness);
  if (fast !== null) {
    return fast;
  }
  let sum = q(0);
  for (const member of members) {
    sum = sum.add(
      q(member.effectiveSkill)
        .mul(ratingFactor(member.state, combat))
        .mul(exhaustionFactor(member.state, combat)),
    );
  }
  sum = sum.mul(evenness);
  const exponent = combat.ratingTeamSizeExponent.sub(1);
  if (exponent.n === 0n) {
    return roundDown(sum);
  }
  const p = exponent.n;
  const qq = exponent.d;
  const right = sum.n ** qq * BigInt(members.length) ** p;
  const scale = sum.d ** qq;
  const fits = (r: bigint): boolean => r ** qq * scale <= right;
  // n ^ (p / q) ≤ n, because p / q ≤ 1, so the result lies from 0 to ⌊S⌋ × n + n.
  let lo = 0n;
  let hi = (sum.floor() + 1n) * BigInt(members.length) + 1n;
  while (hi - lo > 1n) {
    const mid = (lo + hi) / 2n;
    if (fits(mid)) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return toStored(lo);
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/**
 * `rateSide` in ordinary whole numbers, exactly; null when a value leaves the safe-integer range or the parameters are
 * not whole, so that `rateSide` decides it with Rational and BigInt instead. With L the least common multiple of the
 * three rating bases and s the exhaustion span, S = N / (2 × L × s), where N = Σ e × x × (w × L / bw + h × L / bh +
 * a × L / ba) is a whole number and x the numerator of the exhaustion factor. A side of one has n^p = 1, so its rating
 * is ⌊N / 2Ls⌋; a larger side takes the binary estimate of n^(p/q) × S and corrects it until it is the largest R with
 * (2Ls × R)^q ≤ N^q × n^p, decided in BigInt.
 */
function rateSideInWholeNumbers(
  members: readonly RatedCombatant[],
  combat: CombatParametersGdr,
  evenness: Rational,
): number | null {
  const bases = [combat.ratingBaseWeaponDamage, combat.ratingBaseHealth, combat.ratingBaseArmor];
  const span = combat.ratingExhaustionSpan;
  if (
    !bases.every((base) => Number.isSafeInteger(base) && base > 0) ||
    !Number.isSafeInteger(span) ||
    span < 1
  ) {
    return null;
  }
  const [bw, bh, ba] = bases as [number, number, number];
  const l = [bw, bh, ba].reduce((acc, base) => (acc / gcd(acc, base)) * base, 1);
  let total = 0;
  for (const { effectiveSkill: e, state } of members) {
    const x = exhaustionFactorPoints(state, combat);
    const term =
      e * x * (state.weaponDamage * (l / bw) + state.maxHealth * (l / bh) + state.armor * (l / ba));
    total += term;
    if (!Number.isSafeInteger(term) || !Number.isSafeInteger(total)) {
      return null;
    }
  }
  const denominator = 2 * l * span;
  if (!Number.isSafeInteger(denominator)) {
    return null;
  }
  // The skill evenness factor E = en / ed scales the numerator and the denominator of S exactly.
  const en = evenness.n;
  const ed = evenness.d;
  const exponent = combat.ratingTeamSizeExponent.sub(1);
  if (exponent.n === 0n || members.length === 1) {
    if (en === ed) {
      return floorDivSafe(total, denominator);
    }
    return Number((BigInt(total) * en) / (BigInt(denominator) * ed));
  }
  if (exponent.n < 0n) {
    return null;
  }
  const p = exponent.n;
  const qq = exponent.d;
  const n = BigInt(members.length);
  const right = (BigInt(total) * en) ** qq * n ** p;
  const fits = (r: number): boolean => r >= 0 && (BigInt(denominator) * ed * BigInt(r)) ** qq <= right;
  let rating = Math.floor(
    (members.length ** (Number(p) / Number(qq)) * total * (Number(en) / Number(ed))) / denominator,
  );
  if (!Number.isSafeInteger(rating)) {
    return null;
  }
  while (rating > 0 && !fits(rating)) {
    rating -= 1;
  }
  while (fits(rating + 1)) {
    rating += 1;
  }
  return rating;
}

/** COMBAT, Combat rating, of a side: its Combatants able to fight, each weighed by its rating factor, and its size. */
export function combatRating(
  side: readonly CombatantState[],
  combat: CombatParametersGdr,
  agentParameters: AgentParametersGdr,
  rated: RatedSide,
): number {
  return rateSide(
    side
      .filter((combatant) => isAbleToFight(combatant, combat, agentParameters))
      .map((state) => ({ effectiveSkill: effectiveSkill(state, agentParameters), state })),
    combat,
    rated,
  );
}

/**
 * COMBAT, Combat end checks, the Retreated check: whether the Agents' side retreats, given the Combat rating of each
 * side as it stands and the Combat rating the Agents' side started with. It is the one implementation of the check,
 * which a Combat makes after each Combat round and a Tactical combat while its automatic retreat is on (TCOMBAT, End
 * of a Tactical combat).
 */
export function retreatedCheckHolds(
  agentsRating: number,
  enemiesRating: number,
  startRating: number,
  combat: Pick<CombatParametersGdr, 'retreatBelowAgentRatingFraction' | 'retreatAtEnemyToAgentRating'>,
): boolean {
  return (
    q(agentsRating).lt(combat.retreatBelowAgentRatingFraction.mul(startRating)) &&
    q(enemiesRating).gte(combat.retreatAtEnemyToAgentRating.mul(agentsRating))
  );
}

/**
 * COMBAT, Damage outcome: the inclusive bounds of the damage of a hit by a Combatant with weapon damage w. With
 * `shares`, the weapon damage is w divided by that many, as each of the shots of one Fire of a Tactical combat has it
 * (TCOMBAT, What a shot hits); `lo` may then be greater than `hi`, and the damage outcome is `lo`.
 */
export function damageBounds(
  weaponDamage: number,
  combat: Pick<CombatParametersGdr, 'weaponDamageRange'>,
  shares = 1,
): { lo: number; hi: number } {
  const damage = ratio(weaponDamage, shares);
  return {
    lo: roundUp(damage.mul(q(1).sub(combat.weaponDamageRange))),
    hi: roundDown(damage.mul(q(1).add(combat.weaponDamageRange))),
  };
}

/**
 * COMBAT, Hit outcome: the hit chance of an attack by effective skill A on effective skill D, in thousandths,
 * min(999, max(1, round down(1000 × A² / (A² + D²)))). The hit outcome is a hit with the Probability hit chance / 1000,
 * and the hit chance is what the player is shown, e.g. 996 as "99.6%".
 */
export function hitChance(a: number, d: number): number {
  const { attacker, both } = skillSquares(a, d);
  const thousandths = roundDown(ratio(1000n * attacker, both));
  return Math.min(999, Math.max(1, thousandths));
}

/**
 * COMBAT, Hit outcome: A² and A² + D² for an attack by effective skill A on effective skill D, the two whole numbers
 * whose quotient says how well the attacker fights the defender. The hit chance of an attack rounds 1000 × the
 * quotient down, and the Hit chance of a shot of a Tactical combat (TCOMBAT, Hit chance of a shot) is formed from the
 * quotient itself.
 */
export function skillSquares(a: number, d: number): { readonly attacker: bigint; readonly both: bigint } {
  const attacker = BigInt(a) * BigInt(a);
  return { attacker, both: attacker + BigInt(d) * BigInt(d) };
}

/** COMBAT, Hit outcome, Damage outcome, and Effects of an attack, steps 3 and 4: what one attack came to. */
export interface AttackResolution {
  readonly hit: boolean;
  /** The Hit roll in thousandths, 0 when the attack is resolved without recording it. */
  readonly hitRoll: number;
  /** The damage outcome, null for a miss. */
  readonly damage: number | null;
  readonly armorRemoved: number;
  readonly healthRemovedHundredths: number;
}

/** COMBAT, Damage outcome, and Effects of an attack, steps 3 and 4: what one hit came to. */
export interface HitResolution {
  /** The damage outcome. */
  readonly damage: number;
  readonly armorRemoved: number;
  readonly healthRemovedHundredths: number;
}

/**
 * COMBAT, Effects of an attack, steps 3 and 4: what a damage outcome takes from a Combatant: its current armor absorbs
 * what it can, and the rest removes current health. A hit and every other damage outcome, e.g. that of a Blast or of
 * a burn of a Tactical combat (TCOMBAT, Blast), come to this one way. It changes nothing: the caller applies the Armor
 * removed and the Health removed.
 */
export function damageEffects(
  damage: number,
  currentArmor: number,
  currentHealthHundredths: number,
): HitResolution {
  // Step 3: the defender's current armor absorbs what it can.
  const armorRemoved = Math.min(damage, currentArmor);
  // Step 4: the rest removes current health. E.g., a damage outcome of 10 against an Agent with current health
  // 5.60 and no current armor removes 5.60.
  const healthRemovedHundredths = Math.min((damage - armorRemoved) * 100, currentHealthHundredths);
  return { damage, armorRemoved, healthRemovedHundredths };
}

/**
 * The one resolution of a hit, which a hit of an attack of a Combat and a shot of a Tactical combat that hits a
 * Combatant (TCOMBAT, Effects of a shot) both call, so that a hit means the same in both. It draws the damage outcome
 * from the bounds `damageBounds` gives, or takes `lo` where they leave no whole number, and the current armor of the
 * Combatant that is hit absorbs what it can and the rest removes current health. It changes nothing: the caller
 * applies the Armor removed and the Health removed.
 */
export function resolveHit(
  hit: {
    /** Names the random outcome, `combat.damage.<attacker>`. */
    readonly attacker: string;
    readonly damageBounds: { lo: number; hi: number };
    /** Of the Combatant that is hit. */
    readonly currentArmor: number;
    readonly currentHealthHundredths: number;
  },
  random: Random,
): HitResolution {
  const bounds = hit.damageBounds;
  const damage =
    bounds.hi < bounds.lo ? bounds.lo : random.uniform(`combat.damage.${hit.attacker}`, bounds.lo, bounds.hi);
  return damageEffects(damage, hit.currentArmor, hit.currentHealthHundredths);
}

/**
 * The one resolution of an attack of a Combat. It draws the hit outcome with the Probability `hitChance` / 1000, reads
 * the Hit roll when `recordRoll` is set, and on a hit has `resolveHit` say what the hit came to. It changes nothing:
 * the caller applies the Armor removed and the Health removed.
 */
export function resolveAttack(
  attack: {
    /** Names the random outcomes, `combat.hit.<attacker>` and `combat.damage.<attacker>`. */
    readonly attacker: string;
    /** In thousandths. */
    readonly hitChance: number;
    /** Asked only on a hit. */
    readonly damageBounds: () => { lo: number; hi: number };
    /** Of the defender. */
    readonly currentArmor: number;
    readonly currentHealthHundredths: number;
    readonly recordRoll: boolean;
  },
  random: Random,
): AttackResolution {
  const hit = random.chance(`combat.hit.${attack.attacker}`, ratio(attack.hitChance, 1000));
  // COMBAT, Hit outcome: the hit roll is decided with the hit outcome and is no random outcome of its own. A source
  // that gives none, e.g. a test's, leaves it at the bound its hit outcome allows.
  const hitRoll = attack.recordRoll
    ? (random.roll?.(`combat.hit.${attack.attacker}`, attack.hitChance, 1000, hit) ?? (hit ? 0 : 999))
    : 0;
  if (!hit) {
    return { hit, hitRoll, damage: null, armorRemoved: 0, healthRemovedHundredths: 0 };
  }
  return {
    hit,
    hitRoll,
    ...resolveHit(
      {
        attacker: attack.attacker,
        damageBounds: attack.damageBounds(),
        currentArmor: attack.currentArmor,
        currentHealthHundredths: attack.currentHealthHundredths,
      },
      random,
    ),
  };
}

interface Fighter {
  readonly id: string;
  readonly side: 'agent' | 'enemy';
  /** The Combatant's values; its effective weapon damage falls to the Fallback Weapon's once its Ammo runs out. */
  readonly state: CombatantState & { weaponDamage: number };
  /** COMBAT, Ammo in a Combat: the AmmoType its attacks spend, or null. */
  readonly ammoType: string | null;
  /**
   * The effective skill of `state`, kept current: it is computed again whenever an attack changes `state`, which is
   * the only thing that changes it in a Combat, so it always equals `effectiveSkill(state)`.
   */
  effective: number;
  /** The Combat-only properties; see COMBAT, Combat-only properties. */
  incapacitated: boolean;
  /**
   * Starts at the effective armor and only falls. Effective skill does not read it, so losing it changes neither
   * `effective` nor the Selection weights cached by effective skill.
   */
  currentArmor: number;
  damageDealtHundredths: number;
  damageTakenHundredths: number;
  /** COMBAT, Combat experience: counted for an Agent only. */
  combatExperience: number;
  readonly report: CombatParticipantReport;
}

/**
 * COMBAT, Fighting a Combat: fights one Combat to its end, from its inputs and the random source of its random
 * outcomes, and returns its outputs, with its Combat report. It changes nothing it is given: applying the outputs
 * belongs to the caller, e.g. writing back the final current health and exhaustion, and recording an Agent whose final
 * condition is dead as Killed.
 */
export function fightCombat(input: CombatInputs, random: Random): CombatOutputs {
  return must(fight(input, random, true).outputs, 'the outputs of a Combat fought with its Combat report');
}

/**
 * COMBAT, Fighting a Combat, Recording: fights one Combat exactly as `fightCombat` does, with the Combat report turned
 * off, and returns only its Combat summary.
 */
export function fightCombatSummary(input: CombatInputs, random: Random): CombatSummary {
  return fight(input, random, false).summary;
}

/**
 * The one implementation of Fighting a Combat. With `recordReport` off it builds neither the Combat log, the Combat
 * ratings, nor the participants' reports; every target selection, attack, random outcome, and Combat end check is the
 * same, because none of them reads what is recorded.
 */
function fight(
  input: CombatInputs,
  random: Random,
  recordReport: boolean,
): { summary: CombatSummary; outputs: CombatOutputs | null } {
  const { combat, agentParameters } = input;
  const ids = [...input.agents, ...input.enemies].map((combatant) => combatant.id);
  if (input.agents.length === 0 || new Set(ids).size !== ids.length) {
    throw new EngineDefect('A Combat needs at least one Agent and no Combatant twice');
  }

  const eff = (fighter: Fighter): number => fighter.effective;
  const refresh = (fighter: Fighter): void => {
    fighter.effective = effectiveSkill(fighter.state, agentParameters);
  };
  const able = (fighter: Fighter): boolean =>
    fighter.state.currentHealthHundredths > 0 && !fighter.incapacitated;

  // Combat start, step 1 and 2. Each Combatant fights on its own copy of its values, so the inputs stay unchanged.
  const enter = (combatant: Combatant, side: 'agent' | 'enemy'): Fighter => {
    const incapacitated = meetsIncapacitationCondition(combatant.state, combat, agentParameters);
    const effective = effectiveSkill(combatant.state, agentParameters);
    return {
      id: combatant.id,
      side,
      state: { ...combatant.state },
      ammoType: side === 'agent' ? (combatant.ammoType ?? null) : null,
      effective,
      incapacitated,
      // Combat start, step 1: every Combatant gains current armor, set to its effective armor.
      currentArmor: combatant.state.armor,
      damageDealtHundredths: 0,
      damageTakenHundredths: 0,
      combatExperience: 0,
      report: {
        id: combatant.id,
        side,
        start: {
          skillHundredths: combatant.state.skillHundredths,
          currentHealthHundredths: combatant.state.currentHealthHundredths,
          maxHealth: combatant.state.maxHealth,
          exhaustion: exhaustionOf(combatant.state),
          weaponDamage: combatant.state.weaponDamage,
          ...(typeof combatant.weapon === 'string' ? { weapon: combatant.weapon } : {}),
          armor: combatant.state.armor,
          effectiveSkill: effective,
          // COMBAT, Combat report, Starting values: the Combat rating of the Combatant alone, 0 when not able to fight.
          combatRating:
            combatant.state.currentHealthHundredths > 0 && !incapacitated
              ? rateSide([{ effectiveSkill: effective, state: combatant.state }], combat)
              : 0,
          incapacitated,
        },
        final: {
          currentHealthHundredths: combatant.state.currentHealthHundredths,
          currentArmor: combatant.state.armor,
          exhaustion: exhaustionOf(combatant.state),
          effectiveSkill: effective,
          condition: 'ableToFight',
        },
        damageDealtHundredths: 0,
        damageTakenHundredths: 0,
        combatExperience: side === 'agent' ? 0 : null,
      },
    };
  };
  const agents = input.agents.map((combatant) => enter(combatant, 'agent'));
  const enemies = input.enemies.map((combatant) => enter(combatant, 'enemy'));

  // COMBAT, Ammo in a Combat: the rounds left of each limited AmmoType, starting at the rounds at hand. An Agent whose
  // AmmoType has no round left has the effective weapon damage of the Fallback Weapon, from Combat start on.
  const roundsLeft = new Map(input.ammo ?? []);
  const roundsAtHand = new Map(roundsLeft);
  const fallbackWeaponDamage = input.fallbackWeaponDamage ?? 0;
  const runOut = (ammoType: string): void => {
    for (const fighter of agents) {
      if (fighter.ammoType === ammoType) {
        fighter.state.weaponDamage = fallbackWeaponDamage;
        refresh(fighter);
      }
    }
  };
  for (const [ammoType, rounds] of roundsLeft) {
    if (rounds <= 0) {
      runOut(ammoType);
    }
  }

  // COMBAT, Combat rating: each Combatant able to fight weighed by its rating factor, which reads its effective values,
  // never its current armor, and the side by its size; Agents and Enemies alike.
  const rating = (side: readonly Fighter[]): number =>
    rateSide(
      side.filter(able).map((fighter) => ({ effectiveSkill: eff(fighter), state: fighter.state })),
      combat,
      side[0]?.side === 'agent' ? 'agents' : 'enemies',
    );
  const startRating = rating(agents);
  const ratings = recordReport ? [{ round: 0, agents: startRating, enemies: rating(enemies) }] : [];
  const log: AttackRecord[] = [];

  /** Killed and Incapacitated: returns whether the evaluation made the Combatant Incapacitated. */
  const evaluate = (fighter: Fighter): boolean => {
    if (fighter.state.currentHealthHundredths === 0) {
      fighter.incapacitated = false;
      return false;
    }
    if (!fighter.incapacitated && meetsIncapacitationCondition(fighter.state, combat, agentParameters)) {
      fighter.incapacitated = true;
      return true;
    }
    return false;
  };

  /**
   * Target selection: the target outcome draws one candidate, i.e. an opponent able to fight, with the Probability of
   * its Selection weight over the sum of the Selection weights of all candidates. The Combat end checks after every
   * attack guarantee at least one candidate. With a single candidate the target is certain, so no value is drawn.
   */
  const selectTarget = (attacker: Fighter, opponents: readonly Fighter[]): Fighter => {
    const candidates = opponents.filter(able);
    const [only] = candidates;
    if (only === undefined) {
      throw new EngineDefect(`${attacker.id} has no opponent able to fight on their Combat turn`);
    }
    if (candidates.length === 1) {
      return only;
    }
    const entries = candidates.map(
      (candidate) => [candidate.id, selectionWeight(attacker, candidate)] as const,
    );
    const chosen = random.weighted(`combat.target.${attacker.id}`, entries);
    const target = candidates.find((candidate) => candidate.id === chosen);
    if (target === undefined) {
      throw new EngineDefect(`The target outcome of ${attacker.id} named no candidate`);
    }
    return target;
  };

  /**
   * COMBAT, Target selection: 1 for every candidate of an attacking Enemy; for an attacking Agent,
   * round up(hit-chance weight × usefulness), where the hit-chance weight is
   * target_base_weight − round down(|100 × target_preferred_hit_chance − hit chance / 10|) and the usefulness is
   * min(w, H) / w, with w the attacker's effective weapon damage and H the candidate's current health plus current
   * armor. Both are evaluated exactly and rounded once each.
   */
  const selectionWeight = (attacker: Fighter, candidate: Fighter): number => {
    if (attacker.side === 'enemy') {
      return 1;
    }
    const w = attacker.state.weaponDamage;
    // An Enemy's current health is a whole number of health points, so H is whole.
    const h = candidate.state.currentHealthHundredths / 100 + candidate.currentArmor;
    // The weight is a function of these four values alone, so each combination is evaluated once per Combat.
    const key = `${eff(attacker)}:${eff(candidate)}:${w}:${h}`;
    const known = weights.get(key);
    if (known !== undefined) {
      return known;
    }
    const chance = hitChance(eff(attacker), eff(candidate));
    const difference = combat.targetPreferredHitChance.mul(100).sub(ratio(chance, 10));
    const distance = difference.lt(0) ? difference.neg() : difference;
    const hitChanceWeight = combat.targetBaseWeight - roundDown(distance);
    const weight = roundUp(ratio(BigInt(hitChanceWeight) * BigInt(Math.min(w, h)), BigInt(w)));
    weights.set(key, weight);
    return weight;
  };
  const weights = new Map<string, number>();

  const attack = (round: number, attacker: Fighter, defender: Fighter): void => {
    const a = eff(attacker);
    const d = eff(defender);
    const chance = hitChance(a, d);
    const { hit, hitRoll, damage, armorRemoved, healthRemovedHundredths } = resolveAttack(
      {
        attacker: attacker.id,
        hitChance: chance,
        damageBounds: () => damageBounds(attacker.state.weaponDamage, combat),
        currentArmor: defender.currentArmor,
        currentHealthHundredths: defender.state.currentHealthHundredths,
        recordRoll: recordReport,
      },
      random,
    );
    // COMBAT, Ammo in a Combat: an Agent's attack with rounds left spends one once its outcomes are formed; one with
    // none left is made with the Fallback Weapon and spends nothing.
    const limited = attacker.ammoType !== null && roundsLeft.has(attacker.ammoType);
    const fallbackAttack = limited && (roundsLeft.get(attacker.ammoType ?? '') ?? 0) <= 0;
    const spentAmmo = limited && !fallbackAttack ? attacker.ammoType : null;
    defender.currentArmor -= armorRemoved;
    defender.state.currentHealthHundredths -= healthRemovedHundredths;
    // COMBAT, Effects of an attack, step 5: no upper clamp applies; AGENT, Exhaustion and Exact exhaustion,
    // statement 2: a whole gain of exhaustion raises Exact exhaustion by the same amount.
    attacker.state.exactExhaustionHundredths = clampExhaustion(
      attacker.state.exactExhaustionHundredths + agentParameters.exhaustionPerAttack * 100,
    );
    defender.state.exactExhaustionHundredths = clampExhaustion(
      defender.state.exactExhaustionHundredths + agentParameters.exhaustionPerDefense * 100,
    );
    refresh(attacker);
    refresh(defender);
    attacker.damageDealtHundredths += healthRemovedHundredths;
    defender.damageTakenHundredths += healthRemovedHundredths;
    // COMBAT, Combat experience: every attack counts for an Agent attacker or defender, whatever it removed.
    if (attacker.side === 'agent') {
      attacker.combatExperience += hit
        ? agentParameters.experiencePerAttackHit
        : agentParameters.experiencePerAttackMiss;
    }
    if (defender.side === 'agent') {
      defender.combatExperience += hit
        ? agentParameters.experiencePerDefenseHit
        : agentParameters.experiencePerDefenseMiss;
    }
    const defenderIncapacitated = evaluate(defender);
    const attackerIncapacitated = evaluate(attacker);
    if (spentAmmo !== null) {
      const left = (roundsLeft.get(spentAmmo) ?? 0) - 1;
      roundsLeft.set(spentAmmo, left);
      if (left === 0) {
        runOut(spentAmmo);
      }
    }
    if (!recordReport) {
      return;
    }
    log.push({
      round,
      attacker: attacker.id,
      defender: defender.id,
      a,
      d,
      hitChance: chance,
      hitRoll,
      hit,
      damage,
      armorRemoved,
      healthRemovedHundredths,
      // COMBAT, Combat report, item 9: each one's Combat rating alone after the attack, 0 when not able to fight, and
      // after any run-out of Ammo the attack caused, so that a switch to the Fallback Weapon counts.
      attackerAfter: {
        currentHealthHundredths: attacker.state.currentHealthHundredths,
        exhaustion: exhaustionOf(attacker.state),
        combatRating: rating([attacker]),
      },
      defenderAfter: {
        currentHealthHundredths: defender.state.currentHealthHundredths,
        exhaustion: exhaustionOf(defender.state),
        currentArmor: defender.currentArmor,
        combatRating: rating([defender]),
      },
      defenderDead: defender.state.currentHealthHundredths === 0,
      defenderIncapacitated,
      attackerIncapacitated,
      ammoSpent: spentAmmo,
      outOfAmmo: fallbackAttack ? attacker.ammoType : null,
    });
  };

  const anyAble = (side: readonly Fighter[]): boolean => side.some(able);

  /** COMBAT, Combat end checks 1 and 2, made at Combat start and after every attack. */
  const sideOut = (): CombatOutcome | null => (!anyAble(enemies) ? 'Won' : !anyAble(agents) ? 'Wiped' : null);

  /**
   * One phase: the side's Combatants take their Combat turns in Phase order, i.e. from the highest to the lowest
   * effective skill at the start of the phase, ties in the fixed order (the sort is stable). The Combat ends at once
   * when the checks after an attack hold, even in the middle of the phase.
   */
  const phase = (
    round: number,
    side: readonly Fighter[],
    opponents: readonly Fighter[],
  ): CombatOutcome | null => {
    const order = [...side].sort((x, y) => eff(y) - eff(x));
    for (const fighter of order) {
      if (able(fighter)) {
        attack(round, fighter, selectTarget(fighter, opponents));
        const ended = sideOut();
        if (ended !== null) {
          return ended;
        }
      }
    }
    return null;
  };

  // Combat start, step 3.
  let outcome: CombatOutcome | null = sideOut();
  let rounds = 0;

  const bound = (agents.length + enemies.length) * Math.max(1, agentParameters.exhaustionIncapacitation) + 1;
  while (outcome === null) {
    rounds += 1;
    if (rounds > bound) {
      throw new EngineDefect('A Combat did not end within its bound of Combat rounds');
    }
    outcome = phase(rounds, agents, enemies) ?? phase(rounds, enemies, agents);
    // The Combat round ends here, also when the Combat ended within it; then the Retreated check.
    const agentsRating = rating(agents);
    const enemiesRating = rating(enemies);
    if (recordReport) {
      ratings.push({ round: rounds, agents: agentsRating, enemies: enemiesRating });
    }
    if (outcome === null && retreatedCheckHolds(agentsRating, enemiesRating, startRating, combat)) {
      outcome = 'Retreated';
    }
  }

  const finish = (fighter: Fighter): CombatParticipantReport => {
    const condition: CombatantCondition =
      fighter.state.currentHealthHundredths === 0
        ? 'dead'
        : fighter.incapacitated
          ? 'incapacitated'
          : 'ableToFight';
    return {
      ...fighter.report,
      final: {
        currentHealthHundredths: fighter.state.currentHealthHundredths,
        currentArmor: fighter.currentArmor,
        exhaustion: exhaustionOf(fighter.state),
        effectiveSkill: eff(fighter),
        condition,
      },
      damageDealtHundredths: fighter.damageDealtHundredths,
      damageTakenHundredths: fighter.damageTakenHundredths,
      combatExperience: fighter.side === 'agent' ? fighter.combatExperience : null,
    };
  };

  const summary: CombatSummary = {
    outcome,
    agentsDead: agents.filter((fighter) => fighter.state.currentHealthHundredths === 0).length,
  };
  if (!recordReport) {
    return { summary, outputs: null };
  }
  const outputs: CombatOutputs = {
    summary,
    report: {
      outcome,
      rounds,
      agents: agents.map((fighter) => fighter.id),
      enemies: enemies.map((fighter) => fighter.id),
      participants: [...agents, ...enemies].map(finish),
      ratings,
      log,
      // COMBAT, Combat report, item 8: each limited AmmoType a Weapon of the Agents' side uses.
      ammo: [...roundsAtHand]
        .filter(([ammoType]) => agents.some((fighter) => fighter.ammoType === ammoType))
        .map(([ammoType, start]) => ({ ammoType, start, end: roundsLeft.get(ammoType) ?? 0 })),
    },
    agents: agents.map((fighter) => ({ ...fighter.state })),
    enemies: enemies.map((fighter) => ({ ...fighter.state })),
    ammoLeft: roundsLeft,
  };
  return { summary, outputs };
}
