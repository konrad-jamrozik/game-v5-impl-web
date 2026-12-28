/**
 * The Game rules of the Mechanics family, assembled behind the GameRules seam that the engine subsystems use.
 */
import { produce } from 'immer';
import type { GdrCatalog } from '../gdr/index.ts';
import { EngineDefect } from '../kernel/index.ts';
import { GAME_BUILD } from './game-build.ts';
import {
  autoResolvedSetupSeedOf,
  checkPlayedCombat,
  fightMission,
  fightMissionQuickly,
  missionFights,
  quickBuildOf,
  resultOfReport,
  setupSeedOfMission,
  tacticalBuildOf,
} from './mechanics/missions/mission-fight.ts';
import { aimSpreads, hitCounts, shotPicture, volleys } from './mechanics/combat-v2/shooting.ts';
import {
  advanceTacticalCombat,
  applyTacticalInput,
  startTacticalCombat,
  tacticalOutlook,
  tacticalPath,
  bodyVoxelsOf,
  exposures,
  pieceBreaking,
  pieceVoxels,
  sightLines,
  tacticalBlast,
  tacticalBodies,
  tacticalShots,
  tacticalStateAt,
  tacticalStrain,
  tacticalVoxelsOfFire,
  sightTiles,
} from './mechanics/combat-v2/tactical-combat.ts';
import { issue, type TacticalCombatState } from './mechanics/combat-v2/tactical-state.ts';
import {
  quickCombatRatingsOf,
  quickCombatReportOf,
  quickCombatTotalsOf,
} from './mechanics/quick-combat/quick-combat-report.ts';
import { isRejection, type Rejection } from './result.ts';
import { checkGameAction } from './actions/actions.ts';
import { advanceTurnOf, applyActionTo, checkAdvanceTurn } from './play.ts';
import { playPrologue } from './prologue/prologue.ts';
import type { ConfigurationValueDescriptor, GameRules } from './rules.ts';
import { createCampaignState } from './state/create.ts';
import { checkInvariants } from './state/invariants.ts';
import type { CampaignState } from './state/types.ts';
import {
  articleForTermView,
  availableActionsView,
  compendiumArticlesView,
  campaignConfigurationView,
  currentLiveWorldStateView,
  currentRetiredWorldStateView,
  estimateTeamProgressGain,
  gameDataView,
  combatSimulatorContentView,
  historyView,
  initiativeOperationLevelsView,
  inspectCampaignState,
  placeInPlay,
  previewDeployment,
  previewEquipment,
  revealedCompendiumView,
  tutorialBubblesView,
  revealedLeadsView,
  turnReportView,
  worldStateChanges,
} from './views/views.ts';

function isWholeAtLeastZero(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export { advanceTurnOf, applyActionTo };

/** ECON, Campaign configuration values, and TURN, Prologue: all are fixed after creation. */
const CONFIGURATION_VALUES: readonly ConfigurationValueDescriptor[] = [
  {
    key: 'startingMoney',
    name: 'Starting money',
    adjustable: false,
    permitted: 'A whole number of money of at least 0',
    isPermitted: isWholeAtLeastZero,
  },
  {
    key: 'startingFunding',
    name: 'Starting funding',
    adjustable: false,
    permitted: 'A whole number of money of at least 0',
    isPermitted: isWholeAtLeastZero,
  },
  {
    key: 'prologue',
    name: 'Prologue',
    adjustable: false,
    // TURN, Prologue: only the preset sets it, e.g. 1 in the Showcase preset.
    presetOnly: true,
    permitted: '0 or 1',
    isPermitted: (value) => value === 0 || value === 1,
  },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function createGameRules(gdrs: GdrCatalog): GameRules<CampaignState> {
  // TCOMBAT and TAI: what a Tactical combat reads of the Game build, formed now, so that a CombatMap that is not a valid
  // Combat map is reported when the game starts.
  const { content: tactical, maps: combatMaps } = tacticalBuildOf(gdrs);
  const quick = quickBuildOf(gdrs);
  /** QCOMBAT: one Quick combat, or many of the same two sides; undefined for any other tool. */
  const quickCombats = (tool: string, args: unknown): unknown => {
    if (tool === 'fightQuickCombat') {
      return quickCombatReportOf(quick, gdrs.missionSiteArchetypes, args);
    }
    if (tool === 'fightQuickCombats') {
      const { setup, count } = (args ?? {}) as { setup?: unknown; count?: unknown };
      return quickCombatTotalsOf(quick, setup, count);
    }
    return undefined;
  };
  // TCOMBAT, Tactical combat in the Session API: a state is handed out frozen, so that it comes back with no copy and
  // no check.
  const handedOut = (value: TacticalCombatState | Rejection): TacticalCombatState | Rejection =>
    isRejection(value) ? value : issue(value, tactical);
  return {
    gameBuild: GAME_BUILD,
    presets: gdrs.campaignConfigurations.map((preset) => ({
      id: preset.id,
      name: preset.name,
      values: {
        startingMoney: preset.startingMoney,
        startingFunding: preset.startingFunding,
        prologue: preset.prologue,
      },
    })),
    defaultPresetId: gdrs.configurationParameters.defaultPreset,
    configurationValues: CONFIGURATION_VALUES,

    createCampaign: ({ configuration, seed, setup }) => {
      const prologue = configuration['prologue'] ?? 0;
      const initial = createCampaignState(
        {
          startingMoney: configuration['startingMoney'] ?? 0,
          startingFunding: configuration['startingFunding'] ?? 0,
          prologue,
        },
        seed,
        gdrs,
      );
      // TURN, Prologue: with 1, campaign creation continues from the initial Campaign state.
      const created = prologue === 1 ? playPrologue(initial, gdrs) : initial;
      // CONFIG, Campaign setup seed: the Campaign records the setup it was created with.
      return setup === undefined ? created : { ...created, setup };
    },
    setupOf: (state) => state.setup ?? null,
    applyAction: (state, record) => applyActionTo(state, record, gdrs),
    checkAction: (state, record) => checkGameAction(state.world.current, record, gdrs),
    checkAdvanceTurn,
    missionCombats: ({ world }) =>
      missionFights(world.current, gdrs).map((fight) => ({
        mission: fight.mission.id,
        setupSeed: setupSeedOfMission(world.current, fight, gdrs),
      })),
    missionCombatsBefore: ({ world }) =>
      (world.history.turnReport?.tacticalCombats ?? []).flatMap((report) =>
        report.setupSeed === null
          ? []
          : [
              {
                mission: report.mission,
                setupSeed: report.setupSeed,
                redoable: report.redoable,
                result: resultOfReport(report),
                ...(report.quick === undefined ? {} : { quick: report.quick }),
              },
            ],
      ),
    autoResolvedSetupSeed(setupSeed) {
      const own = autoResolvedSetupSeedOf(setupSeed);
      if (isRejection(own)) {
        throw new EngineDefect(`The Tactical setup seed of a Mission cannot be read: ${own.message}`);
      }
      return own;
    },
    checkPlayedCombat,
    fightTacticalCombat: (setupSeed) => fightMission(setupSeed, gdrs),
    fightQuickCombat: (setupSeed) => fightMissionQuickly(setupSeed, gdrs),
    advanceTurn(state, fought) {
      const byMission = new Map(fought.map((combat) => [combat.mission, combat]));
      return advanceTurnOf(state, gdrs, { fought: ({ mission }) => byMission.get(mission.id) });
    },
    checkInvariants: (state) => checkInvariants(state, gdrs),
    isEnded: (state) => state.world.current.ending !== null,

    isCampaignState(value): value is CampaignState {
      if (!isRecord(value) || !isRecord(value['configuration']) || !isRecord(value['world'])) {
        return false;
      }
      const { current, history } = value['world'];
      if (!isRecord(current) || !isRecord(history)) {
        return false;
      }
      return (
        typeof current['seed'] === 'string' &&
        typeof current['turn'] === 'number' &&
        typeof current['panicHundredths'] === 'number' &&
        isRecord(current['rng']) &&
        isRecord(current['agency']) &&
        ['agents', 'factions', 'investigations', 'missionSites', 'missions', 'enemies'].every((key) =>
          isRecord(current[key]),
        ) &&
        Array.isArray(current['randomOverrides']) &&
        Array.isArray(current['endingReasons']) &&
        Array.isArray(history['historyEntries']) &&
        Array.isArray(history['moneyAtStartOfTurn']) &&
        Array.isArray(history['moneyAtEndOfTurn']) &&
        isRecord(history['currentTurnStart']) &&
        Array.isArray(history['currentActions'])
      );
    },

    currentLiveWorldStateView: (state) => currentLiveWorldStateView(state, gdrs),
    currentRetiredWorldStateView: (state) => currentRetiredWorldStateView(state, gdrs),
    worldStateChanges: (before, after) => worldStateChanges(before, after, gdrs),
    campaignConfigurationView: (state) => campaignConfigurationView(state),
    turnReportView: (state) => turnReportView(state),
    historyView: (state) => historyView(state, gdrs),
    availableActionsView: (state) => availableActionsView(state, gdrs),
    inspect: (timeline) => inspectCampaignState(timeline),
    placeInPlay: (state) => placeInPlay(state),
    withConfiguration(state, configuration) {
      const same =
        Object.keys(configuration).length === Object.keys(state.configuration).length &&
        Object.entries(configuration).every(([key, value]) => state.configuration[key] === value);
      return same
        ? state
        : produce(state, (draft) => {
            draft.configuration = { ...state.configuration, ...configuration };
          });
    },
    extraPlayerQuery(state, query, args) {
      if (query === 'gameData') {
        return gameDataView(gdrs);
      }
      if (query === 'compendiumArticles') {
        return compendiumArticlesView(state, gdrs);
      }
      if (query === 'tutorialBubbles') {
        return tutorialBubblesView(state, gdrs);
      }
      if (query === 'articleForTerm' && isRecord(args)) {
        return articleForTermView(state, gdrs, args['text']);
      }
      if (query === 'previewDeployment' && isRecord(args)) {
        return previewDeployment(state, gdrs, args['missionSite'], args['agents']);
      }
      if (query === 'previewEquipment' && isRecord(args)) {
        return previewEquipment(state, gdrs, args['equipment'], args['agents']);
      }
      if (query === 'estimateTeamProgressGain' && isRecord(args)) {
        return estimateTeamProgressGain(state, gdrs, args['agents']);
      }
      throw new Error(`There is no query ${query}`);
    },
    extraDeveloperQuery(state, query) {
      if (query === 'initiativeOperationLevels') {
        return initiativeOperationLevelsView(gdrs);
      }
      if (query === 'revealedCompendium') {
        return revealedCompendiumView(state, gdrs);
      }
      if (query === 'revealedLeads') {
        return revealedLeadsView(state, gdrs);
      }
      throw new Error(`There is no developer query ${query}`);
    },
    developerTool(_state, tool, args) {
      const fought = quickCombats(tool, args);
      if (fought === undefined) {
        throw new Error(`There is no developer tool ${tool}`);
      }
      return fought;
    },
    combatSimulatorTool(tool, args) {
      if (tool === 'getContent') {
        return combatSimulatorContentView(gdrs);
      }
      const fought = quickCombats(tool, args);
      if (fought !== undefined) {
        return fought;
      }
      if (tool === 'rateSides') {
        return quickCombatRatingsOf(quick, gdrs.missionSiteArchetypes, args);
      }
      if (tool === 'getCombatMaps') {
        return combatMaps;
      }
      // TCOMBAT, Tactical combat in the Session API: none of them keeps anything.
      const given = (args ?? {}) as Record<string, unknown>;
      if (tool === 'getWeaponHandlings') {
        return tactical.handlings;
      }
      if (tool === 'getExplosives') {
        return tactical.explosives;
      }
      if (tool === 'getTacticalCombatParameters') {
        return tactical.rules;
      }
      if (tool === 'getTacticalAiParameters') {
        return tactical.ai;
      }
      if (tool === 'getAttributeParameters') {
        return tactical.attributes;
      }
      if (tool === 'getCombatantArchetypes') {
        return tactical.archetypes;
      }
      if (tool === 'getTacticalCombatTeams') {
        return tactical.teams;
      }
      if (tool === 'getTacticalDetectionParameters') {
        return tactical.detection;
      }
      if (tool === 'getTacticalStrainParameters') {
        return tactical.strain;
      }
      if (tool === 'getTacticalStrain') {
        return tacticalStrain(tactical, given['state']);
      }
      if (tool === 'getShotPicture') {
        return shotPicture(
          tactical,
          given['state'],
          given['shooter'],
          given['target'],
          given['spreads'],
          given['aimPoint'],
          given['fromHip'],
          given['trained'],
        );
      }
      if (tool === 'getAimSpreads') {
        return aimSpreads(
          tactical,
          given['handling'],
          given['parameters'],
          given['shooter'],
          given['ticks'],
          given['fromHip'],
        );
      }
      if (tool === 'getVolleys') {
        return volleys(
          tactical,
          given['handling'],
          given['parameters'],
          given['shooter'],
          given['shotType'],
          given['span'],
          given['lowered'],
        );
      }
      if (tool === 'getHitCounts') {
        return hitCounts(given['hitChances']);
      }
      if (tool === 'getPieceKinds') {
        return tactical.pieces.kinds;
      }
      if (tool === 'getPieceMaterials') {
        return tactical.pieces.materials;
      }
      if (tool === 'getBiomes') {
        return gdrs.biomes;
      }
      if (tool === 'getPieceVoxels') {
        return pieceVoxels(tactical, given['kind']);
      }
      if (tool === 'getTacticalBlast') {
        return tacticalBlast(tactical, given['state'], given['combatant'], given['explosive'], given['tile']);
      }
      if (tool === 'getBodyVoxels') {
        return bodyVoxelsOf(given['facing'], given['stance'], given['lean'], given['figure']);
      }
      if (tool === 'getPieceBreaking') {
        return pieceBreaking(
          tactical,
          given['combatMap'],
          given['broken'],
          given['point'],
          given['breachRadius'],
        );
      }
      if (tool === 'startTacticalCombat') {
        return handedOut(startTacticalCombat(tactical, args));
      }
      if (tool === 'applyTacticalInput') {
        return handedOut(applyTacticalInput(tactical, given['state'], given['input']));
      }
      if (tool === 'advanceTacticalCombat') {
        const each = given['each'];
        return handedOut(
          advanceTacticalCombat(
            tactical,
            given['state'],
            given['ticks'],
            undefined,
            typeof each === 'function' ? (each as (state: TacticalCombatState) => void) : undefined,
          ),
        );
      }
      if (tool === 'getExposures') {
        return exposures(tactical, given['state']);
      }
      if (tool === 'getTacticalPath') {
        return tacticalPath(tactical, given['state'], given['combatant'], given['tile'], given['stepType']);
      }
      if (tool === 'getTacticalShots') {
        return tacticalShots(tactical, given['state'], given['combatant'], given['tile']);
      }
      if (tool === 'getTacticalOutlook') {
        return tacticalOutlook(tactical, given['state'], given['combatant'], given['tile']);
      }
      if (tool === 'getTacticalStateAt') {
        return handedOut(tacticalStateAt(tactical, given['state'], given['time']));
      }
      if (tool === 'getSightTiles') {
        return sightTiles(tactical, given['state'], given['who']);
      }
      if (tool === 'getVoxelsOfFire') {
        return tacticalVoxelsOfFire(tactical, given['state'], given['combatant']);
      }
      if (tool === 'getSightLines') {
        return sightLines(tactical, given['state'], given['combatant']);
      }
      if (tool === 'getTacticalBodies') {
        return tacticalBodies(tactical, given['state']);
      }
      throw new Error(`There is no Combat simulator operation ${tool}`);
    },
  };
}
