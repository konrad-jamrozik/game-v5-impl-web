/**
 * MAPED: the Map editor, which is a way of using the Combat simulator. This holds what it changes, i.e. the Custom Combat
 * maps of Global configuration and the steps of undo, turns what the pointer does on the Map view into Strokes, reads its
 * keys, and hands the panel and the dialogs in `CombatMapEditor.tsx` what they show. What a Stroke or an operation on a
 * Region makes of a Combat map is worked out in `tactical-combat/map-editor.ts` and `tactical-combat/map-regions.ts`.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  mapScoreOf,
  regenerateRectangle,
  resizedCombatMap,
  sameCombatMap,
  type CombatMap,
  type TilePosition,
} from '../../engine/index.ts';
import { FIND_KEY, QUARTER_TURN_KEY } from '../combat-simulator.ts';
import { askToConfirm } from '../confirm.ts';
import { inTextField, isScreenLimitKey } from '../screen-limit-key.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { resetSetting, setSetting, settingValue, useSnapshot } from '../store.ts';
import { VIEW_HELP_PART } from '../tactical-combat/combat-model.ts';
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
} from '../tactical-combat/map-editor.ts';
import {
  biomesByName,
  drawnMapSeed,
  measuresLine,
  openingValues,
  type GenerationValues,
  type Make,
} from '../tactical-combat/map-generation.ts';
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
} from '../tactical-combat/map-regions.ts';
import type { MapPointerEvent, MapSceneHandle } from '../tactical-combat/map-scene.ts';
import { combatMapOfText, combatMapText } from '../tactical-combat/map-text.ts';
import {
  CombatMapEditorPanel,
  ExportMapDialog,
  ImportMapDialog,
  RegenerateControls,
  RegionPart,
} from './CombatMapEditor.tsx';
import type { FightContent } from '../tactical-combat/fight-content.ts';
import type { OwnKeys } from './fight/use-fight-keys.ts';
import { GenerateMapDialog } from './GenerateMapDialog.tsx';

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
export const EDITOR_HELP_PARTS = [...MAP_EDITOR_HELP_PARTS, VIEW_HELP_PART];

/** MAPED, Regions: whether two Regions are the same rectangle of Tiles. */
const sameRegion = (a: Region | null, b: Region | null): boolean =>
  a === b ||
  (a !== null && b !== null && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height);

/** MAPED, Checks: the Map view marks no Tile while the Map editor is closed. */
const NO_MARKS: readonly TilePosition[] = [];

/** Custom Combat maps: a Global configuration setting, which every change the Map editor makes sets. */
export function useCustomMaps(): readonly CombatMap[] {
  const value = settingValue(useSnapshot().configuration, CUSTOM_MAPS_SETTING);
  return useMemo(() => customMapsOf(value), [value]);
}

const store = (next: readonly CombatMap[]): void => {
  void (next.length === 0
    ? resetSetting(CUSTOM_MAPS_SETTING)
    : setSetting(CUSTOM_MAPS_SETTING, customMapsText(next)));
};

export function useMapEditor(on: {
  readonly content: FightContent;
  readonly builtIn: readonly CombatMap[];
  readonly customs: readonly CombatMap[];
  /** The Combat map that the screen shows, whether a Tactical combat can be fought on it, and what shows another. */
  readonly map: CombatMap | null;
  readonly isValid: boolean;
  readonly onMap: (id: string) => void;
  readonly scene: { readonly current: MapSceneHandle | null };
  /** Whether a dialog of the screen itself lies over it, which then takes every key. */
  readonly isCovered: boolean;
  /** Try it: starts a Tactical combat on the Combat map shown, once the Map editor has closed. */
  readonly onTryIt: () => void;
}) {
  const { builtIn, customs, map, scene } = on;
  const { tools, pieces } = on.content;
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
  const [editing, setEditing] = useState(false);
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
  const [dialog, setDialog] = useState<'export' | 'import' | 'generate' | null>(null);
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
  const stroke = useRef<Stroke | null>(null);

  const custom = map !== null && customs.some((item) => item.id === map.id);
  const drawing = editing && custom;
  /** MAPED, Regions: the Region marked, as much of it as lies on the Combat map shown, e.g. after Undo of a Resize. */
  const marked = region === null || map === null ? null : regionWithin(region, map);
  /** MAPED, Stamps: a Paste is under way only while the Map editor is open on a Custom Combat map. */
  const pasted = pasting && drawing ? stamp : null;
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

  /** Shows another Combat map. MAPED, Regions: the Region is unmarked then, and a Paste under way ends. */
  const show = (id: string) => {
    on.onMap(id);
    setSteps(null);
    stroke.current = null;
    marking.current = null;
    setRegion(null);
    setPasting(false);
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
  /** Closes the Map editor, so that the Combat panel shows. A Paste under way ends; the Region stays marked. */
  const close = () => {
    setEditing(false);
    stroke.current = null;
    marking.current = null;
    setPasting(false);
    scene.current?.setHighlight(null);
  };
  /** MAPED, Opening the Map editor: opens or closes it. */
  const toggle = () => {
    stroke.current = null;
    marking.current = null;
    setPasting(false);
    setEditing((on) => !on);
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
  const onPointer = (event: MapPointerEvent): boolean => {
    const handle = scene.current;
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
      !on.isCovered &&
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

  /** The keys of the Map editor, which a dialog over the screen keeps from it. */
  const keys: OwnKeys = {
    // Regions, Cut: Ctrl+X, which the Map editor claimed from the Screen limit.
    first: (event) => {
      if (event !== claimedCut.current) {
        return false;
      }
      claimedCut.current = null;
      cutRegion();
      return true;
    },
    withCtrl: (event, key) => {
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
    },
    plain: (event, key) => {
      const moveBy = MOVE_KEYS.get(event.key);
      const recentIndex = Number(event.key) - 1;
      if (event.key === 'Escape') {
        if (stroke.current !== null) {
          stroke.current = null;
          scene.current?.setHighlight(null);
        } else if (pasted !== null) {
          // Regions: the Escape key ends a Paste under way, and where none is, unmarks the Region.
          setPasting(false);
        } else if (editing && (marking.current !== null || region !== null)) {
          marking.current = null;
          setRegion(null);
        } else {
          return false;
        }
      } else if (key === QUARTER_TURN_KEY && editing && (pasted !== null || marked !== null)) {
        // Stamps: during a Paste the Z key turns the Stamp. Regions, Turn: while a Region is marked, it presses Turn, and
        // Quarter turn only while none is.
        if (pasted !== null || (changing !== null && turnBlocked === null)) {
          playSound(SOUND.select);
          turnRegion();
        }
      } else if (event.key === 'Delete' && editing && marked !== null) {
        deleteRegion();
      } else if (moveBy !== undefined && editing && marked !== null) {
        // Regions, Move: the arrow keys move by 1 Tile in their direction, and by 5 with the Shift key held.
        const tiles = event.shiftKey ? MOVE_TILES.shift : MOVE_TILES.plain;
        moveRegion(moveBy.x * tiles, moveBy.y * tiles);
      } else if (
        editing &&
        Number.isInteger(recentIndex) &&
        recentIndex >= 0 &&
        recentIndex < RECENT_BRUSHES
      ) {
        // Finding a Brush, Recent: while the Map editor is open, the keys 1 to 8 select the Brushes of the row, in place
        // of selecting Speeds.
        if (drawing && recent[recentIndex] !== undefined) {
          playSound(SOUND.select);
          selectRecent(recentIndex);
        }
      } else if (event.key === FIND_KEY && drawing) {
        // Finding a Brush, Find: the Slash key puts the focus in the field.
        findField.current?.focus();
      } else if (key === QUARTER_TURN_KEY && drawing && brushTurns(selectedBrush)) {
        // Brushes, Quarter turn: the Z key presses the button, which is shown for the Brush of a Tile object.
        playSound(SOUND.select);
        turnBrush();
      } else {
        return false;
      }
      event.preventDefault();
      return true;
    },
  };

  /** Opening the Map editor: while it is open, its panel stands at the right side of the Map view. */
  const panel =
    editing && map !== null && history !== null ? (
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
        tryItBlocked={on.isValid ? null : 'This Combat map is not valid'}
        onTryIt={() => {
          close();
          on.onTryIt();
        }}
      />
    ) : null;
  const dialogs = (
    <>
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
    </>
  );

  return {
    isOpen: editing,
    /** Whether the Combat map shown is a Custom Combat map. */
    isCustom: custom,
    /** What the Map view shows of the Map editor. */
    onMap: { editing, region: editing ? marked : null, marks },
    show,
    close,
    toggle,
    onPointer,
    keys,
    panel,
    dialogs,
  };
}
