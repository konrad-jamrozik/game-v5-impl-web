/**
 * SSIM, Spread and Hit chance, Sights view: the Combat map drawn as the Map view draws it, seen from the shooter's
 * Weapon voxel toward the Aim point and zoomed so that the target and the Spread both fit. Over it stand a circle of
 * the Spread, a dashed circle of half of it, within which half the shots fall, and a cross at the Aim point. A click in
 * it makes the point under the pointer the Aim point. The wheel zooms it in toward the pointer, up to 16 times, and out
 * again to the fit, and a drag with the right mouse button moves it while it is zoomed in; the circles, the cross, and
 * the marks of the shots follow. SSIM, Layout, Enlarge sights: a neutral button on it swaps its place with the Map
 * view's.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { TilePosition, VoxelPoint } from '../../engine/index.ts';
import type { CombatView, ScenePoint, ShotMark } from '../combat-v2/combat-view.ts';
import type { OutlineBox } from '../combat-v2/piece-catalogue.ts';
import { webgl2Offered, type MapPointerEvent, type MapSceneHandle } from '../combat-v2/map-scene.ts';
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

/** The half-length of each arm of the cross at the Aim point, in pixels. */
const CROSS = 7;

const NO_POINTER = { current: (_event: MapPointerEvent): boolean => false };
const NO_MARKS: readonly TilePosition[] = [];

/** The right mouse button, whose drag moves the view while it is zoomed in. */
const SECONDARY_BUTTON = 2;

export function SightsView(props: {
  /** What the Map view shows of the ground, which the Sights view shows too. */
  ground: Pick<MapViewShown, 'id' | 'map' | 'look' | 'grid'>;
  /** The Tactical combat as the Sights view draws it: without the shooter, whose Weapon voxel it sees from. */
  combat: CombatView | null;
  /** The shooter's Weapon voxel and the Aim point, in metres, or null while there is no shot to show. */
  eye: ScenePoint | null;
  aim: ScenePoint | null;
  /** The Spread, in degrees. */
  spread: number;
  /**
   * The Spread the view is fitted to, in degrees: SSIM, Volley playback: that of the first Fire, so that the view stays
   * still while the circles show the Spread of each time.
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
          aria-label="Spread at the Aim point"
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
          <circle
            className="ssim-spread-circle"
            cx={centre.x}
            cy={centre.y}
            r={sightsRadius(fitted, size.height, spread) * zoom.scale}
          />
          <circle
            className="ssim-spread-half"
            cx={centre.x}
            cy={centre.y}
            r={sightsRadius(fitted, size.height, spread / 2) * zoom.scale}
          />
          <path
            className="ssim-aim-cross"
            d={`M ${centre.x - CROSS} ${centre.y} H ${centre.x + CROSS} M ${centre.x} ${centre.y - CROSS} V ${centre.y + CROSS}`}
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
