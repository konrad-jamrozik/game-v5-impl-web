/**
 * Builds the GDR catalog of a Game build from the raw GDR files and applies every GDR validation rule of the
 * specifications. A Game build whose GDRs violate a rule is defective: the violation is reported as a data defect
 * and no Campaign is created from it; see ENG, World state integrity.
 */
import { z } from 'zod';
import { EngineDefect, Rational, q } from '../kernel/index.ts';
import { parseCompendiumArticle, validateCompendiumArticles, type RawGdr } from './compendium-articles.ts';
import { SPECIAL_EVENT_POINT_ICONS, validateTutorialBubbles } from './tutorial-bubbles.ts';
import {
  ATTRIBUTES,
  BIOME_SITES,
  BLAST_LOOKS,
  COMBATANT_SIDES,
  DELIVERIES,
  GROUND_SITES,
  PIECE_AXES,
  PIECE_COVERS,
  PIECE_PATTERNS,
  PIECE_RUBBLES,
  PIECE_SHAPES,
  ROOF_SHAPES,
  SHOT_TYPES,
  SHOT_TYPE_KEYS,
  TILE_OBJECT_SITES,
  WEAPON_SHOTS,
} from './types.ts';
import type {
  ShotType,
  AgentParametersGdr,
  AnyGdr,
  Attribute,
  BackgroundArtworkGdr,
  BiomeGdr,
  CombatMapGdr,
  CombatantArchetypeGdr,
  ExplosiveGdr,
  PieceKindGdr,
  PieceMaterialGdr,
  TacticalAiParametersGdr,
  TacticalCombatParametersGdr,
  TacticalCombatTeamGdr,
  TacticalDetectionParametersGdr,
  TacticalStrainParametersGdr,
  WeaponHandlingGdr,
  DetachedCombatTeamGdr,
  CombatParametersGdr,
  CompendiumArticleGdr,
  Condition,
  FactionActivityLevelGdr,
  GdrCatalog,
  LeadGdr,
  MissionSiteArchetypeGdr,
  NameListGdr,
  RankGdr,
  ScheduledMissionSiteGdr,
  SpecialEventGdr,
  TutorialBubbleGdr,
} from './types.ts';

export interface RawGdrFile {
  readonly path: string;
  readonly gdrs: readonly unknown[];
}

/** GDR identifiers: a lowercase letter, then lowercase letters, digits, and underscores. */
const ID_PATTERN = /^[a-z][a-z0-9_]*$/;

const id = z.string().regex(ID_PATTERN);
const name = z.string().min(1);
const whole = (min: number) => z.int().min(min);
/** A decimal number, read as the exact number it is written as. */
const decimal = z
  .union([z.int(), z.strictObject({ $decimal: z.string() })])
  .transform((value) => (typeof value === 'number' ? q(value) : Rational.parseDecimal(value.$decimal)));
/**
 * NUMBERS, Decimal quantities: a GDR value that is a Decimal quantity, written with at most two digits after the
 * decimal point, read exactly into its whole number of hundredths; e.g. `0.1` is 10 and `3` is 300. A value with more
 * digits is a data defect and is never rounded. `min` is in hundredths.
 */
const hundredths = (min: number) =>
  z
    .union([z.int(), z.strictObject({ $decimal: z.string() })])
    .transform((value, context) => {
      if (typeof value === 'number') {
        return value * 100;
      }
      const match = /^(\d+)\.(\d{1,2})$/.exec(value.$decimal);
      if (match === null) {
        context.addIssue({ code: 'custom', message: 'At most two digits after the decimal point' });
        return z.NEVER;
      }
      return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
    })
    .refine((value) => Number.isSafeInteger(value) && value >= min);
/**
 * NUMBERS, Decimal quantities: a GDR value that is a Decimal quantity and may be negative, e.g. the value of a `panic`
 * Effect (ENDING, Panic Effect kind), read exactly into its whole number of hundredths; e.g. `-0.05` is -5.
 */
const signedHundredths = z
  .union([z.int(), z.strictObject({ $decimal: z.string() })])
  .transform((value, context) => {
    if (typeof value === 'number') {
      return value * 100;
    }
    const match = /^([+-]?)(\d+)\.(\d{1,2})$/.exec(value.$decimal);
    if (match === null) {
      context.addIssue({ code: 'custom', message: 'At most two digits after the decimal point' });
      return z.NEVER;
    }
    const magnitude = Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0'));
    return match[1] === '-' ? 0 - magnitude : magnitude;
  })
  .refine((value) => Number.isSafeInteger(value));
/** A nested mapping, with its authored key order. */
const entries = <T extends z.ZodType>(value: T) =>
  z.strictObject({ $entries: z.array(z.tuple([z.string(), value])) }).transform((map) => map.$entries);
/**
 * A nested mapping read as an object with the properties given, each at most once; a key it does not name, or one
 * named twice, is a data defect.
 */
const mapping = <S extends Record<string, z.ZodType>>(shape: S) => {
  // Made once, not once for each mapping read: Zod compiles a schema the first time it parses with it.
  const strict = z.strictObject(shape);
  return entries(z.unknown()).transform((pairs, context) => {
    if (new Set(pairs.map(([key]) => key)).size !== pairs.length) {
      context.addIssue({ code: 'custom', message: 'A mapping names each key at most once' });
      return z.NEVER;
    }
    const parsed = strict.safeParse(Object.fromEntries(pairs));
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        context.addIssue({ code: 'custom', message: issue.message, path: issue.path });
      }
      return z.NEVER;
    }
    return parsed.data;
  });
};
/**
 * TCOMBAT, PieceKind: a number of Voxels that need not be whole, e.g. a place in a part. It measures the ground and
 * not an amount of the game, so it is read as a floating-point number.
 */
const measure = z
  .union([z.int(), z.strictObject({ $decimal: z.string().regex(/^[+-]?\d+\.\d+$/) })])
  .transform((value) => (typeof value === 'number' ? value : Number(value.$decimal)));
/**
 * EFFECT, Effect list format: a list, possibly empty, of Effects, each a map with exactly one key, its Effect kind,
 * and no two of one Effect kind. The value of each Effect by its Effect kind; the order of the Effects has no
 * meaning. Which Effect kinds a property permits, and their ranges, each property checks with `effectsOf`.
 */
const effectList = z.array(entries(z.unknown())).transform((list, context) => {
  const effects = new Map<string, unknown>();
  for (const effect of list) {
    const [only] = effect;
    if (effect.length !== 1 || only === undefined) {
      context.addIssue({ code: 'custom', message: 'Each Effect has exactly one Effect kind' });
      return z.NEVER;
    }
    if (effects.has(only[0])) {
      context.addIssue({ code: 'custom', message: 'At most one Effect of each Effect kind' });
      return z.NEVER;
    }
    effects.set(only[0], only[1]);
  }
  return effects;
});
/**
 * EFFECT, Applying an Effect list, Permitted Effect kinds: the Effects of an Effect list, each of a permitted Effect
 * kind and with a value in its permitted range; an Effect kind the list does not hold is absent.
 */
function effectsOf<S extends Record<string, z.ZodType>>(effects: ReadonlyMap<string, unknown>, permitted: S) {
  const shape = Object.fromEntries(
    Object.entries(permitted).map(([kind, value]) => [kind, value.optional()]),
  );
  return z.strictObject(shape).safeParse(Object.fromEntries(effects)) as z.ZodSafeParseResult<
    Partial<{ [K in keyof S]: z.output<S[K]> }>
  >;
}
/**
 * COND, Condition format: a map with exactly one key, `all`, `any`, `not`, or the name of a Condition kind, whose
 * value is a list of Conditions, one Condition, or the value of the Condition kind. The Condition kinds are
 * `mission_won`, `mission_won_with_enemy`, and `lead_completed`, each with a GDR identifier, whose references are
 * resolved under `conditionReferences`; which of them a Condition property permits is checked by its own validation.
 * Returns null for a Condition that violates the format.
 */
function parseCondition(raw: unknown): Condition | null {
  const map = z.strictObject({ $entries: z.array(z.tuple([z.string(), z.unknown()])) }).safeParse(raw);
  if (!map.success || map.data.$entries.length !== 1) {
    return null;
  }
  const [key, value] = map.data.$entries[0] ?? ['', null];
  const list = (): Condition[] | null => {
    if (!Array.isArray(value)) {
      return null;
    }
    const parsed = value.map(parseCondition);
    return parsed.every((item) => item !== null) ? parsed : null;
  };
  switch (key) {
    case 'all':
    case 'any': {
      const conditions = list();
      return conditions === null ? null : { kind: key, conditions };
    }
    case 'not': {
      const inner = parseCondition(value);
      return inner === null ? null : { kind: 'not', condition: inner };
    }
    case 'mission_won':
      return id.safeParse(value).success
        ? { kind: 'mission_won', missionSiteArchetype: value as string }
        : null;
    case 'mission_won_with_enemy':
      return id.safeParse(value).success
        ? { kind: 'mission_won_with_enemy', enemyArchetype: value as string }
        : null;
    case 'lead_completed':
      return id.safeParse(value).success ? { kind: 'lead_completed', lead: value as string } : null;
    default:
      return null;
  }
}
/** A Condition property: a valid Condition, under COND, Condition format. */
const condition = z.unknown().transform((raw, context) => {
  const parsed = parseCondition(raw);
  if (parsed === null) {
    context.addIssue({ code: 'custom', message: 'Condition is valid' });
    return z.NEVER;
  }
  return parsed;
});
/** The GDR identifiers the simple Conditions of a Condition name, by Condition kind, at any depth. */
function conditionReferences(item: Condition): {
  missionSiteArchetypes: string[];
  enemyArchetypes: string[];
  leads: string[];
} {
  switch (item.kind) {
    case 'all':
    case 'any': {
      const parts = item.conditions.map(conditionReferences);
      return {
        missionSiteArchetypes: parts.flatMap((part) => part.missionSiteArchetypes),
        enemyArchetypes: parts.flatMap((part) => part.enemyArchetypes),
        leads: parts.flatMap((part) => part.leads),
      };
    }
    case 'not':
      return conditionReferences(item.condition);
    case 'mission_won':
      return { missionSiteArchetypes: [item.missionSiteArchetype], enemyArchetypes: [], leads: [] };
    case 'mission_won_with_enemy':
      return { missionSiteArchetypes: [], enemyArchetypes: [item.enemyArchetype], leads: [] };
    case 'lead_completed':
      return { missionSiteArchetypes: [], enemyArchetypes: [], leads: [item.lead] };
  }
}
const range = z.tuple([z.int(), z.int()]);

/** COMBAT, Combat inputs and outputs, item 4: the values of CombatParameters, by authored name. */
const combatParameterFields = {
  weapon_damage_range: decimal,
  retreat_below_agent_rating_fraction: decimal,
  retreat_at_enemy_to_agent_rating: decimal,
  incapacitation_skill_fraction: decimal,
  target_base_weight: whole(1),
  target_preferred_hit_chance: decimal,
  // COMBAT, CombatParameters: each rating base, a divisor of the rating factor, is at least 1.
  rating_base_health: whole(1),
  rating_base_armor: whole(1),
  rating_base_weapon_damage: whole(1),
  rating_team_size_exponent: decimal,
  rating_agent_skill_gini_penalty: decimal,
  // COMBAT, CombatParameters: the exhaustion factor's free points are at least 0 and its span, a divisor, at least 1.
  rating_exhaustion_free_points: whole(0),
  rating_exhaustion_span: whole(1),
};

/** COMBAT, Combat inputs and outputs, item 4: the values of AgentParameters that a Combat reads, by authored name. */
const combatAgentParameterFields = {
  exhaustion_incapacitation: whole(0),
  exhaustion_free_points: whole(0),
  skill_penalty_pct_per_exhaustion: whole(0),
  exhaustion_per_attack: whole(0),
  exhaustion_per_defense: whole(0),
  experience_per_attack_hit: whole(0),
  experience_per_attack_miss: whole(0),
  experience_per_defense_hit: whole(0),
  experience_per_defense_miss: whole(0),
};

/**
 * TCOMBAT, TacticalCombatParameters, Shot type: the properties of `hip_shot`, `snap_shot`, `aimed_shot`,
 * `scoped_shot`, `burst`, and `full_auto`: an `aim` from 0 to 20 and a `fires` from 1 to 50, both whole numbers.
 */
const shotTypeValues = entries(z.unknown())
  .transform((shotType) => Object.fromEntries(shotType))
  .pipe(z.strictObject({ aim: z.int().min(0).max(20), fires: z.int().min(1).max(50) }));

/**
 * TCOMBAT, TacticalCombatParameters, Step type: the properties of `cautious_step`, `standard_step`, and
 * `sprint_step`; a Step lasts at least 1 Tick, and leaves an Unsteadiness of at least 1.
 */
const stepTypeTimes = entries(z.unknown())
  .transform((stepType) => Object.fromEntries(stepType))
  .pipe(z.strictObject({ step_time: whole(1), diagonal_step_time: whole(1), unsteadiness: hundredths(100) }))
  .transform((g) => ({
    stepTime: g.step_time,
    diagonalStepTime: g.diagonal_step_time,
    unsteadiness: g.unsteadiness,
  }));

/** ATTR, The twelve Attributes: an Attribute is a whole number from 1 to 1,000. */
const attribute = z.int().min(1).max(1000);

/** TCOMBAT, WeaponHandling: the values of `shot_types`, by the Shot type each names. */
const SHOT_TYPE_OF_KEY: ReadonlyMap<string, ShotType> = new Map(
  SHOT_TYPES.map((shotType) => [SHOT_TYPE_KEYS[shotType], shotType]),
);

const schemas = {
  AgentArchetype: z
    .strictObject({
      id,
      type: z.literal('AgentArchetype'),
      name,
      base_skill: whole(0),
      base_health: whole(1),
      weapon: id,
      armor: id,
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      name: g.name,
      skill: g.base_skill,
      baseHealth: g.base_health,
      weapon: g.weapon,
      armor: g.armor,
    })),
  AgentParameters: z
    .strictObject({
      id,
      type: z.literal('AgentParameters'),
      initial_roster_size: whole(0),
      // AGENT, AgentParameters: a Percent value from 0 to 100.
      female_name_percent: z.int().min(0).max(100),
      ...combatAgentParameterFields,
      exhaustion_per_mission: whole(0),
      exhaustion_per_pct_killed: whole(0),
      exhaustion_per_contracting_turn: whole(0),
      exhaustion_per_training_turn: whole(0),
      exhaustion_per_investigation_turn: whole(0),
      exhaustion_work_start_max: whole(0),
      exhaustion_work_limit: whole(0),
      training_skill_gain_per_turn: hundredths(0),
      // AGENT, AgentParameters: a list of one or more whole numbers of at least 0.
      experience_per_mission_survived: z.array(whole(0)).min(1),
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      initialRosterSize: g.initial_roster_size,
      femaleNamePercent: g.female_name_percent,
      exhaustionIncapacitation: g.exhaustion_incapacitation,
      exhaustionFreePoints: g.exhaustion_free_points,
      skillPenaltyPctPerExhaustion: g.skill_penalty_pct_per_exhaustion,
      exhaustionPerAttack: g.exhaustion_per_attack,
      exhaustionPerDefense: g.exhaustion_per_defense,
      exhaustionPerMission: g.exhaustion_per_mission,
      exhaustionPerPctKilled: g.exhaustion_per_pct_killed,
      exhaustionPerContractingTurn: g.exhaustion_per_contracting_turn,
      exhaustionPerTrainingTurn: g.exhaustion_per_training_turn,
      exhaustionPerInvestigationTurn: g.exhaustion_per_investigation_turn,
      exhaustionWorkStartMax: g.exhaustion_work_start_max,
      exhaustionWorkLimit: g.exhaustion_work_limit,
      trainingSkillGainPerTurnHundredths: g.training_skill_gain_per_turn,
      experiencePerAttackHit: g.experience_per_attack_hit,
      experiencePerAttackMiss: g.experience_per_attack_miss,
      experiencePerDefenseHit: g.experience_per_defense_hit,
      experiencePerDefenseMiss: g.experience_per_defense_miss,
      experiencePerMissionSurvived: g.experience_per_mission_survived,
    })),
  Weapon: z
    .strictObject({
      id,
      type: z.literal('Weapon'),
      name,
      base_weapon_damage: whole(1),
      shot: z.enum(WEAPON_SHOTS),
      price: whole(1).optional(),
      ammo_type: id.optional(),
      unlocked_by: z.array(id).min(1).optional(),
    })
    // COMBAT, Weapon: `ammo_type` is present exactly when `price` is, and `unlocked_by` only with `price`.
    .refine((g) => (g.price === undefined) === (g.ammo_type === undefined))
    .refine((g) => g.unlocked_by === undefined || g.price !== undefined)
    .transform((g) => ({
      type: g.type,
      id: g.id,
      name: g.name,
      damage: g.base_weapon_damage,
      shot: g.shot,
      price: g.price ?? null,
      ammoType: g.ammo_type ?? null,
      unlockedBy: g.unlocked_by ?? null,
    })),
  // COMBAT, Armor: base_armor is a whole number of at least 0.
  Armor: z
    .strictObject({
      id,
      type: z.literal('Armor'),
      name,
      base_armor: whole(0),
      price: whole(1).optional(),
      unlocked_by: z.array(id).min(1).optional(),
    })
    .refine((g) => g.unlocked_by === undefined || g.price !== undefined)
    .transform((g) => ({
      type: g.type,
      id: g.id,
      name: g.name,
      armor: g.base_armor,
      price: g.price ?? null,
      unlockedBy: g.unlocked_by ?? null,
    })),
  AmmoType: z.strictObject({
    id,
    type: z.literal('AmmoType'),
    name,
    price: whole(1),
  }),
  EquipmentParameters: z
    .strictObject({
      id,
      type: z.literal('EquipmentParameters'),
      fallback_armor: id,
      starting_ammo: entries(whole(1)),
      sale_price_fraction: decimal,
      spoils_ammo_max: whole(0),
      ammo_short_rounds_per_agent: whole(0),
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      fallbackArmor: g.fallback_armor,
      startingAmmo: Object.fromEntries(g.starting_ammo),
      salePriceFraction: g.sale_price_fraction,
      spoilsAmmoMax: g.spoils_ammo_max,
      ammoShortRoundsPerAgent: g.ammo_short_rounds_per_agent,
    })),
  EnemyArchetype: z
    .strictObject({
      id,
      type: z.literal('EnemyArchetype'),
      name,
      abbreviation: z.string().regex(/^[a-z]{1,4}$/),
      base_skill: whole(0),
      base_health: whole(1),
      weapon: id,
      armor: id,
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      name: g.name,
      abbreviation: g.abbreviation,
      skill: g.base_skill,
      baseHealth: g.base_health,
      weapon: g.weapon,
      armor: g.armor,
    })),
  CombatParameters: z
    .strictObject({
      id,
      type: z.literal('CombatParameters'),
      ...combatParameterFields,
      fallback_weapon: id,
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      weaponDamageRange: g.weapon_damage_range,
      retreatBelowAgentRatingFraction: g.retreat_below_agent_rating_fraction,
      retreatAtEnemyToAgentRating: g.retreat_at_enemy_to_agent_rating,
      incapacitationSkillFraction: g.incapacitation_skill_fraction,
      targetBaseWeight: g.target_base_weight,
      targetPreferredHitChance: g.target_preferred_hit_chance,
      ratingBaseHealth: g.rating_base_health,
      ratingBaseArmor: g.rating_base_armor,
      ratingBaseWeaponDamage: g.rating_base_weapon_damage,
      ratingTeamSizeExponent: g.rating_team_size_exponent,
      ratingAgentSkillGiniPenalty: g.rating_agent_skill_gini_penalty,
      ratingExhaustionFreePoints: g.rating_exhaustion_free_points,
      ratingExhaustionSpan: g.rating_exhaustion_span,
      fallbackWeapon: g.fallback_weapon,
    })),
  RecoveryParameters: z
    .strictObject({
      id,
      type: z.literal('RecoveryParameters'),
      // RECOVER, Recovery parameters: greater than 0, i.e. at least 0.01, and at least 0.
      health_recovery_pct_per_turn: hundredths(1),
      exhaustion_recovery_per_turn: hundredths(0),
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      healthRecoveryPctPerTurnHundredths: g.health_recovery_pct_per_turn,
      exhaustionRecoveryPerTurnHundredths: g.exhaustion_recovery_per_turn,
    })),
  EconomyParameters: z
    .strictObject({
      id,
      type: z.literal('EconomyParameters'),
      hire_cost: whole(0),
      upkeep_per_agent: whole(0),
      contracting_income_per_agent: whole(0),
      contracting_skill_scale: whole(100),
      base_agent_cap: whole(0),
      base_transport_cap: whole(0),
      base_training_cap: whole(0),
      base_contracting_cap: whole(0),
      contracting_cap_per_initiative_level: z.array(whole(0)).min(1),
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      hireCost: g.hire_cost,
      upkeepPerAgent: g.upkeep_per_agent,
      contractingIncomePerAgent: g.contracting_income_per_agent,
      contractingSkillScale: g.contracting_skill_scale,
      baseAgentCap: g.base_agent_cap,
      baseTransportCap: g.base_transport_cap,
      baseTrainingCap: g.base_training_cap,
      baseContractingCap: g.base_contracting_cap,
      contractingCapPerInitiativeLevel: g.contracting_cap_per_initiative_level,
    })),
  Upgrade: z
    .strictObject({
      id,
      type: z.literal('Upgrade'),
      name,
      price: whole(0),
      effect: z.enum([
        'agent_cap',
        'transport_cap',
        'training_cap',
        'agent_max_health',
        'training_skill_gain',
        'exhaustion_recovery',
        'health_recovery',
      ]),
      increment: hundredths(0),
      max_acquisitions: whole(1).optional(),
    })
    // ECON, Upgrade: only a Rate Upgrade's increment may have decimal places.
    .refine(
      (g) =>
        g.effect === 'training_skill_gain' ||
        g.effect === 'exhaustion_recovery' ||
        g.effect === 'health_recovery' ||
        g.increment % 100 === 0,
    )
    .transform(({ increment, max_acquisitions, ...g }) => ({
      ...g,
      incrementHundredths: increment,
      maxAcquisitions: max_acquisitions ?? null,
    })),
  AgencyArchetype: z.strictObject({ id, type: z.literal('AgencyArchetype'), name }),
  CampaignConfiguration: z
    .strictObject({
      id,
      type: z.literal('CampaignConfiguration'),
      name,
      starting_money: whole(0),
      starting_funding: whole(0),
      // TURN, Prologue: 0 or 1.
      prologue: whole(0).max(1),
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      name: g.name,
      startingMoney: g.starting_money,
      startingFunding: g.starting_funding,
      prologue: g.prologue,
    })),
  ConfigurationParameters: z
    .strictObject({ id, type: z.literal('ConfigurationParameters'), default_preset: id })
    .transform((g) => ({ type: g.type, id: g.id, defaultPreset: g.default_preset })),
  FactionArchetype: z
    .strictObject({
      id,
      type: z.literal('FactionArchetype'),
      name,
      initial_lasts_turns: range,
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      name: g.name,
      initialLastsTurns: g.initial_lasts_turns,
    })),
  FactionActivityLevel: z
    .strictObject({
      id,
      type: z.literal('FactionActivityLevel'),
      name,
      lasts_turns: z.union([range, z.literal('per_faction')]).nullable(),
      operation_every_turns: range.nullable(),
      operation_level_weights: entries(z.int()),
      next: id.nullable(),
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      name: g.name,
      lastsTurns: g.lasts_turns,
      operationEveryTurns: g.operation_every_turns,
      operationLevelWeights: g.operation_level_weights.map(
        ([key, weight]) => [/^\d+$/.test(key) ? Number(key) : Number.NaN, weight] as const,
      ),
      next: g.next,
    })),
  FactionOperationLevel: z
    .strictObject({
      id,
      type: z.literal('FactionOperationLevel'),
      level: whole(1),
      name,
      on_win: effectList,
      on_ignored_or_lost: effectList,
      min_turns_between: whole(1).optional(),
    })
    .transform((g, context) => {
      // MISSION, FactionOperationLevel properties used by Missions: Operation level Consequences are valid. A `panic`
      // Effect is a Decimal quantity of at least 0 (ENDING, Panic Effect kind), and a `defeat` Effect is always `true`
      // (ENDING, Defeat Effect kind).
      const onWin = effectsOf(g.on_win, { money: whole(0), funding: whole(0) });
      const onLost = effectsOf(g.on_ignored_or_lost, {
        panic: signedHundredths.refine((value) => value >= 0),
        funding: z.int(),
        defeat: z.literal(true),
      });
      if (!onWin.success || !onLost.success) {
        context.addIssue({ code: 'custom', message: 'Operation level consequences are not valid' });
        return z.NEVER;
      }
      return {
        type: g.type,
        id: g.id,
        level: g.level,
        name: g.name,
        onWin: { money: onWin.data.money ?? 0, funding: onWin.data.funding ?? 0 },
        onIgnoredOrLost: {
          panicIncreaseHundredths: onLost.data.panic ?? 0,
          funding: onLost.data.funding ?? 0,
          defeat: onLost.data.defeat === true,
        },
        minTurnsBetween: g.min_turns_between ?? null,
      };
    }),
  Lead: z
    .strictObject({
      id,
      type: z.literal('Lead'),
      name,
      description: z.string().min(1),
      // LEAD, Lead: `faction`, `discovered_when`, `investigate_again`, and `on_completion` are
      // optional.
      faction: id.optional(),
      required_progress: whole(1),
      discovered_when: condition.optional(),
      investigate_again: z.enum(['never', 'until_mission_won', 'always']).optional(),
      on_completion: effectList.optional(),
    })
    .transform((g, context) => {
      // LEAD, Lead, and EFFECT, Effect list format: at most one Effect of each of the Effect kinds
      // `create_mission_site`, `eliminate_faction`, `unlock_contracting`, and `win_campaign`, and no other; a Lead
      // that creates a Mission site or eliminates a Faction has `faction`.
      const effects = effectsOf(g.on_completion ?? new Map(), {
        create_mission_site: id,
        eliminate_faction: z.literal(true),
        unlock_contracting: z.literal(true),
        win_campaign: z.literal(true),
      });
      if (!effects.success) {
        context.addIssue({ code: 'custom', message: 'Completion effect is valid' });
        return z.NEVER;
      }
      const created = effects.data.create_mission_site ?? null;
      const eliminateFaction = effects.data.eliminate_faction === true;
      if ((created !== null || eliminateFaction) && g.faction === undefined) {
        context.addIssue({ code: 'custom', message: 'Completion effect is valid (it needs a faction)' });
        return z.NEVER;
      }
      // LEAD, Lead: a Lead without `faction` has no `mission_won` and no
      // `mission_won_with_enemy` Condition, because both need the Faction of the Lead as their supplied input.
      const discoveryReferences =
        g.discovered_when === undefined ? null : conditionReferences(g.discovered_when);
      if (
        g.faction === undefined &&
        discoveryReferences !== null &&
        discoveryReferences.missionSiteArchetypes.length + discoveryReferences.enemyArchetypes.length > 0
      ) {
        context.addIssue({ code: 'custom', message: 'Discovery Condition is valid' });
        return z.NEVER;
      }
      // LEAD, Lead: `until_mission_won` only for a Lead that creates a Mission site. A Lead
      // without `investigate_again` has `until_mission_won` when it creates one, and `never` when it does not.
      if (g.investigate_again === 'until_mission_won' && created === null) {
        context.addIssue({ code: 'custom', message: 'Investigate again is valid' });
        return z.NEVER;
      }
      return {
        type: g.type,
        id: g.id,
        name: g.name,
        description: g.description,
        faction: g.faction ?? null,
        requiredProgress: g.required_progress,
        discoveredWhen: g.discovered_when ?? null,
        investigateAgain: g.investigate_again ?? (created === null ? 'never' : 'until_mission_won'),
        onCompletion: {
          createMissionSite: created,
          eliminateFaction,
          unlockContracting: effects.data.unlock_contracting === true,
          winCampaign: effects.data.win_campaign === true,
        },
      };
    }),
  InvestigationArchetype: z.strictObject({ id, type: z.literal('InvestigationArchetype'), name }),
  InvestigationParameters: z
    .strictObject({
      id,
      type: z.literal('InvestigationParameters'),
      team_efficiency_exponent: decimal,
      required_progress_max_pct: whole(100),
      assessment_threshold_pct: z.int().min(1).max(100),
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      teamEfficiencyExponent: g.team_efficiency_exponent,
      requiredProgressMaxPct: g.required_progress_max_pct,
      assessmentThresholdPct: g.assessment_threshold_pct,
    })),
  MissionSiteArchetype: z
    .strictObject({
      id,
      type: z.literal('MissionSiteArchetype'),
      name,
      kind: z.enum(['initiative', 'response']),
      first_win_phrase: name.optional(),
      expires_in_turns: whole(1),
      enemies: entries(whole(1)),
      on_win: effectList.optional(),
      can_exist_when: condition.optional(),
      operation_level: z.int().optional(),
    })
    .transform((g, context) => {
      // MISSION, MissionSiteArchetype: a Panic reduction is a `panic` Effect of at most 0, and an
      // `eliminate_faction` Effect is always `true` (FACTION, Elimination).
      const onWin = effectsOf(g.on_win ?? new Map(), {
        money: whole(0),
        funding: whole(0),
        panic: signedHundredths.refine((value) => value <= 0),
        eliminate_faction: z.literal(true),
      });
      if (!onWin.success || (g.kind === 'response' && g.on_win !== undefined)) {
        context.addIssue({ code: 'custom', message: 'Rewards only for Initiative' });
        return z.NEVER;
      }
      // MISSION, MissionSiteArchetype: `first_win_phrase` is required for Initiative and absent for Response.
      if ((g.kind === 'initiative') !== (g.first_win_phrase !== undefined)) {
        context.addIssue({ code: 'custom', message: 'First win phrase only and always for Initiative' });
        return z.NEVER;
      }
      if ((g.kind === 'response') !== (g.operation_level !== undefined)) {
        context.addIssue({ code: 'custom', message: 'Operation level only for Response' });
        return z.NEVER;
      }
      // MISSION, MissionSiteArchetype: Existence Condition only for Initiative.
      if (g.kind === 'response' && g.can_exist_when !== undefined) {
        context.addIssue({ code: 'custom', message: 'Existence Condition only for Initiative' });
        return z.NEVER;
      }
      if (g.enemies.length === 0) {
        context.addIssue({ code: 'custom', message: 'Enemies are valid' });
        return z.NEVER;
      }
      return {
        type: g.type,
        id: g.id,
        name: g.name,
        kind: g.kind,
        firstWinPhrase: g.first_win_phrase ?? null,
        expiresInTurns: g.expires_in_turns,
        enemies: g.enemies,
        onWin: {
          money: onWin.data.money ?? 0,
          funding: onWin.data.funding ?? 0,
          panicReductionHundredths: 0 - (onWin.data.panic ?? 0),
          eliminateTargetFaction: onWin.data.eliminate_faction === true,
        },
        operationLevel: g.operation_level ?? null,
        canExistWhen: g.can_exist_when ?? null,
      };
    }),
  MissionArchetype: z.strictObject({ id, type: z.literal('MissionArchetype'), name }),
  // MISSION, ScheduledMissionSite.
  ScheduledMissionSite: z
    .strictObject({
      id,
      type: z.literal('ScheduledMissionSite'),
      turn: z.int().min(2),
      faction: z.string().min(1),
      mission_site_archetype: z.string().min(1),
    })
    .transform((g): ScheduledMissionSiteGdr => ({
      type: g.type,
      id: g.id,
      turn: g.turn,
      faction: g.faction,
      missionSiteArchetype: g.mission_site_archetype,
    })),
  EndingParameters: z
    .strictObject({ id, type: z.literal('EndingParameters'), defeat_at_panic_pct: z.int().min(1).max(100) })
    .transform((g) => ({ type: g.type, id: g.id, defeatAtPanicPct: g.defeat_at_panic_pct })),
  // COMP, CompendiumArticle: the rules of one article; those that relate articles are checked across the Game build.
  CompendiumArticle: z
    .looseObject({ id, type: z.literal('CompendiumArticle') })
    .transform((raw, context): CompendiumArticleGdr => {
      const parsed = parseCompendiumArticle(raw, parseCondition);
      if ('problems' in parsed) {
        for (const message of parsed.problems) {
          context.addIssue({ code: 'custom', message });
        }
        return z.NEVER;
      }
      return parsed.article;
    }),
  // COMBAT, DetachedCombatTeam: the exhaustive properties of a DetachedCombatTeam and of each group of its Agents.
  DetachedCombatTeam: z
    .strictObject({
      id,
      type: z.literal('DetachedCombatTeam'),
      name: z.string().min(1),
      agents: z
        .array(
          // A nested mapping arrives as its entries in authored order; a group's properties are read by name.
          entries(z.unknown())
            .transform((group) => Object.fromEntries(group))
            .pipe(
              z.strictObject({
                count: z.int().min(1),
                base_skill: z.int().min(0),
                max_health: z.int().min(1),
                exhaustion: z.int().min(0).optional(),
                weapon: z.string().regex(ID_PATTERN),
                armor: z.string().regex(ID_PATTERN),
              }),
            ),
        )
        .min(1),
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      name: g.name,
      agents: g.agents.map((group) => ({
        count: group.count,
        baseSkill: group.base_skill,
        maxHealth: group.max_health,
        exhaustion: group.exhaustion ?? 0,
        weapon: group.weapon,
        armor: group.armor,
      })),
    })),
  // TCOMBAT, CombatMap: the exhaustive properties of a CombatMap. What its texts and its Tile objects must hold to
  // draw a valid Combat map is checked by the engine, which owns the rules of a Combat map.
  CombatMap: z
    .strictObject({
      id,
      type: z.literal('CombatMap'),
      name,
      width: z.int(),
      height: z.int(),
      edge_pieces: entries(mapping({ kind: id, variant: id.optional() })),
      north_edges: z.array(z.string()),
      west_edges: z.array(z.string()),
      starting_areas: z.array(z.string()),
      objects: z
        .array(
          mapping({
            kind: id,
            x: z.int(),
            y: z.int(),
            turns: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
            variant: id.optional(),
          }),
        )
        .optional(),
      ground_materials: entries(id).optional(),
      ground: z.array(z.string()).optional(),
      roofs: z
        .array(
          mapping({
            shape: z.enum(ROOF_SHAPES),
            x: z.int(),
            y: z.int(),
            width: z.int(),
            depth: z.int(),
            material: id,
          }),
        )
        .optional(),
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      name: g.name,
      width: g.width,
      height: g.height,
      edgePieces: g.edge_pieces.map(([letter, piece]) => ({
        letter,
        kind: piece.kind,
        variant: piece.variant ?? null,
      })),
      northEdges: g.north_edges,
      westEdges: g.west_edges,
      startingAreas: g.starting_areas,
      objects: (g.objects ?? []).map((object) => ({
        kind: object.kind,
        x: object.x,
        y: object.y,
        turns: object.turns ?? (0 as const),
        variant: object.variant ?? null,
      })),
      groundMaterials: (g.ground_materials ?? []).map(([letter, material]) => ({ letter, material })),
      ground: g.ground ?? null,
      roofs: (g.roofs ?? []).map((roof) => ({
        shape: roof.shape,
        x: roof.x,
        y: roof.y,
        width: roof.width,
        depth: roof.depth,
        material: roof.material,
      })),
    })),
  // TCOMBAT, PieceKind: the exhaustive properties of a PieceKind. What relates them, e.g. which a kind of Edge piece
  // has and a kind of Tile object has not, is checked by `pieceProblems`.
  PieceKind: z
    .strictObject({
      id,
      type: z.literal('PieceKind'),
      name,
      stands_on: z.enum(['edge', 'tiles']),
      size: z.tuple([z.int().min(1).max(12), z.int().min(1).max(12)]).optional(),
      movement: z.enum(['open', 'blocked']).optional(),
      sight: z.enum(['open', 'blocked']),
      shelters: z.boolean(),
      opens_as: id.optional(),
      parts: z
        .array(
          mapping({
            shape: z.enum(PIECE_SHAPES),
            from: z.tuple([measure, measure, measure]),
            to: z.tuple([measure, measure, measure]),
            axis: z.enum(PIECE_AXES).optional(),
            taper: z.tuple([measure, measure]).optional(),
            material: id,
          }),
        )
        .min(1),
      variants: z.array(mapping({ id, name, materials: entries(id) })).optional(),
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      name: g.name,
      standsOn: g.stands_on,
      size: g.stands_on === 'tiles' ? (g.size ?? ([1, 1] as const)) : (g.size ?? null),
      movement: g.movement ?? null,
      sight: g.sight,
      shelters: g.shelters,
      opensAs: g.opens_as ?? null,
      parts: g.parts.map((part) => ({
        shape: part.shape,
        from: part.from,
        to: part.to,
        axis: part.axis ?? null,
        taper: part.taper ?? null,
        material: part.material,
      })),
      variants: (g.variants ?? []).map((variant) => ({
        id: variant.id,
        name: variant.name,
        materials: variant.materials,
      })),
    })),
  // TCOMBAT, PieceMaterial: the exhaustive properties of a PieceMaterial.
  PieceMaterial: z
    .strictObject({
      id,
      type: z.literal('PieceMaterial'),
      name,
      covers: z.enum(PIECE_COVERS).optional(),
      stops_shots: z.boolean(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      pattern: z.enum(PIECE_PATTERNS),
      breaks_as: z.enum(PIECE_RUBBLES),
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      name: g.name,
      covers: g.covers ?? ('piece' as const),
      stopsShots: g.stops_shots,
      color: g.color,
      pattern: g.pattern,
      breaksAs: g.breaks_as,
    })),
  // MAPGEN, Biomes: the exhaustive properties of a Biome. What relates them to the PieceKinds and PieceMaterials, e.g.
  // that a Site of Tile objects names a kind of Tile object, is checked by `biomeProblems`.
  Biome: z
    .strictObject({
      id,
      type: z.literal('Biome'),
      name,
      parcels: z
        .array(mapping({ kind: z.enum(['building', 'yard', 'open_ground', 'plaza']), weight: whole(1) }))
        .min(1),
      road_width: z.int().min(2).max(8),
      roadside_width: z.int().min(0).max(3),
      ground: z.array(mapping({ site: z.enum(GROUND_SITES), material: id, weight: whole(1) })).min(1),
      walls: z.array(mapping({ variant: id, weight: whole(1) })).min(1),
      inner_walls: z.array(mapping({ variant: id, weight: whole(1) })).min(1),
      roofs: z.array(mapping({ shape: z.enum(ROOF_SHAPES), material: id, weight: whole(1) })).min(1),
      pieces: z.array(
        mapping({
          site: z.enum(BIOME_SITES).exclude(['floor']),
          kind: id,
          variant: id.optional(),
          weight: whole(1),
        }),
      ),
      fill: z.array(mapping({ site: z.enum(TILE_OBJECT_SITES), percent: z.int().min(0).max(60) })),
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      name: g.name,
      parcels: g.parcels,
      roadWidth: g.road_width,
      roadsideWidth: g.roadside_width,
      ground: g.ground,
      walls: g.walls.map((wall) => ({
        variant: wall.variant === 'standard' ? null : wall.variant,
        weight: wall.weight,
      })),
      innerWalls: g.inner_walls.map((wall) => ({
        variant: wall.variant === 'standard' ? null : wall.variant,
        weight: wall.weight,
      })),
      roofs: g.roofs,
      pieces: g.pieces.map((piece) => ({
        site: piece.site,
        kind: piece.kind,
        variant: piece.variant === undefined || piece.variant === 'standard' ? null : piece.variant,
        anyLook: piece.variant === undefined,
        weight: piece.weight,
      })),
      fill: g.fill,
    })),
  // TCOMBAT, WeaponHandling: each time is a whole number of Ticks of at least 1, and each other number that is no
  // whole number is read into its whole number of hundredths. A Spread and the `tracking` are more than 0, so at
  // least 1 hundredth.
  WeaponHandling: z
    .strictObject({
      id,
      type: z.literal('WeaponHandling'),
      weapon: id,
      raise: whole(1),
      lower: whole(1),
      recover: whole(1),
      start_spread: hundredths(1),
      best_spread: hundredths(1),
      aim_half_time: whole(1),
      kick: hundredths(0),
      tracking: hundredths(1),
      range: whole(1),
      shot_types: z.array(z.string()).min(1),
      weight: hundredths(0),
      pellets: z.int().min(2).max(30).optional(),
      pellet_spread: hundredths(1).optional(),
    })
    .transform((g, context) => {
      const shotTypes: ShotType[] = [];
      for (const key of g.shot_types) {
        const shotType = SHOT_TYPE_OF_KEY.get(key);
        if (shotType === undefined || shotTypes.includes(shotType)) {
          context.addIssue({
            code: 'custom',
            message:
              shotType === undefined
                ? `shot_types: ${key} is no Shot type`
                : `shot_types: ${key} is named more than once`,
          });
          return z.NEVER;
        }
        shotTypes.push(shotType);
      }
      return {
        type: g.type,
        id: g.id,
        weapon: g.weapon,
        raise: g.raise,
        lower: g.lower,
        recover: g.recover,
        startSpread: g.start_spread,
        bestSpread: g.best_spread,
        aimHalfTime: g.aim_half_time,
        kick: g.kick,
        tracking: g.tracking,
        range: g.range,
        shotTypes,
        weight: g.weight,
        pellets: g.pellets ?? null,
        pelletSpread: g.pellet_spread ?? null,
      };
    }),
  // TCOMBAT, Explosive: each time is a whole number of Ticks, and each radius is read into its whole number of
  // hundredths of a Tile. A `blast_radius` and a `burn_radius` are more than 0, so at least 1 hundredth.
  Explosive: z
    .strictObject({
      id,
      type: z.literal('Explosive'),
      name,
      delivery: z.enum(DELIVERIES),
      range: z.int().min(1).max(100).optional(),
      release_time: whole(1),
      flight_time: whole(0).optional(),
      fuse: whole(0),
      breach_radius: hundredths(0),
      blast_radius: hundredths(1),
      damage: z.int().min(0).max(1000),
      stun: z.int().min(1).max(1000).optional(),
      weight: hundredths(0),
      burn_radius: hundredths(1).optional(),
      burn_time: whole(1).optional(),
      blast: z.enum(BLAST_LOOKS),
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      name: g.name,
      delivery: g.delivery,
      range: g.range ?? null,
      releaseTime: g.release_time,
      flightTime: g.flight_time ?? null,
      fuse: g.fuse,
      breachRadius: g.breach_radius,
      blastRadius: g.blast_radius,
      damage: g.damage,
      stun: g.stun ?? null,
      weight: g.weight,
      burnRadius: g.burn_radius ?? null,
      burnTime: g.burn_time ?? null,
      blast: g.blast,
    })),
  // TCOMBAT, TacticalCombatParameters: each time is a whole number of Ticks, and each factor and each angle is read
  // into its whole number of hundredths. A Step, 45° of a Rotation, a Kneel, a Stand up, a Lean out, a Fire after the
  // first, and the half-time of an Unsteadiness each last at least 1 Tick, and so does a Tactical combat.
  TacticalCombatParameters: z
    .strictObject({
      id,
      type: z.literal('TacticalCombatParameters'),
      cautious_step: stepTypeTimes,
      standard_step: stepTypeTimes,
      sprint_step: stepTypeTimes,
      door_opening_time: whole(0),
      rotation_time: whole(1),
      kneel_time: whole(1),
      stand_up_time: whole(1),
      lean_time: whole(1),
      hip_shot: shotTypeValues,
      snap_shot: shotTypeValues,
      aimed_shot: shotTypeValues,
      scoped_shot: shotTypeValues,
      burst: shotTypeValues,
      full_auto: shotTypeValues,
      burst_interval: whole(1),
      scoped_sight_angle: hundredths(1),
      sight_range: whole(1),
      reference_attribute: whole(1),
      attribute_exponent: hundredths(1),
      incapacitated_health_share: hundredths(0),
      kneeling_aim_factor: hundredths(100),
      kneeling_kick_factor: hundredths(0),
      unseen_attacker_spread: hundredths(1),
      unspotted_spread: hundredths(100),
      unsteadiness_half_time: whole(1),
      blow_time: whole(1),
      blow_damage: whole(0),
      strike_chance: hundredths(0),
      least_strike_chance: hundredths(0),
      greatest_strike_chance: hundredths(0),
      throw_scatter: hundredths(0),
      burn_interval: whole(1),
      burn_damage: whole(0),
      door_burn_time: whole(1),
      time_limit: whole(1),
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      cautiousStep: g.cautious_step,
      standardStep: g.standard_step,
      sprintStep: g.sprint_step,
      doorOpeningTime: g.door_opening_time,
      rotationTime: g.rotation_time,
      kneelTime: g.kneel_time,
      standUpTime: g.stand_up_time,
      leanTime: g.lean_time,
      shotTypes: {
        hipShot: g.hip_shot,
        snapShot: g.snap_shot,
        aimedShot: g.aimed_shot,
        scopedShot: g.scoped_shot,
        burst: g.burst,
        fullAuto: g.full_auto,
      },
      burstInterval: g.burst_interval,
      scopedSightAngle: g.scoped_sight_angle,
      sightRange: g.sight_range,
      referenceAttribute: g.reference_attribute,
      attributeExponent: g.attribute_exponent,
      incapacitatedHealthShare: g.incapacitated_health_share,
      kneelingAimFactor: g.kneeling_aim_factor,
      kneelingKickFactor: g.kneeling_kick_factor,
      unseenAttackerSpread: g.unseen_attacker_spread,
      unspottedSpread: g.unspotted_spread,
      unsteadinessHalfTime: g.unsteadiness_half_time,
      blowTime: g.blow_time,
      blowDamage: g.blow_damage,
      strikeChance: g.strike_chance,
      leastStrikeChance: g.least_strike_chance,
      greatestStrikeChance: g.greatest_strike_chance,
      throwScatter: g.throw_scatter,
      burnInterval: g.burn_interval,
      burnDamage: g.burn_damage,
      doorBurnTime: g.door_burn_time,
      timeLimit: g.time_limit,
    })),
  // TAI, TacticalAiParameters: each time is a whole number of Ticks of at least 1, and each weight and factor is read
  // into its whole number of hundredths.
  TacticalAiParameters: z
    .strictObject({
      id,
      type: z.literal('TacticalAiParameters'),
      reaction_delay: whole(1),
      unseen_reaction_delay: whole(1),
      rethink_time: whole(1),
      decision_interval: whole(1),
      reach_time: whole(1),
      most_candidate_tiles: whole(1),
      fire_team_size: whole(1),
      team_radius: whole(0),
      hold_radius: whole(0),
      bounding_overwatch_distance: whole(0),
      bound_reach: whole(1),
      bound_pause: whole(1),
      bound_harm_share: hundredths(0),
      bound_patience: whole(1),
      firing_position_offence: hundredths(0),
      commitment_margin: hundredths(0),
      fall_back_health_fraction: hundredths(0),
      caution: hundredths(0),
      wounded_caution: hundredths(0),
      suppressed_caution: hundredths(0),
      advance_caution: hundredths(0),
      hold_position_caution: hundredths(0),
      fall_back_caution: hundredths(0),
      travel_weight: hundredths(0),
      route_exposure_weight: hundredths(0),
      pull_weight: hundredths(0),
      seen_step_weight: hundredths(0),
      spacing_penalty: hundredths(0),
      spacing_distance: whole(1),
      shelter_bonus: hundredths(0),
      shelter_reach: whole(1),
      shelter_field_of_fire: hundredths(0),
      approach_distance: whole(1),
      field_of_fire_weight: hundredths(0),
      foresight_distance: whole(0),
      foresight_weight: hundredths(0),
      ducking_threat: hundredths(0),
      unspotted_weight: hundredths(0),
      suppression_value: hundredths(0),
      stun_weight: hundredths(0),
      bound_detour: whole(0),
      focus_bonus: whole(0),
      friendly_fire_weight: hundredths(0),
      cautious_reach: whole(0),
      body_offence_share: hundredths(0),
      expected_burns: whole(0),
      flank_angle: whole(0),
      flank_reach: whole(1),
      flank_time: whole(1),
      stalled_time: whole(0),
      stalled_offence: hundredths(0),
      flank_halt_distance: whole(0),
      flank_look_time: whole(1),
      least_explosive_tokens: whole(0),
      combatants_per_explosive_token: whole(1),
      explosive_token_time: whole(0),
      cover_value: hundredths(0),
      plan_team_size: whole(1),
      plan_team_distance: whole(0),
      plan_spacing: whole(0),
      plan_opponents: whole(1),
      plan_places: whole(1),
      plan_caution: hundredths(0),
      plan_bold_caution: hundredths(0),
      plan_patience: whole(1),
      plan_margin: hundredths(0),
      plan_wait_time: whole(0),
      watched_ground_weight: whole(0),
      search_reach: whole(1),
      search_listen_time: whole(0),
      lost_contact_time: whole(0),
      blind_fire_time: whole(0),
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      reactionDelay: g.reaction_delay,
      unseenReactionDelay: g.unseen_reaction_delay,
      rethinkTime: g.rethink_time,
      decisionInterval: g.decision_interval,
      reachTime: g.reach_time,
      mostCandidateTiles: g.most_candidate_tiles,
      fireTeamSize: g.fire_team_size,
      teamRadius: g.team_radius,
      holdRadius: g.hold_radius,
      boundingOverwatchDistance: g.bounding_overwatch_distance,
      boundReach: g.bound_reach,
      boundPause: g.bound_pause,
      boundHarmShare: g.bound_harm_share,
      boundPatience: g.bound_patience,
      firingPositionOffence: g.firing_position_offence,
      commitmentMargin: g.commitment_margin,
      fallBackHealthFraction: g.fall_back_health_fraction,
      caution: g.caution,
      woundedCaution: g.wounded_caution,
      suppressedCaution: g.suppressed_caution,
      advanceCaution: g.advance_caution,
      holdPositionCaution: g.hold_position_caution,
      fallBackCaution: g.fall_back_caution,
      travelWeight: g.travel_weight,
      routeExposureWeight: g.route_exposure_weight,
      pullWeight: g.pull_weight,
      seenStepWeight: g.seen_step_weight,
      spacingPenalty: g.spacing_penalty,
      spacingDistance: g.spacing_distance,
      shelterBonus: g.shelter_bonus,
      shelterReach: g.shelter_reach,
      shelterFieldOfFire: g.shelter_field_of_fire,
      approachDistance: g.approach_distance,
      fieldOfFireWeight: g.field_of_fire_weight,
      foresightDistance: g.foresight_distance,
      foresightWeight: g.foresight_weight,
      duckingThreat: g.ducking_threat,
      unspottedWeight: g.unspotted_weight,
      suppressionValue: g.suppression_value,
      stunWeight: g.stun_weight,
      boundDetour: g.bound_detour,
      focusBonus: g.focus_bonus,
      friendlyFireWeight: g.friendly_fire_weight,
      cautiousReach: g.cautious_reach,
      bodyOffenceShare: g.body_offence_share,
      expectedBurns: g.expected_burns,
      flankAngle: g.flank_angle,
      flankReach: g.flank_reach,
      flankTime: g.flank_time,
      stalledTime: g.stalled_time,
      stalledOffence: g.stalled_offence,
      flankHaltDistance: g.flank_halt_distance,
      flankLookTime: g.flank_look_time,
      leastExplosiveTokens: g.least_explosive_tokens,
      combatantsPerExplosiveToken: g.combatants_per_explosive_token,
      explosiveTokenTime: g.explosive_token_time,
      coverValue: g.cover_value,
      planTeamSize: g.plan_team_size,
      planTeamDistance: g.plan_team_distance,
      planSpacing: g.plan_spacing,
      planOpponents: g.plan_opponents,
      planPlaces: g.plan_places,
      planCaution: g.plan_caution,
      planBoldCaution: g.plan_bold_caution,
      planPatience: g.plan_patience,
      planMargin: g.plan_margin,
      planWaitTime: g.plan_wait_time,
      watchedGroundWeight: g.watched_ground_weight,
      searchReach: g.search_reach,
      searchListenTime: g.search_listen_time,
      lostContactTime: g.lost_contact_time,
      blindFireTime: g.blind_fire_time,
    })),
  // ATTR, CombatantArchetype: each Attribute is a whole number from 1 to 1,000.
  CombatantArchetype: z
    .strictObject({
      id,
      type: z.literal('CombatantArchetype'),
      name,
      description: z.string().min(1),
      side: z.enum(COMBATANT_SIDES),
      health: attribute,
      strength: attribute,
      speed: attribute,
      endurance: attribute,
      shooting_accuracy: attribute,
      throwing_accuracy: attribute,
      melee_skill: attribute,
      stealth: attribute,
      composure: attribute,
      willpower: attribute,
      reflexes: attribute,
      perception: attribute,
      terror: z.int().min(0).max(100).optional(),
      weapon: id,
      armor: id,
      explosives: entries(z.int().min(1).max(9)).optional(),
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      name: g.name,
      description: g.description,
      side: g.side,
      attributes: {
        health: g.health,
        strength: g.strength,
        speed: g.speed,
        endurance: g.endurance,
        shootingAccuracy: g.shooting_accuracy,
        throwingAccuracy: g.throwing_accuracy,
        meleeSkill: g.melee_skill,
        stealth: g.stealth,
        composure: g.composure,
        willpower: g.willpower,
        reflexes: g.reflexes,
        perception: g.perception,
      },
      terror: g.terror ?? 0,
      weapon: g.weapon,
      armor: g.armor,
      explosives: Object.fromEntries(g.explosives ?? []) as Record<string, number>,
    })),
  // ATTR, TacticalCombatTeam: who is in it, in the authored order.
  TacticalCombatTeam: z
    .strictObject({
      id,
      type: z.literal('TacticalCombatTeam'),
      name,
      side: z.enum(COMBATANT_SIDES),
      combatants: entries(whole(1)).refine((pairs) => pairs.length > 0),
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      name: g.name,
      side: g.side,
      combatants: g.combatants.map(([archetype, count]) => ({ archetype, count })),
    })),
  // TDETECT, TacticalDetectionParameters: every number but `contact_time`, a whole number of Ticks, is read into its
  // whole number of hundredths.
  TacticalDetectionParameters: z
    .strictObject({
      id,
      type: z.literal('TacticalDetectionParameters'),
      certain_distance: hundredths(1),
      distance_fade: hundredths(1),
      certain_angle: hundredths(1),
      angle_fade: hundredths(1),
      cautious_detection: hundredths(1),
      standard_detection: hundredths(1),
      sprint_detection: hundredths(1),
      close_distance: hundredths(0),
      far_distance: hundredths(1),
      close_distance_per_perception: hundredths(0),
      far_distance_per_perception: hundredths(0),
      fire_noise: hundredths(0),
      sprint_noise: hundredths(0),
      standard_noise: hundredths(0),
      cautious_noise: hundredths(0),
      door_noise: hundredths(0),
      blow_noise: hundredths(0),
      contact_time: whole(1),
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      certainDistance: g.certain_distance,
      distanceFade: g.distance_fade,
      certainAngle: g.certain_angle,
      angleFade: g.angle_fade,
      cautiousDetection: g.cautious_detection,
      standardDetection: g.standard_detection,
      sprintDetection: g.sprint_detection,
      closeDistance: g.close_distance,
      farDistance: g.far_distance,
      closeDistancePerPerception: g.close_distance_per_perception,
      farDistancePerPerception: g.far_distance_per_perception,
      fireNoise: g.fire_noise,
      sprintNoise: g.sprint_noise,
      standardNoise: g.standard_noise,
      cautiousNoise: g.cautious_noise,
      doorNoise: g.door_noise,
      blowNoise: g.blow_noise,
      contactTime: g.contact_time,
    })),
  // TSTRAIN, TacticalStrainParameters: every number that is no whole number is read into its whole number of
  // hundredths.
  TacticalStrainParameters: z
    .strictObject({
      id,
      type: z.literal('TacticalStrainParameters'),
      carrying_capacity: hundredths(1),
      armor_weight: hundredths(0),
      energy_capacity: hundredths(1),
      energy_recovery: hundredths(0),
      cautious_energy: hundredths(0),
      standard_energy: hundredths(0),
      sprint_energy: hundredths(0),
      throw_energy: hundredths(0),
      blow_energy: hundredths(0),
      winded_share: hundredths(0),
      exertion_exhaustion: hundredths(0),
      fight_exhaustion: hundredths(0),
      exhaustion_free: whole(0),
      recovery_loss: hundredths(0),
      morale_loss: hundredths(0),
      collapse_exhaustion: whole(1),
      shot_suppression: hundredths(0),
      suppression_radius: hundredths(1),
      blast_suppression: hundredths(0),
      blast_reach: hundredths(1),
      suppression_fade: hundredths(0),
      previous_shot_suppression: hundredths(0),
      previous_suppression_fade: hundredths(0),
      suppression_spread: hundredths(0),
      suppression_slowdown: hundredths(0),
      ducking_start: hundredths(1),
      ducking_end: hundredths(0),
      fall_morale: hundredths(0),
      fall_morale_most: hundredths(0),
      win_morale: hundredths(0),
      win_morale_most: hundredths(0),
      wound_morale: hundredths(0),
      nerve_morale: hundredths(1),
      unnerved_time: whole(1),
      rally_morale: hundredths(0),
      freezing_weight: whole(0),
      fleeing_weight: whole(0),
      firing_wildly_weight: whole(0),
      blow_stun: whole(0),
      stun_fade: hundredths(0),
      waking_share: hundredths(0),
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      carryingCapacity: g.carrying_capacity,
      armorWeight: g.armor_weight,
      energyCapacity: g.energy_capacity,
      energyRecovery: g.energy_recovery,
      cautiousEnergy: g.cautious_energy,
      standardEnergy: g.standard_energy,
      sprintEnergy: g.sprint_energy,
      throwEnergy: g.throw_energy,
      blowEnergy: g.blow_energy,
      windedShare: g.winded_share,
      exertionExhaustion: g.exertion_exhaustion,
      fightExhaustion: g.fight_exhaustion,
      exhaustionFree: g.exhaustion_free,
      recoveryLoss: g.recovery_loss,
      moraleLoss: g.morale_loss,
      collapseExhaustion: g.collapse_exhaustion,
      shotSuppression: g.shot_suppression,
      suppressionRadius: g.suppression_radius,
      blastSuppression: g.blast_suppression,
      blastReach: g.blast_reach,
      suppressionFade: g.suppression_fade,
      previousShotSuppression: g.previous_shot_suppression,
      previousSuppressionFade: g.previous_suppression_fade,
      suppressionSpread: g.suppression_spread,
      suppressionSlowdown: g.suppression_slowdown,
      duckingStart: g.ducking_start,
      duckingEnd: g.ducking_end,
      fallMorale: g.fall_morale,
      fallMoraleMost: g.fall_morale_most,
      winMorale: g.win_morale,
      winMoraleMost: g.win_morale_most,
      woundMorale: g.wound_morale,
      nerveMorale: g.nerve_morale,
      unnervedTime: g.unnerved_time,
      rallyMorale: g.rally_morale,
      freezingWeight: g.freezing_weight,
      fleeingWeight: g.fleeing_weight,
      firingWildlyWeight: g.firing_wildly_weight,
      blowStun: g.blow_stun,
      stunFade: g.stun_fade,
      wakingShare: g.waking_share,
    })),
  // VIS, Background artwork: the exhaustive properties of a BackgroundArtwork.
  BackgroundArtwork: z
    .strictObject({
      id,
      type: z.literal('BackgroundArtwork'),
      detail_view: z.string().regex(ID_PATTERN),
      image: z.string().min(1),
      opacity_pct: z.int().min(0).max(100),
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      detailView: g.detail_view,
      image: g.image,
      opacityPct: g.opacity_pct,
    })),
  // TSUM, Special events: the exhaustive properties of a SpecialEvent and of each of its points.
  SpecialEvent: z
    .strictObject({
      id,
      type: z.literal('SpecialEvent'),
      trigger: z.enum(['campaign_start', 'tutorial_intro']),
      title: name,
      text: name,
      points: z
        .array(
          // A nested mapping arrives as its entries in authored order; a point's properties are read by name.
          entries(z.unknown())
            .transform((point) => Object.fromEntries(point))
            .pipe(
              z.strictObject({
                heading: name,
                text: name,
                icon: z.enum(SPECIAL_EVENT_POINT_ICONS as [string, ...string[]]),
              }),
            ),
        )
        .min(1)
        .optional(),
    })
    // TSUM, Special events: `points` only for `tutorial_intro`.
    .refine((g) => g.points === undefined || g.trigger === 'tutorial_intro', {
      message: 'points are only for the trigger tutorial_intro',
    })
    .transform((g): SpecialEventGdr => ({
      type: g.type,
      id: g.id,
      trigger: g.trigger,
      title: g.title,
      text: g.text,
      points: (g.points ?? []).map((point) => ({
        heading: point.heading,
        text: point.text,
        icon: point.icon as SpecialEventGdr['points'][number]['icon'],
      })),
    })),
  // TUTOR, TutorialBubble: the exhaustive properties of a TutorialBubble; those that relate it to the Game build are
  // checked across it.
  TutorialBubble: z
    .strictObject({
      id,
      type: z.literal('TutorialBubble'),
      anchor: name,
      title: name,
      text: name,
      article: id.optional(),
      visible_when: condition.optional(),
    })
    .transform((g): TutorialBubbleGdr => ({
      type: g.type,
      id: g.id,
      anchor: g.anchor,
      title: g.title,
      text: g.text,
      article: g.article ?? null,
      visibleWhen: g.visible_when ?? null,
    })),
  // AGENT, NameList: the exhaustive properties of a NameList; AGENT, Agent names checks the names themselves.
  NameList: z
    .strictObject({
      id,
      type: z.literal('NameList'),
      name,
      weight: whole(1),
      male_first_names: z.array(z.string()).min(1),
      female_first_names: z.array(z.string()).min(1),
      male_last_names: z.array(z.string()).min(1),
      female_last_names: z.array(z.string()).min(1).optional(),
    })
    .transform((g) => ({
      type: g.type,
      id: g.id,
      name: g.name,
      weight: g.weight,
      maleFirstNames: g.male_first_names,
      femaleFirstNames: g.female_first_names,
      maleLastNames: g.male_last_names,
      femaleLastNames: g.female_last_names ?? g.male_last_names,
    })),
  // GUI, Ranks: the exhaustive properties of a Rank.
  Rank: z
    .strictObject({
      id,
      type: z.literal('Rank'),
      name,
      abbreviation: name,
      min_base_skill: whole(0),
      mark: z.enum(['chevron', 'bar', 'star']).optional(),
      count: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
    })
    // GUI, Ranks: `count` is present exactly when `mark` is.
    .refine((g) => (g.mark === undefined) === (g.count === undefined))
    .transform((g) => ({
      type: g.type,
      id: g.id,
      name: g.name,
      abbreviation: g.abbreviation,
      minBaseSkill: g.min_base_skill,
      mark: g.mark ?? null,
      count: g.count ?? null,
    })),
} as const;

/** VIS, Background artwork: the Detail views of CSCR, by their names in lowercase words joined by underscores. */
const DETAIL_VIEW_NAMES = [
  'missions',
  'leads',
  'agents',
  'storage',
  'upgrades',
  'turn_report',
  'history',
  'charts',
  'compendium',
];

type TypeName = keyof typeof schemas;

/**
 * TCOMBAT, WeaponHandling and TacticalCombatParameters: a time other than `time_limit` is at most 10,000 Ticks.
 */
function longTimeProblems(owner: string, values: readonly (readonly [string, number])[]): string[] {
  return values
    .filter(([, value]) => value > 10_000)
    .map(([property]) => `${owner}: ${property} must be at most 10000`);
}

/**
 * TCOMBAT, TacticalCombatParameters: each time is a whole number of Ticks and, but for `time_limit`, at most 10,000,
 * a diagonal Step of a Step type lasts at least as long as a straight one, each time of the Standard step is at most
 * that of the Cautious step and at least that of the Sprint step, the angle in which Tiles lie in front of a shooter
 * during the Aim of a Scoped shot is at most that of a Combatant, a Kneeling shooter kicks no more than another, an
 * Unseen attacker strays no further than another, and a Strike chance lies between the least and the greatest.
 */
function tacticalCombatParametersProblems(parameters: TacticalCombatParametersGdr): string[] {
  const owner = 'TacticalCombatParameters';
  const stepTypes = [
    ['cautious_step', parameters.cautiousStep],
    ['standard_step', parameters.standardStep],
    ['sprint_step', parameters.sprintStep],
  ] as const;
  const times: (readonly [string, number])[] = [
    ...stepTypes.flatMap(([property, stepType]): (readonly [string, number])[] => [
      [`${property}.step_time`, stepType.stepTime],
      [`${property}.diagonal_step_time`, stepType.diagonalStepTime],
    ]),
    ['door_opening_time', parameters.doorOpeningTime],
    ['rotation_time', parameters.rotationTime],
    ['kneel_time', parameters.kneelTime],
    ['stand_up_time', parameters.standUpTime],
    ['lean_time', parameters.leanTime],
    ['burst_interval', parameters.burstInterval],
    ['unsteadiness_half_time', parameters.unsteadinessHalfTime],
    ['blow_time', parameters.blowTime],
    ['burn_interval', parameters.burnInterval],
    ['door_burn_time', parameters.doorBurnTime],
  ];
  const problems = longTimeProblems(owner, times);
  for (const [property, stepType] of stepTypes) {
    if (stepType.diagonalStepTime < stepType.stepTime) {
      problems.push(`${owner}: ${property}.diagonal_step_time must be at least ${property}.step_time`);
    }
  }
  const { cautiousStep, standardStep, sprintStep } = parameters;
  for (const [time, cautious, standard, sprint] of [
    ['step_time', cautiousStep.stepTime, standardStep.stepTime, sprintStep.stepTime],
    [
      'diagonal_step_time',
      cautiousStep.diagonalStepTime,
      standardStep.diagonalStepTime,
      sprintStep.diagonalStepTime,
    ],
  ] as const) {
    if (standard > cautious) {
      problems.push(`${owner}: standard_step.${time} must be at most cautious_step.${time}`);
    }
    if (standard < sprint) {
      problems.push(`${owner}: standard_step.${time} must be at least sprint_step.${time}`);
    }
  }
  if (parameters.scopedSightAngle > 6000) {
    problems.push(`${owner}: scoped_sight_angle must be more than 0 and at most 60`);
  }
  if (parameters.kneelingKickFactor > 100) {
    problems.push(`${owner}: kneeling_kick_factor must be from 0 to 1`);
  }
  if (parameters.attributeExponent > 100) {
    problems.push(`${owner}: attribute_exponent must be more than 0 and at most 1`);
  }
  if (parameters.incapacitatedHealthShare >= 100) {
    problems.push(`${owner}: incapacitated_health_share must be at least 0 and less than 1`);
  }
  if (parameters.unseenAttackerSpread > 100) {
    problems.push(`${owner}: unseen_attacker_spread must be more than 0 and at most 1`);
  }
  if (parameters.unspottedSpread > 10_000) {
    problems.push(`${owner}: unspotted_spread must be at most 100`);
  }
  if (parameters.blowDamage > 1000) {
    problems.push(`${owner}: blow_damage must be at most 1000`);
  }
  if (parameters.leastStrikeChance > parameters.strikeChance) {
    problems.push(`${owner}: least_strike_chance must be at most strike_chance`);
  }
  if (parameters.greatestStrikeChance < parameters.strikeChance || parameters.greatestStrikeChance > 100) {
    problems.push(`${owner}: greatest_strike_chance must be from strike_chance to 1`);
  }
  if (parameters.throwScatter > 100) {
    problems.push(`${owner}: throw_scatter must be from 0 to 1`);
  }
  return problems;
}

/**
 * TAI, TacticalAiParameters: each time is a whole number of Ticks, a Combatant reacts no sooner to an opponent on a
 * Tile that does not lie in front of it than to one in front of it, and the share of health at which a Combatant falls
 * back is at most all of it. No value is greater than a Tile score can be worked out with exactly: 100 for a weight or
 * factor, 100,000 Ticks for a time.
 */
function tacticalAiParametersProblems(parameters: TacticalAiParametersGdr): string[] {
  const owner = 'TacticalAiParameters';
  const times: (readonly [string, number])[] = [
    ['reaction_delay', parameters.reactionDelay],
    ['unseen_reaction_delay', parameters.unseenReactionDelay],
    ['rethink_time', parameters.rethinkTime],
    ['decision_interval', parameters.decisionInterval],
    ['reach_time', parameters.reachTime],
    ['bound_reach', parameters.boundReach],
    ['bound_pause', parameters.boundPause],
    ['bound_patience', parameters.boundPatience],
    ['shelter_reach', parameters.shelterReach],
    ['bound_detour', parameters.boundDetour],
    ['flank_reach', parameters.flankReach],
    ['flank_time', parameters.flankTime],
    ['stalled_time', parameters.stalledTime],
    ['flank_look_time', parameters.flankLookTime],
    ['explosive_token_time', parameters.explosiveTokenTime],
    ['plan_patience', parameters.planPatience],
    ['plan_wait_time', parameters.planWaitTime],
    ['search_reach', parameters.searchReach],
    ['search_listen_time', parameters.searchListenTime],
    ['lost_contact_time', parameters.lostContactTime],
    ['blind_fire_time', parameters.blindFireTime],
  ];
  const problems: string[] = [];
  if (parameters.unseenReactionDelay < parameters.reactionDelay) {
    problems.push(`${owner}: unseen_reaction_delay must be at least reaction_delay`);
  }
  if (parameters.fallBackHealthFraction > 100) {
    problems.push(`${owner}: fall_back_health_fraction must be from 0 to 1`);
  }
  if (parameters.bodyOffenceShare > 100) {
    problems.push(`${owner}: body_offence_share must be from 0 to 1`);
  }
  if (parameters.shelterFieldOfFire > 100) {
    problems.push(`${owner}: shelter_field_of_fire must be from 0 to 1`);
  }
  if (parameters.foresightWeight > 100) {
    problems.push(`${owner}: foresight_weight must be from 0 to 1`);
  }
  if (parameters.duckingThreat > 100) {
    problems.push(`${owner}: ducking_threat must be from 0 to 1`);
  }
  if (parameters.unspottedWeight > 100) {
    problems.push(`${owner}: unspotted_weight must be from 0 to 1`);
  }
  if (parameters.approachDistance > 1000 || parameters.foresightDistance > 1000) {
    problems.push(`${owner}: approach_distance and foresight_distance must be at most 1000`);
  }
  if (parameters.expectedBurns > 20) {
    problems.push(`${owner}: expected_burns must be from 0 to 20`);
  }
  if (parameters.flankAngle > 180) {
    problems.push(`${owner}: flank_angle must be from 0 to 180`);
  }
  if (
    parameters.flankHaltDistance > 1000 ||
    parameters.leastExplosiveTokens > 1000 ||
    parameters.combatantsPerExplosiveToken > 1000 ||
    parameters.coverValue > 100_000
  ) {
    problems.push(
      `${owner}: flank_halt_distance, least_explosive_tokens, combatants_per_explosive_token, and cover_value must be at most 1000`,
    );
  }
  if (parameters.mostCandidateTiles > 100_000) {
    problems.push(`${owner}: most_candidate_tiles must be at most 100000`);
  }
  if (parameters.planTeamSize > 20 || parameters.planOpponents > 8) {
    problems.push(`${owner}: plan_team_size must be at most 20 and plan_opponents at most 8`);
  }
  if (parameters.planTeamDistance > 1000 || parameters.planSpacing > 20) {
    problems.push(`${owner}: plan_team_distance must be at most 1000 and plan_spacing at most 20`);
  }
  if (parameters.planPlaces > 50 || parameters.watchedGroundWeight > 10_000) {
    problems.push(`${owner}: plan_places must be at most 50 and watched_ground_weight at most 10000`);
  }
  for (const [property, value] of times) {
    if (value > 100_000) {
      problems.push(`${owner}: ${property} must be at most 100000`);
    }
  }
  for (const [property, value] of [
    ['commitment_margin', parameters.commitmentMargin],
    ['caution', parameters.caution],
    ['wounded_caution', parameters.woundedCaution],
    ['suppressed_caution', parameters.suppressedCaution],
    ['advance_caution', parameters.advanceCaution],
    ['hold_position_caution', parameters.holdPositionCaution],
    ['fall_back_caution', parameters.fallBackCaution],
    ['travel_weight', parameters.travelWeight],
    ['route_exposure_weight', parameters.routeExposureWeight],
    ['pull_weight', parameters.pullWeight],
    ['seen_step_weight', parameters.seenStepWeight],
    ['spacing_penalty', parameters.spacingPenalty],
    ['shelter_bonus', parameters.shelterBonus],
    ['field_of_fire_weight', parameters.fieldOfFireWeight],
    ['friendly_fire_weight', parameters.friendlyFireWeight],
    ['suppression_value', parameters.suppressionValue],
    ['stun_weight', parameters.stunWeight],
    ['plan_caution', parameters.planCaution],
    ['plan_bold_caution', parameters.planBoldCaution],
    ['plan_margin', parameters.planMargin],
  ] as const) {
    if (value > 10_000) {
      problems.push(`${owner}: ${property} must be at most 100`);
    }
  }
  if (
    parameters.holdRadius > 1000 ||
    parameters.fireTeamSize > 1000 ||
    parameters.teamRadius > 1000 ||
    parameters.boundingOverwatchDistance > 1000 ||
    parameters.focusBonus > 10_000
  ) {
    problems.push(
      `${owner}: hold_radius, fire_team_size, team_radius, and bounding_overwatch_distance must be at most 1000 and focus_bonus at most 10000`,
    );
  }
  return problems;
}

/**
 * ATTR, CombatantArchetype and TacticalCombatTeam: each side has at least one of each, no two Combatant archetypes and
 * no two teams of one side have the same name, the Weapon of a Combatant archetype is one that a WeaponHandling names,
 * and a team is made of Combatant archetypes of its side.
 */
function combatantArchetypeProblems(
  archetypes: readonly CombatantArchetypeGdr[],
  teams: readonly TacticalCombatTeamGdr[],
  read: {
    readonly weaponHandlings: readonly WeaponHandlingGdr[];
    readonly armors: ReadonlyMap<string, unknown>;
    readonly explosives: readonly ExplosiveGdr[];
  },
): string[] {
  const problems: string[] = [];
  for (const side of COMBATANT_SIDES) {
    if (!archetypes.some((archetype) => archetype.side === side)) {
      problems.push(`The Game build must supply at least one CombatantArchetype with the side ${side}`);
    }
    if (!teams.some((team) => team.side === side)) {
      problems.push(`The Game build must supply at least one TacticalCombatTeam with the side ${side}`);
    }
  }
  archetypes.forEach((archetype, place) => {
    const owner = `CombatantArchetype ${archetype.id}`;
    if (archetypes.slice(0, place).some((other) => other.name === archetype.name)) {
      problems.push(`${owner}: another CombatantArchetype has the name ${archetype.name}`);
    }
    if (!read.weaponHandlings.some((handling) => handling.weapon === archetype.weapon)) {
      problems.push(`${owner}: no WeaponHandling names the weapon ${archetype.weapon}`);
    }
    if (!read.armors.has(archetype.armor)) {
      problems.push(`${owner}: armor ${archetype.armor} is not an Armor GDR`);
    }
    for (const explosive of Object.keys(archetype.explosives)) {
      if (!read.explosives.some((other) => other.id === explosive)) {
        problems.push(`${owner}: ${explosive} in explosives is not an Explosive GDR`);
      }
    }
  });
  teams.forEach((team, place) => {
    const owner = `TacticalCombatTeam ${team.id}`;
    if (teams.slice(0, place).some((other) => other.side === team.side && other.name === team.name)) {
      problems.push(`${owner}: another TacticalCombatTeam of its side has the name ${team.name}`);
    }
    for (const { archetype: named } of team.combatants) {
      if (archetypes.find((archetype) => archetype.id === named)?.side !== team.side) {
        problems.push(`${owner}: ${named} in combatants is not a CombatantArchetype of its side`);
      }
    }
  });
  return problems;
}

/** A problem for each of `values` that is above `most`, both in hundredths. */
const aboveProblems = (
  owner: string,
  values: readonly (readonly [string, number])[],
  most: number,
): string[] =>
  values
    .filter(([, value]) => value > most)
    .map(([property]) => `${owner}: ${property} must be at most ${most / 100}`);

/** A problem for each of `values`, in their order, that is less than the one before it. */
const orderProblems = (owner: string, values: readonly (readonly [string, number])[]): string[] =>
  values.flatMap(([property, value], place) => {
    const before = values[place - 1];
    return before !== undefined && value < before[1]
      ? [`${owner}: ${property} must be at least ${before[0]}`]
      : [];
  });

/**
 * TDETECT, TacticalDetectionParameters: a faster Step shows and sounds no less than a slower one, and the side and
 * cover hide no less from further off. No number is greater than a Detection chance can be worked out with exactly.
 */
function tacticalDetectionParametersProblems(parameters: TacticalDetectionParametersGdr): string[] {
  const owner = 'TacticalDetectionParameters';
  const detections = [
    ['cautious_detection', parameters.cautiousDetection],
    ['standard_detection', parameters.standardDetection],
    ['sprint_detection', parameters.sprintDetection],
  ] as const;
  const noises = [
    ['cautious_noise', parameters.cautiousNoise],
    ['standard_noise', parameters.standardNoise],
    ['sprint_noise', parameters.sprintNoise],
  ] as const;
  return [
    ...orderProblems(owner, detections),
    ...orderProblems(owner, noises),
    ...orderProblems(owner, [
      ['close_distance_per_perception', parameters.closeDistancePerPerception],
      ['far_distance_per_perception', parameters.farDistancePerPerception],
    ]),
    ...(parameters.farDistance > parameters.closeDistance
      ? []
      : [`${owner}: far_distance must be more than close_distance`]),
    ...aboveProblems(
      owner,
      [
        ['certain_distance', parameters.certainDistance],
        ['distance_fade', parameters.distanceFade],
        ['certain_angle', parameters.certainAngle],
        ['angle_fade', parameters.angleFade],
        ['far_distance', parameters.farDistance],
        ['far_distance_per_perception', parameters.farDistancePerPerception],
      ],
      100_000,
    ),
    ...aboveProblems(owner, detections, 10_000),
    ...aboveProblems(
      owner,
      [
        ...noises,
        ['fire_noise', parameters.fireNoise],
        ['door_noise', parameters.doorNoise],
        ['blow_noise', parameters.blowNoise],
      ],
      100_000,
    ),
    ...(parameters.contactTime > 1_000_000 ? [`${owner}: contact_time must be at most 1000000`] : []),
  ];
}

/**
 * TSTRAIN, TacticalStrainParameters: a faster Step takes no less Energy than a slower one, a share is at most 1, a
 * Combatant ceases to be Ducking below the Suppression at which it starts, and something befalls one that loses its
 * nerve. No number is greater than Strain can be worked out with exactly.
 */
function tacticalStrainParametersProblems(parameters: TacticalStrainParametersGdr): string[] {
  const owner = 'TacticalStrainParameters';
  const problems = [
    ...orderProblems(owner, [
      ['cautious_energy', parameters.cautiousEnergy],
      ['standard_energy', parameters.standardEnergy],
      ['sprint_energy', parameters.sprintEnergy],
    ]),
    ...aboveProblems(
      owner,
      [
        ['winded_share', parameters.windedShare],
        ['recovery_loss', parameters.recoveryLoss],
        ['waking_share', parameters.wakingShare],
      ],
      100,
    ),
    ...aboveProblems(
      owner,
      [
        ['ducking_start', parameters.duckingStart],
        ['nerve_morale', parameters.nerveMorale],
        ['rally_morale', parameters.rallyMorale],
        ['suppression_spread', parameters.suppressionSpread],
        ['suppression_slowdown', parameters.suppressionSlowdown],
        ['blast_reach', parameters.blastReach],
      ],
      10_000,
    ),
    ...aboveProblems(
      owner,
      [
        ['carrying_capacity', parameters.carryingCapacity],
        ['armor_weight', parameters.armorWeight],
        ['energy_capacity', parameters.energyCapacity],
        ['energy_recovery', parameters.energyRecovery],
        ['sprint_energy', parameters.sprintEnergy],
        ['throw_energy', parameters.throwEnergy],
        ['blow_energy', parameters.blowEnergy],
        ['exertion_exhaustion', parameters.exertionExhaustion],
        ['fight_exhaustion', parameters.fightExhaustion],
        ['morale_loss', parameters.moraleLoss],
        ['shot_suppression', parameters.shotSuppression],
        ['suppression_radius', parameters.suppressionRadius],
        ['blast_suppression', parameters.blastSuppression],
        ['suppression_fade', parameters.suppressionFade],
        ['previous_shot_suppression', parameters.previousShotSuppression],
        ['previous_suppression_fade', parameters.previousSuppressionFade],
        ['fall_morale', parameters.fallMorale],
        ['fall_morale_most', parameters.fallMoraleMost],
        ['win_morale', parameters.winMorale],
        ['win_morale_most', parameters.winMoraleMost],
        ['wound_morale', parameters.woundMorale],
        ['stun_fade', parameters.stunFade],
      ],
      1_000_000,
    ),
  ];
  for (const [property, value] of [
    ['exhaustion_free', parameters.exhaustionFree],
    ['freezing_weight', parameters.freezingWeight],
    ['fleeing_weight', parameters.fleeingWeight],
    ['firing_wildly_weight', parameters.firingWildlyWeight],
    ['blow_stun', parameters.blowStun],
    ['collapse_exhaustion', parameters.collapseExhaustion],
  ] as const) {
    if (value > 10_000) {
      problems.push(`${owner}: ${property} must be at most 10000`);
    }
  }
  if (parameters.unnervedTime > 1_000_000) {
    problems.push(`${owner}: unnerved_time must be at most 1000000`);
  }
  if (parameters.duckingEnd >= parameters.duckingStart) {
    problems.push(`${owner}: ducking_end must be less than ducking_start`);
  }
  if (parameters.freezingWeight + parameters.fleeingWeight + parameters.firingWildlyWeight === 0) {
    problems.push(
      `${owner}: at least one of freezing_weight, fleeing_weight, and firing_wildly_weight must be above 0`,
    );
  }
  return problems;
}

/**
 * TCOMBAT, WeaponHandling: each names a Weapon, no two the same one, each time is a whole number of Ticks and at most
 * 10,000, a Spread is at most 90°, the best Spread is at most the one the Weapon starts with, and `pellet_spread` is
 * present exactly when `pellets` is.
 */
function weaponHandlingProblems(
  handlings: readonly WeaponHandlingGdr[],
  weapons: ReadonlyMap<string, unknown>,
): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const handling of handlings) {
    const owner = `WeaponHandling ${handling.id}`;
    if (!weapons.has(handling.weapon)) {
      problems.push(`${owner}: weapon ${handling.weapon} is not a Weapon GDR`);
    }
    if (seen.has(handling.weapon)) {
      problems.push(`${owner}: the Weapon ${handling.weapon} has a Weapon handling already`);
    }
    seen.add(handling.weapon);
    const times: (readonly [string, number])[] = [
      ['raise', handling.raise],
      ['lower', handling.lower],
      ['recover', handling.recover],
      ['aim_half_time', handling.aimHalfTime],
    ];
    problems.push(...longTimeProblems(owner, times));
    if (handling.startSpread > 9000) {
      problems.push(`${owner}: start_spread must be more than 0 and at most 90`);
    }
    if (handling.bestSpread > handling.startSpread) {
      problems.push(`${owner}: best_spread must be at most start_spread`);
    }
    if ((handling.pellets === null) !== (handling.pelletSpread === null)) {
      problems.push(`${owner}: pellet_spread must be present exactly when pellets is`);
    }
    if (handling.pelletSpread !== null && handling.pelletSpread > 9000) {
      problems.push(`${owner}: pellet_spread must be more than 0 and at most 90`);
    }
  }
  return problems;
}

/**
 * NUMBERS, Decimal quantities: a whole number of hundredths written as a GDR authors it, e.g. 150 as `1.50`, so that
 * the schema reads it back; any other value as it is, for the schema to refuse.
 */
const authoredHundredths = (value: unknown): unknown =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? { $decimal: `${Math.floor(value / 100)}.${String(value % 100).padStart(2, '0')}` }
    : value;

/** A nested mapping as a GDR file authors it; a value that is no object as it is, for the schema to refuse. */
const authoredMapping = (
  value: unknown,
  keys: readonly (readonly [string, string, 'whole' | 'hundredths'])[],
): unknown => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return value;
  }
  const given = value as Record<string, unknown>;
  const known = new Set(keys.map(([property]) => property));
  return {
    $entries: [
      ...keys
        .filter(([property]) => property in given)
        .map(([property, key, kind]) => [
          key,
          kind === 'hundredths' ? authoredHundredths(given[property]) : given[property],
        ]),
      // A property it does not name stays, so that the strict schema refuses it.
      ...Object.entries(given).filter(([property]) => !known.has(property)),
    ],
  };
};

/**
 * The properties of a value as a Tactical combat holds it, e.g. `startSpread`, each with the property of its GDR,
 * e.g. `start_spread`, and whether the GDR authors it as a whole number or as a Decimal quantity.
 */
type PropertyTable = readonly (readonly [string, string, 'whole' | 'hundredths' | 'other'])[];

/** The value as its GDR authors it, with a property it does not name kept as it is, so that the schema refuses it. */
function authoredOf(value: Record<string, unknown>, table: PropertyTable): Record<string, unknown> {
  const known = new Set(table.map(([property]) => property));
  const authored: Record<string, unknown> = {};
  for (const [property, key, kind] of table) {
    if (value[property] !== undefined) {
      authored[key] = kind === 'hundredths' ? authoredHundredths(value[property]) : value[property];
    }
  }
  for (const [property, given] of Object.entries(value)) {
    if (!known.has(property)) {
      authored[property] = given;
    }
  }
  return authored;
}

/** The first problem a schema finds with a value, as a reader of it is told. */
const schemaProblem = (owner: string, error: z.ZodError): string => {
  const issue = error.issues[0];
  if (issue === undefined) {
    return `${owner}: not a permitted value`;
  }
  return issue.path.length === 0
    ? `${owner}: ${issue.message}`
    : `${owner}: ${issue.path.join('.')}: ${issue.message}`;
};

const WEAPON_HANDLING_PROPERTIES: PropertyTable = [
  ['weapon', 'weapon', 'other'],
  ['raise', 'raise', 'whole'],
  ['lower', 'lower', 'whole'],
  ['recover', 'recover', 'whole'],
  ['startSpread', 'start_spread', 'hundredths'],
  ['bestSpread', 'best_spread', 'hundredths'],
  ['aimHalfTime', 'aim_half_time', 'whole'],
  ['kick', 'kick', 'hundredths'],
  ['tracking', 'tracking', 'hundredths'],
  ['range', 'range', 'whole'],
  ['shotTypes', 'shot_types', 'other'],
  ['weight', 'weight', 'hundredths'],
  ['pellets', 'pellets', 'whole'],
  ['pelletSpread', 'pellet_spread', 'hundredths'],
];

/**
 * TCOMBAT, Tactical combat in the Session API, `startTacticalCombat`: Weapon handlings given as values with the
 * properties of a WeaponHandling as a Tactical combat holds them, e.g. as `getWeaponHandlings` returns them, each read
 * by the schema the WeaponHandling GDRs of a Game build are read by, and all of them checked by the same rules as
 * those GDRs, against the Weapon GDRs `weapons`; otherwise the first problem. A `pellets` and a `pellet_spread` of
 * null stand for none.
 */
export function weaponHandlingsOfValues(
  values: readonly unknown[],
  weapons: ReadonlyMap<string, unknown>,
): WeaponHandlingGdr[] | { problem: string } {
  const handlings: WeaponHandlingGdr[] = [];
  for (const [place, value] of values.entries()) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return { problem: `Weapon handling ${place + 1}: not a value with the properties of a WeaponHandling` };
    }
    const given = { ...(value as Record<string, unknown>) };
    if (given['pellets'] === null) {
      delete given['pellets'];
    }
    if (given['pelletSpread'] === null) {
      delete given['pelletSpread'];
    }
    if (Array.isArray(given['shotTypes'])) {
      given['shotTypes'] = (given['shotTypes'] as unknown[]).map((shotType) =>
        SHOT_TYPES.includes(shotType as ShotType) ? SHOT_TYPE_KEYS[shotType as ShotType] : shotType,
      );
    }
    const weapon = given['weapon'];
    const handlingId = typeof weapon === 'string' && ID_PATTERN.test(weapon) ? weapon : 'weapon_handling';
    const parsed = schemas.WeaponHandling.safeParse({
      id: handlingId,
      type: 'WeaponHandling',
      ...authoredOf(given, WEAPON_HANDLING_PROPERTIES),
    });
    if (!parsed.success) {
      return { problem: schemaProblem(`WeaponHandling ${handlingId}`, parsed.error) };
    }
    handlings.push(parsed.data);
  }
  const problem = weaponHandlingProblems(handlings, weapons)[0];
  return problem === undefined ? handlings : { problem };
}

const STEP_TYPE_KEYS = [
  ['stepTime', 'step_time', 'whole'],
  ['diagonalStepTime', 'diagonal_step_time', 'whole'],
  ['unsteadiness', 'unsteadiness', 'hundredths'],
] as const;

const SHOT_TYPE_VALUE_KEYS = [
  ['aim', 'aim', 'whole'],
  ['fires', 'fires', 'whole'],
] as const;

const TACTICAL_COMBAT_PARAMETERS_PROPERTIES: PropertyTable = [
  ['doorOpeningTime', 'door_opening_time', 'whole'],
  ['rotationTime', 'rotation_time', 'whole'],
  ['kneelTime', 'kneel_time', 'whole'],
  ['standUpTime', 'stand_up_time', 'whole'],
  ['leanTime', 'lean_time', 'whole'],
  ['burstInterval', 'burst_interval', 'whole'],
  ['scopedSightAngle', 'scoped_sight_angle', 'hundredths'],
  ['sightRange', 'sight_range', 'whole'],
  ['referenceAttribute', 'reference_attribute', 'whole'],
  ['attributeExponent', 'attribute_exponent', 'hundredths'],
  ['incapacitatedHealthShare', 'incapacitated_health_share', 'hundredths'],
  ['kneelingAimFactor', 'kneeling_aim_factor', 'hundredths'],
  ['kneelingKickFactor', 'kneeling_kick_factor', 'hundredths'],
  ['unseenAttackerSpread', 'unseen_attacker_spread', 'hundredths'],
  ['unspottedSpread', 'unspotted_spread', 'hundredths'],
  ['unsteadinessHalfTime', 'unsteadiness_half_time', 'whole'],
  ['blowTime', 'blow_time', 'whole'],
  ['blowDamage', 'blow_damage', 'whole'],
  ['strikeChance', 'strike_chance', 'hundredths'],
  ['leastStrikeChance', 'least_strike_chance', 'hundredths'],
  ['greatestStrikeChance', 'greatest_strike_chance', 'hundredths'],
  ['throwScatter', 'throw_scatter', 'hundredths'],
  ['burnInterval', 'burn_interval', 'whole'],
  ['burnDamage', 'burn_damage', 'whole'],
  ['doorBurnTime', 'door_burn_time', 'whole'],
  ['timeLimit', 'time_limit', 'whole'],
];

/**
 * TCOMBAT, Tactical combat in the Session API, `startTacticalCombat`: TacticalCombatParameters given as a value with
 * all its properties as a Tactical combat holds them, read by the schema the TacticalCombatParameters GDR of a Game
 * build is read by and checked by the same rules; otherwise the first problem.
 */
export function tacticalCombatParametersOfValue(
  value: unknown,
): TacticalCombatParametersGdr | { problem: string } {
  const owner = 'TacticalCombatParameters';
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { problem: `${owner}: not a value with the properties of TacticalCombatParameters` };
  }
  const authored = authoredParameters(value as Record<string, unknown>);
  if ('problem' in authored) {
    return authored;
  }
  const parsed = schemas.TacticalCombatParameters.safeParse({
    id: 'tactical_combat_parameters',
    type: 'TacticalCombatParameters',
    ...authored.properties,
  });
  if (!parsed.success) {
    return { problem: schemaProblem(owner, parsed.error) };
  }
  const parameters = parsed.data as TacticalCombatParametersGdr;
  const problem = tacticalCombatParametersProblems(parameters)[0];
  return problem === undefined ? parameters : { problem };
}

/**
 * TacticalCombatParameters given as a value with its properties as a Tactical combat holds them, as the GDR authors
 * them: by the properties of the GDR, e.g. `burst_interval` and `snap_shot`, and each Decimal quantity as one; a
 * property it does not name stays as it is, so that the schema refuses it.
 */
function authoredParameters(
  given: Readonly<Record<string, unknown>>,
): { readonly properties: Record<string, unknown> } | { problem: string } {
  const owner = 'TacticalCombatParameters';
  const nested: Record<string, unknown> = {};
  for (const [property, key] of [
    ['cautiousStep', 'cautious_step'],
    ['standardStep', 'standard_step'],
    ['sprintStep', 'sprint_step'],
  ] as const) {
    if (given[property] !== undefined) {
      nested[key] = authoredMapping(given[property], STEP_TYPE_KEYS);
    }
  }
  const shotTypes = given['shotTypes'];
  if (typeof shotTypes === 'object' && shotTypes !== null && !Array.isArray(shotTypes)) {
    const extra = Object.keys(shotTypes).find((key) => !SHOT_TYPES.includes(key as ShotType));
    if (extra !== undefined) {
      return { problem: `${owner}: shotTypes.${extra} is no Shot type` };
    }
    for (const shotType of SHOT_TYPES) {
      const values = (shotTypes as Record<string, unknown>)[shotType];
      if (values !== undefined) {
        nested[SHOT_TYPE_KEYS[shotType]] = authoredMapping(values, SHOT_TYPE_VALUE_KEYS);
      }
    }
  } else if (shotTypes !== undefined) {
    return { problem: `${owner}: shotTypes must hold the values of each Shot type` };
  }
  const flat = Object.fromEntries(
    Object.entries(given).filter(
      ([property]) => !['cautiousStep', 'standardStep', 'sprintStep', 'shotTypes'].includes(property),
    ),
  );
  return { properties: { ...nested, ...authoredOf(flat, TACTICAL_COMBAT_PARAMETERS_PROPERTIES) } };
}

/** A value of an authored GDR as a line of its YAML file writes it, e.g. `5.4`, `[hip_shot, snap_shot]`, or `{ aim: 1 }`. */
function yamlValueText(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(yamlValueText).join(', ')}]`;
  }
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    if (typeof record['$decimal'] === 'string') {
      // A Decimal quantity as authored: without the zeros that end its decimals, e.g. 5.40 as 5.4 and 1.00 as 1.
      return record['$decimal'].replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
    }
    const entries: readonly (readonly [string, unknown])[] = Array.isArray(record['$entries'])
      ? (record['$entries'] as [string, unknown][])
      : Object.entries(record);
    return `{ ${entries.map(([key, item]) => `${key}: ${yamlValueText(item)}`).join(', ')} }`;
  }
  return String(value);
}

/** The text of a GDR file of authored GDRs, one after another, each property on a line of its own. */
function gdrFileText(gdrs: readonly Readonly<Record<string, unknown>>[]): string {
  return gdrs
    .map((gdr) =>
      Object.entries(gdr)
        .filter(([, value]) => value !== undefined && value !== null)
        .map(([key, value]) => `${key}: ${yamlValueText(value)}`)
        .join('\n'),
    )
    .join('\n---\n');
}

/** The authored GDRs of the GDR file at `path` of `files`, in their order; none where it has no such file. */
const authoredGdrsOf = (files: readonly RawGdrFile[], path: string): readonly Record<string, unknown>[] =>
  (files.find((file) => file.path === path)?.gdrs ?? []).filter(
    (gdr): gdr is Record<string, unknown> => typeof gdr === 'object' && gdr !== null,
  );

/** SSIM, Values, Copy as GDR text: the GDR files that hold the Shooting values, by their paths under `content/`. */
export const SHOOTING_VALUES_FILES = {
  weaponHandlings: 'tactical-combat/weapon_handlings.yaml',
  tacticalCombatParameters: 'tactical-combat/tactical_combat_parameters.yaml',
} as const;

/**
 * SSIM, Values, Copy as GDR text: the text of the GDR files of the Weapon handlings and of the TacticalCombatParameters
 * of `files`, as authored, with the values `handlings` and `parameters` in place of theirs, each given as a Tactical
 * combat holds it, e.g. as `getWeaponHandlings` and `getTacticalCombatParameters` return them. Each GDR keeps its
 * identifier and the order of its properties; a Weapon handling of a Weapon that `handlings` does not name stays as it
 * is, and a property that is none, e.g. `pellets` of null, is left out. The text holds no comment of the files.
 */
export function shootingValuesGdrFiles(
  handlings: readonly Readonly<Record<string, unknown>>[],
  parameters: Readonly<Record<string, unknown>>,
  files: readonly RawGdrFile[],
): readonly { readonly path: string; readonly text: string }[] {
  const handlingGdrs = authoredGdrsOf(files, SHOOTING_VALUES_FILES.weaponHandlings).map((gdr) => {
    const handling = handlings.find((item) => item['weapon'] === gdr['weapon']);
    if (handling === undefined) {
      return gdr;
    }
    const given: Record<string, unknown> = { ...handling };
    if (Array.isArray(given['shotTypes'])) {
      given['shotTypes'] = (given['shotTypes'] as unknown[]).map((shotType) =>
        SHOT_TYPES.includes(shotType as ShotType) ? SHOT_TYPE_KEYS[shotType as ShotType] : shotType,
      );
    }
    const authored = authoredOf(given, WEAPON_HANDLING_PROPERTIES);
    for (const [property, key] of [
      ['pellets', 'pellets'],
      ['pelletSpread', 'pellet_spread'],
    ] as const) {
      if (given[property] === null) {
        authored[key] = null;
      }
    }
    return { ...gdr, ...authored };
  });
  const authoredParametersOf = authoredParameters(parameters);
  const parameterGdrs = authoredGdrsOf(files, SHOOTING_VALUES_FILES.tacticalCombatParameters).map((gdr) =>
    'problem' in authoredParametersOf ? gdr : { ...gdr, ...authoredParametersOf.properties },
  );
  return [
    { path: SHOOTING_VALUES_FILES.weaponHandlings, text: gdrFileText(handlingGdrs) },
    { path: SHOOTING_VALUES_FILES.tacticalCombatParameters, text: gdrFileText(parameterGdrs) },
  ];
}

/**
 * TAI, TacticalAiParameters: each property as a Tactical combat holds it and as its GDR authors it, and whether it is
 * a whole number or a Decimal quantity held in hundredths.
 */
const TACTICAL_AI_PARAMETERS_PROPERTIES: PropertyTable = (
  [
    ['reaction_delay', 'whole'],
    ['unseen_reaction_delay', 'whole'],
    ['rethink_time', 'whole'],
    ['decision_interval', 'whole'],
    ['reach_time', 'whole'],
    ['most_candidate_tiles', 'whole'],
    ['fire_team_size', 'whole'],
    ['team_radius', 'whole'],
    ['hold_radius', 'whole'],
    ['bounding_overwatch_distance', 'whole'],
    ['bound_reach', 'whole'],
    ['bound_pause', 'whole'],
    ['bound_harm_share', 'hundredths'],
    ['bound_patience', 'whole'],
    ['firing_position_offence', 'hundredths'],
    ['commitment_margin', 'hundredths'],
    ['fall_back_health_fraction', 'hundredths'],
    ['caution', 'hundredths'],
    ['wounded_caution', 'hundredths'],
    ['suppressed_caution', 'hundredths'],
    ['advance_caution', 'hundredths'],
    ['hold_position_caution', 'hundredths'],
    ['fall_back_caution', 'hundredths'],
    ['travel_weight', 'hundredths'],
    ['route_exposure_weight', 'hundredths'],
    ['pull_weight', 'hundredths'],
    ['seen_step_weight', 'hundredths'],
    ['spacing_penalty', 'hundredths'],
    ['spacing_distance', 'whole'],
    ['shelter_bonus', 'hundredths'],
    ['shelter_reach', 'whole'],
    ['shelter_field_of_fire', 'hundredths'],
    ['approach_distance', 'whole'],
    ['field_of_fire_weight', 'hundredths'],
    ['foresight_distance', 'whole'],
    ['foresight_weight', 'hundredths'],
    ['ducking_threat', 'hundredths'],
    ['unspotted_weight', 'hundredths'],
    ['suppression_value', 'hundredths'],
    ['stun_weight', 'hundredths'],
    ['bound_detour', 'whole'],
    ['focus_bonus', 'whole'],
    ['friendly_fire_weight', 'hundredths'],
    ['cautious_reach', 'whole'],
    ['body_offence_share', 'hundredths'],
    ['expected_burns', 'whole'],
    ['flank_angle', 'whole'],
    ['flank_reach', 'whole'],
    ['flank_time', 'whole'],
    ['stalled_time', 'whole'],
    ['stalled_offence', 'hundredths'],
    ['flank_halt_distance', 'whole'],
    ['flank_look_time', 'whole'],
    ['least_explosive_tokens', 'whole'],
    ['combatants_per_explosive_token', 'whole'],
    ['explosive_token_time', 'whole'],
    ['cover_value', 'hundredths'],
    ['plan_team_size', 'whole'],
    ['plan_team_distance', 'whole'],
    ['plan_spacing', 'whole'],
    ['plan_opponents', 'whole'],
    ['plan_places', 'whole'],
    ['plan_caution', 'hundredths'],
    ['plan_bold_caution', 'hundredths'],
    ['plan_patience', 'whole'],
    ['plan_margin', 'hundredths'],
    ['plan_wait_time', 'whole'],
    ['watched_ground_weight', 'whole'],
    ['search_reach', 'whole'],
    ['search_listen_time', 'whole'],
    ['lost_contact_time', 'whole'],
    ['blind_fire_time', 'whole'],
  ] as const
).map(
  ([key, kind]) =>
    [key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase()), key, kind] as const,
);

/**
 * TAI, TacticalAiParameters: each property in the order of its table: its name as a Tactical combat holds it, its
 * authored name, and whether it is authored as a whole number or as a number held in hundredths.
 */
export const TACTICAL_AI_PARAMETER_KEYS: readonly (readonly [string, string, 'whole' | 'hundredths'])[] =
  TACTICAL_AI_PARAMETERS_PROPERTIES.map(
    ([property, key, kind]) => [property, key, kind as 'whole' | 'hundredths'] as const,
  );

/**
 * TAI, Tactical AI in the Session API: TacticalAiParameters given as a value with all its properties as a Tactical
 * combat holds them, read by the schema the TacticalAiParameters GDR of a Game build is read by and checked by the same
 * rules; otherwise the first problem.
 */
export function tacticalAiParametersOfValue(value: unknown): TacticalAiParametersGdr | { problem: string } {
  const owner = 'TacticalAiParameters';
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { problem: `${owner}: not a value with the properties of TacticalAiParameters` };
  }
  const parsed = schemas.TacticalAiParameters.safeParse({
    id: 'tactical_ai_parameters',
    type: 'TacticalAiParameters',
    ...authoredOf(value as Record<string, unknown>, TACTICAL_AI_PARAMETERS_PROPERTIES),
  });
  if (!parsed.success) {
    return { problem: schemaProblem(owner, parsed.error) };
  }
  const parameters = parsed.data as TacticalAiParametersGdr;
  const problem = tacticalAiParametersProblems(parameters)[0];
  return problem === undefined ? parameters : { problem };
}

/** The text of the GDR file at `path` of `files`, as authored, with the values `parameters` in place of its own. */
const parametersGdrFile = (
  parameters: Readonly<Record<string, unknown>>,
  files: readonly RawGdrFile[],
  path: string,
  table: PropertyTable,
): { readonly path: string; readonly text: string } => {
  const authored = authoredOf({ ...parameters }, table);
  return { path, text: gdrFileText(authoredGdrsOf(files, path).map((gdr) => ({ ...gdr, ...authored }))) };
};

/** TSIM, AI values, Copy as GDR text: the GDR file that holds the TacticalAiParameters, by its path under `content/`. */
export const TACTICAL_AI_PARAMETERS_FILE = 'tactical-ai/tactical_ai_parameters.yaml';

/**
 * TSIM, AI values, Copy as GDR text: the text of the GDR file of the TacticalAiParameters of `files`, as authored, with
 * the values `parameters` in place of its own, given as a Tactical combat holds them. The text holds no comment of the
 * file.
 */
export function tacticalAiParametersGdrFile(
  parameters: Readonly<Record<string, unknown>>,
  files: readonly RawGdrFile[],
): { readonly path: string; readonly text: string } {
  return parametersGdrFile(parameters, files, TACTICAL_AI_PARAMETERS_FILE, TACTICAL_AI_PARAMETERS_PROPERTIES);
}

/** TDETECT, TacticalDetectionParameters: each property, authored and as a Tactical combat holds it. */
const TACTICAL_DETECTION_PARAMETERS_PROPERTIES: PropertyTable = [
  ['certainDistance', 'certain_distance', 'hundredths'],
  ['distanceFade', 'distance_fade', 'hundredths'],
  ['certainAngle', 'certain_angle', 'hundredths'],
  ['angleFade', 'angle_fade', 'hundredths'],
  ['cautiousDetection', 'cautious_detection', 'hundredths'],
  ['standardDetection', 'standard_detection', 'hundredths'],
  ['sprintDetection', 'sprint_detection', 'hundredths'],
  ['closeDistance', 'close_distance', 'hundredths'],
  ['farDistance', 'far_distance', 'hundredths'],
  ['closeDistancePerPerception', 'close_distance_per_perception', 'hundredths'],
  ['farDistancePerPerception', 'far_distance_per_perception', 'hundredths'],
  ['fireNoise', 'fire_noise', 'hundredths'],
  ['sprintNoise', 'sprint_noise', 'hundredths'],
  ['standardNoise', 'standard_noise', 'hundredths'],
  ['cautiousNoise', 'cautious_noise', 'hundredths'],
  ['doorNoise', 'door_noise', 'hundredths'],
  ['blowNoise', 'blow_noise', 'hundredths'],
  ['contactTime', 'contact_time', 'whole'],
];

/** TSTRAIN, TacticalStrainParameters: each property, authored and as a Tactical combat holds it. */
const TACTICAL_STRAIN_PARAMETERS_PROPERTIES: PropertyTable = [
  ['carryingCapacity', 'carrying_capacity', 'hundredths'],
  ['armorWeight', 'armor_weight', 'hundredths'],
  ['energyCapacity', 'energy_capacity', 'hundredths'],
  ['energyRecovery', 'energy_recovery', 'hundredths'],
  ['cautiousEnergy', 'cautious_energy', 'hundredths'],
  ['standardEnergy', 'standard_energy', 'hundredths'],
  ['sprintEnergy', 'sprint_energy', 'hundredths'],
  ['throwEnergy', 'throw_energy', 'hundredths'],
  ['blowEnergy', 'blow_energy', 'hundredths'],
  ['windedShare', 'winded_share', 'hundredths'],
  ['exertionExhaustion', 'exertion_exhaustion', 'hundredths'],
  ['fightExhaustion', 'fight_exhaustion', 'hundredths'],
  ['exhaustionFree', 'exhaustion_free', 'whole'],
  ['recoveryLoss', 'recovery_loss', 'hundredths'],
  ['moraleLoss', 'morale_loss', 'hundredths'],
  ['collapseExhaustion', 'collapse_exhaustion', 'whole'],
  ['shotSuppression', 'shot_suppression', 'hundredths'],
  ['suppressionRadius', 'suppression_radius', 'hundredths'],
  ['blastSuppression', 'blast_suppression', 'hundredths'],
  ['blastReach', 'blast_reach', 'hundredths'],
  ['suppressionFade', 'suppression_fade', 'hundredths'],
  ['previousShotSuppression', 'previous_shot_suppression', 'hundredths'],
  ['previousSuppressionFade', 'previous_suppression_fade', 'hundredths'],
  ['suppressionSpread', 'suppression_spread', 'hundredths'],
  ['suppressionSlowdown', 'suppression_slowdown', 'hundredths'],
  ['duckingStart', 'ducking_start', 'hundredths'],
  ['duckingEnd', 'ducking_end', 'hundredths'],
  ['fallMorale', 'fall_morale', 'hundredths'],
  ['fallMoraleMost', 'fall_morale_most', 'hundredths'],
  ['winMorale', 'win_morale', 'hundredths'],
  ['winMoraleMost', 'win_morale_most', 'hundredths'],
  ['woundMorale', 'wound_morale', 'hundredths'],
  ['nerveMorale', 'nerve_morale', 'hundredths'],
  ['unnervedTime', 'unnerved_time', 'whole'],
  ['rallyMorale', 'rally_morale', 'hundredths'],
  ['freezingWeight', 'freezing_weight', 'whole'],
  ['fleeingWeight', 'fleeing_weight', 'whole'],
  ['firingWildlyWeight', 'firing_wildly_weight', 'whole'],
  ['blowStun', 'blow_stun', 'whole'],
  ['stunFade', 'stun_fade', 'hundredths'],
  ['wakingShare', 'waking_share', 'hundredths'],
];

/** TACTICAL_AI_PARAMETER_KEYS, for the TacticalDetectionParameters and for the TacticalStrainParameters. */
export const TACTICAL_DETECTION_PARAMETER_KEYS =
  TACTICAL_DETECTION_PARAMETERS_PROPERTIES as typeof TACTICAL_AI_PARAMETER_KEYS;
export const TACTICAL_STRAIN_PARAMETER_KEYS =
  TACTICAL_STRAIN_PARAMETERS_PROPERTIES as typeof TACTICAL_AI_PARAMETER_KEYS;

/**
 * TDETECT, Tactical Detection in the Session API: TacticalDetectionParameters given as a value with all its properties
 * as a Tactical combat holds them, read and checked as the GDR of a Game build is; otherwise the first problem.
 */
export function tacticalDetectionParametersOfValue(
  value: unknown,
): TacticalDetectionParametersGdr | { problem: string } {
  const owner = 'TacticalDetectionParameters';
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { problem: `${owner}: not a value with the properties of ${owner}` };
  }
  const parsed = schemas.TacticalDetectionParameters.safeParse({
    id: 'tactical_detection_parameters',
    type: owner,
    ...authoredOf(value as Record<string, unknown>, TACTICAL_DETECTION_PARAMETERS_PROPERTIES),
  });
  if (!parsed.success) {
    return { problem: schemaProblem(owner, parsed.error) };
  }
  const problem = tacticalDetectionParametersProblems(parsed.data)[0];
  return problem === undefined ? parsed.data : { problem };
}

/** TSTRAIN, Tactical Strain in the Session API: the same of TacticalStrainParameters. */
export function tacticalStrainParametersOfValue(
  value: unknown,
): TacticalStrainParametersGdr | { problem: string } {
  const owner = 'TacticalStrainParameters';
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { problem: `${owner}: not a value with the properties of ${owner}` };
  }
  const parsed = schemas.TacticalStrainParameters.safeParse({
    id: 'tactical_strain_parameters',
    type: owner,
    ...authoredOf(value as Record<string, unknown>, TACTICAL_STRAIN_PARAMETERS_PROPERTIES),
  });
  if (!parsed.success) {
    return { problem: schemaProblem(owner, parsed.error) };
  }
  const problem = tacticalStrainParametersProblems(parsed.data)[0];
  return problem === undefined ? parsed.data : { problem };
}

/** The GDR files that hold the TacticalDetectionParameters and the TacticalStrainParameters, by their paths. */
export const TACTICAL_DETECTION_PARAMETERS_FILE = 'tactical-detection/tactical_detection_parameters.yaml';
export const TACTICAL_STRAIN_PARAMETERS_FILE = 'tactical-strain/tactical_strain_parameters.yaml';

/** tacticalAiParametersGdrFile, for the TacticalDetectionParameters. */
export const tacticalDetectionParametersGdrFile = (
  parameters: Readonly<Record<string, unknown>>,
  files: readonly RawGdrFile[],
): { readonly path: string; readonly text: string } =>
  parametersGdrFile(
    parameters,
    files,
    TACTICAL_DETECTION_PARAMETERS_FILE,
    TACTICAL_DETECTION_PARAMETERS_PROPERTIES,
  );

/** tacticalAiParametersGdrFile, for the TacticalStrainParameters. */
export const tacticalStrainParametersGdrFile = (
  parameters: Readonly<Record<string, unknown>>,
  files: readonly RawGdrFile[],
): { readonly path: string; readonly text: string } =>
  parametersGdrFile(
    parameters,
    files,
    TACTICAL_STRAIN_PARAMETERS_FILE,
    TACTICAL_STRAIN_PARAMETERS_PROPERTIES,
  );

/** The GDR file that holds the Combatant archetypes, by its path under `content/`. */
export const COMBATANT_ARCHETYPES_FILE = 'attributes/combatant_archetypes.yaml';

/** ATTR, CombatantArchetype: the property of each Attribute, as a Combatant holds it and as its GDR authors it. */
export const ATTRIBUTE_KEYS: readonly (readonly [Attribute, string])[] = ATTRIBUTES.map((attribute) => [
  attribute,
  attribute.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`),
]);

/**
 * CSIM2, Combatant archetypes, Copy as GDR text: the text of the GDR file of the Combatant archetypes of `files`, as
 * authored, with the Attributes and the `terror` of `archetypes` in place of theirs, each found by its identifier. A
 * `terror` of 0 is left out, as a GDR that holds none leaves it out. The text holds no comment of the file.
 */
export function combatantArchetypesGdrFile(
  archetypes: readonly Pick<CombatantArchetypeGdr, 'id' | 'attributes' | 'terror'>[],
  files: readonly RawGdrFile[],
): { readonly path: string; readonly text: string } {
  const gdrs = authoredGdrsOf(files, COMBATANT_ARCHETYPES_FILE).map((gdr) => {
    const given = archetypes.find((archetype) => archetype.id === gdr['id']);
    if (given === undefined) {
      return gdr;
    }
    const { weapon, armor, explosives, ...rest } = gdr;
    return {
      ...rest,
      ...Object.fromEntries(ATTRIBUTE_KEYS.map(([attribute, key]) => [key, given.attributes[attribute]])),
      terror: given.terror === 0 ? null : given.terror,
      weapon,
      armor,
      explosives,
    };
  });
  return { path: COMBATANT_ARCHETYPES_FILE, text: gdrFileText(gdrs) };
}

/** TCOMBAT, Glossary, Voxel: a Tile is this many Voxels long and wide. */
const TILE_VOXELS = 15;

/** TCOMBAT, PieceKind: no part reaches higher than this many Voxels. */
const PIECE_HEIGHT_MAX = 120;

/** TCOMBAT, PieceKind: a part of a kind of Tile object lies at most this many Voxels outside its Tiles. */
const PIECE_OVERHANG_MAX = 30;

/** MAPGEN, Parcel kinds: the identifier of the Wall, of which the Map generator builds every Building. */
export const MAP_GENERATOR_WALL = 'wall';

/** MAPGEN, Parcel kinds and Finishing: the identifier of the Doorway, which the Map generator puts in a Wall. */
export const MAP_GENERATOR_DOORWAY = 'doorway';

/**
 * TCOMBAT, PieceKind and PieceMaterial: the rules that relate the values of a PieceKind, and its references. A kind of
 * Edge piece has a `movement` and no `size`, and a kind of Tile object neither a `movement` nor an `opens_as`.
 * `opens_as` names a kind of Edge piece without `opens_as`. Each part has `from` with the lesser number along each of
 * the three, lies within the frame of its kind, reaches no higher than 120 Voxels, has an `axis` exactly when it is a
 * `cylinder`, a `taper` only as a `box` or a `cylinder` whose `axis` is `y`, and names a PieceMaterial. Each variant
 * has an `id` no other of its kind has, and puts only a PieceMaterial with the same `stops_shots` in place of a
 * PieceMaterial of the parts. A part, and so a variant, names only a PieceMaterial that covers `piece`, and a
 * PieceMaterial that covers `ground` or `roof` stops no shot.
 */
function pieceProblems(kinds: readonly PieceKindGdr[], materials: readonly PieceMaterialGdr[]): string[] {
  const problems: string[] = [];
  const materialOf = new Map(materials.map((material) => [material.id, material]));
  const kindOf = new Map(kinds.map((kind) => [kind.id, kind]));
  for (const material of materials) {
    if (material.covers !== 'piece' && material.stopsShots) {
      problems.push(
        `PieceMaterial ${material.id}: stops_shots must be false where it covers ${material.covers}`,
      );
    }
  }
  for (const kind of kinds) {
    const owner = `PieceKind ${kind.id}`;
    const onEdge = kind.standsOn === 'edge';
    if (onEdge && kind.size !== null) {
      problems.push(`${owner}: only a kind of Tile object has a size`);
    }
    if (onEdge !== (kind.movement !== null)) {
      problems.push(`${owner}: movement must be present exactly for a kind of Edge piece`);
    }
    if (kind.opensAs !== null) {
      const opened = kindOf.get(kind.opensAs);
      if (!onEdge) {
        problems.push(`${owner}: only a kind of Edge piece has opens_as`);
      } else if (opened === undefined || opened.standsOn !== 'edge' || opened.opensAs !== null) {
        problems.push(`${owner}: opens_as ${kind.opensAs} is not a kind of Edge piece without opens_as`);
      }
    }
    // The frame of the kind: along `l` and along `w`, how far a part may lie.
    const [width, depth] = kind.size ?? [1, 1];
    const [minL, maxL, minW, maxW] = onEdge
      ? [-1, TILE_VOXELS + 1, -1, 1]
      : [
          -PIECE_OVERHANG_MAX,
          TILE_VOXELS * width + PIECE_OVERHANG_MAX,
          -PIECE_OVERHANG_MAX,
          TILE_VOXELS * depth + PIECE_OVERHANG_MAX,
        ];
    kind.parts.forEach((part, index) => {
      const where = `${owner}: part ${index + 1}`;
      const [fromL, fromY, fromW] = part.from;
      const [toL, toY, toW] = part.to;
      if (!(fromL < toL && fromY < toY && fromW < toW)) {
        problems.push(`${where} must have from with the lesser number along each of l, y, and w`);
      }
      if (fromL < minL || toL > maxL || fromW < minW || toW > maxW) {
        problems.push(
          `${where} must lie within ${minL} to ${maxL} along l and within ${minW} to ${maxW} along w`,
        );
      }
      if (fromY < 0 || toY > PIECE_HEIGHT_MAX) {
        problems.push(`${where} must lie from the ground up to at most ${PIECE_HEIGHT_MAX} Voxels`);
      }
      if ((part.shape === 'cylinder') !== (part.axis !== null)) {
        problems.push(`${where}: axis must be present exactly for a cylinder`);
      }
      if (part.taper !== null) {
        if (!(part.shape === 'box' || (part.shape === 'cylinder' && part.axis === 'y'))) {
          problems.push(`${where}: only a box, or a cylinder whose axis is y, has a taper`);
        }
        if (part.taper.some((share) => share < 0 || share > 1)) {
          problems.push(`${where}: each number of taper must be from 0 to 1`);
        }
      }
      const material = materialOf.get(part.material);
      if (material === undefined) {
        problems.push(`${where}: material ${part.material} is not a PieceMaterial`);
      } else if (material.covers !== 'piece') {
        problems.push(`${where}: material ${part.material} covers ${material.covers}, not piece`);
      }
    });
    const ofParts = new Set(kind.parts.map((part) => part.material));
    const variantIds = new Set<string>();
    for (const variant of kind.variants) {
      const where = `${owner}: variant ${variant.id}`;
      if (variantIds.has(variant.id)) {
        problems.push(`${where}: another variant of the kind has that id`);
      }
      variantIds.add(variant.id);
      const replaced = new Set<string>();
      for (const [from, to] of variant.materials) {
        if (!ofParts.has(from)) {
          problems.push(`${where}: ${from} is no PieceMaterial of the parts`);
        }
        if (replaced.has(from)) {
          problems.push(`${where}: ${from} is named more than once`);
        }
        replaced.add(from);
        const one = materialOf.get(from);
        const other = materialOf.get(to);
        if (other === undefined) {
          problems.push(`${where}: ${to} is not a PieceMaterial`);
        } else if (other.covers !== 'piece') {
          problems.push(`${where}: ${to} covers ${other.covers}, not piece`);
        } else if (one !== undefined && one.stopsShots !== other.stopsShots) {
          problems.push(`${where}: ${to} must have the stops_shots of ${from}, whose place it takes`);
        }
      }
    }
  }
  return problems;
}

/**
 * MAPGEN, Biomes: the references of a Biome. A `ground` entry names a PieceMaterial that covers `ground`, and each Site
 * that has ground has one; a `roofs` entry names one that covers `roof`. A `walls` or `inner_walls` entry names a
 * variant of the Wall or `standard`. A `pieces` entry names a PieceKind and, where it gives one, a variant of it: a
 * kind of Tile object for a Site of Tile objects, a Door for the Entrance, a kind of Edge piece whose `movement` is
 * `open` for the Gate, and a kind of Edge piece for any other Site of Edge pieces. `fill` names each Site at most once.
 * The Map generator builds with the Wall and the Doorway, so a Game build with a Biome has both.
 */
function biomeProblems(
  biomes: readonly BiomeGdr[],
  kinds: readonly PieceKindGdr[],
  materials: readonly PieceMaterialGdr[],
): string[] {
  const problems: string[] = [];
  const materialOf = new Map(materials.map((material) => [material.id, material]));
  const kindOf = new Map(kinds.map((kind) => [kind.id, kind]));
  const wall = kindOf.get(MAP_GENERATOR_WALL);
  const first = biomes[0];
  if (first !== undefined) {
    for (const needed of [MAP_GENERATOR_WALL, MAP_GENERATOR_DOORWAY]) {
      if (kindOf.get(needed)?.standsOn !== 'edge') {
        problems.push(`Biome ${first.id}: the Map generator needs the kind of Edge piece ${needed}`);
      }
    }
  }
  for (const biome of biomes) {
    const owner = `Biome ${biome.id}`;
    for (const site of GROUND_SITES) {
      if (!biome.ground.some((entry) => entry.site === site)) {
        problems.push(`${owner}: ground must have an entry for the Site ${site}`);
      }
    }
    for (const entry of biome.ground) {
      const covers = materialOf.get(entry.material)?.covers;
      if (covers !== 'ground') {
        problems.push(`${owner}: ground ${entry.material} is not a PieceMaterial that covers ground`);
      }
    }
    for (const entry of biome.roofs) {
      const covers = materialOf.get(entry.material)?.covers;
      if (covers !== 'roof') {
        problems.push(`${owner}: roofs ${entry.material} is not a PieceMaterial that covers roof`);
      }
    }
    for (const [property, list] of [
      ['walls', biome.walls],
      ['inner_walls', biome.innerWalls],
    ] as const) {
      for (const entry of list) {
        if (
          entry.variant !== null &&
          !(wall?.variants ?? []).some((variant) => variant.id === entry.variant)
        ) {
          problems.push(`${owner}: ${property} ${entry.variant} is not a variant of the Wall`);
        }
      }
    }
    for (const entry of biome.pieces) {
      const where = `${owner}: pieces ${entry.site} ${entry.kind}`;
      const kind = kindOf.get(entry.kind);
      if (kind === undefined) {
        problems.push(`${where} is not a PieceKind`);
        continue;
      }
      if (entry.variant !== null && !kind.variants.some((variant) => variant.id === entry.variant)) {
        problems.push(`${where}: ${entry.variant} is not a variant of the kind`);
      }
      const ofTileObjects = (TILE_OBJECT_SITES as readonly string[]).includes(entry.site);
      if (ofTileObjects && kind.standsOn !== 'tiles') {
        problems.push(`${where} must be a kind of Tile object`);
      } else if (!ofTileObjects && kind.standsOn !== 'edge') {
        problems.push(`${where} must be a kind of Edge piece`);
      } else if (entry.site === 'entrance' && kind.opensAs === null) {
        problems.push(`${where} must be a Door, a kind that has opens_as`);
      } else if (entry.site === 'gate' && kind.movement !== 'open') {
        problems.push(`${where} must be a kind of Edge piece whose movement is open`);
      }
    }
    const filled = new Set<string>();
    for (const entry of biome.fill) {
      if (filled.has(entry.site)) {
        problems.push(`${owner}: fill names the Site ${entry.site} more than once`);
      }
      filled.add(entry.site);
    }
  }
  return problems;
}

/** TCOMBAT, Explosive: the greatest radius of an Explosive, in hundredths of a Tile. */
const EXPLOSIVE_RADIUS_MAX = 2000;

/**
 * TCOMBAT, Explosive: each time is a whole number of Ticks and at most 10,000, each radius is at most 20 Tiles,
 * `range` and `flight_time` are present exactly when `delivery` is not `set`, and `burn_time` is present exactly when
 * `burn_radius` is.
 */
function explosiveProblems(explosives: readonly ExplosiveGdr[]): string[] {
  const problems: string[] = [];
  for (const explosive of explosives) {
    const owner = `Explosive ${explosive.id}`;
    const times: (readonly [string, number])[] = [
      ['release_time', explosive.releaseTime],
      ['flight_time', explosive.flightTime ?? 0],
      ['fuse', explosive.fuse],
      ['burn_time', explosive.burnTime ?? 0],
    ];
    problems.push(...longTimeProblems(owner, times));
    const sent = explosive.delivery !== 'set';
    if ((explosive.range !== null) !== sent) {
      problems.push(`${owner}: range must be present exactly when delivery is not set`);
    }
    if ((explosive.flightTime !== null) !== sent) {
      problems.push(`${owner}: flight_time must be present exactly when delivery is not set`);
    }
    if (explosive.breachRadius > EXPLOSIVE_RADIUS_MAX) {
      problems.push(`${owner}: breach_radius must be from 0 to 20`);
    }
    if (explosive.blastRadius > EXPLOSIVE_RADIUS_MAX) {
      problems.push(`${owner}: blast_radius must be more than 0 and at most 20`);
    }
    if (explosive.burnRadius !== null && explosive.burnRadius > EXPLOSIVE_RADIUS_MAX) {
      problems.push(`${owner}: burn_radius must be more than 0 and at most 20`);
    }
    if ((explosive.burnTime === null) !== (explosive.burnRadius === null)) {
      problems.push(`${owner}: burn_time must be present exactly when burn_radius is`);
    }
  }
  return problems;
}

/** COMBAT, CombatParameters: the rules that relate the values of CombatParameters. */
function combatParametersProblems(combatParameters: CombatParametersGdr): string[] {
  const problems: string[] = [];
  if (combatParameters.weaponDamageRange.lt(0) || combatParameters.weaponDamageRange.gt(1)) {
    problems.push('CombatParameters: weapon_damage_range must be from 0 to 1');
  }
  if (
    combatParameters.retreatBelowAgentRatingFraction.lt(0) ||
    combatParameters.retreatAtEnemyToAgentRating.lt(0)
  ) {
    problems.push('CombatParameters: the retreat thresholds must be at least 0');
  }
  // COMBAT, CombatParameters: each rating base a whole number of at least 1, and the team size exponent from 1
  // to 2 with at most two digits after the decimal point. The schema checks the whole numbers; these checks also
  // cover values a Detached Combat overrides.
  for (const [name, value] of [
    ['rating_base_health', combatParameters.ratingBaseHealth],
    ['rating_base_armor', combatParameters.ratingBaseArmor],
    ['rating_base_weapon_damage', combatParameters.ratingBaseWeaponDamage],
  ] as const) {
    if (!Number.isInteger(value) || value < 1) {
      problems.push(`CombatParameters: ${name} must be a whole number of at least 1`);
    }
  }
  for (const [name, value, least] of [
    ['rating_exhaustion_free_points', combatParameters.ratingExhaustionFreePoints, 0],
    ['rating_exhaustion_span', combatParameters.ratingExhaustionSpan, 1],
  ] as const) {
    if (!Number.isInteger(value) || value < least) {
      problems.push(`CombatParameters: ${name} must be a whole number of at least ${least}`);
    }
  }
  const exponent = combatParameters.ratingTeamSizeExponent;
  if (exponent.lt(1) || exponent.gt(2) || !exponent.mul(100).isWhole()) {
    problems.push(
      'CombatParameters: rating_team_size_exponent must be from 1 to 2 with at most two digits after the decimal point',
    );
  }
  const gini = combatParameters.ratingAgentSkillGiniPenalty;
  if (gini.lt(0) || gini.gt(1) || !gini.mul(100).isWhole()) {
    problems.push(
      'CombatParameters: rating_agent_skill_gini_penalty must be from 0 to 1 with at most two digits after the decimal point',
    );
  }
  if (
    combatParameters.incapacitationSkillFraction.lt(0) ||
    combatParameters.incapacitationSkillFraction.gte(1)
  ) {
    problems.push('CombatParameters: incapacitation_skill_fraction must be at least 0 and less than 1');
  }
  // COMBAT, CombatParameters: every Selection weight is at least 1.
  const preferred = combatParameters.targetPreferredHitChance;
  if (preferred.lt(0) || preferred.gt(1)) {
    problems.push('CombatParameters: target_preferred_hit_chance must be from 0 to 1');
  } else if (
    q(combatParameters.targetBaseWeight).lt(preferred.mul(100)) ||
    q(combatParameters.targetBaseWeight).lt(q(1).sub(preferred).mul(100))
  ) {
    problems.push(
      'CombatParameters: target_base_weight must be at least 100 × target_preferred_hit_chance and at least 100 × (1 − target_preferred_hit_chance)',
    );
  }
  return problems;
}

/** COMBAT, Effects of an attack, and AGENT, AgentParameters: the rules that relate values of AgentParameters. */
function agentParametersProblems(agentParameters: AgentParametersGdr): string[] {
  const problems: string[] = [];
  if (agentParameters.exhaustionPerAttack + agentParameters.exhaustionPerDefense < 1) {
    problems.push('AgentParameters: every attack must tire someone');
  }
  // AGENT, AgentParameters: exhaustion thresholds are ordered.
  if (agentParameters.exhaustionWorkStartMax >= agentParameters.exhaustionWorkLimit) {
    problems.push('AgentParameters: exhaustion_work_start_max must be less than exhaustion_work_limit');
  }
  if (agentParameters.exhaustionWorkLimit > agentParameters.exhaustionIncapacitation) {
    problems.push('AgentParameters: exhaustion_work_limit must be at most exhaustion_incapacitation');
  }
  return problems;
}

/** The property of CombatParameters or AgentParameters that holds each GDR value a Combat reads. */
const COMBAT_GDR_VALUE_PROPERTIES: Readonly<Record<string, readonly ['combat' | 'agent', string]>> = {
  weapon_damage_range: ['combat', 'weaponDamageRange'],
  retreat_below_agent_rating_fraction: ['combat', 'retreatBelowAgentRatingFraction'],
  retreat_at_enemy_to_agent_rating: ['combat', 'retreatAtEnemyToAgentRating'],
  incapacitation_skill_fraction: ['combat', 'incapacitationSkillFraction'],
  target_base_weight: ['combat', 'targetBaseWeight'],
  target_preferred_hit_chance: ['combat', 'targetPreferredHitChance'],
  rating_base_health: ['combat', 'ratingBaseHealth'],
  rating_base_armor: ['combat', 'ratingBaseArmor'],
  rating_base_weapon_damage: ['combat', 'ratingBaseWeaponDamage'],
  rating_team_size_exponent: ['combat', 'ratingTeamSizeExponent'],
  rating_agent_skill_gini_penalty: ['combat', 'ratingAgentSkillGiniPenalty'],
  rating_exhaustion_free_points: ['combat', 'ratingExhaustionFreePoints'],
  rating_exhaustion_span: ['combat', 'ratingExhaustionSpan'],
  exhaustion_incapacitation: ['agent', 'exhaustionIncapacitation'],
  exhaustion_free_points: ['agent', 'exhaustionFreePoints'],
  skill_penalty_pct_per_exhaustion: ['agent', 'skillPenaltyPctPerExhaustion'],
  exhaustion_per_attack: ['agent', 'exhaustionPerAttack'],
  exhaustion_per_defense: ['agent', 'exhaustionPerDefense'],
  experience_per_attack_hit: ['agent', 'experiencePerAttackHit'],
  experience_per_attack_miss: ['agent', 'experiencePerAttackMiss'],
  experience_per_defense_hit: ['agent', 'experiencePerDefenseHit'],
  experience_per_defense_miss: ['agent', 'experiencePerDefenseMiss'],
};

/** COMBAT, Combat inputs and outputs, item 4: the authored names of the GDR values a Combat reads. */
export const COMBAT_GDR_VALUE_NAMES: readonly string[] = Object.keys(COMBAT_GDR_VALUE_PROPERTIES);

/**
 * COMBAT, Detached Combat, GDR values: the given CombatParameters and AgentParameters with some of the GDR values a
 * Combat reads replaced, by authored name, e.g. `{ incapacitation_skill_fraction: 0.2 }`. Each value is read by the
 * schema the Game build's GDRs are read by, and the result must pass the same checks of CombatParameters and
 * AgentParameters; otherwise the first problem is returned. A decimal value may be given as a number or as its text.
 */
export function withCombatGdrValues(
  base: { readonly combat: CombatParametersGdr; readonly agent: AgentParametersGdr },
  values: Readonly<Record<string, unknown>>,
): { combat: CombatParametersGdr; agent: AgentParametersGdr } | { problem: string } {
  const combat: Record<string, unknown> = { ...base.combat };
  const agent: Record<string, unknown> = { ...base.agent };
  const fields: Record<string, z.ZodType> = { ...combatParameterFields, ...combatAgentParameterFields };
  for (const [name, value] of Object.entries(values)) {
    const property = COMBAT_GDR_VALUE_PROPERTIES[name];
    const schema = fields[name];
    if (property === undefined || schema === undefined) {
      return { problem: `${name} is not a GDR value a Combat reads` };
    }
    // A decimal value is authored as a whole number or as its decimal text; see the schema `decimal`.
    const authored =
      schema === decimal &&
      (typeof value === 'string' || (typeof value === 'number' && !Number.isInteger(value)))
        ? { $decimal: String(value) }
        : value;
    let parsed: { success: true; data: unknown } | { success: false };
    try {
      parsed = schema.safeParse(authored);
    } catch {
      parsed = { success: false };
    }
    if (!parsed.success) {
      return { problem: `${name}: ${JSON.stringify(value)} is not a permitted value` };
    }
    const [owner, key] = property;
    (owner === 'combat' ? combat : agent)[key] = parsed.data;
  }
  const result = {
    combat: combat as unknown as CombatParametersGdr,
    agent: agent as unknown as AgentParametersGdr,
  };
  const problem = [...combatParametersProblems(result.combat), ...agentParametersProblems(result.agent)][0];
  return problem === undefined ? result : { problem };
}

function isTypeName(value: unknown): value is TypeName {
  return typeof value === 'string' && Object.hasOwn(schemas, value);
}

/** Validates the GDRs of a Game build and returns its catalog, or reports every violation as a data defect. */
export function buildGdrCatalog(files: readonly RawGdrFile[]): GdrCatalog {
  const problems: string[] = [];
  const byType = new Map<string, AnyGdr[]>();
  /** Every GDR of a known Type as authored, for the Placeholders of the Compendium articles (COMP). */
  const authored: RawGdr[] = [];
  /** GDR, GDR file layout: where the GDRs of each Type lie, a file or a directory of one file per GDR. */
  const layouts = new Map<string, Set<'file' | 'directory'>>();

  for (const file of files) {
    const typesInFile = new Set<string>();
    // GDR, GDR file layout, Directory of one file per GDR: the directory lies where the file of its Type would lie,
    // so its files lie one level deeper than a file that holds every GDR of a Type.
    const segments = file.path.split('/');
    const onePerFile = segments.length === 3;
    if (onePerFile && file.gdrs.length !== 1) {
      problems.push(`${file.path}: a file in a directory of one file per GDR holds exactly one GDR`);
    }
    file.gdrs.forEach((raw, index) => {
      const where = `${file.path}#${index + 1}`;
      const type = (raw as { type?: unknown } | null)?.type;
      if (!isTypeName(type)) {
        problems.push(`${where}: unknown GDR Type ${JSON.stringify(type)}`);
        return;
      }
      typesInFile.add(type);
      layouts.set(type, (layouts.get(type) ?? new Set()).add(onePerFile ? 'directory' : 'file'));
      authored.push(raw as RawGdr);
      if (onePerFile && segments[2] !== `${String((raw as RawGdr)['id'])}.yaml`) {
        problems.push(`${file.path}: a file in a directory of one file per GDR is named after its GDR`);
      }
      const parsed = schemas[type].safeParse(raw);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          problems.push(`${where} (${type}): ${issue.path.join('.')} ${issue.message}`.trim());
        }
        return;
      }
      const list = byType.get(type) ?? [];
      const gdr = parsed.data as AnyGdr;
      if (list.some((other) => other.id === gdr.id)) {
        problems.push(`${where}: a second ${type} has the identifier ${gdr.id}`);
      }
      list.push(gdr);
      byType.set(type, list);
    });
    if (typesInFile.size > 1) {
      problems.push(`${file.path}: holds GDRs of more than one Type`);
    }
  }
  for (const [type, layout] of layouts) {
    if (layout.size > 1) {
      problems.push(`${type}: a Type has either a file or a directory of one file per GDR, never both`);
    }
    // GDR, GDR file layout: the order of the GDRs of a Type with a directory is the ascending order of their
    // identifiers, compared character by character by Unicode code point.
    if (layout.has('directory')) {
      byType.get(type)?.sort((a, b) => compareByCodePoint(a.id, b.id));
    }
  }

  const all = <T extends AnyGdr>(type: T['type']): T[] => (byType.get(type) ?? []) as T[];
  const single = <T extends AnyGdr>(type: T['type']): T | null => {
    const list = all<T>(type);
    if (list.length !== 1) {
      problems.push(`The Game build must supply exactly one ${type}; it supplies ${list.length}`);
    }
    return list[0] ?? null;
  };
  const mapOf = <T extends AnyGdr>(type: T['type']): Map<string, T> =>
    new Map(all<T>(type).map((gdr) => [gdr.id, gdr]));

  const agentArchetype = single<GdrCatalog['agentArchetype']>('AgentArchetype');
  const agentParameters = single<GdrCatalog['agentParameters']>('AgentParameters');
  const combatParameters = single<GdrCatalog['combatParameters']>('CombatParameters');
  const tacticalCombatParameters = single<GdrCatalog['tacticalCombatParameters']>('TacticalCombatParameters');
  const tacticalAiParameters = single<GdrCatalog['tacticalAiParameters']>('TacticalAiParameters');
  const tacticalDetectionParameters = single<TacticalDetectionParametersGdr>('TacticalDetectionParameters');
  const tacticalStrainParameters = single<TacticalStrainParametersGdr>('TacticalStrainParameters');
  const recoveryParameters = single<GdrCatalog['recoveryParameters']>('RecoveryParameters');
  const economy = single<GdrCatalog['economy']>('EconomyParameters');
  const agencyArchetype = single<GdrCatalog['agencyArchetype']>('AgencyArchetype');
  const investigationArchetype = single<GdrCatalog['investigationArchetype']>('InvestigationArchetype');
  const investigationParameters = single<GdrCatalog['investigationParameters']>('InvestigationParameters');
  const missionArchetype = single<GdrCatalog['missionArchetype']>('MissionArchetype');
  const endingParameters = single<GdrCatalog['endingParameters']>('EndingParameters');
  const configurationParameters = single<GdrCatalog['configurationParameters']>('ConfigurationParameters');
  const equipment = single<GdrCatalog['equipment']>('EquipmentParameters');

  const weapons = mapOf<ReturnType<GdrCatalog['weapons']['get']> & AnyGdr>('Weapon');
  const armors = mapOf<ReturnType<GdrCatalog['armors']['get']> & AnyGdr>('Armor');
  const ammoTypes = mapOf<ReturnType<GdrCatalog['ammoTypes']['get']> & AnyGdr>('AmmoType');
  const enemyArchetypes = mapOf<ReturnType<GdrCatalog['enemyArchetypes']['get']> & AnyGdr>('EnemyArchetype');
  const upgrades = all<GdrCatalog['upgrades'][number]>('Upgrade');
  const campaignConfigurations = all<GdrCatalog['campaignConfigurations'][number]>('CampaignConfiguration');
  const factionArchetypes = all<GdrCatalog['factionArchetypes'][number]>('FactionArchetype');
  const factionActivityLevels = mapOf<FactionActivityLevelGdr>('FactionActivityLevel');
  const factionOperationLevels = all<GdrCatalog['factionOperationLevels'][number]>('FactionOperationLevel');
  const leads = all<LeadGdr>('Lead');
  const missionSiteArchetypes = all<MissionSiteArchetypeGdr>('MissionSiteArchetype');
  const scheduledMissionSites = all<ScheduledMissionSiteGdr>('ScheduledMissionSite');
  const articles = all<CompendiumArticleGdr>('CompendiumArticle');
  const backgroundArtworks = all<BackgroundArtworkGdr>('BackgroundArtwork');
  const specialEvents = all<SpecialEventGdr>('SpecialEvent');
  const bubbles = all<TutorialBubbleGdr>('TutorialBubble');
  const detachedCombatTeams = all<DetachedCombatTeamGdr>('DetachedCombatTeam');
  // TCOMBAT, CombatMap: in the order of their identifiers, which are ASCII, so code units compare as code points.
  const combatMaps = [...all<CombatMapGdr>('CombatMap')].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  // TCOMBAT, PieceKind: in the order of their identifiers. PieceMaterial: in their authored order.
  const pieceKinds = [...all<PieceKindGdr>('PieceKind')].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  const pieceMaterials = all<PieceMaterialGdr>('PieceMaterial');
  // MAPGEN, Biomes: in the order of their identifiers.
  const biomes = [...all<BiomeGdr>('Biome')].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const weaponHandlings = all<WeaponHandlingGdr>('WeaponHandling');
  const explosives = all<ExplosiveGdr>('Explosive');
  const combatantArchetypes = all<CombatantArchetypeGdr>('CombatantArchetype');
  const tacticalCombatTeams = all<TacticalCombatTeamGdr>('TacticalCombatTeam');
  const ranks = [...all<RankGdr>('Rank')].sort((a, b) => b.minBaseSkill - a.minBaseSkill);
  const nameLists = all<NameListGdr>('NameList');

  // AGENT, NameList: a Game build supplies at least one, and every name and Agent name it gives is well formed.
  if (nameLists.length === 0) {
    problems.push('The Game build must supply at least one NameList');
  }
  for (const list of nameLists) {
    problems.push(...nameListProblems(list));
  }

  // GUI, Ranks: no two Ranks share a `min_base_skill` or an `abbreviation`.
  ranks.forEach((rank, index) => {
    if (ranks[index + 1]?.minBaseSkill === rank.minBaseSkill) {
      problems.push(`Rank ${rank.id}: another Rank has min_base_skill ${rank.minBaseSkill}`);
    }
    if (ranks.some((other) => other !== rank && other.abbreviation === rank.abbreviation)) {
      problems.push(`Rank ${rank.id}: another Rank has abbreviation ${rank.abbreviation}`);
    }
  });
  // COMBAT, EnemyArchetype: no two EnemyArchetypes share an `abbreviation`.
  const abbreviations = new Set<string>();
  for (const enemy of enemyArchetypes.values()) {
    if (abbreviations.has(enemy.abbreviation)) {
      problems.push(
        `EnemyArchetype ${enemy.id}: another EnemyArchetype has abbreviation ${enemy.abbreviation}`,
      );
    }
    abbreviations.add(enemy.abbreviation);
  }

  // VIS, Background artwork: each names a Detail view, and no two name one Detail view.
  const shownIn = new Set<string>();
  for (const artwork of backgroundArtworks) {
    if (!DETAIL_VIEW_NAMES.includes(artwork.detailView)) {
      problems.push(
        `BackgroundArtwork ${artwork.id}: detail_view ${artwork.detailView} is not a Detail view`,
      );
    }
    if (shownIn.has(artwork.detailView)) {
      problems.push(
        `BackgroundArtwork ${artwork.id}: a second BackgroundArtwork names ${artwork.detailView}`,
      );
    }
    shownIn.add(artwork.detailView);
  }

  // TSUM, Special events: no two SpecialEvents share a trigger.
  specialEvents.forEach((event, index) => {
    if (specialEvents.slice(0, index).some((other) => other.trigger === event.trigger)) {
      problems.push(`SpecialEvent ${event.id}: a second SpecialEvent has trigger ${event.trigger}`);
    }
  });

  // AGENT, AgentArchetype; COMBAT, EnemyArchetype and CombatParameters.
  if (agentArchetype && !weapons.has(agentArchetype.weapon)) {
    problems.push(`AgentArchetype ${agentArchetype.id}: weapon ${agentArchetype.weapon} is not a Weapon GDR`);
  }
  if (agentArchetype && !armors.has(agentArchetype.armor)) {
    problems.push(`AgentArchetype ${agentArchetype.id}: armor ${agentArchetype.armor} is not an Armor GDR`);
  }
  for (const enemy of enemyArchetypes.values()) {
    if (!weapons.has(enemy.weapon)) {
      problems.push(`EnemyArchetype ${enemy.id}: weapon ${enemy.weapon} is not a Weapon GDR`);
    }
    if (!armors.has(enemy.armor)) {
      problems.push(`EnemyArchetype ${enemy.id}: armor ${enemy.armor} is not an Armor GDR`);
    }
  }
  if (combatParameters) {
    problems.push(...combatParametersProblems(combatParameters));
  }
  if (tacticalCombatParameters) {
    problems.push(...tacticalCombatParametersProblems(tacticalCombatParameters));
  }
  if (tacticalAiParameters) {
    problems.push(...tacticalAiParametersProblems(tacticalAiParameters));
  }
  if (tacticalDetectionParameters) {
    problems.push(...tacticalDetectionParametersProblems(tacticalDetectionParameters));
  }
  if (tacticalStrainParameters) {
    problems.push(...tacticalStrainParametersProblems(tacticalStrainParameters));
  }
  problems.push(
    ...combatantArchetypeProblems(combatantArchetypes, tacticalCombatTeams, {
      weaponHandlings,
      armors,
      explosives,
    }),
  );
  problems.push(...weaponHandlingProblems(weaponHandlings, weapons));
  problems.push(...explosiveProblems(explosives));
  problems.push(...pieceProblems(pieceKinds, pieceMaterials));
  problems.push(...biomeProblems(biomes, pieceKinds, pieceMaterials));
  // COMBAT, Weapon, Armor, and Ammo; EQUIP, EquipmentParameters: every reference resolves, and the fallbacks are no Items.
  const leadIds = new Set(all<LeadGdr>('Lead').map((lead) => lead.id));
  for (const item of [...weapons.values(), ...armors.values()]) {
    for (const lead of item.unlockedBy ?? []) {
      if (!leadIds.has(lead)) {
        problems.push(`${item.type} ${item.id}: unlocked_by ${lead} is not a Lead`);
      }
    }
  }
  // COMBAT, DetachedCombatTeam: each group names a Weapon and an Armor of the Game build.
  for (const team of detachedCombatTeams) {
    for (const group of team.agents) {
      if (!weapons.has(group.weapon)) {
        problems.push(`DetachedCombatTeam ${team.id}: weapon ${group.weapon} is not a Weapon`);
      }
      if (!armors.has(group.armor)) {
        problems.push(`DetachedCombatTeam ${team.id}: armor ${group.armor} is not an Armor`);
      }
    }
  }
  for (const weapon of weapons.values()) {
    if (weapon.ammoType !== null && !ammoTypes.has(weapon.ammoType)) {
      problems.push(`Weapon ${weapon.id}: ammo_type ${weapon.ammoType} is not an AmmoType`);
    }
  }
  if (combatParameters) {
    const fallback = weapons.get(combatParameters.fallbackWeapon);
    if (!fallback || fallback.price !== null) {
      problems.push('CombatParameters: fallback_weapon must be a Weapon with no price');
    }
  }
  if (equipment) {
    const fallback = armors.get(equipment.fallbackArmor);
    if (!fallback || fallback.price !== null) {
      problems.push('EquipmentParameters: fallback_armor must be an Armor with no price');
    }
    for (const [property, ammo] of [['starting_ammo', equipment.startingAmmo]] as const) {
      for (const ammoType of Object.keys(ammo)) {
        if (!ammoTypes.has(ammoType)) {
          problems.push(`EquipmentParameters: ${property} names ${ammoType}, which is not an AmmoType`);
        }
      }
    }
    if (equipment.salePriceFraction.lte(0) || equipment.salePriceFraction.gt(1)) {
      problems.push('EquipmentParameters: sale_price_fraction must be greater than 0 and at most 1');
    }
  }
  if (agentParameters) {
    problems.push(...agentParametersProblems(agentParameters));
  }

  // INVSTG, InvestigationParameters: the team efficiency exponent is greater than 0 and at most 1; the code also
  // keeps it to at most two digits after the decimal point. The other values are checked by the schema.
  if (investigationParameters) {
    const exponent = investigationParameters.teamEfficiencyExponent;
    if (exponent.lte(0) || exponent.gt(1) || !exponent.mul(100).isWhole()) {
      problems.push(
        'InvestigationParameters: team_efficiency_exponent must be greater than 0, at most 1, and have at most two digits after the decimal point',
      );
    }
  }

  // CONFIG, Game build default preset.
  if (campaignConfigurations.length === 0) {
    problems.push('The Game build must supply at least one Campaign configuration preset');
  }
  if (
    configurationParameters &&
    !campaignConfigurations.some((preset) => preset.id === configurationParameters.defaultPreset)
  ) {
    problems.push(
      `ConfigurationParameters: default_preset ${configurationParameters.defaultPreset} is not a preset`,
    );
  }

  // FACTION, Faction GDRs.
  // FactionActivityLevel: exactly one first level, whose `lasts_turns` is `per_faction`.
  if (
    [...factionActivityLevels.values()].filter((level) => level.lastsTurns === 'per_faction').length !== 1
  ) {
    problems.push('FactionActivityLevel: One first level');
  }
  // FactionArchetype: `initial_lasts_turns` may start at 0, which skips the first level.
  for (const archetype of factionArchetypes) {
    const pair = archetype.initialLastsTurns;
    if (!(pair[0] >= 0 && pair[0] <= pair[1])) {
      problems.push(`FactionArchetype ${archetype.id}: Ranges are valid`);
    }
  }
  const operationLevelNumbers = factionOperationLevels.map((level) => level.level);
  if (new Set(operationLevelNumbers).size !== operationLevelNumbers.length) {
    problems.push('FactionOperationLevel: Operation levels are distinct');
  }
  for (const level of factionActivityLevels.values()) {
    // FactionActivityLevel: an Operation interval is at least 1; a Level duration may be 0, which skips the level.
    const interval = level.operationEveryTurns;
    if (interval !== null && !(interval[0] >= 1 && interval[0] <= interval[1])) {
      problems.push(`FactionActivityLevel ${level.id}: Ranges are valid`);
    }
    const lasts = level.lastsTurns;
    if (lasts !== null && lasts !== 'per_faction' && !(lasts[0] >= 0 && lasts[0] <= lasts[1])) {
      problems.push(`FactionActivityLevel ${level.id}: Ranges are valid`);
    }
    if ((level.lastsTurns === null) !== (level.next === null)) {
      problems.push(`FactionActivityLevel ${level.id}: Final levels agree`);
    }
    // FactionActivityLevel: no escalation enters the first level.
    if (level.next !== null && factionActivityLevels.get(level.next)?.lastsTurns === 'per_faction') {
      problems.push(`FactionActivityLevel ${level.id}: One first level`);
    }
    if (level.next !== null && !factionActivityLevels.has(level.next)) {
      problems.push(`FactionActivityLevel ${level.id}: Next resolves`);
    }
    const seen = new Set<string>();
    let cursor: FactionActivityLevelGdr | undefined = level;
    while (cursor !== undefined && cursor.next !== null) {
      if (seen.has(cursor.id)) {
        problems.push(`FactionActivityLevel ${level.id}: The chain ends`);
        break;
      }
      seen.add(cursor.id);
      cursor = factionActivityLevels.get(cursor.next);
    }
    // FACTION, FactionActivityLevel: at least one key for a level with operations, and none for a level
    // without them.
    if ((level.operationLevelWeights.length === 0) !== (level.operationEveryTurns === null)) {
      problems.push(`FactionActivityLevel ${level.id}: Weights are valid`);
    }
    for (const [key, weight] of level.operationLevelWeights) {
      if (!operationLevelNumbers.includes(key) || weight < 1) {
        problems.push(`FactionActivityLevel ${level.id}: Weights are valid`);
      }
      // MISSION, MissionSiteArchetype: every `level` that `operation_level_weights` names is served.
      if (!missionSiteArchetypes.some((site) => site.kind === 'response' && site.operationLevel === key)) {
        problems.push(
          `FactionActivityLevel ${level.id}: Every Faction operation level can be served (${key})`,
        );
      }
    }
  }

  // MISSION, ScheduledMissionSite: it names a FactionArchetype and a MissionSiteArchetype of the `response` kind, and
  // no two share both a `turn` and a `faction`.
  scheduledMissionSites.forEach((scheduled, index) => {
    if (!factionArchetypes.some((faction) => faction.id === scheduled.faction)) {
      problems.push(
        `ScheduledMissionSite ${scheduled.id}: faction ${scheduled.faction} is not a FactionArchetype`,
      );
    }
    if (
      !missionSiteArchetypes.some(
        (site) => site.id === scheduled.missionSiteArchetype && site.kind === 'response',
      )
    ) {
      problems.push(
        `ScheduledMissionSite ${scheduled.id}: mission_site_archetype ${scheduled.missionSiteArchetype} is not a MissionSiteArchetype of the response kind`,
      );
    }
    if (
      scheduledMissionSites
        .slice(0, index)
        .some((other) => other.turn === scheduled.turn && other.faction === scheduled.faction)
    ) {
      problems.push(
        `ScheduledMissionSite ${scheduled.id}: another ScheduledMissionSite has the same turn and faction`,
      );
    }
  });

  // MISSION, Mission won and Mission won with Enemy Condition kinds, and LEAD, Lead completed Condition kind: the
  // value of each names a MissionSiteArchetype, of either kind, an EnemyArchetype, or a Lead that the Game build
  // supplies.
  const conditionResolves = (item: Condition): boolean => {
    const references = conditionReferences(item);
    return (
      references.missionSiteArchetypes.every((site) =>
        missionSiteArchetypes.some((each) => each.id === site),
      ) &&
      references.enemyArchetypes.every((enemy) => enemyArchetypes.has(enemy)) &&
      references.leads.every((lead) => leads.some((each) => each.id === lead))
    );
  };

  // MISSION, MissionSiteArchetype.
  for (const site of missionSiteArchetypes) {
    const keys = site.enemies.map(([key]) => key);
    if (keys.some((key) => !enemyArchetypes.has(key)) || new Set(keys).size !== keys.length) {
      problems.push(`MissionSiteArchetype ${site.id}: Enemies are valid`);
    }
    if (site.operationLevel !== null && !operationLevelNumbers.includes(site.operationLevel)) {
      problems.push(`MissionSiteArchetype ${site.id}: Operation level only for Response`);
    }
    // MISSION, MissionSiteArchetype: only the Condition kinds `mission_won` and `lead_completed`,
    // each with a value its Condition kind permits.
    if (
      site.canExistWhen !== null &&
      (!conditionResolves(site.canExistWhen) ||
        conditionReferences(site.canExistWhen).enemyArchetypes.length > 0)
    ) {
      problems.push(`MissionSiteArchetype ${site.id}: Existence Condition only for Initiative`);
    }
  }

  // LEAD, Lead.
  for (const lead of leads) {
    if (lead.faction !== null && !factionArchetypes.some((archetype) => archetype.id === lead.faction)) {
      problems.push(`Lead ${lead.id}: Faction resolves`);
    }
    if (lead.discoveredWhen !== null && !conditionResolves(lead.discoveredWhen)) {
      problems.push(`Lead ${lead.id}: Discovery Condition is valid`);
    }
    const createMissionSite = lead.onCompletion.createMissionSite;
    if (createMissionSite !== null) {
      const created = missionSiteArchetypes.find((site) => site.id === createMissionSite);
      if (created?.kind !== 'initiative') {
        problems.push(`Lead ${lead.id}: Completion effect is valid`);
      }
    }
  }

  // COMP, CompendiumArticle, Displayed title, and Placeholders: the rules that relate articles. Those of one article
  // are checked by the schema.
  const compendiumArticles = validateCompendiumArticles(articles, authored, problems);
  // TUTOR, TutorialBubble and Tutorial anchors: the rules that relate a bubble to the Game build.
  const tutorialBubbles = validateTutorialBubbles(
    bubbles,
    authored,
    new Set(articles.map((article) => article.id)),
    problems,
  );

  if (
    problems.length > 0 ||
    !agentArchetype ||
    !agentParameters ||
    !combatParameters ||
    !tacticalCombatParameters ||
    !tacticalAiParameters ||
    !tacticalDetectionParameters ||
    !tacticalStrainParameters ||
    !recoveryParameters ||
    !economy ||
    !agencyArchetype ||
    !investigationArchetype ||
    !investigationParameters ||
    !missionArchetype ||
    !endingParameters ||
    !configurationParameters ||
    !equipment
  ) {
    throw new EngineDefect(`The GDRs of the Game build are defective: ${[...new Set(problems)].join('; ')}`);
  }

  return {
    agentArchetype,
    agentParameters,
    combatParameters,
    recoveryParameters,
    economy,
    agencyArchetype,
    investigationArchetype,
    investigationParameters,
    missionArchetype,
    endingParameters,
    configurationParameters,
    weapons,
    armors,
    ammoTypes,
    equipment,
    enemyArchetypes,
    upgrades,
    campaignConfigurations,
    factionArchetypes,
    factionActivityLevels,
    factionOperationLevels,
    leads,
    missionSiteArchetypes,
    scheduledMissionSites,
    compendiumArticles,
    backgroundArtworks,
    specialEvents,
    tutorialBubbles,
    ranks,
    nameLists,
    detachedCombatTeams,
    combatMaps,
    pieceKinds,
    pieceMaterials,
    biomes,
    weaponHandlings,
    explosives,
    tacticalCombatParameters,
    tacticalAiParameters,
    combatantArchetypes,
    tacticalCombatTeams,
    tacticalDetectionParameters,
    tacticalStrainParameters,
  };
}

/** AGENT, NameList: the longest an Agent name may be, in Unicode code points. */
export const AGENT_NAME_MAX_LENGTH = 30;

/**
 * AGENT, NameList: no name starts or ends with a space or holds two spaces in a row, only a last name may be empty, and
 * every Agent name the NameList gives is at most AGENT_NAME_MAX_LENGTH code points long.
 */
function nameListProblems(list: NameListGdr): string[] {
  const problems: string[] = [];
  const length = (text: string) => Array.from(text).length;
  const lists = [
    ['male_first_names', list.maleFirstNames, false],
    ['female_first_names', list.femaleFirstNames, false],
    ['male_last_names', list.maleLastNames, true],
    ['female_last_names', list.femaleLastNames, true],
  ] as const;
  for (const [property, names, mayBeEmpty] of lists) {
    for (const entry of names) {
      if (entry === '' ? !mayBeEmpty : entry !== entry.trim() || entry.includes('  ')) {
        problems.push(`NameList ${list.id}: ${property} holds the malformed name ${JSON.stringify(entry)}`);
      }
    }
  }
  const longest = (names: readonly string[]) =>
    Math.max(...names.map((entry) => (entry === '' ? -1 : length(entry))));
  const pairs = [
    [list.maleFirstNames, list.maleLastNames],
    [list.femaleFirstNames, list.femaleLastNames],
  ] as const;
  for (const [firsts, lasts] of pairs) {
    const last = longest(lasts);
    for (const first of firsts) {
      if (length(first) + 1 + last > AGENT_NAME_MAX_LENGTH) {
        problems.push(
          `NameList ${list.id}: the first name ${first} gives an Agent name longer than ${AGENT_NAME_MAX_LENGTH} characters`,
        );
      }
    }
  }
  return problems;
}

/** Compares two texts character by character by Unicode code point. */
function compareByCodePoint(a: string, b: string): number {
  const left = Array.from(a, (character) => character.codePointAt(0) ?? 0);
  const right = Array.from(b, (character) => character.codePointAt(0) ?? 0);
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) {
      return difference;
    }
  }
  return left.length - right.length;
}
