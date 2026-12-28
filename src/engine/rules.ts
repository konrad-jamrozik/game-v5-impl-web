import type { TacticalCombatResult } from './mechanics/combat-v2/combat-result.ts';
import type { CampaignSetup } from './session/campaign-setup-seed.ts';
import type { Rejection } from './result.ts';

/**
 * The seam between the engine subsystems of the Foundation family, e.g. Timeline and Saves, and the Game rules of
 * the Mechanics family. The engine subsystems know only this interface; they never look inside Campaign state
 * beyond the few values named by ShellState.
 */
export interface ShellState {
  /** Campaign configuration: every Campaign configuration value, resolved at creation. */
  readonly configuration: Readonly<Record<string, number>>;
  readonly world: {
    readonly current: {
      /** The Campaign seed; never Player-visible. */
      readonly seed: string;
      readonly turn: number;
    };
    readonly history: unknown;
  };
}

/** One committed Player API or Developer API action other than Advance turn, as the Timeline records it. */
export interface ActionRecord {
  readonly surface: 'player' | 'developer';
  readonly name: string;
  /** Plain data, so that a Campaign save can hold it and replay can apply it again. */
  readonly args: unknown;
  /**
   * The Campaign configuration the action was committed under, kept only when a change of Campaign configuration
   * made it differ from that of the World state before it, so that replay commits it under the same one; see
   * SCHEMA, Replay.
   */
  readonly configuration?: Readonly<Record<string, number>>;
}

/** One Campaign configuration value, as the Mechanics specification introducing it states it. */
export interface ConfigurationValueDescriptor {
  readonly key: string;
  readonly name: string;
  /** Whether the value is adjustable during play, or fixed after creation. */
  readonly adjustable: boolean;
  /** CONFIG, Preset selection and edits, Edits: true when only the preset sets the value, so a Preset edit is rejected. */
  readonly presetOnly?: boolean;
  /** The permitted values, described for an interface. */
  readonly permitted: string;
  isPermitted(value: unknown): value is number;
}

export interface PresetDescriptor {
  readonly id: string;
  readonly name: string;
  readonly values: Readonly<Record<string, number>>;
}

/** MISSION, Mission resolution: a Tactical combat that Advance turn needs the Result of. */
export interface MissionCombat {
  /** The Instance ID of the Mission. */
  readonly mission: string;
  /** TCOMBAT, Tactical setup seed: what it is fought from. */
  readonly setupSeed: string;
}

/**
 * MISSION, Playing a Mission: a Mission whose Tactical combat somebody has played, with the Tactical inputs of whoever led
 * the Agents in its Tactical setup seed.
 */
export interface PlayedMissionCombat extends MissionCombat {
  /** MISSION, Redoing a Mission: whether it can still be redone, i.e. it was auto-resolved before it was played. */
  readonly redoable: boolean;
}

/** The Tactical combat of a Mission once it has been fought. */
export interface FoughtMissionCombat extends PlayedMissionCombat {
  readonly result: TacticalCombatResult;
  /** MISSION, Quick combat of a Mission: present where the Mission was fought as a Quick combat. */
  readonly quick?: true;
}

export interface GameRules<S extends ShellState> {
  /** Identifies the Game build; a Campaign save written by another Game build is rejected. */
  readonly gameBuild: string;
  readonly presets: readonly PresetDescriptor[];
  readonly defaultPresetId: string;
  readonly configurationValues: readonly ConfigurationValueDescriptor[];

  /** Creation: equal inputs give equal initial Campaign state. */
  createCampaign(input: {
    configuration: Readonly<Record<string, number>>;
    seed: string;
    /** CONFIG, Campaign setup seed: the preset and Preset edits the Campaign is created with, which it records. */
    setup?: CampaignSetup;
  }): S;
  /** CONFIG, Campaign setup seed: the preset and Preset edits a Campaign was created with; none before it was kept. */
  setupOf?(state: S): CampaignSetup | null;
  /**
   * Applies one action other than Advance turn. Returns the next World state, the same state when the action
   * has no effect, or a rejection. It never changes its input.
   */
  applyAction(state: S, record: ActionRecord): S | Rejection;
  /**
   * The rejection `applyAction` would give, or null when it would accept the action, without making the next state;
   * for PAPI, Action preview. Without it, a preview applies the action and keeps nothing.
   */
  checkAction?(state: S, record: ActionRecord): Rejection | null;
  /** The rejection that `advanceTurn` would give, or null when it would accept the action. */
  checkAdvanceTurn(state: S): Rejection | null;
  /** The Tactical combats that Advance turn needs the Results of, one for each Deployed Mission. */
  missionCombats(state: S): readonly MissionCombat[];
  /** The Tactical combats that the last Advance turn resolved, each with its Result; none that the Prologue arranged. */
  missionCombatsBefore(state: S): readonly FoughtMissionCombat[];
  /** The Tactical setup seed that a Mission is auto-resolved from, out of one with whatever Tactical inputs. */
  autoResolvedSetupSeed(setupSeed: string): string;
  /** Why `played` is not the Tactical combat of `setupSeed` with somebody leading the Agents; null where it is. */
  checkPlayedCombat(setupSeed: string, played: string): Rejection | null;
  /** Fights the Tactical combat of a Tactical setup seed to its end; it reads only the Game build. */
  fightTacticalCombat(setupSeed: string): TacticalCombatResult;
  /** QCOMBAT: fights a Quick combat from the same Tactical setup seed; it reads only the Game build. */
  fightQuickCombat(setupSeed: string): TacticalCombatResult;
  /** Applies Advance turn atomically, with every Tactical combat of `missionCombats` fought. */
  advanceTurn(state: S, fought: readonly FoughtMissionCombat[]): S | Rejection;
  /** Every violated invariant of a World state; empty when the state is valid. */
  checkInvariants(state: S): string[];
  /** Whether the Campaign has ended, i.e. has a Campaign ending. */
  isEnded(state: S): boolean;
  /** Whether a decoded value has the shape of Campaign state, for loading a Campaign save. */
  isCampaignState(value: unknown): value is S;

  currentLiveWorldStateView(state: S): unknown;
  currentRetiredWorldStateView(state: S): unknown;
  /**
   * PAPI, Action results: every change from `before` to `after` in what the two World state views return, for a
   * gameplay action other than Advance turn.
   */
  worldStateChanges(before: S, after: S): unknown;
  campaignConfigurationView(state: S): unknown;
  turnReportView(state: S): unknown;
  historyView(state: S): unknown;
  availableActionsView(state: S): unknown;
  /**
   * Full Campaign state for Developer API inspection, detached: the Timeline of the current Turn with its Timeline
   * pointer, and the History, Campaign configuration, and Turn report of the Current world state.
   */
  inspect(timeline: {
    readonly states: readonly S[];
    readonly entries: readonly ActionRecord[];
    readonly position: number;
    readonly configuration: Readonly<Record<string, number>>;
  }): unknown;
  /** The same World state under another Campaign configuration; the state itself when that one is equal. */
  withConfiguration(state: S, configuration: Readonly<Record<string, number>>): S;
  /**
   * SAVES, Saving: what two Campaign saves must have equal to hold an equal place in play, i.e. the World state, the
   * History, and the Turn report, and nothing the Timeline or the Campaign configuration holds.
   */
  placeInPlay(state: S): unknown;
  /** A further Player API query, by name; it returns only Player-visible information. */
  extraPlayerQuery?(state: S, query: string, args: unknown): unknown;
  /**
   * A further `developer.queries` operation other than `getCampaignState()`, by name, e.g. the Initiative operation
   * levels of the Game build (LEAD), or the Revealed Compendium (COMP), which reads the Current world state `state`.
   * It changes nothing.
   */
  extraDeveloperQuery?(state: S, query: string): unknown;
  /**
   * DEV, Developer tools: a `developer.tools` operation, by name, e.g. `fightQuickCombat` (QCOMBAT). It reads the World
   * state only for what its arguments name, changes nothing, and returns its result or a rejection.
   */
  developerTool?(state: S, tool: string, args: unknown): unknown;
  /**
   * TCOMBAT, Tactical combat in the Session API, and QCOMBAT: a `session.combatSimulator` operation, by name. It reads
   * only the Game build, changes nothing, and returns its result or a rejection.
   */
  combatSimulatorTool?(tool: string, args: unknown): unknown;
}
