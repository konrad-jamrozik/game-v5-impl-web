/**
 * CSIM, Map view: the Map view of one Combat map as a React component, which the Combat simulator and the Shooting
 * simulator (SSIM, Layout) both show. It mounts the plain module `tactical-combat/map-scene.ts` once and hands every later
 * change down to it. SSIM, Firing cone and Hit chance, Sights view: the same scene seen through the sights of a shooter.
 */
import { useEffect, useRef, useState } from 'react';
import type { Side, TilePosition } from '../../engine/index.ts';
import { NO_WEBGL2_MESSAGE } from '../combat-simulator.ts';
import type { CameraState } from '../tactical-combat/camera.ts';
import type { CombatView, ShotMark } from '../tactical-combat/combat-view.ts';
import type { MapLook, MapShown } from '../tactical-combat/map-model.ts';
import type { Region } from '../tactical-combat/map-regions.ts';
import {
  mountMapScene,
  webgl2Offered,
  type MapPointerEvent,
  type MapSceneHandle,
  type SightsCamera,
} from '../tactical-combat/map-scene.ts';
import { MAP_PALETTE } from '../tactical-combat/palette.ts';
import type { OutlineBox } from '../tactical-combat/piece-catalogue.ts';
import type { FireVoxelBox } from '../tactical-combat/voxels-of-fire.ts';

/** What the Map view shows, which the scene is told once it is mounted and at every later change. */
export interface MapViewShown {
  /** The identifier of the Combat map shown. */
  readonly id: string;
  /**
   * CSIM, Drawing of the Pieces: what the Map view shows of the Combat map: its Pieces, which of its Doors are Open
   * Doors, and the broken Voxel columns of its Pieces.
   */
  readonly map: MapShown;
  readonly cutWalls: boolean;
  /** CSIM, Layout, Look: the look of the Map view. */
  readonly look: MapLook;
  /** CSIM, Layout, Roofs: whether roofs are shown. */
  readonly roofs: boolean;
  /** CSIM, Layout, Crowns: whether Crowns are shown; they are where left out. */
  readonly crowns?: boolean;
  /** CSIM, Layout, Grid: whether the grid of Tiles is shown. */
  readonly grid: boolean;
  /**
   * MAPED, Opening the Map editor: whether it is open, so that the pointer is read on the floor: the primary mouse
   * button makes Strokes on a Custom Combat map, and with the Shift key held marks a Region on any Combat map.
   */
  readonly editing: boolean;
  /** MAPED, Regions: the Region marked, which the Map view outlines; none where null or left out. */
  readonly region?: Region | null;
  /** MAPED, Checks: the Tiles a failed check is about, which the Map view marks; none while the Map editor is closed. */
  readonly marks: readonly TilePosition[];
  /** CSIM, Combatants on the Map view: whether the pointer is read on the floor, so that a click acts. */
  readonly acting: boolean;
  /** CSIM, Orders by pointer, Selection box: whether a drag with the primary mouse button draws a Selection box. */
  readonly boxing: boolean;
  /** CSIM, Combatants on the Map view: the Tactical combat the Map view draws, or none. */
  readonly combat: CombatView | null;
  /** PCAT, Panel, Voxel outlines: the outlines of the bodies of the figures, or null while no outline is drawn. */
  readonly outlines: readonly OutlineBox[] | null;
  /** CSIM, PoV view, Line of fire: the Voxels of the figures by whether a shot can reach them; none where left out. */
  readonly voxelsOfFire?: readonly FireVoxelBox[] | null;
  /** PCAT, Panel, Kinds: the point of the floor the camera moves to; another value moves it again, null never. */
  readonly lookAt: { readonly x: number; readonly z: number } | null;
  /** TREC, Flags: where the camera is put; another value puts it there again, null, or left out, never. */
  readonly camera?: CameraState | null;
  /**
   * SSIM, Firing cone and Hit chance, Sights view: where the camera of the sights stands and what it looks at; null, or left
   * out, for the camera of the Map view.
   */
  readonly sights?: SightsCamera | null;
  /** SSIM, Fire mode, Marks: the points where the shots fired ended; none where left out. */
  readonly shotMarks?: readonly ShotMark[];
  /**
   * SSIM, Ground, and MSCR: whether the Starting areas are drawn on the floor, or that of one side alone;
   * both are drawn where left out. It is read once, as the scene is mounted.
   */
  readonly startingAreas?: boolean | Side;
}

const NO_SHOT_MARKS: readonly ShotMark[] = [];

/** The Map view of one Combat map, or its message. It mounts the scene once and hands every later change down to it. */
export function MapView({
  shown,
  scene,
  onPointer,
  testId = 'map-view',
}: {
  shown: MapViewShown;
  scene: { current: MapSceneHandle | null };
  onPointer: { current: (event: MapPointerEvent) => boolean };
  /** The test id of the canvas, and with "-message" that of the message in its place. */
  testId?: string;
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
      look: latest.current.look,
      roofs: latest.current.roofs,
      crowns: latest.current.crowns ?? true,
      grid: latest.current.grid,
      startingAreas: latest.current.startingAreas ?? true,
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
      drawn.current = now.id;
      if (now.camera != null) {
        handle.setCamera(now.camera);
      }
      handle.setCutWalls(now.cutWalls);
      handle.setLook(now.look);
      handle.setRoofs(now.roofs);
      handle.setCrowns(now.crowns ?? true);
      handle.setGrid(now.grid);
      handle.setEditing(now.editing);
      handle.setRegion(now.region ?? null);
      handle.setMarks(now.marks);
      handle.setActing(now.acting);
      handle.setBoxing(now.boxing);
      handle.setCombatView(now.combat);
      handle.setVoxelOutlines(now.outlines);
      handle.setVoxelsOfFire(now.voxelsOfFire ?? null);
      handle.setSights(now.sights ?? null);
      handle.setShotMarks(now.shotMarks ?? NO_SHOT_MARKS);
    });
    return () => {
      live = false;
      mounted?.dispose();
      scene.current = null;
      drawn.current = null;
    };
  }, [offered, scene, onPointer]);

  const { id, map, cutWalls, look, roofs, grid, editing, marks, acting, boxing, combat, outlines, lookAt } =
    shown;
  const sights = shown.sights ?? null;
  const shotMarks = shown.shotMarks ?? NO_SHOT_MARKS;
  const region = shown.region ?? null;
  useEffect(() => {
    scene.current?.setRegion(region);
  }, [region, scene]);
  useEffect(() => {
    scene.current?.setShotMarks(shotMarks);
  }, [shotMarks, scene]);
  useEffect(() => {
    const handle = scene.current;
    if (handle === null) {
      return;
    }
    // Another Combat map is shown in the opening view; a change of the one shown keeps the camera where it stands.
    if (drawn.current === id) {
      handle.updateMap(map);
    } else {
      handle.setMap(map);
      drawn.current = id;
      handle.setHighlight(null);
    }
  }, [id, map, scene]);
  useEffect(() => {
    scene.current?.setCutWalls(cutWalls);
  }, [cutWalls, scene]);
  useEffect(() => {
    scene.current?.setLook(look);
  }, [look, scene]);
  useEffect(() => {
    scene.current?.setRoofs(roofs);
  }, [roofs, scene]);
  const crowns = shown.crowns ?? true;
  useEffect(() => {
    scene.current?.setCrowns(crowns);
  }, [crowns, scene]);
  useEffect(() => {
    scene.current?.setGrid(grid);
  }, [grid, scene]);
  useEffect(() => {
    scene.current?.setEditing(editing);
    if (!editing) {
      scene.current?.setHighlight(null);
    }
  }, [editing, scene]);
  useEffect(() => {
    scene.current?.setMarks(marks);
  }, [marks, scene]);
  useEffect(() => {
    scene.current?.setActing(acting);
  }, [acting, scene]);
  useEffect(() => {
    scene.current?.setBoxing(boxing);
  }, [boxing, scene]);
  useEffect(() => {
    scene.current?.setCombatView(combat);
  }, [combat, scene]);
  useEffect(() => {
    scene.current?.setVoxelOutlines(outlines);
  }, [outlines, scene]);
  const voxelsOfFire = shown.voxelsOfFire ?? null;
  useEffect(() => {
    scene.current?.setVoxelsOfFire(voxelsOfFire);
  }, [voxelsOfFire, scene]);
  useEffect(() => {
    if (lookAt !== null) {
      scene.current?.lookAt(lookAt.x, lookAt.z);
    }
  }, [lookAt, scene]);
  const camera = shown.camera ?? null;
  useEffect(() => {
    if (camera !== null) {
      scene.current?.setCamera(camera);
    }
  }, [camera, scene]);
  useEffect(() => {
    scene.current?.setSights(sights);
  }, [sights, scene]);

  return offered ? (
    <div ref={host} className="map-view-canvas" data-testid={testId} />
  ) : (
    <p className="map-view-message" data-testid={`${testId}-message`}>
      {NO_WEBGL2_MESSAGE}
    </p>
  );
}
