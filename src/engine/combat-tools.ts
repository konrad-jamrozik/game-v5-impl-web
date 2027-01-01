/**
 * TCOMBAT, Tactical combat in the Session API, and QCOMBAT: the operations by which the simulators fight and ask, by their
 * names. None of them keeps anything. A state and a setup say with the values of which Variant they are fought, so each
 * is answered by those, whichever values whoever is called has of their own.
 */
import type { GdrCatalog } from '../gdr/index.ts';
import { quickBuildOf, tacticalBuildOf } from './mechanics/missions/mission-fight.ts';
import { oddsOfMeeting, settledFight } from './mechanics/missions/settling.ts';
import {
  quickCombatRatingsOf,
  quickCombatReportOf,
  quickSetupOf,
} from './mechanics/quick-combat/quick-combat-report.ts';
import { aimSpreads, hitCounts, shotPicture, volleys } from './mechanics/tactical-combat/shooting.ts';
import {
  advanceTacticalCombat,
  applyTacticalInput,
  bodyVoxelsOf,
  exposures,
  pieceBreaking,
  pieceVoxels,
  piercingShots,
  sightLines,
  sightTiles,
  startTacticalCombat,
  tacticalBlast,
  tacticalBodies,
  tacticalOutlook,
  tacticalPath,
  tacticalShots,
  tacticalStateAt,
  tacticalStrain,
  tacticalVoxelsOfFire,
} from './mechanics/tactical-combat/tactical-combat.ts';
import { isRecord, issue, type TacticalCombatState } from './mechanics/tactical-combat/tactical-state.ts';
import { isRejection, type Rejection } from './result.ts';
import { catalogFor } from './variants.ts';
import { combatSimulatorContentView } from './views/views.ts';

type Given = Readonly<Record<string, unknown>>;
type Tools = Readonly<Record<string, (given: Given) => unknown>>;

/** The operations on a Tactical combat, and what it is made of, over the GDRs of a Game build or of a Variant. */
function tacticalToolsOf(gdrs: GdrCatalog): Tools {
  const { content, maps } = tacticalBuildOf(gdrs);
  // A state is handed out frozen, so that it comes back with no copy and no check.
  const handedOut = (value: TacticalCombatState | Rejection): TacticalCombatState | Rejection =>
    isRejection(value) ? value : issue(value, content);
  return {
    getContent: () => combatSimulatorContentView(gdrs),
    getCombatMaps: () => maps,
    getWeaponHandlings: () => content.handlings,
    getExplosives: () => content.explosives,
    getTacticalCombatParameters: () => content.rules,
    getTacticalAiParameters: () => content.ai,
    getAttributeParameters: () => content.attributes,
    getCombatantArchetypes: () => content.archetypes,
    getTacticalCombatTeams: () => content.teams,
    getTacticalDetectionParameters: () => content.detection,
    getTacticalStrainParameters: () => content.strain,
    getPieceKinds: () => content.pieces.kinds,
    getPieceMaterials: () => content.pieces.materials,
    getBiomes: () => gdrs.biomes,
    getPieceVoxels: ({ kind }) => pieceVoxels(content, kind),
    getBodyVoxels: ({ facing, stance, lean, figure }) => bodyVoxelsOf(facing, stance, lean, figure),
    getPieceBreaking: ({ combatMap, broken, point, breachRadius }) =>
      pieceBreaking(content, combatMap, broken, point, breachRadius),
    getAimSpreads: ({ handling, parameters, shooter, ticks, fromHip }) =>
      aimSpreads(content, handling, parameters, shooter, ticks, fromHip),
    getVolleys: ({ handling, parameters, shooter, shotType, span, lowered }) =>
      volleys(content, handling, parameters, shooter, shotType, span, lowered),
    getHitCounts: ({ hitChances }) => hitCounts(hitChances),

    startTacticalCombat: (setup) => handedOut(startTacticalCombat(content, setup)),
    applyTacticalInput: ({ state, input }) => handedOut(applyTacticalInput(content, state, input)),
    advanceTacticalCombat: ({ state, ticks, each }) =>
      handedOut(
        advanceTacticalCombat(
          content,
          state,
          ticks,
          undefined,
          typeof each === 'function' ? (each as (state: TacticalCombatState) => void) : undefined,
        ),
      ),
    getTacticalStateAt: ({ state, time }) => handedOut(tacticalStateAt(content, state, time)),
    getExposures: ({ state }) => exposures(content, state),
    getTacticalStrain: ({ state }) => tacticalStrain(content, state),
    getTacticalPath: ({ state, combatant, tile, stepType }) =>
      tacticalPath(content, state, combatant, tile, stepType),
    getTacticalShots: ({ state, combatant, tile }) => tacticalShots(content, state, combatant, tile),
    getTacticalOutlook: ({ state, combatant, tile }) => tacticalOutlook(content, state, combatant, tile),
    getTacticalBlast: ({ state, combatant, explosive, tile }) =>
      tacticalBlast(content, state, combatant, explosive, tile),
    getPiercingShots: ({ state, combatant, shots }) => piercingShots(content, state, combatant, shots),
    getSightTiles: ({ state, who }) => sightTiles(content, state, who),
    getVoxelsOfFire: ({ state, combatant }) => tacticalVoxelsOfFire(content, state, combatant),
    getSightLines: ({ state, combatant }) => sightLines(content, state, combatant),
    getTacticalBodies: ({ state }) => tacticalBodies(content, state),
    getShotPicture: ({ state, shooter, target, spreads, aimPoint, fromHip, trained }) =>
      shotPicture(content, state, shooter, target, spreads, aimPoint, fromHip, trained),
  };
}

const toolsKept = new WeakMap<GdrCatalog, Tools>();

function tacticalTool(gdrs: GdrCatalog, tool: string, given: Given): unknown {
  let tools = toolsKept.get(gdrs);
  if (tools === undefined) {
    tools = tacticalToolsOf(gdrs);
    toolsKept.set(gdrs, tools);
  }
  const answer = Object.hasOwn(tools, tool) ? tools[tool] : undefined;
  if (answer === undefined) {
    throw new Error(`There is no Combat simulator operation ${tool}`);
  }
  return answer(given);
}

/** What the fight of a setup leaves behind where nobody fights it, and where it is given whether the Agents win. */
function drawnAftermath(own: GdrCatalog, { setup: given, isWon }: Given): unknown {
  const setup = quickSetupOf(given);
  const gdrs = isRejection(setup) ? setup : catalogFor(own, setup.variant);
  return isRejection(setup) || isRejection(gdrs)
    ? isRejection(setup)
      ? setup
      : gdrs
    : settledFight(setup, gdrs, isWon === true ? 'Won' : 'Lost');
}

/**
 * The operations on two sides that meet, without a Tactical combat: a Quick combat, the Combat ratings and the odds before
 * any fight, and what the fight comes to where it is settled quickly.
 */
const MEETING_TOOLS: readonly string[] = ['fightQuickCombat', 'rateSides', 'getOdds', 'settleQuickly'];

/** Answers a call of one of the operations over the GDRs of whoever is called, or of the Variant that the call names. */
export function answerCombatTool(own: GdrCatalog, tool: string, args: unknown): unknown {
  const given = isRecord(args) ? args : {};
  if (tool === 'drawAftermath') {
    return drawnAftermath(own, given);
  }
  if (MEETING_TOOLS.includes(tool)) {
    const setup = quickSetupOf(args);
    const gdrs = isRejection(setup) ? setup : catalogFor(own, setup.variant);
    if (isRejection(setup) || isRejection(gdrs)) {
      return isRejection(setup) ? setup : gdrs;
    }
    if (tool === 'getOdds' || tool === 'settleQuickly') {
      return tool === 'getOdds' ? oddsOfMeeting(setup, gdrs) : settledFight(setup, gdrs);
    }
    const build = quickBuildOf(gdrs);
    return tool === 'rateSides' ? quickCombatRatingsOf(build, setup) : quickCombatReportOf(build, setup);
  }
  const { state } = given;
  const gdrs = catalogFor(
    own,
    isRecord(state)
      ? (state['variant'] ?? null)
      : tool === 'startTacticalCombat'
        ? given['variant']
        : undefined,
  );
  return isRejection(gdrs) ? gdrs : tacticalTool(gdrs, tool, given);
}
