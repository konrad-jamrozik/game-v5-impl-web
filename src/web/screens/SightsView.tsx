/**
 * SSIM, Firing cone and Hit chance, Sights view: the Combat map drawn as the Map view draws it, seen from the shooter's
 * Weapon voxel toward the Aim point and zoomed so that the target and the Firing cone both fit. Over it stand a circle of
 * the Firing cone, a dashed circle of half of it, within which half the shots fall, and a cross at the Aim point. A click in
 * it makes the point under the pointer the Aim point. The wheel zooms it in toward the pointer, up to 16 times, and out
 * again to the fit, and a drag with the right mouse button moves it while it is zoomed in; the circles, the cross, and
 * the marks of the shots follow. Each Fire flashes at its lower edge, where the muzzle would be seen. SSIM, Layout, Enlarge sights: a neutral button on it swaps its place with the Map
 * view's.
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { TilePosition, VoxelPoint } from '../../engine/index.ts';
import type { CombatView, ScenePoint, ShotMark } from '../tactical-combat/combat-view.ts';
import { MAP_PALETTE } from '../tactical-combat/palette.ts';
import type { OutlineBox } from '../tactical-combat/piece-catalogue.ts';
import { muzzleGlow } from '../tactical-combat/shot-effects.ts';
import { webgl2Offered, type MapPointerEvent, type MapSceneHandle } from '../tactical-combat/map-scene.ts';
import {
  SIGHTS_FIT,
  sightsCameraOf,
  sightsFitPoint,
  sightsPanned,
  sightsPointAt,
  sightsRadius,
  sightsZoomedAt,
  type SightsZoom,
} from '../shooting/shot.ts';
import { Button } from '../ui.tsx';
import { MapView, type MapViewShown } from './MapView.tsx';
import { SpreadCircles } from './SpreadCircles.tsx';

const NO_POINTER = { current: (_event: MapPointerEvent): boolean => false };
const NO_MARKS: readonly TilePosition[] = [];

/** The right mouse button, whose drag moves the view while it is zoomed in. */
const SECONDARY_BUTTON = 2;

/** SSIM, Sights view: how far the flash of a Fire reaches, as shares of the width and of the height of the view. */
const FLASH_WIDE = 0.3;
const FLASH_HIGH = 0.22;

export function SightsView(props: {
  /** What the Map view shows of the ground, which the Sights view shows too. */
  ground: Pick<MapViewShown, 'id' | 'map' | 'look' | 'grid'>;
  /** The Tactical combat as the Sights view draws it: without the shooter, whose Weapon voxel it sees from. */
  combat: CombatView | null;
  /** The shooter's Weapon voxel and the Aim point, in metres, or null while there is no shot to show. */
  eye: ScenePoint | null;
  aim: ScenePoint | null;
  /** The Firing cone, in degrees. */
  spread: number;
  /**
   * The Firing cone the view is fitted to, in degrees. While a Volley is played it is the widest of its Firing cones, so that
   * every circle is whole and the view stays still while they narrow.
   */
  fitSpread: number;
  /** SSIM, Layout, Voxels: the outlines of the bodies, or null while no Voxel is outlined. */
  outlines: readonly OutlineBox[] | null;
  /** Points the body of the target reaches, in metres, which the view keeps in sight. */
  target: readonly ScenePoint[];
  onAim: (point: VoxelPoint) => void;
  /** SSIM, Fire mode, Marks: the points where the shots fired ended. */
  shotMarks: readonly ShotMark[];
  /** SSIM, Layout, Enlarge sights: whether the Sights view stands in the Map view's place, and the button's press. */
  enlarged: boolean;
  onEnlarge: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const overlay = useRef<SVGSVGElement>(null);
  const scene = useRef<MapSceneHandle | null>(null);
  const [offered] = useState(webgl2Offered);
  const [size, setSize] = useState<{ width: number; height: number }>({ width: 1, height: 1 });
  const [zoom, setZoom] = useState<SightsZoom>(SIGHTS_FIT);
  useEffect(() => {
    const element = host.current;
    if (element === null) {
      return undefined;
    }
    const measure = () => {
      setSize({ width: Math.max(1, element.clientWidth), height: Math.max(1, element.clientHeight) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  // A view of another size is shown at the fit again, so that it never shows what lies beyond the fitted view.
  useEffect(() => {
    setZoom(SIGHTS_FIT);
  }, [size]);

  const { eye, aim, spread, fitSpread, target } = props;
  const fitted = useMemo(
    () =>
      eye === null || aim === null
        ? null
        : sightsCameraOf(eye, aim, fitSpread, target, size.width / size.height),
    [eye, aim, fitSpread, target, size],
  );
  const camera = useMemo(() => (fitted === null ? null : { ...fitted, zoom }), [fitted, zoom]);
  const shown: MapViewShown = {
    ...props.ground,
    cutWalls: false,
    roofs: true,
    editing: false,
    marks: NO_MARKS,
    acting: false,
    boxing: false,
    combat: props.combat,
    outlines: props.outlines,
    lookAt: null,
    sights: camera,
    shotMarks: props.shotMarks,
    startingAreas: false,
  };
  const glow = props.combat === null ? 0 : muzzleGlow(props.combat.shots, props.combat.time);
  const flashId = useId();
  const middle = { x: size.width / 2, y: size.height / 2 };
  /** Where a point of the fitted view, in pixels from its middle, stands in the view. */
  const onScreen = (x: number, y: number) => ({
    x: middle.x + (x - zoom.x) * zoom.scale,
    y: middle.y + (y - zoom.y) * zoom.scale,
  });
  const centre = onScreen(0, 0);

  // The wheel zooms toward the pointer. A wheel listener of React is passive, so the page would scroll as well.
  const sizeNow = useRef(size);
  sizeNow.current = size;
  const shownNow = offered && fitted !== null;
  useEffect(() => {
    const element = overlay.current;
    if (!shownNow || element === null) {
      return undefined;
    }
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (event.deltaY === 0) {
        return;
      }
      const box = element.getBoundingClientRect();
      const { width, height } = sizeNow.current;
      const right = event.clientX - box.left - width / 2;
      const down = event.clientY - box.top - height / 2;
      setZoom((was) => sightsZoomedAt(was, event.deltaY < 0, right, down, width, height));
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      element.removeEventListener('wheel', onWheel);
    };
  }, [shownNow]);
  /** The drag of the right mouse button, from where the pointer last was. */
  const drag = useRef<{ x: number; y: number } | null>(null);

  return (
    <div className="ssim-sights" ref={host} data-testid="ssim-sights">
      <MapView shown={shown} scene={scene} onPointer={NO_POINTER} testId="ssim-sights-view" />
      {shownNow && fitted !== null ? (
        <svg
          ref={overlay}
          className="ssim-sights-overlay"
          width={size.width}
          height={size.height}
          role="img"
          aria-label="Firing cone at the Aim point"
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            const point = sightsFitPoint(
              zoom,
              event.clientX - box.left - middle.x,
              event.clientY - box.top - middle.y,
            );
            props.onAim(sightsPointAt(fitted, size.height, point.x, point.y));
          }}
          onContextMenu={(event) => {
            event.preventDefault();
          }}
          onPointerDown={(event) => {
            if (event.button === SECONDARY_BUTTON) {
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = { x: event.clientX, y: event.clientY };
            }
          }}
          onPointerMove={(event) => {
            const from = drag.current;
            if (from === null) {
              return;
            }
            drag.current = { x: event.clientX, y: event.clientY };
            setZoom((was) =>
              sightsPanned(was, event.clientX - from.x, event.clientY - from.y, size.width, size.height),
            );
          }}
          onPointerUp={(event) => {
            drag.current = null;
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              event.currentTarget.releasePointerCapture(event.pointerId);
            }
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
        >
          {glow > 0 ? (
            <>
              <radialGradient id={flashId}>
                <stop offset="0" stopColor={MAP_PALETTE.combat.shots.muzzle} />
                <stop offset="0.35" stopColor={MAP_PALETTE.combat.shots.tracer} stopOpacity={0.6} />
                <stop offset="1" stopColor={MAP_PALETTE.combat.shots.tracer} stopOpacity={0} />
              </radialGradient>
              <ellipse
                cx={middle.x}
                cy={size.height}
                rx={size.width * FLASH_WIDE}
                ry={size.height * FLASH_HIGH}
                fill={`url(#${flashId})`}
                opacity={glow}
                data-testid="ssim-muzzle-flash"
              />
            </>
          ) : null}
          <SpreadCircles
            x={centre.x}
            y={centre.y}
            spread={sightsRadius(fitted, size.height, spread) * zoom.scale}
            half={sightsRadius(fitted, size.height, spread / 2) * zoom.scale}
          />
        </svg>
      ) : null}
      {/* SSIM, Layout, Enlarge sights: a neutral button on the Sights view. */}
      <div className="ssim-sights-actions">
        <Button
          testId="ssim-enlarge-sights"
          sound="select"
          tooltip={
            props.enlarged
              ? 'Give the Sights view and the Map view their own places again'
              : 'Swap the places of the Sights view and the Map view'
          }
          className={props.enlarged ? 'ssim-pressed' : undefined}
          onClick={props.onEnlarge}
        >
          Enlarge sights
        </Button>
      </div>
    </div>
  );
}
