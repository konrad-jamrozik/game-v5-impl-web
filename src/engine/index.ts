/**
 * The public engine API: the three namespaces `session`, `player`, and `developer` of ENG, API hierarchy. Every user
 * interface is an adapter over this API and implements no gameplay rule of its own.
 */
import {
  rawGdrFiles,
  bootstrapGdrCatalog,
  buildGdrCatalog,
  combatantArchetypesGdrFile,
  COMBATANT_SIDES,
  shootingValuesGdrFiles,
  TACTICAL_AI_PARAMETER_KEYS,
  TACTICAL_DETECTION_PARAMETER_KEYS,
  TACTICAL_STRAIN_PARAMETER_KEYS,
  tacticalAiParametersGdrFile,
  tacticalAiParametersOfValue,
  tacticalDetectionParametersGdrFile,
  tacticalDetectionParametersOfValue,
  tacticalStrainParametersGdrFile,
  tacticalStrainParametersOfValue,
  type RawGdrFile,
} from '../gdr/index.ts';
import { BUILD_INFO, GAME_BUILD } from './game-build.ts';
import { createGameRules } from './game-rules.ts';
import type {
  ActionOutcome,
  AutopilotAi,
  AvailableActionsView,
  CompendiumArticleView,
  CampaignConfigurationView,
  CurrentLiveWorldStateView,
  CurrentRetiredWorldStateView,
  DeploymentPreview,
  GameDataView,
  CombatSimulatorContent,
  HistoryView,
  LeadView,
  PlayedMission,
  PlayerApi,
  TutorialBubbleView,
} from './player-api.ts';
import { fail, isRejection, ok, type Rejection, type Result } from './result.ts';
import type { MissionCombat } from './rules.ts';
import {
  CONTROLLER,
  EngineCore,
  type AutopilotLimit,
  type AutopilotStatus,
  type AutosaveStatus,
  type AutosaveTarget,
  type CommitOutcome,
  type CreateCampaignReport,
  type DisengagementResult,
  type EngineEnvironment,
  type PresetListEntry,
  type PresetValueReport,
  type Principal,
  type SaveListEntry,
  type SessionStatus,
  type SetupReport,
  type TimelineStatus,
} from './session/core.ts';
import type { GlobalConfigurationReport, SettingValue } from './session/global-configuration.ts';
import type { CampaignState, TurnReport } from './state/types.ts';
import type { InitiativeOperationLevelsView, RevealedCompendiumView } from './views/views.ts';
import { foughtQuickly, type QuickSetup } from './mechanics/quick-combat/quick-combat.ts';
import type { QuickCombatReport, QuickCombatTotals } from './mechanics/quick-combat/quick-combat-report.ts';
import type { AttributeParametersGdr, CombatantArchetype, TacticalCombatTeamGdr } from '../gdr/index.ts';
import type { BodyFigure, BodyStance, VoxelPoint } from './mechanics/combat-v2/bodies.ts';
import {
  foughtOut,
  resultOfTacticalCombat,
  type TacticalCombatResult,
} from './mechanics/combat-v2/combat-result.ts';
import type { BrokenPiece, Explosive } from './mechanics/combat-v2/explosives.ts';
import { recordFight, type RecordedFight } from './mechanics/combat-v2/fight-record.ts';
import type { Facing } from './mechanics/combat-v2/geometry.ts';
import type { CombatMap, Direction, Side, TilePosition } from './mechanics/combat-v2/map.ts';
import {
  generateCombatMap,
  type Biome,
  type GeneratedCombatMap,
  type GenerationRequest,
} from './mechanics/combat-v2/map-generator/index.ts';
import type { StepType } from './mechanics/combat-v2/movement.ts';
import {
  pieceCatalogOfGdrs,
  type PieceKind,
  type PieceMaterial,
  type PieceVoxels,
} from './mechanics/combat-v2/pieces.ts';
import {
  decodeTacticalSetupSeed as decodedSetupSeed,
  foughtAgain,
  setupOfSetupSeed,
  tacticalSetupSeedOf as setupSeedOf,
  type SetupSeedBuild,
  type TacticalSetupSeed,
} from './mechanics/combat-v2/setup-seed.ts';
import type { ShotType, WeaponHandling } from './mechanics/combat-v2/shots.ts';
import type {
  AimShooter,
  AimSpreads,
  HitCounts,
  ShotPicture,
  Volleys,
} from './mechanics/combat-v2/shooting.ts';
import type { TacticalStrain } from './mechanics/combat-v2/strain.ts';
import type { CombatantExposure } from './mechanics/combat-v2/tactical-ai.ts';
import {
  tacticalContentOf,
  type BodyVoxels,
  type SightLine,
  type TacticalBlast,
  type TacticalBlastBreak,
  type TacticalBody,
  type TacticalOutlook,
  type TacticalPath,
  type TacticalShotOption,
  type SightTile,
  type SightTilesOf,
  type CombatantVoxelsOfFire,
} from './mechanics/combat-v2/tactical-combat.ts';
import type {
  TacticalBuild,
  TacticalCombatSetup,
  TacticalCombatState,
  TacticalInput,
  TacticalAiRules,
  TacticalDetectionRules,
  TacticalRules,
  TacticalStrainRules,
} from './mechanics/combat-v2/tactical-state.ts';
import { attributeStatsOf, type AttributeStats } from './mechanics/combat-v2/attribute-stats.ts';
import type { Attributes } from './mechanics/combat-v2/attributes.ts';
import {
  playedSetupSeedOf as playedSeedOf,
  quickBuildOf,
  tacticalBuildOf,
} from './mechanics/missions/mission-fight.ts';

export type * from './player-api.ts';
export type { MissionCombat } from './rules.ts';
export { isInputOfSide } from './mechanics/combat-v2/tactical-state.ts';
export {
  COMBAT_MAP_FORMAT,
  COMBAT_MAP_MAX_SIZE,
  DIRECTIONS,
  EMPTY_LETTER,
  SIDES,
  SIDE_NAMES,
  STARTING_AREA_MIN_TILES,
  allTiles,
  combatMapOfValue,
  combatMapProblems,
  combatMapShapeProblems,
  combatMapsOfText,
  edgeOf,
  STARTING_AREA_LETTERS,
  edgePieceAt,
  edgePieceOn,
  emptyCombatMap,
  groundMaterialAt,
  hasEdge,
  hasTile,
  layoutOf,
  neighbourTile,
  otherSide,
  resizedCombatMap,
  sameCombatMap,
  startingAreaAt,
  startingAreaTiles,
  tileObjectAt,
  tilesFilled,
  tilesUnderRoof,
  withEdgePiece,
  withEmptyTile,
  withGround,
  withRoof,
  withStartingArea,
  withTileObject,
  withoutRoofsOver,
  type CombatMap,
  type CombatMapEdgePiece,
  type CombatMapGroundMaterial,
  type CombatMapObject,
  type CombatMapProblem,
  type CombatMapRoof,
  type Direction,
  type EdgePiece,
  type EdgePieceName,
  type EdgePosition,
  type Layout,
  type RoofShape,
  type Side,
  type TileObject,
  type TilePosition,
} from './mechanics/combat-v2/map.ts';
export {
  FACINGS,
  FACING_NAMES,
  facingNearest,
  facingStep,
  rotatedFacing,
  type Facing,
} from './mechanics/combat-v2/geometry.ts';
export {
  SHOT_TYPES,
  SHOT_TYPE_NAMES,
  TICK,
  TIME_UNIT,
  aimTime,
  carryOfShot,
  isFromHip,
  mayReload,
  mayShoot,
  reloadTime,
  tileDistance,
  type ShotType,
  type ShotTypeValues,
  type WeaponHandling,
} from './mechanics/combat-v2/shots.ts';
export { placeInputs, placesOf, type PlaceInput } from './mechanics/combat-v2/placing.ts';
export {
  STEP_TYPES,
  STEP_TYPE_NAMES,
  plainStepTimes,
  type StepTimes,
  type StepType,
} from './mechanics/combat-v2/movement.ts';
export {
  ATTRIBUTES,
  ATTRIBUTE_ABBREVIATIONS,
  ATTRIBUTE_GROUPS,
  ATTRIBUTE_NAMES,
  LEVEL_DEFAULT,
  LEVEL_MAX,
  TERROR_MAX,
  allAt,
  averageLevel,
  levelAfterMissions,
  levelWord,
  mostHealthOf,
  type Attribute,
  type Attributes,
} from './mechanics/combat-v2/attributes.ts';
export type { AttributeStats } from './mechanics/combat-v2/attribute-stats.ts';
export type {
  AttributeParametersGdr,
  CombatantArchetype,
  CombatantSide,
  TacticalCombatTeamGdr,
  TacticalCombatTeamRowGdr,
} from '../gdr/index.ts';
export type { TacticalStrain } from './mechanics/combat-v2/strain.ts';
// PERF, Profiling a Tactical combat: the probes, off unless turned on; see `probes.ts`.
export {
  probeTotalsOf,
  selfTimeOf,
  setTacticalProbes,
  takeTacticalOccurrences,
  takeTacticalProbes,
  takeTacticalSpans,
  type ProbeOccurrence,
  type ProbeSpan,
  type ProbeTotal,
} from './mechanics/combat-v2/probes.ts';
export {
  BODY_BUILDS,
  BODY_HOLDS,
  BODY_HEIGHT,
  BODY_HEIGHTS,
  BODY_STANCES,
  DATA_FACINGS,
  TILE_VOXELS,
  UPRIGHT,
  WEAPON_CARRIES,
  WEAPON_VOXELS,
  bodyBuildOf,
  bodyHoldOf,
  stanceOf,
  weaponPoint,
  weaponReach,
  type BodyBuild,
  type BodyFigure,
  type BodyHold,
  type BodyStance,
  type Posture,
  type VoxelPoint,
  type WeaponCarry,
} from './mechanics/combat-v2/bodies.ts';
export {
  COMBAT_MODES,
  COMBAT_MODE_NAMES,
  type CombatMode,
  type PhaseAction,
  type TacticalPhase,
  isWaiting,
  rulesTimeOf,
  STANCES,
  STANCE_NAMES,
  PLAN_KIND_NAMES,
  type FlankSide,
  type JobKind,
  type PlanKind,
  type StanceGiven,
  type TacticalJob,
  type TacticalPlan,
  TASK_NAMES,
  explosiveTokensAtBegin,
  explosiveTokensHeld,
  TACTICAL_ACTION_NAMES,
  timeUnitsOf,
  type TacticalTraceEntry,
  type FireTeam,
  type Stance,
  type Task,
  type TacticalAction,
  type TacticalActionKind,
  type TacticalAiRules,
  UNNERVED_NAMES,
  aimTargetOf,
  isDucking,
  type ContactSense,
  type TacticalBlastPiece,
  type TacticalBlastRecord,
  type TacticalBlowRecord,
  type TacticalCombatSetup,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalCombatantSetup,
  type TacticalCondition,
  type TacticalContact,
  type TacticalDetectionRules,
  type TacticalFireRecord,
  type TacticalHarmRecord,
  type TacticalReleaseRecord,
  type TacticalInput,
  type TacticalInputRecord,
  type TacticalLogEntry,
  type TacticalLook,
  type TacticalShotRecord,
  type TacticalOrder,
  type TacticalOrderRequest,
  type TacticalRules,
  type TacticalSource,
  type TacticalStrainRules,
  type TacticalTactician,
  type UnnervedKind,
  combatantOfArchetype,
} from './mechanics/combat-v2/tactical-state.ts';
export {
  EXPLOSIVES_CARRIED_MAX,
  brokenColumnsOf,
  openedDoor,
  standingLayout,
  type BlastLook,
  type BrokenPiece,
  type BurningTile,
  type Delivery,
  type Explosive,
  type ExplosiveUnderWay,
} from './mechanics/combat-v2/explosives.ts';
export type { ReleaseRefusal } from './mechanics/combat-v2/blast.ts';
export type { CombatantResult, TacticalCombatResult } from './mechanics/combat-v2/combat-result.ts';
export {
  encodeTacticalSetupSeed,
  isTacticalSetupSeedText,
  type TacticalOwnValues,
  type TacticalSetupSeed,
} from './mechanics/combat-v2/setup-seed.ts';
export { prepareTacticalCombats } from './mechanics/combat-v2/estimate.ts';
export {
  ADVANCE_MAX_TICKS,
  type BodyVoxel,
  type BodyVoxels,
  type SightLine,
  type TacticalBlast,
  type TacticalBlastBreak,
  type TacticalBody,
  type TacticalFireOption,
  type TacticalOutlook,
  type TacticalOutlookSide,
  type TacticalPath,
  type TacticalShotOption,
  type TacticalSighting,
  type SightTile,
  type SightTilesOf,
  type CombatantVoxelsOfFire,
} from './mechanics/combat-v2/tactical-combat.ts';
export {
  AIM_SPREADS_TICKS_MAX,
  HIT_COUNTS_SHOTS_MAX,
  SHOT_PICTURE_SPREADS_MAX,
  SHOT_PICTURE_SPREAD_MOST,
  VOLLEYS_SPAN_MAX,
  type AimShooter,
  type AimSpreads,
  type HitCounts,
  type ShotEnds,
  type ShotPicture,
  type VolleyFire,
  type Volleys,
  type VolleyTimes,
} from './mechanics/combat-v2/shooting.ts';
export {
  SHOOTING_EDGES,
  SHOOTING_GROUND_SIZE,
  SHOOTING_TARGET_TILE,
  shootingGround,
  type ShootingEdge,
  type ShootingGroundOptions,
} from './mechanics/combat-v2/shooting-ground.ts';
export type { CombatantExposure } from './mechanics/combat-v2/tactical-ai.ts';
export {
  isBunched,
  isInTheOpen,
  type FightRecord,
  type NonsenseKind,
  type RecordedCombatant,
  type RecordedFight,
  type RecordedNonsense,
  type RecordedShot,
  type RecordedStep,
  type RecordedStop,
} from './mechanics/combat-v2/fight-record.ts';
export {
  DRAFTS_MAX,
  GENERATED_SIZE_MAX,
  GENERATED_SIZE_MIN,
  GENERATION_METHODS,
  LANES_MAX,
  MAP_SEED_MAX,
  MAP_SEED_MIN,
  PARCEL_KINDS,
  generateCombatMap,
  mapScoreOf,
  regenerateRectangle,
  type Biome,
  type GeneratedCombatMap,
  type GenerationMethod,
  type GenerationRequest,
  type MapScore,
  type ParcelKind,
  type Rect,
  type RegeneratedCombatMap,
  type RegenerationRequest,
} from './mechanics/combat-v2/map-generator/index.ts';
export {
  TILE_SIZE_METRES,
  hasVariant,
  pieceCatalogOf,
  shownMaterial,
  turnedPlace,
  turnedSize,
  type Passage,
  type PieceCatalog,
  type PieceCover,
  type PieceKind,
  type PieceKinds,
  type PieceMaterial,
  type PiecePart,
  type PiecePattern,
  type PieceRubble,
  type PieceVariant,
  type PieceVoxelColumn,
  type PieceVoxelRun,
  type PieceVoxels,
} from './mechanics/combat-v2/pieces.ts';
export type {
  QuickAttack,
  QuickChange,
  QuickHarm,
  QuickRecord,
  QuickRound,
  QuickSetup,
  QuickState,
} from './mechanics/quick-combat/quick-combat.ts';
export {
  QUICK_COMBATS_MOST,
  type QuickCombatReport,
  type QuickCombatTotals,
  type QuickCombatant,
} from './mechanics/quick-combat/quick-combat-report.ts';
export type {
  InitiativeOperationLevelEntry,
  InitiativeOperationLevelsView,
  RevealedArticleView,
  RevealedCompendiumView,
} from './views/views.ts';
export type {
  AutopilotLimit,
  AutopilotProgress,
  AutopilotStatus,
  AutosaveStatus,
  AutosaveTarget,
  DisengagementReason,
  DisengagementResult,
  EngineEnvironment,
  PresetListEntry,
  PresetValueReport,
  SaveListEntry,
  SessionStatus,
  SetupReport,
  TimelineStatus,
  CreateCampaignReport,
} from './session/core.ts';
export {
  decodeCampaignSetupSeed,
  isCampaignSetupSeedText,
  type CampaignSetup,
  type CampaignSetupSeed,
} from './session/campaign-setup-seed.ts';
export type {
  GlobalConfigurationReport,
  SettingReport,
  SettingValue,
} from './session/global-configuration.ts';
export type { AutosaveFailure, EngineError, ErrorCode } from './result.ts';
export type { GameStorage, SaveHeader, SaveKind } from './saves/storage.ts';
export { MemoryStorage } from './saves/storage.ts';
export type * from './state/types.ts';
export { BUILD_INFO, GAME_BUILD };
export { gameBuildId } from './game-build.ts';
/** GUI, Digit grouping: shared with every user interface, so that each groups digits as the Compendium texts do. */
export { deepEqual, deepFreeze, deepFreezeWhole, groupDigitString } from '../kernel/index.ts';
/**
 * TREC, Coming back to a fight: a value as a text that fits into a link, by the code that writes a Tactical setup seed.
 */
export { compactJson, valueOfCompactJson } from '../kernel/index.ts';
/** TUTOR, Tutorial anchors: the anchors the GUI offers, which the TutorialBubble GDRs are checked against. */
export { TUTORIAL_ANCHORS, type TutorialAnchor } from '../gdr/index.ts';
/** COMPV, Article sections: the sections of the Mechanics articles, which their GDRs are checked against. */
export { LISTED_UNDER_SECTIONS, MECHANICS_SECTIONS } from '../gdr/index.ts';
export type { BuildInfo } from './game-build.ts';

export interface Engine {
  /** Session API: for the Session controller. */
  readonly session: {
    getStatus(): Result<SessionStatus>;
    readonly globalConfiguration: {
      get(): Result<GlobalConfigurationReport>;
      set(setting: string, value: SettingValue): Promise<Result<null>>;
      reset(setting: string): Promise<Result<null>>;
    };
    readonly campaign: {
      /** Creates a Campaign from the new-Campaign setup. `seed` supplies the Campaign seed. */
      /**
       * LIFE, Campaign selection, Create; CONFIG, Campaign setup seed: `seed` takes a Campaign seed or a Campaign setup
       * seed, and `setupSeed` a Campaign setup seed; one created from a Campaign setup seed reports whether its Game
       * build differs. `campaignName` supplies the Campaign name; see SAVES, Identifiers.
       */
      create(options?: {
        seed?: string;
        setupSeed?: string;
        campaignName?: string;
      }): Promise<Result<CreateCampaignReport | null>>;
      close(): Promise<Result<null>>;
    };
    readonly saves: {
      list(): Promise<Result<SaveListEntry[]>>;
      load(save: string): Promise<Result<null>>;
      /** Writes a new Campaign save, or replaces the one `save()` wrote that holds an equal place in play. */
      save(): Promise<Result<{ saveId: string }>>;
      delete(save: string): Promise<Result<null>>;
      deleteCampaign(campaign: string): Promise<Result<null>>;
    };
    readonly newCampaignSetup: {
      listPresets(): Result<PresetListEntry[]>;
      getPreset(preset: string): Result<PresetValueReport[]>;
      getSetup(): Result<SetupReport>;
      selectPreset(preset: string): Result<null>;
      setPresetEdit(preset: string, value: { key: string; value: number }): Result<null>;
      removePresetEdit(preset: string, key: string): Result<null>;
    };
    readonly campaignConfiguration: {
      /**
       * CONFIG, Changing Campaign configuration during play: changes the named values of the Current campaign's
       * Campaign configuration, by key; not a Player action.
       */
      set(values: Readonly<Record<string, number>>): Promise<Result<null>>;
    };
    readonly timeline: {
      getStatus(): Result<TimelineStatus>;
      undoAction(): Promise<Result<null>>;
      redoAction(): Promise<Result<null>>;
      undoAllActions(): Promise<Result<null>>;
      redoAllActions(): Promise<Result<null>>;
      getAutosaveStatus(): Promise<Result<AutosaveStatus>>;
      undoToAutosave(): Promise<Result<AutosaveTarget>>;
      redoToAutosave(): Promise<Result<AutosaveTarget>>;
    };
    /** MISSION, Mission resolution: what a player needs who leads their Agents in the Tactical combat of a Mission. */
    readonly missions: {
      /**
       * What the Tactical combat of each Deployed Mission is fought from, in the order in which the next Advance turn
       * resolves them. Fighting it tells how the Mission ends, so no Autopilot AI ever gets it.
       */
      getTacticalCombats(): Result<readonly MissionCombat[]>;
      /** The Missions of the last Advance turn that can still be redone, each with what it was auto-resolved from. */
      getRedoable(): Result<readonly MissionCombat[]>;
      /**
       * Redoes a Mission: commits the last Advance turn anew with the Tactical combat of this Mission as `setupSeed`
       * has it. The Player actions made since that Advance turn are gone.
       */
      redo(played: Omit<PlayedMission, 'redoable'>): Promise<Result<null>>;
    };
    readonly developer: {
      enable(): Result<null>;
      disable(): Result<null>;
    };
    readonly autopilot: {
      listAutopilotAis(): Result<{ autopilotAiId: string; name: string }[]>;
      /**
       * `options.quickCombats` has the Missions of the Turns that it ends fought as Quick combats (MISSION, Quick combat
       * of a Mission) in place of Tactical combats; without it they are Tactical combats.
       */
      engage(
        autopilotAiId: string,
        limit: AutopilotLimit,
        options?: { readonly quickCombats?: boolean },
      ): Promise<Result<{ engagementId: string }>>;
      getStatus(engagementId: string): Result<AutopilotStatus>;
      disengage(engagementId: string): Promise<Result<DisengagementResult>>;
      /** Resolves when the Autopilot engagement has ended. */
      whenDisengaged(engagementId: string): Promise<Result<DisengagementResult>>;
    };
    /**
     * TCOMBAT, Tactical combat in the Session API, and QCOMBAT: what the simulators read and fight.
     */
    readonly combatSimulator: {
      getContent(): Result<CombatSimulatorContent>;
      /**
       * QCOMBAT: fights one Quick combat, from a Tactical setup seed or from who fights on the ground of which Combat
       * map with which seed, and returns all that a replay of it shows.
       */
      fightQuickCombat(setup: string | QuickSetup): Result<QuickCombatReport>;
      /**
       * Fights `count` of them, at most `QUICK_COMBATS_MOST`, number `i` with the seed `<seed>#<i>`, and returns how
       * they ended.
       */
      fightQuickCombats(setup: string | QuickSetup, count: number): Result<QuickCombatTotals>;
      /** COMBAT, Combat rating: that of each side before the fight, the Enemies' on the ground of the Combat map. */
      rateSides(setup: string | QuickSetup): Result<Readonly<Record<Side, number>>>;
      /** TCOMBAT, CombatMap: every CombatMap of the Game build, in the order of their identifiers. */
      getCombatMaps(): Result<readonly CombatMap[]>;
      /**
       * TCOMBAT, WeaponHandling: every Weapon handling of the Game build, in their authored order. Each Time Units
       * value of these operations is in hundredths.
       */
      getWeaponHandlings(): Result<readonly WeaponHandling[]>;
      /**
       * TCOMBAT, Explosive: every Explosive of the Game build with all its properties, in their authored order. Each
       * radius is in hundredths of a Tile.
       */
      getExplosives(): Result<readonly Explosive[]>;
      /**
       * TCOMBAT, TacticalCombatParameters: the TacticalCombatParameters of the Game build with all its properties, as a
       * Tactical combat holds them: each time in Ticks, and each factor and angle in hundredths.
       */
      getTacticalCombatParameters(): Result<TacticalRules>;
      /**
       * TCOMBAT, Tactical combat in the Session API: where shots of the Combatant `shooter` at the Combatant `target`
       * would end, with both as they are and the shooter turned toward the target: for each Spread of `spreads`, in
       * degrees, the Aim point, `aimPoint` where one is given, a point of the Combat map in Voxels, and otherwise that
       * of the rules for a shot of that Spread, and the Probability in thousandths, Round down, that a shot ends at the
       * target, i.e. its Hit chance, at another Combatant, at a Piece, and at the ground or the rim. Where no
       * `aimPoint` is given and the shooter sees nothing of the target, `ends` is empty. With `fromHip` they are Hip
       * shots, which leave from lower down than every other shot. `trained` are the Spreads of the same shots by
       * somebody whose Level factor is 1, at whose Aim points everybody aims, as `getAimSpreads` and `getVolleys` give
       * them; the Spreads themselves unless they are given.
       */
      getShotPicture(
        state: TacticalCombatState,
        shooter: string,
        target: string,
        spreads: readonly number[],
        aimPoint?: VoxelPoint | null,
        fromHip?: boolean,
        trained?: readonly number[],
      ): Result<ShotPicture>;
      /**
       * TCOMBAT, Tactical combat in the Session API: the Firing cone of the shot that a Fire would make after each Tick of
       * an Aim, from 0 to `ticks` Ticks, and the time of the Raise before the Aim, for a Weapon handling and
       * TacticalCombatParameters given as values, e.g. as `getWeaponHandlings` and `getTacticalCombatParameters`
       * return them or with edits. With `fromHip` the Raise is that before a Hip shot, whose Aim takes no time.
       */
      getAimSpreads(
        handling: WeaponHandling,
        parameters: TacticalRules,
        shooter: AimShooter,
        ticks: number,
        fromHip?: boolean,
      ): Result<AimSpreads>;
      /**
       * TCOMBAT, Tactical combat in the Session API: what the shooter of `getAimSpreads` makes with a Shot type in
       * `span` Ticks at a target that stays: its Raise, then Volleys one after another, each after a Lower and a Raise
       * where `lowered` is true. The Firing cone of a shot at each time, each Fire, and when the
       * Aim, the Fires, and the Recover of each Volley begin and end.
       */
      getVolleys(
        handling: WeaponHandling,
        parameters: TacticalRules,
        shooter: AimShooter,
        shotType: ShotType,
        span: number,
        lowered: boolean,
      ): Result<Volleys>;
      /**
       * TCOMBAT, Tactical combat in the Session API: for shots that each hit or miss apart from the others, each with
       * its Hit chance in thousandths, the Probability in thousandths, Round down, that exactly k and that at least k
       * of them hit, for each k from 0 to their number.
       */
      getHitCounts(hitChances: readonly number[]): Result<HitCounts>;
      /** TCOMBAT, PieceKind: every PieceKind of the Game build with all its properties, in the order of their identifiers. */
      getPieceKinds(): Result<readonly PieceKind[]>;
      /** TCOMBAT, PieceMaterial: every PieceMaterial of the Game build with all its properties, in their authored order. */
      getPieceMaterials(): Result<readonly PieceMaterial[]>;
      /** MAPGEN, Biomes: every Biome of the Game build with all its properties, in the order of their identifiers. */
      getBiomes(): Result<readonly Biome[]>;
      /**
       * TCOMBAT, PieceKind: the Voxels of one kind of Piece, by its identifier, each with its place in the frame of the
       * kind and its PieceMaterial, so that whoever draws a Piece forms no Voxel again.
       */
      getPieceVoxels(kind: string): Result<PieceVoxels>;
      /** TCOMBAT, Tactical combat in the Session API: the state of a new Tactical combat at the start of Placement. */
      startTacticalCombat(setup: TacticalCombatSetup): Result<TacticalCombatState>;
      /**
       * The state that a Tactical input leaves, or a rejection that says why the rules do not allow it: Place and
       * Begin during Placement, and in the fight Order, Start retreat, Cancel retreat, Set Stance, and Set Tactical
       * AI. What it changes acts from the next Tick, and it draws no random outcome.
       */
      applyTacticalInput(state: TacticalCombatState, input: TacticalInput): Result<TacticalCombatState>;
      /**
       * The state after a number of Ticks, or at the end of the Tactical combat when that comes first. Every random
       * outcome it draws, e.g. that of a shot, derives from the seed of the state alone.
       */
      advanceTacticalCombat(state: TacticalCombatState, ticks: number): Result<TacticalCombatState>;
      /**
       * TAI, Tactical AI in the Session API: the Exposure of each Combatant Able to fight in the fight on the Tile it
       * stands on, in hundredths.
       */
      getExposures(state: TacticalCombatState): Result<readonly CombatantExposure[]>;
      /**
       * TAI, TacticalAiParameters: the TacticalAiParameters of the Game build with all its properties, as a Tactical
       * combat holds them.
       */
      getTacticalAiParameters(): Result<TacticalAiRules>;
      /**
       * ATTR, CombatantArchetype: every CombatantArchetype of the Game build with all its properties, in their
       * authored order, for whoever supplies the Combatants of a Tactical combat.
       */
      getCombatantArchetypes(): Result<readonly CombatantArchetype[]>;
      /** ATTR, TacticalCombatTeam: every TacticalCombatTeam of the Game build, in their authored order. */
      getTacticalCombatTeams(): Result<readonly TacticalCombatTeamGdr[]>;
      /**
       * ATTR, AttributeParameters: the AttributeParameters of the Game build with all its properties, by which whoever
       * supplies an Agent tells their level from the Missions they have survived.
       */
      getAttributeParameters(): Result<AttributeParametersGdr>;
      /**
       * TDETECT, TacticalDetectionParameters: the TacticalDetectionParameters of the Game build with all its
       * properties, as a Tactical combat holds them.
       */
      getTacticalDetectionParameters(): Result<TacticalDetectionRules>;
      /**
       * TSTRAIN, TacticalStrainParameters: the TacticalStrainParameters of the Game build with all its properties, as a
       * Tactical combat holds them.
       */
      getTacticalStrainParameters(): Result<TacticalStrainRules>;
      /**
       * TSTRAIN, Tactical Strain in the Session API: for each Combatant, what the rules of what a fight does to them
       * give and the state does not hold, e.g. their Energy capacity and what is left of their pace with their load.
       */
      getTacticalStrain(state: TacticalCombatState): Result<readonly TacticalStrain[]>;
      /**
       * Each shot a Combatant would have from a Tile, with both Combatants as they are but the shooter on the Tile: for
       * each Combatant of the other side of which its side has a Contact and to which it would have a Line of fire, and
       * each Shot type its Weapon handling offers, the time of its Aim, the Spread, in degrees, and the Hit chance, in
       * thousandths, of each of its Fires, the distance, whether the shooter would be an Unseen attacker, and the least
       * and the greatest damage outcome of a hit.
       */
      getTacticalShots(
        state: TacticalCombatState,
        combatant: string,
        tile: TilePosition,
      ): Result<readonly TacticalShotOption[]>;
      /**
       * What would hold for a Combatant on a Tile, with its body as it is: for each of the four sides of the Tile, the
       * greater of the top of the Edge piece on its Edge and the top of the Tile object on the Tile beyond it, and
       * whether the rules allow a Lean out across it; and each Combatant of the other side that is Able to fight
       * and would have a Line of fire to it, with the share of its body that one would see and whether the Tile lies
       * in front of that one.
       */
      getTacticalOutlook(
        state: TacticalCombatState,
        combatant: string,
        tile: TilePosition,
      ): Result<TacticalOutlook>;
      /**
       * The Path of the least time that a Go to of the Combatant to the Tile with the Step type would start along,
       * with its time, as the Combatants its side knows of stand; null when none leads there.
       */
      getTacticalPath(
        state: TacticalCombatState,
        combatant: string,
        tile: TilePosition,
        stepType: StepType,
      ): Result<TacticalPath | null>;
      /** The state the Tactical combat had at a time from 0 to the time of the state, played again from its start. */
      getTacticalStateAt(state: TacticalCombatState, time: number): Result<TacticalCombatState>;
      /**
       * The Line of sight of `who`, one Combatant or one side: every Tile in sight of the Combatant, or of at least
       * one Combatant of the side, each with the number of them that have it in sight.
       */
      getSightTiles(state: TacticalCombatState, who: SightTilesOf): Result<readonly SightTile[]>;
      /**
       * Which Voxels of each other Combatant Able to fight, of either side, lie in the Line of fire of the Combatant, and
       * which do not, e.g. behind a Wall or behind somebody else, with the opponents as the side of the Combatant knows
       * them.
       */
      getVoxelsOfFire(
        state: TacticalCombatState,
        combatant: string,
      ): Result<readonly CombatantVoxelsOfFire[]>;
      /**
       * Each Combatant of the other side that is Able to fight and that the Combatant has in sight or that has the
       * Combatant in sight, with which of the two holds, or both.
       */
      getSightLines(state: TacticalCombatState, combatant: string): Result<readonly SightLine[]>;
      /**
       * What the rules hold of the body and the weapon of each Combatant, for whoever draws it: whether it kneels up,
       * or would while Kneeling on its Tile, whether it lies low, how high its body is, its Unsteadiness, and the Aim
       * point of the Aim it is making.
       */
      getTacticalBodies(state: TacticalCombatState): Result<readonly TacticalBody[]>;
      /**
       * What a Use explosive of the Combatant with the Explosive at the Tile would bring, were its Release to take effect in
       * this Tick and the Explosive to burst in it: whether the rules would let that Release start once the Combatant
       * has turned toward the Tile and lowered its weapon, and why not where they would not; and where they would, the
       * Blast point, each Piece of which Voxel columns would break, with those Voxel columns and whether the Piece
       * would fall, each Combatant Able to fight that would be harmed or stunned, with its damage outcome and its Stun,
       * and the Tiles that would burn.
       */
      getTacticalBlast(
        state: TacticalCombatState,
        combatant: string,
        explosive: string,
        tile: TilePosition,
      ): Result<TacticalBlast>;
      /**
       * The Voxels of the body of a Combatant with that Facing that stands, is Kneeling, kneels up, or lies low, with
       * that Lean or none, and is that figure, i.e. wears and holds that: each Voxel by its place from the middle of the
       * Tile of the Combatant, and the Weapon voxel of that body.
       */
      getBodyVoxels(
        facing: Facing,
        stance: BodyStance,
        lean: Direction | null,
        figure: BodyFigure,
      ): Result<BodyVoxels>;
      /**
       * What the first step of a Blast with that `breach_radius`, in hundredths of a Tile, at `point`, in Voxels,
       * would do on a Combat map that is handed in as a value with the properties of a CombatMap, with the Voxel
       * columns of its Pieces that are broken already: each Piece of which Voxel columns would break, with those Voxel
       * columns and whether the Piece would fall. So a Piece is broken by the rules where no Tactical combat runs.
       */
      getPieceBreaking(
        combatMap: CombatMap,
        broken: readonly BrokenPiece[],
        point: VoxelPoint,
        breachRadius: number,
      ): Result<readonly TacticalBlastBreak[]>;
    };
  };
  /** Player API, as the Session controller holds it. */
  readonly player: PlayerApi;
  /** Developer API: available only while Dev mode is enabled. */
  readonly developer: {
    readonly queries: {
      /** Campaign state in full, including the Timeline, the History, and hidden values. */
      getCampaignState(): Result<unknown>;
      /**
       * LEAD, Reading Initiative operation levels: the level of every Lead and of every MissionSiteArchetype of kind
       * initiative of the Game build of the Current campaign, discovered or not; reads no Campaign state.
       */
      getInitiativeOperationLevels(): Result<InitiativeOperationLevelsView>;
      /**
       * COMP, Revealed Compendium: every Compendium article resolved as though every article were Player-visible,
       * with whether each is Player-visible in the Current world state, and the Article term lookup over every article.
       */
      getRevealedCompendium(): Result<RevealedCompendiumView>;
      /**
       * DEV, Revealed presentation: every Lead of the Game build, each as though discovered and Assessed;
       * whether it can be investigated now still follows the Current world state.
       */
      getRevealedLeads(): Result<readonly LeadView[]>;
    };
    readonly actions: {
      addMoney(amount: number): Promise<Result<CommitOutcome>>;
      addAgents(count: number): Promise<Result<CommitOutcome>>;
      /** Fixes the value a named random outcome takes when it is next decided. */
      overrideRandomOutcome(
        outcome: string,
        value: number | boolean | string,
      ): Promise<Result<CommitOutcome>>;
    };
    /** DEV, Developer tools: run one part of the Game rules on inputs the caller supplies; they change nothing. */
    readonly tools: {
      /** QCOMBAT: as `session.combatSimulator` fights them. */
      fightQuickCombat(setup: string | QuickSetup): Result<QuickCombatReport>;
      fightQuickCombats(setup: string | QuickSetup, count: number): Result<QuickCombatTotals>;
    };
  };
  /** Calls the listener after anything a query could report has changed. Returns a function that stops it. */
  subscribe(listener: () => void): () => void;
  /** A number that changes whenever anything a query could report has changed. */
  getRevision(): number;
}

function playerApi(core: EngineCore<CampaignState>, principal: Principal): PlayerApi {
  // PAPI, Action results: the core returns the changes of every Player API action, so the outcome is an ActionOutcome.
  const act = (name: string, args: Record<string, unknown>) =>
    core.commitAction(principal, { surface: 'player', name, args }) as Promise<Result<ActionOutcome>>;
  return {
    queries: {
      getCurrentLiveWorldState: () =>
        core.playerQuery(principal, 'currentLiveWorldState') as Result<CurrentLiveWorldStateView>,
      getCurrentRetiredWorldState: () =>
        core.playerQuery(principal, 'currentRetiredWorldState') as Result<CurrentRetiredWorldStateView>,
      getCampaignConfiguration: () =>
        core.playerQuery(principal, 'campaignConfiguration') as Result<CampaignConfigurationView>,
      getTurnReport: () => core.playerQuery(principal, 'turnReport') as Result<TurnReport | null>,
      getHistory: () => core.playerQuery(principal, 'history') as Result<HistoryView>,
      getAvailableActions: () =>
        core.playerQuery(principal, 'availableActions') as Result<AvailableActionsView>,
      getGameData: () => core.playerQuery(principal, 'gameData') as Result<GameDataView>,
      getCompendiumArticles: () =>
        core.playerQuery(principal, 'compendiumArticles') as Result<readonly CompendiumArticleView[]>,
      getArticleForTerm: (text) =>
        core.playerQuery(principal, 'articleForTerm', { text }) as Result<string | null>,
      getTutorialBubbles: () =>
        core.playerQuery(principal, 'tutorialBubbles') as Result<readonly TutorialBubbleView[]>,
      previewDeployment: (missionSite, agents) =>
        core.playerQuery(principal, 'previewDeployment', {
          missionSite,
          agents,
        }) as Result<DeploymentPreview>,
      previewEquipment: (equipment, agents) =>
        core.playerQuery(principal, 'previewEquipment', {
          equipment,
          agents: [...agents],
        }) as Result<Readonly<Record<string, number>>>,
      estimateTeamProgressGain: (agents) =>
        core.playerQuery(principal, 'estimateTeamProgressGain', { agents: [...agents] }) as Result<number>,
      previewAction: (action) => core.previewAction(principal, action.name, action.args),
    },
    actions: {
      assignAgents: (agents, assignment) => act('assignAgents', { agents: [...agents], assignment }),
      hireAgents: (count) => act('hireAgents', { count }),
      dismissAgents: (agents) => act('dismissAgents', { agents: [...agents] }),
      purchaseUpgrade: (upgrade) => act('purchaseUpgrade', { upgrade }),
      equipAgent: (agent, equipment, count) =>
        act('equipAgent', { agent, equipment, ...(count === undefined ? {} : { count }) }),
      equipAgents: (changes) =>
        act('equipAgents', {
          changes: changes.map(({ agent, equipment, count }) => ({
            agent,
            equipment,
            ...(count === undefined ? {} : { count }),
          })),
        }),
      buyItems: (items) => act('buyItems', { items: items.map((item) => ({ ...item })) }),
      sellItems: (items, takeEquipped) =>
        act('sellItems', { items: items.map((item) => ({ ...item })), takeEquipped }),
      startInvestigation: (lead, agents) => act('startInvestigation', { lead, agents: [...agents] }),
      assignAgentsToInvestigation: (investigation, agents) =>
        act('assignAgentsToInvestigation', { investigation, agents: [...agents] }),
      deployAgents: (missionSite, agents) => act('deployAgents', { missionSite, agents: [...agents] }),
      advanceTurn: (played) => core.advanceTurn(principal, played),
    },
  };
}

/**
 * The operations of `session.combatSimulator` by which a Tactical combat goes on, and the Exposures, the Line of sight,
 * and the Voxels in the Line of fire of its states.
 */
export type TacticalTools = Pick<
  Engine['session']['combatSimulator'],
  | 'startTacticalCombat'
  | 'advanceTacticalCombat'
  | 'applyTacticalInput'
  | 'getTacticalStateAt'
  | 'getExposures'
  | 'getSightTiles'
  | 'getVoxelsOfFire'
>;

/** TSIM, Values: the GDRs of numbers that a Tactical combat takes as values in place of those of the Game build. */
export type TacticalParametersKind = 'ai' | 'detection' | 'strain';

/** TSIM, Values: what a screen that edits the values of one of these GDRs needs to know of it. */
export interface TacticalParameters {
  /** The name of its Type, e.g. "TacticalAiParameters". */
  readonly type: string;
  /**
   * Each property in the order of its table, by its name as a Tactical combat holds it and its authored name, and
   * whether it is authored as a whole number or held in hundredths.
   */
  readonly properties: readonly {
    readonly property: string;
    readonly key: string;
    readonly kind: 'whole' | 'hundredths';
  }[];
  /** Why values, as a Tactical combat holds them, are not ones a Game build could hold; null where they are. */
  readonly problem: (values: object) => string | null;
  /**
   * TSIM, Values, Copy as GDR text: the text of the GDR file of the Game build, with its path under `content/`, with
   * the values given, as a Tactical combat holds them, in place of its own.
   */
  readonly gdrText: (values: object) => { readonly path: string; readonly text: string };
}

const tacticalParametersOf = (
  type: string,
  keys: typeof TACTICAL_AI_PARAMETER_KEYS,
  read: (value: unknown) => object,
  file: typeof tacticalAiParametersGdrFile,
): TacticalParameters => ({
  type,
  properties: keys.map(([property, key, kind]) => ({ property, key, kind })),
  problem: (values) => {
    const held = read(values) as { readonly problem?: string };
    return held.problem ?? null;
  },
  gdrText: (values) => file(values as Readonly<Record<string, unknown>>, rawGdrFiles()),
});

export const TACTICAL_PARAMETERS: Readonly<Record<TacticalParametersKind, TacticalParameters>> = {
  ai: tacticalParametersOf(
    'TacticalAiParameters',
    TACTICAL_AI_PARAMETER_KEYS,
    tacticalAiParametersOfValue,
    tacticalAiParametersGdrFile,
  ),
  detection: tacticalParametersOf(
    'TacticalDetectionParameters',
    TACTICAL_DETECTION_PARAMETER_KEYS,
    tacticalDetectionParametersOfValue,
    tacticalDetectionParametersGdrFile,
  ),
  strain: tacticalParametersOf(
    'TacticalStrainParameters',
    TACTICAL_STRAIN_PARAMETER_KEYS,
    tacticalStrainParametersOfValue,
    tacticalStrainParametersGdrFile,
  ),
};

/**
 * SSIM, Values, Copy as GDR text: the text of the Game build's GDR files `weapon_handlings.yaml` and
 * `tactical_combat_parameters.yaml`, each with its path under `content/`, with the Weapon handlings and the
 * TacticalCombatParameters given, as a Tactical combat holds them, in place of their values, each written as its GDR
 * authors it, e.g. a Spread of 540 hundredths of a degree as `5.4`.
 */
export function shootingValuesGdrText(
  handlings: readonly WeaponHandling[],
  parameters: TacticalRules,
): readonly { readonly path: string; readonly text: string }[] {
  return shootingValuesGdrFiles(
    handlings as unknown as readonly Readonly<Record<string, unknown>>[],
    parameters,
    rawGdrFiles(),
  );
}

/**
 * CSIM2, Setup, Copy as GDR text: the texts of the Game build's GDR files `agent_archetypes.yaml` and
 * `enemy_archetypes.yaml`, each with its path under `content/`, with the level and the `terror` of the Combatant
 * archetypes given in place of theirs.
 */
export function combatantArchetypesGdrTexts(
  archetypes: readonly Pick<CombatantArchetype, 'id' | 'level' | 'terror'>[],
): readonly { readonly path: string; readonly text: string }[] {
  return COMBATANT_SIDES.map((side) => combatantArchetypesGdrFile(side, archetypes, rawGdrFiles()));
}

/**
 * CSIM2, End and replay: the operations of `createTacticalTools`, whose `advanceTacticalCombat` also hands the state
 * after each Tick to `each`, where it is given, as it stands only for the call: the Ticks still to come change its
 * Combatants and its lists. So the Worker keeps the state of each Tick and still takes a Tactical combat on by all the
 * Ticks of a frame in one call.
 */
export interface WorkerTacticalTools extends TacticalTools {
  advanceTacticalCombat(
    state: TacticalCombatState,
    ticks: number,
    each?: (state: TacticalCombatState) => void,
  ): Result<TacticalCombatState>;
}

/**
 * CSIM2, Fight: the operations of `session.combatSimulator` by which a Tactical combat goes on, for a Web Worker, which
 * has no Session. They are the same rules over the GDRs of the Game build, so a state goes on to the same state as the
 * Session takes it to.
 */
export function createTacticalTools(): WorkerTacticalTools {
  const rules = createGameRules(bootstrapGdrCatalog());
  const run = <T = TacticalCombatState>(tool: string, args: Record<string, unknown>): Result<T> => {
    try {
      const value = rules.combatSimulatorTool?.(tool, args);
      if (value === undefined) {
        return fail('invalid_input', 'There is no such operation.');
      }
      return isRejection(value) ? fail(value.code, value.message, value.reason) : ok(value as T);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return fail('engine_defect', `Engine defect: ${message}`);
    }
  };
  return {
    startTacticalCombat: (setup) => run('startTacticalCombat', setup as unknown as Record<string, unknown>),
    advanceTacticalCombat: (state, ticks, each) => run('advanceTacticalCombat', { state, ticks, each }),
    applyTacticalInput: (state, input) => run('applyTacticalInput', { state, input }),
    getTacticalStateAt: (state, time) => run('getTacticalStateAt', { state, time }),
    getExposures: (state) => run<readonly CombatantExposure[]>('getExposures', { state }),
    getSightTiles: (state, who) => run<readonly SightTile[]>('getSightTiles', { state, who }),
    getVoxelsOfFire: (state, combatant) =>
      run<readonly CombatantVoxelsOfFire[]>('getVoxelsOfFire', { state, combatant }),
  };
}

/** What the recorder of a fight reads of the Game build, once a fight has been recorded. */
let recorderBuild: TacticalBuild | null = null;

/**
 * TAITEST, Test run: plays a Tactical combat of the Game build from `begun`, its state right after Begin, until it ends
 * or `rounds` Combat rounds are over, by the operation `advanceTacticalCombat` of `tools`, and records what came of it;
 * see `recordFight`.
 */
export function recordTacticalFight(
  tools: Pick<TacticalTools, 'advanceTacticalCombat'>,
  begun: TacticalCombatState,
  options: { readonly rounds: number; readonly still?: readonly Side[]; readonly until?: number },
): Result<RecordedFight> {
  recorderBuild ??= tacticalContentOf(bootstrapGdrCatalog());
  let refused: Result<never> | null = null;
  try {
    return ok(
      recordFight(
        recorderBuild,
        (state, ticks) => {
          const result = tools.advanceTacticalCombat(state, ticks);
          if (!result.ok) {
            refused = result;
            throw new Error(result.error.message);
          }
          return result.value;
        },
        begun,
        options,
      ),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return refused ?? fail('engine_defect', `Engine defect: ${message}`);
  }
}

/** What an operation on a Tactical setup seed returns, over the Combat maps and the values of the Game build. */
function ofSetupSeeds<T extends object>(read: (build: SetupSeedBuild) => T | Rejection): Result<T> {
  try {
    const value = read(tacticalBuildOf(bootstrapGdrCatalog()));
    return isRejection(value) ? fail(value.code, value.message, value.reason) : ok(value);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return fail('engine_defect', `Engine defect: ${message}`);
  }
}

/**
 * TCOMBAT, Tactical setup seed: all that the Tactical combat of a state is fought again from, during its Placement, in
 * its fight, or after its end. It is plain JSON, and `encodeTacticalSetupSeed` makes its text.
 */
export const tacticalSetupSeedOf = (state: TacticalCombatState): Result<TacticalSetupSeed> =>
  ofSetupSeeds((build) => setupSeedOf(build, state));

/** TCOMBAT, Tactical setup seed: what a text holds; one that is damaged or of another format fails with a message. */
export const decodeTacticalSetupSeed = (text: string): Result<TacticalSetupSeed> =>
  ofSetupSeeds(() => decodedSetupSeed(text));

/** The setup that `startTacticalCombat` starts the Tactical combat of a Tactical setup seed with, before its inputs. */
export const setupOfTacticalSetupSeed = (held: TacticalSetupSeed): Result<TacticalCombatSetup> =>
  ofSetupSeeds((build) => setupOfSetupSeed(build, held));

/**
 * Fights the Tactical combat of a Tactical setup seed again by the rules of this Game build: the state at the time
 * `until`, after every Tactical input made by then, or without `until` at its end; see `foughtAgain`.
 */
export const fightAgain = (
  held: TacticalSetupSeed,
  { until, trace = false }: { readonly until?: number; readonly trace?: boolean } = {},
): Result<TacticalCombatState> => ofSetupSeeds((build) => foughtAgain(build, held, until ?? null, trace));

/**
 * TCOMBAT, Result of a Tactical combat: fights the Tactical combat of a Tactical setup seed, given as its text, to its
 * end. A host fights those of Missions with it in threads of its own; see `EngineEnvironment.fightTacticalCombats`.
 * `each`, where given, is handed the state after each Tick, as it stands only for the call.
 */
export const fightTacticalCombat = (
  setupSeed: string,
  each?: (state: TacticalCombatState) => void,
): Result<TacticalCombatResult> => ofSetupSeeds((build) => foughtOut(build, setupSeed, each));

/**
 * QCOMBAT: fights the Quick combat of the two sides of a Tactical setup seed, given as its text, as Autopilot fights that
 * of a Mission, for a thread that has no Session.
 */
export const fightQuickCombat = (setupSeed: string): Result<TacticalCombatResult> =>
  ofSetupSeeds(() => {
    const held = decodedSetupSeed(setupSeed);
    const fought = isRejection(held) ? held : foughtQuickly(quickBuildOf(bootstrapGdrCatalog()), held);
    return isRejection(fought) ? fought : fought.result;
  });

/** TCOMBAT, Result of a Tactical combat: that of a state that has ended. */
export const tacticalCombatResultOf = (state: TacticalCombatState): TacticalCombatResult =>
  resultOfTacticalCombat(state);

/**
 * MISSION, Playing a Mission: the Tactical setup seed of the Tactical combat of a Mission with the Tactical inputs that
 * have brought it to `state`, for `player.actions.advanceTurn` and `session.missions.redo`.
 */
export function playedSetupSeedOf(setupSeed: string, state: TacticalCombatState): Result<string> {
  const played = ofSetupSeeds((build) => {
    const text = playedSeedOf(build, setupSeed, state);
    return isRejection(text) ? text : { text };
  });
  return played.ok ? ok(played.value.text) : played;
}

/** ATTR, Stats: what the twelve Attributes of a person come to by the values of the Game build; see `attributeStatsOf`. */
export const statsOfAttributes = (attributes: Attributes): AttributeStats =>
  attributeStatsOf(tacticalBuildOf(bootstrapGdrCatalog()).content, attributes);

/** MAPGEN: what `createMapGeneratorTools` offers. */
export interface MapGeneratorTools {
  /**
   * MAPGEN, Map score: makes the Drafts asked for over the PieceKinds of the Game build and keeps the best, as
   * `generateCombatMap` does; `onDraft` hears of each Draft once it is made.
   */
  generateCombatMap(
    request: GenerationRequest,
    onDraft?: (made: number, of: number) => void,
  ): Result<GeneratedCombatMap>;
}

/**
 * MAPED, Generate dialog: the Map generator for a Web Worker, which has no Session, so that the screen answers
 * throughout a generation. It reads the PieceKinds of the same Game build as the Session does.
 */
export function createMapGeneratorTools(): MapGeneratorTools {
  const pieces = pieceCatalogOfGdrs(bootstrapGdrCatalog());
  return {
    generateCombatMap: (request, onDraft) => {
      try {
        return ok(generateCombatMap(request, pieces, onDraft));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return fail('engine_defect', `Engine defect: ${message}`);
      }
    },
  };
}

export interface EngineOptions {
  /** The Autopilot AIs this Game build offers. */
  readonly autopilotAis?: readonly AutopilotAi[];
  /** Replaces the GDRs of the Game build; for tests of GDR validation and of rules with test GDRs. */
  readonly gdrFiles?: readonly RawGdrFile[];
}

/**
 * Starts a Session over the given Game storage. A Game build whose GDRs are defective reports the data defect here,
 * and no Campaign is created from it.
 */
export async function createEngine(env: EngineEnvironment, options: EngineOptions = {}): Promise<Engine> {
  const gdrs = options.gdrFiles === undefined ? bootstrapGdrCatalog() : buildGdrCatalog(options.gdrFiles);
  const rules = createGameRules(gdrs);
  const holder: { core: EngineCore<CampaignState> | null } = { core: null };
  const runners = (options.autopilotAis ?? []).map((ai) => ({
    id: ai.id,
    name: ai.name,
    // The Autopilot AI receives a narrowed API bound to its own Autopilot engagement, never the engine.
    step: (principal: Principal) => {
      const core = holder.core;
      if (core === null) {
        throw new Error('The engine has not started');
      }
      return ai.step({ player: playerApi(core, principal) });
    },
  }));
  const core = await EngineCore.start(env, rules, runners);
  holder.core = core;
  const developerAction = (name: string, args: Record<string, unknown>) =>
    core.commitAction(CONTROLLER, { surface: 'developer', name, args });

  return {
    session: {
      getStatus: () => core.getStatus(CONTROLLER),
      globalConfiguration: {
        get: () => core.getGlobalConfiguration(CONTROLLER),
        set: (setting, value) => core.setGlobalSetting(CONTROLLER, setting, value),
        reset: (setting) => core.resetGlobalSetting(CONTROLLER, setting),
      },
      campaign: {
        create: (createOptions = {}) => core.createCampaign(CONTROLLER, createOptions),
        close: () => core.closeCampaign(CONTROLLER),
      },
      saves: {
        list: () => core.listSaves(CONTROLLER),
        load: (save) => core.load(CONTROLLER, save),
        save: () => core.save(CONTROLLER),
        delete: (save) => core.deleteSaveById(CONTROLLER, save),
        deleteCampaign: (campaign) => core.deleteCampaignSaves(CONTROLLER, campaign),
      },
      newCampaignSetup: {
        listPresets: () => core.listPresets(CONTROLLER),
        getPreset: (preset) => core.getPreset(CONTROLLER, preset),
        getSetup: () => core.getSetup(CONTROLLER),
        selectPreset: (preset) => core.selectPreset(CONTROLLER, preset),
        setPresetEdit: (preset, value) => core.setPresetEdit(CONTROLLER, preset, value),
        removePresetEdit: (preset, key) => core.removePresetEdit(CONTROLLER, preset, key),
      },
      campaignConfiguration: {
        set: (values) => core.setCampaignConfiguration(CONTROLLER, values),
      },
      timeline: {
        getStatus: () => core.getTimelineStatus(CONTROLLER),
        undoAction: () => core.undoAction(CONTROLLER),
        redoAction: () => core.redoAction(CONTROLLER),
        undoAllActions: () => core.undoAllActions(CONTROLLER),
        redoAllActions: () => core.redoAllActions(CONTROLLER),
        getAutosaveStatus: () => core.getAutosaveStatus(CONTROLLER),
        undoToAutosave: () => core.undoToAutosave(CONTROLLER),
        redoToAutosave: () => core.redoToAutosave(CONTROLLER),
      },
      missions: {
        getTacticalCombats: () => core.getMissionCombats(CONTROLLER),
        getRedoable: () => core.getRedoableMissions(CONTROLLER),
        redo: (played) => core.redoMission(CONTROLLER, played),
      },
      developer: {
        enable: () => core.enableDevMode(CONTROLLER),
        disable: () => core.disableDevMode(CONTROLLER),
      },
      autopilot: {
        listAutopilotAis: () => core.listAutopilotAis(CONTROLLER),
        engage: (autopilotAiId, limit, options) => core.engage(CONTROLLER, autopilotAiId, limit, options),
        getStatus: (engagementId) => core.getAutopilotStatus(CONTROLLER, engagementId),
        disengage: (engagementId) => core.disengage(CONTROLLER, engagementId),
        whenDisengaged: (engagementId) => core.whenDisengaged(CONTROLLER, engagementId),
      },
      combatSimulator: {
        getContent: () =>
          core.combatSimulatorTool(CONTROLLER, 'getContent', null) as Result<CombatSimulatorContent>,
        fightQuickCombat: (setup) =>
          core.combatSimulatorTool(CONTROLLER, 'fightQuickCombat', setup) as Result<QuickCombatReport>,
        fightQuickCombats: (setup, count) =>
          core.combatSimulatorTool(CONTROLLER, 'fightQuickCombats', {
            setup,
            count,
          }) as Result<QuickCombatTotals>,
        rateSides: (setup) =>
          core.combatSimulatorTool(CONTROLLER, 'rateSides', setup) as Result<Record<Side, number>>,
        getCombatMaps: () =>
          core.combatSimulatorTool(CONTROLLER, 'getCombatMaps', null) as Result<readonly CombatMap[]>,
        getWeaponHandlings: () =>
          core.combatSimulatorTool(CONTROLLER, 'getWeaponHandlings', null) as Result<
            readonly WeaponHandling[]
          >,
        startTacticalCombat: (setup) =>
          core.combatSimulatorTool(CONTROLLER, 'startTacticalCombat', setup) as Result<TacticalCombatState>,
        applyTacticalInput: (state, input) =>
          core.combatSimulatorTool(CONTROLLER, 'applyTacticalInput', {
            state,
            input,
          }) as Result<TacticalCombatState>,
        advanceTacticalCombat: (state, ticks) =>
          core.combatSimulatorTool(CONTROLLER, 'advanceTacticalCombat', {
            state,
            ticks,
          }) as Result<TacticalCombatState>,
        getExposures: (state) =>
          core.combatSimulatorTool(CONTROLLER, 'getExposures', {
            state,
          }) as Result<readonly CombatantExposure[]>,
        getTacticalAiParameters: () =>
          core.combatSimulatorTool(CONTROLLER, 'getTacticalAiParameters', null) as Result<TacticalAiRules>,
        getCombatantArchetypes: () =>
          core.combatSimulatorTool(CONTROLLER, 'getCombatantArchetypes', null) as Result<
            readonly CombatantArchetype[]
          >,
        getTacticalCombatTeams: () =>
          core.combatSimulatorTool(CONTROLLER, 'getTacticalCombatTeams', null) as Result<
            readonly TacticalCombatTeamGdr[]
          >,
        getAttributeParameters: () =>
          core.combatSimulatorTool(
            CONTROLLER,
            'getAttributeParameters',
            null,
          ) as Result<AttributeParametersGdr>,
        getTacticalDetectionParameters: () =>
          core.combatSimulatorTool(
            CONTROLLER,
            'getTacticalDetectionParameters',
            null,
          ) as Result<TacticalDetectionRules>,
        getTacticalStrainParameters: () =>
          core.combatSimulatorTool(
            CONTROLLER,
            'getTacticalStrainParameters',
            null,
          ) as Result<TacticalStrainRules>,
        getTacticalStrain: (state) =>
          core.combatSimulatorTool(CONTROLLER, 'getTacticalStrain', {
            state,
          }) as Result<readonly TacticalStrain[]>,
        getTacticalPath: (state, combatant, tile, stepType) =>
          core.combatSimulatorTool(CONTROLLER, 'getTacticalPath', {
            state,
            combatant,
            tile,
            stepType,
          }) as Result<TacticalPath | null>,
        getTacticalShots: (state, combatant, tile) =>
          core.combatSimulatorTool(CONTROLLER, 'getTacticalShots', {
            state,
            combatant,
            tile,
          }) as Result<readonly TacticalShotOption[]>,
        getTacticalOutlook: (state, combatant, tile) =>
          core.combatSimulatorTool(CONTROLLER, 'getTacticalOutlook', {
            state,
            combatant,
            tile,
          }) as Result<TacticalOutlook>,
        getTacticalStateAt: (state, time) =>
          core.combatSimulatorTool(CONTROLLER, 'getTacticalStateAt', {
            state,
            time,
          }) as Result<TacticalCombatState>,
        getSightTiles: (state, who) =>
          core.combatSimulatorTool(CONTROLLER, 'getSightTiles', {
            state,
            who,
          }) as Result<readonly SightTile[]>,
        getVoxelsOfFire: (state, combatant) =>
          core.combatSimulatorTool(CONTROLLER, 'getVoxelsOfFire', {
            state,
            combatant,
          }) as Result<readonly CombatantVoxelsOfFire[]>,
        getSightLines: (state, combatant) =>
          core.combatSimulatorTool(CONTROLLER, 'getSightLines', {
            state,
            combatant,
          }) as Result<readonly SightLine[]>,
        getTacticalBodies: (state) =>
          core.combatSimulatorTool(CONTROLLER, 'getTacticalBodies', {
            state,
          }) as Result<readonly TacticalBody[]>,
        getExplosives: () =>
          core.combatSimulatorTool(CONTROLLER, 'getExplosives', null) as Result<readonly Explosive[]>,
        getTacticalCombatParameters: () =>
          core.combatSimulatorTool(CONTROLLER, 'getTacticalCombatParameters', null) as Result<TacticalRules>,
        getShotPicture: (
          state,
          shooter,
          target,
          spreads,
          aimPoint = null,
          fromHip = false,
          trained = spreads,
        ) =>
          core.combatSimulatorTool(CONTROLLER, 'getShotPicture', {
            state,
            shooter,
            target,
            spreads,
            aimPoint,
            fromHip,
            trained,
          }) as Result<ShotPicture>,
        getAimSpreads: (handling, parameters, shooter, ticks, fromHip = false) =>
          core.combatSimulatorTool(CONTROLLER, 'getAimSpreads', {
            handling,
            parameters,
            shooter,
            ticks,
            fromHip,
          }) as Result<AimSpreads>,
        getVolleys: (handling, parameters, shooter, shotType, span, lowered) =>
          core.combatSimulatorTool(CONTROLLER, 'getVolleys', {
            handling,
            parameters,
            shooter,
            shotType,
            span,
            lowered,
          }) as Result<Volleys>,
        getHitCounts: (hitChances) =>
          core.combatSimulatorTool(CONTROLLER, 'getHitCounts', { hitChances }) as Result<HitCounts>,
        getPieceKinds: () =>
          core.combatSimulatorTool(CONTROLLER, 'getPieceKinds', null) as Result<readonly PieceKind[]>,
        getPieceMaterials: () =>
          core.combatSimulatorTool(CONTROLLER, 'getPieceMaterials', null) as Result<readonly PieceMaterial[]>,
        getBiomes: () => core.combatSimulatorTool(CONTROLLER, 'getBiomes', null) as Result<readonly Biome[]>,
        getPieceVoxels: (kind) =>
          core.combatSimulatorTool(CONTROLLER, 'getPieceVoxels', { kind }) as Result<PieceVoxels>,
        getTacticalBlast: (state, combatant, explosive, tile) =>
          core.combatSimulatorTool(CONTROLLER, 'getTacticalBlast', {
            state,
            combatant,
            explosive,
            tile,
          }) as Result<TacticalBlast>,
        getBodyVoxels: (facing, stance, lean, figure) =>
          core.combatSimulatorTool(CONTROLLER, 'getBodyVoxels', {
            facing,
            stance,
            lean,
            figure,
          }) as Result<BodyVoxels>,
        getPieceBreaking: (combatMap, broken, point, breachRadius) =>
          core.combatSimulatorTool(CONTROLLER, 'getPieceBreaking', {
            combatMap,
            broken,
            point,
            breachRadius,
          }) as Result<readonly TacticalBlastBreak[]>,
      },
    },
    player: playerApi(core, CONTROLLER),
    developer: {
      queries: {
        getCampaignState: () => core.developerQuery(CONTROLLER),
        getInitiativeOperationLevels: () =>
          core.developerQuery(
            CONTROLLER,
            'initiativeOperationLevels',
          ) as Result<InitiativeOperationLevelsView>,
        getRevealedCompendium: () =>
          core.developerQuery(CONTROLLER, 'revealedCompendium') as Result<RevealedCompendiumView>,
        getRevealedLeads: () =>
          core.developerQuery(CONTROLLER, 'revealedLeads') as Result<readonly LeadView[]>,
      },
      actions: {
        addMoney: (amount) => developerAction('addMoney', { amount }),
        addAgents: (count) => developerAction('addAgents', { count }),
        overrideRandomOutcome: (outcome, value) =>
          developerAction('overrideRandomOutcome', { outcome, value }),
      },
      tools: {
        fightQuickCombat: (setup) =>
          core.developerTool(CONTROLLER, 'fightQuickCombat', setup) as Result<QuickCombatReport>,
        fightQuickCombats: (setup, count) =>
          core.developerTool(CONTROLLER, 'fightQuickCombats', { setup, count }) as Result<QuickCombatTotals>,
      },
    },
    subscribe: (listener) => core.subscribe(listener),
    getRevision: () => core.getRevision(),
  };
}
