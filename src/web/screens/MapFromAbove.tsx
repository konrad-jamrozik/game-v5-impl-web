/**
 * MVIEW, Combat map from above: the picture of a Combat map without its roofs, and the dialog that shows it as large as
 * the screen lets it be.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import type { CombatMap, Side } from '../../engine/index.ts';
import type { KnownCombatMap } from '../combat-maps.ts';
import { mapFromAbove, type MapShape } from '../tactical-combat/map-from-above.ts';
import { MAP_PALETTE } from '../tactical-combat/palette.ts';
import { groupDigits } from '../format.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { CloseControl } from '../ui.tsx';

/** The sides whose Starting areas a picture shows, unless it says otherwise: the Player never learns the Enemies'. */
const SIDES_SHOWN: readonly Side[] = ['agents'];

/** "32 × 24 Tiles": the size of a Combat map, from west to east and from north to south. */
export const mapSizeText = (map: Pick<CombatMap, 'width' | 'height'>): string =>
  `${groupDigits(map.width)} × ${groupDigits(map.height)} Tiles`;

/** Paints the shapes, each from a whole pixel to a whole pixel, so that no seam shows between two beside each other. */
function paint(canvas: HTMLCanvasElement, map: CombatMap, shapes: readonly MapShape[]): void {
  const pen = canvas.getContext('2d');
  if (pen === null) {
    return;
  }
  const scale = canvas.width / map.width;
  const place = (tiles: number) => Math.round(tiles * scale);
  for (const shape of shapes) {
    const [left, top] = [place(shape.x), place(shape.y)];
    const width = Math.max(1, place(shape.x + shape.width) - left);
    const height = Math.max(1, place(shape.y + shape.height) - top);
    pen.globalAlpha = shape.opacity;
    pen.fillStyle = shape.colour;
    if (shape.round) {
      pen.beginPath();
      pen.ellipse(left + width / 2, top + height / 2, width / 2, height / 2, 0, 0, 2 * Math.PI);
      pen.fill();
    } else {
      pen.fillRect(left, top, width, height);
    }
  }
  pen.globalAlpha = 1;
}

/**
 * The picture, as wide as its place lets it be and drawn at the resolution of the screen. What a screen draws over it,
 * its child, covers the whole of it.
 */
export function MapFromAbove(props: {
  shown: KnownCombatMap;
  /** What the picture shows, for whoever cannot see it. */
  label: string;
  /** The sides whose Starting areas it shows. */
  sides?: readonly Side[];
  testId?: string;
  children?: ReactNode;
}) {
  const { map, pieces } = props.shown;
  const { sides = SIDES_SHOWN } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const shapes = useMemo(() => mapFromAbove(map, pieces, sides), [map, pieces, sides]);
  useLayoutEffect(() => {
    const element = canvas.current;
    if (element === null) {
      return undefined;
    }
    let painted = 0;
    const fit = () => {
      const width = Math.round(element.clientWidth * (window.devicePixelRatio || 1));
      if (width > 0 && width !== painted) {
        painted = width;
        element.width = width;
        element.height = Math.round((width * map.height) / map.width);
        paint(element, map, shapes);
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [map, shapes]);
  return (
    <div
      className="map-from-above"
      style={{ aspectRatio: `${map.width} / ${map.height}` }}
      data-testid={props.testId}
    >
      <canvas ref={canvas} role="img" aria-label={props.label} />
      {props.children}
    </div>
  );
}

/** The Combat map as large as the screen lets it be. The Escape key and a click on the Scrim close it, as a Go back. */
export function CombatMapDialog(props: { shown: KnownCombatMap; onClose: () => void }) {
  const { shown, onClose } = props;
  const { map } = shown;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      event.stopImmediatePropagation();
      if (event.key === 'Escape') {
        event.preventDefault();
        playSound(SOUND.back);
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, [onClose]);
  return (
    <div
      className="scrim"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          playSound(SOUND.back);
          onClose();
        }
      }}
    >
      <div
        className="dialog combat-map-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={map.name}
        data-testid="combat-map-dialog"
        // The picture is as wide as the height left for it lets it be.
        style={{ '--map-shape': map.width / map.height } as CSSProperties}
      >
        <header className="dialog-head">
          <h2>
            {map.name} <span className="figure muted small">{mapSizeText(map)}</span>
          </h2>
        </header>
        <CloseControl testId="close-combat-map" onClose={onClose} />
        <div className="dialog-body">
          <MapFromAbove shown={shown} label={`${map.name} from above`} />
          <p className="map-key">
            <span className="map-key-colour" style={{ background: MAP_PALETTE.areas.agents }} /> Agents&apos;
            Starting area
          </p>
        </div>
      </div>
    </div>
  );
}
