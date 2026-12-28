/**
 * CSIM2: the Combat simulator V2. One row of controls over the Map view, which draws the Combat map selected. It has
 * no Campaign. The Map view itself is the plain module `combat-v2/map-scene.ts`, which this component only mounts, as
 * the Globe component mounts the globe.
 *
 * MAPED: the Map editor is a way of using this screen. This component holds what it changes, i.e. the Custom Combat
 * maps of Global configuration and the steps of undo, turns what the pointer does on the Map view into Strokes, and
 * hands the panel in `CombatMapEditor.tsx` what it shows.
 *
 * CSIM2, Combat panel: a Tactical combat is set up, placed, run, steered, and watched again here. This component
 * holds its state, which the operations of `session.combatSimulator` turn into the next one, lets its time pass while
 * it runs, turns what the pointer does on the Map view into Tactical inputs, and hands the panel in `CombatPanel.tsx`
 * what it shows, with the setup in `CombatSetup.tsx`. What the Map view draws of it is decided in
 * `combat-v2/combat-model.ts`.
 *
 * PCAT: the Piece catalogue is a way of using this screen too. While it is open, the Map view shows what
 * `PieceCatalogue.tsx` hands this component, and its panel stands in the place of the Combat panel.
 *
 * TSIM and TSUITE: the Tactics simulator and the Test suite screen are this screen with grounds and a panel of their own.
 * On the Test suite screen a fight is played whole first, by the code of the Test run, and only its replay is watched.
 *
 * CSIM2, Mission screen: on this screen the Player plays a Mission of the Campaign, or watches one, without what is for
 * the Game designer. While they play it, it shows only what the Agents' side knows.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ADVANCE_MAX_TICKS,
  SHOT_PICTURE_SPREAD_MOST,
  SIDES,
  TICK,
  TIME_UNIT,
  aimTargetOf,
  isFromHip,
  isInputOfSide,
  isWaiting,
  mapScoreOf,
  placeInputs,
  placesOf,
  regenerateRectangle,
  resizedCombatMap,
  sameCombatMap,
  type CombatMap,
  type CombatMode,
  type CombatantExposure,
  type CombatSimulatorContent,
  type Explosive,
  type FightRecord,
  TASK_NAMES,
  type ShotType,
  type Side,
  type SightTile,
  type SightTilesOf,
  type Stance,
  type StepType,
  type TacticalBody,
  type TacticalCombatState,
  type TacticalLogEntry,
  type Result,
  type TacticalInput,
  type TacticalStrain,
  type TilePosition,
} from '../../engine/index.ts';
import { endFrame, inWorker, profiles, restartFrame, startFrameProfile } from '../combat-v2/frame-profile.ts';
import { phaseBack, phaseOn, type FinishWhat } from '../combat-v2/phase-steps.ts';
import { TacticalRunner, type Worked } from '../combat-v2/tactical-runner.ts';
import {
  CATALOGUE_KEY,
  CROWNS_KEY,
  EDIT_MAP_KEY,
  FIND_KEY,
  LEGEND_KEY,
  LOOK_KEY,
  QUARTER_TURN_KEY,
  ROOFS_KEY,
  WALLS_KEY,
  blastLegendEntries,
  figureOutlineLegendEntries,
  catalogueButtonLabel,
  crownsButtonLabel,
  editMapButtonLabel,
  legendHeading,
  outlineLegendEntries,
  lookButtonLabel,
  nextLook,
  roofsButtonLabel,
  roofsDisabledReason,
  sightLineLegendEntries,
  wallsButtonLabel,
  sightLegendEntries,
  startingAreaLegendEntries,
  combatMapsBySize,
} from '../combat-simulator-v2.ts';
import { keyTurnDirection, type TurnKeys } from '../combat-v2/camera.ts';
import { povMessage, povOf } from '../combat-v2/pov.ts';
import {
  BAR_LOOKS,
  END_PHASE_KEY,
  HELD_BACK_LOOKS,
  HELP_PARTS,
  HELP_TITLE,
  VIEW_HELP_PART,
  PANEL_KEY,
  PAUSE_KEY_CODE,
  SPEEDS,
  SYMBOL_LOOKS,
  NO_READINGS,
  OUTLINES_KEY,
  PLAY_KEY,
  PLAY_ON_TIME,
  AIM_LINES_KEY,
  SIGHT_LINES_KEY,
  SPREAD_CONE_KEY,
  POV_KEY,
  doingLine,
  menuCombatant,
  shotProgress,
  spreadConeLabel,
  spreadConeTarget,
  type SpreadConeShot,
  TIME_LEFT_LOOK,
  endPhaseDisabledReason,
  phaseLine,
  EXPOSURE_SYMBOLS_KEY,
  FIRE_TEAMS_KEY,
  HEALTH_BARS_KEY,
  JOBS_KEY,
  NAMES_KEY,
  TACTICIAN_MARKS_KEY,
  BACK_PHASE_KEY,
  FINISH_ACTION_KEY,
  FINISH_PHASE_KEY,
  MISSION_REPLAY_STEPS,
  PHASE_REPLAY_STEPS,
  REPLAY_STEPS,
  finishActionDisabledReason,
  finishDisabledReason,
  replayStepLabel,
  GO_TO_MARKS_KEY,
  TASK_SYMBOLS_KEY,
  STEP_KEY,
  LINE_OF_SIGHT_KEY,
  ableToFight,
  blastsRead,
  blastPreviewOf,
  blastReadout,
  brokenColumnCount,
  explosiveMarked,
  nextPanelChoice,
  panelButtonLabel,
  stepOffer,
  type ReplayStep,
  replayTimeLine,
  sideShotsLine,
  speedLabel,
  speedOfKey,
  timeLine,
  combatViewAt,
  combatantOn,
  facingToThe,
  sightShade,
  goToLine,
  groundCovered,
  heardShotsFrom,
  keptShade,
  logLines,
  nextSightChoice,
  outlookHeading,
  outlookLines,
  NO_SELECTION,
  explosiveClick,
  boxSelected,
  dropsWaitingUseExplosive,
  isSet,
  standingOn,
  waitingUseExplosiveLine,
  waitingUseExplosiveNow,
  gatherInputs,
  primaryClick,
  selectionCombatants,
  selectionOf,
  secondaryClicks,
  shiftSelected,
  stanceInput,
  stanceMarked,
  toldTile,
  wayOfJob,
  replayStart,
  replayedState,
  sameTile,
  scorchedTiles,
  OPENING_SHOT_TYPE,
  secondaryClick,
  newSeed,
  seedAfter,
  shotTypeInForce,
  shownMapOf,
  ticksOver,
  pointedTile,
  tileUnder,
  sightAskedOf,
  sightChoicesOf,
  withKeyframe,
  OPENING_STEP_TYPE,
  type GroundCovered,
  type LogLine,
  type RotateSide,
  type Selection,
  type BlastsRead,
  type ShotOf,
  type WaitingUseExplosive,
  type ViewReadings,
} from '../combat-v2/combat-model.ts';
import { NO_ARCHETYPE_EDITS, keptArchetypeEdits, type ArchetypeEdits } from '../combat-v2/archetypes.ts';
import type { BlastEffect, ScorchedTile } from '../combat-v2/blast-effects.ts';
import { playBlastSounds } from '../combat-v2/blast-sounds.ts';
import { playBlowSounds } from '../combat-v2/blow-sounds.ts';
import type { ShadedTile } from '../combat-v2/combat-view.ts';
import { STRAIN_BARS_KEY } from '../combat-v2/held-back.ts';
import {
  CONTACTS_KEY,
  KNOWLEDGE_KEY,
  isOpponentShown,
  nextKnowledgeChoice,
  stateShown,
  stateToldTo,
  type KnowledgeChoice,
} from '../combat-v2/known-view.ts';
import { HELP_MARKS_TITLE, helpGroups } from '../combat-v2/help-marks.ts';
import { switchHelp } from '../combat-v2/switch-help.ts';
import { commandMarksOf, sideCommand } from '../combat-v2/commands.ts';
import { TASK_SYMBOLS, dangerScaleHex, exposureOpacity } from '../combat-v2/symbols.ts';
import {
  keptTeams,
  missionTeams,
  openingTeams,
  rowsOfTeam,
  setupContentOf,
  setupContentWith,
  tacticalSetupOf,
  type SetupContent,
  type TeamsSetup,
} from '../combat-v2/team-rows.ts';
import { askToConfirm } from '../confirm.ts';
import {
  BRUSH_GROUPS,
  CUSTOM_MAPS_SETTING,
  MAP_EDITOR_HELP_PARTS,
  OPENING_BRUSH,
  OPENING_SETTINGS,
  brushOf,
  brushOfGroup,
  brushTurns,
  brushesOf,
  canRedo,
  canUndo,
  clickErased,
  customMapFrom,
  customMapsOf,
  customMapsText,
  duplicateMap,
  historyOf,
  hoverCover,
  mapChecks,
  markedTiles,
  nameIsFree,
  newCustomMap,
  pickAt,
  redone,
  settingsForBrush,
  settingsTurned,
  settingsWithVariant,
  stepped,
  strokeApplied,
  strokeCover,
  strokeMoved,
  strokeStarted,
  undone,
  withCustomMap,
  type Brush,
  type BrushGroup,
  type BrushId,
  type BrushSettings,
  type Cover,
  type EditHistory,
  type Pick as FloorPick,
  type Stroke,
} from '../combat-v2/map-editor.ts';
import {
  MOVE_KEYS,
  MOVE_TILES,
  OPENING_ACTS_ON,
  RECENT_BRUSHES,
  brushPicked,
  fillTakes,
  floodTiles,
  recentWith,
  regionBetween,
  regionDeleted,
  regionFilled,
  regionMirrored,
  regionMoved,
  regionOnMap,
  regionTurned,
  regionWithin,
  settingsOfRecent,
  settingsPicked,
  stampCover,
  stampMirrored,
  stampOf,
  stampPut,
  stampTurned,
  turnedRegion,
  wholeRegion,
  type ActsOn,
  type EditContent,
  type MirrorAxis,
  type RecentBrush,
  type Region,
  type RegionChange,
  type Stamp,
} from '../combat-v2/map-regions.ts';
import {
  biomesByName,
  drawnMapSeed,
  measuresLine,
  openingValues,
  type GenerationValues,
  type Make,
} from '../combat-v2/map-generation.ts';
import { glassBoxes } from '../combat-v2/map-look.ts';
import { mapShown, pieceCatalogOfTools, type MapShown } from '../combat-v2/map-model.ts';
import { outlinedBody, outlinedIn } from '../combat-v2/body-outlines.ts';
import type { MapPointerEvent, MapSceneHandle } from '../combat-v2/map-scene.ts';
import { fireVoxelBoxes } from '../combat-v2/voxels-of-fire.ts';
import { combatMapOfText, combatMapText } from '../combat-v2/map-text.ts';
import { mapGroupsOf, missionNamesOn } from '../map-selection.ts';
import { MAP_PALETTE } from '../combat-v2/palette.ts';
import { playShotSounds } from '../combat-v2/shot-sounds.ts';
import { keepSoundOutputOpen, loadSoundsAhead, playSound } from '../sound-player.ts';
import { SOUND, TACTICAL_SOUNDS } from '../sounds.ts';
import { SCREEN_LIMIT_SETTING, SCREEN_LIMIT_SHORT_LABEL, SCREEN_LIMIT_TOOLTIP } from '../screen-limit.ts';
import { SCREEN_LIMIT_KEY, inTextField, isScreenLimitKey } from '../screen-limit-key.ts';
import { knownLogLines, type KnownLog } from '../missions/known-log.ts';
import { missionHelpParts, missionSwitchHelp } from '../missions/mission-help.ts';
import { closeTitleOf, type MissionOnScreen } from '../missions/mission-on-screen.ts';
import { missionSiteTitleText } from '../mission-gains.ts';
import { notify, resetSetting, setSetting, settingValue, theEngine, useSnapshot } from '../store.ts';
import {
  MISSION_VIEW_OPTIONS_SETTING,
  OPENING_MISSION_VIEW_OPTIONS,
  VIEW_OPTIONS_SETTING,
  viewOptionsOf,
  viewOptionsText,
  type ViewOptions,
} from '../combat-v2/view-options.ts';
import { Button, CloseControl, typingIn } from '../ui.tsx';
import {
  CombatMapEditorPanel,
  ExportMapDialog,
  ImportMapDialog,
  RegenerateControls,
  RegionPart,
} from './CombatMapEditor.tsx';
import { GenerateMapDialog } from './GenerateMapDialog.tsx';
import { CombatMapSelection } from './CombatMapSelection.tsx';
import { CombatPanel } from './CombatPanel.tsx';
import { ArchetypesTab, CombatSetup, OPENING_SETUP_TAB, type CombatSetupTab } from './CombatSetup.tsx';
import { PanelTabs } from './PanelTabs.tsx';
import { FightTimeline } from './FightTimeline.tsx';
import { DrillTab, TacticianTab, ValuesTab } from './TacticsPanel.tsx';
import { useRecordedFight } from './use-recorded-fight.tsx';
import { setUpAgain, teamsOfSetup } from '../recordings/fight-again.ts';
import type { OpenedRecording } from '../recordings/opening.ts';
import { FLAG_KEY } from '../recordings/recording-lines.ts';
import { FightOutcome, TestsTab } from './TestSuitePanel.tsx';
import { drillBeginInputs, drillMap, drillOf, drillPlaceInputs, drillSetup } from '../tactics/drills.ts';
import { SUITE_HELP_PARTS, TACTICS_HELP_PARTS } from '../tactics/help.ts';
import {
  aboutText,
  courseOf,
  eventsOf,
  fightAfter,
  fightName,
  type FightEvent,
} from '../tactics/suite-lines.ts';
import { testFightAddress } from '../tactics/test-address.ts';
import {
  begunFight,
  playOptionsOf,
  resultOf,
  suiteMapOf,
  suiteTestOf,
  type Arena,
  type TestFight,
  type TestResult,
} from '../tactics/test-fights.ts';
import { testJudges } from '../tactics/test-judges.ts';
import {
  OPENING_TACTICS_OPTIONS,
  SETUP_TABS,
  SUITE_TABS,
  TACTICS_TABS,
  TACTICS_VIEW_OPTIONS_SETTING,
  tacticsViewOptionsOf,
  tacticsViewOptionsText,
  type SuiteOptions,
  type TacticsOptions,
} from '../tactics/options.ts';
import { TEST_SEEDS } from '../tactics/tactical-ai-tests.ts';
import { NO_VALUE_EDITS, keptValueEdits, tacticsValuesOf, type TacticsValues } from '../tactics/values.ts';
import { carriedLines, doingNotes, effectsOn, phaseNotes } from '../combat-v2/combatant-notes.ts';
import { CombatantMenu } from './CombatantMenu.tsx';
import { HelpDialog, type HelpShown } from './HelpDialog.tsx';
import { SideLine } from './SideLine.tsx';
import { PovView } from './PovView.tsx';
import { useBodyOutlines, useOutlineBoxes } from './use-body-outlines.ts';
import { useVoxelsOfFire } from './use-voxels-of-fire.ts';
import { MapView } from './MapView.tsx';
import { MusicControl } from './MusicControl.tsx';
import { usePieceCatalogue } from './PieceCatalogue.tsx';
import { SymbolIcon } from './SymbolIcon.tsx';
import { ViewSwitches } from './ViewSwitches.tsx';

/** MAPED, Strokes: what the pointer is on, as the Map view reported it last, and whether the Ctrl key was held. */
interface PointedAt {
  readonly pick: FloorPick;
  readonly onMap: boolean;
  readonly ctrl: boolean;
}

/**
 * MAPED, Opening the Map editor: while it is open, the Help dialog lists the keys and the clicks of the Map editor, and
 * the keys of the view.
 */
const EDITOR_HELP_PARTS = [...MAP_EDITOR_HELP_PARTS, VIEW_HELP_PART];

/** MAPED, Regions: whether two Regions are the same rectangle of Tiles. */
const sameRegion = (a: Region | null, b: Region | null): boolean =>
  a === b ||
  (a !== null && b !== null && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height);

const BLAST_LEGEND = blastLegendEntries(MAP_PALETTE);
/** CSIM2, Layout: what the legend names of a Combat map. */
const STARTING_AREA_LEGEND = startingAreaLegendEntries(MAP_PALETTE);
/** PCAT, Panel, Voxel outlines: what the legend names while the outlines are drawn. */
const OUTLINE_LEGEND = outlineLegendEntries(MAP_PALETTE);
/** CSIM2, Layout: what the legend names while the Combatant outlines checkbox is on. */
const FIGURE_OUTLINE_LEGEND = figureOutlineLegendEntries(MAP_PALETTE);
/** CSIM2, Layout: the legend shows the Exposure symbol at these severities, in percent. */
const EXPOSURE_LEGEND = [0, 50, 100] as const;
/** CSIM2, Symbols: the Tasks, in the order the legend names their symbols. */
const TASKS = ['advancing', 'overwatching', 'flanking', 'holding', 'fallingBack'] as const;
/** CSIM2, Symbols: while a fight runs, the Exposures and the Paths of the Go tos are asked for this often, in ms. */
const SYMBOLS_INTERVAL = 120;
/** CSIM2, Log lines: no line of the Tactical log is pressed, so the Map view marks no Combatant. */
const NO_COMBATANTS: readonly string[] = [];
const NO_LINES: readonly LogLine[] = [];
/** CSIM2, Combatants on the Map view: no Tactical combat is drawn, so the rules hold nothing of a body. */
const NO_BODIES: readonly TacticalBody[] = [];

/** CSIM2, Fight: a frame that comes late, e.g. after the window was hidden, lets no more time pass than this. */
const LONGEST_FRAME_MILLISECONDS = 100;

/**
 * CSIM2, Combat panel: a Tactical combat as the screen holds it: the state it has come to; the earlier state the replay
 * shows, in the fight as at its end, or null while the one it has come to shows; and the time shown beyond that of the
 * state shown, which is less than a Tick, so that what moves is drawn between two Ticks as well.
 */
interface Fight {
  /** Which Tactical combat of the screen it is, counted from 1. */
  readonly number: number;
  readonly combat: TacticalCombatState;
  readonly replay: TacticalCombatState | null;
  readonly extra: number;
}

/**
 * CSIM2, Fight: one thing the Worker is asked: to run the Tactical combat on, to let a step of it pass, to play the
 * replay on, or to take the replay to where the slider was moved; with the Tactical combat it is about by its number,
 * the state it starts from, and, for running and playing, what of the frame is left over and the time shown before.
 */
interface Ask {
  readonly kind: 'run' | 'step' | 'replay' | 'seek';
  readonly fight: number;
  readonly from: TacticalCombatState;
  readonly leftover: number;
  readonly before: number;
  /** The time the replay is taken to. */
  readonly time: number;
}

/** MAPED, Checks: the Map view marks no Tile while the Map editor is closed. */
const NO_MARKS: readonly TilePosition[] = [];

const shownOf = (fight: Fight): TacticalCombatState => fight.replay ?? fight.combat;

/** CSIM2, Run controls: why those that finish something at once are disabled while one of them does. */
const FINISHING = 'What comes next is being worked out';

/** CSIM2, Run controls: a bar and one arrow, as on a tape player: back to the start of a Phase, or on to its end. */
function PhaseSymbol({ to }: { to: 'start' | 'end' }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <rect x={to === 'start' ? 0 : 9.5} y="0" width="2.5" height="12" fill="currentColor" />
      <path d={to === 'start' ? 'M12 0 L3.5 6 L12 12 Z' : 'M0 0 L8.5 6 L0 12 Z'} fill="currentColor" />
    </svg>
  );
}

/** Runs `work` once the browser has nothing else to do, or soon where it cannot tell; what it returns cancels it. */
function whenIdle(work: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const handle = requestIdleCallback(work);
    return () => {
      cancelIdleCallback(handle);
    };
  }
  const handle = setTimeout(work, 200);
  return () => {
    clearTimeout(handle);
  };
}

/** CSIM2, Fight, Selected Combatant: nothing is marked for the pointer. */
const NO_POINTER_MARK = { explosive: null, stance: null };

/** TSUITE: the fight of the suite that is watched: which it is, by its number too, and what came of it once it is played out. */
interface Watched {
  readonly number: number;
  readonly fight: TestFight;
  readonly record: FightRecord | null;
  readonly result: TestResult | null;
  /** Why the fight could not be played out, which leaves it without a result for good; null otherwise. */
  readonly failure: string | null;
}

/** TSUITE: how long before something happened its replay starts when it is asked for, in Ticks. */
const BEFORE_EVENT = 2 * TIME_UNIT;

/** TSUITE: why the run controls are disabled until the fight has been played out. */
const PLAYING_OUT = 'The fight is being played out';
/** TREC, Coming back to a fight: why no step leads on from as far as a Tactical recording is played out. */
const PLAYED_THIS_FAR = 'The fight is played out only this far yet';
/** TSUITE: the same, and what is said in place of a result, for a fight that could not be played out. */
const notPlayed = (failure: string): string => `The fight could not be played: ${failure}`;

const NO_EVENTS: readonly FightEvent[] = [];
const NO_SHOTS: FightRecord['shots'] = [];

/** CSIM2, Mission screen: whether the Agents' side sees a Combatant: one of its own, or an Enemy whom it has Spotted. */
const seenByAgents = ({ combatants }: TacticalCombatState, id: string): boolean => {
  const combatant = combatants.find((item) => item.id === id);
  return combatant !== undefined && (combatant.side === 'agents' || combatant.spotted);
};

/**
 * `musicShown`: whether the Music control on the Map view is shown. `variant`: TSIM, the Tactics simulator, which is
 * this screen with a Drill in place of the setup and of the Combat map select, and with the Tactics panel; or TSUITE, the
 * Test suite screen, on which the fights of the Tactical AI test suite are watched. `opening`: the fight that the Test
 * suite screen opens with, and the time in it at which it stands, or null for a fight that is played from its start.
 * `opened`: TREC, what of a Tactical recording the screen opens with; `onOpen` opens a screen with another such thing.
 * `mission`: the Mission that the Mission screen is for; of one that is watched, `opened` holds the Tactical combat.
 */
export function CombatSimulatorV2({
  musicShown,
  onClose,
  variant,
  opening = null,
  opened = null,
  onOpen,
  mission = null,
}: {
  musicShown: boolean;
  onClose: () => void;
  variant?: 'tactics' | 'tests';
  opening?: { readonly fight: TestFight; readonly time: number | null } | null;
  opened?: OpenedRecording | null;
  onOpen: (opened: OpenedRecording) => void;
  mission?: MissionOnScreen | null;
}) {
  const tacticsOn = variant === 'tactics';
  const testsOn = variant === 'tests';
  const tacticsGround = tacticsOn || testsOn;
  const onMission = mission !== null;
  /** CSIM2, Mission screen: the Mission that the Player plays; null while none is played. */
  const plays = mission?.does === 'play' ? mission : null;
  /** Whether the fights bring their Combat maps, so that nothing on the screen selects or edits one. */
  const ownGround = tacticsGround || onMission;
  const { session } = theEngine();
  const tools = session.combatSimulator;
  /** CSIM2, Fight: the Web Worker in which the Ticks of a running Tactical combat are worked out. */
  const runner = useRef<TacticalRunner | null>(null);
  const openRunner = useCallback(() => {
    runner.current?.close();
    const made = new TacticalRunner(tools);
    runner.current = made;
    // PERF, Profiling a Tactical combat, In the browser: the parameter `profile` of the address turns it on, in the
    // Worker as well.
    if (profiles(window.location.search)) {
      made.profile(true);
    }
  }, [tools]);
  useEffect(() => {
    openRunner();
    const stopProfile = profiles(window.location.search) ? startFrameProfile() : undefined;
    return () => {
      stopProfile?.();
      runner.current?.close();
      runner.current = null;
    };
  }, [openRunner]);
  const builtIn = useMemo<readonly CombatMap[]>(() => {
    const result = tools.getCombatMaps();
    return result.ok ? combatMapsBySize(result.value) : [];
  }, [tools]);
  // TCOMBAT, PieceKind: the kinds of Piece and the PieceMaterials of the Game build, each kind with its Voxels, by
  // which the Map view draws a Piece and the Map editor makes its Brushes.
  const pieces = useMemo(() => pieceCatalogOfTools(tools), [tools]);
  /** MAPGEN, Biomes: every Biome of the Game build, by its `name`, as the Biome selects list them. */
  const biomes = useMemo(() => {
    const result = tools.getBiomes();
    return result.ok ? biomesByName(result.value) : [];
  }, [tools]);
  const brushes = useMemo(() => brushesOf(pieces), [pieces]);
  // TCOMBAT, CombatMap, `edge_pieces` and `ground_materials`: an Edge piece and the ground of a Custom Combat map take
  // the character that the CombatMaps of the Game build give that kind or that PieceMaterial, where that one is free.
  const edgeCharacters = useMemo(() => builtIn.flatMap((item) => item.edgePieces), [builtIn]);
  const groundCharacters = useMemo(() => builtIn.flatMap((item) => item.groundMaterials), [builtIn]);
  const snapshot = useSnapshot();
  const configuration = snapshot.configuration;
  // MAPED, Custom Combat maps: a Global configuration setting, which every change the Map editor makes sets.
  const customsValue = settingValue(configuration, CUSTOM_MAPS_SETTING);
  const customs = useMemo(() => customMapsOf(customsValue), [customsValue]);
  // CSIM2, View options: the screen opens as it was last left, by the Global configuration setting that holds what
  // each of these controls was last set to.
  // TSIM, Layout: the Tactics simulator keeps view options of its own, with what only it has.
  // TSUITE: the Test suite screen shares them.
  // CSIM2, Mission screen: it keeps its own.
  const optionsSetting = tacticsGround
    ? TACTICS_VIEW_OPTIONS_SETTING
    : onMission
      ? MISSION_VIEW_OPTIONS_SETTING
      : VIEW_OPTIONS_SETTING;
  const optionsValue = settingValue(configuration, optionsSetting);
  const allOptions = useMemo(
    () =>
      tacticsGround
        ? tacticsViewOptionsOf(optionsValue)
        : {
            view: viewOptionsOf(optionsValue, onMission ? OPENING_MISSION_VIEW_OPTIONS : undefined),
            tactics: OPENING_TACTICS_OPTIONS,
          },
    [optionsValue, tacticsGround, onMission],
  );
  const options = allOptions.view;
  const tacticsOptions = allOptions.tactics;
  const optionsNow = useRef(options);
  optionsNow.current = options;
  const tacticsNow = useRef(tacticsOptions);
  tacticsNow.current = tacticsOptions;
  const storeOptions = () => {
    void setSetting(
      optionsSetting,
      tacticsGround
        ? tacticsViewOptionsText(optionsNow.current, tacticsNow.current)
        : viewOptionsText(optionsNow.current),
    );
  };
  const setOptions = (change: Partial<ViewOptions>) => {
    optionsNow.current = { ...optionsNow.current, ...change };
    storeOptions();
  };
  const setTacticsOptions = (change: Partial<TacticsOptions>) => {
    tacticsNow.current = { ...tacticsNow.current, ...change };
    storeOptions();
  };
  const setSuiteOptions = (change: Partial<SuiteOptions>) => {
    setTacticsOptions({ suite: { ...tacticsNow.current.suite, ...change } });
  };
  const { cutWalls, legendExpanded, speed, sightOf, sightLinesOn, aimLinesOn } = options;
  const { spreadConeOn, povOn, contactsOn } = options;
  /** CSIM2, Mission screen: whether the Player sees only what the Agents' side knows until the Tactical combat has ended. */
  const hidesEnemies = plays !== null && !snapshot.revealed;
  /** TREC, What is recorded: whether the Tactical combats that show are recorded, and Flags are set in them. */
  const records = !onMission || snapshot.status.devMode;
  const { look, roofsShown, crownsShown, gridShown, voxelsShown } = options;
  /** Layout, Roofs: why its button is disabled, or null while it is enabled. */
  const roofsOff = roofsDisabledReason(look, cutWalls);
  const { taskSymbolsOn, exposureSymbolsOn, healthBarsOn, strainBarsOn } = options;
  const { namesOn, goToMarksOn, outlinesOn, ordersByPointerOn } = options;
  const { jobsOn, fireTeamsOn, tacticianMarksOn } = options;
  /** VIS, Screen limit: the checkbox of the row of controls sets it, as that of the Settings panel does. */
  const screenLimited = settingValue(configuration, SCREEN_LIMIT_SETTING) === true;

  // CSIM2, Layout, Combat map: the screen opens with the Combat map it showed last, which the view options hold.
  const { mapId, seed } = options;
  const setMapId = (id: string) => {
    setOptions({ mapId: id });
  };
  /** CSIM2, Setup: what the Seed field holds is kept with the view options. */
  const setSeed = (next: string | ((seed: string) => string)) => {
    setOptions({
      seed: typeof next === 'function' ? next(optionsNow.current.seed) : next,
    });
  };
  const [editing, setEditing] = useState(false);
  /** PCAT, Opening the Piece catalogue: whether it is open. The screen opens with it closed. */
  const [cataloguing, setCataloguing] = useState(false);
  const [brushId, setBrushId] = useState<BrushId>(OPENING_BRUSH);
  /** MAPED, Brushes: which of several the selected Brush puts: its variant, its turn, and the PieceMaterial of a roof. */
  const [brushSettings, setBrushSettings] = useState<BrushSettings>(OPENING_SETTINGS);
  /** The Brushes selected, the last one last, from which the heading of a group selects the Brush of it selected last. */
  const brushTrail = useRef<readonly BrushId[]>([]);
  /**
   * MAPED, Strokes: what the pointer was on last, whether that is on the Combat map, and whether the Ctrl key was held,
   * which makes a Stroke of a Brush of the ground a Flood fill; null while it is nowhere.
   */
  const pointed = useRef<PointedAt | null>(null);
  /**
   * MAPED, Regions: the Region marked, or null while none is. It stays marked until another is marked, another Combat
   * map is shown, or the Escape key unmarks it.
   */
  const [region, setRegion] = useState<Region | null>(null);
  /** MAPED, Regions: the Tile at the press of the drag with the Shift key held that marks a Region, while it lasts. */
  const marking = useRef<TilePosition | null>(null);
  /** MAPED, Regions, Acts on: what the operations take, put, and clear; every checkbox is on when the screen opens. */
  const [actsOn, setActsOn] = useState<ActsOn>(OPENING_ACTS_ON);
  /** MAPED, Stamps: what a Copy or a Cut took last, which outlasts a change of the Combat map shown. */
  const [stamp, setStamp] = useState<Stamp | null>(null);
  /** MAPED, Stamps: whether a Paste is under way. */
  const [pasting, setPasting] = useState(false);
  /** MAPED, Finding a Brush, Recent: the Brushes with which a change was made last, kept until the screen closes. */
  const [recent, setRecent] = useState<readonly RecentBrush[]>([]);
  /** MAPED, Finding a Brush, Find: the field, in which the Slash key puts the focus. */
  const findField = useRef<HTMLInputElement | null>(null);
  /** The dialog open over the screen: one of the Map editor's, or CSIM2, Map selection. */
  const [dialog, setDialog] = useState<'export' | 'import' | 'generate' | 'maps' | null>(null);
  /** MAPED, Generate dialog: the values of the last generation, which the next opens with; null before the first. */
  const [lastGeneration, setLastGeneration] = useState<GenerationValues | null>(null);
  /** MAPED, Regions, Regenerate: the Make select, which opens at Fitting. */
  const [make, setMake] = useState<Make>('fitting');
  /** MAPED, Regions, Regenerate: the Biome chosen in its select; null while it shows that of the last generation. */
  const [regenerateBiome, setRegenerateBiome] = useState<string | null>(null);
  // MAPED, Undo and redo: the steps of the Custom Combat map shown, forgotten when another Combat map is shown.
  const [steps, setSteps] = useState<{
    readonly id: string;
    readonly history: EditHistory;
  } | null>(null);
  const scene = useRef<MapSceneHandle | null>(null);
  const stroke = useRef<Stroke | null>(null);

  const content = useMemo<CombatSimulatorContent | null>(() => {
    const result = tools.getContent();
    return result.ok ? result.value : null;
  }, [tools]);
  /** The Explosives of the Game build, which the Break select of the Piece catalogue lists. */
  const explosives = useMemo<readonly Explosive[]>(() => {
    const result = tools.getExplosives();
    return result.ok ? result.value : [];
  }, [tools]);
  /**
   * CSIM2, Setup: what the Game build gives the rows of the two teams, e.g. its Combatant archetypes. The Enemies of each
   * Mission come after the teams of the Game build, so that a Combat map can be tried with those of its Mission.
   */
  const setupContent = useMemo<SetupContent | null>(() => {
    const given = setupContentOf(tools);
    return given === null || content === null
      ? given
      : { ...given, teams: [...given.teams, ...missionTeams(content.missionSiteArchetypes)] };
  }, [tools, content]);
  /** CSIM2, Combatant archetypes, Edits: the values changed on that tab. */
  const archetypeEdits = useMemo(
    () =>
      setupContent === null
        ? NO_ARCHETYPE_EDITS
        : keptArchetypeEdits(setupContent.archetypes, options.archetypes),
    [setupContent, options.archetypes],
  );
  /**
   * CSIM2, Combatant archetypes: what a Tactical combat that is started now is filled from: what the Game build gives,
   * with the values that the tab holds in place of its own, also before the screen has drawn the last change of one.
   */
  const setupNow = (): SetupContent | null =>
    setupContent === null
      ? null
      : setupContentWith(
          setupContent,
          keptArchetypeEdits(setupContent.archetypes, optionsNow.current.archetypes),
        );
  /** CSIM2, Setup: the tab shown, which is no View option, so the screen opens at the first. */
  const [setupTab, setSetupTab] = useState<CombatSetupTab>(OPENING_SETUP_TAB);
  /** CSIM2, Combatants on the Map view: the `shot` of each Weapon, by which its figure and its shots are drawn. */
  const shotOf = useMemo<ShotOf>(() => {
    const shots = new Map(content?.weapons.map((weapon) => [weapon.id, weapon.shot]));
    return (weapon) => shots.get(weapon) ?? null;
  }, [content]);
  const weaponName = useCallback(
    (weapon: string) => content?.weapons.find((item) => item.id === weapon)?.name ?? weapon,
    [content],
  );

  // CSIM2, Combat panel: the Combat panel shows whenever the Map editor and the Piece catalogue are closed.
  const combatOpen = !editing && !cataloguing;
  /** CSIM2, Setup: the two teams, from the first time the Combat panel shows the setup on. */
  const teams = useMemo(
    () => (setupContent === null ? null : keptTeams(setupContent, options.teams)),
    [setupContent, options.teams],
  );
  const [setupMessage, setSetupMessage] = useState<string | null>(null);
  /** CSIM2, Combatant menu: whose menu is open, of which Tactical combat, and where the pointer opened it. */
  const [menu, setMenu] = useState<{
    readonly number: number;
    readonly combatant: string;
    readonly at: { readonly x: number; readonly y: number };
  } | null>(null);
  const [fight, setFight] = useState<Fight | null>(null);
  /** The Tactical combat as it stands now, which a frame reads before the screen has drawn the one before. */
  const fightNow = useRef<Fight | null>(null);
  /**
   * CSIM2, Blasts on the Map view: the Explosives of the Tactical log of one Tactical combat as the Map view draws
   * them: those of the state shown last, by the length of its Tactical log, and those of the longest Tactical log
   * shown, from which a Blast is taken again, so that its chunks are cut once however the slider of the replay moves.
   * The Tactical log of a later state is read on from where that of the state shown last was read to, so that a frame
   * of a fight that goes on reads only the entries new to it.
   */
  const blastsKept = useRef<{
    readonly number: number;
    readonly read: BlastsRead;
    readonly most: {
      readonly entries: number;
      readonly effects: readonly BlastEffect[];
    };
  } | null>(null);
  const blastsOf = (number: number, state: TacticalCombatState): readonly BlastEffect[] => {
    const kept = blastsKept.current?.number === number ? blastsKept.current : null;
    if (kept !== null && kept.read.entries === state.log.length) {
      return kept.read.effects;
    }
    const read = blastsRead(state, pieces, kept?.most.effects ?? null, kept?.read ?? null);
    const { entries, effects } = read;
    blastsKept.current = {
      number,
      read,
      most: kept !== null && kept.most.entries >= entries ? kept.most : { entries, effects },
    };
    return effects;
  };
  /**
   * CSIM2, Blasts on the Map view, Flames: the Tiles of one Tactical combat that burn or have burned, whose floor
   * stays scorched until the Tactical combat is dropped. A state holds only the Tiles that burn at its time, so they
   * are kept from each state shown to the next.
   */
  const scorchedKept = useRef<{
    readonly number: number;
    readonly tiles: readonly ScorchedTile[];
  } | null>(null);
  /** Forgets what is kept of the Blasts: another course of the Tactical combat begins. */
  const forgetBlasts = () => {
    blastsKept.current = null;
    scorchedKept.current = null;
  };
  // CSIM2, Blasts on the Map view, Glass: the glass of the Combat map of the Tactical combat shown is cut into boxes
  // while the browser has nothing else to do, so that the frame of its first Blast does not wait for it. SOUNDS,
  // Tactical combat Sounds: the files of the Sounds of the Explosives are fetched then too, so that the Sounds of the
  // first Blast start as it bursts.
  const fightMap = fight?.combat.map ?? null;
  useEffect(() => {
    if (fightMap === null) {
      return undefined;
    }
    return whenIdle(() => {
      glassBoxes(mapShown(fightMap, pieces));
      loadSoundsAhead(TACTICAL_SOUNDS);
    });
  }, [fightMap, pieces]);
  const showFight = (next: Fight | null) => {
    fightNow.current = next;
    if (next === null) {
      forgetBlasts();
    } else {
      const kept = scorchedKept.current?.number === next.number ? scorchedKept.current.tiles : null;
      const tiles = scorchedTiles(kept, next.combat);
      scorchedKept.current = {
        number: next.number,
        tiles: next.replay === null ? tiles : scorchedTiles(tiles, next.replay),
      };
    }
    setFight(next);
  };
  /** CSIM2, End and replay: states the Tactical combat went through, from which the replay shows any of its times. */
  const keyframes = useRef<readonly TacticalCombatState[]>([]);
  /**
   * CSIM2, End and replay: the number of the course of the Tactical combat whose states `keyframes` and the Worker
   * keep. Another begins whenever `keyframes` starts anew: at Begin, at Restart combat, and when the Tactical combat is
   * dropped.
   */
  const course = useRef(0);
  const newCourse = (first: readonly TacticalCombatState[]) => {
    keyframes.current = first;
    course.current += 1;
    sought.current = null;
  };
  const fights = useRef(0);
  /** CSIM2, Fight, Run controls: whether the Tactical combat runs, or its replay plays, and at which Speed. */
  const [running, setRunning] = useState(false);
  /** The same at once: a frame may come between a pause and the render that stops the frames, and passes no time. */
  const runs = useRef(false);
  /** CSIM2, Help dialog: what of it is open, or null while it is closed. */
  const [helpShown, setHelpShown] = useState<HelpShown | null>(null);
  /**
   * CSIM2, Fight: what the Worker was asked and has not answered yet, with the Tactical combat and the state it was
   * asked about; null when nothing is awaited. One thing is asked at a time. An answer is shown only where nothing
   * changed the Tactical combat meanwhile, e.g. a Tactical input, a pause, or Restart combat, and is dropped otherwise.
   */
  const asked = useRef<Ask | null>(null);
  /** CSIM2, Fight: the time that passed while the Worker was awaited, in milliseconds, made up once it answers. */
  const waited = useRef(0);
  /** CSIM2, End and replay: the time the slider was moved to last, while the replay is taken there. */
  const sought = useRef<number | null>(null);
  /**
   * Runs or pauses the Tactical combat, or its replay. A pause drops the answer awaited from the Worker for running
   * or playing on, so that the Tactical combat stays as it was shown when it was paused.
   */
  const setRun = (on: boolean) => {
    if (!on) {
      if (asked.current?.kind === 'run' || asked.current?.kind === 'replay') {
        asked.current = null;
      }
      waited.current = 0;
    }
    runs.current = on;
    setRunning(on);
  };
  /** CSIM2, Orders by pointer: the Selection, of which one Combatant is the selected Combatant. */
  const [selection, setSelection] = useState<Selection>(NO_SELECTION);
  const selected = selection.selected;
  /** The Tile under the pointer, while the pointer is read on the floor. */
  const [hover, setHover] = useState<TilePosition | null>(null);
  /** CSIM2, Placement, Drag: the Combatant being dragged. */
  const [dragged, setDragged] = useState<string | null>(null);
  /** Placement, Drag: where on the floor the pointer was pressed, from the middle of the Tile of the dragged one. */
  const grab = useRef({ x: 0, z: 0 });
  /**
   * CSIM2, Orders by pointer: the message of the rejection of a Tactical input, which stands until the next Tactical
   * input or another selection.
   */
  const [rejection, setRejection] = useState<string | null>(null);
  /**
   * CSIM2, Fight, Selected Combatant: the Step type that a Go to by pointer names: the Standard step when the screen
   * opens. It is no View option, so the screen does not keep it.
   */
  const [stepType, setStepType] = useState<StepType>(OPENING_STEP_TYPE);
  /**
   * CSIM2, Fight, Selected Combatant: the Shot type whose button was marked last, which a Shoot by pointer names
   * where the Weapon handling of the selected Combatant offers it: the Snap shot when the screen opens. It is no View
   * option either.
   */
  const [shotType, setShotType] = useState<ShotType>(OPENING_SHOT_TYPE);
  /**
   * CSIM2, Fight, Selected Combatant: whether Strike is marked in place of a Shot type. It is no View option either.
   */
  const [strikeMarked, setStrikeMarked] = useState(false);
  /**
   * CSIM2, Fight, Selected Combatant: what the button pressed last marks for the pointer: an Explosive for a Use
   * explosive while the selected Combatant carries it, see `explosiveMarked`, or a Stance, see `stanceMarked`.
   */
  const [pointerMark, setPointerMark] = useState<{
    readonly explosive: string | null;
    readonly stance: Stance | null;
  }>(NO_POINTER_MARK);
  /**
   * CSIM2, Orders by pointer, Set: the Use explosive that a set by pointer waits to give, in the Tactical combat with that
   * number.
   */
  const [waitingUseExplosive, setWaitingUseExplosive] = useState<{
    number: number;
    useExplosive: WaitingUseExplosive;
  } | null>(null);
  // CSIM2, Log lines: the pressed line of the Tactical log, of the Tactical combat with that number.
  const [pressedLine, setPressedLine] = useState<{
    number: number;
    index: number;
  } | null>(null);

  // TREC: the Tactical combat that shows is recorded, and a Tactical recording may show in place of one set up here.
  const recorded = useRecordedFight({
    tools,
    pieces,
    content: setupContent,
    screen: testsOn ? 'testSuite' : tacticsOn ? 'tacticsSimulator' : 'combatSimulatorV2',
    onMission,
    records,
    opened,
    onOpen,
    fight,
    fightNow,
    course,
    running,
    selection,
    scene,
    ground: () =>
      testsOn ? fightName(suiteFight) : tacticsOn ? drill.name : (fightNow.current?.combat.map.name ?? ''),
    isOver: (combat) => isOver(combat),
    unwatchable: () => unwatchable,
    makeRoom: () => {
      drop();
      fights.current += 1;
      return fights.current;
    },
    show: (number, { runner: by, begun, end, shown, whole }) => {
      const wanted = sought.current;
      if (runner.current !== by) {
        runner.current?.close();
        runner.current = by;
      }
      // Nothing that the Worker before was asked is answered any more.
      asked.current = null;
      sought.current = null;
      sightAsked.current = false;
      exposuresAsked.current = false;
      keyframes.current = [begun];
      showFight({ number, combat: end, replay: whole && shown.time >= end.time ? null : shown, extra: 0 });
      if (wanted !== null) {
        seek(wanted);
      }
    },
    grow: (end, whole) => {
      const now = fightNow.current;
      if (now === null) {
        return;
      }
      let wanted =
        ahead.current !== null && (whole !== null || ahead.current <= end.time) ? ahead.current : null;
      if (whole !== null) {
        runner.current?.close();
        runner.current = whole;
        // The Worker before answers nothing any more.
        asked.current = null;
        wanted ??= sought.current;
        sought.current = null;
      }
      keyframes.current = withKeyframe(keyframes.current, end);
      const shown = shownOf(now);
      const replay = replayIn(end, shown);
      showFight({ ...now, combat: end, replay, extra: replay === null ? 0 : now.extra });
      if (wanted !== null) {
        seek(wanted);
      }
    },
    fightAgain: (number, { setup: held, placed }) => {
      const filled = setupNow();
      const rows = filled === null || shownTeams === null ? null : teamsOfSetup(filled, held, shownTeams);
      const listed = [...builtIn, ...customs].some((item) => item.id === placed.map.id);
      setOptions({
        combatMode: placed.mode,
        seed: placed.seed,
        plainViewOn: placed.plainView,
        ...(listed ? { mapId: placed.map.id } : {}),
        ...(rows === null ? {} : { teams: rows }),
      });
      showFight({ number, combat: placed, replay: null, extra: 0 });
    },
    placeCutOut: (combatMode) => {
      setOptions({ combatMode, plainViewOn: drill.plainView === true });
      setTacticsOptions({ setupTab: 'drill', tab: 'fight' });
      placeDrill();
    },
    seek: (time) => {
      seekByHand(time);
    },
    run: (on) => {
      setRun(on);
    },
    select: (next) => {
      choose(next);
    },
    onEvent: (event) => {
      showEvent(event);
    },
  });

  // TSIM, Drills: the Drill selected, with the Combat map it builds or names. TREC, Cut-outs: the Cut-out that the screen
  // was opened with is one more of them.
  const cutOut = opened?.kind === 'drill' ? opened.cutOut.drill : null;
  const [cutOutChosen, setCutOutChosen] = useState(cutOut !== null);
  const drill = cutOut !== null && cutOutChosen ? cutOut : drillOf(tacticsOptions.drill);
  const drillGround = useMemo(
    () => (tacticsOn ? drillMap(drill, pieces, builtIn) : null),
    [tacticsOn, drill, pieces, builtIn],
  );
  // TSIM, Values: the three GDRs of the Game build, with the values set in place of theirs.
  const valuesBase = useMemo((): TacticsValues | null => {
    const ai = tools.getTacticalAiParameters();
    const detection = tools.getTacticalDetectionParameters();
    const strained = tools.getTacticalStrainParameters();
    return ai.ok && detection.ok && strained.ok
      ? { ai: ai.value, detection: detection.value, strain: strained.value }
      : null;
  }, [tools]);
  const valueEdits = useMemo(
    () => (valuesBase === null ? NO_VALUE_EDITS : keptValueEdits(valuesBase, tacticsOptions.values)),
    [valuesBase, tacticsOptions.values],
  );
  // TSUITE: what the fights of the suite are begun with, which is what the Game build gives and never the Tactics
  // values, so that a fight is the one of the Test run whatever was tried in the Tactics simulator.
  const arena = useMemo(
    (): Arena | null =>
      !testsOn || setupContent === null || valuesBase === null
        ? null
        : { tools, content: setupContent, pieces, maps: builtIn, values: valuesBase, grounds: new Map() },
    [testsOn, tools, setupContent, pieces, builtIn, valuesBase],
  );
  /** TSUITE: the fight of the suite that is watched, and what came of it; null before the first. */
  const [watchedFight, setWatchedFight] = useState<Watched | null>(null);
  const suite = tacticsOptions.suite;
  const suiteFight: TestFight = watchedFight?.fight ?? suite;
  const suiteGround = useMemo(
    () => (arena === null ? null : suiteMapOf(suiteTestOf(suiteFight.id), arena)),
    [arena, suiteFight.id],
  );
  const mapListed = [...builtIn, ...customs].find((item) => item.id === mapId) ?? builtIn[0] ?? customs[0];
  /** CSIM2, Map selection: every Combat map in its group, once the screen on which one is selected is open. */
  const mapGroups = useMemo(
    () => (dialog === 'maps' ? mapGroupsOf(content, builtIn, customs) : []),
    [dialog, content, builtIn, customs],
  );
  const map = testsOn
    ? suiteGround
    : tacticsOn
      ? drillGround
      : onMission
        ? fightMap
        : ((recorded.ownMap ? fight?.combat.map : mapListed) ?? null);
  const custom = map !== null && customs.some((item) => item.id === map.id);
  /** CSIM2, Layout, Combat map: what the button names under the Combat map: the Mission that is fought on it. */
  const mapMission =
    (map === null ? '' : missionNamesOn(content, map.id)) || (custom ? 'Custom' : 'No Mission');
  const drawing = editing && custom;
  /** MAPED, Regions: the Region marked, as much of it as lies on the Combat map shown, e.g. after Undo of a Resize. */
  const marked = region === null || map === null ? null : regionWithin(region, map);
  /** MAPED, Stamps: a Paste is under way only while the Map editor is open on a Custom Combat map. */
  const pasted = pasting && drawing ? stamp : null;
  // CSIM2, Setup: a Tactical combat is fought only on a valid Combat map, which the checks of a Combat map tell.
  const mapValid = useMemo(
    () => map !== null && mapChecks(map, pieces).every((check) => check.holds),
    [map, pieces],
  );
  /** What the Map view shows of the Combat map selected while no Tactical combat is shown on it. */
  const mapPlain = useMemo(() => (map === null ? null : mapShown(map, pieces)), [map, pieces]);
  // MAPED, Checks: the Map view marks each Tile a failed check is about while the Map editor is open.
  const marks = useMemo(
    () => (editing && map !== null ? markedTiles(map, pieces) : NO_MARKS),
    [editing, map, pieces],
  );
  // MAPED, Measures: the Map score of the Combat map shown while the Map editor is open, after every change at once.
  const measures = useMemo(
    () => (editing && map !== null ? measuresLine(mapScoreOf(map, pieces)) : ''),
    [editing, map, pieces],
  );
  const history =
    map === null ? null : steps !== null && steps.id === map.id ? steps.history : historyOf(map);
  // PCAT: the Piece catalogue while it is open: what the Map view shows in place of the Combat map selected, what a
  // click on it breaks, and its panel.
  const catalogue = usePieceCatalogue({
    open: cataloguing && fight === null,
    tools,
    pieces,
    explosives,
    combatMap: map,
    options,
    setOptions,
  });

  /** Shows another Combat map. MAPED, Regions: the Region is unmarked then, and a Paste under way ends. */
  const show = (id: string) => {
    setMapId(id);
    setSteps(null);
    stroke.current = null;
    marking.current = null;
    setRegion(null);
    setPasting(false);
  };
  const store = (next: readonly CombatMap[]) => {
    void (next.length === 0
      ? resetSetting(CUSTOM_MAPS_SETTING)
      : setSetting(CUSTOM_MAPS_SETTING, customMapsText(next)));
  };
  /** Shows the Custom Combat map shown as a step of `next` left it, and keeps it. */
  const keep = (next: EditHistory) => {
    if (history === null || next === history) {
      return;
    }
    setSteps({ id: next.present.id, history: next });
    store(withCustomMap(customs, next.present));
  };
  /**
   * MAPED, Undo and redo: a change of the Custom Combat map shown by a Stroke, by a click that erases, by an operation
   * on a Region, by a Stamp put down, by Resize, or by a new name is one step.
   */
  const change = (next: CombatMap) => {
    if (history !== null && custom) {
      keep(stepped(history, next));
    }
  };
  /**
   * MAPED, Finding a Brush, Recent: a change made with a Brush, with the settings it was used with, which the Recent
   * row then holds first, where the Combat map changed.
   */
  const changeWith = (next: CombatMap, brush: Brush, settings: BrushSettings) => {
    if (history !== null && custom && !sameCombatMap(history.present, next)) {
      setRecent((list) => recentWith(list, brush.id, settings));
    }
    change(next);
  };
  /**
   * MAPED, Regions: what an operation on a Region left: the Combat map, as one step, and the Region, marked where its
   * Tiles now are. An operation that would leave the Combat map, null, is not made.
   */
  const changeRegion = (next: RegionChange | null) => {
    if (next !== null) {
      change(next.map);
      setRegion(next.region);
    }
  };
  /** What a change of a Region and a Stamp put down read besides the Combat map. */
  const editContent: EditContent = { pieces, preferred: edgeCharacters, preferredGround: groundCharacters };
  const undo = () => {
    if (history !== null && drawing) {
      keep(undone(history));
    }
  };
  const redo = () => {
    if (history !== null && drawing) {
      keep(redone(history));
    }
  };
  /** New, Duplicate, and Import each add a Custom Combat map and show it. */
  const add = (added: CombatMap) => {
    store([...customs, added]);
    show(added.id);
  };

  // CSIM2, Setup, Opening: the teams the setup opens with fit the Combat map shown, until a row is changed.
  const shownTeams = useMemo(
    () => teams ?? (setupContent === null ? null : openingTeams(setupContent, mapPlain?.layout ?? null)),
    [teams, setupContent, mapPlain],
  );
  const tactical = fight?.combat ?? null;
  /** TSUITE: a fight of the suite is over where the Test run stopped it, also when it has not ended. */
  const isOver = (combat: TacticalCombatState): boolean =>
    testsOn || combat.stage === 'ended' || recorded.isWatched();
  const watched = watchedFight !== null && watchedFight.number === fight?.number ? watchedFight : null;
  /** TSUITE: why nothing of the fight can be watched, i.e. that it is still played out or could not be; null otherwise. */
  const unwatchable =
    !testsOn || (watched?.result ?? null) !== null ? recorded.unwatchable : (watched?.failure ?? PLAYING_OUT);
  /** The state shown: the Tactical combat as it stands, or as it stood at the time of the slider. */
  const shownState = fight === null ? null : shownOf(fight);
  /** CSIM2, Combatants on the Map view: while the panel shows a Tactical combat, the Map view shows it too. */
  const showing = combatOpen && shownState !== null;
  const ended = tactical !== null && isOver(tactical);
  /** CSIM2, Mission screen: whether the whole screen tells only what the Agents' side knows. */
  const agentsOnly = hidesEnemies && !ended;
  const knowledge: KnowledgeChoice = agentsOnly ? 'agents' : options.knowledge;
  /** CSIM2, Mission screen: a state as the Map view and the pointer take it: before Begin without the Enemies. */
  const inView = (state: TacticalCombatState): TacticalCombatState =>
    agentsOnly && state.stage === 'placement' ? stateToldTo(state, 'agents') : state;
  /** What the Combat panel tells of: the two states below, or no more of them than the Agents' side knows. */
  const panelState = useMemo(
    () => (tactical !== null && agentsOnly ? stateToldTo(tactical, 'agents') : tactical),
    [tactical, agentsOnly],
  );
  const panelShown = useMemo(
    () =>
      shownState === tactical
        ? panelState
        : shownState !== null && agentsOnly
          ? stateToldTo(shownState, 'agents')
          : shownState,
    [shownState, tactical, panelState, agentsOnly],
  );
  /** CSIM2, End and replay: whether an earlier moment shows of a Tactical combat that has not ended. */
  const rewound = fight !== null && fight.replay !== null && !ended;
  /**
   * CSIM2, End and replay: once the Tactical combat has ended, and while an earlier moment of it shows, nothing gives a
   * Tactical order.
   */
  const acting = combatOpen && tactical !== null && !ended && !rewound;
  const fighting = acting && tactical.stage === 'fight';
  /** Whether the fight or the replay shows, of which the Sight part is a part. */
  const reading = showing && shownState.stage !== 'placement';
  /** CSIM2, Combatants on the Map view: whether the bars of the Time left show, as in a Turn-based Tactical combat. */
  const timeLeftBars = reading && shownState.turn !== null && options.healthBarsOn;
  const actor = showing ? (shownState.combatants.find((item) => item.id === selected) ?? null) : null;
  const actorId = actor?.id ?? null;
  /** CSIM2, Mission screen: whether the selected Combatant is an Enemy of whom the Player learns no more than is known. */
  const actorHidden = agentsOnly && actor !== null && actor.side !== 'agents';
  const actorAble = actor !== null && ableToFight(actor) && !actorHidden;
  const hoverX = hover?.x ?? null;
  const hoverY = hover?.y ?? null;

  // CSIM2, Symbols: the Exposures and the Paths of the Go tos follow the fight as it runs, a few times a second, so
  // that asking for them at every frame does not slow the Map view, and so does the shade of the Sight part. A
  // paused fight shows those of its state.
  const planned = useRef<{ state: TacticalCombatState | null; at: number }>({
    state: null,
    at: 0,
  });
  if (planned.current.state !== shownState) {
    const now = performance.now();
    if (!running || now - planned.current.at >= SYMBOLS_INTERVAL) {
      planned.current = { state: shownState, at: now };
    }
  }
  const plannedState = reading ? planned.current.state : null;
  // CSIM2, Fight, Strain and Attributes, and Symbols, Strain bars: what follows for each Combatant of the state shown.
  const strain = useMemo((): readonly TacticalStrain[] | null => {
    if (!reading || shownState === null) {
      return null;
    }
    const result = tools.getTacticalStrain(shownState);
    return result.ok ? result.value : null;
  }, [tools, reading, shownState]);
  // CSIM2, Sight: whose Line of sight is shaded. Where only what one side knows is shown, the pointer finds a Combatant
  // where it is shown, and the Line of sight of an opponent of that side is not.
  const hovered = reading ? combatantOn(stateShown(shownState, knowledge), hover) : null;
  const sightAskedFor = reading ? sightAskedOf(sightOf, actor, hovered) : null;
  const sightWhose =
    sightAskedFor !== null && shownState !== null && isOpponentShown(shownState, sightAskedFor, knowledge)
      ? null
      : sightAskedFor;
  const sightSide = sightWhose?.side ?? null;
  const sightOne = sightWhose !== null && 'combatant' in sightWhose.who ? sightWhose.who.combatant : null;
  const fightNumber = fight?.number ?? null;
  // The Worker works `getSightTiles` out, apart from the drawing, so that the Line of sight of a side of a hundred
  // Combatants holds up no frame: one ask at a time, for the newest planned state, and the Tiles shaded are the last it
  // answered for this Tactical combat and for whom the select names.
  const sightKey = sightSide === null ? null : (sightOne ?? sightSide);
  const [sighted, setSighted] = useState<{
    readonly number: number;
    readonly key: string;
    readonly tiles: readonly SightTile[];
  } | null>(null);
  const sightWanted = useRef<{
    readonly number: number;
    readonly key: string;
    readonly who: SightTilesOf;
    readonly state: TacticalCombatState;
  } | null>(null);
  const sightAsked = useRef(false);
  useEffect(() => {
    if (plannedState === null || sightSide === null || sightKey === null || fightNumber === null) {
      return;
    }
    sightWanted.current = {
      number: fightNumber,
      key: sightKey,
      who: sightOne === null ? { side: sightSide } : { combatant: sightOne },
      state: plannedState,
    };
    const askNext = (): void => {
      const wanted = sightWanted.current;
      const made = runner.current;
      if (wanted === null || made === null || sightAsked.current) {
        return;
      }
      sightAsked.current = true;
      sightWanted.current = null;
      void made.sightTiles(wanted.state, wanted.who).then((result) => {
        sightAsked.current = false;
        if (result.ok) {
          inWorker(result.value.milliseconds, result.value.probes);
          setSighted({ number: wanted.number, key: wanted.key, tiles: result.value.tiles });
        }
        askNext();
      });
    };
    askNext();
  }, [plannedState, sightSide, sightOne, sightKey, fightNumber]);
  const sightTiles =
    reading && sighted !== null && sighted.number === fightNumber && sighted.key === sightKey
      ? sighted.tiles
      : null;
  const sightLines = useMemo(() => {
    if (!reading || !sightLinesOn || actorId === null || actorHidden) {
      return [];
    }
    const result = tools.getSightLines(shownState, actorId);
    return result.ok ? result.value : [];
  }, [tools, reading, sightLinesOn, actorId, actorHidden, shownState]);
  // The Worker works the Exposures out, apart from the drawing: one ask at a time, for the newest planned state, and
  // the Exposures shown are the last it answered for this Tactical combat.
  const [exposed, setExposed] = useState<{
    readonly number: number;
    readonly exposures: readonly CombatantExposure[];
  } | null>(null);
  const exposuresWanted = useRef<{ readonly number: number; readonly state: TacticalCombatState } | null>(
    null,
  );
  const exposuresAsked = useRef(false);
  useEffect(() => {
    if (plannedState === null || !exposureSymbolsOn || fightNumber === null) {
      return;
    }
    exposuresWanted.current = { number: fightNumber, state: plannedState };
    const askNext = (): void => {
      const wanted = exposuresWanted.current;
      const made = runner.current;
      if (wanted === null || made === null || exposuresAsked.current) {
        return;
      }
      exposuresAsked.current = true;
      exposuresWanted.current = null;
      void made.exposures(wanted.state).then((result) => {
        exposuresAsked.current = false;
        if (result.ok) {
          inWorker(result.value.milliseconds, result.value.probes);
          setExposed({ number: wanted.number, exposures: result.value.exposures });
        }
        askNext();
      });
    };
    askNext();
  }, [plannedState, exposureSymbolsOn, fightNumber]);
  const exposures =
    plannedState !== null && exposureSymbolsOn && exposed !== null && exposed.number === fightNumber
      ? exposed.exposures
      : null;
  const goToPaths = useMemo(() => {
    const paths = new Map<string, readonly TilePosition[]>();
    if (plannedState === null || !goToMarksOn) {
      return paths;
    }
    for (const combatant of plannedState.combatants) {
      const { order } = combatant;
      // The way of a Job is in the state.
      if (!ableToFight(combatant) || wayOfJob(plannedState, combatant) !== null) {
        continue;
      }
      const told = toldTile(plannedState, combatant);
      const goes =
        told !== null
          ? ({ tile: told, stepType: 'standard' } as const)
          : order !== null && order.kind === 'goTo'
            ? order
            : null;
      if (goes !== null) {
        const result = tools.getTacticalPath(plannedState, combatant.id, goes.tile, goes.stepType);
        if (result.ok && result.value !== null) {
          paths.set(combatant.id, result.value.tiles);
        }
      }
    }
    return paths;
  }, [tools, plannedState, goToMarksOn]);
  // CSIM2, Orders by pointer, Outlook: that of the Tile under the pointer, and of the Tile the selected Combatant
  // stands on while the pointer is over none.
  const outlookX = !reading || actor === null ? null : (hoverX ?? actor.tile.x);
  const outlookY = !reading || actor === null ? null : (hoverY ?? actor.tile.y);
  const actorSide = actor?.side ?? null;
  const outlook = useMemo(() => {
    if (shownState === null || actorId === null || actorHidden || outlookX === null || outlookY === null) {
      return null;
    }
    const result = tools.getTacticalOutlook(shownState, actorId, {
      x: outlookX,
      y: outlookY,
    });
    if (!result.ok || !agentsOnly) {
      return result.ok ? result.value : null;
    }
    const sighted = result.value.sighted.filter(({ combatant }) => seenByAgents(shownState, combatant));
    return { ...result.value, sighted };
  }, [tools, shownState, actorId, actorHidden, agentsOnly, outlookX, outlookY]);
  const outlookShots = useMemo(() => {
    if (shownState === null || actorId === null || !actorAble || outlookX === null || outlookY === null) {
      return [];
    }
    const result = tools.getTacticalShots(shownState, actorId, {
      x: outlookX,
      y: outlookY,
    });
    return result.ok ? result.value : [];
  }, [tools, shownState, actorId, actorAble, outlookX, outlookY]);
  // CSIM2, Fight, Selected Combatant: a Lean button is disabled where the outlook of the selected Combatant on its
  // own Tile says that the rules allow no Lean out that way. That is the outlook above while the pointer is over no
  // Tile.
  const ownX = !fighting || actor === null ? null : actor.tile.x;
  const ownY = !fighting || actor === null ? null : actor.tile.y;
  const ownOutlook = useMemo(() => {
    if (shownState === null || actorId === null || ownX === null || ownY === null) {
      return null;
    }
    if (ownX === outlookX && ownY === outlookY) {
      return outlook;
    }
    const result = tools.getTacticalOutlook(shownState, actorId, {
      x: ownX,
      y: ownY,
    });
    return result.ok ? result.value : null;
  }, [tools, shownState, actorId, ownX, ownY, outlookX, outlookY, outlook]);
  // CSIM2, Fight, Selected Combatant: the Explosive marked for a Use explosive by pointer, while the selected Combatant
  // carries it.
  const explosiveWith = fighting ? explosiveMarked(tactical, actor, pointerMark.explosive) : null;
  // CSIM2, Fight, Selected Combatant: the Stance marked for the pointer, which a click on a Tile gives the Selection.
  const stanceWith = fighting ? stanceMarked(tactical, actor, pointerMark.stance) : null;
  /** Orders by pointer, Set: whether the Explosive marked is set, so that a click on another Tile gives a Go to. */
  const setting = tactical !== null && explosiveWith !== null && isSet(tactical, explosiveWith);
  // CSIM2, Orders by pointer, Path: the Path to the Tile under the pointer for the marked Step type, while a Go to
  // can be given.
  const path = useMemo(() => {
    // Orders by pointer: while the checkbox is off, no Path is shown for the Tile under the pointer. Use explosive: while an
    // Explosive is marked, a click gives no Go to, so no Path is shown either, but for one that is set.
    if (
      !fighting ||
      (!ordersByPointerOn && !setting) ||
      (explosiveWith !== null && !setting) ||
      stanceWith !== null ||
      actorId === null ||
      !actorAble ||
      hoverX === null ||
      hoverY === null
    ) {
      return null;
    }
    const result = tools.getTacticalPath(tactical, actorId, { x: hoverX, y: hoverY }, stepType);
    return result.ok ? result.value : null;
  }, [
    tools,
    fighting,
    ordersByPointerOn,
    explosiveWith,
    setting,
    tactical,
    actorId,
    actorAble,
    hoverX,
    hoverY,
    stepType,
  ]);
  // CSIM2, Orders by pointer, Blast: while an Explosive is marked, what `getTacticalBlast` returns for the selected
  // Combatant, that Explosive, and the Tile under the pointer, or the Tile the Combatant stands on while the pointer
  // is over none.
  const blastX = explosiveWith === null || actor === null ? null : (hoverX ?? actor.tile.x);
  const blastY = explosiveWith === null || actor === null ? null : (hoverY ?? actor.tile.y);
  const blast = useMemo(() => {
    if (!fighting || explosiveWith === null || actorId === null || blastX === null || blastY === null) {
      return null;
    }
    const tile = { x: blastX, y: blastY };
    // Set: the Blast of an Explosive that is set is shown as though the Combatant stood on the Tile under the
    // pointer; where it cannot stand there, the rules say why it cannot be set there.
    const asked = isSet(tactical, explosiveWith) ? standingOn(tactical, actorId, tile) : tactical;
    const stood = tools.getTacticalBlast(asked, actorId, explosiveWith, tile);
    const result = stood.ok ? stood : tools.getTacticalBlast(tactical, actorId, explosiveWith, tile);
    if (!result.ok) {
      return null;
    }
    const { value } = result;
    const told =
      agentsOnly && value.allowed
        ? { ...value, harmed: value.harmed.filter(({ combatant }) => seenByAgents(tactical, combatant)) }
        : value;
    return {
      readout: blastReadout(tactical, explosiveWith, tile, told),
      preview: blastPreviewOf(tactical, pieces, explosiveWith, told),
    };
  }, [tools, pieces, fighting, agentsOnly, tactical, explosiveWith, actorId, blastX, blastY]);
  // Placement, Drag: the Combatant follows the pointer over each Tile on which the Place input would put it.
  const preview = useMemo(() => {
    const who = tactical?.combatants.find((item) => item.id === dragged);
    if (
      tactical === null ||
      tactical.stage !== 'placement' ||
      who === undefined ||
      hoverX === null ||
      hoverY === null ||
      sameTile(who.tile, { x: hoverX, y: hoverY })
    ) {
      return null;
    }
    const result = tools.applyTacticalInput(tactical, {
      kind: 'place',
      combatant: who.id,
      tile: { x: hoverX, y: hoverY },
      facing: who.facing,
    });
    return result.ok ? result.value : null;
  }, [tools, tactical, dragged, hoverX, hoverY]);

  const drawnState = preview ?? shownState;
  // CSIM2, Combatants on the Map view, Kneeling and Lean, and Aim: what the rules hold of the body of each Combatant
  // of the state drawn: how high it is while Kneeling, its Unsteadiness, and the Aim point of its Aim.
  const bodies = useMemo((): readonly TacticalBody[] => {
    if (!showing || drawnState === null) {
      return NO_BODIES;
    }
    const result = tools.getTacticalBodies(drawnState);
    return result.ok ? result.value : NO_BODIES;
  }, [tools, showing, drawnState]);
  const actorBody = bodies.find((body) => body.combatant === actorId) ?? null;
  // CSIM2, Sight, Firing cone: the shot of the selected Combatant whose cone is drawn, worked out for the planned state,
  // so that a running fight asks for it a few times a second, and only while the cone or the PoV view is on.
  const coneState = (spreadConeOn || povOn) && actorAble ? plannedState : null;
  const coneActor =
    coneState === null || actorId === null
      ? null
      : (coneState.combatants.find((item) => item.id === actorId) ?? null);
  const coneAimsAt = coneActor === null ? null : aimTargetOf(coneActor);
  // From an Aim to its Recover the weapon stays at the hip for a Hip shot and raised for every other.
  const coneCarry = coneActor?.carry ?? null;
  // Aiming: the Combatant it aims at, the Aim point of that Aim, and the Firing cone that a Fire would give a shot in this
  // Tick, from `getTacticalBodies`, with the Hit chance of that Firing cone at that Aim point.
  const aimingCone = useMemo((): SpreadConeShot | null => {
    if (coneState === null || actorId === null || coneAimsAt === null) {
      return null;
    }
    const held = tools.getTacticalBodies(coneState);
    const body = held.ok ? held.value.find((item) => item.combatant === actorId) : undefined;
    if (body === undefined || body.aimPoint === null || body.spread === null) {
      return null;
    }
    const picture = tools.getShotPicture(
      coneState,
      actorId,
      coneAimsAt,
      [Math.min(body.spread, SHOT_PICTURE_SPREAD_MOST)],
      body.aimPoint,
      coneCarry === 'atHip',
    );
    const ends = picture.ok ? picture.value.ends[0] : undefined;
    return ends === undefined
      ? null
      : {
          combatant: actorId,
          fromHip: coneCarry === 'atHip',
          aimPoint: body.aimPoint,
          spread: body.spread,
          hitChance: ends.hitChance,
        };
  }, [tools, coneState, actorId, coneAimsAt, coneCarry]);
  // Not aiming: the shots it would have from its own Tile, from `getTacticalShots`.
  const coneShots = useMemo(() => {
    if (coneState === null || coneActor === null || coneAimsAt !== null) {
      return null;
    }
    const result = tools.getTacticalShots(coneState, coneActor.id, coneActor.tile);
    return result.ok ? result.value : null;
  }, [tools, coneState, coneActor, coneAimsAt]);
  const coneHovered =
    coneState === null || hovered === null
      ? null
      : (coneState.combatants.find((item) => item.id === hovered.id) ?? null);
  const coneTarget =
    coneState === null || coneActor === null || coneShots === null
      ? null
      : spreadConeTarget(coneState, coneActor, coneHovered, coneShots);
  const coneShotType = shotTypeInForce(coneActor, shotType);
  // Where it has no Line of fire to that Combatant, it has no shot at it, and no cone is drawn.
  const coneFire =
    coneShots?.find((shot) => shot.target === coneTarget && shot.shotType === coneShotType)?.fires[0] ?? null;
  const notAimingCone = useMemo((): SpreadConeShot | null => {
    if (coneState === null || actorId === null || coneTarget === null || coneFire === null) {
      return null;
    }
    // The Aim point of a shot of that Shot type with the Firing cone of that Fire.
    const fromHip = isFromHip(coneShotType);
    const picture = tools.getShotPicture(
      coneState,
      actorId,
      coneTarget,
      [Math.min(coneFire.spread, SHOT_PICTURE_SPREAD_MOST)],
      null,
      fromHip,
    );
    const ends = picture.ok ? picture.value.ends[0] : undefined;
    return ends === undefined
      ? null
      : {
          combatant: actorId,
          fromHip,
          aimPoint: ends.aimPoint,
          spread: coneFire.spread,
          hitChance: coneFire.hitChance,
        };
  }, [tools, coneState, actorId, coneTarget, coneFire, coneShotType]);
  // Aiming: the Aim point and the Firing cone follow every state drawn, so that the cone narrows as the Aim does, and the Hit
  // chance the planned state.
  const cone =
    coneAimsAt === null
      ? notAimingCone
      : aimingCone === null || actorBody === null || actorBody.aimPoint === null || actorBody.spread === null
        ? null
        : { ...aimingCone, aimPoint: actorBody.aimPoint, spread: actorBody.spread };
  // Sight: each Tile in sight is shaded, whatever else the Map view shows.
  const shadeKept = useRef<readonly ShadedTile[]>([]);
  shadeKept.current = keptShade(shadeKept.current, sightShade(sightTiles, sightOne !== null));
  const readings: ViewReadings = !reading
    ? NO_READINGS
    : {
        tints: NO_READINGS.tints,
        shade: shadeKept.current,
        sightLines,
        // In a Turn-based Tactical combat: the part of the Path that the Time left of the Combatant suffices for.
        path: path === null || path.within === 0 ? null : path.tiles.slice(0, path.within),
        // Only the Tile under the pointer has its sides marked. While the pointer is over none, the readout goes on
        // about the Tile of the selected Combatant, but on the Map view bars there would seem to mean something.
        outlook: outlook === null || hover === null ? null : { tile: hover, sides: outlook.sides },
        taskSymbols: taskSymbolsOn,
        healthBars: healthBarsOn,
        strain: strainBarsOn ? strain : null,
        names: namesOn,
        exposures,
        outlines: outlinesOn,
        goToMarks: goToMarksOn,
        goToPaths,
        blast: blast?.preview ?? null,
        cone,
      };
  // CSIM2, Log lines: the Tactical log of one Tactical combat only grows, so as it does only its new entries are read,
  // and the lines of the entries it had are kept.
  const logKept = useRef<{
    number: number;
    log: readonly TacticalLogEntry[];
    lines: readonly LogLine[];
  } | null>(null);
  // CSIM2, Mission screen: while the Player sees only what the Agents' side knows, the lines that this side may read.
  const knownKept = useRef<{ readonly number: number; readonly known: KnownLog } | null>(null);
  if (fight === null || tactical === null || !agentsOnly) {
    knownKept.current = null;
  } else {
    const kept = knownKept.current?.number === fight.number ? knownKept.current.known : null;
    knownKept.current = { number: fight.number, known: knownLogLines(tactical, pieces, 'agents', kept) };
  }
  if (fight === null || tactical === null || agentsOnly) {
    logKept.current = null;
  } else if (
    logKept.current?.number !== fight.number ||
    logKept.current.lines.length !== tactical.log.length
  ) {
    logKept.current = {
      number: fight.number,
      log: tactical.log,
      lines: logLines(tactical, pieces, logKept.current?.number === fight.number ? logKept.current : null),
    };
  }
  const linesRead = knownKept.current?.known.lines ?? logKept.current?.lines ?? NO_LINES;
  // CSIM2, Log lines: the pressed line, and the Combatants it names, which the Map view marks.
  const pressed = fight !== null && pressedLine?.number === fight.number ? pressedLine.index : null;
  const markedCombatants =
    (pressed === null ? undefined : linesRead.find(({ index }) => index === pressed))?.combatants ??
    NO_COMBATANTS;
  // CSIM2, Combatants on the Map view, Step: the legs of a figure follow the ground it has covered since it stood,
  // which is kept from each state drawn to the next, for one Tactical combat.
  const coveredKept = useRef<{ number: number; covered: GroundCovered } | null>(null);
  if (!showing || drawnState === null || fight === null) {
    coveredKept.current = null;
  } else {
    const kept = coveredKept.current?.number === fight.number ? coveredKept.current.covered : null;
    coveredKept.current = {
      number: fight.number,
      covered: groundCovered(kept, drawnState),
    };
  }
  const drawnPlain =
    !showing || drawnState === null || fight === null
      ? null
      : combatViewAt({
          state: inView(drawnState),
          pieces,
          time: drawnState.time + fight.extra,
          selection,
          shotOf,
          readings,
          aimLines: aimLinesOn,
          knowledge,
          contacts: contactsOn && reading,
          hovered: hovered?.id ?? null,
          marked: markedCombatants,
          covered: coveredKept.current?.covered ?? null,
          bodies,
          blasts: blastsOf(fight.number, drawnState),
          scorched: scorchedKept.current?.number === fight.number ? scorchedKept.current.tiles : [],
        });
  // CSIM2, Plans and Jobs: what the Tactical AI has the sides do, in the fight and at the end.
  const drawnCombat =
    drawnPlain === null || !reading || drawnState === null || fight === null
      ? drawnPlain
      : {
          ...drawnPlain,
          commands: commandMarksOf({
            state: drawnState,
            time: drawnState.time + fight.extra,
            knowledge,
            fireTeams: fireTeamsOn,
            tactician: tacticianMarksOn,
            jobs: jobsOn,
          }),
        };
  // CSIM2, PoV view: the fight as the side of the selected Combatant knows it, seen over the weapon of that Combatant.
  const povText = !reading || !povOn ? null : povMessage(shownState, actor, knowledge);
  const pov =
    !reading || !povOn || povText !== null || actor === null || fight === null
      ? null
      : povOf(
          combatViewAt({
            state: shownState,
            pieces,
            time: shownState.time + fight.extra,
            selection: NO_SELECTION,
            shotOf,
            readings: NO_READINGS,
            aimLines: false,
            knowledge: actor.side,
            covered: coveredKept.current?.covered ?? null,
            bodies,
            blasts: blastsOf(fight.number, shownState),
            scorched: scorchedKept.current?.number === fight.number ? scorchedKept.current.tiles : [],
          }),
          actor.id,
          actorBody,
        );
  // CSIM2, Layout, Voxels: the bodies as the rules hold them, on the Map view those of the Combatants it draws on their
  // own Tiles, and on the PoV view those it draws, without the selected Combatant, over whose weapon it sees.
  const outlinedCombatants = drawnState?.combatants ?? null;
  const bodyOutlines = useBodyOutlines(
    tools,
    voxelsShown
      ? (outlinedCombatants ?? [])
          .filter(ableToFight)
          .map((combatant) => outlinedBody(combatant, bodies, shotOf))
      : null,
  );
  const mapOutlines = useOutlineBoxes(
    bodyOutlines,
    drawnPlain === null || outlinedCombatants === null ? [] : outlinedIn(drawnPlain, outlinedCombatants),
  );
  const povOutlines = useOutlineBoxes(
    bodyOutlines,
    pov === null || outlinedCombatants === null ? [] : outlinedIn(pov.combat, outlinedCombatants),
  );
  // CSIM2, PoV view, Line of fire: of the Combatants whose figures it draws, which Voxels the selected one can hit.
  const voxelsOfFire = useVoxelsOfFire(
    runner,
    pov === null || !options.voxelsOfFireOn || shownState === null || fight === null
      ? null
      : { fight: fight.number, combatant: pov.combatant, state: shownState },
    ({ milliseconds, probes }) => {
      inWorker(milliseconds, probes);
    },
  );
  const povSide = pov === null ? null : (actor?.side ?? null);
  const povFigures = JSON.stringify(pov?.combat.figures.map(({ id, side }) => [id, side]) ?? []);
  const fireVoxels = useMemo(() => {
    if (voxelsOfFire === null || povSide === null) {
      return null;
    }
    const sides = new Map(JSON.parse(povFigures) as [string, Side][]);
    return fireVoxelBoxes(voxelsOfFire, povSide, (id) => sides.get(id) ?? null);
  }, [voxelsOfFire, povSide, povFigures]);
  // CSIM2, Combat panel: a Tactical combat is shown on its own ground, on which an Open Door is a Piece of the kind
  // its Door opens as and a Piece stands only where its Voxel columns do. The ground is built again only when another
  // Door is open or another Voxel column is broken: the Doors of one Tactical combat open, and its Voxel columns break,
  // in one order.
  const groundKept = useRef<{
    number: number;
    doors: number;
    columns: number;
    map: MapShown;
  } | null>(null);
  if (!showing || fight === null) {
    groundKept.current = null;
  } else {
    const columns = brokenColumnCount(shownState);
    if (
      groundKept.current?.number !== fight.number ||
      groundKept.current.doors !== shownState.openDoors.length ||
      groundKept.current.columns !== columns
    ) {
      const kept = groundKept.current?.number === fight.number ? groundKept.current.map : null;
      groundKept.current = {
        number: fight.number,
        doors: shownState.openDoors.length,
        columns,
        map: shownMapOf(shownState, pieces, kept),
      };
    }
  }
  /** What the Map view shows of the Combat map: the ground of the Tactical combat shown, or the Combat map selected. */
  const shownMap = groundKept.current?.map ?? mapPlain;

  const drop = () => {
    if (fightNow.current !== null && !onMission) {
      // CSIM2, Setup: when a Tactical combat is dropped, a Seed field that holds a whole number holds the next one.
      setSeed(seedAfter);
    }
    showFight(null);
    newCourse([]);
    setRun(false);
    setSelection(NO_SELECTION);
    setHover(null);
    setDragged(null);
    setRejection(null);
    setPointerMark(NO_POINTER_MARK);
  };
  /**
   * Makes another Selection; the message of a rejection goes with another selected Combatant, and so does what is
   * marked for the pointer.
   */
  const choose = (next: Selection) => {
    if (next.selected !== selected) {
      setRejection(null);
      setPointerMark(NO_POINTER_MARK);
    }
    setSelection(next);
  };
  /** TSIM, Tactician: pressing a Fire team selects its Combatants. */
  const selectTeam = (ids: readonly string[]) => {
    const first = ids[0];
    if (first !== undefined) {
      choose({ selected: first, combatants: ids });
    }
  };
  /** Makes the Selection one Combatant alone, or empties it. */
  const select = (id: string | null) => {
    if (id !== selected || selection.combatants.length > 1) {
      choose(selectionOf(id));
    }
  };
  /**
   * Orders by pointer, Select: a click with the Shift key held on the figure or the row of a Combatant adds it to the
   * Selection or takes it out, in the fight; elsewhere it selects as a click does.
   */
  const selectWith = (id: string, shift: boolean) => {
    const now = fightNow.current?.combat ?? null;
    if (shift && now !== null && now.stage === 'fight') {
      choose(shiftSelected(now, selection, id));
    } else {
      select(id);
    }
  };
  /** CSIM2, Mission screen: whether a Tactical input is taken: the Player leads nobody but the Agents' side. */
  const isTaken = (input: TacticalInput): boolean => plays === null || isInputOfSide(input, 'agents');
  /**
   * Makes a Tactical input; one the rules do not allow changes nothing. With `telling`, the message of the rejection
   * then stands among the readouts.
   */
  const act = (input: TacticalInput, telling = false): boolean => {
    const now = fightNow.current;
    if (now === null || isOver(now.combat) || now.replay !== null || !isTaken(input)) {
      return false;
    }
    setRejection(null);
    const result = tools.applyTacticalInput(now.combat, input);
    if (result.ok) {
      dropWaitingUseExplosive([input]);
      showFight({ ...now, combat: result.value });
      runToShow([input], result.value);
    } else if (telling) {
      setRejection(result.error.message);
    }
    return result.ok;
  };
  /**
   * Orders by pointer: makes Tactical inputs one after the other, each on the state the one before left. One the
   * rules reject changes nothing for its Combatant, and its message stands among the readouts.
   */
  const actAll = (given: readonly TacticalInput[]): boolean => {
    const inputs = given.filter(isTaken);
    const now = fightNow.current;
    if (now === null || isOver(now.combat) || now.replay !== null || inputs.length === 0) {
      return false;
    }
    let combat = now.combat;
    let message: string | null = null;
    let made = false;
    for (const input of inputs) {
      const result = tools.applyTacticalInput(combat, input);
      if (result.ok) {
        combat = result.value;
        made = true;
      } else {
        message = result.error.message;
      }
    }
    setRejection(message);
    if (made) {
      dropWaitingUseExplosive(inputs);
      showFight({ ...now, combat });
      runToShow(inputs, combat);
    }
    return made;
  };
  /**
   * CSIM2, Orders by pointer: in a Turn-based Tactical combat the rules carry a Tactical order out at once, so a paused
   * one runs on to show it; the Phase then waits for the next.
   */
  const runToShow = (inputs: readonly TacticalInput[], { turn, stage }: TacticalCombatState) => {
    if (
      turn !== null &&
      stage === 'fight' &&
      inputs.some((input) => input.kind === 'endPhase' || (input.kind === 'order' && input.order !== null))
    ) {
      setRun(true);
    }
  };
  /** Orders by pointer, Set: another Order input for the Combatant drops the Use explosive it waits to give. */
  const dropWaitingUseExplosive = (inputs: readonly TacticalInput[]) => {
    setWaitingUseExplosive((was) =>
      was !== null && inputs.some((input) => dropsWaitingUseExplosive(was.useExplosive, input)) ? null : was,
    );
  };
  // Orders by pointer, Set: the screen makes the Order input of the waiting Use explosive once the Combatant stands on its
  // Tile, in whichever state of the fight shows that first, also one the Web Worker worked out; it is then a
  // Tactical input of the Tactical log as any other.
  useEffect(() => {
    if (waitingUseExplosive === null || tactical === null) {
      return;
    }
    if (fightNow.current?.number !== waitingUseExplosive.number) {
      setWaitingUseExplosive(null);
      return;
    }
    const next = waitingUseExplosiveNow(tactical, waitingUseExplosive.useExplosive);
    if (next.input !== null) {
      act(next.input, true);
    } else if (next.waiting === null) {
      setWaitingUseExplosive(null);
    }
  }, [tactical, waitingUseExplosive]);
  /** MAPED: closes the Map editor, so that the Combat panel shows. A Paste under way ends; the Region stays marked. */
  const closeEditor = () => {
    setEditing(false);
    stroke.current = null;
    marking.current = null;
    setPasting(false);
    scene.current?.setHighlight(null);
  };
  /** TSIM, Tactics panel, Setup: selects a Drill; the Plain view checkbox opens at what the Drill says. */
  const selectDrill = (id: string) => {
    const isCutOut = cutOut !== null && id === cutOut.id;
    setCutOutChosen(isCutOut);
    const next = isCutOut ? cutOut : drillOf(id);
    optionsNow.current = { ...optionsNow.current, plainViewOn: next.plainView === true };
    setTacticsOptions(isCutOut ? {} : { drill: id });
    setSetupMessage(null);
  };
  /**
   * TSIM, Tactics panel, Setup, Place: starts the Tactical combat of the Drill with a Decision trace and with the
   * Tactics values, places each Combatant on its Tile with its Facing, and shows Placement.
   */
  const placeDrill = () => {
    const filled = setupNow();
    if (map === null || filled === null || valuesBase === null) {
      return;
    }
    const used = fightNow.current === null ? seed : seedAfter(seed);
    const result = tools.startTacticalCombat(
      drillSetup(filled, drill, map, {
        seed: used,
        plainView: optionsNow.current.plainViewOn,
        mode: optionsNow.current.combatMode,
        values: tacticsValuesOf(valuesBase, valueEdits),
      }),
    );
    if (!result.ok) {
      setSetupMessage(result.error.message);
      return;
    }
    let state = result.value;
    for (const input of drillPlaceInputs(drill, state)) {
      const next = tools.applyTacticalInput(state, input);
      if (next.ok) {
        state = next.value;
      }
    }
    setSetupMessage(null);
    drop();
    fights.current += 1;
    showFight({ number: fights.current, combat: state, replay: null, extra: 0 });
  };
  /**
   * CSIM2, Run controls, Restart with new seed, and TSIM, Tactics panel, Restart combat: the Tactical combat `first`,
   * which stands as it did right after Begin, started again with `used` as its seed: the same Combat map, Combatants, and
   * Tiles, the same Tactical inputs of Begin, and none since. On the Tactics simulator it has the Tactics values in
   * force. Null where the rules refuse it.
   */
  const startedAgain = (first: TacticalCombatState, used: string): TacticalCombatState | null => {
    const filled = setupNow();
    if (filled === null || valuesBase === null || shownTeams === null) {
      return null;
    }
    const fight = { seed: used, plainView: first.plainView, mode: first.mode };
    const again = recorded.again();
    const started = tools.startTacticalCombat(
      again !== null
        ? { ...again.setup, seed: used }
        : tacticsOn
          ? drillSetup(filled, drill, first.map, {
              ...fight,
              values: tacticsValuesOf(valuesBase, valueEdits),
            })
          : tacticalSetupOf(filled, first.map, shownTeams, fight),
    );
    if (!started.ok) {
      setRejection(started.error.message);
      return null;
    }
    let state = started.value;
    const apply = (inputs: readonly TacticalInput[]): void => {
      for (const input of inputs) {
        const next = tools.applyTacticalInput(state, input);
        if (next.ok) {
          state = next.value;
        }
      }
    };
    apply([...placeInputs(placesOf(first), state), { kind: 'begin' }]);
    if (again !== null) {
      apply(again.atBegin);
    } else if (tacticsOn) {
      apply(drillBeginInputs(drill, state));
    }
    return state.stage === 'fight' ? state : null;
  };
  /** CSIM2, Setup, Place: starts a Tactical combat of the rows on the Combat map shown, and shows Placement. */
  const place = () => {
    if (tacticsOn) {
      placeDrill();
      return;
    }
    const filled = setupNow();
    if (map === null || filled === null || shownTeams === null) {
      return;
    }
    // A Tactical combat under way is dropped for this one, so this one has the seed that the Seed field then holds.
    const used = fightNow.current === null ? seed : seedAfter(seed);
    // TREC, Coming back to a fight: Randomize places the Combatants of the Tactical recording anew.
    const again = recorded.again();
    const result = tools.startTacticalCombat(
      again !== null
        ? { ...again.setup, seed: used }
        : tacticalSetupOf(filled, map, shownTeams, {
            seed: used,
            plainView: optionsNow.current.plainViewOn,
            mode: optionsNow.current.combatMode,
          }),
    );
    if (!result.ok) {
      setSetupMessage(result.error.message);
      return;
    }
    setSetupMessage(null);
    drop();
    fights.current += 1;
    recorded.keepAgain(again, fights.current);
    showFight({
      number: fights.current,
      combat: result.value,
      replay: null,
      extra: 0,
    });
  };
  /** MAPED, Opening the Map editor: opens or closes it. Opening it closes the Piece catalogue. */
  const toggleEditor = () => {
    setCataloguing(false);
    stroke.current = null;
    marking.current = null;
    setPasting(false);
    setEditing((on) => !on);
  };
  /** PCAT, Opening the Piece catalogue: opens or closes it. Opening it closes the Map editor. */
  const toggleCatalogue = () => {
    closeEditor();
    setHover(null);
    setCataloguing((on) => !on);
  };
  /** MAPED, Try it: closes the Map editor and starts a Tactical combat on the Combat map shown, as Place does. */
  const tryIt = () => {
    closeEditor();
    place();
  };
  /** Placement, Rotate left and Rotate right: the Place input where the Combatant stands, with the Facing to that side. */
  const rotate = (side: RotateSide) => {
    if (tactical !== null && tactical.stage === 'placement' && actor !== null) {
      act({
        kind: 'place',
        combatant: actor.id,
        tile: actor.tile,
        facing: facingToThe(side, actor.facing),
      });
    }
  };
  /** Placement, Begin: makes the Begin input and shows the fight, which opens paused at the time 0. */
  const begin = () => {
    if (act({ kind: 'begin' }) && fightNow.current !== null) {
      // TSIM, Tactics panel, Placement: Begin also makes each Set Stance input of the Drill, and the Set Tactical AI
      // input for a side the Tactical AI does not play. TREC, Coming back to a fight: so were those of the Tactical
      // recording.
      const again = recorded.again();
      if (again !== null) {
        actAll(again.atBegin);
      } else if (tacticsOn) {
        actAll(drillBeginInputs(drill, fightNow.current.combat));
      }
      newCourse([fightNow.current.combat]);
    }
  };
  /**
   * TREC, Coming back to a fight: the time asked for of a Tactical recording that is not played out that far yet, which
   * shows once it is; null else.
   */
  const ahead = useRef<number | null>(null);
  /**
   * What a Tactical combat that has come to `combat` holds as its replay where `shown` shows: none at its latest moment.
   * TREC, Coming back to a fight: while it is still played out, that is not its end, so there the replay waits for more.
   */
  const replayIn = (combat: TacticalCombatState, shown: TacticalCombatState): TacticalCombatState | null =>
    shown.time >= combat.time && !recorded.isPlayedOn() ? null : shown;
  /** CSIM2, End and replay, Replay: shows the Tactical combat as it stood at a time, in hundredths of a Time Unit. */
  const seek = (time: number) => {
    const now = fightNow.current;
    if (now === null || now.combat.stage === 'placement') {
      return;
    }
    ahead.current = time > now.combat.time && recorded.isPlayedOn() ? time : null;
    const shown = (replay: TacticalCombatState) => {
      showFight({
        ...now,
        replay: replayIn(now.combat, replay),
        extra: 0,
      });
    };
    const { target, state } = replayStart(now.combat, [...keyframes.current, now.replay], time);
    if (state === null || state.time === target || runner.current === null) {
      const replay = replayedState(tools, now.combat, [...keyframes.current, now.replay], time);
      if (replay !== null) {
        shown(replay);
      }
      return;
    }
    // The Worker takes the replay there; while it does, the slider may move on, and the place it is at last wins.
    sought.current = time;
    if (asked.current !== null) {
      return;
    }
    const ask: Ask = {
      kind: 'seek',
      fight: now.number,
      from: now.combat,
      leftover: 0,
      before: 0,
      time: target,
    };
    asked.current = ask;
    void runner.current.playOn(state, now.combat.inputs, target, course.current).then((result) => {
      if (asked.current !== ask) {
        return;
      }
      asked.current = null;
      const wanted = sought.current;
      sought.current = null;
      const later = fightNow.current;
      // A Tactical recording that is played out further meanwhile is still the same Tactical combat.
      if (
        later === null ||
        later.number !== ask.fight ||
        (later.combat !== ask.from && !recorded.isWatched())
      ) {
        return;
      }
      if (result.ok) {
        inWorker(result.value.milliseconds, result.value.probes);
        showFight({
          ...later,
          replay: replayIn(later.combat, result.value.state),
          extra: 0,
        });
      }
      // The same time asked for again leads further once a Tactical recording is played out further.
      if (wanted !== null && replayStart(later.combat, [], wanted).target !== ask.time) {
        seek(wanted);
      }
    });
  };
  /** The slider is moved by hand, which stops the replay where it is put. */
  const seekByHand = (time: number) => {
    setRun(false);
    seek(time);
  };
  /**
   * CSIM2, Fight, Run controls, Play: runs the Tactical combat or pauses it; at the end, and while an earlier moment
   * shows, plays the replay.
   */
  const togglePlay = () => {
    const now = fightNow.current;
    if (now === null || now.combat.stage === 'placement' || unwatchable !== null) {
      return;
    }
    if (running) {
      setRun(false);
      return;
    }
    // Whoever presses Play watches on from here.
    ahead.current = null;
    // End and replay: the replay opens at the end, from where Play starts it over.
    if (isOver(now.combat) && now.replay === null) {
      seek(0);
    }
    setRun(true);
  };
  /**
   * CSIM2, Layout, Run controls, Restart combat and Restart with new seed: shows the Tactical combat again as it stood
   * right after Begin, paused at the time 0, with the seed it had or with another, which the Seed field then holds.
   * Every Tactical input made since Begin is lost. TSUITE, The fight that is watched: a fight of the suite plays at once,
   * as each does that is chosen there, since nobody has an order to give it first.
   */
  const restart = (reseeded: boolean) => {
    if (testsOn || recorded.isWatched()) {
      if (reseeded) {
        watchFight({ ...suiteFight, seed: newSeed(Math.random(), suiteFight.seed) }, null);
      } else {
        seek(0);
        setRun(true);
      }
      return;
    }
    const now = fightNow.current;
    const begun = keyframes.current[0];
    if (now === null || begun === undefined) {
      return;
    }
    const used = reseeded ? newSeed(Math.random(), begun.seed) : begun.seed;
    const again = reseeded || tacticsOn ? startedAgain(begun, used) : begun;
    if (reseeded && again === null) {
      return;
    }
    const first = again ?? begun;
    if (reseeded) {
      setSeed(used);
    }
    setRun(false);
    setRejection(null);
    setHover(null);
    setPointerMark(NO_POINTER_MARK);
    newCourse([first]);
    // Blasts on the Map view: the rubble, the scorch, and the Blasts of the course that is lost go with it.
    forgetBlasts();
    showFight({ number: now.number, combat: first, replay: null, extra: 0 });
  };
  /** CSIM2, Fight, Run controls: lets some Ticks pass in a paused Tactical combat whose latest moment shows. */
  const goOnBy = (ticks: number) => {
    const now = fightNow.current;
    if (now === null || now.combat.stage !== 'fight' || now.replay !== null) {
      return;
    }
    if (runner.current === null || asked.current !== null) {
      return;
    }
    const ask: Ask = { kind: 'step', fight: now.number, from: now.combat, leftover: 0, before: 0, time: 0 };
    asked.current = ask;
    void runner.current.advance(now.combat, ticks, course.current).then((result) => {
      const later = accepted(ask, result);
      if (later !== null && result.ok) {
        keyframes.current = withKeyframe(keyframes.current, result.value.state);
        showFight({ ...later, combat: result.value.state, replay: null, extra: 0 });
      }
      // End and replay: the slider was moved while the Worker was awaited.
      const wanted = sought.current;
      sought.current = null;
      if (wanted !== null) {
        seek(wanted);
      }
    });
  };
  /** Whether the Worker finishes something at once, which it may take a moment for in a great fight. */
  const [finishing, setFinishing] = useState(false);
  /**
   * CSIM2, End and replay: finishes at once the Phase under way, or what a Combatant does next, and pauses there: from
   * the latest moment of the fight by letting it go on, and in a replay up to that moment.
   */
  const finish = (what: FinishWhat): boolean => {
    const now = fightNow.current;
    if (now === null || shownOf(now).turn === null) {
      return false;
    }
    const from = shownOf(now);
    const reason =
      what.kind === 'phase'
        ? finishDisabledReason(now.combat, from, isOver(now.combat))
        : finishActionDisabledReason(
            now.combat,
            from,
            from.combatants.find(({ id }) => id === what.combatant) ?? null,
            isOver(now.combat),
          );
    if (reason !== null) {
      return false;
    }
    if (what.kind === 'phase' && now.replay !== null) {
      seekByHand(phaseOn(now.combat, from.time));
      return true;
    }
    setRun(false);
    if (runner.current === null || asked.current !== null) {
      return false;
    }
    const ask: Ask = { kind: 'step', fight: now.number, from, leftover: 0, before: 0, time: 0 };
    asked.current = ask;
    setFinishing(true);
    const latest = now.replay === null ? null : now.combat.time;
    void runner.current.finish(from, now.combat.inputs, latest, what, course.current).then((result) => {
      setFinishing(false);
      const later = accepted(ask, result);
      if (later !== null && result.ok) {
        const { state } = result.value;
        if (later.replay === null) {
          keyframes.current = withKeyframe(keyframes.current, state);
          showFight({ ...later, combat: state, extra: 0 });
        } else {
          showFight({ ...later, replay: replayIn(later.combat, state), extra: 0 });
        }
      }
      // End and replay: the slider was moved while the Worker was awaited.
      const wanted = sought.current;
      sought.current = null;
      if (wanted !== null) {
        seek(wanted);
      }
    });
    return true;
  };
  /** CSIM2, End and replay: goes back to the start of the Phase that shows, or, there, to that of the one before it. */
  const backPhase = (): boolean => {
    const now = fightNow.current;
    if (now === null) {
      return false;
    }
    const start = phaseBack(now.combat, sought.current ?? shownOf(now).time);
    if (start === null) {
      return false;
    }
    seekByHand(start);
    return true;
  };
  /**
   * CSIM2, Run controls: takes a step, which first pauses what runs. The answer is whether the step does anything where
   * the replay stands; with `replayOnly`, one that would let the fight itself go on does nothing.
   */
  const takeStep = (step: ReplayStep, replayOnly = false): boolean => {
    const now = fightNow.current;
    if (now === null || now.combat.stage === 'placement') {
      return false;
    }
    const at = sought.current ?? shownOf(now).time;
    const offer = stepOffer(step, at, now.combat.time, isOver(now.combat), isWaiting(now.combat));
    if (offer.kind === 'none' || (offer.kind === 'goOn' && replayOnly)) {
      return false;
    }
    if (offer.kind === 'move') {
      seekByHand(offer.time);
    } else {
      setRun(false);
      goOnBy(offer.ticks);
    }
    return true;
  };
  /**
   * CSIM2, Fight: the Tactical combat as it stands when the Worker answers `ask`, where nothing changed it meanwhile and
   * the answer is to be shown; else null. The answer is no longer awaited either way.
   */
  const accepted = (ask: Ask, result: Result<Worked>): Fight | null => {
    if (asked.current !== ask) {
      return null;
    }
    asked.current = null;
    const now = fightNow.current;
    if (now === null || now.number !== ask.fight || shownOf(now) !== ask.from) {
      return null;
    }
    if (!result.ok) {
      setRun(false);
      return null;
    }
    inWorker(result.value.milliseconds, result.value.probes);
    return now;
  };
  /**
   * The Map view moves on to `next` from the time `before`: SOUNDS, Tactical combat Sounds: the shots, the Blows, and
   * the Explosives in between are heard, and at the end the Map view stops once it has played on.
   */
  const moveOn = (next: Fight, before: number) => {
    const shown = shownOf(next);
    const heardFrom = before / TIME_UNIT;
    const heardTo = (shown.time + next.extra) / TIME_UNIT;
    playShotSounds(heardShotsFrom(shown, before, shotOf), heardFrom, heardTo);
    playBlowSounds(shown, heardFrom, heardTo);
    // SOUNDS, Tactical combat Sounds: an Explosive is heard as it is seen, by what the Map view draws of it.
    playBlastSounds(blastsOf(next.number, shown), heardFrom, heardTo);
    showFight(next);
    if (shown.stage === 'ended' && next.extra >= PLAY_ON_TIME) {
      setRun(false);
      goOnToNext();
    }
  };
  /**
   * CSIM2, Fight: lets the time of a frame pass: in the fight the Tactical combat goes on by the Ticks that fit in it,
   * and at the end, and while an earlier moment shows, the slider of the replay does. SOUNDS, Tactical combat Sounds: the shots, the Blows, and the
   * Explosives are heard as the time moves on, which it does only here, so that none is while it is paused or the
   * slider is moved by hand.
   */
  const pass = useRef<(milliseconds: number) => void>(() => undefined);
  pass.current = (milliseconds) => {
    if (!runs.current) {
      return;
    }
    const now = fightNow.current;
    if (now === null || now.combat.stage === 'placement') {
      setRun(false);
      return;
    }
    if (asked.current !== null) {
      // CSIM2, Fight: the Worker has not answered yet, so the Tactical combat waits for it; where the Worker cannot
      // keep pace with the Speed, the fight runs slower. At most a frame of the longest is made up once it answers.
      waited.current = Math.min(LONGEST_FRAME_MILLISECONDS, waited.current + milliseconds);
      return;
    }
    const passed = Math.min(LONGEST_FRAME_MILLISECONDS, milliseconds + waited.current);
    waited.current = 0;
    if (now.replay === null && isWaiting(now.combat)) {
      // CSIM2, Run controls, End Phase: a Phase that no Tactical AI plays waits for Tactical orders.
      return;
    }
    const from = shownOf(now);
    if (from.time >= now.combat.time && recorded.isPlayedOn()) {
      // TREC, Coming back to a fight: the replay has come as far as the fight is played out, and waits for more of it.
      return;
    }
    const before = from.time + now.extra;
    const over = ticksOver(now.extra, passed, speed);
    const worker = runner.current;
    if (!isOver(now.combat) && now.replay === null) {
      if (over.ticks === 0 || worker === null) {
        moveOn({ ...now, extra: over.ticks === 0 ? over.leftover : now.extra }, before);
        return;
      }
      const ask: Ask = { kind: 'run', fight: now.number, from, leftover: over.leftover, before, time: 0 };
      asked.current = ask;
      void worker
        .advance(now.combat, Math.min(over.ticks, ADVANCE_MAX_TICKS), course.current)
        .then((result) => {
          const later = accepted(ask, result);
          if (later === null || !result.ok) {
            return;
          }
          const combat = result.value.state;
          keyframes.current = withKeyframe(keyframes.current, combat);
          // End and replay: the end does not cut the fight off; the Map view plays on from it.
          moveOn(
            { ...later, combat, replay: null, extra: combat.stage === 'ended' ? 0 : ask.leftover },
            ask.before,
          );
        });
      return;
    }
    if (now.replay === null) {
      // End and replay: at the end, the Map view plays on for 10 Time Units, and then stops.
      moveOn({ ...now, extra: Math.min(PLAY_ON_TIME, over.ticks * TICK + over.leftover) }, before);
      return;
    }
    const target = Math.min(now.combat.time, from.time + over.ticks * TICK);
    // What of the frame is left once the end is reached counts toward the time the Map view plays on.
    const past = Math.max(0, from.time + over.ticks * TICK + over.leftover - now.combat.time);
    const replayed = (replay: TacticalCombatState, at: Fight) => {
      const atEnd = replayIn(at.combat, replay) === null;
      // End and replay: the replay of a fight that has not ended stops at its latest moment, where it can be steered
      // again, and only Play or a step lets it go on from there.
      const toSteer = atEnd && at.combat.stage === 'fight';
      moveOn(
        {
          ...at,
          replay: atEnd ? null : replay,
          extra: toSteer ? 0 : atEnd ? Math.min(PLAY_ON_TIME, past) : over.leftover,
        },
        before,
      );
      if (toSteer) {
        setRun(false);
        goOnToNext();
      }
    };
    const start = replayStart(now.combat, [...keyframes.current, from], target);
    if (over.ticks === 0 || start.state === null || worker === null) {
      const replay =
        over.ticks === 0 ? from : replayedState(tools, now.combat, [...keyframes.current, from], target);
      if (replay === null) {
        setRun(false);
        return;
      }
      replayed(replay, now);
      return;
    }
    const ask: Ask = {
      kind: 'replay',
      fight: now.number,
      from,
      leftover: over.leftover,
      before,
      time: target,
    };
    asked.current = ask;
    void worker.playOn(start.state, now.combat.inputs, target, course.current).then((result) => {
      const later = accepted(ask, result);
      if (later !== null && result.ok) {
        replayed(result.value.state, later);
      }
    });
  };
  useEffect(() => {
    if (!running) {
      return undefined;
    }
    let last = performance.now();
    restartFrame();
    let frame = requestAnimationFrame(function onFrame(now) {
      // PERF, Profiling a Tactical combat, In the browser: the frame that ends here is the one since the last step.
      endFrame();
      pass.current(Math.min(LONGEST_FRAME_MILLISECONDS, Math.max(0, now - last)));
      last = now;
      frame = requestAnimationFrame(onFrame);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [running]);
  // SOUNDS, Tactical combat Sounds: the first Fire after a silence is heard at the Fire.
  useEffect(() => {
    if (!running) {
      return undefined;
    }
    keepSoundOutputOpen(true);
    return () => {
      keepSoundOutputOpen(false);
    };
  }, [running]);

  /** CSIM2, Run controls, End Phase: ends the Phase of a side that no Tactical AI plays. */
  const endPhase = () => {
    act({ kind: 'endPhase' }, true);
  };

  /** TSUITE: the number of the fight that the Worker plays out; null while it plays none. */
  const playedOut = useRef<number | null>(null);
  /**
   * TSUITE, The same fight: begins a fight of the suite as the Test run does, has the Worker play it whole with the code
   * of the Test run, and only then shows its replay: standing at the time `at`, or, where that is null, from its start,
   * played at once.
   */
  const watchFight = (next: TestFight, at: number | null) => {
    if (arena === null) {
      return;
    }
    const { id, mode, seed: used } = next;
    const sameTest = watchedFight?.fight.id === id;
    setSuiteOptions({ id, mode, seed: used });
    setRun(false);
    if (playedOut.current !== null) {
      // Nobody waits for the fight that is still played out, so its Worker makes room for this one.
      openRunner();
      asked.current = null;
      sightAsked.current = false;
      exposuresAsked.current = false;
    }
    let begun: TacticalCombatState;
    try {
      begun = begunFight(arena, next);
    } catch (error) {
      testJudges.fail(error instanceof Error ? error.message : String(error));
      return;
    }
    if (!sameTest) {
      setSelection(NO_SELECTION);
    }
    setHover(null);
    setRejection(null);
    newCourse([begun]);
    forgetBlasts();
    fights.current += 1;
    const number = fights.current;
    showFight({ number, combat: begun, replay: null, extra: 0 });
    setWatchedFight({ number, fight: next, record: null, result: null, failure: null });
    playedOut.current = number;
    void runner.current?.record(begun, playOptionsOf(suiteTestOf(id)), course.current).then((played) => {
      if (playedOut.current !== number) {
        return;
      }
      playedOut.current = null;
      if (!played.ok || played.value.record === null) {
        const message = played.ok ? 'The Worker gave no record of the fight.' : played.error.message;
        testJudges.fail(message);
        setWatchedFight({ number, fight: next, record: null, result: null, failure: notPlayed(message) });
        return;
      }
      inWorker(played.value.milliseconds, played.value.probes);
      const { state, record } = played.value;
      const result = resultOf(next, record);
      testJudges.add(result);
      setWatchedFight({ number, fight: next, record, result, failure: null });
      showFight({ number, combat: state, replay: begun, extra: 0 });
      if (at === null) {
        setRun(true);
      } else {
        seek(at);
      }
    });
  };
  const watchNow = useRef(watchFight);
  watchNow.current = watchFight;
  /** TSUITE: when the replay has come to its end, the next fight of the suite is played where that is asked for. */
  const goOnToNext = () => {
    const next = testsOn && tacticsNow.current.suite.playsOn ? fightAfter(suiteFight, 1) : null;
    if (next !== null) {
      watchNow.current(next, null);
    }
  };
  // TSUITE, Opening: the screen opens with the fight of the address, or, paused at its start, with the one that was
  // watched last.
  const openingFight = useRef(opening);
  useEffect(() => {
    if (testsOn) {
      const { id, mode, seed: last } = tacticsNow.current.suite;
      const first = openingFight.current ?? { fight: { id, mode, seed: last }, time: 0 };
      watchNow.current(first.fight, first.time);
    }
    return () => {
      playedOut.current = null;
    };
  }, [testsOn]);
  // TSUITE, Tests: the fights of the chosen test are judged without being asked for, and none once the screen closes.
  useEffect(() => {
    if (testsOn) {
      testJudges.judge(suiteTestOf(suiteFight.id), suiteFight.mode);
    }
  }, [testsOn, suiteFight.id, suiteFight.mode]);
  useEffect(
    () => () => {
      if (testsOn) {
        testJudges.close();
      }
    },
    [testsOn],
  );
  // What the Tests tab and the timeline ask for stays one function each, so that a frame draws neither of them anew.
  const watchCell = useCallback((next: TestFight) => {
    watchNow.current(next, null);
  }, []);
  const chooseTest = useCallback((id: string) => {
    const { mode, seed: last } = tacticsNow.current.suite;
    const same = TEST_SEEDS.find((each) => each === last) ?? OPENING_TACTICS_OPTIONS.suite.seed;
    watchNow.current({ id, mode, seed: same }, 0);
  }, []);
  const chooseMode = useCallback((mode: CombatMode) => {
    const { id, seed: same } = tacticsNow.current.suite;
    watchNow.current({ id, mode, seed: same }, 0);
  }, []);
  /** TSUITE, Fight: takes the replay to shortly before something happened, playing or paused as it was, and selects who did it. */
  const showEvent = (event: FightEvent) => {
    const wasRunning = running;
    seekByHand(Math.max(0, event.time - BEFORE_EVENT));
    if (event.combatant !== null) {
      select(event.combatant);
    }
    if (wasRunning) {
      setRun(true);
    }
  };
  const showEventNow = useRef(showEvent);
  showEventNow.current = showEvent;
  const pressEvent = useCallback((event: FightEvent) => {
    showEventNow.current(event);
  }, []);
  const watchedRecord = watched?.record ?? null;
  const events = useMemo(
    () => (watchedRecord === null ? NO_EVENTS : eventsOf(suiteTestOf(suiteFight.id), watchedRecord)),
    [watchedRecord, suiteFight.id],
  );
  const watchedState = testsOn ? tactical : null;
  const fightCourse = useMemo(() => (watchedState === null ? null : courseOf(watchedState)), [watchedState]);
  const watchedShots = useMemo(
    () => (watchedState === null ? '' : SIDES.map((side) => sideShotsLine(watchedState, side)).join(' · ')),
    [watchedState],
  );
  const testsTab =
    arena === null ? null : (
      <TestsTab
        watched={suiteFight}
        about={aboutText(suiteTestOf(suiteFight.id), arena)}
        onMode={chooseMode}
        onChoose={chooseTest}
        onWatch={watchCell}
      />
    );

  // CSIM2, Mission screen: it opens with the Tactical combat that the Player plays, in its Placement.
  const opensWith = useRef(plays);
  const closeNow = useRef(onClose);
  closeNow.current = onClose;
  useEffect(() => {
    if (opensWith.current === null) {
      return;
    }
    const made = setUpAgain(tools, opensWith.current.setupSeed);
    if (made.ok) {
      fights.current += 1;
      showFight({ number: fights.current, combat: made.value.placed, replay: null, extra: 0 });
    } else {
      notify('error', `This Tactical combat cannot be fought: ${made.error.message}`);
      closeNow.current();
    }
  }, [tools]);
  /**
   * CSIM2, Mission screen, Leaving it: a Tactical combat that has ended counts for the Mission. One that has not is
   * lost, so the Player is asked first once it has begun. The other screens close at once.
   */
  const leave = () => {
    const now = fightNow.current?.combat ?? null;
    if (plays === null || now === null || now.stage === 'placement') {
      onClose();
      return;
    }
    setRun(false);
    if (now.stage === 'ended') {
      plays.onFought(now);
      onClose();
      return;
    }
    void askToConfirm({
      title: 'Leave the Tactical combat?',
      body: plays.leaveNote,
      confirm: 'Leave',
      irreversible: true,
    }).then((confirmed) => {
      if (confirmed) {
        onClose();
      }
    });
  };

  const endCombat = () => {
    setRun(false);
    void askToConfirm({
      title: 'End the Tactical combat?',
      body: 'The Tactical combat is dropped, and the setup shows again.',
      confirm: 'End combat',
      irreversible: true,
    }).then((confirmed) => {
      if (confirmed) {
        drop();
      }
    });
  };

  /** CSIM2, Combatant menu: opens the menu of a Combatant where the pointer is. */
  const openMenu = (combatant: string, at: { readonly x: number; readonly y: number }) => {
    // CSIM2, Mission screen: of an Enemy the Player learns no more than the Combat panel tells.
    const isTold =
      !agentsOnly || shownState?.combatants.find((item) => item.id === combatant)?.side === 'agents';
    if (fight !== null && isTold) {
      playSound(SOUND.select);
      setMenu({ number: fight.number, combatant, at });
    }
  };
  /** CSIM2, Combatant menu: the Combatant whose menu is open, while the fight or its end shows; null for none. */
  const menuOf =
    menu === null || !reading || menu.number !== fight?.number
      ? null
      : (shownState.combatants.find((item) => item.id === menu.combatant) ?? null);

  /**
   * CSIM2, Combatants on the Map view: a click on the Map view acts, and a drag moves the camera. The answer is whether
   * a press is taken, which only the press that drags a Combatant during Placement is.
   */
  const onCombatPointer = (state: TacticalCombatState, event: MapPointerEvent): boolean => {
    // What each side knows: the pointer finds each Combatant where the Map view shows it.
    const found = stateShown(state, knowledge);
    if (event.kind === 'cancel') {
      setDragged(null);
      setHover(null);
      return false;
    }
    // Combatants on the Map view: the pointer over the figure of a Combatant is on the Tile of that Combatant.
    // A dragged Combatant keeps under the pointer the part of its figure it was pressed at.
    const tile =
      dragged !== null && event.point !== null
        ? tileUnder(state.map, {
            x: event.point.x - grab.current.x,
            z: event.point.z - grab.current.z,
          })
        : pointedTile(found, event.point, event.lean);
    setHover((was) => (was !== null && tile !== null && sameTile(was, tile) ? was : tile));
    if (event.kind === 'box') {
      // Orders by pointer, Selection box: the Selection becomes the Combatants whose figures stand in the box.
      if (state.stage === 'fight' && event.inBox !== null) {
        const next = boxSelected(found, selection, event.inBox, event.point, event.shift);
        if (next !== selection) {
          playSound(SOUND.select);
          choose(next);
        }
      }
      return false;
    }
    if (event.kind === 'press') {
      // Placement, Drag: pressing the primary mouse button on a Combatant selects it and starts dragging it. A drag
      // that starts anywhere else pans the camera.
      const on = state.stage === 'placement' ? combatantOn(state, tile) : null;
      if (on === null) {
        return false;
      }
      playSound(SOUND.select);
      select(on.id);
      setDragged(on.id);
      grab.current =
        event.point === null || tile === null
          ? { x: 0, z: 0 }
          : {
              x: event.point.x - (tile.x + 0.5),
              z: event.point.z - (tile.y + 0.5),
            };
      return true;
    }
    if (event.kind === 'release' && dragged !== null) {
      // Released on a free Tile of the Starting area of its side, it is placed there; anywhere else, it stays.
      const who = state.combatants.find((item) => item.id === dragged);
      if (who !== undefined && tile !== null && !sameTile(who.tile, tile)) {
        act({ kind: 'place', combatant: who.id, tile, facing: who.facing });
      }
      setDragged(null);
    } else if (event.kind === 'click' && event.button === 'primary') {
      if (!acting) {
        // End and replay: a click still selects the Combatant whose figure it is on, and gives no Tactical order.
        const on = combatantOn(found, tile);
        if (on !== null) {
          playSound(SOUND.select);
          select(on.id);
        }
        return false;
      }
      // Orders by pointer, Use explosive: while an Explosive is marked, a click on any Tile makes the Order input that gives
      // the selected Combatant the Use explosive with it at that Tile, and takes the mark away, whether or not the Orders by
      // pointer checkbox is on. Such a click neither selects nor gives a Go to.
      // Set: an Explosive that is set is set on the Tile the Combatant stands on, so a click on another Tile gives the
      // Go to that Tile, and the Use explosive waits until the Combatant stands there.
      const sender = state.combatants.find((item) => item.id === selected) ?? null;
      if (explosiveWith !== null && sender !== null) {
        if (tile !== null) {
          const click = explosiveClick(state, sender, explosiveWith, tile, stepType);
          if (act(click.input, true)) {
            playSound(SOUND.main);
            const number = fightNow.current?.number ?? null;
            if (click.waiting !== null && number !== null) {
              setWaitingUseExplosive({ number, useExplosive: click.waiting });
            }
          }
          setPointerMark(NO_POINTER_MARK);
        }
        return false;
      }
      // Fight, Selected Combatant: while a Stance is marked, a click on any Tile gives the Selection that Stance with
      // that Tile, and takes the mark away, whether or not the Orders by pointer checkbox is on.
      if (stanceWith !== null) {
        const input =
          tile === null ? null : stanceInput(selectionCombatants(state, selection), stanceWith, { tile });
        if (input !== null) {
          if (act(input, true)) {
            playSound(SOUND.main);
          }
          setPointerMark(NO_POINTER_MARK);
        }
        return false;
      }
      // Orders by pointer, Select and Go to.
      const click = primaryClick(found, selected, tile, stepType);
      if (click?.kind === 'select') {
        playSound(SOUND.select);
        selectWith(click.combatant, event.shift);
      } else if (click?.kind === 'input' && state.stage === 'placement') {
        // Placement, Click: the checkbox "Orders by pointer" is of the fight alone.
        if (act(click.input, true)) {
          playSound(SOUND.select);
        }
      } else if (click?.kind === 'input' && ordersByPointerOn && tile !== null) {
        // Go to: the Selection is sent to the Tile, so that it gathers around it.
        const inputs = gatherInputs(
          found,
          selectionCombatants(state, selection),
          tile,
          stepType,
          (id, to) => {
            const found = tools.getTacticalPath(state, id, to, stepType);
            return found.ok && found.value !== null;
          },
        );
        if (actAll(inputs)) {
          playSound(SOUND.main);
        }
      }
    } else if (event.kind === 'click' && event.button === 'secondary') {
      // Combatant menu: a click on a Combatant opens its menu, unless the click is a Tactical order.
      const on = menuCombatant(found, selection, tile, ordersByPointerOn);
      if (on !== null && event.inWindow !== null) {
        openMenu(on.id, event.inWindow);
        return false;
      }
      // Placement, Turn, and Orders by pointer, Shoot or Strike, and Face: a Tactical input the rules reject shows its
      // message.
      const who = state.combatants.find((item) => item.id === selected) ?? null;
      if (state.stage === 'placement') {
        const input = secondaryClick(state, who, tile, shotTypeInForce(who, shotType));
        if (input !== null && act(input, true)) {
          playSound(SOUND.select);
        }
      } else if (
        // Orders by pointer: while the checkbox is off, a click in the fight gives no Tactical order. Each Combatant of
        // the Selection is given the Shoot, the Strike, or the Face.
        state.stage === 'fight' &&
        ordersByPointerOn &&
        actAll(
          secondaryClicks(
            found,
            selectionCombatants(state, selection),
            tile,
            strikeMarked ? 'strike' : shotType,
          ),
        )
      ) {
        playSound(SOUND.main);
      }
    }
    return false;
  };

  /**
   * MAPED, Strokes, Flood fill: the Tiles a Stroke of a Brush pressed on `pick` fills: with a Brush of the ground and
   * the Ctrl key held, the Tile under the pointer and every Tile reached from it through Tiles of the same ground; null
   * for every other Stroke.
   */
  const floodOf = (brush: Brush, pick: FloorPick, ctrl: boolean): readonly TilePosition[] | null =>
    map !== null && ctrl && brush.puts?.kind === 'ground' ? floodTiles(map, pick.tile) : null;
  /**
   * MAPED: what the Map view highlights for the pointer: nothing while a Region is being marked; what a Paste would
   * cover, in Danger where the Stamp would not lie wholly on the Combat map; what a Stroke under way covers; and on a
   * Custom Combat map what the selected Brush would start on.
   */
  const highlightAt = (at: PointedAt | null): Cover | null => {
    if (map === null || at === null || marking.current !== null) {
      return null;
    }
    if (pasted !== null) {
      return at.onMap ? stampCover(pasted, at.pick.tile, map) : null;
    }
    if (stroke.current !== null) {
      return strokeCover(stroke.current, map);
    }
    if (!drawing || !at.onMap) {
      return null;
    }
    const brush = brushOf(brushes, brushId);
    return hoverCover(brush, at.pick, map, brushSettings, floodOf(brush, at.pick, at.ctrl));
  };

  // MAPED, Strokes: what the pointer does on the Map view, read on the floor, becomes a Stroke of the selected Brush.
  // Its answer is whether a press is taken: on a Custom Combat map every press is, so that the primary mouse button
  // draws, picks a Brush, or puts a Stamp down, and never pans; on any Combat map a press that marks a Region is.
  const onPointer = useRef<(event: MapPointerEvent) => boolean>(() => false);
  onPointer.current = (event) => {
    const handle = scene.current;
    // PCAT, Breaking a Piece: while the Piece catalogue is open, a click of the primary mouse button breaks.
    if (catalogue !== null) {
      return catalogue.onPointer(event);
    }
    if (showing) {
      return onCombatPointer(inView(shownState), event);
    }
    if (handle === null || map === null || !editing) {
      return false;
    }
    if (event.kind === 'click') {
      // MAPED, Erasing by click: on a Custom Combat map, a click of the secondary mouse button erases what is under
      // the pointer, whichever Brush is selected, as one step. A drag with that button turned the camera, and is no
      // click.
      if (drawing && event.button === 'secondary' && event.point !== null) {
        change(clickErased(map, pieces, event.point.x, event.point.z));
      }
      return false;
    }
    const { point } = event;
    if (event.kind === 'cancel' || point === null) {
      pointed.current = null;
      if (event.kind === 'cancel' || (stroke.current === null && marking.current === null)) {
        stroke.current = null;
        marking.current = null;
        handle.setHighlight(null);
      }
      return false;
    }
    const onMap = point.x >= 0 && point.z >= 0 && point.x <= map.width && point.z <= map.height;
    const pick = pickAt(map, point.x, point.z);
    const at: PointedAt = { pick, onMap, ctrl: event.ctrl };
    pointed.current = at;
    if (event.kind === 'press') {
      stroke.current = null;
      marking.current = null;
      if (event.alt && drawing) {
        // MAPED, Finding a Brush, Pick: a click with the Alt key held selects the Brush of what is under the pointer,
        // with its variant and its quarter turns, and changes nothing. On a CombatMap of the Game build the Brushes
        // are disabled, and Pick with them.
        pickBrush(point.x, point.z);
        return true;
      }
      if (pasted !== null) {
        // MAPED, Stamps: each click of the primary mouse button puts the Stamp down there, as one step.
        if (onMap) {
          change(stampPut(map, pasted, pick.tile, actsOn, editContent));
        }
        handle.setHighlight(highlightAt(at));
        return true;
      }
      if (event.shift && onMap) {
        // MAPED, Regions: on any Combat map, a drag pressed with the Shift key held marks a Region.
        marking.current = pick.tile;
        setRegion(regionBetween(pick.tile, pick.tile));
        handle.setHighlight(null);
        return true;
      }
      if (!drawing) {
        // On a CombatMap of the Game build, the primary mouse button moves the camera, as without the Map editor.
        return false;
      }
      // A Stroke starts on the Combat map; once under way, a pointer that leaves it counts as on the rim.
      const brush = brushOf(brushes, brushId);
      stroke.current = onMap
        ? strokeStarted(brush, pick, brushSettings, floodOf(brush, pick, event.ctrl))
        : null;
    } else if (marking.current !== null) {
      // MAPED, Regions: the rectangle of Tiles between the Tile at the press and the Tile under the pointer.
      const next = regionBetween(marking.current, pick.tile);
      if (!sameRegion(next, region)) {
        setRegion(next);
      }
      if (event.kind === 'release') {
        marking.current = null;
      }
    } else if (stroke.current !== null) {
      stroke.current = strokeMoved(stroke.current, pick);
      if (event.kind === 'release') {
        const done = stroke.current;
        stroke.current = null;
        // A Stroke changes the Custom Combat map when the button is released, as one change.
        changeWith(
          strokeApplied(map, done, pieces, edgeCharacters, groundCharacters),
          done.brush,
          done.settings,
        );
      }
    }
    handle.setHighlight(highlightAt(at));
    return true;
  };

  /** MAPED, Brushes: selects a Brush with settings; by default the Variant select then opens at "Standard". */
  const selectBrush = (
    id: BrushId,
    settingsOf: (settings: BrushSettings, brush: Brush) => BrushSettings = settingsForBrush,
  ) => {
    const brush = brushOf(brushes, id);
    brushTrail.current = [...brushTrail.current.filter((each) => each !== brush.id), brush.id];
    setBrushId(brush.id);
    setBrushSettings((settings) => settingsOf(settings, brush));
  };
  /** MAPED, Brushes: the heading of a group shows its Brushes, by selecting the Brush of it that was selected last. */
  const selectBrushGroup = (group: BrushGroup) => {
    if (brushOf(brushes, brushId).group !== group) {
      selectBrush(brushOfGroup(brushes, group, brushTrail.current).id);
    }
  };
  /** MAPED, Brushes, Quarter turn: turns what the Brush of a Tile object puts by a quarter turn clockwise. */
  const turnBrush = () => {
    setBrushSettings(settingsTurned);
  };
  /**
   * MAPED, Finding a Brush, Recent: selects the Brush of the Recent row at `index`, from 0, with the Variant, the
   * Material, and the Quarter turn it was used with.
   */
  const selectRecent = (index: number) => {
    const entry = recent[index];
    if (entry !== undefined && brushes.some((brush) => brush.id === entry.brush)) {
      selectBrush(entry.brush, (settings, brush) => settingsOfRecent(settings, brush, entry));
    }
  };
  /**
   * MAPED, Finding a Brush, Pick: selects the Brush of what is under the pointer at a point of the floor, with its
   * variant and its quarter turns; off the Combat map, nothing.
   */
  const pickBrush = (x: number, z: number) => {
    const picked = map === null ? null : brushPicked(map, pieces, x, z);
    if (picked !== null && brushes.some((brush) => brush.id === picked.brush)) {
      playSound(SOUND.select);
      selectBrush(picked.brush, (settings, brush) => settingsPicked(settings, brush, picked));
    }
  };
  // MAPED, Strokes: the highlight follows the selected Brush and what it puts, also while the pointer rests, and a
  // Stroke under way puts what the controls say at its end, e.g. a Tile object as the Z key turned it meanwhile.
  // MAPED, Stamps: it follows the Stamp too, e.g. as the Z key turns it during a Paste.
  useEffect(() => {
    const handle = scene.current;
    if (handle === null || map === null || !editing) {
      return;
    }
    if (stroke.current !== null) {
      stroke.current = { ...stroke.current, settings: brushSettings };
    }
    handle.setHighlight(highlightAt(pointed.current));
  }, [brushes, brushId, brushSettings, editing, drawing, map, pasted]);

  /**
   * MAPED, Opening the Map editor: on a CombatMap of the Game build every operation on a Region but Copy is disabled.
   * The Region on which one is made: the one marked, while the Map editor is open on a Custom Combat map.
   */
  const changing = editing && custom ? marked : null;
  /** MAPED, Regions, Copy: the Stamp becomes what the Region holds, of what Acts on takes; on any Combat map. */
  const copyRegion = () => {
    if (editing && map !== null && marked !== null) {
      setStamp(stampOf(map, marked, actsOn, pieces));
    }
  };
  /** MAPED, Regions, Cut: copies, then deletes, as one step. */
  const cutRegion = () => {
    if (map !== null && changing !== null) {
      setStamp(stampOf(map, changing, actsOn, pieces));
      changeRegion({ map: regionDeleted(map, changing, actsOn, pieces), region: changing });
    }
  };
  /** MAPED, Regions, Delete: as one step. */
  const deleteRegion = () => {
    if (map !== null && changing !== null) {
      changeRegion({ map: regionDeleted(map, changing, actsOn, pieces), region: changing });
    }
  };
  /** MAPED, Regions, Regenerate: the Biome its select shows: the one chosen, or else that of the last generation. */
  const regionBiome = regenerateBiome ?? lastGeneration?.biome ?? biomes[0]?.id ?? '';
  /**
   * MAPED, Regions, Regenerate: the Map generator remakes the Region as one Parcel, as one step. Each press draws
   * another Map seed, so that pressing again gives another Parcel.
   */
  const regenerateRegion = () => {
    const biome = biomes.find((each) => each.id === regionBiome);
    if (map === null || changing === null || biome === undefined) {
      return;
    }
    const remade = regenerateRectangle(map, pieces, {
      biome,
      rect: changing,
      parcelKind: make === 'fitting' ? null : make,
      seed: drawnMapSeed(Math.random()),
    });
    changeRegion({ map: remade.map, region: changing });
  };
  /** MAPED, Regions, Fill: why it is disabled for the selected Brush: Acts on leaves out what the Brush puts. */
  const selectedBrush = brushOf(brushes, brushId);
  const fillBlocked = fillTakes(selectedBrush, actsOn)
    ? null
    : `Acts on leaves out ${BRUSH_GROUPS.find((group) => group.id === selectedBrush.group)?.name ?? 'what the Brush puts'}`;
  /** MAPED, Regions, Fill: puts what the selected Brush puts over the Region, as one step. */
  const fillRegion = () => {
    if (map !== null && changing !== null && fillBlocked === null) {
      changeWith(
        regionFilled(map, changing, selectedBrush, brushSettings, editContent),
        selectedBrush,
        brushSettings,
      );
    }
  };
  /** MAPED, Regions, Turn: why it is disabled: what the Region holds would leave the Combat map once turned. */
  const turnBlocked =
    map === null || marked === null || regionOnMap(map, turnedRegion(marked))
      ? null
      : 'Turned, it would leave the Combat map';
  /** MAPED, Regions, Turn, and MAPED, Stamps: turns what the Region holds, or during a Paste the Stamp. */
  const turnRegion = () => {
    if (pasted !== null) {
      setStamp(stampTurned(pasted));
    } else if (map !== null && changing !== null) {
      changeRegion(regionTurned(map, changing, actsOn, editContent));
    }
  };
  /** MAPED, Regions, Mirror, and MAPED, Stamps: mirrors what the Region holds, or during a Paste the Stamp. */
  const mirrorRegion = (axis: MirrorAxis) => {
    if (pasted !== null) {
      setStamp(stampMirrored(pasted, axis));
    } else if (map !== null && changing !== null) {
      changeRegion(regionMirrored(map, changing, axis, actsOn, editContent));
    }
  };
  /** MAPED, Regions, Move: moves what the Region holds, and the Region with it, by Tiles toward east and south. */
  const moveRegion = (dx: number, dy: number) => {
    if (map !== null && changing !== null) {
      changeRegion(regionMoved(map, changing, dx, dy, actsOn, editContent));
    }
  };
  /** MAPED, Stamps, Paste: the Stamp follows the pointer, and each click puts it down; Ctrl+V presses it too. */
  const startPaste = () => {
    if (drawing && stamp !== null) {
      setPasting(true);
    }
  };

  // VIS, Screen limit, and MAPED, Regions: while a Region is marked in the Map editor, Ctrl+X cuts and does not turn
  // the Screen limit on or off. The key is claimed before the Screen limit sees it, and the cut is made where the keys
  // of the screen are read, so that a dialog that takes every key takes this one too.
  const claimedCut = useRef<KeyboardEvent | null>(null);
  const claimCut = useRef<(event: KeyboardEvent) => void>(() => undefined);
  claimCut.current = (event) => {
    if (
      editing &&
      marked !== null &&
      dialog === null &&
      isScreenLimitKey(event) &&
      !inTextField(event.target)
    ) {
      event.preventDefault();
      claimedCut.current = event;
    }
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      claimCut.current(event);
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);

  // CSIM2, Opening the Combat simulator V2: the Escape key never shows the Main menu again. Camera, Turn: the Q key and
  // the E key turn the camera. Layout: the W key presses Walls. MAPED: the M key opens and closes the Map editor, Ctrl+Z
  // and Ctrl+Y press Undo and Redo, and the Escape key during a Stroke drops the Stroke and leaves the screen open.
  // CSIM2, Layout: the P key presses Panel, the keys 1 to 8 select the Speeds, and the Backquote key pauses. Combat
  // panel: the Escape key deselects first. During Placement, the Left
  // arrow key and the Right arrow key press Rotate left and Rotate right. In the fight and at the end, the Space key
  // presses Play, the G key the Sight lines checkbox, and the V key steps
  // through the Line of sight select; the Period key presses "+1 TU", and the Left arrow key and the Right arrow key
  // move the slider by 1 Time Unit, so that holding one down never lets the fight itself go on. A field or a select has its keys to itself, but for the
  // slider, whose keys are those of the replay.
  const turnKeys = useRef<TurnKeys>({ left: false, right: false });
  const holdTurnKey = useCallback((side: keyof TurnKeys, held: boolean) => {
    turnKeys.current = { ...turnKeys.current, [side]: held };
    scene.current?.setKeyTurn(keyTurnDirection(turnKeys.current));
  }, []);
  /** Whether the Space key that is down pressed Play, so that it presses no button that has the focus as it comes up. */
  const playKeyDown = useRef(false);
  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keys.current = (event) => {
    // MAPED, Regions, Cut: Ctrl+X, which the Map editor claimed from the Screen limit.
    if (event === claimedCut.current) {
      claimedCut.current = null;
      cutRegion();
      return;
    }
    // TREC, Flags: the F9 key sets a Flag, also while a note is typed.
    if (event.key === FLAG_KEY && records) {
      event.preventDefault();
      if (!event.repeat && reading && unwatchable === null) {
        playSound(SOUND.select);
        recorded.flag();
      }
      return;
    }
    const onSlider = event.target instanceof HTMLInputElement && event.target.type === 'range';
    if ((typingIn(event.target) && !onSlider) || event.altKey) {
      return;
    }
    const key = event.key.toUpperCase();
    if (event.ctrlKey || event.metaKey) {
      if (key === 'Z' && !event.shiftKey) {
        event.preventDefault();
        undo();
      } else if (key === 'Y' || (key === 'Z' && event.shiftKey)) {
        event.preventDefault();
        redo();
      } else if (editing && map !== null && key === 'A' && !event.shiftKey) {
        // MAPED, Regions: Ctrl+A marks the whole Combat map, on any Combat map.
        event.preventDefault();
        marking.current = null;
        setRegion(wholeRegion(map));
      } else if (editing && marked !== null && key === 'C' && !event.shiftKey) {
        event.preventDefault();
        copyRegion();
      } else if (drawing && stamp !== null && key === 'V' && !event.shiftKey) {
        // MAPED, Stamps: Ctrl+V presses Paste, also while no Region is marked.
        event.preventDefault();
        startPaste();
      }
      return;
    }
    const moveBy = MOVE_KEYS.get(event.key);
    const recentIndex = Number(event.key) - 1;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (stroke.current !== null) {
        stroke.current = null;
        scene.current?.setHighlight(null);
        return;
      }
      // MAPED, Regions: the Escape key ends a Paste under way, and where none is, unmarks the Region.
      if (pasted !== null) {
        setPasting(false);
        return;
      }
      if (editing && (marking.current !== null || region !== null)) {
        marking.current = null;
        setRegion(null);
        return;
      }
      // Fight, Selected Combatant: the Escape key takes the mark of an Explosive or of a Stance away before it deselects
      // anything.
      if (explosiveWith !== null || stanceWith !== null) {
        setPointerMark(NO_POINTER_MARK);
        return;
      }
      // CSIM2, Opening the Combat simulator V2: the Escape key never closes the screen, since the Player may press it
      // once too often.
      if (showing && (selected !== null || dragged !== null)) {
        select(null);
        setDragged(null);
      }
    } else if (key === QUARTER_TURN_KEY && editing && (pasted !== null || marked !== null)) {
      // MAPED, Stamps: during a Paste the Z key turns the Stamp. MAPED, Regions, Turn: while a Region is marked, it
      // presses Turn, and Quarter turn only while none is.
      event.preventDefault();
      if (pasted !== null || (changing !== null && turnBlocked === null)) {
        playSound(SOUND.select);
        turnRegion();
      }
    } else if (event.key === 'Delete' && editing && marked !== null) {
      // MAPED, Regions, Delete: the Delete key presses it.
      event.preventDefault();
      deleteRegion();
    } else if (moveBy !== undefined && editing && marked !== null) {
      // MAPED, Regions, Move: the arrow keys move by 1 Tile in their direction, and by 5 with the Shift key held.
      event.preventDefault();
      const tiles = event.shiftKey ? MOVE_TILES.shift : MOVE_TILES.plain;
      moveRegion(moveBy.x * tiles, moveBy.y * tiles);
    } else if (editing && Number.isInteger(recentIndex) && recentIndex >= 0 && recentIndex < RECENT_BRUSHES) {
      // MAPED, Finding a Brush, Recent: while the Map editor is open, the keys 1 to 8 select the Brushes of the row,
      // in place of selecting Speeds.
      event.preventDefault();
      if (drawing && recent[recentIndex] !== undefined) {
        playSound(SOUND.select);
        selectRecent(recentIndex);
      }
    } else if (event.key === FIND_KEY && drawing) {
      // MAPED, Finding a Brush, Find: the Slash key puts the focus in the field.
      event.preventDefault();
      findField.current?.focus();
    } else if (key === 'Q' || key === 'E') {
      // Camera, Turn: the camera turns while the key is held; the key repeating adds nothing.
      event.preventDefault();
      holdTurnKey(key === 'Q' ? 'left' : 'right', true);
    } else if (key === LEGEND_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ legendExpanded: !legendExpanded });
    } else if (key === WALLS_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ cutWalls: !cutWalls });
    } else if (key === LOOK_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ look: nextLook(look) });
    } else if (key === ROOFS_KEY) {
      event.preventDefault();
      // Layout, Roofs: its button is disabled in the looks of flat and of mono colours and while walls are cut down.
      if (roofsOff === null) {
        playSound(SOUND.select);
        setOptions({ roofsShown: !roofsShown });
      }
    } else if (key === CROWNS_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ crownsShown: !crownsShown });
    } else if (key === QUARTER_TURN_KEY && drawing && brushTurns(brushOf(brushes, brushId))) {
      // MAPED, Brushes, Quarter turn: the Z key presses the button, which is shown for the Brush of a Tile object.
      event.preventDefault();
      playSound(SOUND.select);
      turnBrush();
    } else if (key === QUARTER_TURN_KEY && catalogue !== null && catalogue.turn !== null) {
      // PCAT, Panel, Quarter turn: the Z key presses the button, which is shown for a Tile object in "One kind".
      event.preventDefault();
      playSound(SOUND.select);
      catalogue.turn();
    } else if (testsOn && (event.key === 'PageUp' || event.key === 'PageDown')) {
      event.preventDefault();
      const next = fightAfter(suiteFight, event.key === 'PageUp' ? -1 : 1);
      if (next !== null) {
        playSound(SOUND.select);
        watchFight(next, null);
      }
    } else if (key === EDIT_MAP_KEY && !ownGround) {
      event.preventDefault();
      // MAPED, Opening the Map editor: its button is disabled from Place until the Tactical combat is dropped.
      if (tactical === null) {
        playSound(SOUND.select);
        toggleEditor();
      }
    } else if (key === CATALOGUE_KEY && !ownGround) {
      event.preventDefault();
      // PCAT, Opening the Piece catalogue: its button is disabled from Place until the Tactical combat is dropped.
      if (tactical === null) {
        playSound(SOUND.select);
        toggleCatalogue();
      }
    } else if (combatOpen && key === PANEL_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ panel: nextPanelChoice(options.panel) });
    } else if (reading && event.code === PAUSE_KEY_CODE) {
      // Layout, Run controls: the Backquote key pauses.
      event.preventDefault();
      if (running) {
        playSound(SOUND.main);
        setRun(false);
      }
    } else if (
      reading &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      speedOfKey(event.key) !== null
    ) {
      // Layout, Run controls: the keys 1 to 8 select the Speeds, and let a paused Tactical combat or replay run.
      event.preventDefault();
      if (!event.repeat) {
        playSound(SOUND.select);
        setOptions({ speed: speedOfKey(event.key) ?? speed });
        if (!running) {
          togglePlay();
        }
      }
    } else if (acting && !fighting && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      if (actor !== null) {
        playSound(SOUND.select);
        rotate(event.key === 'ArrowLeft' ? 'left' : 'right');
      }
    } else if (reading && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      if (takeStep({ by: event.key === 'ArrowLeft' ? -1 : 1, unit: 'timeUnit' }, true)) {
        playSound(SOUND.select);
      }
    } else if (reading && event.key === PLAY_KEY) {
      event.preventDefault();
      if (!event.repeat) {
        playKeyDown.current = true;
        playSound(SOUND.main);
        togglePlay();
      }
    } else if (reading && event.key === END_PHASE_KEY) {
      event.preventDefault();
      if (!event.repeat && fighting && endPhaseDisabledReason(tactical) === null) {
        playSound(SOUND.main);
        endPhase();
      }
    } else if (reading && event.key === STEP_KEY) {
      event.preventDefault();
      if (takeStep({ by: 1, unit: 'timeUnit' })) {
        playSound(SOUND.select);
      }
    } else if (
      reading &&
      tactical?.turn != null &&
      (event.key === BACK_PHASE_KEY || event.key === FINISH_PHASE_KEY || event.key === FINISH_ACTION_KEY)
    ) {
      event.preventDefault();
      const does =
        event.key === BACK_PHASE_KEY
          ? backPhase()
          : event.key === FINISH_PHASE_KEY
            ? finish({ kind: 'phase' })
            : actorId !== null && finish({ kind: 'action', combatant: actorId });
      if (does) {
        playSound(SOUND.select);
      }
    } else if (reading && key === LINE_OF_SIGHT_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ sightOf: nextSightChoice(sightOf, sightChoicesOf(agentsOnly ? 'agents' : null)) });
    } else if (reading && key === SIGHT_LINES_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ sightLinesOn: !sightLinesOn });
    } else if (reading && key === AIM_LINES_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ aimLinesOn: !aimLinesOn });
    } else if (reading && key === SPREAD_CONE_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ spreadConeOn: !spreadConeOn });
    } else if (reading && key === POV_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ povOn: !povOn });
    } else if (reading && key === KNOWLEDGE_KEY && !agentsOnly) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ knowledge: nextKnowledgeChoice(knowledge) });
    } else if (reading && key === CONTACTS_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ contactsOn: !contactsOn });
    } else if (reading && key === STRAIN_BARS_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ strainBarsOn: !strainBarsOn });
    } else if (reading && key === TASK_SYMBOLS_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ taskSymbolsOn: !taskSymbolsOn });
    } else if (reading && key === EXPOSURE_SYMBOLS_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ exposureSymbolsOn: !exposureSymbolsOn });
    } else if (reading && key === HEALTH_BARS_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ healthBarsOn: !healthBarsOn });
    } else if (reading && key === NAMES_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ namesOn: !namesOn });
    } else if (reading && key === JOBS_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ jobsOn: !jobsOn });
    } else if (reading && key === FIRE_TEAMS_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ fireTeamsOn: !fireTeamsOn });
    } else if (reading && key === TACTICIAN_MARKS_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ tacticianMarksOn: !tacticianMarksOn });
    } else if (reading && key === GO_TO_MARKS_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ goToMarksOn: !goToMarksOn });
    } else if (reading && key === OUTLINES_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setOptions({ outlinesOn: !outlinesOn });
    }
  };
  // Before the first paint, so that no key pressed on what the screen shows is lost.
  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      keys.current(event);
    };
    // Camera, Turn: the turn stops when the key is released, wherever the keys go then, and when the window loses them.
    const onKeyUp = (event: KeyboardEvent) => {
      const key = event.key.toUpperCase();
      if (key === 'Q' || key === 'E') {
        holdTurnKey(key === 'Q' ? 'left' : 'right', false);
      } else if (event.key === PLAY_KEY && playKeyDown.current) {
        playKeyDown.current = false;
        event.preventDefault();
      }
    };
    const onBlur = () => {
      holdTurnKey('left', false);
      holdTurnKey('right', false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      onBlur();
    };
  }, [holdTurnKey]);

  // CSIM2, Layout: the legend names each Starting area. PCAT: what the Piece catalogue shows has them only where it is a
  // Combat map. While the Sight part shades the Line of sight of a side, the legend also shows the four steps of
  // that shade, and while it draws Sight lines, their three looks. Once a Blast has burst in the Tactical combat
  // shown, it also names what a Blast leaves on the Map view.
  const legend = [
    ...((catalogue?.startingAreas ?? true)
      ? STARTING_AREA_LEGEND.filter(({ key }) => !hidesEnemies || key === 'agents')
      : []),
    ...((catalogue === null ? voxelsShown : catalogue.outlines !== null) ? OUTLINE_LEGEND : []),
    ...(drawnCombat !== null && drawnCombat.blasts.some((effect) => effect.burst) ? BLAST_LEGEND : []),
    ...(sightWhose !== null && sightOne === null ? sightLegendEntries(MAP_PALETTE, sightWhose.side) : []),
    ...(reading && sightLinesOn ? sightLineLegendEntries(MAP_PALETTE) : []),
    ...(reading && outlinesOn ? FIGURE_OUTLINE_LEGEND : []),
  ];
  /** Help dialog: a Tactical combat or a replay that runs is paused as it opens, since nobody sees it. */
  const showHelp = (shown: HelpShown | null) => {
    if (shown !== null) {
      setRun(false);
    }
    setHelpShown(shown);
  };
  /** Help dialog: the values of the Tactical AI it tells of: those of the Tactical combat shown, or of the Game build. */
  const helpAi = shownState?.ai ?? valuesBase?.ai ?? null;
  // CSIM2, Setup: a change of what the setup holds takes the message of the rejection of the setup before away.
  const setSeedByHand = (next: string) => {
    setSeed(next);
    setSetupMessage(null);
  };
  const setPlainView = (on: boolean) => {
    setOptions({ plainViewOn: on });
    setSetupMessage(null);
  };
  const setTeams = (next: TeamsSetup) => {
    setOptions({ teams: next });
    setSetupMessage(null);
  };
  const setArchetypeEdits = (archetypes: ArchetypeEdits) => {
    setOptions({ archetypes });
    setSetupMessage(null);
  };
  /** TSIM, Tactics panel: the two tabs that the setup, the fight, and the end all have. */
  const valuesTab =
    !tacticsOn || valuesBase === null ? null : (
      <ValuesTab
        base={valuesBase}
        edits={valueEdits}
        onEdits={(values) => {
          setTacticsOptions({ values });
        }}
        kind={tacticsOptions.valuesOf}
        onKind={(valuesOf) => {
          setTacticsOptions({ valuesOf });
        }}
      />
    );
  const archetypesTab =
    !tacticsOn || setupContent === null ? null : (
      <ArchetypesTab content={setupContent} edits={archetypeEdits} onEdits={setArchetypeEdits} />
    );
  /** CSIM2, Setup, and TSIM, Tactics panel, Setup: the setup, while no Tactical combat is under way. */
  const setup =
    tactical !== null || setupContent === null || shownTeams === null ? null : testsOn ? (
      // TSUITE: a fight shows at once, unless the Game build does not allow it, which the Tests tab then says.
      testsTab
    ) : tacticsOn ? (
      <>
        <PanelTabs
          testId="tsim"
          tabs={SETUP_TABS}
          current={tacticsOptions.setupTab}
          onTab={(tab) => {
            setTacticsOptions({ setupTab: tab });
          }}
        />
        {tacticsOptions.setupTab === 'values' ? (
          valuesTab
        ) : tacticsOptions.setupTab === 'archetypes' ? (
          archetypesTab
        ) : (
          <DrillTab
            content={setupContentWith(setupContent, archetypeEdits)}
            drill={drill}
            cutOut={cutOut}
            onDrill={selectDrill}
            mode={options.combatMode}
            onMode={(combatMode) => {
              setOptions({ combatMode });
            }}
            seed={seed}
            onSeed={setSeedByHand}
            plainViewOn={options.plainViewOn}
            onPlainView={setPlainView}
            message={setupMessage}
            mapMissing={map === null}
            onPlace={place}
          />
        )}
      </>
    ) : (
      <CombatSetup
        content={setupContent}
        tab={setupTab}
        onTab={setSetupTab}
        teams={shownTeams}
        onTeams={setTeams}
        edits={archetypeEdits}
        onEdits={setArchetypeEdits}
        mode={options.combatMode}
        onMode={(combatMode) => {
          setOptions({ combatMode });
        }}
        seed={seed}
        onSeed={setSeedByHand}
        plainViewOn={options.plainViewOn}
        onPlainView={setPlainView}
        mapValid={mapValid}
        message={setupMessage}
        onPlace={place}
      />
    );

  /**
   * CSIM2, Layout: the controls of the row above the Map view, which the Mission screen arranges otherwise than the other
   * screens. The Run controls are shown while the Combat panel shows the fight or its end.
   */
  const runControls =
    reading && tactical !== null && shownState !== null
      ? {
          time:
            ended || rewound ? (
              <span className="sim2-time" data-testid="combat-replay-time">
                {replayTimeLine(shownState.time, recorded.goesTo ?? tactical.time)}
              </span>
            ) : (
              <span className="sim2-time" data-testid="combat-time">
                {timeLine(tactical.time, running)}
                {tactical.retreating ? (
                  <span className="tone-warning" data-testid="combat-retreating">
                    {' '}
                    Retreating
                  </span>
                ) : null}
              </span>
            ),
          play: (
            <div className="sim2-stack-row">
              <Button
                kind="primary"
                testId="combat-play"
                keyHint="Space"
                disabledReason={unwatchable}
                onClick={togglePlay}
              >
                {running ? 'Pause' : 'Play'}
              </Button>
              {/* The select stands without a label, so that the row keeps to two lines: its tooltip names it. */}
              <select
                data-testid="combat-speed"
                aria-label="Speed"
                title="Speed"
                value={speed}
                onChange={(event) => {
                  setOptions({ speed: Number(event.target.value) });
                  event.currentTarget.blur();
                }}
              >
                {SPEEDS.map((item) => (
                  <option key={item} value={item}>
                    {speedLabel(item)}
                  </option>
                ))}
              </select>
              {/* TREC, Flags: beside Play, since it is pressed while the fight goes on. */}
              {records ? (
                <Button
                  testId="combat-flag"
                  className="flag-button"
                  sound="select"
                  {...(recorded.flagSet === null ? { shortcut: FLAG_KEY } : { keyHint: FLAG_KEY })}
                  tooltip="Mark this moment with a Flag, to come back to it and to write a note on it"
                  disabledReason={unwatchable}
                  onClick={recorded.flag}
                >
                  ⚑ {recorded.flagSet ?? 'Flag'}
                </Button>
              ) : null}
              {testsOn ? (
                <>
                  {/* TSUITE: the fights of the suite one after another, also by themselves. */}
                  {([-1, 1] as const).map((by) => {
                    const next = fightAfter(suiteFight, by);
                    return (
                      <Button
                        key={by}
                        testId={by < 0 ? 'suite-previous' : 'suite-next'}
                        sound="select"
                        keyHint={by < 0 ? 'Page Up' : 'Page Down'}
                        tooltip={next === null ? undefined : fightName(next)}
                        disabledReason={next === null ? 'The suite has no fight there' : null}
                        onClick={() => {
                          if (next !== null) {
                            watchFight(next, null);
                          }
                        }}
                      >
                        {by < 0 ? 'Previous fight' : 'Next fight'}
                      </Button>
                    );
                  })}
                  <label className="inline" title="When a fight is over, the next one is played">
                    <input
                      type="checkbox"
                      data-testid="suite-plays-on"
                      checked={suite.playsOn}
                      onChange={(event) => {
                        setSuiteOptions({ playsOn: event.target.checked });
                        event.currentTarget.blur();
                      }}
                    />
                    <span>Play on</span>
                  </label>
                </>
              ) : null}
              {/* Run controls, Restart combat: the Tactical combat again as it stood right after Begin. That of a Mission is
                  fought once. */}
              {onMission ? null : (
                <>
                  <Button
                    testId="combat-restart"
                    sound="select"
                    tooltip={`The same fight from its start, with the same seed, ${tactical.seed}`}
                    disabledReason={unwatchable}
                    onClick={() => {
                      restart(false);
                    }}
                  >
                    Restart combat
                  </Button>
                  <Button
                    testId="combat-restart-new-seed"
                    sound="select"
                    tooltip={
                      testsOn
                        ? `The same test on a new random seed in place of ${tactical.seed}. Its fight counts for no test.`
                        : `The same Combatants on the same Tiles, with a new random seed in place of ${tactical.seed}`
                    }
                    disabledReason={recorded.watched ? 'A recorded fight is watched on its own seed' : null}
                    onClick={() => {
                      restart(true);
                    }}
                  >
                    Restart with new seed
                  </Button>
                </>
              )}
            </div>
          ),
          steps: (
            <div className="sim2-steps" data-testid="combat-replay-steps">
              {/* In a Turn-based Tactical combat they go by what is done, and only the smallest steps of time stay. */}
              {tactical.turn === null ? null : (
                <Button
                  testId="combat-phase-back"
                  className="sim2-phase-step"
                  sound="select"
                  keyHint={BACK_PHASE_KEY}
                  tooltip="Back to the start of this Phase, or at its start to that of the Phase before it"
                  disabledReason={
                    unwatchable ??
                    (phaseBack(tactical, shownState.time) === null ? 'This is the start of the fight' : null)
                  }
                  onClick={backPhase}
                >
                  <PhaseSymbol to="start" />
                </Button>
              )}
              {(onMission
                ? MISSION_REPLAY_STEPS
                : tactical.turn === null
                  ? REPLAY_STEPS
                  : PHASE_REPLAY_STEPS
              ).map((step) => {
                const offer = stepOffer(step, shownState.time, tactical.time, ended, isWaiting(tactical));
                return (
                  <Button
                    key={replayStepLabel(step)}
                    testId={`combat-replay-step-${step.by < 0 ? 'back' : 'on'}-${Math.abs(step.by)}${step.unit === 'tick' ? '-tick' : ''}`}
                    sound="select"
                    {...(step.by === 1 && step.unit === 'timeUnit' ? { keyHint: STEP_KEY } : {})}
                    disabledReason={
                      unwatchable ??
                      (offer.kind !== 'none'
                        ? null
                        : step.by > 0 && recorded.playedOn
                          ? PLAYED_THIS_FAR
                          : offer.reason)
                    }
                    onClick={() => {
                      takeStep(step);
                    }}
                  >
                    {replayStepLabel(step)}
                  </Button>
                );
              })}
              {tactical.turn === null ? null : (
                <>
                  <Button
                    testId="combat-finish-action"
                    sound="select"
                    keyHint={FINISH_ACTION_KEY}
                    tooltip={`Finish at once what ${actor?.name ?? 'the selected Combatant'} does next: all of their way, or one Fire, Blow, or Release`}
                    disabledReason={
                      unwatchable ??
                      (finishing ? FINISHING : finishActionDisabledReason(tactical, shownState, actor, ended))
                    }
                    onClick={() => {
                      if (actorId !== null) {
                        finish({ kind: 'action', combatant: actorId });
                      }
                    }}
                  >
                    Finish action
                  </Button>
                  <Button
                    testId="combat-finish-phase"
                    className="sim2-phase-step"
                    sound="select"
                    keyHint={FINISH_PHASE_KEY}
                    tooltip="Finish this Phase at once"
                    disabledReason={
                      unwatchable ??
                      (finishing ? FINISHING : finishDisabledReason(tactical, shownState, ended))
                    }
                    onClick={() => {
                      finish({ kind: 'phase' });
                    }}
                  >
                    <PhaseSymbol to="end" />
                  </Button>
                </>
              )}
            </div>
          ),
        }
      : null;
  const wallsButton = (
    <Button
      testId="sim2-walls"
      sound="select"
      shortcut={WALLS_KEY}
      onClick={() => {
        setOptions({ cutWalls: !cutWalls });
      }}
    >
      {wallsButtonLabel(cutWalls)}
    </Button>
  );
  const lookButton = (
    <Button
      testId="sim2-look"
      sound="select"
      shortcut={LOOK_KEY}
      onClick={() => {
        setOptions({ look: nextLook(look) });
      }}
    >
      {lookButtonLabel(look)}
    </Button>
  );
  const roofsButton = (
    <Button
      testId="sim2-roofs"
      sound="select"
      shortcut={ROOFS_KEY}
      disabledReason={roofsOff}
      onClick={() => {
        setOptions({ roofsShown: !roofsShown });
      }}
    >
      {roofsButtonLabel(roofsShown)}
    </Button>
  );
  /** Layout, Crowns: hides and shows the Crowns, apart from the roofs. */
  const crownsButton = (
    <Button
      testId="sim2-crowns"
      sound="select"
      shortcut={CROWNS_KEY}
      onClick={() => {
        setOptions({ crownsShown: !crownsShown });
      }}
    >
      {crownsButtonLabel(crownsShown)}
    </Button>
  );
  const resetViewButton = (
    <Button
      testId="sim2-reset-view"
      sound="select"
      onClick={() => {
        scene.current?.resetView();
      }}
    >
      Reset view
    </Button>
  );
  /** Layout, Grid: the checkbox that shows and hides the grid of Tiles. */
  const gridCheckbox = (
    <label className="inline" title="Show the grid of Tiles on the floor">
      <input
        type="checkbox"
        data-testid="sim2-grid"
        checked={gridShown}
        onChange={(event) => {
          setOptions({ gridShown: event.target.checked });
          event.currentTarget.blur();
        }}
      />
      <span>Grid</span>
    </label>
  );
  const helpControl = (
    <div className="sim2-help">
      <HelpDialog
        shown={helpShown}
        onShow={showHelp}
        partsTitle={HELP_TITLE}
        parts={
          onMission
            ? missionHelpParts(records)
            : testsOn
              ? SUITE_HELP_PARTS
              : tacticsOn
                ? TACTICS_HELP_PARTS
                : editing
                  ? EDITOR_HELP_PARTS
                  : HELP_PARTS
        }
        groupsTitle={HELP_MARKS_TITLE}
        groups={helpAi === null || helpShown === null ? [] : helpGroups(helpAi)}
        sectionsOf={onMission ? missionSwitchHelp : switchHelp}
        testId="sim2-help"
      />
    </div>
  );
  const closeControl = (
    <CloseControl
      testId="simulator-v2-close"
      title={
        plays !== null
          ? 'Leave the Tactical combat'
          : onMission
            ? closeTitleOf(mission.does === 'watch' ? mission : {})
            : 'Back to the Main menu'
      }
      escape={false}
      onClose={leave}
    />
  );
  const switches = reading ? <ViewSwitches options={options} onPress={setOptions} onHelp={showHelp} /> : null;
  /** Layout, Panel: steps the Combat panel through wide, narrow, and hidden. */
  const panelButton = (
    <Button
      testId="sim2-panel"
      sound="select"
      shortcut={PANEL_KEY}
      disabledReason={
        combatOpen ? null : cataloguing ? 'The Piece catalogue is open' : 'The Map editor is open'
      }
      onClick={() => {
        setOptions({ panel: nextPanelChoice(options.panel) });
      }}
    >
      {panelButtonLabel(options.panel)}
    </Button>
  );

  return (
    <main
      className="simulator simulator-v2"
      data-testid={
        onMission
          ? 'mission-fight'
          : testsOn
            ? 'test-suite'
            : tacticsOn
              ? 'tactics-simulator'
              : 'combat-simulator-v2'
      }
    >
      {/* CSIM2, Layout: one row of controls, two lines high, whose controls stand in stacks of two. */}
      {mission !== null ? (
        // CSIM2, Mission screen: it has fewer controls, which fit two lines in the Reference window.
        <div className="sim2-bar sim2-bar-mission">
          <h1 className="sim2-mission-title" title={missionSiteTitleText(mission.title)}>
            {mission.title.name}
            {mission.does === 'play' || mission.shortName === undefined ? null : (
              <span className="watched-name">{mission.shortName}</span>
            )}
          </h1>
          <div className="sim2-line">
            {runControls?.play}
            <div className="sim2-line sim2-line-end">
              {wallsButton}
              {lookButton}
              {roofsButton}
              {crownsButton}
              {resetViewButton}
              {gridCheckbox}
              {helpControl}
              {closeControl}
            </div>
          </div>
          <div>{runControls?.time}</div>
          <div className="sim2-line" data-testid="sim2-run" data-stage={tactical?.stage}>
            {runControls?.steps}
            <div className="sim2-line sim2-line-end">
              {switches}
              {panelButton}
            </div>
          </div>
        </div>
      ) : (
        <div className="sim2-bar">
          <div className="sim2-stack">
            <h1>
              {testsOn ? 'Tactical AI test suite' : tacticsOn ? 'Tactics simulator' : 'Combat simulator V2'}
            </h1>
            {/* Run controls, Time line: under the title. */}
            {runControls?.time}
          </div>
          {/* CSIM2, Layout, Run controls: shown while the Combat panel shows the fight or its end. */}
          {runControls === null ? null : (
            <div className="sim2-stack sim2-run" data-testid="sim2-run" data-stage={tactical?.stage}>
              {runControls.play}
              {/* Run controls: in the fight and at its end, also while it runs, a button for each step moves the slider of
                the replay, and at the latest moment of the fight the two smallest let the fight go on. */}
              {runControls.steps}
            </div>
          )}
          {/* TSIM, Layout: the Combat map, the Map editor, and the Piece catalogue are not offered, since a Drill brings
            its Combat map, and so does a fight of the Tactical AI test suite. */}
          {ownGround ? null : (
            <>
              {/* Layout, Combat map: its name over that of its Mission, as high as the two lines of the row. It opens
                Map selection. While a Tactical combat is under way it is disabled, and narrow, since the Run controls
                take its room. */}
              <button
                type="button"
                className={`btn btn-plain sim2-map${tactical === null ? '' : ' sim2-map-narrow'}`}
                data-testid="sim2-map"
                data-map={map?.id}
                data-sound="select"
                disabled={tactical !== null}
                title={
                  tactical === null
                    ? `${map?.name ?? ''} · ${mapMission}. Select another Combat map`
                    : `${map?.name ?? ''} · ${mapMission}. A Tactical combat is under way on this Combat map`
                }
                onClick={(event) => {
                  event.currentTarget.blur();
                  setDialog('maps');
                }}
              >
                <span className="sim2-map-name" data-testid="sim2-map-name">
                  {map?.name ?? 'No Combat map'}
                </span>
                <span className="sim2-map-mission" data-testid="sim2-map-mission">
                  {map === null ? '' : mapMission}
                </span>
              </button>
              {/* PCAT, Opening the Piece catalogue: a stack of two with the button of the Map editor. */}
              <div className="sim2-stack">
                <Button
                  testId="sim2-edit-map"
                  sound="select"
                  shortcut={EDIT_MAP_KEY}
                  disabledReason={tactical === null ? null : 'A Tactical combat is under way'}
                  onClick={toggleEditor}
                >
                  {editMapButtonLabel(editing)}
                </Button>
                <Button
                  testId="sim2-catalogue"
                  sound="select"
                  shortcut={CATALOGUE_KEY}
                  disabledReason={tactical === null ? null : 'A Tactical combat is under way'}
                  onClick={toggleCatalogue}
                >
                  {catalogueButtonLabel(cataloguing)}
                </Button>
              </div>
            </>
          )}
          <div className="sim2-stack">
            {wallsButton}
            {lookButton}
          </div>
          {/* Layout, Roofs and Crowns: each hides and shows what stands over the ground, the one apart from the other. */}
          <div className="sim2-stack">
            {roofsButton}
            {crownsButton}
          </div>
          <div className="sim2-stack sim2-stack-right">
            <div className="sim2-stack-row sim2-corner">
              {/* CSIM2, Layout, Reset view: in the first line of the last stack, where the row has room for it. */}
              {resetViewButton}
              {/* CSIM2, Layout, Voxels: draws the outline of every Voxel of the Pieces and of the bodies. */}
              <label
                className="inline"
                title={
                  cataloguing
                    ? 'The Piece catalogue has its own Voxel outlines checkbox'
                    : 'Outline every Voxel of each Piece and of the body of each Combatant, in their Side colour'
                }
              >
                <input
                  type="checkbox"
                  data-testid="sim2-voxels"
                  checked={voxelsShown}
                  disabled={cataloguing}
                  onChange={(event) => {
                    setOptions({ voxelsShown: event.target.checked });
                    event.currentTarget.blur();
                  }}
                />
                <span>Voxels</span>
              </label>
              {/* CSIM2, Layout, Grid: the checkbox that shows and hides the grid of Tiles. */}
              {gridCheckbox}
              {/* CSIM2, Layout, Screen limit: the checkbox that sets the Screen limit. */}
              <label className="inline" title={`${SCREEN_LIMIT_TOOLTIP} · Shortcut: ${SCREEN_LIMIT_KEY}`}>
                <input
                  type="checkbox"
                  data-testid="sim2-screen-limit"
                  checked={screenLimited}
                  onChange={(event) => {
                    void setSetting(SCREEN_LIMIT_SETTING, event.target.checked);
                    event.currentTarget.blur();
                  }}
                />
                <span>{SCREEN_LIMIT_SHORT_LABEL}</span>
              </label>
              {/* CSIM2, Layout, Help: at the right end of the row of controls, beside the close control. Both stand in
                the first line of the stack, so that the Panel button below ends where the close control does. */}
              {helpControl}
              {closeControl}
            </div>
            <div className="sim2-stack-row">
              {switches}
              {/* CSIM2, Layout, Panel: steps the Combat panel through wide, narrow, and hidden. */}
              {panelButton}
            </div>
          </div>
        </div>
      )}

      <div className="simulator-v2-body">
        <div className="map-column">
          {/* CSIM2, Symbols: what each side as a whole is commanded to do, in one line above the Map view. */}
          {reading ? (
            <div className="sim2-sides" data-testid="sim2-sides">
              <SideLine command={sideCommand(shownState, 'agents', knowledge)} testId="sim2-side" />
              {/* Phase: whose it is, and the button that ends it, in a Turn-based Tactical combat. */}
              {shownState.turn === null || tactical === null ? null : (
                <span className="sim2-phase" data-testid="sim2-phase">
                  <strong
                    className="sim2-phase-line"
                    data-testid="combat-round-phase"
                    style={{ color: MAP_PALETTE.areas[shownState.turn.side] }}
                  >
                    {phaseLine(shownState)}
                  </strong>
                  {testsOn ? null : (
                    <Button
                      testId="combat-end-phase"
                      keyHint={END_PHASE_KEY}
                      tooltip="The other side acts next. What the Combatants have left of their time is for Reaction shots"
                      disabledReason={
                        rewound ? 'An earlier moment of the fight shows' : endPhaseDisabledReason(tactical)
                      }
                      onClick={endPhase}
                    >
                      End Phase
                    </Button>
                  )}
                </span>
              )}
              {/* CSIM2, Mission screen: what the Enemies are commanded to do, the Agents' side does not know. */}
              {agentsOnly ? null : (
                <SideLine command={sideCommand(shownState, 'enemies', knowledge)} testId="sim2-side" />
              )}
            </div>
          ) : null}
          <section className="map-view" aria-label="Map view">
            {catalogue !== null ? (
              // PCAT, Opening the Piece catalogue: the Map view shows what the Show select says.
              <MapView
                shown={{
                  id: catalogue.id,
                  map: catalogue.map,
                  cutWalls,
                  look,
                  roofs: roofsShown,
                  crowns: crownsShown,
                  grid: gridShown,
                  editing: false,
                  marks: NO_MARKS,
                  acting: true,
                  boxing: false,
                  combat: catalogue.combat,
                  outlines: catalogue.outlines,
                  lookAt: catalogue.lookAt,
                }}
                scene={scene}
                onPointer={onPointer}
              />
            ) : map === null || shownMap === null ? (
              onMission ? (
                <p className="map-view-message muted">The Tactical combat is being set up.</p>
              ) : (
                <p className="map-view-message warning-text">The Game build has no CombatMap.</p>
              )
            ) : (
              <MapView
                shown={{
                  id: map.id,
                  map: shownMap,
                  cutWalls,
                  look,
                  roofs: roofsShown,
                  crowns: crownsShown,
                  grid: gridShown,
                  // MAPED, Regions: a Region is marked on any Combat map, so the pointer is read while the Map
                  // editor is open; the Map view outlines the Region in Accent while it is.
                  editing,
                  region: editing ? marked : null,
                  marks,
                  acting: showing,
                  // Orders by pointer, Selection box: while the checkbox is on, a drag draws a Selection box.
                  boxing: fighting && ordersByPointerOn,
                  combat: drawnCombat,
                  outlines: mapOutlines,
                  lookAt: null,
                  camera: recorded.camera,
                  startingAreas: hidesEnemies ? 'agents' : true,
                }}
                scene={scene}
                onPointer={onPointer}
              />
            )}
            {/* CSIM2, PoV view: in the bottom right corner of the Map view, or over the whole of it. */}
            {reading && povOn && map !== null && shownMap !== null ? (
              <PovView
                ground={{ id: map.id, map: shownMap, look, grid: gridShown }}
                shown={pov}
                message={povText}
                heading={
                  actor === null || actorHidden
                    ? null
                    : { name: actor.name, side: actor.side, doing: doingLine(shownState, actor) }
                }
                shot={
                  coneAimsAt === null || cone === null ? null : spreadConeLabel(cone.spread, cone.hitChance)
                }
                progress={actor === null || actorHidden ? null : shotProgress(shownState, actor)}
                outlines={povOutlines}
                voxelsOfFire={fireVoxels}
                lineOfFire={options.voxelsOfFireOn}
                onLineOfFire={() => {
                  setOptions({ voxelsOfFireOn: !options.voxelsOfFireOn });
                }}
                aimCircles={options.aimCirclesOn}
                onAimCircles={() => {
                  setOptions({ aimCirclesOn: !options.aimCirclesOn });
                }}
                enlarged={options.povEnlarged}
                onEnlarge={() => {
                  setOptions({ povEnlarged: !options.povEnlarged });
                }}
                onClose={() => {
                  setOptions({ povOn: false });
                }}
              />
            ) : null}
            {/* CSIM2, Layout: the Music control at the bottom right corner of the Map view. */}
            {musicShown ? <MusicControl snapshot={snapshot} over="map-view" testIdPrefix="sim2-" /> : null}
            {/* CSIM2, Layout: the legend, at the left side of the Map view. Its heading collapses and expands it. It is
                not there while it has nothing to name, e.g. over one kind of Piece of the Piece catalogue. */}
            {legend.length === 0 && !reading ? null : (
              <div className="map-legend" data-testid="map-legend">
                <button
                  type="button"
                  className="map-legend-heading"
                  data-testid="map-legend-heading"
                  data-sound="select"
                  aria-expanded={legendExpanded}
                  title={`${legendExpanded ? 'Collapse' : 'Expand'} the legend (${LEGEND_KEY})`}
                  onClick={(event) => {
                    setOptions({ legendExpanded: !legendExpanded });
                    event.currentTarget.blur();
                  }}
                >
                  {legendHeading(legendExpanded)}
                </button>
                {legendExpanded ? (
                  <ul data-testid="map-legend-entries" aria-label="Legend">
                    {legend.map((entry) => (
                      <li key={entry.key}>
                        <span
                          className={`map-legend-colour${entry.striped === true ? ' map-legend-striped' : ''}${entry.dark === true ? ' map-legend-dark' : ''}${entry.line === null ? '' : ` map-legend-line map-legend-line-${entry.line}`}`}
                          style={{ color: entry.colour, opacity: entry.opacity }}
                        />
                        {entry.name}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {legendExpanded && reading ? (
                  <div className="map-legend-symbols">
                    <div>
                      {/* CSIM2, Layout: the legend names the symbol of each Task. */}
                      {taskSymbolsOn ? (
                        <ul data-testid="map-legend-tasks" aria-label="Task symbols">
                          {TASKS.map((task) => (
                            <li key={task}>
                              <SymbolIcon symbol={TASK_SYMBOLS[task]} />
                              {TASK_NAMES[task]}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {/* Symbols: what the colour of a Task symbol tells. */}
                      {taskSymbolsOn ? (
                        <ul data-testid="map-legend-symbol-looks" aria-label="Looks of a Task symbol">
                          {SYMBOL_LOOKS.map((look) => (
                            <li key={look.key}>
                              <SymbolIcon
                                symbol={look.symbol}
                                style={{ color: look.colour, opacity: look.opacity }}
                              />
                              {look.name}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                    <div>
                      {/* Symbols: what holds a Combatant back, whose symbol stands in place of that of its Task. */}
                      {taskSymbolsOn ? (
                        <ul
                          data-testid="map-legend-held-back"
                          aria-label="Symbols of what holds a Combatant back"
                        >
                          {HELD_BACK_LOOKS.map((held) => (
                            <li key={held.key}>
                              <SymbolIcon symbol={held.symbol} style={{ color: held.colour }} />
                              {held.name}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {/* Strain bars, and What each side knows: the colour of each bar, and the mark of a Contact. */}
                      {strainBarsOn || contactsOn || timeLeftBars ? (
                        <ul data-testid="map-legend-bars" aria-label="Bars and Contacts">
                          {/* Phases: the bar of the Time left stands under the Health bar. */}
                          {timeLeftBars ? (
                            <li>
                              <span
                                className="map-legend-colour map-legend-bar"
                                style={{ color: TIME_LEFT_LOOK.colour }}
                              />
                              {TIME_LEFT_LOOK.name}
                            </li>
                          ) : null}
                          {(strainBarsOn ? BAR_LOOKS : []).map((bar) => (
                            <li key={bar.key}>
                              <span
                                className="map-legend-colour map-legend-bar"
                                style={{ color: bar.colour }}
                              />
                              {bar.name}
                            </li>
                          ))}
                          {contactsOn ? (
                            <li>
                              <SymbolIcon symbol="question" />
                              Contact
                            </li>
                          ) : null}
                        </ul>
                      ) : null}
                      {/* CSIM2, Layout: the legend shows the Exposure symbol at three severities. */}
                      {exposureSymbolsOn ? (
                        <ul data-testid="map-legend-exposure" aria-label="Exposure symbols">
                          {EXPOSURE_LEGEND.map((severity) => (
                            <li key={severity}>
                              <SymbolIcon
                                symbol="triangle"
                                style={{
                                  color: dangerScaleHex(severity),
                                  opacity: exposureOpacity(severity),
                                }}
                              />
                              Exposure: severity {severity}%
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </section>
          {/* TSUITE, Fight: the whole fight under the Map view, whatever the Combat panel shows. */}
          {watched === null || tactical === null || shownState === null || fightCourse === null ? null : (
            <FightTimeline
              fight={watched.fight}
              result={watched.result}
              unwatchable={unwatchable}
              shots={watched.record?.shots ?? NO_SHOTS}
              events={events}
              flags={recorded.flags}
              onFlag={recorded.showFlag}
              course={fightCourse}
              time={shownState.time}
              end={tactical.time}
              onSeek={seekByHand}
              onEvent={pressEvent}
              link={() =>
                `${window.location.origin}${window.location.pathname}${testFightAddress(watched.fight, shownState.time)}`
              }
            />
          )}
          {recorded.timeline}
        </div>

        {/* MAPED, Opening the Map editor: while it is open, its panel stands at the right side of the Map view. */}
        {editing && map !== null && history !== null ? (
          <CombatMapEditorPanel
            map={map}
            custom={custom}
            pieces={pieces}
            brushes={brushes}
            brush={brushId}
            settings={brushSettings}
            findField={findField}
            recent={recent}
            onRecent={selectRecent}
            regionPart={
              // MAPED, Regions: the Region part, while a Region is marked or a Paste is under way.
              marked !== null || pasted !== null ? (
                <RegionPart
                  region={marked}
                  custom={custom}
                  actsOn={actsOn}
                  onActsOn={(part, on) => {
                    setActsOn((before) => ({ ...before, [part]: on }));
                  }}
                  fillBlocked={fillBlocked}
                  turnBlocked={turnBlocked}
                  stamp={stamp !== null}
                  pasting={pasted !== null}
                  onCopy={copyRegion}
                  onCut={cutRegion}
                  onDelete={deleteRegion}
                  onFill={fillRegion}
                  onTurn={turnRegion}
                  onMirror={mirrorRegion}
                  onPaste={startPaste}
                >
                  <RegenerateControls
                    biomes={biomes}
                    custom={custom}
                    marked={marked !== null}
                    make={make}
                    biome={regionBiome}
                    onMake={setMake}
                    onBiome={setRegenerateBiome}
                    onRegenerate={regenerateRegion}
                  />
                </RegionPart>
              ) : null
            }
            checks={mapChecks(map, pieces)}
            measures={measures}
            canUndo={canUndo(history)}
            canRedo={canRedo(history)}
            onBrush={selectBrush}
            onGroup={selectBrushGroup}
            onVariant={(variant) => {
              setBrushSettings((settings) =>
                settingsWithVariant(settings, brushOf(brushes, brushId), variant, pieces),
              );
            }}
            onRoofMaterial={(material) => {
              setBrushSettings((settings) => ({
                ...settings,
                roofMaterial: material,
              }));
            }}
            onTurn={turnBrush}
            onNew={() => {
              add(newCustomMap(builtIn, customs));
            }}
            onGenerate={() => {
              setDialog('generate');
            }}
            onDuplicate={() => {
              add(duplicateMap(map, builtIn, customs));
            }}
            onDelete={() => {
              void askToConfirm({
                title: `Delete ${map.name}?`,
                body: 'The Custom Combat map is removed for good.',
                confirm: 'Delete',
                irreversible: true,
              }).then((confirmed) => {
                if (confirmed) {
                  store(customs.filter((item) => item.id !== map.id));
                  // MAPED, Map controls, Delete: the select then shows its first Combat map.
                  show(builtIn[0]?.id ?? '');
                }
              });
            }}
            onRename={(name) => {
              if (!nameIsFree(name, map, builtIn, customs)) {
                return false;
              }
              change({ ...map, name });
              return true;
            }}
            onResize={(width, height) => {
              change(resizedCombatMap(map, pieces, width, height));
            }}
            onUndo={undo}
            onRedo={redo}
            onExport={() => {
              setDialog('export');
            }}
            onImport={() => {
              setDialog('import');
            }}
            tryItBlocked={mapValid ? null : 'This Combat map is not valid'}
            onTryIt={tryIt}
          />
        ) : null}

        {/* PCAT, Opening the Piece catalogue: while it is open, its panel stands in the place of the Combat panel. */}
        {catalogue?.panel ?? null}

        {/* CSIM2, Combat panel: it stands at the right side of the Map view, unless the Panel button hides it. */}
        {combatOpen && options.panel !== 'hidden' && map !== null ? (
          <CombatPanel
            setup={setup}
            wide={
              tactical === null
                ? !ownGround || (tacticsOn && tacticsOptions.setupTab === 'archetypes')
                : tacticsOn && tactical.stage !== 'placement' && tacticsOptions.tab === 'archetypes'
            }
            state={panelState}
            shown={panelShown}
            mission={
              plays === null || tactical === null
                ? undefined
                : {
                    knows: agentsOnly ? 'agents' : null,
                    opponents: tactical.combatants.filter(({ side }) => side === 'enemies').length,
                    onLeave: leave,
                  }
            }
            logLines={linesRead}
            pressedLine={pressed}
            onPressLine={(line) => {
              // Log lines: pressing a line marks the Combatants it names, and pressing it again takes the marks away.
              setPressedLine(
                fight === null || pressed === line.index || line.combatants.length === 0
                  ? null
                  : { number: fight.number, index: line.index },
              );
              if (ended || rewound) {
                seekByHand(line.time);
              }
            }}
            selected={selected}
            selection={selection}
            waitingUseExplosiveLine={
              tactical === null || selected === null || waitingUseExplosive?.number !== fight?.number
                ? null
                : waitingUseExplosiveLine(tactical, waitingUseExplosive?.useExplosive ?? null, selected)
            }
            weaponName={weaponName}
            rejection={rejection}
            goToReadout={path === null || path.tiles.length === 0 ? null : goToLine(path.time, path.timeLeft)}
            blastReadout={blast?.readout ?? null}
            outlookReadout={
              shownState === null || outlook === null || actorId === null || !actorAble
                ? null
                : outlookLines(shownState, actorId, outlook, outlookShots)
            }
            outlookHeading={
              actorSide === null || outlookX === null || outlookY === null
                ? null
                : outlookHeading(actorSide, { x: outlookX, y: outlookY })
            }
            narrow={options.panel === 'narrow'}
            sight={{
              sightOf,
              sightLinesOn,
              aimLinesOn,
              onSightOf: (choice) => {
                setOptions({ sightOf: choice });
              },
              onSightLines: (on) => {
                setOptions({ sightLinesOn: on });
              },
              onAimLines: (on) => {
                setOptions({ aimLinesOn: on });
              },
              spreadConeOn,
              onSpreadCone: (on) => {
                setOptions({ spreadConeOn: on });
              },
              povOn,
              onPov: (on) => {
                setOptions({ povOn: on });
              },
              ordersByPointerOn,
              onOrdersByPointer: (on) => {
                setOptions({ ordersByPointerOn: on });
              },
              stepType,
              onStepType: setStepType,
              shotType: shotTypeInForce(actor, shotType),
              onShotType: (next) => {
                setShotType(next);
                setStrikeMarked(false);
              },
              strikeMarked,
              onStrikeMark: () => {
                setStrikeMarked(true);
              },
              explosiveMarked: explosiveWith,
              // Pressing the button of the marked Explosive again takes the mark away.
              onExplosiveMark: (explosive) => {
                setPointerMark(explosiveWith === explosive ? NO_POINTER_MARK : { explosive, stance: null });
              },
              stanceMarked: stanceWith,
              onStanceMark: (stance) => {
                setPointerMark(stanceWith === stance ? NO_POINTER_MARK : { explosive: null, stance });
              },
              unsteadiness: actorBody?.unsteadiness ?? null,
              ownOutlook,
              folded: {
                agents: options.agentsFolded,
                enemies: options.enemiesFolded,
              },
              partsFolded: {
                sides: options.sidesFolded,
                selected: options.selectedFolded,
                strain: options.strainFolded,
              },
              onPartFold: (part, folded) => {
                setOptions(
                  part === 'sides'
                    ? { sidesFolded: folded }
                    : part === 'selected'
                      ? { selectedFolded: folded }
                      : { strainFolded: folded },
                );
              },
              strain,
              knowledge,
              onKnowledge: (choice) => {
                setOptions({ knowledge: choice });
              },
              contactsOn,
              onContacts: (on) => {
                setOptions({ contactsOn: on });
              },
              strainBarsOn,
              onStrainBars: (on) => {
                setOptions({ strainBarsOn: on });
              },
              onFold: (side, folded) => {
                setOptions(side === 'agents' ? { agentsFolded: folded } : { enemiesFolded: folded });
              },
              taskSymbolsOn,
              exposureSymbolsOn,
              goToMarksOn,
              outlinesOn,
              onTaskSymbols: (on) => {
                setOptions({ taskSymbolsOn: on });
              },
              onExposureSymbols: (on) => {
                setOptions({ exposureSymbolsOn: on });
              },
              healthBarsOn,
              onHealthBars: (on) => {
                setOptions({ healthBarsOn: on });
              },
              namesOn,
              onNames: (on) => {
                setOptions({ namesOn: on });
              },
              logExpanded: options.logExpanded,
              onLogExpanded: (expanded) => {
                setOptions({ logExpanded: expanded });
              },
              onGoToMarks: (on) => {
                setOptions({ goToMarksOn: on });
              },
              jobsOn,
              onJobs: (on) => {
                setOptions({ jobsOn: on });
              },
              fireTeamsOn,
              onFireTeams: (on) => {
                setOptions({ fireTeamsOn: on });
              },
              tacticianMarksOn,
              onTacticianMarks: (on) => {
                setOptions({ tacticianMarksOn: on });
              },
              onOutlines: (on) => {
                setOptions({ outlinesOn: on });
              },
            }}
            tactics={
              testsOn
                ? {
                    tabs: (
                      <PanelTabs
                        testId="suite"
                        tabs={SUITE_TABS}
                        current={suite.tab}
                        onTab={(tab) => {
                          setSuiteOptions({ tab });
                        }}
                      />
                    ),
                    tab:
                      suite.tab === 'tests' ? (
                        testsTab
                      ) : suite.tab === 'tactician' && shownState !== null ? (
                        <TacticianTab state={shownState} onSelectTeam={selectTeam} />
                      ) : null,
                    watched: (
                      <FightOutcome
                        result={watched?.result ?? null}
                        unwatchable={unwatchable}
                        shots={watchedShots}
                        events={events}
                        onEvent={pressEvent}
                      />
                    ),
                  }
                : !tacticsOn
                  ? undefined
                  : {
                      tabs: (
                        <PanelTabs
                          testId="tsim"
                          tabs={TACTICS_TABS}
                          current={tacticsOptions.tab}
                          onTab={(tab) => {
                            setTacticsOptions({ tab });
                          }}
                        />
                      ),
                      tab:
                        tacticsOptions.tab === 'fight' ||
                        tactical === null ||
                        shownState === null ? null : tacticsOptions.tab === 'tactician' ? (
                          <TacticianTab state={shownState} onSelectTeam={selectTeam} />
                        ) : tacticsOptions.tab === 'values' ? (
                          valuesTab
                        ) : (
                          archetypesTab
                        ),
                    }
            }
            onSelect={selectWith}
            onMenu={openMenu}
            onRotate={rotate}
            onBegin={begin}
            onRandomize={place}
            onBackToSetup={drop}
            onInput={(input) => {
              act(input, true);
            }}
            onInputs={(inputs) => {
              actAll(inputs);
            }}
            onEndCombat={endCombat}
            onSeek={seekByHand}
            onNewCombat={drop}
            {...recorded.panel}
          />
        ) : null}
      </div>

      {/* CSIM2, Combatant menu: PoV selects the Combatant and opens the PoV view on it, or closes it. What it tells
          besides goes by the state shown, so it keeps up with the fight and with the replay. */}
      {menu === null || menuOf === null || shownState === null ? null : (
        <CombatantMenu
          at={menu.at}
          name={menuOf.name}
          doing={doingNotes(shownState, menuOf)}
          carried={carriedLines(shownState, menuOf, {
            weapon: weaponName,
            armor: (id) => content?.armors.find((armor) => armor.id === id)?.name ?? id,
          })}
          effects={effectsOn(
            shownState,
            menuOf,
            strain?.find((each) => each.combatant === menuOf.id),
          )}
          phase={recorded.asSeen ? null : phaseNotes(shownState, menuOf)}
          entries={[
            povOn && selected === menuOf.id
              ? {
                  id: 'pov',
                  label: 'Close PoV',
                  tooltip: `Close the PoV view (${POV_KEY})`,
                  press: () => {
                    setOptions({ povOn: false });
                  },
                }
              : {
                  id: 'pov',
                  label: 'PoV',
                  tooltip:
                    'Show the fight over the weapon of this Combatant, with the Firing cone of their shot as they aim',
                  press: () => {
                    select(menuOf.id);
                    setOptions({ povOn: true });
                  },
                },
          ]}
          onClose={() => {
            setMenu(null);
          }}
        />
      )}
      {dialog === 'maps' ? (
        <CombatMapSelection
          groups={mapGroups}
          pieces={pieces}
          shown={map?.id ?? null}
          onUse={({ map: used, mission: fought }, withEnemies) => {
            show(used.id);
            if (withEnemies && fought !== null && setupContent !== null && shownTeams !== null) {
              setTeams({
                ...shownTeams,
                enemies: { team: fought.id, rows: rowsOfTeam(setupContent, fought.id) },
              });
            }
            setDialog(null);
          }}
          onClose={() => {
            setDialog(null);
          }}
        />
      ) : null}
      {dialog === 'export' && map !== null ? (
        <ExportMapDialog
          text={combatMapText(map)}
          onClose={() => {
            setDialog(null);
          }}
        />
      ) : null}
      {dialog === 'import' ? (
        <ImportMapDialog
          onImport={(text) => {
            const read = combatMapOfText(text, 'imported', pieces);
            if (!read.ok) {
              return read.message;
            }
            add(customMapFrom(read.map, read.map.name, builtIn, customs));
            setDialog(null);
            return null;
          }}
          onClose={() => {
            setDialog(null);
          }}
        />
      ) : null}
      {dialog === 'generate' ? (
        <GenerateMapDialog
          biomes={biomes}
          pieces={pieces}
          opening={openingValues(lastGeneration, biomes)}
          onGenerated={(generated, values) => {
            // MAPED, Generate dialog: the Draft kept becomes a new Custom Combat map, which the Map editor shows.
            setLastGeneration(values);
            setRegenerateBiome(null);
            add(customMapFrom(generated.map, generated.map.name, builtIn, customs));
            setDialog(null);
          }}
          onClose={() => {
            setDialog(null);
          }}
        />
      ) : null}
    </main>
  );
}
