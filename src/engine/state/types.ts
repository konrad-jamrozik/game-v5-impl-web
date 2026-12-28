/**
 * Campaign state: World state, i.e. Current world state and World history, and Campaign configuration; see CSTATE,
 * Campaign state composition. It consists of Authoritative values only, and every stored quantity is a whole
 * number. Every Campaign instance has exactly the four properties Instance ID, Archetype reference, Constants, and
 * State; see CINST, Campaign instance structure.
 */
import type { Attribute } from '../../gdr/index.ts';
import type { RngState } from '../../kernel/index.ts';
import type { RandomOverride } from '../random.ts';

export interface Instance<C, S> {
  /** Instance ID. */
  readonly id: string;
  /** Archetype reference: the identifier of the Archetype GDR. */
  readonly archetype: string;
  readonly constants: C;
  state: S;
}

// ---- Agency (ECON) -------------------------------------------------------------------------------

export interface AgencyState {
  /** May be negative. */
  money: number;
  funding: number;
  /** For each Upgrade GDR, the number of times the Agency has purchased it. */
  acquisitions: Record<string, number>;
  /** ECON, Agency properties: whether Contracting is unlocked; once true, it stays true. */
  contractingUnlocked: boolean;
  /** EQUIP, Storage: for each Item and AmmoType, the count the Agency holds and no Agent wears; absent is 0. */
  storage: Record<string, number>;
}
export type Agency = Instance<Record<string, never>, AgencyState>;

// ---- Agent (AGENT) -------------------------------------------------------------------------------

/** AGENT, Agent status. An Agent is Serving exactly when it is At assignment, In transit, or Recovering. */
export type AgentStatus = 'AtAssignment' | 'InTransit' | 'Recovering' | 'Killed' | 'Dismissed';

/** AGENT, Agent statuses: Serving. */
export function isServing(agent: { readonly status: AgentStatus }): boolean {
  return agent.status === 'AtAssignment' || agent.status === 'InTransit' || agent.status === 'Recovering';
}
export type SimpleAssignment = 'Standby' | 'Contracting' | 'Training';

export type Assignment =
  | { readonly kind: 'Standby' }
  | { readonly kind: 'Contracting' }
  | { readonly kind: 'Training' }
  | { readonly kind: 'Recovery' }
  | { readonly kind: 'Investigation'; readonly investigation: string }
  | { readonly kind: 'Deployed'; readonly mission: string };

export interface Participation {
  readonly kind: 'Investigation' | 'Mission';
  readonly id: string;
}

export interface AgentConstants {
  readonly agency: string;
  readonly turnHired: number;
  /** AGENT, Agent names: the two parts of the Agent name, kept apart because either can hold a space. */
  readonly firstName: string;
  /** Empty for an Agent with one name only, whose Agent name is its first name alone. */
  readonly lastName: string;
}

/** ATTR, Attribute points: how many a person has of each Attribute, from level 0 on, each a whole number. */
export type AttributePoints = Readonly<Record<Attribute, number>>;

export interface AgentState {
  status: AgentStatus;
  /** ATTR, Attribute points: from which their levels follow; growth puts another object in the place of this one. */
  attributePoints: AttributePoints;
  /**
   * AGENT, Health: the Health lost, a Decimal quantity held in hundredths. What is left is a Derived value, their most
   * Health less this, so that whoever grows tougher is better off at once.
   */
  healthLostHundredths: number;
  /** AGENT, Exhaustion and Exact exhaustion: the stored Exact exhaustion, held in hundredths. */
  exactExhaustionHundredths: number;
  /** A reference to the Weapon GDR. */
  weapon: string;
  /** A reference to the Armor GDR. */
  armor: string;
  /**
   * EQUIP, Equipping Agents: how many of each Explosive they carry, by its identifier, in the order of the GDRs, without
   * those of which they carry none.
   */
  explosives: Readonly<Record<string, number>>;
  /** Present exactly when the Agent is Serving. */
  assignment: Assignment | null;
  participationHistory: Participation[];
  /** AGENT, Service record: the number of Enemies whom the Agent has killed. */
  enemiesKilled: number;
  /** AGENT, Service record: present exactly when the Agent is Terminated. */
  turnTerminated: number | null;
  /** AGENT, Service record: present exactly when the Agent is Killed. */
  killedBy: KilledBy | null;
}
/**
 * AGENT, Service record: the Mission site where an Agent was Killed, and the Enemy who killed them; null where nobody of
 * the Enemies did, e.g. a Blast of their own side.
 */
export interface KilledBy {
  readonly enemy: string | null;
  readonly missionSite: string;
}
export type Agent = Instance<AgentConstants, AgentState>;

// ---- Faction (FACTION) ---------------------------------------------------------------------------

export interface FactionState {
  /** A reference to the FactionActivityLevel GDR. */
  activityLevel: string;
  /** Absent exactly when the Faction activity level is a final level. Never Player-visible. */
  turnsUntilNextLevel: number | null;
  /**
   * Never Player-visible. For a Faction that is not Eliminated, absent exactly when its Faction activity level has no
   * operations, i.e. its `operation_every_turns` is `null`.
   */
  turnsUntilNextOperation: number | null;
  eliminated: boolean;
  eliminatedTurn: number | null;
}
export type Faction = Instance<Record<string, never>, FactionState>;

// ---- Investigation (INVSTG) ----------------------------------------------------------------------

export type InvestigationLifecycle = 'Active' | 'Completed' | 'Abandoned';

export interface InvestigationConstants {
  /** A reference to the Lead GDR. */
  readonly lead: string;
  readonly turnStarted: number;
  /** The Actual required progress, in progress points; hidden from the player. */
  readonly actualRequiredProgress: number;
}

export interface InvestigationState {
  lifecycle: InvestigationLifecycle;
  /** Investigation progress, in hundredths of a progress point. */
  progress: number;
  /** INVSTG, Assessment: changes only from false to true. */
  assessed: boolean;
  currentTeam: string[];
}
export type Investigation = Instance<InvestigationConstants, InvestigationState>;

// ---- Mission site, Mission, Enemy (MISSION, COMBAT) ----------------------------------------------

export type MissionSiteKind = 'Initiative' | 'Response';
export type MissionSiteLifecycle = 'Active' | 'Deployed' | 'Concluded' | 'Expired' | 'Cancelled';

export type MissionSiteOrigin =
  | { readonly kind: 'Investigation'; readonly investigation: string }
  | {
      /** A Faction operation occurrence. */
      readonly kind: 'FactionOperation';
      readonly initiatingFaction: string;
      /** A reference to the FactionOperationLevel GDR. */
      readonly operationLevel: string;
    }
  | {
      /** MISSION, Scheduled origin: the origin of a Scheduled Mission site. */
      readonly kind: 'Scheduled';
      /** A reference to the ScheduledMissionSite GDR that created it. */
      readonly scheduledMissionSite: string;
      /** The initiating Faction, which is also the target Faction. */
      readonly initiatingFaction: string;
      /** A reference to the FactionOperationLevel GDR whose `level` is the MissionSiteArchetype's `operation_level`. */
      readonly operationLevel: string;
    };

export interface MissionSiteConstants {
  readonly kind: MissionSiteKind;
  readonly origin: MissionSiteOrigin;
  readonly targetFaction: string;
  readonly turnCreated: number;
  /** MISSION, Mission site properties: the Combat rating of its Enemies taken as one side, as created. */
  readonly creationCombatRating: number;
}

export interface MissionSiteState {
  lifecycle: MissionSiteLifecycle;
  turnsUntilExpiration: number;
  /** The Enemies present, in their creation order. */
  enemies: string[];
}
export type MissionSite = Instance<MissionSiteConstants, MissionSiteState>;

export type MissionLifecycle = 'Deployed' | 'Won' | 'Lost';

export interface MissionConstants {
  readonly missionSite: string;
  readonly turnDeployed: number;
  readonly teamSent: readonly string[];
}

export interface MissionState {
  lifecycle: MissionLifecycle;
  currentTeam: string[];
}
export type Mission = Instance<MissionConstants, MissionState>;

export interface EnemyConstants {
  readonly missionSite: string;
}

export interface EnemyState {
  /** ATTR: their level in each of the twelve Attributes, in hundredths, which nothing changes. */
  level: number;
  /** AGENT, Health, and Exhaustion and Exact exhaustion: held as an Agent's are. */
  healthLostHundredths: number;
  exactExhaustionHundredths: number;
  /** References to a Weapon GDR and an Armor GDR. */
  weapon: string;
  armor: string;
}
export type Enemy = Instance<EnemyConstants, EnemyState>;

// ---- Combat report (COMBAT) ----------------------------------------------------------------------

export type CombatOutcome = 'Won' | 'Wiped' | 'Retreated';
export type CombatantCondition = 'ableToFight' | 'incapacitated' | 'dead';

export interface CombatParticipantReport {
  readonly id: string;
  readonly side: 'agent' | 'enemy';
  /**
   * Base skill, current health, and the damage values are in hundredths for every Combatant, an Agent's being Decimal
   * quantities and an Enemy's whole numbers times 100; exhaustion is the whole exhaustion. One unit for both sides
   * keeps the report uniform, and every such field is named for hundredths so that code which takes its value for
   * whole units fails to compile instead of misreading it.
   */
  readonly start: {
    readonly skillHundredths: number;
    readonly currentHealthHundredths: number;
    /** The effective max health. */
    readonly maxHealth: number;
    readonly exhaustion: number;
    /** The effective weapon damage. */
    readonly weaponDamage: number;
    /**
     * COMBAT, Combat report, Starting values: the Weapon it is equipped with. A participant given as explicit values
     * has none, and neither has a Combat report written before the Combat report held it.
     */
    readonly weapon?: string;
    /** The effective armor, which is also the current armor at Combat start. */
    readonly armor: number;
    readonly effectiveSkill: number;
    /**
     * COMBAT, Combat report, Starting values: its Combat rating, 0 when it was not able to fight. A Combat report
     * written before the Combat report held it has none.
     */
    readonly combatRating?: number;
    readonly incapacitated: boolean;
  };
  readonly final: {
    readonly currentHealthHundredths: number;
    /** COMBAT, Combat-only properties: the current armor when the Combat ended. */
    readonly currentArmor: number;
    readonly exhaustion: number;
    readonly effectiveSkill: number;
    readonly condition: CombatantCondition;
  };
  readonly damageDealtHundredths: number;
  readonly damageTakenHundredths: number;
}

export interface AttackRecord {
  readonly round: number;
  readonly attacker: string;
  readonly defender: string;
  /** The attacker's effective skill. */
  readonly a: number;
  /** The defender's effective skill. */
  readonly d: number;
  /** COMBAT, Hit outcome: the hit chance in thousandths, from 1 to 999; the hit was drawn with hit chance / 1000. */
  readonly hitChance: number;
  /**
   * COMBAT, Hit outcome: the hit roll, a whole number from 0 to 999 that is less than the hit chance exactly when the
   * attack hits. Absent from a Combat report written before the Combat log held it.
   */
  readonly hitRoll?: number;
  readonly hit: boolean;
  /** Absent, not zero, for a miss. */
  readonly damage: number | null;
  /** COMBAT, Effects of an attack, step 3: the current armor the attack took from the defender; 0 for a miss. */
  readonly armorRemoved: number;
  /** In hundredths, as is each current health below; exhaustion is whole. */
  readonly healthRemovedHundredths: number;
  readonly attackerAfter: {
    readonly currentHealthHundredths: number;
    readonly exhaustion: number;
    /**
     * COMBAT, Combat report, item 9: its Combat rating after the attack, 0 when not able to fight; absent in a Combat
     * report written before the Combat log held it.
     */
    readonly combatRating?: number;
  };
  readonly defenderAfter: {
    readonly currentHealthHundredths: number;
    readonly exhaustion: number;
    /** The defender's current armor after the attack. */
    readonly currentArmor: number;
    /** As the attacker's. */
    readonly combatRating?: number;
  };
  readonly defenderDead: boolean;
  readonly defenderIncapacitated: boolean;
  readonly attackerIncapacitated: boolean;
  /** COMBAT, Combat report, item 9: the AmmoType of the round an Agent's attack spent, or null. */
  readonly ammoSpent: string | null;
  /**
   * COMBAT, Combat report, item 9: the AmmoType that had run out when an Agent attacked with the Fallback Weapon
   * because of it, or null.
   */
  readonly outOfAmmo: string | null;
}

/** COMBAT, Combat report: that of a Combat, which only the Combat simulator (CSIM) fights. */
export interface CombatReport {
  readonly outcome: CombatOutcome;
  readonly rounds: number;
  /** The Agents' side in its fixed order. */
  readonly agents: readonly string[];
  /** The Enemies' side in its fixed order. */
  readonly enemies: readonly string[];
  readonly participants: readonly CombatParticipantReport[];
  /** The Combat rating of each side at Combat start, as round 0, and at the end of every Combat round. */
  readonly ratings: readonly { readonly round: number; readonly agents: number; readonly enemies: number }[];
  readonly log: readonly AttackRecord[];
  /** COMBAT, Combat report, item 8: the rounds at hand at Combat start and left at Combat end, per limited AmmoType. */
  readonly ammo: readonly { readonly ammoType: string; readonly start: number; readonly end: number }[];
}

// ---- Tactical combat of a Mission (MISSION, TCOMBAT) ---------------------------------------------

/** What of the things that a Tactical combat uses up somebody has at a moment of it. */
export interface CarriedInFight {
  /** TCOMBAT, Spare rounds: those in their Magazine among them; null for one who never runs out of them. */
  readonly rounds: number | null;
  /** How many of each Explosive, by its identifier, without those of which they have none. */
  readonly explosives: Readonly<Record<string, number>>;
}

/** MISSION, Tactical combat report: one Combatant of the Tactical combat of a Mission. */
export interface CombatantReport {
  /** The Instance ID of the Agent or the Enemy. */
  readonly id: string;
  readonly side: 'agent' | 'enemy';
  /** ATTR, Average level, when the Tactical combat started, in hundredths. */
  readonly averageLevel: number;
  readonly mostHealthHundredths: number;
  /** References to a Weapon GDR and an Armor GDR. */
  readonly weapon: string;
  readonly armor: string;
  readonly start: CarriedInFight & {
    readonly healthHundredths: number;
    readonly armorPoints: number;
    readonly exhaustion: number;
  };
  readonly final: CarriedInFight & {
    readonly healthHundredths: number;
    readonly armorPoints: number;
    /** What the Tactical combat left them with, before the Mission exhaustion of an Agent. */
    readonly exhaustion: number;
    readonly exactExhaustionHundredths: number;
    readonly condition: CombatantCondition;
    /** TSTRAIN, Stun: whether it is their Stun that has them Incapacitated. */
    readonly unconscious: boolean;
  };
  /** Of the dead: the Instance ID of who killed them; null for one whom a burn killed, and for whoever is alive. */
  readonly killedBy: string | null;
  /** The Health that they took from the other side, and the Health that they lost. */
  readonly damageDealtHundredths: number;
  readonly damageTakenHundredths: number;
}

/** MISSION, Tactical combat report: what the Turn report holds of the Tactical combat of a Mission. */
export interface TacticalCombatReport {
  readonly mission: string;
  readonly outcome: CombatOutcome;
  /** How long it took, in Ticks. */
  readonly time: number;
  /** The Agents and then the Enemies, each side in the order in which it fought. */
  readonly combatants: readonly CombatantReport[];
  /** The Combat rating of each side when it started and when it ended. */
  readonly ratingsStart: { readonly agents: number; readonly enemies: number };
  readonly ratingsEnd: { readonly agents: number; readonly enemies: number };
  /**
   * TCOMBAT, Tactical setup seed: what it is fought again from; null for one that the Prologue arranged, which nobody
   * fought.
   */
  readonly setupSeed: string | null;
  /**
   * MISSION, Redoing a Mission: whether the Player can still have it fought anew. One that they played from the start
   * stands.
   */
  readonly redoable: boolean;
}

// ---- Campaign-wide values (ENDING, LEAD, TURN) ---------------------------------------------------

export type CampaignEnding = 'Victory' | 'Defeat';
/** ENDING, Ending reasons: the exhaustive set. */
export type EndingReason =
  | 'CampaignObjectiveAchieved'
  | 'PanicAtTheLimit'
  | 'MoneyBelowZero'
  | 'ExistentialOperationNotStopped';

export interface CurrentWorldState {
  /** The Campaign seed; never Player-visible. */
  readonly seed: string;
  rng: RngState;
  /**
   * For each Campaign instance Type, by its Instance ID prefix, e.g. `mission-site`, the number its next Campaign
   * instance takes; a Type with no Campaign instance yet is absent and starts at 1. See CINST, Campaign instance
   * identity.
   */
  nextInstanceNumbers: Record<string, number>;
  /** Pending random outcome overrides; see DEV, Random outcome overrides. */
  randomOverrides: RandomOverride[];
  turn: number;
  /** ENDING, Panic: a Decimal quantity from 0 to 100, held in hundredths, i.e. from 0 to 10000. */
  panicHundredths: number;
  ending: CampaignEnding | null;
  endingReasons: EndingReason[];
  endingTurn: number | null;
  agency: Agency;
  agents: Record<string, Agent>;
  factions: Record<string, Faction>;
  investigations: Record<string, Investigation>;
  missionSites: Record<string, MissionSite>;
  missions: Record<string, Mission>;
  enemies: Record<string, Enemy>;
  /**
   * LEAD, Lead discovery: the set of discovered Leads, by GDR identifier, in the order they were discovered and, among
   * Leads discovered in one World state, in Game build order. Part of the Retired world state: no Lead leaves it.
   */
  discoveredLeads: string[];
}

// ---- World history: Turn report, History entries, Turn series ------------------------------------

/** What one consequence of a Mission or a Mission site changed; see MISSION, Consequences. */
export interface ConsequenceRecord {
  readonly money: number;
  readonly fundingChange: number;
  /** The Panic increase and Panic reduction, Decimal quantities in hundredths of a percentage point. */
  readonly panicIncreaseHundredths: number;
  readonly panicReductionHundredths: number;
  readonly eliminatedFaction: string | null;
  /** Whether a `defeat` Effect applied, which loses the Campaign (ENDING, Pending defeat). */
  readonly defeat: boolean;
}

export interface MissionResultRecord {
  readonly mission: string;
  readonly missionSite: string;
  readonly missionSiteArchetype: string;
  readonly kind: MissionSiteKind;
  readonly result: 'Won' | 'Lost';
  readonly killed: readonly string[];
  /** Survivors sent to Recovery. */
  readonly toRecovery: readonly string[];
  /** Survivors sent to Standby. */
  readonly toStandby: readonly string[];
  /** MISSION, Tactical combat report, and AGENT, Growth: what each survivor gained, in the order of the Team sent. */
  readonly growth: readonly GrowthRecord[];
  readonly consequence: ConsequenceRecord;
  /**
   * MISSION, Turn report: the Loss severity of a Lost Response Mission, as a whole number of ten-thousandths, rounded down; absent for
   * any other Mission, and in a record written before Loss scaling.
   */
  readonly lossSeverityTenThousandths?: number;
  /** EQUIP, Turn report: what was used up, the Items lost and returned to Storage, and the spoils of war, as counts. */
  readonly equipment: MissionEquipmentRecord;
  /**
   * LEAD, Turn report: the Leads discovered in this Advance turn that are credited to this Mission, in the order of
   * the Leads discovered; empty for a Lost Mission.
   */
  readonly discoveredLeads: readonly string[];
  /**
   * LEAD, Turn report: the rise in the Contracting cap this Mission brings as the first Won Mission at its Initiative
   * operation level while Contracting is unlocked; 0 otherwise.
   */
  readonly contractingCapRise: number;
}

/** EQUIP, Turn report: what one resolved Mission did to its team's equipment and to Storage, as counts by identifier. */
export interface MissionEquipmentRecord {
  /** The rounds that its team shot, by their AmmoType, and the Explosives that its team used. */
  readonly used: Readonly<Record<string, number>>;
  readonly lost: Readonly<Record<string, number>>;
  readonly returned: Readonly<Record<string, number>>;
  readonly spoils: Readonly<Record<string, number>>;
}

/** AGENT, Growth: what a Mission or a Turn of Training brought one Agent. */
export interface GrowthRecord {
  readonly agent: string;
  /** The Attribute points that each of the twelve Attributes got; 0 where a Turn of Training brought none. */
  readonly points: number;
  /** ATTR, Average level after it, in hundredths. */
  readonly averageLevel: number;
  /** Each Attribute that came to another whole level by it, with that level. */
  readonly reached: Readonly<Partial<Record<Attribute, number>>>;
}

/** INVSTG, Turn report: one Investigation completed in an Advance turn. */
export interface InvestigationCompletedRecord {
  readonly investigation: string;
  /** The gain its Progress gain added in that Advance turn, in hundredths of a progress point. */
  readonly gain: number;
}

/** INVSTG, Turn report: one Investigation completed in an Advance turn, with the Leads credited to it. */
export interface InvestigationCompletedReport extends InvestigationCompletedRecord {
  /**
   * LEAD, Turn report: the Leads discovered in this Advance turn that are credited to this Investigation, in the order
   * of the Leads discovered; absent in a record written before Investigations were credited.
   */
  readonly discoveredLeads?: readonly string[];
}

/** INVSTG, Lead no longer available: one Investigation interrupted in an Advance turn. */
export interface InvestigationInterruptedRecord {
  readonly investigation: string;
  readonly lead: string;
}

export interface TurnReport {
  /** The turn number of the Turn that this Advance turn ended. */
  readonly turn: number;
  readonly transit: { readonly arrived: readonly string[] };
  readonly income: {
    readonly funding: number;
    readonly contractingAgents: number;
    readonly income: number;
    readonly moneyAfter: number;
  };
  readonly upkeep: { readonly servingAgents: number; readonly upkeep: number; readonly moneyAfter: number };
  readonly training: readonly (GrowthRecord & {
    /** The Training gain outcome: whether the Agent gained Attribute points. */
    readonly gained: boolean;
    readonly exhaustionAfter: number;
  })[];
  /** AGENT, Forced return: the Agents that work sent back to Standby in this Advance turn. */
  readonly forcedReturns: readonly {
    readonly agent: string;
    readonly from: 'Contracting' | 'Training' | 'Investigation';
  }[];
  readonly investigations: readonly {
    readonly investigation: string;
    readonly lead: string;
    /** Hundredths of a progress point, as are the other progress values. */
    readonly progressGain: number;
    /** Whether it became Assessed in this step. */
    readonly becameAssessed: boolean;
    readonly completed: boolean;
    /** The progress lost to the Forced returns of this step, under INVSTG, Progress loss. */
    readonly progressLost: number;
    readonly progressAfter: number;
    /** Whether the Forced returns of this step left it with an empty Current team. */
    readonly abandoned: boolean;
    readonly createdMissionSite: string | null;
  }[];
  /**
   * INVSTG, Turn report: the Investigations completed in this Advance turn, in Campaign state order, each with the
   * gain of its last Progress gain, in hundredths of a progress point, and the Leads credited to it.
   */
  readonly investigationsCompleted: readonly InvestigationCompletedReport[];
  readonly missions: readonly MissionResultRecord[];
  /** MISSION, Tactical combat report: the Tactical combat of each of `missions`, in their order. */
  readonly tacticalCombats: readonly TacticalCombatReport[];
  /** LEAD, Turn report: the Leads discovered in this Advance turn, by GDR identifier, in Game build order. */
  readonly discoveredLeads: readonly string[];
  /** EQUIP, Turn report: the Items and AmmoTypes that became Unlocked in this Advance turn. */
  readonly unlockedEquipment: readonly string[];
  /** INVSTG, Turn report: the Investigations interrupted in this Advance turn, in Instance ID order, with their Leads. */
  readonly investigationsInterrupted: readonly InvestigationInterruptedRecord[];
  /** MISSION, Turn report: the Mission sites created in this Advance turn, in creation order. */
  readonly createdMissionSites: readonly string[];
  /** MISSION, Turn report: the Mission sites that became Cancelled in this Advance turn. */
  readonly cancelledMissionSites: readonly string[];
  /** MISSION, Turn report: the Mission sites that became Expired in this Advance turn, with their Consequences. */
  readonly expiredMissionSites: readonly {
    readonly missionSite: string;
    readonly missionSiteArchetype: string;
    readonly kind: MissionSiteKind;
    readonly consequence: ConsequenceRecord;
  }[];
  /**
   * FACTION, Turn report: each Faction that had a Faction operation occurrence, in Instance ID order, with the Response
   * Mission site it created and the occurrence's FactionOperationLevel. It never holds whether a Faction escalated.
   */
  readonly factionActivity: readonly {
    readonly faction: string;
    readonly createdMissionSite: string;
    readonly operationLevel: string;
  }[];
  readonly recovery: readonly {
    readonly agent: string;
    /** Current health after the step, in hundredths. */
    readonly healthAfterHundredths: number;
    /** RECOVER, Turn report: the Exact exhaustion after the step, in hundredths, and the exhaustion it rounds up to. */
    readonly exactExhaustionAfterHundredths: number;
    readonly exhaustionAfter: number;
    readonly recovered: boolean;
  }[];
  /** Panic before and after the Advance turn, in hundredths. */
  readonly panicHundredths: { readonly before: number; readonly after: number };
  readonly funding: { readonly before: number; readonly after: number };
  readonly money: { readonly turnEnd: number; readonly after: number };
  readonly ending: {
    readonly ending: CampaignEnding;
    readonly reasons: readonly EndingReason[];
  } | null;
}

/** A reduced form of one World state, kept in a History entry. */
export interface StateSummary {
  readonly money: number;
  readonly funding: number;
  /** Panic, in hundredths. */
  readonly panicHundredths: number;
  readonly servingAgents: number;
  readonly activeInvestigations: number;
  readonly activeMissionSites: number;
  /** WHIST, Turn report and history: the Serving Agents by activity; together they are every Serving Agent. */
  readonly agentActivity: AgentActivityCounts;
  /** AGENT, Turn report: the Average level of each Serving Agent, in hundredths, without their Instance ID. */
  readonly averageLevels: readonly number[];
  /** MISSION, Turn report: the Combat rating of every Serving Agent taken as one side. */
  readonly servingCombatRating: number;
  /** MISSION, Turn report: the Combat rating of every Deployable Agent taken as one side. */
  readonly deployableCombatRating: number;
  /**
   * AGENT, Turn report: the Serving Agents whose Assignment is Recovery, Recovering or In transit; those whose
   * exhaustion is above `exhaustion_work_limit`; and those whose exhaustion is above `exhaustion_free_points`.
   */
  readonly wornAgents: {
    readonly recovering: number;
    readonly aboveWorkLimit: number;
    readonly aboveFreePoints: number;
  };
  /** ECON, Turn report: the Agency caps. */
  readonly caps: {
    readonly agentCap: number;
    readonly transportCap: number;
    readonly trainingCap: number;
    /** ECON, Contracting cap. */
    readonly contractingCap: number;
  };
}

/** AGENT, Turn report: the number of Serving Agents In transit, Recovering, and At assignment on each Assignment. */
export interface AgentActivityCounts {
  readonly standby: number;
  readonly training: number;
  readonly contracting: number;
  readonly investigating: number;
  readonly deployed: number;
  readonly recovering: number;
  readonly inTransit: number;
}

/**
 * WHIST, Action record: one Player action other than Advance turn, with the operation's name, the arguments it was
 * called with, and, under ECON, Money in the Action record, the Agency's money after it minus the money before it.
 */
export interface ActionRecordItem {
  readonly operation: string;
  /** Plain data, exactly as the action was called with it; every Instance ID in it stays resolvable. */
  readonly args: unknown;
  readonly moneyChange: number;
}

/** MISSION, Tactical combat report: what a History entry keeps of one Combatant. */
export interface HistoryCombatant {
  readonly id: string;
  readonly side: 'agent' | 'enemy';
  readonly averageLevel: number;
  readonly startHealthHundredths: number;
  readonly endHealthHundredths: number;
  readonly condition: CombatantCondition;
}

/** One ended Turn in reduced form. */
export interface HistoryEntry {
  readonly turn: number;
  readonly turnStart: StateSummary;
  readonly turnEnd: StateSummary;
  /** WHIST, Action record: the Player actions of the Turn, in full, in the order they were committed. */
  readonly actions: readonly ActionRecordItem[];
  /** The reduced form of the Turn report of the Advance turn that ended the Turn. */
  readonly report: {
    /** ECON, Turn report: the funding the Agency income step used. */
    readonly fundingUsed: number;
    readonly income: number;
    readonly upkeep: number;
    readonly missions: readonly {
      readonly mission: string;
      readonly missionSite: string;
      readonly missionSiteArchetype: string;
      readonly kind: MissionSiteKind;
      readonly result: 'Won' | 'Lost';
      readonly combatOutcome: CombatOutcome;
      /** How long the Tactical combat took, in Ticks. */
      readonly combatTime: number;
      readonly killed: readonly string[];
      /** The Agents who survived with Health lost, and those who survived without. */
      readonly wounded: readonly string[];
      readonly unharmed: readonly string[];
      /** MISSION, Tactical combat report: each Combatant, in its order. */
      readonly combatants: readonly HistoryCombatant[];
      /** The Combat rating of each side when the Tactical combat started and when it ended. */
      readonly ratingsStart: { readonly agents: number; readonly enemies: number };
      readonly ratingsEnd: { readonly agents: number; readonly enemies: number };
      /** MISSION, Turn report: the Consequences that applied. */
      readonly consequence: ConsequenceRecord;
      /** EQUIP, Turn report: what was used up, the Items lost and returned, and the spoils of war. */
      readonly equipment: MissionEquipmentRecord;
    }[];
    /** INVSTG, Turn report: the same list as the Turn report, unreduced. */
    readonly investigationsCompleted: readonly InvestigationCompletedRecord[];
    /** LEAD, Turn report: the same list as the Turn report, unreduced. */
    readonly discoveredLeads: readonly string[];
    /** EQUIP, Turn report: the same list as the Turn report. */
    readonly unlockedEquipment: readonly string[];
    /** INVSTG, Turn report: the same list as the Turn report, unreduced. */
    readonly investigationsInterrupted: readonly InvestigationInterruptedRecord[];
    /** MISSION, Turn report: the same three lists as the Turn report, unreduced, by Instance ID. */
    readonly createdMissionSites: readonly string[];
    readonly expiredMissionSites: readonly string[];
    /** MISSION, Turn report: the Consequences that applied to each Mission site Expired, in the same order. */
    readonly expiredConsequences: readonly {
      readonly missionSite: string;
      readonly consequence: ConsequenceRecord;
    }[];
    readonly cancelledMissionSites: readonly string[];
    /** Panic after the Advance turn, in hundredths. */
    readonly panicAfterHundredths: number;
    readonly moneyAfter: number;
    readonly fundingAfter: number;
    readonly ending: CampaignEnding | null;
  };
}

/**
 * WHIST, Open History entry: the History entry the current Turn would get if Advance turn ended it at the current
 * World state, without the Turn report part. It is a Derived value, never stored: `turnStart` and `actions` are
 * `currentTurnStart` and `currentActions` of World history, and `turnEnd` is the reduced form of the current state.
 */
export interface OpenHistoryEntry {
  readonly turn: number;
  readonly turnStart: StateSummary;
  readonly turnEnd: StateSummary;
  readonly actions: readonly ActionRecordItem[];
}

export interface TurnSeriesValue {
  readonly turn: number;
  readonly value: number;
}

export interface WorldHistory {
  /** The Turn report of the most recent committed Advance turn, or none before the first. */
  turnReport: TurnReport | null;
  historyEntries: HistoryEntry[];
  /** The reduced form of the Turn-start state of the current Turn, for its History entry. */
  currentTurnStart: StateSummary;
  /** WHIST, Action record, Kept during the Turn: the Action record of the current Turn, i.e. of the Open History entry. */
  currentActions: ActionRecordItem[];
  /** ECON, Turn series of money. */
  moneyAtStartOfTurn: TurnSeriesValue[];
  moneyAtEndOfTurn: TurnSeriesValue[];
}

/** ECON, Campaign configuration values, and TURN, Prologue. All are fixed after creation. */
export interface CampaignConfiguration {
  readonly startingMoney: number;
  readonly startingFunding: number;
  /**
   * TURN, Prologue: 1 when campaign creation played a Prologue, else 0. A Campaign save written before it was kept
   * lacks it, which means 0.
   */
  readonly prologue: number;
  readonly [key: string]: number;
}

export interface CampaignState {
  readonly configuration: CampaignConfiguration;
  /**
   * CONFIG, Campaign setup seed: the Campaign configuration preset and the Preset edits the Campaign was created with;
   * absent in a Campaign save written before it was kept.
   */
  readonly setup?: { readonly preset: string; readonly edits: Readonly<Record<string, number>> };
  readonly world: {
    readonly current: CurrentWorldState;
    readonly history: WorldHistory;
  };
}
