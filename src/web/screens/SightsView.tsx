/**
 * SSIM, Spread and Hit chance, Sights view: the Combat map drawn as the Map view draws it, seen from the shooter's
 * Weapon voxel toward the Aim point and zoomed so that the target and the Spread both fit. Over it stand a circle of
 * the Spread, a dashed circle of half of it, within which half the shots fall, and a cross at the Aim point. A click in
 * it makes the point under the pointer the Aim point.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { TilePosition, VoxelPoint } from '../../engine/index.ts';
import type { CombatView, ScenePoint, ShotMark } from '../combat-v2/combat-view.ts';
import { webgl2Offered, type MapPointerEvent, type MapSceneHandle } from '../combat-v2/map-scene.ts';
import { sightsCameraOf, sightsPointAt, sightsRadius } from '../shooting/shot.ts';
import { MapView, type MapViewShown } from './MapView.tsx';

/** The half-length of each arm of the cross at the Aim point, in pixels. */
const CROSS = 7;

const NO_POINTER = { current: (_event: MapPointerEvent): boolean => false };
const NO_MARKS: readonly TilePosition[] = [];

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
  /** Points the body of the target reaches, in metres, which the view keeps in sight. */
  target: readonly ScenePoint[];
  onAim: (point: VoxelPoint) => void;
  /** SSIM, Fire mode, Marks: the points where the shots fired ended. */
  shotMarks: readonly ShotMark[];
}) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<MapSceneHandle | null>(null);
  const [offered] = useState(webgl2Offered);
  const [size, setSize] = useState<{ width: number; height: number }>({ width: 1, height: 1 });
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

  const { eye, aim, spread, target } = props;
  const camera = useMemo(
    () =>
      eye === null || aim === null
        ? null
        : sightsCameraOf(eye, aim, spread, target, size.width / size.height),
    [eye, aim, spread, target, size],
  );
  const shown: MapViewShown = {
    ...props.ground,
    cutWalls: false,
    roofs: true,
    editing: false,
    marks: NO_MARKS,
    acting: false,
    boxing: false,
    combat: props.combat,
    outlines: null,
    lookAt: null,
    sights: camera,
    shotMarks: props.shotMarks,
  };
  const middle = { x: size.width / 2, y: size.height / 2 };

  return (
    <div className="ssim-sights" ref={host} data-testid="ssim-sights">
      <MapView shown={shown} scene={scene} onPointer={NO_POINTER} testId="ssim-sights-view" />
      {offered && camera !== null ? (
        <svg
          className="ssim-sights-overlay"
          width={size.width}
          height={size.height}
          role="img"
          aria-label="Spread at the Aim point"
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            props.onAim(
              sightsPointAt(
                camera,
                size.height,
                event.clientX - box.left - middle.x,
                event.clientY - box.top - middle.y,
              ),
            );
          }}
        >
          <circle
            className="ssim-spread-circle"
            cx={middle.x}
            cy={middle.y}
            r={sightsRadius(camera, size.height, spread)}
          />
          <circle
            className="ssim-spread-half"
            cx={middle.x}
            cy={middle.y}
            r={sightsRadius(camera, size.height, spread / 2)}
          />
          <path
            className="ssim-aim-cross"
            d={`M ${middle.x - CROSS} ${middle.y} H ${middle.x + CROSS} M ${middle.x} ${middle.y - CROSS} V ${middle.y + CROSS}`}
          />
        </svg>
      ) : null}
    </div>
  );
}
