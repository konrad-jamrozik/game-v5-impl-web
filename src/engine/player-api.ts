/**
 * Player API, as types. This is everything an Autopilot AI may see of the engine: every
 * value here is Player-visible information, and no Type has a property for a hidden value, e.g. the Campaign seed
 * or a Faction's countdowns; see PAPI, Player-visible information.
 *
 * Beside the types it has one rule of the game, how the odds of a team are worked out, so that an Autopilot AI weighs an
 * Agent as they would be, e.g. with another Weapon, exactly as the game would (REUSE).
 */
import type { AftermathModelGdr, Attribute, OddsModelGdr, WeaponShot } from '../gdr/types.ts';
import type { RatingParameters } from './mechanics/combat/combat-rating.ts';
import type { Attributes } from './mechanics/tactical-combat/attributes.ts';
import type { Result } from './result.ts';
import type { CommitOutcome } from './session/core.ts';
import type {
  AgentStatus,
  Assignment,
  CampaignEnding,
  EndingReason,
  HistoryEntry,
  InvestigationLifecycle,
  MissionLifecycle,
  MissionSiteKind,
  MissionSiteLifecycle,
  MissionSiteOrigin,
  OpenHistoryEntry,
  Participation,
  SimpleAssignment,
  TurnReport,
  TurnSeriesValue,
} from './state/types.ts';

export type { Result, CommitOutcome, TurnReport, HistoryEntry, OpenHistoryEntry };
export type { RatedPerson } from './mechanics/combat/combat-rating.ts';
export {
  oddsOfStrength,
  oddsRulesOf,
  oddsStrengthOf,
  strengthForOdds,
  type OddsRules,
} from './mechanics/missions/mission-odds.ts';

export interface AgentView {
  readonly id: string;
  readonly archetype: string;
  readonly archetypeName: string;
  readonly agency: string;
  readonly turnHired: number;
  /** AGENT, Attributes of a new Agent: their Average level when they came to the Agency, in hundredths. */
  readonly averageLevelWhenHired: number;
  /** AGENT, Agent names: the two parts of the Agent name; the last name is empty for an Agent with one name only. */
  readonly firstName: string;
  readonly lastName: string;
  /** AGENT, Agent names: the Agent name, which the GUI shows in place of the Instance ID. */
  readonly name: string;
  readonly agentStatus: AgentStatus;
  /** ATTR, The twelve Attributes: their level in each, in hundredths, e.g. 520 for 5.2. */
  readonly attributes: Attributes;
  /** ATTR, Average level: that of the twelve levels, in hundredths. */
  readonly averageLevel: number;
  /** AGENT, Work capacity: the share of their work that they do at their exhaustion, in percent. */
  readonly workCapacity: number;
  /** AGENT, Health: what is left of it, a Decimal quantity held in hundredths: the most Health less the Health lost. */
  readonly healthHundredths: number;
  readonly healthLostHundredths: number;
  /** ATTR, Stats: the most Health, which their Toughness gives, in hundredths. */
  readonly mostHealthHundredths: number;
  /** AGENT, Exhaustion and Exact exhaustion: the whole exhaustion every rule reads. */
  readonly exhaustion: number;
  /** The Exact exhaustion behind it, in hundredths. */
  readonly exactExhaustionHundredths: number;
  /** A reference to the Weapon GDR, its name, and its `base_weapon_damage`. */
  readonly weapon: string;
  readonly weaponName: string;
  readonly weaponDamage: number;
  /** A reference to the Armor GDR, its name, and its `base_armor`. */
  readonly armor: string;
  readonly armorName: string;
  readonly armorPoints: number;
  /**
   * EQUIP, Equipping Agents: how many of each Explosive they carry, by its identifier, in the order of the GDRs,
   * without those of which they carry none.
   */
  readonly explosives: Readonly<Record<string, number>>;
  /** TSTRAIN, Load: the weight that the Agent carries, and their Carrying capacity, in hundredths of a kilogram. */
  readonly loadHundredths: number;
  readonly carryingCapacityHundredths: number;
  /** Absent for a Killed or Dismissed Agent. */
  readonly assignment: Assignment | null;
  readonly canTakeOrders: boolean;
  /**
   * AGENT, Start-work gate: whether the Agent is Fit to start work, i.e. their exhaustion is at most
   * exhaustion_work_start_max and their Health lost is 0.
   */
  readonly fitForWork: boolean;
  /** AGENT, Agent statuses: whether the Agent is In base; false for a Terminated Agent. A Derived value. */
  readonly inBase: boolean;
  /** AGENT, Agent statuses: whether the Agent is Away; false for a Terminated Agent. A Derived value. */
  readonly away: boolean;
  /**
   * TCOMBAT, Combatants out of the fight: whether the Agent is alive and would be Able to fight if a Tactical combat
   * began now; `deployAgents` rejects an Agent for whom it is false (MISSION, Deploying Agents).
   */
  readonly ableToFight: boolean;
  /**
   * MISSION, Glossary, Deployable Agent: whether the Agent is Serving, In base, can take orders, and is Capable for
   * deployment, i.e. At assignment on Standby or Training and Able to fight. A Derived value.
   */
  readonly deployable: boolean;
  /**
   * COMBAT, Combat rating: that of a side holding the Agent alone, 0 when they are not Able to fight; absent when
   * Terminated.
   */
  readonly combatRating: number | null;
  /** COMBAT, Rested Combat rating: the Combat rating with exhaustion 0 and no Health lost; absent when Terminated. */
  readonly restedCombatRating: number | null;
  /**
   * COMBAT, Equipment Combat rating: the Combat rating minus that in the AgentArchetype's `weapon` and `armor`; below 0
   * when the Agent wears less; absent when Terminated.
   */
  readonly equipmentCombatRating: number | null;
  /** COMBAT, Ammo: the AmmoType of the Agent's Weapon, or null. */
  readonly weaponAmmoType: string | null;
  /** EQUIP, Ammo short: whether the AmmoType of the Agent's Weapon is Ammo short; false without one. */
  readonly ammoShort: boolean;
  readonly participationHistory: readonly Participation[];
  /** AGENT, Service record: the number of Enemies the Agent's attacks have made dead. */
  readonly enemiesKilled: number;
  /** AGENT, Service record: absent for a Serving Agent. */
  readonly turnTerminated: number | null;
  /**
   * AGENT, Service record: the Enemy and the Mission site, by Instance ID; absent unless the Agent is Killed. The Enemy
   * is absent when nobody of the other side killed them, e.g. a burn did.
   */
  readonly killedBy: { readonly enemy: string | null; readonly missionSite: string } | null;
  /** Reported for every Serving Agent, a Decimal quantity in hundredths. */
  readonly healthRecoveryRateHundredths: number | null;
  /** Absent unless the Current assignment is Recovery. */
  readonly recoveryTurnsRemaining: number | null;
}

export interface EnemyView {
  readonly id: string;
  readonly archetype: string;
  readonly archetypeName: string;
  readonly missionSite: string;
  /** ATTR: their level in each of the twelve Attributes, in hundredths. */
  readonly level: number;
  /** What is left of their Health, what they lost of it, and the most of it, in hundredths. */
  readonly healthHundredths: number;
  readonly healthLostHundredths: number;
  readonly mostHealthHundredths: number;
  readonly exhaustion: number;
  readonly weapon: string;
  readonly weaponName: string;
  readonly weaponDamage: number;
  readonly armor: string;
  readonly armorName: string;
  readonly armorPoints: number;
  /** COMBAT, Combat rating: that of a side holding this Enemy alone, as they are now. */
  readonly combatRating: number;
}

export interface ConsequenceView {
  readonly money: number;
  readonly fundingChange: number;
  /** The Panic increase and Panic reduction, Decimal quantities in hundredths of a percentage point. */
  readonly panicIncreaseHundredths: number;
  readonly panicReductionHundredths: number;
  readonly eliminatesTargetFaction: boolean;
  /** Whether it loses the Campaign, through a `defeat` Effect (ENDING, Defeat Effect kind). */
  readonly defeat: boolean;
}

export interface MissionSiteView {
  readonly id: string;
  readonly archetype: string;
  readonly name: string;
  readonly kind: MissionSiteKind;
  readonly origin: MissionSiteOrigin;
  /** The Lead that created an Initiative Mission site. */
  readonly lead: string | null;
  /**
   * LEAD, Initiative operation level of an Initiative Mission site: that of the Lead that created it; none for a
   * Response Mission site, and for one whose Lead has none.
   */
  readonly initiativeOperationLevel: number | null;
  /** The Faction operation level of a Response Mission site. */
  readonly operationLevel: { readonly id: string; readonly level: number; readonly name: string } | null;
  readonly targetFaction: string;
  readonly turnCreated: number;
  /** MISSION, Mission site properties: the Combat rating of its Enemies taken as one side, as created; never changes. */
  readonly creationCombatRating: number;
  /** MISSION, MissionSiteArchetype: the CombatMap on which its Mission is fought, by identifier. */
  readonly combatMap: string;
  /** MISSION, Team limit: the most Agents that its Mission can have. */
  readonly teamLimit: number;
  readonly lifecycle: MissionSiteLifecycle;
  readonly turnsUntilExpiration: number;
  readonly enemies: readonly EnemyView[];
  /** The Combat rating of its Enemies. */
  readonly enemiesCombatRating: number;
  /** What applies when its Mission is Won. */
  readonly rewards: ConsequenceView;
  /** What applies when its Mission is Lost or it is Expired. */
  readonly penalties: ConsequenceView;
  /** Absent while no team has been deployed to it. */
  readonly mission: string | null;
}

export interface MissionView {
  readonly id: string;
  readonly archetype: string;
  readonly missionSite: string;
  readonly kind: MissionSiteKind;
  readonly turnDeployed: number;
  readonly teamSent: readonly string[];
  readonly lifecycle: MissionLifecycle;
  readonly currentTeam: readonly string[];
}

/** A value that exists but is hidden from the player, as opposed to an absent value (null). */
type Unknown = 'unknown';

export interface InvestigationView {
  readonly id: string;
  readonly archetype: string;
  readonly lead: string;
  readonly leadName: string;
  readonly turnStarted: number;
  readonly lifecycle: InvestigationLifecycle;
  /** Investigation progress, in hundredths of a progress point, e.g. 449 for 4.49 progress points. */
  readonly progress: number;
  /** INVSTG, Assessment: whether its progress has ever reached the assessment threshold of its Lead. */
  readonly assessed: boolean;
  /** The Actual required progress exists but is hidden, so it is always reported as unknown. */
  readonly actualRequiredProgress: Unknown;
  readonly currentTeam: readonly { readonly agent: string; readonly agentStatus: AgentStatus }[];
  /**
   * INVSTG, Projected progress gain, in hundredths of a progress point. Absent for a Completed or Abandoned
   * Investigation.
   */
  readonly projectedProgressGain: number | null;
}

/** Only a discovered Lead has a LeadView; an undiscovered Lead is absent from every result (LEAD). */
export interface LeadView {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /**
   * The FactionArchetype the Lead names, and the Faction of the Campaign that has it; both absent for a Lead that
   * concerns no Faction.
   */
  readonly factionArchetype: string | null;
  readonly faction: string | null;
  /** INVSTG, Assessment: whether at least one Investigation of the Lead is Assessed. */
  readonly assessed: boolean;
  /** The Required progress, in progress points; unknown until the Lead is an Assessed Lead. */
  readonly requiredProgress: number | Unknown;
  /** The Required progress range, in progress points; unknown until the Lead is an Assessed Lead. */
  readonly requiredProgressRange: { readonly min: number; readonly max: number } | Unknown;
  /** LEAD, Lead: whether the Lead can be investigated again after an Investigation of it is Completed. */
  readonly investigateAgain: 'never' | 'until_mission_won' | 'always';
  /**
   * LEAD, Completion effect: the Effects of its `on_completion`. The MissionSiteArchetype a `create_mission_site`
   * Effect creates, or none; whether an `eliminate_faction` Effect makes its Faction Eliminated; and whether a
   * `win_campaign` Effect wins the Campaign.
   */
  readonly createsMissionSite: string | null;
  readonly eliminatesFaction: boolean;
  /** ECON, Contracting Effect kind: whether an `unlock_contracting` Effect unlocks Contracting. */
  readonly unlocksContracting: boolean;
  readonly winsCampaign: boolean;
  /** LEAD, Missions from a Lead: the number of Completed Investigations of the Lead. */
  readonly completionCount: number;
  /** LEAD, Initiative operation level of the Lead; null for a Lead that has none. */
  readonly initiativeOperationLevel: number | null;
  /**
   * Whether the Lead is available. Which conditions of Lead availability hold, and so why a Lead is not available, is
   * not Player-visible (LEAD, Player-visible information).
   */
  readonly available: boolean;
  /** LEAD, Lead status: the summary of the Lead's availability. */
  readonly status: 'Available' | 'Inactive' | 'Archived';
  readonly canBeInvestigatedNow: boolean;
  /** The Lead's Active Investigation, when it has one. */
  readonly activeInvestigation: string | null;
}

/**
 * FACTION, Player-visible information: a Faction's Faction activity level, the FactionActivityLevels, and both
 * countdowns are not Player-visible, so a FactionView has no property for any of them.
 */
export interface FactionView {
  readonly id: string;
  readonly archetype: string;
  readonly name: string;
  readonly eliminated: boolean;
  readonly eliminatedTurn: number | null;
}

export interface UpgradeView {
  readonly id: string;
  readonly name: string;
  readonly price: number;
  readonly effect: string;
  /** The Increment in hundredths; a whole number times 100 for every Upgrade but a Rate Upgrade. */
  readonly incrementHundredths: number;
  readonly acquisitions: number;
  /** ECON, Upgrade: the most Acquisitions the Agency can have of the Upgrade, or null when it has no such limit. */
  readonly maxAcquisitions: number | null;
}

export interface AgencyView {
  readonly id: string;
  readonly archetype: string;
  readonly name: string;
  readonly money: number;
  readonly funding: number;
  readonly upgrades: readonly UpgradeView[];
  readonly agentCap: number;
  readonly transportCap: number;
  readonly trainingCap: number;
  /** ECON, Contracting cap: 0 until Contracting is unlocked. */
  readonly contractingCap: number;
  /** ECON, Agency properties: whether Contracting is unlocked. */
  readonly contractingUnlocked: boolean;
  /** LEAD, Contracting cap growth: what Won Missions at Initiative Mission sites add to the Contracting cap. */
  readonly contractingCapGrowth: number;
  /** ECON, Contracting cap: the Serving Agents whose Assignment is Contracting, In transit included. */
  readonly contractingAgents: number;
  /** ECON, Rate Upgrades: the Attribute points that a Turn of Training brings to each Attribute, a whole number. */
  readonly trainingPoints: number;
  /** ECON, Rate Upgrades: exhaustion recovery and health recovery percentage, each a Decimal quantity in hundredths. */
  readonly exhaustionRecoveryHundredths: number;
  readonly healthRecoveryPctHundredths: number;
  /** EQUIP: the Storage and every Item and AmmoType with its counts, whether it is Unlocked, and its Ammo needs. */
  readonly equipment: EquipmentView;
  readonly servingAgents: number;
  readonly deployedAgents: number;
  readonly trainingAgents: number;
  readonly projectedIncome: number;
  readonly projectedUpkeep: number;
  readonly hireCost: number;
}

/**
 * `player.queries.getCurrentLiveWorldState()`: the Player-visible Live world state of the Current world state, i.e.
 * every Campaign instance still in play and every other value of the world; see WHIST, Current world state, Turn
 * report, and history.
 */
export interface CurrentLiveWorldStateView {
  readonly turn: number;
  /** ENDING, Panic: a Decimal quantity from 0 to 100, in hundredths, e.g. 2435 for 24.35%. */
  readonly panicHundredths: number;
  /** The Panic limit, a whole number of percent. */
  readonly panicLimit: number;
  /** Absent while the Campaign is being played. */
  readonly ending: {
    readonly ending: CampaignEnding;
    readonly reasons: readonly EndingReason[];
    readonly turn: number;
  } | null;
  readonly agency: AgencyView;
  /** Serving Agents. */
  readonly agents: readonly AgentView[];
  /** Active Investigations. */
  readonly investigations: readonly InvestigationView[];
  /** Active and Deployed Mission sites. */
  readonly missionSites: readonly MissionSiteView[];
  /** Deployed Missions. */
  readonly missions: readonly MissionView[];
  readonly factions: readonly FactionView[];
}

/**
 * `player.queries.getCurrentRetiredWorldState()`: the Player-visible Retired world state of the Current world state,
 * i.e. every Retired Campaign instance with its Player-visible properties at their final values, and every fact
 * recorded once for the rest of the Campaign, e.g. the discovered Leads; see WHIST, Current world state, Turn report,
 * and history.
 */
export interface CurrentRetiredWorldStateView {
  /** Every discovered Lead. */
  readonly leads: readonly LeadView[];
  /** Killed and Dismissed Agents. */
  readonly agents: readonly AgentView[];
  /** Completed and Abandoned Investigations. */
  readonly investigations: readonly InvestigationView[];
  /** Concluded, Expired, and Cancelled Mission sites. */
  readonly missionSites: readonly MissionSiteView[];
  /** Won and Lost Missions. */
  readonly missions: readonly MissionView[];
}

/**
 * `player.queries.getCampaignConfiguration()`: the Player-visible Campaign configuration; see WHIST, Current world
 * state, Turn report, and history.
 */
export interface CampaignConfigurationView {
  readonly startingMoney: number;
  readonly startingFunding: number;
  /** TURN, Prologue: 1 when campaign creation played a Prologue, else 0. */
  readonly prologue: number;
}

/**
 * `player.queries.getHistory()`: the History, i.e. the History entries, the Open History entry, and the Turn series;
 * see WHIST, Current world state, Turn report, and history.
 */
export interface HistoryView {
  readonly entries: readonly HistoryEntry[];
  /**
   * WHIST, Open History entry: the current Turn as its History entry would be if Advance turn ended it now, without
   * the Turn report part. It follows `entries` in Turn order; every Player action, undo, and redo changes it.
   */
  readonly openEntry: OpenHistoryEntry;
  readonly turnSeries: {
    readonly moneyAtStartOfTurn: readonly TurnSeriesValue[];
    readonly moneyAtEndOfTurn: readonly TurnSeriesValue[];
  };
}

/** One entry of `equipAgents`: the Agent, the Weapon, Armor, or Explosive, and of an Explosive how many they carry then. */
export interface EquipChangeView {
  readonly agent: string;
  readonly equipment: string;
  readonly count?: number;
}

/** One entry of `buyItems` or `sellItems`: an Item or an AmmoType and a count of at least 1. */
export interface ItemEntryView {
  readonly id: string;
  readonly count: number;
}

/** TCOMBAT, Explosives: what the Blast of an Explosive does beside its damage. */
export interface ExplosiveEffectsView {
  /** The Stun of somebody at the Blast point; 0 for an Explosive that stuns nobody. */
  readonly stun: number;
  /** How far the Blast harms, and how far it leaves flames, in hundredths of a Tile; null for one that leaves none. */
  readonly blastRadiusHundredths: number;
  readonly burnRadiusHundredths: number | null;
}

/** EQUIP: one Item or AmmoType as the Agency holds it. */
export interface EquipmentItemView {
  readonly id: string;
  readonly kind: 'weapon' | 'armor' | 'explosive' | 'ammo';
  readonly name: string;
  /** What one costs; of an AmmoType, what `ammoPackRounds` rounds cost. */
  readonly price: number;
  /** The `base_weapon_damage` of a Weapon, the `base_armor` of an Armor, or the `damage` of an Explosive; else null. */
  readonly stat: number | null;
  /** COMBAT, Combat rating of a Weapon: that of a Weapon or an Explosive; else null. */
  readonly combatRating: number | null;
  /** What an Explosive does beside its damage; null otherwise. */
  readonly effects: ExplosiveEffectsView | null;
  /** The AmmoType of the rounds that a Weapon shoots; null otherwise. */
  readonly ammoType: string | null;
  /** TCOMBAT, Magazine: how many rounds a full Magazine of a Weapon holds; else 0. */
  readonly magazine: number;
  /** TSTRAIN, Load: what one of an Item adds to the Load of who has it on them, in hundredths of a kilogram; else 0. */
  readonly weightHundredths: number;
  /** EQUIP, Owned count. */
  readonly owned: number;
  /** EQUIP, Equipped count; 0 for an AmmoType. */
  readonly equipped: number;
  /** EQUIP, Storage: the count in Storage. */
  readonly available: number;
  /** EQUIP, Unlocked Items. */
  readonly unlocked: boolean;
  /** EQUIP, Ammo short, for an AmmoType: the Agents it counts (those whose Weapons use it, at most the Transport cap), the rounds they need, and whether short. */
  readonly ammoAgents: number;
  readonly ammoNeeded: number;
  readonly ammoShort: boolean;
}

/** EQUIP: what the Agency holds, in Game build order: Weapons, Armors, Explosives, and AmmoTypes; Items only. */
export interface EquipmentView {
  readonly items: readonly EquipmentItemView[];
  /** EQUIP, Selling Items: `sale_price_fraction` as an exact fraction. */
  readonly salePriceFraction: { readonly numerator: number; readonly denominator: number };
  /** EQUIP, EquipmentParameters: the properties of the same names. */
  readonly ammoPackRounds: number;
  readonly magazinesCarried: number;
  readonly explosivesPerAgent: number;
  readonly ammoShortMagazinesPerAgent: number;
  /** The Fallback Weapon and the Fallback Armor, by identifier and `name`. */
  readonly fallbackWeapon: string;
  readonly fallbackArmor: string;
  readonly fallbackWeaponName: string;
  readonly fallbackArmorName: string;
  /** The `base_weapon_damage` of the Fallback Weapon and the `base_armor` of the Fallback Armor. */
  readonly fallbackWeaponDamage: number;
  readonly fallbackArmorValue: number;
  /** COMBAT, Combat rating of a Weapon: that of the Fallback Weapon. */
  readonly fallbackWeaponCombatRating: number;
  /** What each of the two adds to a Load, in hundredths of a kilogram. */
  readonly fallbackWeaponWeightHundredths: number;
  readonly fallbackArmorWeightHundredths: number;
}

export interface ActionAvailability {
  readonly available: boolean;
  /** Why the action is unavailable, as a stable identifier and a message. */
  readonly reason: string | null;
  readonly message: string | null;
}

/** `player.queries.getAvailableActions()`: ordinary action discovery. */
export interface AvailableActionsView {
  readonly campaignEnded: boolean;
  readonly advanceTurn: ActionAvailability;
  /** Whether `hireAgents` of one Agent would succeed. */
  readonly hireAgents: ActionAvailability;
  readonly purchaseUpgrade: readonly ({ readonly upgrade: string } & ActionAvailability)[];
  /** The Agents that can be ordered. */
  readonly agentsThatCanTakeOrders: readonly string[];
  readonly assignAgents: {
    readonly assignments: readonly SimpleAssignment[];
    /** How many more Agents can be ordered to Training under the Training cap. */
    readonly trainingPlacesLeft: number;
    /** ECON, Caps on assigning Agents: the places left under the Contracting cap. */
    readonly contractingPlacesLeft: number;
  };
  /** The Agents that can be dismissed. */
  readonly dismissableAgents: readonly string[];
  /** The Leads an Investigation can be started for now. */
  readonly startInvestigation: readonly string[];
  /** The Active Investigations that accept Agents. */
  readonly assignAgentsToInvestigation: readonly string[];
  readonly deployAgents: {
    /** The Active Mission sites. */
    readonly missionSites: readonly string[];
    /** How many more Agents can be deployed under the Transport cap. */
    readonly transportPlacesLeft: number;
  };
}

/**
 * TCOMBAT, Tactical combat in the Session API: what `session.combatSimulator.getContent()` returns, i.e. what the
 * simulators read of the Game build where there is no Current campaign.
 */
export interface CombatSimulatorContent {
  readonly weapons: GameDataView['weapons'];
  readonly armors: GameDataView['armors'];
  readonly ranks: GameDataView['ranks'];
  readonly enemyArchetypes: readonly {
    readonly id: string;
    readonly name: string;
    readonly abbreviation: string;
    /** ATTR: their level in each of the twelve Attributes, in hundredths. */
    readonly level: number;
  }[];
  /** Every MissionSiteArchetype, with its Combat map and how many Enemies of which EnemyArchetypes it has. */
  readonly missionSiteArchetypes: readonly {
    readonly id: string;
    readonly name: string;
    /** MISSION, MissionSiteArchetype: `initiative` or `response`. */
    readonly kind: string;
    /** FACTION, Faction operation level: of the `response` kind, and null for the `initiative` kind. */
    readonly operationLevel: number | null;
    readonly combatMap: string;
    readonly teamLimit: number;
    readonly enemies: readonly { readonly archetype: string; readonly count: number }[];
    /** COMBAT, Combat rating: that of all its Enemies as created. */
    readonly enemiesCombatRating: number;
  }[];
}

/** The properties of the GDRs that are Player-visible; decimal numbers are given as written. */
export interface GameDataView {
  readonly gameBuild: string;
  readonly agentArchetype: {
    readonly id: string;
    readonly name: string;
    /** ATTR: the level that a new Agent has on average in each of the twelve Attributes, in hundredths. */
    readonly level: number;
    /** AGENT, Attributes of a new Agent: by how many whole levels each Attribute can lie above or below that. */
    readonly levelSpread: number;
    /** ATTR, Stats: the Health that level gives, in hundredths. */
    readonly mostHealthHundredths: number;
    readonly weapon: string;
    readonly armor: string;
    /** COMBAT, Combat rating: that of an average new Agent with `weapon` and `armor`. */
    readonly combatRating: number;
  };
  /**
   * ATTR, Attribute points: what a level costs, and what the first Mission, the second, and so on bring, the last one of
   * which holds for every later one too; `levelCostGrowth` is in hundredths.
   */
  readonly attributeParameters: {
    readonly levelCost: number;
    readonly levelCostGrowth: number;
    readonly missionPoints: readonly number[];
  };
  readonly agentParameters: Readonly<Record<string, number>>;
  readonly combatParameters: Readonly<Record<string, string>>;
  /** COMBAT, CombatRatingParameters: `baseLevel` and each `levelGrowth` are in hundredths. */
  readonly combatRatingParameters: RatingParameters;
  /** ODDS, OddsModel. */
  readonly oddsModel: OddsModelGdr;
  /** ODDS, AftermathModel. */
  readonly aftermathModel: AftermathModelGdr;
  /** TSTRAIN, Exhaustion of a fight: nobody of this exhaustion or more is Able to fight. */
  readonly collapseExhaustion: number;
  readonly recoveryParameters: Readonly<Record<string, number>>;
  readonly investigationParameters: {
    /** A decimal number, as written. */
    readonly teamEfficiencyExponent: string;
    readonly requiredProgressMaxPct: number;
    readonly assessmentThresholdPct: number;
    /** AGENT, Work contribution: what a working member brings, in hundredths of a progress point. */
    readonly progressPerAgentHundredths: number;
    readonly progressPerLevelHundredths: number;
  };
  readonly economy: Readonly<Record<string, number>>;
  readonly weapons: readonly {
    readonly id: string;
    readonly name: string;
    readonly damage: number;
    /** COMBAT, Damage: the inclusive bounds of the damage of a hit for a weapon damage equal to `damage`. */
    readonly damageOfAHit: { readonly min: number; readonly max: number };
    readonly price: number | null;
    readonly ammoType: string | null;
    /** Display content: how an attack with it looks and sounds, which the Quick combat replay draws. */
    readonly shot: WeaponShot;
    /** COMBAT, Combat rating of a Weapon. */
    readonly combatRating: number;
    /** TCOMBAT, WeaponHandling: what the formulas of the Mechanics articles read of it; null for a Weapon without one. */
    readonly handling: {
      /** In hundredths of a kilogram. */
      readonly weightHundredths: number;
      /** What a shot with it reads; null for a Weapon with which nobody shoots, e.g. a Knife. Each time is in Ticks. */
      readonly shooting: {
        readonly raise: number;
        readonly aimHalfTime: number;
        /** Each in hundredths of a degree; `tracking` for each Time Unit. */
        readonly startSpreadHundredths: number;
        readonly bestSpreadHundredths: number;
        readonly kickHundredths: number;
        readonly trackingHundredths: number;
        /** How many rounds a full Magazine holds. */
        readonly magazine: number;
      } | null;
    } | null;
  }[];
  /** COMBAT, Armor: every Armor GDR, with its `base_armor` as `armor`. */
  readonly armors: readonly {
    readonly id: string;
    readonly name: string;
    readonly armor: number;
    /** COMBAT, Combat rating of a Weapon: that of an Armor. */
    readonly combatRating: number;
    readonly price: number | null;
  }[];
  /** COMBAT, AmmoType: every AmmoType GDR. */
  readonly ammoTypes: readonly {
    readonly id: string;
    readonly name: string;
    readonly price: number;
  }[];
  /** TCOMBAT, Explosives: every Explosive GDR. */
  readonly explosives: readonly (ExplosiveEffectsView & {
    readonly id: string;
    readonly name: string;
    /** The damage that its Blast does to somebody at the Blast point. */
    readonly damage: number;
    /** In hundredths of a kilogram. */
    readonly weightHundredths: number;
    /** The greatest distance of the Tile it is sent to, in Tiles; null for one that is set down. */
    readonly range: number | null;
    readonly price: number | null;
    /** COMBAT, Combat rating of a Weapon. */
    readonly combatRating: number;
  })[];
  readonly enemyArchetypes: readonly {
    readonly id: string;
    readonly name: string;
    readonly abbreviation: string;
    /** ATTR: the level of an Enemy of this kind in each of the twelve Attributes, in hundredths. */
    readonly level: number;
    /** ATTR, Stats: the Health that level gives, in hundredths. */
    readonly mostHealthHundredths: number;
    readonly terror: number;
    readonly weapon: string;
    readonly armor: string;
    /** How many of which Explosives an Enemy of this kind carries, by the identifier of the Explosive. */
    readonly explosives: Readonly<Record<string, number>>;
    /** MISSION, Mission site creation: the Combat rating of an Enemy of this kind as created. */
    readonly combatRating: number;
  }[];
  readonly missionSiteArchetypes: readonly {
    readonly id: string;
    readonly name: string;
    readonly kind: string;
    /** MISSION, MissionSiteArchetype: only for the `initiative` kind, e.g. "first apprehension". */
    readonly firstWinPhrase: string | null;
    readonly expiresInTurns: number;
    readonly combatMap: string;
    readonly teamLimit: number;

    readonly enemies: readonly { readonly enemyArchetype: string; readonly count: number }[];
    readonly enemiesCombatRating: number;
    readonly onWin: ConsequenceView | null;
    readonly operationLevel: number | null;
  }[];
  readonly factionOperationLevels: readonly {
    readonly id: string;
    readonly level: number;
    readonly name: string;
    readonly onWin: { readonly money: number; readonly funding: number };
    readonly onIgnoredOrLost: {
      readonly panicIncreaseHundredths: number;
      readonly funding: number;
      readonly defeat: boolean;
    };
  }[];
  readonly names: {
    readonly agency: string;
    readonly investigation: string;
    readonly mission: string;
  };
  /** VIS, Background artwork: every BackgroundArtwork GDR; display content that no game behavior reads. */
  readonly backgroundArtworks: readonly {
    readonly id: string;
    /** The Detail view, by its name in lowercase words joined by underscores, e.g. `missions`. */
    readonly detailView: string;
    /** The image path relative to the Spec repo root, e.g. `assets/images/agents_background.png`. */
    readonly image: string;
    readonly opacityPct: number;
  }[];
  /** TSUM, Special events: every SpecialEvent GDR, in Game build order; display content. */
  readonly specialEvents: readonly {
    readonly id: string;
    readonly trigger: 'campaign_start' | 'tutorial_intro';
    readonly title: string;
    readonly text: string;
    /** Only for `tutorial_intro`: its points in authored order; empty when it has none. */
    readonly points: readonly {
      readonly heading: string;
      readonly text: string;
      readonly icon: 'agents' | 'support' | 'objective' | 'bubble' | 'records' | 'compendium';
    }[];
  }[];
  /** GUI, Ranks: every Rank GDR, highest `min_level` first; display content. */
  readonly ranks: readonly {
    readonly id: string;
    readonly name: string;
    readonly abbreviation: string;
    /** The least Average level of the Rank, in hundredths. */
    readonly minLevel: number;
    readonly mark: 'chevron' | 'bar' | 'star' | null;
    readonly count: 1 | 2 | 3 | null;
  }[];
}

/**
 * COMP, Article resolution: one segment of a resolved templated text. Joined in order, the texts of the segments are
 * the templated text with every Placeholder replaced.
 *
 * - `text`: plain text.
 * - `value`: an Inserted value, the text that replaced one Placeholder, already formatted.
 * - `link`: an Article link, with the identifier of the Player-visible article it links to.
 */
export type ArticleSegmentView =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'value'; readonly text: string }
  | ArticleLinkView;

/** COMP, Article links: an Article link, with its text and the identifier of the Player-visible article it links to. */
interface ArticleLinkView {
  readonly kind: 'link';
  readonly text: string;
  readonly article: string;
}

/**
 * COMP, Player-visible information: one Player-visible Compendium article in its resolved form, never as authored. An
 * article that is not Player-visible is absent from every result.
 */
export interface CompendiumArticleView {
  readonly id: string;
  readonly category: 'guide' | 'mechanics' | 'subject';
  /** COMP, Displayed title. */
  readonly title: string;
  /** The identifier of the GDR a Subject article is about; absent for a Guide article or a Mechanics article. */
  readonly subject: string | null;
  /** The Type of the subject GDR, e.g. `EnemyArchetype`; absent for a Guide article or a Mechanics article. */
  readonly subjectType: string | null;
  /** COMP, CompendiumArticle: the subject Type a Guide or Mechanics article is listed under, e.g. `AgentArchetype`. */
  readonly listedUnder: string | null;
  /** COMP, CompendiumArticle: the `section` of a Mechanics article, e.g. `Campaign`. */
  readonly section: string | null;
  /** COMP, CompendiumArticle: the Attribute that a Mechanics article explains; absent for every other article. */
  readonly attribute: Attribute | null;
  /**
   * COMPV, Subject order: the place of the subject among the GDRs of its Type in Subject order, from 0; absent for a
   * Guide article, a Mechanics article, or a subject of a Type without a Data sheet.
   */
  readonly subjectOrder: number | null;
  /**
   * COMPV, Article sections: what the GDR of the Lead a Subject article is about tells of its kind; absent for an
   * article about anything else. Whether its `on_completion` creates a Mission site, and whether it can be investigated
   * only once, i.e. its `investigate_again` is `never`.
   */
  readonly subjectLead: {
    readonly createsMissionSite: boolean;
    readonly investigatedOnlyOnce: boolean;
  } | null;
  readonly body: readonly ArticleSegmentView[];
  /** The resolved formula rows in authored order; empty unless the article is a Mechanics article. */
  readonly formulas: readonly {
    readonly label: readonly ArticleSegmentView[];
    readonly text: readonly ArticleSegmentView[];
  }[];
  /** COMP, See also: the See also entries in authored order, each under the displayed title of its article. */
  readonly seeAlso: readonly ArticleLinkView[];
}

/**
 * TUTOR, TutorialBubble: one Tutorial bubble, its `text` with every Placeholder replaced as in a Compendium article.
 * Whether it is shown also depends on Global configuration, which the GUI reads.
 */
export interface TutorialBubbleView {
  readonly id: string;
  /** Its Tutorial anchor, e.g. `agents_view.exhaustion_column`. */
  readonly anchor: string;
  readonly title: string;
  /** Plain text and Inserted values only; a bubble's text has no Article links. */
  readonly text: readonly ArticleSegmentView[];
  /** The identifier of the Compendium article its Tutorial note links to, or none. */
  readonly article: string | null;
  /** Whether its `visible_when`, if any, holds in the Current world state. */
  readonly visible: boolean;
}

/**
 * The Combat ratings of a team of Agents and of a Mission site's Enemies, how likely the team is to win there, what it
 * would have to shoot with, and whether deploying is accepted.
 */
export interface DeploymentPreview {
  readonly teamCombatRating: number;
  readonly enemiesCombatRating: number | null;
  /** ODDS, Odds of a Mission: from 0 to 1; null without a Mission site, and for nobody. */
  readonly odds: number | null;
  /**
   * EQUIP, Rounds for a Mission: with how many rounds each of these Agents would set out beside those who are Deployed
   * already, by Instance ID; an Agent whose Weapon uses no AmmoType is left out.
   */
  readonly rounds: Readonly<Record<string, number>>;
  readonly accepted: boolean;
  readonly reason: string | null;
  readonly message: string | null;
}

/**
 * One `player.actions` operation with its arguments, for PAPI, Action preview; e.g.
 * `{ name: 'assignAgents', args: { agents: ['agent-1'], assignment: 'Contracting' } }`. `args` names each argument as
 * the operation's parameter is named.
 */
export interface PlayerActionRequest {
  readonly name: keyof PlayerApi['actions'];
  readonly args: Readonly<Record<string, unknown>>;
}

/**
 * The changes one collection of a World state query result went through: every element that entered it or whose
 * Player-visible information changed, as the query now returns it, and, only when elements entered or left it, the
 * Instance IDs of all its elements in the order the query now returns them.
 */
export interface CollectionChanges<T extends { readonly id: string }> {
  readonly changed: readonly T[];
  readonly order?: readonly string[];
}

/**
 * PAPI, Action results: every change a successful gameplay action made to what `getCurrentLiveWorldState()` and
 * `getCurrentRetiredWorldState()` return. A property that is absent is unchanged; the Agency is always present.
 * Applying the changes to both results from before the action gives exactly both results after it.
 */
export interface WorldStateChanges {
  readonly live: {
    readonly turn?: number;
    readonly panicHundredths?: number;
    readonly panicLimit?: number;
    readonly ending?: CurrentLiveWorldStateView['ending'];
    readonly agency: AgencyView;
    readonly agents?: CollectionChanges<AgentView>;
    readonly investigations?: CollectionChanges<InvestigationView>;
    readonly missionSites?: CollectionChanges<MissionSiteView>;
    readonly missions?: CollectionChanges<MissionView>;
    readonly factions?: CollectionChanges<FactionView>;
  };
  readonly retired: {
    readonly leads?: CollectionChanges<LeadView>;
    readonly agents?: CollectionChanges<AgentView>;
    readonly investigations?: CollectionChanges<InvestigationView>;
    readonly missionSites?: CollectionChanges<MissionSiteView>;
    readonly missions?: CollectionChanges<MissionView>;
  };
}

/** What a gameplay action other than Advance turn returns: whether it committed, and what it changed. */
export interface ActionOutcome extends CommitOutcome {
  readonly changes: WorldStateChanges;
}

/** Player API: ordinary gameplay queries and actions. */
export interface PlayerApi {
  readonly queries: {
    getCurrentLiveWorldState(): Result<CurrentLiveWorldStateView>;
    getCurrentRetiredWorldState(): Result<CurrentRetiredWorldStateView>;
    getCampaignConfiguration(): Result<CampaignConfigurationView>;
    /** None before the first committed Advance turn. */
    getTurnReport(): Result<TurnReport | null>;
    getHistory(): Result<HistoryView>;
    getAvailableActions(): Result<AvailableActionsView>;
    getGameData(): Result<GameDataView>;
    /** COMP: the Player-visible Compendium articles in their resolved form, in Game build order. */
    getCompendiumArticles(): Result<readonly CompendiumArticleView[]>;
    /**
     * COMP, Player-visible information, Article term lookup: the identifier of the Player-visible article that has
     * an Article term equal to the text ignoring case, or null when there is none.
     */
    getArticleForTerm(text: string): Result<string | null>;
    /**
     * TUTOR, TutorialBubble: every TutorialBubble GDR, in Game build order, with whether its `visible_when` holds in
     * the Current world state; display content for the GUI.
     */
    getTutorialBubbles(): Result<readonly TutorialBubbleView[]>;
    previewDeployment(missionSite: string | null, agents: readonly string[]): Result<DeploymentPreview>;
    /**
     * AVIEW, Equip grid: the Combat rating each of these Serving Agents would have wearing the Weapon or Armor
     * `equipment` in place of the one they wear of that kind, or carrying an Explosive, by Agent, as their Agent view
     * would report it after `equipAgent`; it changes nothing and is not a Player action.
     */
    previewEquipment(equipment: string, agents: readonly string[]): Result<Readonly<Record<string, number>>>;
    /**
     * INVSTG, Team progress estimate: the gain per Advance turn, in hundredths of a progress point, of a team of
     * exactly these Serving Agents once they all work; 0 for an empty list.
     */
    estimateTeamProgressGain(agents: readonly string[]): Result<number>;
    /**
     * PAPI, Action preview: whether the engine would accept `action` from this Principal in the Current world state,
     * and the rejection it would give otherwise. It changes nothing and is not a Player action.
     */
    previewAction(action: PlayerActionRequest): Result<ActionAvailability>;
  };
  readonly actions: {
    assignAgents(agents: readonly string[], assignment: SimpleAssignment): Promise<Result<ActionOutcome>>;
    /** ECON, Hiring Agents: hires `count` Agents in one Player action, or none when they do not all fit. */
    hireAgents(count: number): Promise<Result<ActionOutcome>>;
    dismissAgents(agents: readonly string[]): Promise<Result<ActionOutcome>>;
    purchaseUpgrade(upgrade: string): Promise<Result<ActionOutcome>>;
    /**
     * EQUIP, Equipping Agents: has a Serving Agent wear a Weapon or an Armor, or carry `count` of an Explosive, all
     * through Storage; a count is given for an Explosive alone.
     */
    equipAgent(agent: string, equipment: string, count?: number): Promise<Result<ActionOutcome>>;
    /** EQUIP, Equipping Agents: several `equipAgent` changes in one Player action, in order, all or none. */
    equipAgents(changes: readonly EquipChangeView[]): Promise<Result<ActionOutcome>>;
    /** EQUIP, Buying Items. */
    buyItems(items: readonly ItemEntryView[]): Promise<Result<ActionOutcome>>;
    /** EQUIP, Selling Items: `takeEquipped` lets Items that Agents wear be sold. */
    sellItems(items: readonly ItemEntryView[], takeEquipped: boolean): Promise<Result<ActionOutcome>>;
    startInvestigation(lead: string, agents: readonly string[]): Promise<Result<ActionOutcome>>;
    assignAgentsToInvestigation(
      investigation: string,
      agents: readonly string[],
    ): Promise<Result<ActionOutcome>>;
    deployAgents(missionSite: string, agents: readonly string[]): Promise<Result<ActionOutcome>>;
    /**
     * MISSION, Mission resolution: resolves every Deployed Mission, those in `decided` as somebody has played them or by
     * settling them quickly, and every other by auto-resolving it. Returns no changes; see PAPI, Action results.
     */
    advanceTurn(decided?: readonly DecidedMission[]): Promise<Result<CommitOutcome>>;
  };
}

/** MISSION, Mission resolution: a Mission that is not auto-resolved. */
export type DecidedMission = PlayedMission | SettledMission;

/** MISSION, Settling a Mission quickly: a Mission that nobody is to fight. */
interface SettledMission {
  /** The Instance ID of the Mission. */
  readonly mission: string;
  readonly settled: true;
}

/** MISSION, Playing a Mission: a Mission whose Tactical combat somebody has played. */
export interface PlayedMission {
  /** The Instance ID of the Mission. */
  readonly mission: string;
  /**
   * TCOMBAT, Tactical setup seed: that of its Tactical combat, with the Tactical inputs of whoever led the Agents; see
   * `playedSetupSeedOf`.
   */
  readonly setupSeed: string;
  /** MISSION, Redoing a Mission: whether it can still be redone, because it was auto-resolved before; by default not. */
  readonly redoable?: boolean;
}

/** An Autopilot AI that a Game build offers. */
export interface AutopilotAi {
  readonly id: string;
  readonly name: string;
  /**
   * Plays on through Player API: makes queries and commits at least one Player action, or requests Advance turn. The
   * engine calls it again until the Autopilot engagement ends; see AUTO, What an Autopilot AI receives.
   */
  step(api: { readonly player: PlayerApi }): Promise<void> | void;
}
