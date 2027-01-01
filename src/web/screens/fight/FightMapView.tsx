/**
 * CSIM, Layout, and MSCR: the Map view of a screen on which a Tactical combat shows, with what stands over it: the PoV
 * view, the Music control, and the legend. Before there is a Tactical combat it shows the Combat map alone.
 */
import type { ComponentProps, ReactNode } from 'react';
import type { CombatMap } from '../../../engine/index.ts';
import type { MapShown } from '../../tactical-combat/map-model.ts';
import type { MapSceneHandle } from '../../tactical-combat/map-scene.ts';
import { useSnapshot } from '../../store.ts';
import { MapView, type MapViewShown } from '../MapView.tsx';
import { MusicControl } from '../MusicControl.tsx';
import type { OptionsHeld } from './FightControls.tsx';
import { FightPov } from './FightOnMap.tsx';
import { MapLegend } from './MapLegend.tsx';
import type { FightPointer } from './use-fight-pointer.ts';
import type { FightView } from './use-fight-view.ts';
import type { FightOnScreen } from './use-fight.ts';

/** What the Map view shows in place of the Combat map and of the Tactical combat, e.g. the Piece catalogue. */
interface ShownInstead extends Pick<MapViewShown, 'id' | 'map' | 'combat' | 'outlines' | 'lookAt'> {
  /** Whether it has Starting areas, which the legend then names. */
  readonly startingAreas: boolean;
}

/** What the Map view shows while nothing on it is edited. */
const NOT_EDITED: Pick<MapViewShown, 'editing' | 'region' | 'marks'> = {
  editing: false,
  region: null,
  marks: [],
};

export function FightMapView({
  held,
  view,
  pointer: { onPointer },
  options,
  setOptions,
  scene,
  map,
  ground,
  startingAreas = true,
  edited = NOT_EDITED,
  instead = null,
  musicShown,
  children,
}: OptionsHeld & {
  held: FightOnScreen;
  view: FightView;
  pointer: Pick<FightPointer, 'onPointer'>;
  scene: { current: MapSceneHandle | null };
  /** The Combat map, and what the Map view shows of it: the ground of the Tactical combat, where one shows. */
  map: CombatMap | null;
  ground: MapShown | null;
  /** Whether the Starting areas show, or that of one side alone. */
  startingAreas?: ComponentProps<typeof MapLegend>['startingAreas'];
  edited?: typeof NOT_EDITED;
  instead?: ShownInstead | null;
  musicShown: boolean;
  /** What stands in the place of the Map view while there is no Combat map. */
  children: ReactNode;
}) {
  const snapshot = useSnapshot();
  const looks = {
    cutWalls: options.cutWalls,
    look: options.look,
    roofs: options.roofsShown,
    crowns: options.crownsShown,
    grid: options.gridShown,
  };
  return (
    <section className="map-view" aria-label="Map view">
      {/* Both are the same Map view, so that its scene is not mounted anew where one takes the place of the other. */}
      {instead !== null ? (
        <MapView
          shown={{
            ...looks,
            ...NOT_EDITED,
            id: instead.id,
            map: instead.map,
            acting: true,
            boxing: false,
            combat: instead.combat,
            outlines: instead.outlines,
            lookAt: instead.lookAt,
          }}
          scene={scene}
          onPointer={onPointer}
        />
      ) : map === null || ground === null ? (
        children
      ) : (
        <MapView
          shown={{
            ...looks,
            ...edited,
            id: map.id,
            map: ground,
            acting: view.shown !== null,
            // Orders by pointer, Selection box: while the checkbox is on, a drag draws a Selection box.
            boxing: view.fighting !== null && options.ordersByPointerOn,
            combat: view.combat,
            outlines: view.outlines,
            lookAt: null,
            camera: held.recorded.camera,
            startingAreas,
          }}
          scene={scene}
          onPointer={onPointer}
        />
      )}
      {map === null || ground === null ? null : (
        <FightPov view={view} map={map} ground={ground} options={options} setOptions={setOptions} />
      )}
      {musicShown ? <MusicControl snapshot={snapshot} over="map-view" testIdPrefix="sim2-" /> : null}
      <MapLegend
        view={view}
        options={options}
        setOptions={setOptions}
        startingAreas={instead === null ? startingAreas : instead.startingAreas}
        outlines={instead === null ? options.voxelsShown : instead.outlines !== null}
      />
    </section>
  );
}
