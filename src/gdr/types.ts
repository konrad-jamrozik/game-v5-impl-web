/** The Types of the GDRs a Game build supplies, as their owning specifications state them. */
import type { Rational } from '../kernel/index.ts';

export interface AgentArchetypeGdr {
  readonly type: 'AgentArchetype';
  readonly id: string;
  readonly name: string;
  readonly skill: number;
  readonly baseHealth: number;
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
  readonly exhaustionIncapacitation: number;
  readonly exhaustionFreePoints: number;
  readonly skillPenaltyPctPerExhaustion: number;
  readonly exhaustionPerAttack: number;
  readonly exhaustionPerDefense: number;
  readonly exhaustionPerMission: number;
  readonly exhaustionPerPctKilled: number;
  readonly exhaustionPerContractingTurn: number;
  readonly exhaustionPerTrainingTurn: number;
  readonly exhaustionPerInvestigationTurn: number;
  readonly exhaustionWorkStartMax: number;
  readonly exhaustionWorkLimit: number;
  /** A Decimal quantity, in hundredths; see NUMBERS, Decimal quantities. */
  readonly trainingSkillGainPerTurnHundredths: number;
  /** COMBAT, Combat experience: the amounts per attack, by the Agent's part in it and its hit outcome. */
  readonly experiencePerAttackHit: number;
  readonly experiencePerAttackMiss: number;
  readonly experiencePerDefenseHit: number;
  readonly experiencePerDefenseMiss: number;
  /** AGENT, Mission growth: the survival experience of the first, second, and each later Mission survived. */
  readonly experiencePerMissionSurvived: readonly number[];
}

export interface WeaponGdr {
  readonly type: 'Weapon';
  readonly id: string;
  readonly name: string;
  readonly damage: number;
  /** Display content: how an attack with it looks and sounds to the Player, which the Combat replay draws. */
  readonly shot: WeaponShot;
  /** EQUIP, Item: the money one costs; null for a Weapon that is no Item, e.g. the Fallback Weapon. */
  readonly price: number | null;
  /** COMBAT, Ammo in a Combat: the AmmoType one Agent attack with it spends; present exactly when `price` is. */
  readonly ammoType: string | null;
  /** EQUIP, Unlocked Items: the Leads of which any one, once completed, unlocks it; null when Unlocked from the start. */
  readonly unlockedBy: readonly string[] | null;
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
export interface AmmoTypeGdr {
  readonly type: 'AmmoType';
  readonly id: string;
  readonly name: string;
  /** The money one round costs: a whole number of at least 1. */
  readonly price: number;
}

/** EQUIP, EquipmentParameters. */
export interface EquipmentParametersGdr {
  readonly type: 'EquipmentParameters';
  readonly id: string;
  /** The Fallback Armor: an Armor with no price. */
  readonly fallbackArmor: string;
  /** The rounds of each AmmoType in the Storage of a new Campaign; an AmmoType absent starts at 0. */
  readonly startingAmmo: Readonly<Record<string, number>>;
  readonly salePriceFraction: Rational;
  readonly spoilsAmmoMax: number;
  readonly ammoShortRoundsPerAgent: number;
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
  readonly skill: number;
  readonly baseHealth: number;
  readonly weapon: string;
  readonly armor: string;
}

/** Each value is a ratio read as the exact decimal number it is written as. */
export interface CombatParametersGdr {
  readonly type: 'CombatParameters';
  readonly id: string;
  readonly weaponDamageRange: Rational;
  readonly retreatBelowAgentRatingFraction: Rational;
  readonly retreatAtEnemyToAgentRating: Rational;
  readonly incapacitationSkillFraction: Rational;
  /** COMBAT, Target selection: the Selection weight at exactly the preferred hit Probability; a whole number. */
  readonly targetBaseWeight: number;
  readonly targetPreferredHitChance: Rational;
  /** COMBAT, Combat rating: the effective max health at which the health term of the rating factor is 1. */
  readonly ratingBaseHealth: number;
  /** COMBAT, Combat rating: the effective armor at which the armor term of the rating factor is 1. */
  readonly ratingBaseArmor: number;
  /** COMBAT, Combat rating: the effective weapon damage at which the attack term of the rating factor is 1. */
  readonly ratingBaseWeaponDamage: number;
  /** COMBAT, Combat rating: the exponent of the number of a side's Combatants able to fight; from 1 to 2. */
  readonly ratingTeamSizeExponent: Rational;
  /** COMBAT, Combat rating: the skill evenness factor of an Agents' side falls by this times the Gini coefficient. */
  readonly ratingAgentSkillGiniPenalty: Rational;
  /** COMBAT, Combat rating: the exhaustion up to which the exhaustion factor is 1; a whole number of at least 0. */
  readonly ratingExhaustionFreePoints: number;
  /** COMBAT, Combat rating: the points of exhaustion above the free points that take the exhaustion factor to 0. */
  readonly ratingExhaustionSpan: number;
  /** COMBAT, Ammo: the Fallback Weapon, a Weapon with no price and no ammo_type. */
  readonly fallbackWeapon: string;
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
  readonly contractingIncomePerAgent: number;
  readonly contractingSkillScale: number;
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
  | 'agent_max_health'
  | 'training_skill_gain'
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

export interface AgencyArchetypeGdr {
  readonly type: 'AgencyArchetype';
  readonly id: string;
  readonly name: string;
}

export interface CampaignConfigurationGdr {
  readonly type: 'CampaignConfiguration';
  readonly id: string;
  /** CONFIG, CampaignConfiguration: the display name of the preset. */
  readonly name: string;
  readonly startingMoney: number;
  readonly startingFunding: number;
  /** TURN, Prologue: 1 when campaign creation plays a Prologue, else 0. */
  readonly prologue: number;
}

export interface ConfigurationParametersGdr {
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

export type InvestigateAgain = 'never' | 'until_mission_won' | 'always';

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

export interface InvestigationArchetypeGdr {
  readonly type: 'InvestigationArchetype';
  readonly id: string;
  readonly name: string;
}

/** INVSTG, InvestigationParameters. */
export interface InvestigationParametersGdr {
  readonly type: 'InvestigationParameters';
  readonly id: string;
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

export interface MissionArchetypeGdr {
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

export interface EndingParametersGdr {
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

/** GUI, Ranks: how skilled an Agent is when rested; Display content only. */
export interface RankGdr {
  readonly type: 'Rank';
  readonly id: string;
  readonly name: string;
  /** The short name a table shows, e.g. "Jr Agent". */
  readonly abbreviation: string;
  /** The least base skill that earns the Rank, a whole number of at least 0. */
  readonly minBaseSkill: number;
  /** The kind of the Rank insignia, or null for a Rank without one. */
  readonly mark: 'chevron' | 'bar' | 'star' | null;
  /** A whole number from 1 to 3, null exactly when `mark` is. */
  readonly count: 1 | 2 | 3 | null;
}

/** TCOMBAT, PieceKind, `shape`: the simple solids a part of a kind of Piece is. */
export const PIECE_SHAPES = ['box', 'cylinder', 'ellipsoid'] as const;

export type PieceShapeName = (typeof PIECE_SHAPES)[number];

/** TCOMBAT, PieceKind, `axis`: the directions of the frame of a kind along which a `cylinder` runs. */
export const PIECE_AXES = ['l', 'y', 'w'] as const;

export type PieceAxis = (typeof PIECE_AXES)[number];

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

/** MAPGEN, Biomes, Sites: the Sites of Edge pieces. */
export const EDGE_PIECE_SITES = ['facade', 'entrance', 'enclosure', 'gate', 'barricade'] as const;

export type EdgePieceSite = (typeof EDGE_PIECE_SITES)[number];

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

/** COMBAT, DetachedCombatTeam: a ready-made team of Agents for a Detached Combat; Display content, read by no rule. */
export interface DetachedCombatTeamGdr {
  readonly type: 'DetachedCombatTeam';
  readonly id: string;
  readonly name: string;
  /** One or more groups of equal Agents, in the fixed order of the Agents' side. */
  readonly agents: readonly {
    /** A whole number of at least 1. */
    readonly count: number;
    /** A whole number of at least 0. */
    readonly baseSkill: number;
    /** The effective max health, a whole number of at least 1; each Agent starts at full current health. */
    readonly maxHealth: number;
    /** A whole number of at least 0; 0 when the group leaves it out. */
    readonly exhaustion: number;
    readonly weapon: string;
    readonly armor: string;
  }[];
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
  | DetachedCombatTeamGdr
  | CombatMapGdr
  | PieceKindGdr
  | PieceMaterialGdr
  | BiomeGdr
  | WeaponHandlingGdr
  | ExplosiveGdr
  | TacticalCombatParametersGdr
  | TacticalAiParametersGdr
  | CombatantArchetypeGdr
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
  /** The Shot types the Weapon offers, in the order the specification lists the Shot types. */
  readonly shotTypes: readonly ShotType[];
  /** How many shots one Fire of the Weapon makes; null for a Weapon that makes one. */
  readonly pellets: number | null;
  /** The least Spread of each of those shots, in hundredths of a degree; null exactly when `pellets` is. */
  readonly pelletSpread: number | null;
  /** The weight of the Weapon, in hundredths of a kilogram. */
  readonly weight: number;
}

/** TCOMBAT, TacticalCombatParameters, Step type: how long the Steps of one Step type last, and what they leave. */
export interface StepTypeTimesGdr {
  /** How long a straight Step of the Step type lasts. */
  readonly stepTime: number;
  /** How long a diagonal Step of the Step type lasts. */
  readonly diagonalStepTime: number;
  /** The Unsteadiness that a Step of the Step type leaves, in hundredths. */
  readonly unsteadiness: number;
}

/** TCOMBAT, TacticalCombatParameters, Shot type: the two numbers in which the Shot types differ. */
export interface ShotTypeGdr {
  /** How long the Aim of the Shot type lasts, in `aim_half_time`s of the Weapon handling. */
  readonly aim: number;
  /** How many Fires follow that Aim. */
  readonly fires: number;
}

/**
 * TCOMBAT, TacticalCombatParameters: how long a Tactical action lasts, and what widens and narrows a Spread whatever
 * the Weapon. Each time is a whole number of Ticks, and each factor and each angle is in hundredths.
 */
export interface TacticalCombatParametersGdr {
  readonly type: 'TacticalCombatParameters';
  readonly id: string;
  /** The Cautious step, the Standard step, and the Sprint step. */
  readonly cautiousStep: StepTypeTimesGdr;
  readonly standardStep: StepTypeTimesGdr;
  readonly sprintStep: StepTypeTimesGdr;
  /** What opening a Door adds to its Step. */
  readonly doorOpeningTime: number;
  /** How long 45° of a Rotation last. */
  readonly rotationTime: number;
  /** How long a Kneel, a Stand up, and a Lean out or a Lean back last. */
  readonly kneelTime: number;
  readonly standUpTime: number;
  readonly leanTime: number;
  /** The six Shot types. */
  readonly shotTypes: Readonly<Record<ShotType, ShotTypeGdr>>;
  /** The time of each Fire of a Shot type after its first. */
  readonly burstInterval: number;
  /** The degrees to either side of its target that a shooter sees during the Aim of a Scoped shot, in hundredths. */
  readonly scopedSightAngle: number;
  /** The greatest distance, in Tiles, at which a Combatant has a Tile in sight or a Line of fire. */
  readonly sightRange: number;
  /** The Attribute whose Attribute factor is 1. */
  readonly referenceAttribute: number;
  /**
   * The power to which an Attribute over the reference Attribute is raised to give its Attribute factor, in hundredths.
   */
  readonly attributeExponent: number;
  /** The share of its health at or below which a Combatant is Incapacitated, in hundredths. */
  readonly incapacitatedHealthShare: number;
  /** What the pace of the Aim of a Kneeling shooter is multiplied by, in hundredths. */
  readonly kneelingAimFactor: number;
  /** What the `kick` of the Fire of a Kneeling shooter is multiplied by, in hundredths. */
  readonly kneelingKickFactor: number;
  /** What the Spread of the shot of an Unseen attacker is multiplied by, in hundredths. */
  readonly unseenAttackerSpread: number;
  /** What the Spread of a shot at a Combatant that is not Spotted is multiplied by, in hundredths. */
  readonly unspottedSpread: number;
  /** The time in which the part of an Unsteadiness above 1 halves. */
  readonly unsteadinessHalfTime: number;
  /** How long a Blow lasts. */
  readonly blowTime: number;
  /** The weapon damage that a Blow which hits counts as. */
  readonly blowDamage: number;
  /** The Strike chance between two of one melee skill, and the least and the greatest there are, in hundredths. */
  readonly strikeChance: number;
  readonly leastStrikeChance: number;
  readonly greatestStrikeChance: number;
  /** The Throw scatter reach for each Tile of the distance thrown, in hundredths. */
  readonly throwScatter: number;
  /** The time from one burn of a Combatant on a Burning Tile to the next. */
  readonly burnInterval: number;
  /** The damage outcome of a burn. */
  readonly burnDamage: number;
  /** How long a Tile burns before a Door on one of its Edges burns through. */
  readonly doorBurnTime: number;
  /** A Tactical combat that reaches this time ends Retreated. */
  readonly timeLimit: number;
}

/**
 * TAI, TacticalAiParameters: every number the Tactical AI decides with. Each time is a whole number of Ticks, and each
 * weight and factor is in hundredths; `holdRadius`, `boundingOverwatchDistance`, `spacingDistance`, `focusBonus`, and
 * `cautiousReach` are whole numbers.
 */
export interface TacticalAiParametersGdr {
  readonly type: 'TacticalAiParameters';
  readonly id: string;
  /** The time from something happening to the decision it brings. */
  readonly reactionDelay: number;
  /** That time when the opponent that brought it stands on a Tile that does not lie in front of the Combatant. */
  readonly unseenReactionDelay: number;
  /** The longest time from one decision of a Combatant to the next. */
  readonly rethinkTime: number;
  /** The least time from one decision of a side to its next. */
  readonly decisionInterval: number;
  /** The longest time of a Path to a Candidate Tile. */
  readonly reachTime: number;
  /** How many Tiles are Candidate Tiles for their Rough score: a whole number of at least 1. */
  readonly mostCandidateTiles: number;
  /** The most Combatants of a Fire team: a whole number of at least 1. */
  readonly fireTeamSize: number;
  /** The greatest distance from the Tile of its Team leader of a Tile that another Combatant of a Fire team weighs: a whole number of Tiles. */
  readonly teamRadius: number;
  /** A whole number of Tiles. */
  readonly holdRadius: number;
  /** The distance from an opponent at or within which a side starts to bound: a whole number of Tiles. */
  readonly boundingOverwatchDistance: number;
  /** The greatest way to a Candidate Tile of a Combatant that has not made its move of the Bound, from where it stood when the Bound started. */
  readonly boundReach: number;
  /** The least time from when one Fire team of a side starts its Bound to when the next does. */
  readonly boundPause: number;
  /** The harm that the way of a move of the Bound may do right after a Step, as a share of the current health. */
  readonly boundHarmShare: number;
  /** The time without a Step after which that share is twice as great. */
  readonly boundPatience: number;
  /** The least Offence of a Firing position, and the least that a Combatant deals where it deals enough. */
  readonly firingPositionOffence: number;
  /** By how much the Tile score of another Candidate Tile must exceed that of the present Tile. */
  readonly commitmentMargin: number;
  /** At or below this share of its `health` a Combatant whose Stance is left to the AI has Fall back. */
  readonly fallBackHealthFraction: number;
  readonly caution: number;
  readonly woundedCaution: number;
  /** How much a Suppression of 100 adds to the Caution, as a share of it. */
  readonly suppressedCaution: number;
  readonly advanceCaution: number;
  readonly holdPositionCaution: number;
  readonly fallBackCaution: number;
  readonly travelWeight: number;
  readonly routeExposureWeight: number;
  readonly pullWeight: number;
  /** TAI, Concealed way: how much more a Step counts for each opponent that would see the Tile it goes to. */
  readonly seenStepWeight: number;
  readonly spacingPenalty: number;
  /** The distance beyond which one of the others of its side takes nothing: a whole number of Tiles. */
  readonly spacingDistance: number;
  readonly shelterBonus: number;
  /** The longest time of a Path to cover that a Combatant which keeps its Tile may take. */
  readonly shelterReach: number;
  /** The least Field of fire of a Sheltered Tile: from 0 to 1, i.e. at most 100 hundredths. */
  readonly shelterFieldOfFire: number;
  /** The greatest distance of an Approach Tile from its Tile: a whole number of Tiles of at least 1. */
  readonly approachDistance: number;
  /** What a Field of fire of 1 adds to a Tile score. */
  readonly fieldOfFireWeight: number;
  /** How many Tiles nearer an opponent counts a Damage rate a few Tiles on from: a whole number of at least 0. */
  readonly foresightDistance: number;
  /** How much a Damage rate a few Tiles on weighs against one from where the opponent stands: from 0 to 1. */
  readonly foresightWeight: number;
  /** What an opponent that is Ducking counts in an Exposure, as a share of one that is not: from 0 to 1. */
  readonly duckingThreat: number;
  /** What an opponent that is not Spotted counts in an Offence, as a share of one that is: from 0 to 1. */
  readonly unspottedWeight: number;
  /** What a point of Suppression that a shot brings its target counts for, as health. */
  readonly suppressionValue: number;
  /** What a point of Stun counts for, as health. */
  readonly stunWeight: number;
  /** How much greater the way left from a Sheltered Tile of a move of the Bound may be than from where it stands. */
  readonly boundDetour: number;
  /** A whole number of percent. */
  readonly focusBonus: number;
  /** How much the chance that a shot hits one of the others of its side weighs against its Hit chance. */
  readonly friendlyFireWeight: number;
  /** The most Steps of a Path that a Combatant makes as Cautious steps: a whole number. */
  readonly cautiousReach: number;
  /**
   * The share of the greatest Offence among the bodies of a Tile that a body earlier in their order must reach to be
   * taken: from 0 to 1, i.e. at most 100 hundredths.
   */
  readonly bodyOffenceShare: number;
  /** How many burns a Blast value counts for an opponent that the flames of the Blast would catch: a whole number from 0 to 20. */
  readonly expectedBurns: number;
  /** The least angle, in degrees, at the flanked opponent between a Flank Tile and who has it Under fire: from 0 to 180. */
  readonly flankAngle: number;
  /** The greatest Concealed way to the Flank Tile of a Flanking Fire team, or the greatest way of a Stalled one, in Ticks. */
  readonly flankReach: number;
  /** The longest time for which a Flank Tile stands. */
  readonly flankTime: number;
  /** How long the first Combatant of a Stalled Fire team that can set off has stood on its Tile at least. */
  readonly stalledTime: number;
  /** The most that a Combatant of a Stalled Fire team would deal to an opponent it has Under fire. */
  readonly stalledOffence: number;
  /**
   * The distance at or within which an opponent other than the flanked one ends a flank, and at or within which a
   * Combatant has an Open shot at an opponent that is Open to it: a whole number of Tiles.
   */
  readonly flankHaltDistance: number;
  /** How long after it looked for a way round for a Fire team the Tactician looks for one again. */
  readonly flankLookTime: number;
  /** The fewest Explosive tokens a side holds at Begin: a whole number. */
  readonly leastExplosiveTokens: number;
  /** How many Combatants of a side give it one Explosive token at Begin, beyond the fewest: a whole number of at least 1. */
  readonly combatantsPerExplosiveToken: number;
  /** The time from the Release of an Explosive to when its Explosive token comes back. */
  readonly explosiveTokenTime: number;
  /** What a Blast value counts, as health, for an opponent whose cover the Blast would bring down. */
  readonly coverValue: number;
  /** About how many Combatants a Fire team of a side with Plans has: a whole number from 1 to 20. */
  readonly planTeamSize: number;
  /** The most opponents a Plan is made against: a whole number from 1 to 32. */
  readonly planTeamDistance: number;
  readonly planSpacing: number;
  readonly planOpponents: number;
  /** How many places to shoot from a Plan weighs for each Combatant: a whole number from 1 to 50. */
  readonly planPlaces: number;
  /** What the fall of one of its own counts against that of an opponent, and the same once its patience has run out. */
  readonly planCaution: number;
  readonly planBoldCaution: number;
  /** How long a Fire team that does not fight grows bolder. */
  readonly planPatience: number;
  /** How much better another Plan must be than the present one, in fallen Combatants. */
  readonly planMargin: number;
  /** The longest that those of a Fire team wait for one another. */
  readonly planWaitTime: number;
  /** How many Ticks longer a Step counts for each point of health that watched ground costs: a whole number. */
  readonly watchedGroundWeight: number;
  /** How far ahead of those that cover it a Combatant goes in a search, as the way there. */
  readonly searchReach: number;
  /** How long a Fire team looks and listens after each Bound of a search. */
  readonly searchListenTime: number;
  /** How long after it was last known of a side looks for an opponent rather than fights it. */
  readonly lostContactTime: number;
  /** How long after it was last known of an opponent out of sight is still shot at. */
  readonly blindFireTime: number;
}

/** ATTR, The twelve Attributes: in the order of their table. */
export const ATTRIBUTES = [
  'health',
  'strength',
  'speed',
  'endurance',
  'shootingAccuracy',
  'throwingAccuracy',
  'meleeSkill',
  'stealth',
  'composure',
  'willpower',
  'reflexes',
  'perception',
] as const;

export type Attribute = (typeof ATTRIBUTES)[number];

/** ATTR, CombatantArchetype, `side`: the two sides of a Tactical combat. */
export const COMBATANT_SIDES = ['agents', 'enemies'] as const;

export type CombatantSide = (typeof COMBATANT_SIDES)[number];

/** ATTR, CombatantArchetype: one kind of Combatant of a Tactical combat, with its Attributes and what it carries. */
export interface CombatantArchetypeGdr {
  readonly type: 'CombatantArchetype';
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly side: CombatantSide;
  /** Each a whole number from 1 to 1,000. */
  readonly attributes: Readonly<Record<Attribute, number>>;
  /** How much the first sight of such a Combatant frightens an opponent: a whole number from 0 to 100. */
  readonly terror: number;
  readonly weapon: string;
  readonly armor: string;
  /** How many of which Explosives it carries, each from 1 to 9, by the identifier of the Explosive. */
  readonly explosives: Readonly<Record<string, number>>;
}

/** ATTR, TacticalCombatTeam: a team of Combatants, in the order of its side. */
export interface TacticalCombatTeamGdr {
  readonly type: 'TacticalCombatTeam';
  readonly id: string;
  readonly name: string;
  readonly side: CombatantSide;
  /** How many Combatants of each Combatant archetype, at least 1 of each. */
  readonly combatants: readonly { readonly archetype: string; readonly count: number }[];
}

/**
 * TDETECT, TacticalDetectionParameters: how well the Combatants of a Tactical combat see and hear. Each number but
 * `contactTime` is in hundredths.
 */
export interface TacticalDetectionParametersGdr {
  readonly type: 'TacticalDetectionParameters';
  readonly id: string;
  /** How far, in Tiles, a Cone size of 1 notices for certain, and over how many more the distance chance falls to 0. */
  readonly certainDistance: number;
  readonly distanceFade: number;
  /** How far to the side, in degrees, it does, and over how many more the angle chance falls to 0. */
  readonly certainAngle: number;
  readonly angleFade: number;
  /** The motion of a Step of each Step type, the first of them that of a Combatant that makes none as well. */
  readonly cautiousDetection: number;
  readonly standardDetection: number;
  readonly sprintDetection: number;
  /** The distances, in Tiles, from which the side and cover begin to hide, and from which they do in full. */
  readonly closeDistance: number;
  readonly farDistance: number;
  /** How many Tiles further out each is for cover with each point of `perception` above `reference_attribute`. */
  readonly closeDistancePerPerception: number;
  readonly farDistancePerPerception: number;
  /** How far off, in Tiles, each of these is heard. */
  readonly fireNoise: number;
  readonly sprintNoise: number;
  readonly standardNoise: number;
  readonly cautiousNoise: number;
  readonly doorNoise: number;
  readonly blowNoise: number;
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
  /** The weight, in kilograms, that a Combatant with the reference strength carries with ease. */
  readonly carryingCapacity: number;
  /** The weight of each point of effective armor. */
  readonly armorWeight: number;
  readonly energyCapacity: number;
  readonly energyRecovery: number;
  /** The Energy of a straight Step of each Step type, of a throw, and of a Blow. */
  readonly cautiousEnergy: number;
  readonly standardEnergy: number;
  readonly sprintEnergy: number;
  readonly throwEnergy: number;
  readonly blowEnergy: number;
  readonly windedShare: number;
  /** The exhaustion that each point of Energy taken, and each Time Unit, adds. */
  readonly exertionExhaustion: number;
  readonly fightExhaustion: number;
  readonly exhaustionFree: number;
  readonly recoveryLoss: number;
  readonly moraleLoss: number;
  /** The exhaustion at which a Combatant is Incapacitated. */
  readonly collapseExhaustion: number;
  readonly shotSuppression: number;
  /** In Tiles. */
  readonly suppressionRadius: number;
  readonly blastSuppression: number;
  /** How many times the `blast_radius` of an Explosive the Suppression of its Blast reaches. */
  readonly blastReach: number;
  readonly suppressionFade: number;
  /** `shotSuppression` and `suppressionFade` in a fight by the rules of the version Tile scores. */
  readonly previousShotSuppression: number;
  readonly previousSuppressionFade: number;
  readonly suppressionSpread: number;
  readonly suppressionSlowdown: number;
  readonly duckingStart: number;
  readonly duckingEnd: number;
  readonly fallMorale: number;
  readonly fallMoraleMost: number;
  readonly winMorale: number;
  readonly winMoraleMost: number;
  readonly woundMorale: number;
  readonly nerveMorale: number;
  readonly unnervedTime: number;
  readonly rallyMorale: number;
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
  /** COMP, Article visibility: the `visible_when` Condition, or none. */
  readonly visibleWhen: Condition | null;
}

/** The GDRs of one Game build, validated and resolved. */
export interface GdrCatalog {
  readonly agentArchetype: AgentArchetypeGdr;
  readonly agentParameters: AgentParametersGdr;
  readonly combatParameters: CombatParametersGdr;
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
  /** GUI, Ranks: every Rank, highest `min_base_skill` first. */
  readonly ranks: readonly RankGdr[];
  /** AGENT, NameList: every NameList, in Game build order. */
  readonly nameLists: readonly NameListGdr[];
  /** COMBAT, DetachedCombatTeam: every DetachedCombatTeam, in Game build order. */
  readonly detachedCombatTeams: readonly DetachedCombatTeamGdr[];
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
  /** ATTR, CombatantArchetype and TacticalCombatTeam: each in their authored order. */
  readonly combatantArchetypes: readonly CombatantArchetypeGdr[];
  readonly tacticalCombatTeams: readonly TacticalCombatTeamGdr[];
  readonly tacticalDetectionParameters: TacticalDetectionParametersGdr;
  readonly tacticalStrainParameters: TacticalStrainParametersGdr;
}
