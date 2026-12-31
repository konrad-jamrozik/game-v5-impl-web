/** The Types of the GDRs a Game build supplies, as their owning specifications state them. */
import type { Rational } from '../kernel/index.ts';

export interface AgentArchetypeGdr {
  readonly type: 'AgentArchetype';
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** ATTR: the level that a new Agent has on average in each of the twelve Attributes, in hundredths. */
  readonly level: number;
  /** AGENT, Attributes of a new Agent: by how many whole levels each Attribute can lie above or below that. */
  readonly levelSpread: number;
  readonly weapon: string;
  /** A reference to the Armor GDR a newly created Agent is equipped with. */
  readonly armor: string;
}

export interface AgentParametersGdr {
  readonly type: 'AgentParameters';
  readonly id: string;
  readonly initialRosterSize: number;
  /** AGENT, Agent names: the Probability, in percent, that an Agent name is a woman's. */
  readonly femaleNamePercent: number;
  readonly exhaustionFreePoints: number;
  /** AGENT, Work capacity: the percent that each point of exhaustion above the free points takes off it. */
  readonly exhaustionPenaltyPct: number;
  readonly exhaustionPerMission: number;
  readonly exhaustionPerPctKilled: number;
  readonly exhaustionPerContractingTurn: number;
  readonly exhaustionPerTrainingTurn: number;
  readonly exhaustionPerInvestigationTurn: number;
  readonly exhaustionWorkStartMax: number;
  readonly exhaustionWorkLimit: number;
  /** AGENT, Training gain: the Attribute points that a Turn of Training brings to each Attribute. */
  readonly trainingPointsPerTurn: number;
}

export interface WeaponGdr {
  readonly type: 'Weapon';
  readonly id: string;
  readonly name: string;
  readonly damage: number;
  /** Display content: how an attack with it looks and sounds to the Player, which the Quick combat replay draws. */
  readonly shot: WeaponShot;
  /** EQUIP, Item: the money one costs; null for a Weapon that is no Item, e.g. the Fallback Weapon. */
  readonly price: number | null;
  /** COMBAT, Weapon: the AmmoType of the rounds that it shoots; present exactly when `price` is. */
  readonly ammoType: string | null;
  /** EQUIP, Unlocked Items: the Leads of which any one, once completed, unlocks it; null when Unlocked from the start. */
  readonly unlockedBy: readonly string[] | null;
  /** COMBAT, Combat rating of a Weapon: that of the Standard Agent when they have it. */
  readonly combatRating: number;
}

/** COMBAT, Weapon; CRPLAY, Shots: the values of `shot`: a blade, the kinetic shots, and the energy shots. */
export const WEAPON_SHOTS = [
  'blade',
  'light_pistol',
  'heavy_pistol',
  'rifle',
  'sighted_rifle',
  'machine_gun',
  'submachine_gun',
  'shotgun',
  'laser_pistol',
  'laser_rifle',
  'focused_laser_rifle',
] as const;

export type WeaponShot = (typeof WEAPON_SHOTS)[number];

/** COMBAT, AmmoType: one kind of round a Weapon spends. */
interface AmmoTypeGdr {
  readonly type: 'AmmoType';
  readonly id: string;
  readonly name: string;
  /** The money that `ammoPackRounds` rounds of it cost: a whole number of at least 1. */
  readonly price: number;
}

/** EQUIP, EquipmentParameters. */
interface EquipmentParametersGdr {
  readonly type: 'EquipmentParameters';
  readonly id: string;
  /** The Fallback Armor: an Armor with no price. */
  readonly fallbackArmor: string;
  /** The rounds of each AmmoType in the Storage of a new Campaign; an AmmoType absent starts at 0. */
  readonly startingAmmo: Readonly<Record<string, number>>;
  /** How many rounds the `price` of an AmmoType buys. */
  readonly ammoPackRounds: number;
  /** The most Magazines of rounds that an Agent takes along to a Mission. */
  readonly magazinesCarried: number;
  /** The most Explosives that an Agent carries, of all kinds together. */
  readonly explosivesPerAgent: number;
  readonly salePriceFraction: Rational;
  readonly spoilsAmmoMax: number;
  readonly ammoShortMagazinesPerAgent: number;
}

/** COMBAT, Armor: the base armor of the Combatants equipped with it. */
export interface ArmorGdr {
  readonly type: 'Armor';
  readonly id: string;
  readonly name: string;
  /** `base_armor`: a whole number of at least 0. */
  readonly armor: number;
  /** EQUIP, Item: the money one costs; null for an Armor that is no Item, e.g. the Fallback Armor. */
  readonly price: number | null;
  /** EQUIP, Unlocked Items: as for a Weapon. */
  readonly unlockedBy: readonly string[] | null;
}

export interface EnemyArchetypeGdr {
  readonly type: 'EnemyArchetype';
  readonly id: string;
  readonly name: string;
  /** COMBAT, EnemyArchetype: the short name, one to four lowercase letters, e.g. `init`. */
  readonly abbreviation: string;
  readonly description: string;
  /** ATTR: their level in each of the twelve Attributes, in hundredths. */
  readonly level: number;
  /** ATTR: the points of Morale damage that the first sight of such an Enemy does: a whole number from 0 to 100. */
  readonly terror: number;
  readonly weapon: string;
  readonly armor: string;
  /** How many of which Explosives they carry, each from 1 to 9, by the identifier of the Explosive. */
  readonly explosives: Readonly<Record<string, number>>;
}

/** Each value is a ratio read as the exact decimal number it is written as. */
export interface CombatParametersGdr {
  readonly type: 'CombatParameters';
  readonly id: string;
  readonly weaponDamageRange: Rational;
  readonly retreatBelowAgentRatingFraction: Rational;
  readonly retreatAtEnemyToAgentRating: Rational;
  /** COMBAT, Ammo: the Fallback Weapon, a Weapon with no price and no ammo_type. */
  readonly fallbackWeapon: string;
}

/** COMBAT, How the parts are put together: whether several of them multiply with each other or add up. */
export const RATING_FORMS = ['multiply', 'add'] as const;
export type RatingForm = (typeof RATING_FORMS)[number];

/**
 * COMBAT, CombatRatingParameters: the values of the Combat rating that are not those of one Weapon, one Explosive, or
 * the ground of one MissionSiteArchetype.
 */
export interface CombatRatingParametersGdr {
  readonly type: 'CombatRatingParameters';
  readonly id: string;
  /** That of the Standard Agent, against whom each Weapon and each Explosive is rated. */
  readonly baseRating: number;
  /** An Attribute level, in hundredths. */
  readonly baseLevel: number;
  /** The points of Health and of armor, taken together. */
  readonly baseHealth: number;
  /** How many times as high the first level of an Attribute above `baseLevel` makes a Combat rating, in hundredths. */
  readonly levelGrowth: Readonly<Record<Attribute, number>>;
  /** How several levels count together, and how the things do that somebody carries. */
  readonly levelForm: RatingForm;
  readonly itemForm: RatingForm;
  /** The exhaustion up to which a Combat rating is whole, and the points beyond it over which it falls to 0. */
  readonly exhaustionFreePoints: number;
  readonly exhaustionSpan: number;
}

/** A number of each side. */
type OfSides = Readonly<Record<'agents' | 'enemies', number>>;

/** QCOMBAT, QuickCombatModel: how somebody shoots with one Weapon in a Combat round of a Quick combat. */
export interface QuickShooting {
  /** What the odds of finding a place to shoot from are multiplied by. */
  readonly often: number;
  /** The Fires they make in a Combat round in which they shoot, on average. */
  readonly fires: number;
  /** The Spread of such a Fire, in degrees, of somebody whose Level factor is 1. */
  readonly spread: number;
}

/**
 * QCOMBAT, QuickCombatModel: what holds for every Quick combat, whatever Combat map it stands for. All of it is
 * measured from Tactical combats, but for the few values that are only chosen.
 */
export interface QuickCombatModelGdr {
  readonly type: 'QuickCombatModel';
  readonly id: string;
  /** What cover leaves of a Hit chance. */
  readonly coverShare: number;
  /** By which share of the distance of a Combat round that of a single shot is more or less at the most. */
  readonly distanceSpread: number;
  /** How much farther off the sides are than on average as they meet, as a share, and in how many rounds that is gone. */
  readonly meetingDistance: number;
  readonly meetingRounds: number;
  /** How many of a side are in the fight as the sides meet; everybody is once `meetingRounds` are over. */
  readonly vanguard: number;
  /** To which power the odds of a place to shoot from fall with how many of one's own side are Able to fight. */
  readonly crowdingExponent: OfSides;
  /** To which power they rise with how many opponents are Able to fight, because more of them can be seen. */
  readonly opponentsExponent: OfSides;
  /** To which power whoever shoots more often than others is shot at more often too, because they show themselves. */
  readonly drawnFireExponent: number;
  /** To which power the Level factor of Reflexes lowers somebody's odds of shooting. */
  readonly reflexesExponent: number;
  /** What each level of somebody's Average level adds to the logit of shooting. */
  readonly boldness: OfSides;
  /** What each level of Perception adds to the logit of shooting, and what each of Stealth takes off the fire they draw. */
  readonly alertness: number;
  /** What the Composure damage of the shots at somebody is multiplied by. */
  readonly pressure: number;
  /** Which share of a side sees it when somebody falls, or when an Enemy shows for the first time. */
  readonly witnessShare: number;
  /** How often somebody who has an Explosive uses it in a Combat round, as long as their side may use one. */
  readonly explosiveUse: number;
  /** How many others of each side a Blast reaches besides its target, for a Blast radius of one Tile. */
  readonly blastNeighbours: OfSides;
  /** Which share of the harm of a Blast somebody takes whom it reaches, between two bounds. */
  readonly blastLeast: number;
  readonly blastMost: number;
  /** How many burns somebody takes whom a Blast reaches that leaves flames, on average. */
  readonly burns: number;
  /** How often somebody who can only strike reaches an opponent in a Combat round, and how many Blows they then make. */
  readonly strikeReach: number;
  readonly blows: number;
  /** The exhaustion of a Combat round. */
  readonly exhaustion: number;
  /** By how much the odds of a side are higher or lower in a whole fight by chance, as a logarithm at the most. */
  readonly luck: number;
  /** By the `id` of a Weapon: every one with which somebody can shoot. */
  readonly weapons: Readonly<Record<string, QuickShooting>>;
}

/** QCOMBAT, QuickCombatGround: the numbers that stand for one Combat map in a Quick combat. */
export interface QuickCombatGroundGdr {
  readonly type: 'QuickCombatGround';
  readonly id: string;
  /** The `id` of the CombatMap. */
  readonly combatMap: string;
  /** How many of a side the numbers below were measured for: as many as the Enemies of the Mission site there. */
  readonly people: number;
  /** How far off a side shoots at the other on average, in Tiles. */
  readonly distance: number;
  /** How often somebody of a side has cover, from 0 to 1. */
  readonly cover: OfSides;
  /** The odds with which somebody of a side finds a place to shoot from in a Combat round when both have `people`. */
  readonly room: OfSides;
  /** How often the Agents shoot first, i.e. have the first Phase of every Combat round, from 0 to 1. */
  readonly first: number;
  /** For how many Combat rounds the Enemies shoot at Agents who retreat, on average. */
  readonly retreatRounds: number;
}

/** ODDS, OddsModel: what the Odds model holds of the Mission sites of one MissionSiteArchetype. */
interface OddsAtSite {
  /** The Odds strength of a team that wins every second Mission there. */
  readonly even: number;
  /** To which power the odds rise with the Odds strength of a team. */
  readonly slope: number;
}

/**
 * ODDS, OddsModel: the numbers of the Odds model. `npm run odds:fit` finds all of them in the Tactical combats of an Odds
 * sample. Each number of an Agent says how many times as strong something makes them, but for the Explosives, which add to
 * their Odds strength.
 */
export interface OddsModelGdr extends OddsNumbers {
  readonly type: 'OddsModel';
  readonly id: string;
  /** The name of the Odds sample in which the numbers were found, e.g. `o-k3f9`. */
  readonly learnedFrom: string;
}

/** ODDS, OddsModel: all by which the odds are worked out. */
export interface OddsNumbers {
  /** The Standard Agent: their level in each Attribute, and their points of Health and of armor together. */
  readonly baseLevel: number;
  readonly baseHealth: number;
  /** Twice the level in each Attribute. */
  readonly level: number;
  /** Twice as many points of Health and of armor together. */
  readonly health: number;
  /** Each 10 points of exhaustion beyond the free ones. */
  readonly exhaustion: number;
  readonly exhaustionFreePoints: number;
  /** By the `id` of a Weapon: every one that an Agent can have in a Campaign. */
  readonly weapons: Readonly<Record<string, number>>;
  /** By the `id` of an Explosive: how much the first one that an Agent carries adds, and how much each further one. */
  readonly explosives: Readonly<Record<string, { readonly first: number; readonly further: number }>>;
  /** By the `id` of a MissionSiteArchetype: every one. */
  readonly missionSites: Readonly<Record<string, OddsAtSite>>;
}

/** ODDS, AftermathModel: how the two sides of a fight fare that ends in a Combat outcome. */
export type FightEnd = 'won' | 'retreated' | 'wiped';

/**
 * ODDS, AftermathModel: how one side fares in the fights that end in one way. The first three say it of a very large team
 * that wins every second Mission there, in a fight that is neither harsher nor milder than most: which part of the side is at
 * least hurt, which is out of the fight, i.e. Incapacitated or dead, and which is dead, from 0 to 1. The others say by how
 * many times the odds of all three go up or down.
 */
export interface SideFares {
  readonly hurt: number;
  readonly out: number;
  readonly dead: number;
  /** Where the team is twice as strong. */
  readonly strength: number;
  /**
   * Where the team is a single Agent; one of so many Agents has as much of it as 1 ÷ their square root. A small team is Won
   * with only while hardly anybody is out of the fight, but its Agents are hurt nearly as often as others. So the first
   * number is for being out of the fight or dead, and the second one for being hurt.
   */
  readonly alone: number;
  readonly aloneHurt: number;
  /** For somebody with twice as much Health and armor as others of their side. */
  readonly toughness: number;
  /**
   * To which power the odds of the one draw count by which a fight is harsh or mild for the whole side: 0 has chance decide
   * about everybody alone.
   */
  readonly harshness: number;
}

/**
 * ODDS, AftermathModel: the numbers by which it is drawn what a Mission comes to that nobody fights. `npm run odds:fit`
 * finds all of them in the same Tactical combats as those of the OddsModel.
 */
export interface AftermathModelGdr extends AftermathNumbers {
  readonly type: 'AftermathModel';
  readonly id: string;
  /** The name of the Odds sample in which the numbers were found, e.g. `o-k3f9`. */
  readonly learnedFrom: string;
}

/** ODDS, AftermathModel: all by which it is drawn how both sides fare. */
export interface AftermathNumbers {
  /** Which part of the Lost fights of a large team ends Wiped, from 0 to 1; more of those of a small one do. */
  readonly wiped: number;
  readonly agents: Readonly<Record<FightEnd, SideFares>>;
  readonly enemies: Readonly<Record<FightEnd, SideFares>>;
  /**
   * Which part of the Health that keeps them in the fight somebody has left on average who is only hurt, from 0 to 1, i.e. of
   * all above that with which they would be Incapacitated.
   */
  readonly healthLeft: number;
  /** ODDS, AftermathModel: how much exhaustion a fight brings. */
  readonly exhaustion: {
    /**
     * What a Won fight brings a team that wins every second Mission there, in points, by the `id` of every
     * MissionSiteArchetype.
     */
    readonly missionSites: Readonly<Record<string, number>>;
    /**
     * How many times as much where the team is twice as strong, where the fight is Lost, and for somebody who does not fight
     * to the end.
     */
    readonly strength: number;
    readonly lost: number;
    readonly out: number;
    /** To which power the odds of the one draw count by which a fight is long or short. */
    readonly spread: number;
  };
  /** ODDS, AftermathModel: how many rounds somebody shoots. */
  readonly rounds: {
    /** In a Won fight in a very large team on average, by the `id` of their Weapon. */
    readonly weapons: Readonly<Record<string, number>>;
    /** How many times as many a single Agent shoots, in between as for the losses, and how many times as many in a Lost fight. */
    readonly alone: number;
    readonly lost: number;
  };
  /**
   * For how many Explosives a single Agent has a use who has plenty, a larger team for as many times as many as the square
   * root of its Agents; and which part of theirs the Enemies use, from 0 to 1.
   */
  readonly explosives: { readonly agents: number; readonly enemies: number };
}

export interface RecoveryParametersGdr {
  readonly type: 'RecoveryParameters';
  readonly id: string;
  /** A Decimal quantity of percent, in hundredths; see NUMBERS, Decimal quantities. */
  readonly healthRecoveryPctPerTurnHundredths: number;
  /** A Decimal quantity, in hundredths. */
  readonly exhaustionRecoveryPerTurnHundredths: number;
}

export interface EconomyParametersGdr {
  readonly type: 'EconomyParameters';
  readonly id: string;
  readonly hireCost: number;
  readonly upkeepPerAgent: number;
  /** ECON, Agency income: what an Agent as good as an average new one brings a Turn, and what each level adds. */
  readonly contractingIncomePerAgent: number;
  readonly contractingIncomePerLevel: number;
  readonly baseAgentCap: number;
  readonly baseTransportCap: number;
  readonly baseTrainingCap: number;
  /** ECON, Contracting cap: the Contracting cap once Contracting is unlocked, before any first win raises it. */
  readonly baseContractingCap: number;
  /** ECON, Contracting cap: what each Initiative level won adds to the Contracting cap once Contracting is unlocked. */
  /** ECON, EconomyParameters: the Contracting cap rises at each Initiative operation level, by Faction in order. */
  readonly contractingCapPerInitiativeLevel: readonly number[];
}

export type UpgradeEffect =
  | 'agent_cap'
  | 'transport_cap'
  | 'training_cap'
  | 'training_gain'
  | 'exhaustion_recovery'
  | 'health_recovery';

export interface UpgradeGdr {
  readonly type: 'Upgrade';
  readonly id: string;
  readonly name: string;
  readonly price: number;
  readonly effect: UpgradeEffect;
  /**
   * The Increment in hundredths: a Decimal quantity for a Rate Upgrade, and a whole number, i.e. a multiple of 100,
   * for every other Upgrade; see ECON, Upgrade.
   */
  readonly incrementHundredths: number;
  /** ECON, Upgrade: the most Acquisitions the Agency can have of the Upgrade, or null when it has no such limit. */
  readonly maxAcquisitions: number | null;
}

interface AgencyArchetypeGdr {
  readonly type: 'AgencyArchetype';
  readonly id: string;
  readonly name: string;
}

interface CampaignConfigurationGdr {
  readonly type: 'CampaignConfiguration';
  readonly id: string;
  /** CONFIG, CampaignConfiguration: the display name of the preset. */
  readonly name: string;
  readonly startingMoney: number;
  readonly startingFunding: number;
  /** TURN, Prologue: 1 when campaign creation plays a Prologue, else 0. */
  readonly prologue: number;
}

interface ConfigurationParametersGdr {
  readonly type: 'ConfigurationParameters';
  readonly id: string;
  readonly defaultPreset: string;
}

export interface FactionArchetypeGdr {
  readonly type: 'FactionArchetype';
  readonly id: string;
  readonly name: string;
  /** FACTION, FactionArchetype: how long the Faction stays at the first level; a duration of 0 skips it. */
  readonly initialLastsTurns: readonly [number, number];
}

export interface FactionActivityLevelGdr {
  readonly type: 'FactionActivityLevel';
  readonly id: string;
  readonly name: string;
  /** FACTION, FactionActivityLevel: `null` for a final level; `per_faction` for the first level, at which every
   * Faction starts; a duration of 0 skips the level. */
  readonly lastsTurns: readonly [number, number] | 'per_faction' | null;
  /** FACTION, FactionActivityLevel: `null` for a level without operations. */
  readonly operationEveryTurns: readonly [number, number] | null;
  /** The `level` of a FactionOperationLevel and its weight, in the authored order; empty for a level without operations. */
  readonly operationLevelWeights: readonly (readonly [number, number])[];
  readonly next: string | null;
}

export interface FactionOperationLevelGdr {
  readonly type: 'FactionOperationLevel';
  readonly id: string;
  readonly level: number;
  readonly name: string;
  readonly onWin: { readonly money: number; readonly funding: number };
  /**
   * MISSION, Consequences: the Panic increase, a Decimal quantity in hundredths of a percentage point; the funding
   * change; and whether a `defeat` Effect loses the Campaign (ENDING, Defeat Effect kind).
   */
  readonly onIgnoredOrLost: {
    readonly panicIncreaseHundredths: number;
    readonly funding: number;
    readonly defeat: boolean;
  };
  /** FACTION, Operation level spacing: the fewest Turns between two occurrences of this level, or null for none. */
  readonly minTurnsBetween: number | null;
}

export interface LeadGdr {
  readonly type: 'Lead';
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** The identifier of a FactionArchetype; none for a Lead that concerns no Faction. */
  readonly faction: string | null;
  /** The Required progress, in progress points (INVSTG, LEAD). */
  readonly requiredProgress: number;
  /** LEAD, Lead discovery: the Condition that discovers the Lead; none for a Lead discovered from campaign creation. */
  readonly discoveredWhen: Condition | null;
  /**
   * LEAD, Lead availability: whether the Lead can be investigated again; when omitted, `until_mission_won` for a Lead
   * that creates a Mission site and `never` for one that does not.
   */
  readonly investigateAgain: InvestigateAgain;
  /** LEAD, Completion effect: the Effects of `on_completion`; an Effect kind it does not hold is null or false. */
  readonly onCompletion: {
    /** The MissionSiteArchetype of kind initiative a `create_mission_site` Effect names. */
    readonly createMissionSite: string | null;
    /** Whether an `eliminate_faction` Effect makes the Faction of the Lead Eliminated. */
    readonly eliminateFaction: boolean;
    /** Whether an `unlock_contracting` Effect unlocks Contracting (ECON, Contracting Effect kind). */
    readonly unlockContracting: boolean;
    /** Whether a `win_campaign` Effect wins the Campaign (ENDING, Victory Effect kind). */
    readonly winCampaign: boolean;
  };
}

type InvestigateAgain = 'never' | 'until_mission_won' | 'always';

/**
 * COND, Condition format: a Condition of one Condition kind with its value, or `all`, `any`, or `not` of Conditions.
 * The Condition kinds are `mission_won` and `mission_won_with_enemy` (MISSION) and `lead_completed` (LEAD).
 */
export type Condition =
  | { readonly kind: 'all'; readonly conditions: readonly Condition[] }
  | { readonly kind: 'any'; readonly conditions: readonly Condition[] }
  | { readonly kind: 'not'; readonly condition: Condition }
  | { readonly kind: 'mission_won'; readonly missionSiteArchetype: string }
  | { readonly kind: 'mission_won_with_enemy'; readonly enemyArchetype: string }
  | { readonly kind: 'lead_completed'; readonly lead: string };

interface InvestigationArchetypeGdr {
  readonly type: 'InvestigationArchetype';
  readonly id: string;
  readonly name: string;
}

/** INVSTG, InvestigationParameters. */
export interface InvestigationParametersGdr {
  readonly type: 'InvestigationParameters';
  readonly id: string;
  /**
   * INVSTG, Investigation progress: the progress points that an Agent as good as an average new one makes in a Turn,
   * and what each level adds, in hundredths.
   */
  readonly progressPerAgentHundredths: number;
  readonly progressPerLevelHundredths: number;
  /** The exponent e of the team efficiency n^e / n, read exactly as written. */
  readonly teamEfficiencyExponent: Rational;
  readonly requiredProgressMaxPct: number;
  readonly assessmentThresholdPct: number;
}

export interface MissionSiteArchetypeGdr {
  readonly type: 'MissionSiteArchetype';
  readonly id: string;
  readonly name: string;
  readonly kind: 'initiative' | 'response';
  /** Only for the `initiative` kind: the words naming its first Won Mission, e.g. "first apprehension". */
  readonly firstWinPhrase: string | null;
  readonly expiresInTurns: number;
  /** MISSION, MissionSiteArchetype: the CombatMap on which a Mission at the Mission site is fought. */
  readonly combatMap: string;
  /** MISSION, Team limit: the most Agents that a Mission at the Mission site can have. */
  readonly teamLimit: number;
  /** The identifier of an EnemyArchetype and its count, in the authored order. */
  readonly enemies: readonly (readonly [string, number])[];
  /** What a Won Initiative Mission gives, from its `on_win` Effect list; an absent Effect kind means 0, or false. */
  readonly onWin: {
    readonly money: number;
    readonly funding: number;
    /** A Decimal quantity in hundredths of a percentage point (ENDING, Panic Effect kind). */
    readonly panicReductionHundredths: number;
    readonly eliminateTargetFaction: boolean;
  };
  /** Only for the `response` kind: the `level` of the Faction operation level it serves. */
  readonly operationLevel: number | null;
  /** MISSION, Whether a Mission site can exist: only for the `initiative` kind; none sets no such Condition. */
  readonly canExistWhen: Condition | null;
}

interface MissionArchetypeGdr {
  readonly type: 'MissionArchetype';
  readonly id: string;
  readonly name: string;
}

/** MISSION, ScheduledMissionSite: one Scheduled Mission site that every Campaign meets at the same turn number. */
export interface ScheduledMissionSiteGdr {
  readonly type: 'ScheduledMissionSite';
  readonly id: string;
  /** The turn number of the first Turn in which the Scheduled Mission site is Active, at least 2. */
  readonly turn: number;
  /** The identifier of the FactionArchetype whose Faction is the initiating and the target Faction. */
  readonly faction: string;
  /** The identifier of a MissionSiteArchetype of the `response` kind. */
  readonly missionSiteArchetype: string;
}

interface EndingParametersGdr {
  readonly type: 'EndingParameters';
  readonly id: string;
  readonly defeatAtPanicPct: number;
}

/** COMP, Article categories: a Guide article, a Mechanics article, or a Subject article. */
export type ArticleCategory = 'guide' | 'mechanics' | 'subject';

/** COMP, CompendiumArticle, as authored: Display content only; no game behavior reads it. */
export interface CompendiumArticleGdr {
  readonly type: 'CompendiumArticle';
  readonly id: string;
  readonly category: ArticleCategory;
  /** Only for a Guide article or a Mechanics article. */
  readonly title: string | null;
  /** Templated text. */
  readonly body: string;
  /** Only for a Subject article: the identifier of the GDR the article is about. */
  readonly subject: string | null;
  /** Only for a Mechanics article: its rows, each a `label` and a `text`, both templated text. */
  readonly formulas: readonly { readonly label: string; readonly text: string }[];
  /** The Article terms of the article. */
  readonly terms: readonly string[];
  /** The identifiers of the Compendium articles the article points the Player to. */
  readonly seeAlso: readonly string[];
  /** COMP, CompendiumArticle: the subject Type a Guide or Mechanics article is listed under, or none. */
  readonly listedUnder: string | null;
  /** COMP, CompendiumArticle: the `section` of a Mechanics article, or none. */
  readonly section: string | null;
  /** COMP, CompendiumArticle: the Attribute that a Mechanics article explains, or none. */
  readonly attribute: Attribute | null;
  /** COMP, Article visibility: the Condition that must hold for the article to be Player-visible; none sets none. */
  readonly visibleWhen: Condition | null;
}

/**
 * COMP, Placeholders: one part of a templated text after every Placeholder is replaced: a run of authored text, with
 * `{{` and `}}` replaced by the brace each stands for, or the text that replaces one Placeholder.
 */
export type TemplatePart =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'value'; readonly text: string };

export type ArticleTemplate = readonly TemplatePart[];

/** VIS, Background artwork: Display content only; no game behavior reads it. */
export interface BackgroundArtworkGdr {
  readonly type: 'BackgroundArtwork';
  readonly id: string;
  /** The Detail view that shows the image, by its name in lowercase words joined by underscores, e.g. `missions`. */
  readonly detailView: string;
  /** The image path relative to the Spec repo root, e.g. `assets/images/agents_background.png`. */
  readonly image: string;
  /** A whole number from 0 to 100. */
  readonly opacityPct: number;
}

/** AGENT, NameList: the first names and last names of one nationality, from which Agent names are drawn. */
export interface NameListGdr {
  readonly type: 'NameList';
  readonly id: string;
  readonly name: string;
  readonly weight: number;
  readonly maleFirstNames: readonly string[];
  readonly femaleFirstNames: readonly string[];
  readonly maleLastNames: readonly string[];
  /** The `female_last_names`, or the `male_last_names` of a NameList without them. */
  readonly femaleLastNames: readonly string[];
}

/** TSUM, Special events: the names of the line drawings a point of a Special event may show beside it. */
export type SpecialEventPointIcon = 'agents' | 'support' | 'objective' | 'bubble' | 'records' | 'compendium';

/** TSUM, Special events: a story beat the GUI shows when its trigger is met; Display content only. */
export interface SpecialEventGdr {
  readonly type: 'SpecialEvent';
  readonly id: string;
  /**
   * When the GUI shows it: `campaign_start`, as soon as it first shows a Campaign just created; or `tutorial_intro`,
   * right after it, as TUTOR, Tutorial intro states.
   */
  readonly trigger: 'campaign_start' | 'tutorial_intro';
  readonly title: string;
  /** One paragraph. */
  readonly text: string;
  /** Only for `tutorial_intro`: its points in authored order; empty when it has none. */
  readonly points: readonly {
    readonly heading: string;
    readonly text: string;
    readonly icon: SpecialEventPointIcon;
  }[];
}

/** TUTOR, TutorialBubble, as authored: a Tutorial bubble beside one Tutorial anchor; Display content only. */
export interface TutorialBubbleGdr {
  readonly type: 'TutorialBubble';
  readonly id: string;
  /** One of the Tutorial anchors of TUTOR, Tutorial anchors. */
  readonly anchor: string;
  readonly title: string;
  /** Templated text, whose Placeholders are resolved as in a Compendium article. */
  readonly text: string;
  /** The identifier of the Compendium article its Tutorial note links to, or none. */
  readonly article: string | null;
  /** The Condition that must hold for the bubble to be shown; none sets none. */
  readonly visibleWhen: Condition | null;
}

/** A TutorialBubble as the catalog holds it: with every Placeholder of its `text` replaced. */
export interface CatalogTutorialBubble extends Omit<TutorialBubbleGdr, 'text'> {
  readonly text: ArticleTemplate;
}

/** GUI, Ranks: how good an Agent is; Display content only. */
export interface RankGdr {
  readonly type: 'Rank';
  readonly id: string;
  readonly name: string;
  /** The short name a table shows, e.g. "Jr Agent". */
  readonly abbreviation: string;
  /** The least Average level that earns the Rank, in hundredths. */
  readonly minLevel: number;
  /** The kind of the Rank insignia, or null for a Rank without one. */
  readonly mark: 'chevron' | 'bar' | 'star' | null;
  /** A whole number from 1 to 3, null exactly when `mark` is. */
  readonly count: 1 | 2 | 3 | null;
}

/** TCOMBAT, PieceKind, `shape`: the simple solids a part of a kind of Piece is. */
export const PIECE_SHAPES = ['box', 'cylinder', 'ellipsoid'] as const;

type PieceShapeName = (typeof PIECE_SHAPES)[number];

/** TCOMBAT, PieceKind, `axis`: the directions of the frame of a kind along which a `cylinder` runs. */
export const PIECE_AXES = ['l', 'y', 'w'] as const;

type PieceAxis = (typeof PIECE_AXES)[number];

/** TCOMBAT, PieceMaterial, `pattern`: what the surface of a PieceMaterial shows. */
export const PIECE_PATTERNS = [
  'plain',
  'brick',
  'plaster',
  'concrete',
  'corrugated',
  'metal',
  'wood',
  'planks',
  'crate',
  'sandbag',
  'fabric',
  'leaves',
  'needles',
  'flowers',
  'bark',
  'soil',
  'glass',
  'window',
  'wire_mesh',
  'door',
  'roller_door',
  'shelving',
  'screen',
  'hazard_stripes',
  'grass',
  'asphalt',
  'road_line_we',
  'road_line_ns',
  'road_bars_we',
  'road_bars_ns',
  'rails',
  'tram_rails',
  'paving',
  'dirt',
  'gravel',
  'floorboards',
  'floor_tiles',
  'roof_tiles',
  'sand',
  'cobbles',
  'carpet',
  'adobe',
  'stone',
  'ashlar',
  'rock',
  'straw',
  'awning',
  'rust',
  'camouflage',
  'fronds',
  'cactus',
  'water',
  'books',
] as const;

export type PiecePattern = (typeof PIECE_PATTERNS)[number];

/** TCOMBAT, PieceMaterial, `covers`: what is made of a PieceMaterial. */
export const PIECE_COVERS = ['piece', 'ground', 'roof'] as const;

export type PieceCover = (typeof PIECE_COVERS)[number];

/** TCOMBAT, CombatMap, `roofs`: the shapes of a roof. */
export const ROOF_SHAPES = ['flat', 'gable'] as const;

export type RoofShape = (typeof ROOF_SHAPES)[number];

/** TCOMBAT, PieceMaterial, `breaks_as`: what a PieceMaterial breaks into. */
export const PIECE_RUBBLES = ['masonry', 'wood', 'metal', 'glass', 'foliage', 'soft'] as const;

export type PieceRubble = (typeof PIECE_RUBBLES)[number];

/** A place in the frame of a kind of Piece, `[l, y, w]`, in Voxels, which need not be whole. */
export type PiecePlace = readonly [number, number, number];

/** TCOMBAT, PieceKind: one part of the Voxels of a kind of Piece: a simple solid of one PieceMaterial. */
export interface PiecePartGdr {
  readonly shape: PieceShapeName;
  /** Two opposite corners of the box that bounds the part, `from` with the lesser number along each of the three. */
  readonly from: PiecePlace;
  readonly to: PiecePlace;
  /** For a `cylinder`: the direction along which it runs; null for every other shape. */
  readonly axis: PieceAxis | null;
  /** The shares of its length along `l` and along `w` that the part keeps at its top; null where it does not narrow. */
  readonly taper: readonly [number, number] | null;
  /** The identifier of its PieceMaterial. */
  readonly material: string;
}

/** TCOMBAT, PieceKind, `variants`: another look of a kind of Piece. */
export interface PieceVariantGdr {
  readonly id: string;
  readonly name: string;
  /** For some PieceMaterials of the parts, the PieceMaterial that takes its place, in their authored order. */
  readonly materials: readonly (readonly [string, string])[];
}

/**
 * TCOMBAT, PieceKind: one kind of Piece: where a Piece of it stands, which Voxels it fills, and how it acts on movement
 * and on sight. It has the purpose of a CombatMap.
 */
export interface PieceKindGdr {
  readonly type: 'PieceKind';
  readonly id: string;
  readonly name: string;
  /** `edge` for a kind of Edge piece, or `tiles` for a kind of Tile object. */
  readonly standsOn: 'edge' | 'tiles';
  /**
   * For a kind of Tile object: how many Tiles it fills from west to east and from north to south while it is not
   * turned, 1 by 1 where the GDR gives none; null for a kind of Edge piece.
   */
  readonly size: readonly [number, number] | null;
  /** For a kind of Edge piece: whether a Combatant passes it; null for a kind of Tile object. */
  readonly movement: 'open' | 'blocked' | null;
  /** Whether it hides what lies behind it. */
  readonly sight: 'open' | 'blocked';
  /** Whether the Tactical AI takes a Piece of the kind for one that shelters. */
  readonly shelters: boolean;
  /** For a Door: the identifier of the kind that a Piece of this kind is once it is opened; null otherwise. */
  readonly opensAs: string | null;
  /** The parts that make up its Voxels, at least one. */
  readonly parts: readonly PiecePartGdr[];
  /** The other looks the kind comes in. */
  readonly variants: readonly PieceVariantGdr[];
}

/** TCOMBAT, PieceMaterial: what a Voxel is made of. It has the purpose of a CombatMap. */
export interface PieceMaterialGdr {
  readonly type: 'PieceMaterial';
  readonly id: string;
  readonly name: string;
  /** What is made of it: the parts of a PieceKind, the ground of a Tile, or a roof; `piece` where the GDR gives none. */
  readonly covers: PieceCover;
  /** Whether a Voxel of it stops a shot. */
  readonly stopsShots: boolean;
  /** Its colour, as `#` and six hexadecimal digits. */
  readonly color: string;
  readonly pattern: PiecePattern;
  readonly breaksAs: PieceRubble;
}

/** TCOMBAT, CombatMap, `ground_materials`: what one character of `ground` stands for. */
export interface CombatMapGroundMaterial {
  /** The character, a letter or a digit. */
  readonly letter: string;
  /** The identifier of a PieceMaterial that covers `ground`. */
  readonly material: string;
}

/** TCOMBAT, CombatMap, `roofs`: one roof. */
export interface CombatMapRoof {
  readonly shape: RoofShape;
  /** The Tile at its north-west corner. */
  readonly x: number;
  readonly y: number;
  /** How many Tiles it covers from west to east, and from north to south. */
  readonly width: number;
  readonly depth: number;
  /** The identifier of a PieceMaterial that covers `roof`. */
  readonly material: string;
}

/** TCOMBAT, CombatMap, `edge_pieces`: what one character of `north_edges` and `west_edges` stands for. */
export interface CombatMapEdgePiece {
  /** The character, a letter or a digit. */
  readonly letter: string;
  /** The identifier of a PieceKind of Edge piece. */
  readonly kind: string;
  /** The `id` of a variant of that kind, or null where the Edge piece has none. */
  readonly variant: string | null;
}

/** TCOMBAT, CombatMap, `objects`: one Tile object. */
export interface CombatMapObject {
  /** The identifier of a PieceKind of Tile object. */
  readonly kind: string;
  /** The Tile at the north-west corner of the Tiles it fills. */
  readonly x: number;
  readonly y: number;
  /** The quarter turns by which it is turned, clockwise as seen from above: 0 where it is not turned. */
  readonly turns: 0 | 1 | 2 | 3;
  /** The `id` of a variant of its kind, or null where it has none. */
  readonly variant: string | null;
}

/**
 * TCOMBAT, CombatMap: a Combat map the Game build offers, with its Edge pieces and its Starting areas drawn as text,
 * one character for each Edge or Tile, and its Tile objects listed; Display content, read by no rule of a Campaign.
 * Whether it draws a valid Combat map is checked where the Combat map is built from it, in the engine.
 */
export interface CombatMapGdr {
  readonly type: 'CombatMap';
  readonly id: string;
  readonly name: string;
  /** The number of Tiles from west to east. */
  readonly width: number;
  /** The number of Tiles from north to south. */
  readonly height: number;
  /** What each character of `northEdges` and `westEdges` stands for, in the authored order. */
  readonly edgePieces: readonly CombatMapEdgePiece[];
  /** `height` + 1 texts of `width` characters: the north Edges of each row, and last the south ones of the last row. */
  readonly northEdges: readonly string[];
  /** `height` texts of `width` + 1 characters: the west Edges of each row, and last its east Edge. */
  readonly westEdges: readonly string[];
  /** `height` texts of `width` characters: the Starting area each Tile belongs to. */
  readonly startingAreas: readonly string[];
  /** The Tile objects, in the authored order. */
  readonly objects: readonly CombatMapObject[];
  /** What each character of `ground` stands for, in the authored order. */
  readonly groundMaterials: readonly CombatMapGroundMaterial[];
  /** `height` texts of `width` characters: the ground of each Tile; null where the GDR gives none, so every Tile is bare. */
  readonly ground: readonly string[] | null;
  /** The roofs, in the authored order. */
  readonly roofs: readonly CombatMapRoof[];
}

/** MAPGEN, Parcel kinds: what a Parcel becomes. A Biome draws every one but the Road from its `parcels`. */
export const PARCEL_KINDS = ['road', 'building', 'yard', 'open_ground', 'plaza'] as const;

export type ParcelKind = (typeof PARCEL_KINDS)[number];

/** MAPGEN, Biomes, Sites: where in a Parcel a Piece or a ground PieceMaterial goes. */
export const BIOME_SITES = [
  'road',
  'roadside',
  'facade',
  'entrance',
  'floor',
  'interior',
  'enclosure',
  'gate',
  'yard',
  'open_ground',
  'barricade',
  'plaza',
] as const;

export type BiomeSite = (typeof BIOME_SITES)[number];

/** MAPGEN, Biomes, Sites: the Sites that have ground. */
export const GROUND_SITES = ['road', 'roadside', 'floor', 'yard', 'open_ground', 'plaza'] as const;

export type GroundSite = (typeof GROUND_SITES)[number];

/** MAPGEN, Biomes, Sites: the Sites of Tile objects. */
export const TILE_OBJECT_SITES = ['road', 'roadside', 'interior', 'yard', 'open_ground', 'plaza'] as const;

export type TileObjectSite = (typeof TILE_OBJECT_SITES)[number];

/**
 * MAPGEN, Biomes: a kind of place that a generated Combat map shows, e.g. a desert village: the ground, the Pieces,
 * the Walls, and the roofs that the Map generator uses there, each for its Sites. Display content, read by no rule of
 * a Campaign.
 */
export interface BiomeGdr {
  readonly type: 'Biome';
  readonly id: string;
  readonly name: string;
  /** How often each Parcel kind other than the Road is drawn, in the authored order. */
  readonly parcels: readonly { readonly kind: Exclude<ParcelKind, 'road'>; readonly weight: number }[];
  /** How many Tiles wide a road is, not counting its Roadsides. */
  readonly roadWidth: number;
  /** How many Tiles of Roadside run along each side of a road. */
  readonly roadsideWidth: number;
  /** The ground of each Site that has ground, in the authored order. */
  readonly ground: readonly {
    readonly site: GroundSite;
    readonly material: string;
    readonly weight: number;
  }[];
  /** The looks of the outer Walls of a Building: a variant of the Wall, null for `standard`. */
  readonly walls: readonly { readonly variant: string | null; readonly weight: number }[];
  /** The looks of the Walls between the rooms of a Building. */
  readonly innerWalls: readonly { readonly variant: string | null; readonly weight: number }[];
  /** The roofs of a Building. */
  readonly roofs: readonly {
    readonly shape: RoofShape;
    readonly material: string;
    readonly weight: number;
  }[];
  /** The Pieces of each Site that has Pieces, in the authored order. */
  readonly pieces: readonly {
    readonly site: Exclude<BiomeSite, 'floor'>;
    readonly kind: string;
    /** The variant its Pieces show, null for the kind without one, `standard` in the GDR. */
    readonly variant: string | null;
    /** Whether the entry names no variant, so that each of its Pieces shows any look of the kind, each as often. */
    readonly anyLook: boolean;
    readonly weight: number;
  }[];
  /** How much of each Site of Tile objects they fill, in percent; a Site without an entry has none. */
  readonly fill: readonly { readonly site: TileObjectSite; readonly percent: number }[];
}

export type AnyGdr =
  | AgentArchetypeGdr
  | AgentParametersGdr
  | WeaponGdr
  | ArmorGdr
  | AmmoTypeGdr
  | EquipmentParametersGdr
  | EnemyArchetypeGdr
  | CombatParametersGdr
  | CombatRatingParametersGdr
  | OddsModelGdr
  | AftermathModelGdr
  | QuickCombatModelGdr
  | QuickCombatGroundGdr
  | RecoveryParametersGdr
  | EconomyParametersGdr
  | UpgradeGdr
  | AgencyArchetypeGdr
  | CampaignConfigurationGdr
  | ConfigurationParametersGdr
  | FactionArchetypeGdr
  | FactionActivityLevelGdr
  | FactionOperationLevelGdr
  | LeadGdr
  | InvestigationArchetypeGdr
  | InvestigationParametersGdr
  | MissionSiteArchetypeGdr
  | MissionArchetypeGdr
  | ScheduledMissionSiteGdr
  | EndingParametersGdr
  | CompendiumArticleGdr
  | BackgroundArtworkGdr
  | SpecialEventGdr
  | TutorialBubbleGdr
  | RankGdr
  | NameListGdr
  | CombatMapGdr
  | PieceKindGdr
  | PieceMaterialGdr
  | BiomeGdr
  | WeaponHandlingGdr
  | ExplosiveGdr
  | TacticalCombatParametersGdr
  | TacticalAiParametersGdr
  | AttributeParametersGdr
  | TacticalCombatTeamGdr
  | TacticalDetectionParametersGdr
  | TacticalStrainParametersGdr;

/** TCOMBAT, Explosive, `delivery`: how an Explosive gets to its Blast point. */
export const DELIVERIES = ['thrown', 'launched', 'set'] as const;

export type Delivery = (typeof DELIVERIES)[number];

/** TCOMBAT, Explosive, `blast`: how the flight and the Blast of an Explosive look and sound. */
export const BLAST_LOOKS = ['frag', 'incendiary', 'rocket', 'charge', 'flash'] as const;

export type BlastLook = (typeof BLAST_LOOKS)[number];

/**
 * TCOMBAT, Explosive: what a Tactical combat reads of one Explosive. Each time is a whole number of Ticks, and each
 * radius is in hundredths of a Tile, e.g. a `breach_radius` of 1.15 is 115.
 */
export interface ExplosiveGdr {
  readonly type: 'Explosive';
  readonly id: string;
  readonly name: string;
  readonly delivery: Delivery;
  /** The greatest distance, in Tiles, of the Tile it is sent to; null exactly when `delivery` is `set`. */
  readonly range: number | null;
  /** How long its Release lasts. */
  readonly releaseTime: number;
  /** The time it flies for each Tile of the distance flown; null exactly when `delivery` is `set`. */
  readonly flightTime: number | null;
  /** The time from the end of its flight to its Blast. */
  readonly fuse: number;
  /** The distance within which its Blast breaks Voxel columns, in hundredths of a Tile. */
  readonly breachRadius: number;
  /** The distance within which its Blast harms Combatants, in hundredths of a Tile. */
  readonly blastRadius: number;
  /** The damage outcome of its Blast for a Combatant at the Blast point that it reaches whole. */
  readonly damage: number;
  /** The Stun of its Blast for a Combatant at the Blast point that it reaches whole; null for one that stuns nobody. */
  readonly stun: number | null;
  /** Its weight, in hundredths of a kilogram. */
  readonly weight: number;
  /** The distance within which its Blast leaves flames, in hundredths of a Tile; null for one that leaves none. */
  readonly burnRadius: number | null;
  /** How long those Tiles burn; null exactly when `burnRadius` is. */
  readonly burnTime: number | null;
  readonly blast: BlastLook;
  /** COMBAT, Combat rating of a Weapon: that of the Standard Agent when they carry one of these too. */
  readonly combatRating: number;
  /** EQUIP, Item: the money one costs; null for an Explosive that is no Item. */
  readonly price: number | null;
  /** EQUIP, Unlocked Items: as for a Weapon. */
  readonly unlockedBy: readonly string[] | null;
}

/** TCOMBAT, Glossary, Shot type: the six ways a Combatant shoots, in the order the specification lists them. */
export const SHOT_TYPES = ['hipShot', 'snapShot', 'aimedShot', 'scopedShot', 'burst', 'fullAuto'] as const;

export type ShotType = (typeof SHOT_TYPES)[number];

/** TCOMBAT, WeaponHandling: the value of `shot_types` that names each Shot type. */
export const SHOT_TYPE_KEYS: Readonly<Record<ShotType, string>> = {
  hipShot: 'hip_shot',
  snapShot: 'snap_shot',
  aimedShot: 'aimed_shot',
  scopedShot: 'scoped_shot',
  burst: 'burst',
  fullAuto: 'full_auto',
};

/**
 * TCOMBAT, WeaponHandling: what a Tactical combat reads of one Weapon. Each time is a whole number of Ticks, and each
 * Spread, the `kick`, the `tracking`, and the `weight` are in hundredths, e.g. a `best_spread` of 1.5 is 150.
 */
export interface WeaponHandlingGdr {
  readonly type: 'WeaponHandling';
  readonly id: string;
  /** The Weapon it is the Weapon handling of; no two are of one Weapon. */
  readonly weapon: string;
  readonly raise: number;
  readonly lower: number;
  readonly recover: number;
  /** The Spread of the Weapon when it is not settled, in hundredths of a degree. */
  readonly startSpread: number;
  /** The Spread below which no Aim brings the Weapon, in hundredths of a degree. */
  readonly bestSpread: number;
  /** The time of an Aim in which the part of the Spread above the best halves. */
  readonly aimHalfTime: number;
  /** What a Fire widens the Spread by, in hundredths of a degree. */
  readonly kick: number;
  /** The crossing at which an Aim narrows the Spread at half its pace, in hundredths of a degree for each Time Unit. */
  readonly tracking: number;
  /** The distance within which the Tactical AI brings the Weapon to bear: a whole number of Tiles. */
  readonly range: number;
  /**
   * The Shot types the Weapon offers, in the order the specification lists the Shot types; none for a Weapon with which
   * nobody shoots, e.g. a Knife, whose other values of a shot then mean nothing.
   */
  readonly shotTypes: readonly ShotType[];
  /**
   * TCOMBAT, Shot cost: how much time each of those Shot types takes of a Phase, in the order of `shotTypes`; null
   * for a Weapon handling given as a value that names none.
   */
  readonly shotCosts: readonly number[] | null;
  /** TCOMBAT, Magazine: how many Fires a full Magazine of the Weapon holds; 0 for one with which nobody shoots. */
  readonly magazine: number;
  /** How long a Refill of the Weapon lasts. */
  readonly refillTime: number;
  /** How many Fires one Refill adds to the Magazine; null for a Weapon whose Refill fills all of it. */
  readonly refillFires: number | null;
  /** How many shots one Fire of the Weapon makes; null for a Weapon that makes one. */
  readonly pellets: number | null;
  /** The least Spread of each of those shots, in hundredths of a degree; null exactly when `pellets` is. */
  readonly pelletSpread: number | null;
  /** The weight of the Weapon, in hundredths of a kilogram. */
  readonly weight: number;
  /** The weapon damage of a Blow with the Weapon; null for one with which it is that of the TacticalCombatParameters. */
  readonly blowDamage: number | null;
}

/** TCOMBAT, TacticalCombatParameters, Step type: how fast the Steps of one Step type go, and what they leave. */
export interface StepTypeGdr {
  /** The pace of the Step type, as a share of the Standard pace, in hundredths. */
  readonly pace: number;
  /** The Unsteadiness that a Step of the Step type leaves, in hundredths. */
  readonly unsteadiness: number;
}

/** TCOMBAT, TacticalCombatParameters, Shot type: the two numbers in which the Shot types differ. */
interface ShotTypeGdr {
  /** How long the Aim of the Shot type lasts, in `aim_half_time`s of the Weapon handling. */
  readonly aim: number;
  /** How many Fires follow that Aim. */
  readonly fires: number;
}

/**
 * TCOMBAT, TacticalCombatParameters: what a level of an Attribute comes to, how long a Tactical action lasts, and what
 * widens and narrows a Spread whatever the Weapon. Each time is a whole number of Ticks, and each level, each distance,
 * each factor, and each angle is in hundredths.
 */
export interface TacticalCombatParametersGdr {
  readonly type: 'TacticalCombatParameters';
  readonly id: string;
  /** The level of an Attribute at which every number of a Weapon and of an Explosive holds as authored. */
  readonly exactLevel: number;
  /** By how much each level below it makes a Spread, a Throw scatter, and a time greater. */
  readonly lowLevelPenalty: number;
  /** The Health of each level of Toughness, a whole number. */
  readonly healthPerLevel: number;
  /** How many levels of Shooting accuracy, Throwing accuracy, and Melee skill the loss of all Health would take. */
  readonly woundLevels: number;
  /** The Standard pace of a Speed of 0, in Tiles for each Time Unit, and what each level of Speed adds. */
  readonly standardPace: number;
  readonly standardPacePerLevel: number;
  /** The Throw range of a Strength of 0, in Tiles, and what each level of Strength adds. */
  readonly throwRange: number;
  readonly throwRangePerLevel: number;
  /** How many times as well as one of a level lower somebody strikes. */
  readonly strikeGrowth: number;
  /** The Sight range of a Perception of 0, in Tiles, and what each level of Perception adds. */
  readonly sightRange: number;
  readonly sightRangePerLevel: number;
  /** The Cautious step, the Standard step, and the Sprint step. */
  readonly cautiousStep: StepTypeGdr;
  readonly standardStep: StepTypeGdr;
  readonly sprintStep: StepTypeGdr;
  /** What opening a Door adds to its Step. */
  readonly doorOpeningTime: number;
  /** How long 45° of a Rotation last. */
  readonly rotationTime: number;
  /** How long a Kneel, a Stand up, and a Lean out or a Lean back last. */
  readonly kneelTime: number;
  readonly standUpTime: number;
  readonly leanTime: number;
  /** The share of a whole Raise, and of a whole Lower, that lies between a lowered weapon and one at the hip, in hundredths. */
  readonly hipRaiseShare: number;
  /** The six Shot types. */
  readonly shotTypes: Readonly<Record<ShotType, ShotTypeGdr>>;
  /** The time of each Fire of a Shot type after its first. */
  readonly burstInterval: number;
  /** The degrees to either side of its target that a shooter sees during the Aim of a Scoped shot, in hundredths. */
  readonly scopedSightAngle: number;
  /** The share of their Health at or below which a Combatant is Incapacitated, in hundredths. */
  readonly incapacitatedHealthShare: number;
  /** What the pace of the Aim of a Kneeling shooter is multiplied by, in hundredths. */
  readonly kneelingAimFactor: number;
  /** What the `kick` of the Fire of a Kneeling shooter is multiplied by, in hundredths. */
  readonly kneelingKickFactor: number;
  /** What the Firing cone of the shot of an Unseen attacker is multiplied by, in hundredths. */
  readonly unseenAttackerSpread: number;
  /** What the Firing cone of a shot at a Combatant that is not Spotted is multiplied by, in hundredths. */
  readonly unspottedSpread: number;
  /** The time in which the part of an Unsteadiness above 1 halves. */
  readonly unsteadinessHalfTime: number;
  /** How long a Blow lasts. */
  readonly blowTime: number;
  /** The weapon damage that a Blow which hits counts as. */
  readonly blowDamage: number;
  /** The Throw scatter reach for each Tile of the distance thrown, in hundredths. */
  readonly throwScatter: number;
  /** The time from one burn of a Combatant on a Burning Tile to the next. */
  readonly burnInterval: number;
  /** The damage outcome of a burn. */
  readonly burnDamage: number;
  /** How long a Tile burns before a Door on one of its Edges burns through. */
  readonly doorBurnTime: number;
  /** How much time each Combatant has in a Phase of a Turn-based Tactical combat. */
  readonly phaseTime: number;
  /** For how many Combat rounds flames burn in a Turn-based Tactical combat, that in which they start included. */
  readonly burnRounds: number;
  /** The share, in hundredths, of a Phase that a Combatant whom opponents had Ducking has when it starts. */
  readonly duckingTimeShare: number;
  /** How many times what the Combatant that acts has an opponent must have to answer it, in hundredths. */
  readonly reactionLead: number;
  /** A Tactical combat that reaches this time ends Retreated. */
  readonly timeLimit: number;
}

/**
 * TAI, TacticalAiParameters: the numbers by which the Tactical AI decides that are open to tuning by hand. Each time is
 * a whole number of Ticks, each distance a whole number of Tiles, and each weight in hundredths.
 */
export interface TacticalAiParametersGdr {
  readonly type: 'TacticalAiParameters';
  readonly id: string;
  /** The time from something happening to the decision it brings. */
  readonly reactionDelay: number;
  /** That time when the opponent who brought it stands on a Tile that does not lie in front of the Combatant. */
  readonly unseenReactionDelay: number;
  /** The longest time from one decision of a Combatant to the next. */
  readonly rethinkTime: number;
  /** How far from where they were told to be a Combatant is there still. */
  readonly holdRadius: number;
  /** What hitting an opponent who is not Spotted counts, as a share of hitting one who is: from 0 to 1. */
  readonly unspottedWeight: number;
  /** What it counts for, as Health, that shots bring somebody all the way to their Ducking threshold. */
  readonly duckingValue: number;
  /** What a point of Stun counts for, as Health. */
  readonly stunWeight: number;
  /** How much the chance that a shot hits one of the others of the shooter's side weighs against its Hit chance. */
  readonly friendlyFireWeight: number;
  /** How many burns a Blast value counts for an opponent whom the flames of the Blast would catch: a whole number from 0 to 20. */
  readonly expectedBurns: number;
  /** The fewest Explosive tokens a side holds at Begin: a whole number. */
  readonly leastExplosiveTokens: number;
  /** How many Combatants of a side give it one Explosive token at Begin, beyond the fewest: a whole number of at least 1. */
  readonly combatantsPerExplosiveToken: number;
  /** The time from the Release of an Explosive to when its Explosive token comes back. */
  readonly explosiveTokenTime: number;
  /** What a Blast value counts, as Health, for an opponent whose cover the Blast would bring down. */
  readonly coverValue: number;
  /** About how many Combatants a Fire team has: a whole number from 1 to 20. */
  readonly planTeamSize: number;
  /** How far apart the Goal Tiles of the Fire teams of a side lie at the most. */
  readonly planTeamDistance: number;
  /** How long after an opponent was last seen or heard their side goes from fighting them to looking for them. */
  readonly lostContactTime: number;
}

/** ATTR, The twelve Attributes: in the order of their table. */
export const ATTRIBUTES = [
  'toughness',
  'strength',
  'speed',
  'endurance',
  'shootingAccuracy',
  'throwingAccuracy',
  'meleeSkill',
  'stealth',
  'perception',
  'composure',
  'willpower',
  'reflexes',
] as const;

export type Attribute = (typeof ATTRIBUTES)[number];

/** ATTR, AttributeParameters: what the levels of an Attribute cost, and what brings the Attribute points. */
export interface AttributeParametersGdr {
  readonly type: 'AttributeParameters';
  readonly id: string;
  /** The Attribute points from level 0 to level 1: a whole number of at least 1. */
  readonly levelCost: number;
  /** How many times what the level before it cost each further level costs, in hundredths. */
  readonly levelCostGrowth: number;
  /**
   * The Attribute points, each a whole number, that a Mission brings to each Attribute of an Agent who survives it: those
   * of their first Mission, of their second, and so on; the last one holds for every later Mission too.
   */
  readonly missionPoints: readonly number[];
}

/** ATTR, TacticalCombatTeam, `side`: the two sides of a Tactical combat. */
export const COMBATANT_SIDES = ['agents', 'enemies'] as const;

export type CombatantSide = (typeof COMBATANT_SIDES)[number];

/**
 * ATTR, Combatant archetype: the AgentArchetype or an EnemyArchetype as a Tactical combat reads it, i.e. one kind of
 * Combatant with their level and what they carry. An Agent has no Terror, and nobody gives them Explosives.
 */
export interface CombatantArchetype {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly side: CombatantSide;
  /** Their level in each of the twelve Attributes, in hundredths; of an Agent, that of an average new one. */
  readonly level: number;
  /** The points of Morale damage that the first sight of such a Combatant does: a whole number from 0 to 100. */
  readonly terror: number;
  readonly weapon: string;
  readonly armor: string;
  /** How many of which Explosives they carry, each from 1 to 9, by the identifier of the Explosive. */
  readonly explosives: Readonly<Record<string, number>>;
}

/** ATTR, TacticalCombatTeam: how many Combatants of one kind, and what they have in place of what that gives. */
export interface TacticalCombatTeamRowGdr {
  readonly archetype: string;
  /** At least 1. */
  readonly count: number;
  /** The level of each of them in all twelve Attributes, in hundredths; null for that of the Combatant archetype. */
  readonly level: number | null;
  /** What they carry; null for what the Combatant archetype gives. */
  readonly weapon: string | null;
  readonly armor: string | null;
  readonly explosives: Readonly<Record<string, number>> | null;
}

/** ATTR, TacticalCombatTeam: a team of Combatants, in the order of its side. */
export interface TacticalCombatTeamGdr {
  readonly type: 'TacticalCombatTeam';
  readonly id: string;
  readonly name: string;
  readonly side: CombatantSide;
  readonly combatants: readonly TacticalCombatTeamRowGdr[];
}

/**
 * TDETECT, TacticalDetectionParameters: how well the Combatants of a Tactical combat see and hear. Each number but
 * `contactTime` is in hundredths.
 */
export interface TacticalDetectionParametersGdr {
  readonly type: 'TacticalDetectionParameters';
  readonly id: string;
  /**
   * The Noticing distance, in Tiles, of a Step of each Step type, the first of them that of a Combatant who makes none
   * as well, where the Stealth of the one and the Perception of the other are equal.
   */
  readonly cautiousNoticingDistance: number;
  readonly standardNoticingDistance: number;
  readonly sprintNoticingDistance: number;
  /** What each level of Perception above the Stealth of the other adds to it, in Tiles. */
  readonly noticingDistancePerLevel: number;
  /** How far to the side, in degrees, a Combatant looks for certain, and over how many more that falls to nothing. */
  readonly certainAngle: number;
  readonly angleFade: number;
  /** The distance, in Tiles, up to which neither the side nor cover hides, and that from which the side does in full. */
  readonly closeDistance: number;
  readonly sideDistance: number;
  /** The Hiding distance of a Perception of 0, in Tiles, and what each level of Perception adds. */
  readonly hidingDistance: number;
  readonly hidingDistancePerLevel: number;
  /** How far off, in Tiles, each of these is heard, where the Stealth and the Perception are equal. */
  readonly fireNoise: number;
  readonly sprintNoise: number;
  readonly standardNoise: number;
  readonly cautiousNoise: number;
  readonly doorNoise: number;
  readonly blowNoise: number;
  /** What each level of Stealth above the Perception of the other takes off a Noise other than that of a shot. */
  readonly noisePerLevel: number;
  /** How long a side keeps a Contact of a Combatant that it neither sees nor hears: a whole number of Ticks. */
  readonly contactTime: number;
}

/**
 * TSTRAIN, TacticalStrainParameters: how hard a Tactical combat is on its Combatants. Each number is in hundredths
 * but for `exhaustionFree`, `collapseExhaustion`, the three weights, and `blowStun`, which are whole numbers, and
 * `unnervedTime`, a whole number of Ticks.
 */
export interface TacticalStrainParametersGdr {
  readonly type: 'TacticalStrainParameters';
  readonly id: string;
  /** The weight, in kilograms, that each level of Strength carries with ease. */
  readonly carryingCapacity: number;
  /** The weight of each point of effective armor. */
  readonly armorWeight: number;
  /** What is left at the least of the pace of somebody who carries too much: more than 0 and at most 1. */
  readonly leastPace: number;
  /** For each level of Endurance: the Energy capacity, and what comes back in each Time Unit. */
  readonly energyCapacity: number;
  readonly energyRecovery: number;
  /** The Energy of a straight Sprint step, of a throw, and of a Blow. */
  readonly sprintEnergy: number;
  readonly throwEnergy: number;
  readonly blowEnergy: number;
  readonly windedShare: number;
  /** The exhaustion that each point of Energy taken, and each Time Unit, adds. */
  readonly exertionExhaustion: number;
  readonly fightExhaustion: number;
  readonly exhaustionFree: number;
  readonly recoveryLoss: number;
  /** The Morale damage of each point of exhaustion above `exhaustionFree`, as long as the exhaustion lasts. */
  readonly exhaustionMoraleDamage: number;
  /** The exhaustion at which a Combatant is Incapacitated. */
  readonly collapseExhaustion: number;
  /** The Composure damage of a shot that hits; one that passes does evenly less up to the radius, in Tiles. */
  readonly shotComposureDamage: number;
  readonly composureDamageRadius: number;
  readonly blastComposureDamage: number;
  /** How many times the `blast_radius` of an Explosive the Composure damage of its Blast reaches. */
  readonly blastReach: number;
  /** What of the Composure damage of a shot counts for somebody who is Ducking already: from 0 to 1. */
  readonly duckingComposureShare: number;
  /** The Ducking threshold of each level of Composure. */
  readonly duckingThreshold: number;
  /** The share of the Ducking threshold down to which somebody who is Ducking stays so. */
  readonly duckingEnd: number;
  /** The percent of the Ducking threshold by which Composure damage fades in each Time Unit. */
  readonly composureFade: number;
  /** By how much a Spread is wider, and a Step longer, at the Ducking threshold. */
  readonly duckingSpread: number;
  readonly duckingSlowdown: number;
  /** The Morale damage that a fall does the side of the fallen, together and to each at the most. */
  readonly fallMoraleDamage: number;
  readonly fallMoraleDamageMost: number;
  /** What the fall of an opponent takes off the Morale damage of a side, together and of each at the most. */
  readonly winMoraleDamage: number;
  readonly winMoraleDamageMost: number;
  /** The Morale damage of the loss of all Health. */
  readonly woundMoraleDamage: number;
  /** The Nerve threshold of each level of Willpower. */
  readonly nerveThreshold: number;
  readonly unnervedTime: number;
  /** The share of the Nerve threshold that is left at the most once somebody has their nerve back. */
  readonly rallyShare: number;
  readonly freezingWeight: number;
  readonly fleeingWeight: number;
  readonly firingWildlyWeight: number;
  readonly blowStun: number;
  readonly stunFade: number;
  readonly wakingShare: number;
}

/**
 * A Compendium article as the catalog holds it: with its displayed title, the Type of its subject, and every
 * Placeholder of its templated texts replaced. Its Article links depend on the World state and are found when the
 * article is read; see COMP, Article resolution.
 */
export interface CatalogCompendiumArticle {
  readonly type: 'CompendiumArticle';
  readonly id: string;
  readonly category: ArticleCategory;
  /** COMP, Displayed title: the `title`, or the `name` of the subject of a Subject article. */
  readonly title: string;
  /** Only for a Subject article: the identifier of the GDR the article is about. */
  readonly subject: string | null;
  /** The Type of the subject GDR, e.g. `EnemyArchetype`; absent for a Guide article or a Mechanics article. */
  readonly subjectType: Exclude<AnyGdr['type'], 'CompendiumArticle'> | null;
  readonly body: ArticleTemplate;
  readonly formulas: readonly { readonly label: ArticleTemplate; readonly text: ArticleTemplate }[];
  readonly terms: readonly string[];
  readonly seeAlso: readonly string[];
  /** COMP, CompendiumArticle: the `listed_under` subject Type, or none. */
  readonly listedUnder: string | null;
  /** COMP, CompendiumArticle: the `section`, or none. */
  readonly section: string | null;
  /** COMP, CompendiumArticle: the `attribute`, or none. */
  readonly attribute: Attribute | null;
  /** COMP, Article visibility: the `visible_when` Condition, or none. */
  readonly visibleWhen: Condition | null;
}

/** VARIANT, Groups of values: a value of a GDR as its YAML file holds it, with a decimal as a plain number. */
export type GroupValue = null | boolean | number | string | readonly GroupValue[] | GroupValues;

/** The values of a group, or of a property that holds others, by their names. */
export interface GroupValues {
  readonly [name: string]: GroupValue;
}

/** Some groups of values by their names, e.g. `weapons.basic_pistol`, each with those of its values that are named. */
export type ValueGroups = Readonly<Record<string, GroupValues>>;

/** VARIANT: the part of a Variant that the rules of the game read. It is plain data, so a Combat keeps it. */
export interface RulesVariant {
  readonly name: string;
  /** What is otherwise than in the game; everything else is as there. */
  readonly values: ValueGroups;
  /** VARIANT, Cheats, Always hitting: the side whose every shot goes where it is aimed. */
  readonly alwaysHit?: CombatantSide;
}

/** The GDRs of one Game build, validated and resolved. */
export interface GdrCatalog {
  /** VARIANT: the one whose values are in this catalog; absent in that of the game as it is. */
  readonly variant?: RulesVariant;
  readonly agentArchetype: AgentArchetypeGdr;
  readonly agentParameters: AgentParametersGdr;
  readonly combatParameters: CombatParametersGdr;
  readonly combatRatingParameters: CombatRatingParametersGdr;
  readonly oddsModel: OddsModelGdr;
  readonly aftermathModel: AftermathModelGdr;
  readonly quickCombatModel: QuickCombatModelGdr;
  /** QCOMBAT, QuickCombatGround: by the `id` of their Combat map. */
  readonly quickCombatGrounds: ReadonlyMap<string, QuickCombatGroundGdr>;
  readonly recoveryParameters: RecoveryParametersGdr;
  readonly economy: EconomyParametersGdr;
  readonly agencyArchetype: AgencyArchetypeGdr;
  readonly investigationArchetype: InvestigationArchetypeGdr;
  readonly investigationParameters: InvestigationParametersGdr;
  readonly missionArchetype: MissionArchetypeGdr;
  readonly endingParameters: EndingParametersGdr;
  readonly configurationParameters: ConfigurationParametersGdr;
  readonly weapons: ReadonlyMap<string, WeaponGdr>;
  readonly armors: ReadonlyMap<string, ArmorGdr>;
  /** COMBAT, AmmoType: every AmmoType, in Game build order. */
  readonly ammoTypes: ReadonlyMap<string, AmmoTypeGdr>;
  /** EQUIP, EquipmentParameters: the GDR `equipment`. */
  readonly equipment: EquipmentParametersGdr;
  readonly enemyArchetypes: ReadonlyMap<string, EnemyArchetypeGdr>;
  readonly upgrades: readonly UpgradeGdr[];
  readonly campaignConfigurations: readonly CampaignConfigurationGdr[];
  readonly factionArchetypes: readonly FactionArchetypeGdr[];
  readonly factionActivityLevels: ReadonlyMap<string, FactionActivityLevelGdr>;
  readonly factionOperationLevels: readonly FactionOperationLevelGdr[];
  readonly leads: readonly LeadGdr[];
  readonly missionSiteArchetypes: readonly MissionSiteArchetypeGdr[];
  /** MISSION, Scheduled Mission site creation: every ScheduledMissionSite, in Game build order. */
  readonly scheduledMissionSites: readonly ScheduledMissionSiteGdr[];
  /** COMP: every Compendium article, in Game build order, i.e. in the ascending order of their identifiers. */
  readonly compendiumArticles: readonly CatalogCompendiumArticle[];
  /** VIS, Background artwork: every BackgroundArtwork, in Game build order. */
  readonly backgroundArtworks: readonly BackgroundArtworkGdr[];
  /** TSUM, Special events: every SpecialEvent, in Game build order. */
  readonly specialEvents: readonly SpecialEventGdr[];
  /** TUTOR, TutorialBubble: every TutorialBubble, in Game build order. */
  readonly tutorialBubbles: readonly CatalogTutorialBubble[];
  /** GUI, Ranks: every Rank, highest `min_level` first. */
  readonly ranks: readonly RankGdr[];
  /** AGENT, NameList: every NameList, in Game build order. */
  readonly nameLists: readonly NameListGdr[];
  /** TCOMBAT, CombatMap: every CombatMap, in the order of their identifiers. */
  readonly combatMaps: readonly CombatMapGdr[];
  /** TCOMBAT, PieceKind: every PieceKind, in the order of their identifiers. */
  readonly pieceKinds: readonly PieceKindGdr[];
  /** TCOMBAT, PieceMaterial: every PieceMaterial, in their authored order. */
  readonly pieceMaterials: readonly PieceMaterialGdr[];
  /** MAPGEN, Biomes: every Biome, in the order of their identifiers. */
  readonly biomes: readonly BiomeGdr[];
  /** TCOMBAT, WeaponHandling: in their authored order. */
  readonly weaponHandlings: readonly WeaponHandlingGdr[];
  /** TCOMBAT, Explosive: in their authored order. */
  readonly explosives: readonly ExplosiveGdr[];
  readonly tacticalCombatParameters: TacticalCombatParametersGdr;
  readonly tacticalAiParameters: TacticalAiParametersGdr;
  readonly attributeParameters: AttributeParametersGdr;
  /** ATTR, Combatant archetype: the AgentArchetype, and then each EnemyArchetype in their authored order. */
  readonly combatantArchetypes: readonly CombatantArchetype[];
  /** ATTR, TacticalCombatTeam: in their authored order. */
  readonly tacticalCombatTeams: readonly TacticalCombatTeamGdr[];
  readonly tacticalDetectionParameters: TacticalDetectionParametersGdr;
  readonly tacticalStrainParameters: TacticalStrainParametersGdr;
}
