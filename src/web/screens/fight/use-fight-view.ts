/**
 * CSIM and MSCR: what the Map view, the PoV view, and the Combat panel tell of the Tactical combat that a screen holds,
 * as `use-fight.ts` does: the state that shows as whoever looks may see it, and what the rules hold of it, e.g. the Sight
 * lines of the selected Combatant and the Path to the Tile under the pointer. What the Map view draws of it is decided in
 * `tactical-combat/combat-model.ts`.
 */
import { useMemo, useRef } from 'react';
import type {
  Side,
  SightTilesOf,
  TacticalBody,
  TacticalCombatState,
  TacticalStrain,
  TilePosition,
} from '../../../engine/index.ts';
import {
  NO_READINGS,
  NO_SELECTION,
  ableToFight,
  blastPreviewOf,
  blastReadout,
  brokenColumnCount,
  combatViewAt,
  combatantOn,
  explosiveMarked,
  groundCovered,
  isSet,
  keptShade,
  sameTile,
  shownMapOf,
  sightAskedOf,
  sightShade,
  stanceMarked,
  standingOn,
  toldTile,
  wayOfJob,
  type GroundCovered,
  type ViewReadings,
} from '../../tactical-combat/combat-model.ts';
import { outlinedBody, outlinedIn } from '../../tactical-combat/body-outlines.ts';
import type { ShadedTile } from '../../tactical-combat/combat-view.ts';
import { commandMarksOf } from '../../tactical-combat/commands.ts';
import {
  isOpponentShown,
  stateShown,
  stateToldTo,
  type KnowledgeChoice,
} from '../../tactical-combat/known-view.ts';
import type { MapShown } from '../../tactical-combat/map-model.ts';
import { povMessage, povOf } from '../../tactical-combat/pov.ts';
import type { TacticalRunner } from '../../tactical-combat/tactical-runner.ts';
import type { ViewOptions } from '../../tactical-combat/view-options.ts';
import { fireVoxelBoxes } from '../../tactical-combat/voxels-of-fire.ts';
import { useBodyOutlines, useOutlineBoxes } from '../use-body-outlines.ts';
import type { FightOnScreen } from './use-fight.ts';
import { useFiringCone } from './use-firing-cone.ts';
import { useLogLines } from './use-log-lines.ts';
import { useWorkedOut } from './use-worked-out.ts';

/** CSIM, Symbols: while a fight runs, the Exposures and the Paths of the Go tos are asked for this often, in ms. */
const SYMBOLS_INTERVAL = 120;
/** CSIM, Combatants on the Map view: no Tactical combat is drawn, so the rules hold nothing of a body. */
const NO_BODIES: readonly TacticalBody[] = [];

/** MSCR: whether the Agents' side sees a Combatant: one of its own, or an Enemy whom it has Spotted. */
const seenByAgents = ({ combatants }: TacticalCombatState, id: string): boolean => {
  const combatant = combatants.find((item) => item.id === id);
  return combatant !== undefined && (combatant.side === 'agents' || combatant.spotted);
};

/** What the Worker is asked of a state, by the number of its Tactical combat. */
interface OfState {
  readonly fight: number;
  readonly state: TacticalCombatState;
}
const askSightTiles = (by: TacticalRunner, { state, who }: OfState & { readonly who: SightTilesOf }) =>
  by.sightTiles(state, who);
const askExposures = (by: TacticalRunner, { state }: OfState) => by.exposures(state);
const askVoxelsOfFire = (
  by: TacticalRunner,
  { state, combatant }: OfState & { readonly combatant: string },
) => by.voxelsOfFire(state, combatant);

export type FightView = ReturnType<typeof useFightView>;

export function useFightView(on: {
  readonly held: FightOnScreen;
  readonly options: ViewOptions;
  /** CSIM, Combat panel: whether the screen shows it, which it does whenever the Map editor and the Piece catalogue are closed. */
  readonly isOpen: boolean;
  /** MSCR: whether only what the Agents' side knows shows until the Tactical combat has ended. */
  readonly hidesEnemies: boolean;
  /** CSIM, Demolition simulator: the one Combatant who shows, whom nothing harms; everybody where it is left out. */
  readonly lone?: string;
}) {
  const { options, isOpen, hidesEnemies, lone } = on;
  const { tools, pieces, shotOf } = on.held.content;
  const { runner, fight, tactical, shownState, ended, rewound, running, blastsOf, scorched } = on.held;
  const { selection, selected, hover, dragged, stepType, shotType, pointerMark } = on.held.orders;
  const { sightOf, sightLinesOn, aimLinesOn, spreadConeOn, povOn, contactsOn, voxelsShown } = options;
  const { taskSymbolsOn, exposureSymbolsOn, healthBarsOn, strainBarsOn } = options;
  const { namesOn, goToMarksOn, outlinesOn, ordersByPointerOn } = options;
  const { jobsOn, fireTeamsOn, tacticianMarksOn } = options;

  /** CSIM, Combatants on the Map view: while the panel shows a Tactical combat, the Map view shows it too. */
  const showing = isOpen && shownState !== null;
  /** MSCR: whether the whole screen tells only what the Agents' side knows. */
  const agentsOnly = hidesEnemies && !ended;
  const knowledge: KnowledgeChoice = agentsOnly ? 'agents' : options.knowledge;
  /** MSCR: a state as the Map view and the pointer take it: before Begin without the Enemies. */
  const inView = (state: TacticalCombatState): TacticalCombatState =>
    lone !== undefined
      ? { ...state, combatants: state.combatants.filter(({ id }) => id === lone) }
      : agentsOnly && state.stage === 'placement'
        ? stateToldTo(state, 'agents')
        : state;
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
  /**
   * CSIM, End and replay: once the Tactical combat has ended, and while an earlier moment of it shows, nothing gives a
   * Tactical order.
   */
  const acting = isOpen && tactical !== null && !ended && !rewound;
  const fighting = acting && tactical.stage === 'fight';
  /** Whether the fight or the replay shows, of which the Sight part is a part. */
  const reading = showing && shownState.stage !== 'placement';
  const actor = showing ? (shownState.combatants.find((item) => item.id === selected) ?? null) : null;
  const actorId = actor?.id ?? null;
  /** MSCR: whether the selected Combatant is an Enemy of whom the Player learns no more than is known. */
  const actorHidden = agentsOnly && actor !== null && actor.side !== 'agents';
  const actorAble = actor !== null && ableToFight(actor) && !actorHidden;
  const hoverX = hover?.x ?? null;
  const hoverY = hover?.y ?? null;

  // CSIM, Symbols: the Exposures and the Paths of the Go tos follow the fight as it runs, a few times a second, so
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
  // CSIM, Fight, Strain and Attributes, and Symbols, Strain bars: what follows for each Combatant of the state shown.
  const strain = useMemo((): readonly TacticalStrain[] | null => {
    if (!reading || shownState === null) {
      return null;
    }
    const result = tools.getTacticalStrain(shownState);
    return result.ok ? result.value : null;
  }, [tools, reading, shownState]);
  // CSIM, Sight: whose Line of sight is shaded. Where only what one side knows is shown, the pointer finds a Combatant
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
  // The Worker works `getSightTiles` out, apart from the drawing, and the Tiles shaded are the last it answered for this
  // Tactical combat and for whom the select names.
  const sightKey = sightSide === null ? null : (sightOne ?? sightSide);
  const sightWanted = useMemo(
    () =>
      plannedState === null || sightSide === null || sightKey === null || fightNumber === null
        ? null
        : {
            fight: fightNumber,
            state: plannedState,
            key: sightKey,
            who: sightOne === null ? { side: sightSide } : { combatant: sightOne },
          },
    [plannedState, sightSide, sightOne, sightKey, fightNumber],
  );
  const sighted = useWorkedOut(runner, sightWanted, askSightTiles);
  const sightTiles =
    reading && sighted !== null && sighted.of.fight === fightNumber && sighted.of.key === sightKey
      ? sighted.read.tiles
      : null;
  const sightLines = useMemo(() => {
    if (!reading || !sightLinesOn || actorId === null || actorHidden) {
      return [];
    }
    const result = tools.getSightLines(shownState, actorId);
    return result.ok ? result.value : [];
  }, [tools, reading, sightLinesOn, actorId, actorHidden, shownState]);
  // So does it the Exposures, and those shown are the last it answered for this Tactical combat.
  const exposuresWanted = useMemo(
    () =>
      plannedState === null || !exposureSymbolsOn || fightNumber === null
        ? null
        : { fight: fightNumber, state: plannedState },
    [plannedState, exposureSymbolsOn, fightNumber],
  );
  const exposed = useWorkedOut(runner, exposuresWanted, askExposures);
  const exposures =
    plannedState !== null && exposureSymbolsOn && exposed !== null && exposed.of.fight === fightNumber
      ? exposed.read.exposures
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
  // CSIM, Orders by pointer, Outlook: that of the Tile under the pointer, and of the Tile the selected Combatant
  // stands on while the pointer is over none.
  const outlookX = !reading || actor === null ? null : (hoverX ?? actor.tile.x);
  const outlookY = !reading || actor === null ? null : (hoverY ?? actor.tile.y);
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
  // CSIM, Fight, Selected Combatant: a Lean button is disabled where the outlook of the selected Combatant on its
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
  // CSIM, Fight, Selected Combatant: the Explosive marked for a Use explosive by pointer, while the selected Combatant
  // carries it.
  const explosiveWith = fighting ? explosiveMarked(tactical, actor, pointerMark.explosive) : null;
  // CSIM, Fight, Selected Combatant: the Stance marked for the pointer, which a click on a Tile gives the Selection.
  const stanceWith = fighting ? stanceMarked(tactical, actor, pointerMark.stance) : null;
  /** Orders by pointer, Set: whether the Explosive marked is set, so that a click on another Tile gives a Go to. */
  const setting = tactical !== null && explosiveWith !== null && isSet(tactical, explosiveWith);
  // CSIM, Orders by pointer, Path: the Path to the Tile under the pointer for the marked Step type, while a Go to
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
  // CSIM, Orders by pointer, Blast: while an Explosive is marked, what `getTacticalBlast` returns for the selected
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
      value.allowed && (agentsOnly || lone !== undefined)
        ? {
            ...value,
            harmed: value.harmed.filter(
              ({ combatant }) => lone === undefined && seenByAgents(tactical, combatant),
            ),
          }
        : value;
    return {
      readout: blastReadout(tactical, explosiveWith, tile, told),
      preview: blastPreviewOf(tactical, pieces, explosiveWith, told),
    };
  }, [tools, pieces, fighting, agentsOnly, lone, tactical, explosiveWith, actorId, blastX, blastY]);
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
  // CSIM, Combatants on the Map view, Kneeling and Lean, and Aim: what the rules hold of the body of each Combatant
  // of the state drawn: how high it is while Kneeling, its Unsteadiness, and the Aim point of its Aim.
  const bodies = useMemo((): readonly TacticalBody[] => {
    if (!showing || drawnState === null) {
      return NO_BODIES;
    }
    const result = tools.getTacticalBodies(drawnState);
    return result.ok ? result.value : NO_BODIES;
  }, [tools, showing, drawnState]);
  const actorBody = bodies.find((body) => body.combatant === actorId) ?? null;
  const { cone, isAiming } = useFiringCone({
    tools,
    state: (spreadConeOn || povOn) && actorAble ? plannedState : null,
    actorId,
    actorBody,
    hoveredId: hovered?.id ?? null,
    shotType,
  });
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
  const log = useLogLines(fight, pieces, agentsOnly);
  // CSIM, Combatants on the Map view, Step: the legs of a figure follow the ground it has covered since it stood,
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
          marked: log.markedCombatants,
          covered: coveredKept.current?.covered ?? null,
          bodies,
          blasts: blastsOf(fight.number, drawnState),
          scorched,
        });
  // CSIM, Plans and Jobs: what the Tactical AI has the sides do, in the fight and at the end.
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
  // CSIM, PoV view: the fight as the side of the selected Combatant knows it, seen over the weapon of that Combatant.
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
            scorched,
          }),
          actor.id,
          actorBody,
        );
  // CSIM, Layout, Voxels: the bodies as the rules hold them, on the Map view those of the Combatants it draws on their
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
  // CSIM, PoV view, Line of fire: of the Combatants whose figures it draws, which Voxels the selected one can hit.
  const fireFrom = pov === null || !options.voxelsOfFireOn ? null : pov.combatant;
  const fireWanted = useMemo(
    () =>
      fireFrom === null || shownState === null || fightNumber === null
        ? null
        : { fight: fightNumber, state: shownState, combatant: fireFrom },
    [fireFrom, shownState, fightNumber],
  );
  const inFire = useWorkedOut(runner, fireWanted, askVoxelsOfFire);
  const voxelsOfFire =
    fireWanted !== null &&
    inFire !== null &&
    inFire.of.fight === fireWanted.fight &&
    inFire.of.combatant === fireWanted.combatant
      ? inFire.read.voxels
      : null;
  const povSide = pov === null ? null : (actor?.side ?? null);
  const povFigures = JSON.stringify(pov?.combat.figures.map(({ id, side }) => [id, side]) ?? []);
  const fireVoxels = useMemo(() => {
    if (voxelsOfFire === null || povSide === null) {
      return null;
    }
    const sides = new Map(JSON.parse(povFigures) as [string, Side][]);
    return fireVoxelBoxes(voxelsOfFire, povSide, (id) => sides.get(id) ?? null);
  }, [voxelsOfFire, povSide, povFigures]);
  // CSIM, Combat panel: a Tactical combat is shown on its own ground, on which an Open Door is a Piece of the kind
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

  return {
    /** The state that the Map view and the Combat panel show; null while they show none. */
    shown: showing ? shownState : null,
    /** The same once the fight has begun, so that there is something to read of it; null in the Placement. */
    read: reading ? shownState : null,
    /** The state as the Map view and the pointer take it, and as the Combat panel tells of it. */
    inView,
    panelState,
    panelShown,
    agentsOnly,
    knowledge,
    /** Whether Combatants can be placed or given Tactical orders; and the state in which the latter is so, or null. */
    acting,
    fighting: fighting ? tactical : null,
    actor,
    actorId,
    actorHidden,
    actorAble,
    actorBody,
    /** Whose Line of sight is shaded, and whether it is that of one Combatant. */
    sightWhose,
    sightOne,
    strain,
    outlook,
    outlookShots,
    outlookAt: outlookX === null || outlookY === null ? null : { x: outlookX, y: outlookY },
    ownOutlook,
    /** The Explosive and the Stance that are marked for the pointer; null for none. */
    explosiveWith,
    stanceWith,
    path,
    blast,
    cone,
    isAiming,
    log,
    /** What the Map view draws of the Tactical combat, on the ground as it has made it; null while it shows none. */
    combat: drawnCombat,
    ground: groundKept.current?.map ?? null,
    outlines: mapOutlines,
    pov,
    povText,
    povOutlines,
    fireVoxels,
  };
}
