/**
 * CSIM2: the Combat simulator V2. One row of controls over the Map view, which draws the Combat map selected. It has
 * no Campaign and saves nothing. The Map view itself is the plain module `combat-v2/map-scene.ts`, which this
 * component only mounts, as the Globe component mounts the globe.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CombatMap } from '../../engine/index.ts';
import { NO_WEBGL2_MESSAGE, WALLS_KEY, legendEntries, wallsButtonLabel } from '../combat-simulator-v2.ts';
import { mountMapScene, webgl2Offered, type MapSceneHandle } from '../combat-v2/map-scene.ts';
import { MAP_PALETTE } from '../combat-v2/palette.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { theEngine } from '../store.ts';
import { Button, CloseControl } from '../ui.tsx';

const LEGEND = legendEntries(MAP_PALETTE);

/** The Map view of one Combat map, or its message. It mounts the scene once and hands every later change down to it. */
function MapView({
  map,
  cutWalls,
  scene,
}: {
  map: CombatMap;
  cutWalls: boolean;
  scene: { current: MapSceneHandle | null };
}) {
  const host = useRef<HTMLDivElement>(null);
  const [offered] = useState(webgl2Offered);
  // What the scene shows once it is mounted: three.js loads after the first render, and the selection may change first.
  const shown = useRef({ map, cutWalls });
  shown.current = { map, cutWalls };

  useEffect(() => {
    const element = host.current;
    if (!offered || element === null) {
      return undefined;
    }
    let live = true;
    let mounted: MapSceneHandle | null = null;
    void mountMapScene(element, { ...shown.current, palette: MAP_PALETTE }).then((handle) => {
      if (!live) {
        handle.dispose();
        return;
      }
      mounted = handle;
      scene.current = handle;
      handle.setMap(shown.current.map);
      handle.setCutWalls(shown.current.cutWalls);
    });
    return () => {
      live = false;
      mounted?.dispose();
      scene.current = null;
    };
  }, [offered, scene]);

  useEffect(() => {
    scene.current?.setMap(map);
  }, [map, scene]);
  useEffect(() => {
    scene.current?.setCutWalls(cutWalls);
  }, [cutWalls, scene]);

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
  const maps = useMemo<readonly CombatMap[]>(() => {
    const result = session.combatSimulator.getCombatMaps();
    return result.ok ? result.value : [];
  }, [session]);
  // CSIM2, Layout: the screen opens with the first Combat map, and with walls cut down.
  const [mapId, setMapId] = useState(maps[0]?.id ?? '');
  const [cutWalls, setCutWalls] = useState(true);
  const scene = useRef<MapSceneHandle | null>(null);
  const map = maps.find((item) => item.id === mapId) ?? null;

  // CSIM2, Opening the Combat simulator V2: the Escape key shows the Main menu again. Camera, Turn: the Q key and the
  // E key turn the camera, except while the select has the keys, where a letter picks a Combat map.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLSelectElement || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        playSound(SOUND.back);
        onClose();
      } else if (event.key === 'q' || event.key === 'Q') {
        event.preventDefault();
        scene.current?.turnStep('left');
      } else if (event.key === 'e' || event.key === 'E') {
        event.preventDefault();
        scene.current?.turnStep('right');
      } else if (event.key.toUpperCase() === WALLS_KEY) {
        // Layout, Walls: the W key presses the button.
        event.preventDefault();
        playSound(SOUND.select);
        setCutWalls((cut) => !cut);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return (
    <main className="simulator simulator-v2" data-testid="combat-simulator-v2">
      <CloseControl testId="simulator-v2-close" title="Back to the Main menu" onClose={onClose} />
      <header className="simulator-head simulator-v2-head">
        <h1>Combat simulator V2</h1>
        <label className="inline">
          <span>Combat map</span>
          <select
            data-testid="sim2-map"
            value={mapId}
            onChange={(event) => {
              setMapId(event.target.value);
            }}
          >
            {maps.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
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
          testId="sim2-reset-view"
          sound="select"
          onClick={() => {
            scene.current?.resetView();
          }}
        >
          Reset view
        </Button>
      </header>

      <section className="map-view" aria-label="Map view">
        {map === null ? (
          <p className="map-view-message warning-text">The Game build has no CombatMap.</p>
        ) : (
          <MapView map={map} cutWalls={cutWalls} scene={scene} />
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
    </main>
  );
}
