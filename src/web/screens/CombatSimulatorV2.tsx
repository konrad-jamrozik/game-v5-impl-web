/**
 * CSIM2: the Combat simulator V2. One row of controls over the Map view, which draws the Combat map selected. It has
 * no Campaign. The Map view itself is the plain module `combat-v2/map-scene.ts`, which this component only mounts, as
 * the Globe component mounts the globe.
 *
 * MAPED: the Map editor is a way of using this screen. This component holds what it changes, i.e. the Custom Combat
 * maps of Global configuration and the steps of undo, turns what the pointer does on the Map view into Strokes, and
 * hands the panel in `CombatMapEditor.tsx` what it shows.
 *
 * CSIM2, Combat panel: a Tactical combat is set up, placed, played by hand, and read back here. This component holds
 * its state, which the operations of `session.combatSimulator` turn into the next one, turns what the pointer does on
 * the Map view into Tactical actions, and hands the panel in `CombatPanel.tsx` what it shows.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  groundOf,
  resizedCombatMap,
  type CombatMap,
  type ShotType,
  type TacticalAction,
  type TacticalCombatState,
  type TacticalWeapon,
  type TilePosition,
} from '../../engine/index.ts';
import {
  EDIT_MAP_KEY,
  LEGEND_KEY,
  NO_WEBGL2_MESSAGE,
  WALLS_KEY,
  editMapButtonLabel,
  legendButtonLabel,
  legendEntries,
  wallsButtonLabel,
} from '../combat-simulator-v2.ts';
import { keyTurnDirection, type TurnKeys } from '../combat-v2/camera.ts';
import {
  COMBAT_KEY,
  END_PHASE_KEY,
  OPENING_SEED,
  SHOT_KEYS,
  ableToFight,
  combatButtonLabel,
  combatView,
  combatantOn,
  facingToThe,
  moveLine,
  moveTo,
  openingSetup,
  outlookLines,
  pickedTarget,
  primaryClick,
  replayMoved,
  sameTile,
  secondaryClick,
  setupOf,
  shotRows,
  tileUnder,
  type RotateSide,
  type SetupRows,
} from '../combat-v2/combat-model.ts';
import type { CombatView } from '../combat-v2/combat-view.ts';
import { askToConfirm } from '../confirm.ts';
import {
  CUSTOM_MAPS_SETTING,
  OPENING_BRUSH,
  brushOf,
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
  stepped,
  strokeApplied,
  strokeCover,
  strokeMoved,
  strokeStarted,
  undone,
  withCustomMap,
  type BrushId,
  type EditHistory,
  type Stroke,
} from '../combat-v2/map-editor.ts';
import {
  mountMapScene,
  webgl2Offered,
  type MapPointerEvent,
  type MapSceneHandle,
} from '../combat-v2/map-scene.ts';
import { combatMapOfText, combatMapText } from '../combat-v2/map-text.ts';
import { MAP_PALETTE } from '../combat-v2/palette.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { resetSetting, setSetting, settingValue, theEngine, useSnapshot } from '../store.ts';
import { Button, CloseControl, typingIn } from '../ui.tsx';
import { CombatMapEditorPanel, ExportMapDialog, ImportMapDialog } from './CombatMapEditor.tsx';
import { CombatPanel } from './CombatPanel.tsx';

const LEGEND = legendEntries(MAP_PALETTE);

/** What the Map view shows, which the scene is told once it is mounted and at every later change. */
interface Shown {
  readonly map: CombatMap;
  readonly cutWalls: boolean;
  /** MAPED, Opening the Map editor: whether the primary mouse button makes Strokes. */
  readonly editing: boolean;
  /** MAPED, Checks: whether the Map view marks the Tiles a failed check is about. */
  readonly marking: boolean;
  /** CSIM2, Combatants on the Map view: whether a click on the Map view acts. */
  readonly acting: boolean;
  /** CSIM2, Combatants on the Map view and Tactical rounds: the Tactical combat the Map view draws, or none. */
  readonly combat: CombatView | null;
}

/** The Map view of one Combat map, or its message. It mounts the scene once and hands every later change down to it. */
function MapView({
  shown,
  scene,
  onPointer,
}: {
  shown: Shown;
  scene: { current: MapSceneHandle | null };
  onPointer: { current: (event: MapPointerEvent) => boolean };
}) {
  const host = useRef<HTMLDivElement>(null);
  const [offered] = useState(webgl2Offered);
  // What the scene shows once it is mounted: three.js loads after the first render, and the selection may change first.
  const latest = useRef(shown);
  latest.current = shown;
  /** The identifier of the Combat map the scene shows, so that a change of the same one keeps the camera. */
  const drawn = useRef<string | null>(null);

  useEffect(() => {
    const element = host.current;
    if (!offered || element === null) {
      return undefined;
    }
    let live = true;
    let mounted: MapSceneHandle | null = null;
    void mountMapScene(element, {
      map: latest.current.map,
      cutWalls: latest.current.cutWalls,
      palette: MAP_PALETTE,
      onPointer: (event) => onPointer.current(event),
    }).then((handle) => {
      if (!live) {
        handle.dispose();
        return;
      }
      mounted = handle;
      scene.current = handle;
      const now = latest.current;
      handle.setMap(now.map);
      drawn.current = now.map.id;
      handle.setCutWalls(now.cutWalls);
      handle.setEditing(now.editing);
      handle.setMarks(now.marking ? markedTiles(now.map) : []);
      handle.setActing(now.acting);
      handle.setCombatView(now.combat);
    });
    return () => {
      live = false;
      mounted?.dispose();
      scene.current = null;
      drawn.current = null;
    };
  }, [offered, scene, onPointer]);

  const { map, cutWalls, editing, marking, acting, combat } = shown;
  useEffect(() => {
    const handle = scene.current;
    if (handle === null) {
      return;
    }
    // Another Combat map is shown in the opening view; a change of the one shown keeps the camera where it stands.
    if (drawn.current === map.id) {
      handle.updateMap(map);
    } else {
      handle.setMap(map);
      drawn.current = map.id;
      handle.setHighlight(null);
    }
  }, [map, scene]);
  useEffect(() => {
    scene.current?.setCutWalls(cutWalls);
  }, [cutWalls, scene]);
  useEffect(() => {
    scene.current?.setEditing(editing);
    if (!editing) {
      scene.current?.setHighlight(null);
    }
  }, [editing, scene]);
  useEffect(() => {
    scene.current?.setMarks(marking ? markedTiles(map) : []);
  }, [marking, map, scene]);
  useEffect(() => {
    scene.current?.setActing(acting);
  }, [acting, scene]);
  useEffect(() => {
    scene.current?.setCombatView(combat);
  }, [combat, scene]);

  return offered ? (
    <div ref={host} className="map-view-canvas" data-testid="map-view" />
  ) : (
    <p className="map-view-message" data-testid="map-view-message">
      {NO_WEBGL2_MESSAGE}
    </p>
  );
}

export function CombatSimulatorV2({ onClose }: { onClose: () => void }) {
  const { session } = theEngine();
  const builtIn = useMemo<readonly CombatMap[]>(() => {
    const result = session.combatSimulator.getCombatMaps();
    return result.ok ? result.value : [];
  }, [session]);
  // MAPED, Custom Combat maps: a Global configuration setting, which every change the Map editor makes sets.
  const customsValue = settingValue(useSnapshot().configuration, CUSTOM_MAPS_SETTING);
  const customs = useMemo(() => customMapsOf(customsValue), [customsValue]);

  // CSIM2, Layout: the screen opens with the first Combat map, and with walls cut down.
  const [mapId, setMapId] = useState(builtIn[0]?.id ?? '');
  const [cutWalls, setCutWalls] = useState(true);
  // Layout, Legend: shown when the screen opens; the choice lasts while the screen is open.
  const [legendShown, setLegendShown] = useState(true);
  const [editing, setEditing] = useState(false);
  const [brushId, setBrushId] = useState<BrushId>(OPENING_BRUSH);
  const [dialog, setDialog] = useState<'export' | 'import' | null>(null);
  // MAPED, Undo and redo: the steps of the Custom Combat map shown, forgotten when the select shows another.
  const [steps, setSteps] = useState<{ readonly id: string; readonly history: EditHistory } | null>(null);
  const scene = useRef<MapSceneHandle | null>(null);
  const stroke = useRef<Stroke | null>(null);

  // CSIM2, Setup: every Tactical weapon, in the order the select of a row lists them.
  const weapons = useMemo<readonly TacticalWeapon[]>(() => {
    const result = session.combatSimulator.getTacticalWeapons();
    return result.ok ? result.value : [];
  }, [session]);
  // CSIM2, Combat panel: the setup and the Tactical combat under way are kept while the panel is closed.
  const [combatOpen, setCombatOpen] = useState(false);
  const [rows, setRows] = useState<SetupRows>(() => openingSetup(weapons));
  const [seed, setSeed] = useState(OPENING_SEED);
  const [setupMessage, setSetupMessage] = useState<string | null>(null);
  /** The Tactical combat under way, with its ground as it stands, on which an Open Door is a Doorway. */
  const [combat, setCombat] = useState<{
    readonly state: TacticalCombatState;
    readonly ground: CombatMap;
  } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  /** The Tile under the pointer, while a click on the Map view acts. */
  const [hover, setHover] = useState<TilePosition | null>(null);
  /** CSIM2, Placement, Drag: the Combatant being dragged. */
  const [dragged, setDragged] = useState<string | null>(null);
  /** CSIM2, Shot rows: the target picked by hand, for the Combatant that was selected when it was picked. */
  const [picked, setPicked] = useState<{ readonly shooter: string; readonly target: string } | null>(null);
  /**
   * CSIM2, Aiming by click: the message of the rejection of a Tactical action, which stands until the next Tactical
   * action or another selection, i.e. while the Tactical combat and the selection are those it was made for.
   */
  const [rejection, setRejection] = useState<{
    readonly state: TacticalCombatState;
    readonly selected: string | null;
    readonly message: string;
  } | null>(null);
  /** CSIM2, End and replay: how many Tactical actions the state the replay shows has; null for the last. */
  const [replayAt, setReplayAt] = useState<number | null>(null);

  const map = [...builtIn, ...customs].find((item) => item.id === mapId) ?? builtIn[0] ?? customs[0] ?? null;
  const custom = map !== null && customs.some((item) => item.id === map.id);
  const drawing = editing && custom;
  // CSIM2, Setup: a Tactical combat is fought only on a valid Combat map, which the checks of a Combat map tell.
  const mapValid = useMemo(() => map !== null && mapChecks(map).every((check) => check.holds), [map]);
  const history =
    map === null ? null : steps !== null && steps.id === map.id ? steps.history : historyOf(map);

  const show = (id: string) => {
    setMapId(id);
    setSteps(null);
    stroke.current = null;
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
   * MAPED, Undo and redo: a change of the Custom Combat map shown by a Stroke, by a click that erases, by Resize, or
   * by a new name is one step.
   */
  const change = (next: CombatMap) => {
    if (history !== null && custom) {
      keep(stepped(history, next));
    }
  };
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

  const tactical = combat?.state ?? null;
  /** CSIM2, Combatants on the Map view: while the panel shows a Tactical combat, the Map view shows it too. */
  const showing = combatOpen && tactical !== null;
  const ended = tactical !== null && tactical.stage === 'ended';
  /** CSIM2, End and replay: once the Tactical combat has ended, nothing on the Map view acts. */
  const acting = combatOpen && tactical !== null && tactical.stage !== 'ended';
  const actor = acting ? (tactical.combatants.find((item) => item.id === selected) ?? null) : null;
  const fighting = acting && tactical.stage === 'rounds';

  // CSIM2, End and replay: the states the Tactical combat went through, of which the replay shows one.
  const replay = useMemo(() => {
    if (tactical === null || tactical.stage !== 'ended') {
      return null;
    }
    const result = session.combatSimulator.getTacticalReplay(tactical);
    return result.ok ? result.value.states : null;
  }, [session, tactical]);
  const replayed = replay === null ? null : (replay[replayAt ?? replay.length - 1] ?? replay.at(-1) ?? null);
  // The replay shows a state on its own ground, on which only the Doors opened until then are Open Doors.
  const replayGround = useMemo(() => (replayed === null ? null : groundOf(replayed)), [replayed]);

  // CSIM2, Tactical rounds: what a decision costs and what it leaves open comes from the two operations.
  const options = useMemo(() => {
    if (tactical === null || !combatOpen || selected === null || tactical.stage !== 'rounds') {
      return null;
    }
    const result = session.combatSimulator.getTacticalOptions(tactical, selected);
    return result.ok ? result.value : null;
  }, [session, tactical, combatOpen, selected]);
  // Retreat: whether the rules allow it is what the options of any Agent Able to fight say.
  const retreatAllowed = useMemo(() => {
    const agent = tactical?.combatants.find((item) => item.side === 'agents' && ableToFight(item));
    if (tactical === null || agent === undefined || tactical.stage !== 'rounds') {
      return false;
    }
    const result = session.combatSimulator.getTacticalOptions(tactical, agent.id);
    return result.ok && result.value.retreat;
  }, [session, tactical]);
  // Shot rows: the target picked by hand while the shots name it, and otherwise the only target.
  const target =
    tactical === null || options === null
      ? null
      : pickedTarget(
          shotRows(tactical, options.shots),
          picked !== null && picked.shooter === selected ? picked.target : null,
        );
  const hoverMove = actor === null ? null : moveTo(options, hover);
  // Outlook: that of the Tile under the pointer while a Move can end there, and otherwise of the Tile it stands on.
  const outlookTile = !fighting || actor === null ? null : hoverMove === null ? actor.tile : hoverMove.tile;
  const outlookX = outlookTile?.x ?? null;
  const outlookY = outlookTile?.y ?? null;
  const outlookSide = actor?.side ?? null;
  const outlook = useMemo(() => {
    if (tactical === null || outlookSide === null || outlookX === null || outlookY === null) {
      return null;
    }
    const result = session.combatSimulator.getTacticalOutlook(tactical, outlookSide, {
      x: outlookX,
      y: outlookY,
    });
    return result.ok ? result.value : null;
  }, [session, tactical, outlookSide, outlookX, outlookY]);
  // Outlook: the Hit chance of each shot the selected Combatant would have from the Tile of the outlook.
  const actorId = actor?.id ?? null;
  const outlookShots = useMemo(() => {
    if (tactical === null || actorId === null || outlookX === null || outlookY === null) {
      return [];
    }
    const result = session.combatSimulator.getTacticalShots(tactical, actorId, { x: outlookX, y: outlookY });
    return result.ok ? result.value : [];
  }, [session, tactical, actorId, outlookX, outlookY]);
  // Placement, Drag: the Combatant follows the pointer over each Tile on which the Place action would put it.
  const preview = useMemo(() => {
    const who = tactical?.combatants.find((item) => item.id === dragged);
    if (tactical === null || who === undefined || hover === null || sameTile(who.tile, hover)) {
      return null;
    }
    const result = session.combatSimulator.applyTacticalAction(tactical, {
      kind: 'place',
      combatant: who.id,
      tile: hover,
      facing: who.facing,
    });
    return result.ok ? result.value : null;
  }, [session, tactical, dragged, hover]);
  const drawnCombat = useMemo(
    () =>
      tactical === null || !combatOpen
        ? null
        : combatView({
            state: replayed ?? preview ?? tactical,
            selected,
            options,
            hover,
            outlookTile: outlookX === null || outlookY === null ? null : { x: outlookX, y: outlookY },
            outlook,
          }),
    [tactical, combatOpen, replayed, preview, selected, options, hover, outlookX, outlookY, outlook],
  );

  /** Shows the Tactical combat as a Tactical action left it; its ground is built again only when a Door opened. */
  const take = (next: TacticalCombatState) => {
    setCombat((was) => ({
      state: next,
      ground:
        was !== null && was.state.openDoors.length === next.openDoors.length ? was.ground : groundOf(next),
    }));
    if (next.stage === 'ended') {
      // End and replay: nothing is selected any more, and the replay opens at the last Tactical action.
      setSelected(null);
      setHover(null);
      setReplayAt(null);
    }
  };
  /**
   * Makes a Tactical action; one the rules do not allow changes nothing. With `telling`, the message of the
   * rejection then stands among the readouts.
   */
  const act = (action: TacticalAction, telling = false): boolean => {
    if (tactical === null) {
      return false;
    }
    const result = session.combatSimulator.applyTacticalAction(tactical, action);
    if (result.ok) {
      take(result.value);
    } else if (telling) {
      setRejection({ state: tactical, selected, message: result.error.message });
    }
    return result.ok;
  };
  // It is forgotten, not only hidden, so that selecting the same Combatant again does not bring it back.
  if (rejection !== null && (rejection.state !== tactical || rejection.selected !== selected)) {
    setRejection(null);
  }
  const rejectionLine = rejection?.message ?? null;
  const drop = () => {
    setCombat(null);
    setSelected(null);
    setHover(null);
    setDragged(null);
    setPicked(null);
    setRejection(null);
    setReplayAt(null);
  };
  /** CSIM2, Layout, Combat: opens and closes the Combat panel. Opening it closes the Map editor (MAPED). */
  const showCombat = (open: boolean) => {
    setCombatOpen(open);
    setHover(null);
    setDragged(null);
    if (open) {
      setEditing(false);
      stroke.current = null;
      scene.current?.setHighlight(null);
    }
  };
  /** CSIM2, Setup, Place: starts a Tactical combat of the rows on the Combat map shown, and shows Placement. */
  const place = () => {
    if (map === null) {
      return;
    }
    const result = session.combatSimulator.startTacticalCombat(setupOf(map, rows, seed));
    if (!result.ok) {
      setSetupMessage(result.error.message);
      return;
    }
    setSetupMessage(null);
    drop();
    setCombat({ state: result.value, ground: groundOf(result.value) });
  };
  /** MAPED, Try it: opens the Combat panel and starts a Tactical combat on the Combat map shown, as Place does. */
  const tryIt = () => {
    showCombat(true);
    place();
  };
  /**
   * Selects a Combatant: any during Placement, and after it one of the side whose Tactical phase it is that is Able
   * to fight.
   */
  const select = (id: string) => {
    const who = tactical?.combatants.find((item) => item.id === id);
    if (
      tactical !== null &&
      who !== undefined &&
      (tactical.stage === 'placement' ||
        (tactical.stage === 'rounds' && who.side === tactical.phase && ableToFight(who)))
    ) {
      setSelected(id);
    }
  };
  /** Rotate left and Rotate right: the Place action where it stands during Placement, and a Rotation after it. */
  const rotate = (side: RotateSide) => {
    if (tactical === null || actor === null) {
      return;
    }
    const facing = facingToThe(side, actor.facing);
    act(
      tactical.stage === 'placement'
        ? { kind: 'place', combatant: actor.id, tile: actor.tile, facing }
        : { kind: 'rotate', combatant: actor.id, facing },
    );
  };
  const begin = () => {
    if (act({ kind: 'begin' })) {
      setSelected(null);
    }
  };
  /** CSIM2, Tactical rounds, End phase: makes the End phase action and deselects. */
  const endPhase = () => {
    if (act({ kind: 'endPhase' })) {
      setSelected(null);
    }
  };
  /** CSIM2, Shot rows: makes a shot of the selected Combatant. */
  const shoot = (targetId: string, shotType: ShotType): boolean =>
    actor !== null && act({ kind: 'shoot', combatant: actor.id, target: targetId, shotType });
  /** CSIM2, Tactical rounds, Retreat: after a confirmation, makes the Retreat action. */
  const retreat = () => {
    void askToConfirm({
      title: 'Retreat?',
      body: 'The Tactical combat ends with the Combat outcome Retreated.',
      confirm: 'Retreat',
      irreversible: true,
    }).then((confirmed) => {
      if (confirmed) {
        act({ kind: 'retreat' });
      }
    });
  };
  const endCombat = () => {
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

  /**
   * CSIM2, Combatants on the Map view: a click on the Map view acts, and a drag moves the camera. The answer is whether
   * a press is taken, which only the press that drags a Combatant during Placement is.
   */
  const onCombatPointer = (state: TacticalCombatState, event: MapPointerEvent): boolean => {
    if (event.kind === 'cancel') {
      setDragged(null);
      setHover(null);
      return false;
    }
    const tile = tileUnder(state.map, event.point);
    setHover((was) => (was !== null && tile !== null && sameTile(was, tile) ? was : tile));
    if (event.kind === 'press') {
      // Placement, Drag: pressing the primary mouse button on a Combatant selects it and starts dragging it. A drag
      // that starts anywhere else pans the camera.
      const on = state.stage === 'placement' ? combatantOn(state, tile) : null;
      if (on === null) {
        return false;
      }
      playSound(SOUND.select);
      setSelected(on.id);
      setDragged(on.id);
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
      // Tactical rounds: a click of the primary mouse button selects, picks a target, and makes the Move.
      const click = primaryClick(state, actor, options, tile);
      if (click?.kind === 'select') {
        playSound(SOUND.select);
        setSelected(click.combatant);
      } else if (click?.kind === 'pick' && actor !== null) {
        playSound(SOUND.select);
        setPicked({ shooter: actor.id, target: click.target });
      } else if (click?.kind === 'act' && act(click.action)) {
        playSound(SOUND.main);
      }
    } else if (event.kind === 'click' && event.button === 'secondary') {
      // Placement, Face, and Aiming by click: a click of the secondary mouse button aims the selected Combatant, and
      // a Tactical action the rules reject shows its message.
      const action = secondaryClick(state, actor, tile, event.shift);
      if (action !== null && act(action, true)) {
        playSound(action.kind === 'shoot' ? SOUND.main : SOUND.select);
      }
    }
    return false;
  };

  // MAPED, Strokes: what the pointer does on the Map view, read on the floor, becomes a Stroke of the selected Brush.
  // Its answer is whether a press is taken: every press is while Strokes are made, so that the primary mouse button
  // draws and never pans.
  const onPointer = useRef<(event: MapPointerEvent) => boolean>(() => false);
  onPointer.current = (event) => {
    const handle = scene.current;
    if (acting) {
      return onCombatPointer(tactical, event);
    }
    if (handle === null || map === null || !drawing) {
      return false;
    }
    if (event.kind === 'click') {
      // MAPED, Erasing by click: a click of the secondary mouse button erases what is under the pointer, whichever
      // Brush is selected, as one step. A drag with that button turned the camera, and is no click.
      if (event.button === 'secondary' && event.point !== null) {
        change(clickErased(map, event.point.x, event.point.z));
      }
      return false;
    }
    const brush = brushOf(brushId);
    const { point } = event;
    if (event.kind === 'cancel' || point === null) {
      if (event.kind === 'cancel' || stroke.current === null) {
        stroke.current = null;
        handle.setHighlight(null);
      }
      return false;
    }
    const onMap = point.x >= 0 && point.z >= 0 && point.x <= map.width && point.z <= map.height;
    const pick = pickAt(map, point.x, point.z);
    if (event.kind === 'press') {
      // A Stroke starts on the Combat map; once under way, a pointer that leaves it counts as on the rim.
      stroke.current = onMap ? strokeStarted(brush, pick) : null;
    } else if (stroke.current !== null) {
      stroke.current = strokeMoved(stroke.current, pick);
      if (event.kind === 'release') {
        const done = stroke.current;
        stroke.current = null;
        // A Stroke changes the Custom Combat map when the button is released, as one change.
        change(strokeApplied(map, done));
      }
    }
    handle.setHighlight(
      stroke.current !== null ? strokeCover(stroke.current) : onMap ? hoverCover(brush, pick) : null,
    );
    return true;
  };

  // CSIM2, Opening the Combat simulator V2: the Escape key shows the Main menu again. Camera, Turn: the Q key and the
  // E key turn the camera. Layout: the W key presses Walls. MAPED: the M key opens and closes the Map editor, Ctrl+Z
  // and Ctrl+Y press Undo and Redo, and the Escape key during a Stroke drops the Stroke and leaves the screen open.
  // CSIM2, Combat panel: the C key presses Combat; while a Tactical combat shows, the Left arrow key and the Right
  // arrow key press Rotate left and Rotate right, the N key presses End phase, the S key and the A key make the
  // Standard shot and the Aimed shot at the picked target, and the Escape key deselects first. Once it has ended, the
  // Left arrow key and the Right arrow key press Back and Forward of the replay.
  // A field or the select has its keys to itself.
  const turnKeys = useRef<TurnKeys>({ left: false, right: false });
  const holdTurnKey = useCallback((side: keyof TurnKeys, held: boolean) => {
    turnKeys.current = { ...turnKeys.current, [side]: held };
    scene.current?.setKeyTurn(keyTurnDirection(turnKeys.current));
  }, []);
  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keys.current = (event) => {
    if (typingIn(event.target) || event.altKey) {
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
      }
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      if (stroke.current !== null) {
        stroke.current = null;
        scene.current?.setHighlight(null);
        return;
      }
      if (acting && (selected !== null || dragged !== null)) {
        setSelected(null);
        setDragged(null);
        return;
      }
      playSound(SOUND.back);
      onClose();
    } else if (key === 'Q' || key === 'E') {
      // Camera, Turn: the camera turns while the key is held; the key repeating adds nothing.
      event.preventDefault();
      holdTurnKey(key === 'Q' ? 'left' : 'right', true);
    } else if (key === LEGEND_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setLegendShown((shown) => !shown);
    } else if (key === WALLS_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setCutWalls((cut) => !cut);
    } else if (key === EDIT_MAP_KEY) {
      event.preventDefault();
      // MAPED, Opening the Map editor: its button is disabled while the Combat panel is open.
      if (!combatOpen) {
        playSound(SOUND.select);
        setEditing((on) => !on);
      }
    } else if (key === COMBAT_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      showCombat(!combatOpen);
    } else if (acting && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      if (actor !== null) {
        playSound(SOUND.select);
        rotate(event.key === 'ArrowLeft' ? 'left' : 'right');
      }
    } else if (
      combatOpen &&
      ended &&
      replay !== null &&
      (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
    ) {
      event.preventDefault();
      playSound(SOUND.select);
      const last = replay.length - 1;
      setReplayAt(replayMoved(replayAt ?? last, last, event.key === 'ArrowLeft' ? 'back' : 'forward'));
    } else if (fighting && key === END_PHASE_KEY) {
      event.preventDefault();
      playSound(SOUND.main);
      endPhase();
    } else if (fighting && (key === SHOT_KEYS.standard || key === SHOT_KEYS.aimed)) {
      event.preventDefault();
      const shotType: ShotType = key === SHOT_KEYS.standard ? 'standard' : 'aimed';
      const shot = options?.shots.find((item) => item.target === target && item.shotType === shotType);
      if (shot?.affordable === true && shoot(shot.target, shotType)) {
        playSound(SOUND.main);
      }
    }
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      keys.current(event);
    };
    // Camera, Turn: the turn stops when the key is released, wherever the keys go then, and when the window loses them.
    const onKeyUp = (event: KeyboardEvent) => {
      const key = event.key.toUpperCase();
      if (key === 'Q' || key === 'E') {
        holdTurnKey(key === 'Q' ? 'left' : 'right', false);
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

  return (
    <main className="simulator simulator-v2" data-testid="combat-simulator-v2">
      <CloseControl testId="simulator-v2-close" title="Back to the Main menu" onClose={onClose} />
      <header className="simulator-head simulator-v2-head">
        <h1>Combat simulator V2</h1>
        <label className="inline">
          <span>Combat map</span>
          <select
            data-testid="sim2-map"
            value={map?.id ?? ''}
            // CSIM2, Combat panel: while a Tactical combat is under way, the Combat map select is disabled.
            disabled={tactical !== null}
            title={tactical === null ? undefined : 'A Tactical combat is under way on this Combat map'}
            onChange={(event) => {
              show(event.target.value);
            }}
          >
            {builtIn.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
            {/* MAPED, Custom Combat maps: after the CombatMaps of the Game build, under the label "Custom". */}
            {customs.length === 0 ? null : (
              <optgroup label="Custom">
                {customs.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
        <Button
          testId="sim2-walls"
          sound="select"
          shortcut={WALLS_KEY}
          onClick={() => {
            setCutWalls((cut) => !cut);
          }}
        >
          {wallsButtonLabel(cutWalls)}
        </Button>
        <Button
          testId="sim2-edit-map"
          sound="select"
          shortcut={EDIT_MAP_KEY}
          disabledReason={combatOpen ? 'The Combat panel is open' : null}
          onClick={() => {
            setEditing((on) => !on);
          }}
        >
          {editMapButtonLabel(editing)}
        </Button>
        <Button
          testId="sim2-combat"
          sound="select"
          shortcut={COMBAT_KEY}
          onClick={() => {
            showCombat(!combatOpen);
          }}
        >
          {combatButtonLabel(combatOpen)}
        </Button>
        <Button
          testId="sim2-legend"
          sound="select"
          shortcut={LEGEND_KEY}
          onClick={() => {
            setLegendShown((shown) => !shown);
          }}
        >
          {legendButtonLabel(legendShown)}
        </Button>
        <Button
          testId="sim2-reset-view"
          sound="select"
          onClick={() => {
            scene.current?.resetView();
          }}
        >
          Reset view
        </Button>
      </header>

      <div className="simulator-v2-body">
        <section className="map-view" aria-label="Map view">
          {map === null ? (
            <p className="map-view-message warning-text">The Game build has no CombatMap.</p>
          ) : (
            <MapView
              shown={{
                // CSIM2, Combat panel: a Tactical combat is shown on its own ground, on which an Open Door is a Doorway.
                map: showing && combat !== null ? (replayGround ?? combat.ground) : map,
                cutWalls,
                editing: drawing,
                marking: editing,
                acting,
                combat: drawnCombat,
              }}
              scene={scene}
              onPointer={onPointer}
            />
          )}
          {/* CSIM2, Layout: the legend, at the left side of the Map view, while it is shown. */}
          {legendShown ? (
            <ul className="map-legend" data-testid="map-legend" aria-label="Legend">
              {LEGEND.map((entry) => (
                <li key={entry.key}>
                  <span className="map-legend-colour" style={{ background: entry.colour }} />
                  {entry.name}
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        {/* MAPED, Opening the Map editor: while it is open, its panel stands at the right side of the Map view. */}
        {editing && map !== null && history !== null ? (
          <CombatMapEditorPanel
            map={map}
            custom={custom}
            brush={brushId}
            checks={mapChecks(map)}
            canUndo={canUndo(history)}
            canRedo={canRedo(history)}
            onBrush={setBrushId}
            onNew={() => {
              add(newCustomMap(builtIn, customs));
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
              change(resizedCombatMap(map, width, height));
            }}
            onUndo={undo}
            onRedo={redo}
            onExport={() => {
              setDialog('export');
            }}
            onImport={() => {
              setDialog('import');
            }}
            tryItBlocked={
              !mapValid
                ? 'This Combat map is not valid'
                : tactical !== null && !ended
                  ? 'A Tactical combat is under way'
                  : null
            }
            onTryIt={tryIt}
          />
        ) : null}

        {/* CSIM2, Combat panel: while it is open, it stands at the right side of the Map view. */}
        {combatOpen && map !== null ? (
          <CombatPanel
            rows={rows}
            weapons={weapons}
            seed={seed}
            state={tactical}
            replayed={replayed}
            selected={selected}
            options={options}
            picked={target}
            retreatAllowed={retreatAllowed}
            mapValid={mapValid}
            message={setupMessage}
            rejection={rejectionLine}
            moveReadout={hoverMove === null ? null : moveLine(hoverMove)}
            outlookReadout={
              tactical === null || outlook === null ? null : outlookLines(tactical, outlook, outlookShots)
            }
            onRows={(next) => {
              setRows(next);
              setSetupMessage(null);
            }}
            onSeed={(next) => {
              setSeed(next);
              setSetupMessage(null);
            }}
            onPlace={place}
            onSelect={select}
            onRotate={rotate}
            onBegin={begin}
            onBackToSetup={drop}
            onShoot={shoot}
            onEndPhase={endPhase}
            onRetreat={retreat}
            onEndCombat={endCombat}
            onReplay={setReplayAt}
            onNewCombat={drop}
          />
        ) : null}
      </div>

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
            const read = combatMapOfText(text, 'imported');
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
    </main>
  );
}
