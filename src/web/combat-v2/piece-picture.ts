/**
 * MAPED, Brushes: the small picture of a kind of Piece that stands beside the name of its Brush. It is drawn from the
 * Voxels of the kind, as `getPieceVoxels` returns them, each in the `color` of its PieceMaterial, seen from the
 * south-east and from above, so that a new kind of Piece has its picture with no change here.
 */
import type { PieceCatalog } from '../../engine/index.ts';
import { columnsOf, type Column } from './map-model.ts';
import { SEEN_THROUGH } from './patterns.ts';

/** The picture is drawn this large, in pixels, and shown at half of it, so that it stays sharp on a dense screen. */
export const PICTURE_WIDTH = 96;
export const PICTURE_HEIGHT = 64;

/** How bright the three faces of a Voxel are: its top, its south side, and its east side. */
const SHADES = { top: 1.08, south: 0.84, east: 0.66 } as const;
/** A PieceMaterial that is seen through, e.g. glass, is drawn this opaque. */
const SEEN_THROUGH_OPACITY = 0.5;
/** The colour of a PieceMaterial that the Game build does not have. */
const UNKNOWN_COLOUR = '#ff00ff';

/** A colour as `#` and six hexadecimal digits, made brighter or darker by a factor. */
function shaded(colour: string, factor: number): string {
  const channel = (at: number): number =>
    Math.max(0, Math.min(255, Math.round(parseInt(colour.slice(at, at + 2), 16) * factor)));
  return `rgb(${channel(1)}, ${channel(3)}, ${channel(5)})`;
}

/** The pictures made, by the catalogue, the kind, and the variant they show. */
const pictures = new Map<string, string | null>();

/**
 * The picture of a kind of Piece in a variant, or in none for null, as the address of an image; null where the
 * Game build has no such kind or the browser draws no picture.
 */
export function piecePicture(pieces: PieceCatalog, id: string, variant: string | null): string | null {
  const key = `${pieces.serial}|${id}|${variant ?? ''}`;
  const made = pictures.get(key);
  if (made !== undefined) {
    return made;
  }
  const picture = drawn(pieces, id, variant);
  pictures.set(key, picture);
  return picture;
}

function drawn(pieces: PieceCatalog, id: string, variant: string | null): string | null {
  const kind = pieces.kind(id);
  if (kind === null || typeof document === 'undefined') {
    return null;
  }
  const columns: Column[] = columnsOf(
    pieces,
    kind,
    variant,
    () => true,
    (l, w) => [l, w],
  ).filter((column) => column.runs.length > 0);
  const canvas = document.createElement('canvas');
  canvas.width = PICTURE_WIDTH;
  canvas.height = PICTURE_HEIGHT;
  const context = canvas.getContext('2d');
  if (context === null || columns.length === 0) {
    return null;
  }
  // A point `l` Voxels east, `w` south, and `y` up is drawn `l − w` to the right and `(l + w) / 2 − y` down.
  const across = (l: number, w: number): number => l - w;
  const down = (l: number, w: number, y: number): number => (l + w) / 2 - y;
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (const { x: l, z: w, runs } of columns) {
    left = Math.min(left, across(l, w + 1));
    right = Math.max(right, across(l + 1, w));
    top = Math.min(top, down(l, w, runs.at(-1)?.[1] ?? 0));
    bottom = Math.max(bottom, down(l + 1, w + 1, runs[0]?.[0] ?? 0));
  }
  const scale = Math.min((PICTURE_WIDTH - 2) / (right - left), (PICTURE_HEIGHT - 2) / (bottom - top));
  const shiftX = (PICTURE_WIDTH - (right - left) * scale) / 2 - left * scale;
  const shiftY = (PICTURE_HEIGHT - (bottom - top) * scale) / 2 - top * scale;
  const face = (colour: string, points: readonly (readonly [number, number, number])[]): void => {
    context.fillStyle = colour;
    context.beginPath();
    points.forEach(([l, w, y], index) => {
      const x = across(l, w) * scale + shiftX;
      const z = down(l, w, y) * scale + shiftY;
      if (index === 0) {
        context.moveTo(x, z);
      } else {
        context.lineTo(x, z);
      }
    });
    context.closePath();
    context.fill();
  };
  // The Voxel columns farthest from the eye are drawn first, so that the nearer ones stand in front of them.
  columns.sort((a, b) => a.x + a.z - (b.x + b.z) || a.x - b.x);
  for (const { x: l, z: w, runs } of columns) {
    for (const [from, to, made] of runs) {
      const material = pieces.material(made);
      const colour = material?.color ?? UNKNOWN_COLOUR;
      context.globalAlpha =
        material !== null && SEEN_THROUGH.has(material.pattern) ? SEEN_THROUGH_OPACITY : 1;
      face(shaded(colour, SHADES.south), [
        [l, w + 1, from],
        [l + 1, w + 1, from],
        [l + 1, w + 1, to],
        [l, w + 1, to],
      ]);
      face(shaded(colour, SHADES.east), [
        [l + 1, w, from],
        [l + 1, w + 1, from],
        [l + 1, w + 1, to],
        [l + 1, w, to],
      ]);
      face(shaded(colour, SHADES.top), [
        [l, w, to],
        [l + 1, w, to],
        [l + 1, w + 1, to],
        [l, w + 1, to],
      ]);
    }
  }
  return canvas.toDataURL('image/png');
}
