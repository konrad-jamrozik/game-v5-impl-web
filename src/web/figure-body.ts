/**
 * CRPLAY, Figures: the body of a figure, which stands for one Combatant seen from above: in the replay of a Quick combat,
 * and on the picture of a Mission's fight from above.
 */
import type { TacticalCondition } from '../engine/index.ts';
import type { EnemyColour, EnemyLook } from './enemy-look.ts';

/** VIS, Colours: the Design tokens the Battlefield is drawn in, read from the style sheet. */
export interface FigurePalette {
  readonly surface: string;
  readonly divider: string;
  readonly border: string;
  readonly text: string;
  readonly muted: string;
  readonly positive: string;
  readonly danger: string;
  readonly warning: string;
  readonly background: string;
  /** VIS, Colours: the five Enemy colours of CRPLAY, Enemy figures. */
  readonly enemy: Readonly<Record<EnemyColour, string>>;
  readonly tracer: string;
  readonly muzzle: string;
  readonly tracerRed: string;
  readonly brass: string;
  readonly beam: string;
  readonly beamFringe: string;
  readonly figureFont: string;
}

export function readPalette(element: Element): FigurePalette {
  const style = getComputedStyle(element);
  const token = (name: string) => style.getPropertyValue(name).trim();
  return {
    surface: token('--surface'),
    divider: token('--divider'),
    border: token('--border'),
    text: token('--text'),
    muted: token('--text-muted'),
    positive: token('--positive'),
    danger: token('--danger'),
    warning: token('--warning'),
    background: token('--background'),
    enemy: {
      yellow: token('--enemy-yellow'),
      amber: token('--enemy-amber'),
      orange: token('--enemy-orange'),
      red: token('--enemy-red'),
      violet: token('--enemy-violet'),
    },
    tracer: token('--tracer'),
    muzzle: token('--muzzle'),
    tracerRed: token('--tracer-red'),
    brass: token('--brass'),
    beam: token('--beam'),
    beamFringe: token('--beam-fringe'),
    figureFont: token('--font-figure'),
  };
}

const TAU = Math.PI * 2;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** In px from the upper left corner of the canvas. */
export type Point = readonly [number, number];

/** The radius of a figure's body; its rim and its marks stand outside it. */
export const bodyRadius = (cell: number) => cell * 0.38;

const SIDES: Readonly<Record<EnemyLook['shape'], number>> = {
  triangle: 3,
  square: 4,
  pentagon: 5,
  hexagon: 6,
  heptagon: 7,
};
/** How far each shape reaches past the body radius, so that the shapes look alike in size. */
const REACH: Readonly<Record<EnemyLook['shape'], number>> = {
  triangle: 1.5,
  square: 1.28,
  pentagon: 1.16,
  hexagon: 1.1,
  heptagon: 1.07,
};

/** The corners of an Enemy's shape, grown outward by `grow`; a flat side is down, so that it reads as standing. */
function corners(shape: EnemyLook['shape'], cx: number, cy: number, r: number, grow: number): Point[] {
  const n = SIDES[shape];
  const radius = r * REACH[shape] + grow / Math.cos(Math.PI / n);
  // A triangle's centre of weight is below the middle of its height, so it is lifted to stand in its cell.
  const lift = shape === 'triangle' ? r * 0.2 : 0;
  const start = n % 2 === 0 ? -Math.PI / 2 + Math.PI / n : -Math.PI / 2;
  return Array.from({ length: n }, (_, k) => {
    const angle = start + (k * TAU) / n;
    return [cx + Math.cos(angle) * radius, cy + lift + Math.sin(angle) * radius] as const;
  });
}

/** Starts the path of a figure's outline, grown outward by `grow`, and returns its top and bottom. */
export function outline(
  ctx: CanvasRenderingContext2D,
  look: EnemyLook | null,
  cx: number,
  cy: number,
  r: number,
  grow: number,
): { top: number; bottom: number } {
  ctx.beginPath();
  if (look === null) {
    ctx.arc(cx, cy, r + grow, 0, TAU);
    return { top: cy - r - grow, bottom: cy + r + grow };
  }
  const points = corners(look.shape, cx, cy, r, grow);
  points.forEach(([x, y], k) => {
    if (k === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  });
  ctx.closePath();
  const ys = points.map(([, y]) => y);
  return { top: Math.min(...ys), bottom: Math.max(...ys) };
}

const colourOf = (look: EnemyLook | null, palette: FigurePalette): string =>
  look === null ? palette.positive : palette.enemy[look.colour];

/**
 * CRPLAY, Enemy figures: the upward chevrons inside an Enemy's shape, alike in shape and size and stacked centred on
 * the shape, a triangle's on its centre of weight, where it is wide enough to hold them.
 */
function chevronsPath(
  ctx: CanvasRenderingContext2D,
  look: EnemyLook,
  cx: number,
  cy: number,
  r: number,
): void {
  const half = r * 0.42;
  const rise = r * 0.3;
  const pitch = r * 0.38;
  const middle = cy + (look.shape === 'triangle' ? r * 0.2 : 0);
  ctx.beginPath();
  for (let k = 0; k < look.chevrons; k += 1) {
    const top = middle - rise / 2 + (k - (look.chevrons - 1) / 2) * pitch;
    ctx.moveTo(cx - half, top + rise);
    ctx.lineTo(cx, top);
    ctx.lineTo(cx + half, top + rise);
  }
}

/** CRPLAY, Figures, Armor: the thickness of the rim, the thicker the more current armor, and none without armor. */
function rimWidth(armor: number, armorScale: number, cell: number): number {
  return armor <= 0 ? 0 : Math.max(1, Math.sqrt(Math.min(1, armor / Math.max(1, armorScale))) * cell * 0.26);
}

/** CRPLAY, Figures: what a figure shows of a Combatant in its own shape, without what stands beside it. */
export interface FigureBody {
  /** CRPLAY, Enemy figures: how an Enemy looks; null for an Agent. */
  readonly look: EnemyLook | null;
  /** What they have left of the most health they can have, from 0 to 1. */
  readonly health: number;
  /** Their current armor, whose rim is the thicker the nearer it comes to the armor scale of the picture. */
  readonly armor: number;
  readonly condition: TacticalCondition;
  /** How strongly the figure shows, from 0 to 1; 1 where it is left out. */
  readonly alpha?: number;
}

/** Draws the body of a figure around a point, as large as it stands in a cell of `cell` px. */
export function drawFigureBody(
  ctx: CanvasRenderingContext2D,
  { look, health, armor, condition, alpha = 1 }: FigureBody,
  [cx, cy]: Point,
  cell: number,
  armorScale: number,
  palette: FigurePalette,
): void {
  const r = bodyRadius(cell);
  const colour = colourOf(look, palette);
  const dead = condition === 'dead';
  const out = condition === 'incapacitated';

  ctx.save();
  // CRPLAY, Figures, Health: filled from the bottom as far as the Health they have left is of all they can have.
  ctx.globalAlpha = alpha;
  const box = outline(ctx, look, cx, cy, r, 0);
  ctx.fillStyle = palette.surface;
  ctx.fill();
  const height = (box.bottom - box.top) * (dead ? 0 : clamp(health, 0, 1));
  if (!dead) {
    ctx.save();
    ctx.clip();
    ctx.globalAlpha = alpha * (out ? 0.35 : 0.85);
    ctx.fillStyle = colour;
    ctx.fillRect(cx - cell, box.bottom - height, cell * 2, height);
    ctx.restore();
  }
  outline(ctx, look, cx, cy, r, 0);
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = dead ? palette.border : colour;
  if (out) {
    ctx.setLineDash([3, 3]);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // CRPLAY, Enemy figures: the chevrons, in the figure's colour where it is empty and in Background where it is filled.
  if (look !== null && look.chevrons > 0) {
    ctx.lineWidth = Math.max(1.2, r * 0.16);
    ctx.lineJoin = 'miter';
    ctx.lineCap = 'butt';
    ctx.globalAlpha = alpha * (out ? 0.5 : 1);
    chevronsPath(ctx, look, cx, cy, r);
    ctx.strokeStyle = dead ? palette.border : colour;
    ctx.stroke();
    if (height > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(cx - cell, box.bottom - height, cell * 2, height);
      ctx.clip();
      chevronsPath(ctx, look, cx, cy, r);
      ctx.strokeStyle = palette.background;
      ctx.stroke();
      ctx.restore();
    }
    ctx.globalAlpha = alpha;
  }

  // CRPLAY, Figures, Armor: a rim in Text muted, the thicker the more current armor.
  const rim = dead ? 0 : rimWidth(armor, armorScale, cell);
  if (rim > 0) {
    outline(ctx, look, cx, cy, r, 1.5 + rim / 2);
    ctx.lineWidth = rim;
    ctx.strokeStyle = palette.muted;
    ctx.globalAlpha = alpha * (out ? 0.5 : 1);
    ctx.stroke();
    ctx.globalAlpha = alpha;
  }
  if (dead) {
    const k = r * 0.5;
    ctx.strokeStyle = palette.muted;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - k, cy - k);
    ctx.lineTo(cx + k, cy + k);
    ctx.moveTo(cx + k, cy - k);
    ctx.lineTo(cx - k, cy + k);
    ctx.stroke();
  }
  ctx.restore();
}
