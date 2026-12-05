/**
 * CSIM2: the Combat simulator V2. One row of controls over the Map view, which draws the Combat map selected. It has
 * no Campaign. The Map view itself is the plain module `combat-v2/map-scene.ts`, which this component only mounts, as
 * the Globe component mounts the globe.
 *
 * MAPED: the Map editor is a way of using this screen. This component holds what it changes, i.e. the Custom Combat
 * maps of Global configuration and the steps of undo, turns what the pointer does on the Map view into Strokes, and
 * hands the panel in `CombatMapEditor.tsx` what it shows.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { resizedCombatMap, type CombatMap } from '../../engine/index.ts';
import {
  EDIT_MAP_KEY,
  NO_WEBGL2_MESSAGE,
  WALLS_KEY,
  editMapButtonLabel,
  legendEntries,
  wallsButtonLabel,
} from '../combat-simulator-v2.ts';
import { askToConfirm } from '../confirm.ts';
import {
  CUSTOM_MAPS_SETTING,
  OPENING_BRUSH,
  brushOf,
  canRedo,
  canUndo,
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

const LEGEND = legendEntries(MAP_PALETTE);

/** What the Map view shows, which the scene is told once it is mounted and at every later change. */
interface Shown {
  readonly map: CombatMap;
  readonly cutWalls: boolean;
  /** MAPED, Opening the Map editor: whether the primary mouse button makes Strokes. */
  readonly editing: boolean;
  /** MAPED, Checks: whether the Map view marks the Tiles a failed check is about. */
  readonly marking: boolean;
}

/** The Map view of one Combat map, or its message. It mounts the scene once and hands every later change down to it. */
function MapView({
  shown,
  scene,
  onPointer,
}: {
  shown: Shown;
  scene: { current: MapSceneHandle | null };
  onPointer: { current: (event: MapPointerEvent) => void };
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
      onPointer: (event) => {
        onPointer.current(event);
      },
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
    });
    return () => {
      live = false;
      mounted?.dispose();
      scene.current = null;
      drawn.current = null;
    };
  }, [offered, scene, onPointer]);

  const { map, cutWalls, editing, marking } = shown;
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
  const [editing, setEditing] = useState(false);
  const [brushId, setBrushId] = useState<BrushId>(OPENING_BRUSH);
  const [dialog, setDialog] = useState<'export' | 'import' | null>(null);
  // MAPED, Undo and redo: the steps of the Custom Combat map shown, forgotten when the select shows another.
  const [steps, setSteps] = useState<{ readonly id: string; readonly history: EditHistory } | null>(null);
  const scene = useRef<MapSceneHandle | null>(null);
  const stroke = useRef<Stroke | null>(null);

  const map = [...builtIn, ...customs].find((item) => item.id === mapId) ?? builtIn[0] ?? customs[0] ?? null;
  const custom = map !== null && customs.some((item) => item.id === map.id);
  const drawing = editing && custom;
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
  /** MAPED, Undo and redo: a change of the Custom Combat map shown by a Stroke, by Resize, or by a new name is one step. */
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

  // MAPED, Strokes: what the pointer does on the Map view, read on the floor, becomes a Stroke of the selected Brush.
  const onPointer = useRef<(event: MapPointerEvent) => void>(() => undefined);
  onPointer.current = (event) => {
    const handle = scene.current;
    if (handle === null || map === null || !drawing) {
      return;
    }
    const brush = brushOf(brushId);
    const { point } = event;
    if (event.kind === 'cancel' || point === null) {
      if (event.kind === 'cancel' || stroke.current === null) {
        stroke.current = null;
        handle.setHighlight(null);
      }
      return;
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
  };

  // CSIM2, Opening the Combat simulator V2: the Escape key shows the Main menu again. Camera, Turn: the Q key and the
  // E key turn the camera. Layout: the W key presses Walls. MAPED: the M key opens and closes the Map editor, Ctrl+Z
  // and Ctrl+Y press Undo and Redo, and the Escape key during a Stroke drops the Stroke and leaves the screen open.
  // A field or the select has its keys to itself.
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
      playSound(SOUND.back);
      onClose();
    } else if (key === 'Q') {
      event.preventDefault();
      scene.current?.turnStep('left');
    } else if (key === 'E') {
      event.preventDefault();
      scene.current?.turnStep('right');
    } else if (key === WALLS_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setCutWalls((cut) => !cut);
    } else if (key === EDIT_MAP_KEY) {
      event.preventDefault();
      playSound(SOUND.select);
      setEditing((on) => !on);
    }
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      keys.current(event);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, []);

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
          onClick={() => {
            setEditing((on) => !on);
          }}
        >
          {editMapButtonLabel(editing)}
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
              shown={{ map, cutWalls, editing: drawing, marking: editing }}
              scene={scene}
              onPointer={onPointer}
            />
          )}
          {/* CSIM2, Layout: the legend, at the left side of the Map view. */}
          <ul className="map-legend" data-testid="map-legend" aria-label="Legend">
            {LEGEND.map((entry) => (
              <li key={entry.key}>
                <span className="map-legend-colour" style={{ background: entry.colour }} />
                {entry.name}
              </li>
            ))}
          </ul>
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
