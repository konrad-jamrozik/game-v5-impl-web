/**
 * CSIM, PoV view: the Tactical combat as the selected Combatant sees it over its weapon, with a circle of the Firing cone, a
 * dashed circle of half of it, and a cross at the Aim point from the start of an Aim to the end of the Recover. It
 * stands in a corner of the Map view, or over the whole of it while it is enlarged, and follows what the Map view
 * draws: a fight that runs or is paused, and its replay.
 */
import { useEffect, useRef, useState } from 'react';
import type { Side, TilePosition } from '../../engine/index.ts';
import { POV_KEY, type ShotProgress } from '../tactical-combat/combat-model.ts';
import { webgl2Offered, type MapPointerEvent, type MapSceneHandle } from '../tactical-combat/map-scene.ts';
import { MAP_PALETTE } from '../tactical-combat/palette.ts';
import type { OutlineBox } from '../tactical-combat/piece-catalogue.ts';
import { FIRE_VOXEL_LEGEND, type FireVoxelBox } from '../tactical-combat/voxels-of-fire.ts';
import {
  povAimAt,
  povCamera,
  povEased,
  povZoomed,
  type PovLook,
  type PovShown,
} from '../tactical-combat/pov.ts';
import { sightsRadius } from '../shooting/shot.ts';
import { Button, CloseControl } from '../ui.tsx';
import { MapView, type MapViewShown } from './MapView.tsx';
import { AimCircles, SpreadCircles } from './SpreadCircles.tsx';

const NO_POINTER = { current: (_event: MapPointerEvent): boolean => false };
const NO_MARKS: readonly TilePosition[] = [];

/** How long the first frame in which the camera comes round is taken to last, in milliseconds. */
const FIRST_FRAME = 16;

const stillness = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function PovView(props: {
  /** What the Map view shows of the ground, which the PoV view shows too, with its walls at their full height. */
  ground: Pick<MapViewShown, 'id' | 'map' | 'look' | 'grid'>;
  /** What it shows, or null where `message` stands in its place. */
  shown: PovShown | null;
  message: string | null;
  /** The name and the side of the Combatant, and what it does; null while no Combatant is selected. */
  heading: { readonly name: string; readonly side: Side; readonly doing: string } | null;
  /** The Firing cone and the Hit chance of the shot it aims, or null outside an Aim. */
  shot: string | null;
  /** Progress of the shot: what the second line of its head reads, or null while there is nothing to read. */
  progress: ShotProgress | null;
  /** CSIM, Layout, Voxels: the outlines of the bodies it shows, or null while no Voxel is outlined. */
  outlines: readonly OutlineBox[] | null;
  /** Line of fire: the Voxels of the others by whether a shot can reach them, or null while they are not shown. */
  voxelsOfFire: readonly FireVoxelBox[] | null;
  lineOfFire: boolean;
  onLineOfFire: () => void;
  /** Whether the circles of the start of an Aim and of its first Fire stand around the present one. */
  aimCircles: boolean;
  onAimCircles: () => void;
  enlarged: boolean;
  onEnlarge: () => void;
  onClose: () => void;
}) {
  const { shown, message, heading } = props;
  const progress = message === null ? props.progress : null;
  const picture = useRef<HTMLDivElement>(null);
  const scene = useRef<MapSceneHandle | null>(null);
  const [offered] = useState(webgl2Offered);
  const [size, setSize] = useState<{ width: number; height: number }>({ width: 1, height: 1 });
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const element = picture.current;
    if (element === null) {
      return undefined;
    }
    const measure = () => {
      setSize({ width: Math.max(1, element.clientWidth), height: Math.max(1, element.clientHeight) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    // The mouse wheel zooms. A wheel listener of React is passive, so the page would scroll as well.
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (event.deltaY !== 0) {
        setZoom((was) => povZoomed(was, event.deltaY < 0));
      }
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      observer.disconnect();
      element.removeEventListener('wheel', onWheel);
    };
  }, []);

  // The camera comes round to where the Combatant looks, over a moment in which frames run though the fight is paused.
  const [came, setCame] = useState<{ readonly combatant: string; readonly look: PovLook } | null>(null);
  /** When the last frame in which it came round was drawn, or null while it is there. */
  const moved = useRef<number | null>(null);
  const wanted = shown?.look ?? null;
  const look = shown === null || came?.combatant !== shown.combatant ? wanted : came.look;
  const combatant = shown?.combatant ?? null;
  const { turn, rise, high, spread } = wanted ?? { turn: 0, rise: 0, high: 0, spread: null };
  useEffect(() => {
    if (combatant === null || look === null) {
      return undefined;
    }
    const to: PovLook = { turn, rise, high, spread };
    if (look.turn === turn && look.rise === rise && look.high === high && look.spread === spread) {
      // It is there, and starts from here to wherever the Combatant looks next.
      moved.current = null;
      setCame((was) => (was?.combatant === combatant && was.look === look ? was : { combatant, look }));
      return undefined;
    }
    const frame = requestAnimationFrame((now) => {
      const since = moved.current === null ? FIRST_FRAME : now - moved.current;
      moved.current = now;
      setCame({ combatant, look: stillness() ? to : povEased(look, to, since) });
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [combatant, look, turn, rise, high, spread]);

  const camera = shown === null || look === null ? null : povCamera(shown.eye, look, zoom);
  const aim =
    camera === null || look === null || wanted === null ? null : povAimAt(camera, look, wanted, size.height);
  return (
    <section
      className={`pov-view${props.enlarged ? ' pov-view-enlarged' : ''}`}
      aria-label="PoV view"
      data-testid="pov-view"
      onContextMenu={(event) => {
        event.preventDefault();
      }}
    >
      <div className="pov-view-head">
        <span className="pov-view-title">
          <strong style={heading === null ? undefined : { color: MAP_PALETTE.areas[heading.side] }}>
            {heading === null ? 'PoV' : heading.name}
          </strong>
          {heading === null || message !== null ? null : (
            <span className="pov-view-doing" data-testid="pov-view-doing">
              {heading.doing}
            </span>
          )}
          {props.shot === null || message !== null ? null : (
            <span className="pov-view-shot num" data-testid="pov-view-shot">
              {props.shot}
            </span>
          )}
        </span>
        <Button
          testId="pov-view-enlarge"
          sound="select"
          tooltip={
            props.enlarged
              ? 'Put the PoV view back in the corner of the Map view'
              : 'Let the PoV view cover the Map view'
          }
          onClick={props.onEnlarge}
        >
          {props.enlarged ? 'Reduce' : 'Enlarge'}
        </Button>
        <CloseControl
          testId="pov-view-close"
          title={`Close the PoV view (${POV_KEY})`}
          escape={false}
          onClose={props.onClose}
        />
      </div>
      {/* Progress of the shot: the line keeps its place while it is empty, so that the picture never moves. */}
      <div className="pov-view-progress">
        <span data-testid="pov-view-progress">{progress?.text ?? ''}</span>
        {progress === null || progress.aimed === null ? null : (
          <span className="pov-view-aimed" aria-hidden="true" style={{ width: `${progress.aimed * 100}%` }} />
        )}
      </div>
      <div className="pov-view-picture" ref={picture}>
        {shown === null || camera === null ? null : (
          <MapView
            shown={{
              ...props.ground,
              cutWalls: false,
              roofs: true,
              editing: false,
              marks: NO_MARKS,
              acting: false,
              boxing: false,
              combat: shown.combat,
              outlines: props.outlines,
              voxelsOfFire: props.voxelsOfFire,
              lookAt: null,
              sights: camera,
              startingAreas: false,
            }}
            scene={scene}
            onPointer={NO_POINTER}
            testId="pov-view-canvas"
          />
        )}
        {/* What lies over the picture takes the pointer, so that nothing moves the camera of the scene under it. */}
        <svg
          className="pov-view-overlay"
          width={size.width}
          height={size.height}
          role="img"
          aria-label="Firing cone"
        >
          {!offered || camera === null || aim === null || look === null || look.spread === null ? null : (
            <SpreadCircles
              x={size.width / 2 + aim.x}
              y={size.height / 2 + aim.y}
              spread={sightsRadius(camera, size.height, look.spread)}
              half={sightsRadius(camera, size.height, look.spread / 2)}
            />
          )}
          {!offered ||
          !props.aimCircles ||
          shown === null ||
          shown.aim === null ||
          camera === null ||
          aim === null ||
          look === null ||
          look.spread === null ? null : (
            <AimCircles
              x={size.width / 2 + aim.x}
              y={size.height / 2 + aim.y}
              width={size.width}
              height={size.height}
              radiusOf={(spread) => sightsRadius(camera, size.height, spread)}
              start={shown.aim.startSpread}
              now={look.spread}
              fire={shown.aim.fireSpread}
            />
          )}
        </svg>
        <div className="pov-view-switches">
          <Button
            testId="pov-view-aim-circles"
            sound="select"
            className={props.aimCircles ? 'combat-marked' : ''}
            pressed={props.aimCircles}
            tooltip="During an Aim, also show the Firing cone as the Aim started and the one that its first Fire will have"
            onClick={props.onAimCircles}
          >
            Aim circles
          </Button>
          <Button
            testId="pov-view-line-of-fire"
            sound="select"
            className={props.lineOfFire ? 'combat-marked' : ''}
            pressed={props.lineOfFire}
            tooltip="Colour every Voxel of the other Combatants by whether a shot from here can hit it, or a Piece or somebody else stands in the way"
            onClick={props.onLineOfFire}
          >
            Line of fire
          </Button>
        </div>
        {props.lineOfFire && message === null ? (
          <ul className="pov-view-legend" data-testid="pov-view-legend" aria-label="Line of fire">
            {FIRE_VOXEL_LEGEND.map(({ kind, name, colour }) => (
              <li key={kind}>
                <span className="map-legend-colour" style={{ color: colour }} />
                {name}
              </li>
            ))}
          </ul>
        ) : null}
        {message === null ? null : (
          <p className="pov-view-message" data-testid="pov-view-message">
            {message}
          </p>
        )}
      </div>
    </section>
  );
}
