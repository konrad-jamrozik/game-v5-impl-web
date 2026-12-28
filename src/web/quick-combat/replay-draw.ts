/**
 * CRPLAY: draws the Battlefield of the Quick combat replay on a canvas. Every picture is a function of the replay and of
 * the steps being played, so that going back, the slider, and a paused step need no clean-up.
 */
import type { QuickState, Side, TacticalCondition } from '../../engine/index.ts';
import { bodyRadius, drawFigureBody, outline, type FigurePalette, type Point } from '../figure-body.ts';
import { groupDigits } from '../format.ts';
import type { RankInsignia } from '../rank.ts';
import { drawBlast } from './replay-blasts.ts';
import {
  T_DRAIN,
  T_HIT,
  aheadOf,
  attackerOffset,
  drawShotEffect,
  missShownAt,
  outlineGlow,
  type ShotGeometry,
} from './replay-shots.ts';
import {
  BATTLEFIELD_COLUMNS,
  BATTLEFIELD_ROWS,
  STANDING_TOP,
  apartAt,
  distanceShown,
  namedFigures,
  roundShown,
  settledIndex,
  shownRange,
  stepBack,
  type Playback,
  type PlaybackStep,
  type Replay,
  type ReplayAttack,
  type ReplayFigure,
} from './replay.ts';

export interface DrawInput {
  readonly replay: Replay;
  readonly playback: Playback;
  /** The width of the canvas, in CSS pixels; its height holds as many rows of cells of the same size. */
  readonly size: number;
  readonly palette: FigurePalette;
  readonly instant: boolean;
  /** CRPLAY, Options, Aim lines: whether a faint dashed line joins each attacker to their target. */
  readonly aimLines: boolean;
  /** CRPLAY, Options, Attacker mark: whether each attack begins with the ring around its attacker. */
  readonly attackerMark: boolean;
  /** The current armor that gets the thickest rim: the largest armor of any Armor of the Game build. */
  readonly armorScale: number;
  /** Under reduced motion a hit does not shake its defender. */
  readonly reducedMotion: boolean;
}

/** Where everything stands in one picture: how large a cell is, and how far the sides have stepped back. */
interface Stage {
  readonly input: DrawInput;
  readonly cell: number;
  readonly apart: number;
}

/** How long, within one attack, its attacker stays marked, as a fraction of the attack. */
const T_MARK = 0.28;
/** How large the figure of somebody who is Ducking is beside that of somebody who stands. */
const DUCKING_SIZE = 0.7;
/** How strongly the figure of somebody shows who finds no place to attack from. */
const PLACELESS_ALPHA = 0.5;
const TAU = Math.PI * 2;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const ease = (x: number) => 1 - (1 - clamp(x, 0, 1)) ** 3;

/** Which way a side looks: the Agents to the right, the Enemies to the left. */
const facing = (side: Side): 1 | -1 => (side === 'agents' ? 1 : -1);

const centre = ({ cell, apart }: Stage, figure: ReplayFigure): Point => [
  (figure.x + 0.5 + stepBack(figure.side, apart)) * cell,
  (figure.y + 0.5) * cell,
];

const stageOf = (input: DrawInput): Stage => ({
  input,
  cell: input.size / BATTLEFIELD_COLUMNS,
  apart: apartAt(input.replay, distanceShown(input.replay, input.playback)),
});

/** The place of the figure under a point of the canvas, or null. */
export function figureAt(input: DrawInput, x: number, y: number): number | null {
  const stage = stageOf(input);
  const index = input.replay.figures.findIndex((figure) => {
    const [cx, cy] = centre(stage, figure);
    return Math.hypot(cx - x, cy - y) <= stage.cell * 0.6;
  });
  return index < 0 ? null : index;
}

/** The font of the names beside the figures. */
const nameFontSize = (cell: number) => Math.max(9, cell * 0.42);
const nameFont = (cell: number, palette: FigurePalette) => `${nameFontSize(cell)}px ${palette.figureFont}`;

/** How far from the centre of its cell a figure's name starts: past the figure and its Rank insignia. */
function nameReach(figure: ReplayFigure, cell: number): number {
  return figure.rank === null ? cell * 0.82 : cell * 0.82 + insigniaWidth(figure.rank, cell) + cell * 0.18;
}

/** CRPLAY, Figures, Name: the figures named beside them, measured in the font the names are drawn in. */
function namedOf(ctx: CanvasRenderingContext2D, { input, cell }: Stage): Set<number> {
  ctx.save();
  ctx.font = nameFont(cell, input.palette);
  const named = namedFigures(input.replay.figures, (figure) => {
    const width = ctx.measureText(figure.name).width / cell;
    const start = figure.x + 0.5 - facing(figure.side) * (nameReach(figure, cell) / cell);
    const half = nameFontSize(cell) / cell / 2;
    return {
      left: figure.side === 'agents' ? start - width : start,
      right: figure.side === 'agents' ? start : start + width,
      top: figure.y + 0.5 - half,
      bottom: figure.y + 0.5 + half,
    };
  });
  ctx.restore();
  return named;
}

/** The width a Rank insignia takes beside its figure. */
function insigniaWidth(rank: RankInsignia | null, cell: number): number {
  if (rank === null) {
    return 0;
  }
  return rank.kind === 'chevron'
    ? cell * 0.4
    : rank.kind === 'bar'
      ? rank.count * cell * 0.11 + (rank.count - 1) * cell * 0.08
      : rank.count * cell * 0.34;
}

/** CRPLAY, Rank on the Battlefield: chevrons stacked, bars and stars side by side, centred on a point. */
function drawInsignia(
  ctx: CanvasRenderingContext2D,
  rank: RankInsignia,
  x: number,
  y: number,
  cell: number,
): void {
  const width = insigniaWidth(rank, cell);
  ctx.lineWidth = Math.max(1.2, cell * 0.07);
  ctx.lineJoin = 'miter';
  if (rank.kind === 'chevron') {
    const half = cell * 0.19;
    const rise = cell * 0.13;
    const pitch = cell * 0.17;
    ctx.beginPath();
    for (let k = 0; k < rank.count; k += 1) {
      const top = y - rise / 2 + (k - (rank.count - 1) / 2) * pitch;
      ctx.moveTo(x - half, top + rise);
      ctx.lineTo(x, top);
      ctx.lineTo(x + half, top + rise);
    }
    ctx.stroke();
    return;
  }
  if (rank.kind === 'bar') {
    const bar = cell * 0.11;
    const pitch = bar + cell * 0.08;
    for (let k = 0; k < rank.count; k += 1) {
      ctx.fillRect(x - width / 2 + k * pitch, y - cell * 0.21, bar, cell * 0.42);
    }
    return;
  }
  const outer = cell * 0.17;
  for (let k = 0; k < rank.count; k += 1) {
    const cx = x - width / 2 + (k + 0.5) * cell * 0.34;
    ctx.beginPath();
    for (let point = 0; point < 10; point += 1) {
      const radius = point % 2 === 0 ? outer : outer * 0.42;
      const angle = -Math.PI / 2 + (point * TAU) / 10;
      const px = cx + Math.cos(angle) * radius;
      const py = y + Math.sin(angle) * radius;
      if (point === 0) {
        ctx.moveTo(px, py);
      } else {
        ctx.lineTo(px, py);
      }
    }
    ctx.closePath();
    ctx.fill();
  }
}

/** What a figure shows at one moment. */
interface Shown {
  readonly health: number;
  readonly armor: number;
  readonly condition: TacticalCondition;
  readonly ducking: boolean;
  readonly unnerved: boolean;
  readonly covered: boolean;
  readonly placeless: boolean;
}

/** CRPLAY, Figures, Cover: a low wall of three stones before a figure, on the side of its opponents. */
function drawWall(ctx: CanvasRenderingContext2D, x: number, y: number, cell: number, colour: string): void {
  const stone = cell * 0.3;
  ctx.fillStyle = colour;
  for (const place of [-1, 0, 1]) {
    ctx.fillRect(x - cell * 0.08, y + (place - 0.5) * stone + cell * 0.02, cell * 0.16, stone - cell * 0.04);
  }
}

function drawFigure(
  ctx: CanvasRenderingContext2D,
  stage: Stage,
  figure: ReplayFigure,
  shown: Shown,
  offset: Point,
  named: boolean,
): void {
  const { input, cell } = stage;
  const { palette } = input;
  const [homeX, homeY] = centre(stage, figure);
  const isAble = shown.condition === 'ableToFight';
  const dimmed = shown.placeless && isAble ? PLACELESS_ALPHA : 1;
  const size = shown.ducking && isAble ? cell * DUCKING_SIZE : cell;
  if (shown.covered && isAble) {
    drawWall(ctx, homeX + facing(figure.side) * cell * 0.74, homeY, cell, palette.muted);
  }
  drawFigureBody(
    ctx,
    { ...shown, look: figure.look, health: shown.health / figure.mostHealthHundredths, alpha: dimmed },
    [homeX + offset[0], homeY + offset[1]],
    size,
    input.armorScale,
    palette,
  );

  // The Rank insignia, the name, and the mark stand on the outer side of the figure's own cell, whatever it does.
  ctx.save();
  ctx.globalAlpha = dimmed;
  const dead = shown.condition === 'dead';
  const outward = -facing(figure.side);
  ctx.fillStyle = dead ? palette.border : palette.text;
  ctx.strokeStyle = dead ? palette.border : palette.text;
  if (figure.rank !== null) {
    const mark = insigniaWidth(figure.rank, cell);
    drawInsignia(ctx, figure.rank, homeX + outward * (cell * 0.82 + mark / 2), homeY, cell);
  }
  if (named) {
    ctx.fillStyle = isAble ? palette.muted : palette.border;
    ctx.font = nameFont(cell, palette);
    ctx.textBaseline = 'middle';
    ctx.textAlign = figure.side === 'agents' ? 'right' : 'left';
    ctx.fillText(figure.name, homeX + outward * nameReach(figure, cell), homeY);
  }
  // CRPLAY, Figures, Unnerved: an exclamation mark over whoever has lost their nerve.
  if (shown.unnerved && isAble) {
    ctx.fillStyle = palette.warning;
    ctx.font = `700 ${Math.max(11, cell * 0.6)}px ${palette.figureFont}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText('!', homeX, homeY - cell * 0.78);
  }
  ctx.restore();
}

/** Where a shot that misses is aimed: beside the defender, on the side that alternates from shot to shot. */
function besideDefender(from: Point, to: Point, sign: number, cell: number): Point {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  const px = -(to[1] - from[1]) / length;
  const py = (to[0] - from[0]) / length;
  return [to[0] + px * sign * cell * 0.95, to[1] + py * sign * cell * 0.95];
}

/** Where a shot of an attack is drawn: from its attacker to its target, or, for a miss, to the point beside them. */
function geometryOf(stage: Stage, attack: ReplayAttack, hit: boolean, sign: number): ShotGeometry | null {
  const { input, cell } = stage;
  const attacker = input.replay.figures[attack.by];
  const defender = input.replay.figures[attack.target];
  if (attacker === undefined || defender === undefined) {
    return null;
  }
  const from = centre(stage, attacker);
  const to = centre(stage, defender);
  return {
    from,
    to,
    aim: hit ? to : besideDefender(from, to, sign, cell),
    r: bodyRadius(cell),
    cell,
    far: input.size,
    sign,
  };
}

/** Which way a shot of an attack goes past its target or a blade slashes, by turns. */
const signOf = (index: number, volley: number): 1 | -1 => ((index + volley) % 2 === 0 ? -1 : 1);

/** CRPLAY, Shots and Blasts: one attack: the marking of its attacker, its shots or its Explosive, and the word "miss". */
function drawAttack(
  ctx: CanvasRenderingContext2D,
  stage: Stage,
  attack: ReplayAttack,
  index: number,
  t: number,
): void {
  const { input, cell } = stage;
  const { palette, replay } = input;
  const last = attack.volleys.length - 1;
  const isHit = attack.harmed.length > 0;
  const geometry = geometryOf(stage, attack, isHit, signOf(index, last));
  if (geometry === null) {
    return;
  }
  const { from, to, r } = geometry;

  if (input.attackerMark && t < T_MARK) {
    const k = t / T_MARK;
    ctx.save();
    ctx.globalAlpha = 1 - k;
    ctx.strokeStyle = palette.text;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(from[0], from[1], r * 1.5 + k * cell * 0.5, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  if (attack.used !== null) {
    drawBlast(ctx, palette, geometry, {
      explosive: attack.used,
      reached: attack.harmed.flatMap(({ combatant }) => {
        const figure = combatant === attack.target ? undefined : replay.figures[combatant];
        return figure === undefined ? [] : [centre(stage, figure)];
      }),
      seed: index + 1,
      t,
    });
    return;
  }
  attack.volleys.forEach((hit, volley) => {
    const at = geometryOf(stage, attack, hit, signOf(index, volley));
    if (at !== null) {
      drawShotEffect(ctx, palette, at, {
        shot: attack.shot,
        hit,
        strength: attack.strength,
        seed: (index + 1) * 5 + volley,
        t: t + aheadOf(attack, volley),
        still: input.reducedMotion,
      });
    }
  });

  // CRPLAY, Energy shots: the strongest leaves the defender outlined in Beam while its hit fades.
  const glow = isHit ? outlineGlow(attack.shot, t) : 0;
  const defender = replay.figures[attack.target];
  if (glow > 0 && defender !== undefined) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = glow;
    ctx.strokeStyle = palette.beam;
    ctx.lineWidth = 1.2;
    ctx.lineJoin = 'round';
    outline(ctx, defender.look, to[0], to[1], r, cell * 0.16);
    ctx.stroke();
    ctx.restore();
  }

  if (!isHit && t >= missShownAt(attack.shot)) {
    ctx.save();
    ctx.globalAlpha = clamp((1 - (t - T_HIT) / (1 - T_HIT)) * 2, 0, 1);
    ctx.fillStyle = palette.muted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${Math.max(11, cell * 0.5)}px ${palette.figureFont}`;
    const far = besideDefender(from, to, signOf(index, last) * 2, cell);
    ctx.fillText('miss', far[0], far[1]);
    ctx.restore();
  }
}

/** CRPLAY, Shots: what the attacks of one step took from each defender, above them, as one sum, with the Stun under it. */
function drawHarm(ctx: CanvasRenderingContext2D, stage: Stage, step: PlaybackStep): void {
  if (step.t < T_HIT) {
    return;
  }
  const { input, cell } = stage;
  const { palette, replay } = input;
  const r = bodyRadius(cell);
  const k = (step.t - T_HIT) / (1 - T_HIT);
  const sums = new Map<number, { damage: number; stun: number; side: Side }>();
  for (const attack of replay.attacks.slice(step.a, step.b)) {
    for (const harm of attack.harmed) {
      const sum = sums.get(harm.combatant) ?? { damage: 0, stun: 0, side: attack.side };
      sum.damage += harm.armorRemoved + harm.healthRemovedHundredths / 100;
      sum.stun += harm.stun;
      sums.set(harm.combatant, sum);
    }
  }
  for (const [index, { damage, stun, side }] of sums) {
    const defender = replay.figures[index];
    if (defender === undefined) {
      continue;
    }
    const [x, y] = centre(stage, defender);
    const size = Math.max(11, cell * 0.55);
    const top = y - r * 1.9 - 6 - k * cell * 0.8;
    ctx.save();
    ctx.globalAlpha = clamp((1 - k) * 2.5, 0, 1);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${size}px ${palette.figureFont}`;
    if (damage > 0) {
      ctx.fillStyle = side === 'agents' ? palette.positive : palette.danger;
      ctx.fillText(`−${groupDigits(Math.ceil(damage))}`, x, top);
    }
    if (stun > 0) {
      ctx.fillStyle = palette.warning;
      ctx.fillText(`stun ${groupDigits(stun)}`, x, damage > 0 ? top - size : top);
    }
    ctx.restore();
  }
}

/** CRPLAY, Battlefield layout: how far apart the sides are, on a line above them from one front to the other. */
function drawDistance(ctx: CanvasRenderingContext2D, { input, cell, apart }: Stage): void {
  const { palette, replay, playback } = input;
  const front = (side: Side): number | null => {
    const columns = replay.figures.filter((figure) => figure.side === side).map(({ x }) => x);
    return columns.length === 0
      ? null
      : ((side === 'agents' ? Math.max(...columns) : Math.min(...columns)) + 0.5 + stepBack(side, apart)) *
          cell;
  };
  const left = front('agents');
  const right = front('enemies');
  if (left === null || right === null) {
    return;
  }
  const y = STANDING_TOP * 0.5 * cell;
  const size = Math.max(11, cell * 0.55);
  ctx.save();
  ctx.font = `${size}px ${palette.figureFont}`;
  ctx.textAlign = 'center';
  const tiles = Math.round(distanceShown(replay, playback));
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(left, y + cell * 0.55);
  ctx.lineTo(right, y + cell * 0.55);
  for (const x of [left, right]) {
    ctx.moveTo(x, y + cell * 0.35);
    ctx.lineTo(x, y + cell * 0.75);
  }
  ctx.stroke();
  ctx.fillStyle = palette.muted;
  ctx.textBaseline = 'middle';
  ctx.fillText(`${groupDigits(tiles)} ${tiles === 1 ? 'Tile' : 'Tiles'}`, (left + right) / 2, y);
  ctx.restore();
}

/** What a figure shows now: how they are settled, less what every step still playing has taken from them so far. */
function shownOf(
  { input, cell }: Stage,
  values: QuickState,
  index: number,
  offset: [number, number],
): Omit<Shown, 'covered' | 'placeless'> {
  const { playback, replay } = input;
  let { healthHundredths: health, armorPoints: armor, condition, ducking, unnerved } = values;
  for (const step of playback.active) {
    const before = replay.frames[step.a]?.[index];
    const after = replay.frames[step.b]?.[index];
    if (before === undefined || after === undefined || before === after || step.t < T_HIT) {
      continue;
    }
    const lostHealth = before.healthHundredths - after.healthHundredths;
    const lostArmor = before.armorPoints - after.armorPoints;
    const k = ease((step.t - T_HIT) / (T_DRAIN - T_HIT));
    health -= lostHealth * k;
    armor -= lostArmor * k;
    if (k > 0.6) {
      ({ condition, ducking, unnerved } = after);
    }
    if ((lostHealth !== 0 || lostArmor !== 0) && !input.reducedMotion) {
      offset[0] += Math.sin((step.t - T_HIT) * 70) * cell * 0.14 * (1 - k);
    }
  }
  return { health, armor, condition, ducking, unnerved };
}

/** Draws the Battlefield as it is right now. The context is scaled so that one unit is one CSS pixel. */
export function drawReplay(ctx: CanvasRenderingContext2D, input: DrawInput): void {
  const { replay, playback, palette, size } = input;
  const stage = stageOf(input);
  const { cell } = stage;
  const height = cell * BATTLEFIELD_ROWS;
  ctx.clearRect(0, 0, size, height);
  ctx.strokeStyle = palette.divider;
  ctx.lineWidth = 1;
  ctx.beginPath();
  const top = Math.round(STANDING_TOP * cell) + 0.5;
  for (let k = 1; k < BATTLEFIELD_COLUMNS; k += 1) {
    const p = Math.round(k * cell) + 0.5;
    ctx.moveTo(p, top);
    ctx.lineTo(p, height);
  }
  for (let k = STANDING_TOP; k < BATTLEFIELD_ROWS; k += 1) {
    const p = Math.round(k * cell) + 0.5;
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
  }
  ctx.stroke();
  drawDistance(ctx, stage);

  const named = namedOf(ctx, stage);
  const settled = settledIndex(playback);
  const playing = playback.active.length > 0;
  // Faint lines say who attacks whom: every attack still playing, or, at rest, the last step played.
  const [from, to] = playing ? [settled, playback.index] : shownRange(playback, replay, input.instant);
  ctx.save();
  ctx.globalAlpha = playing ? 0.35 : 0.18;
  ctx.strokeStyle = palette.text;
  ctx.setLineDash([2, 5]);
  ctx.lineWidth = 1;
  ctx.beginPath();
  // CRPLAY, Options, Aim lines: an attack picked with the slider or in the Attack list has its line even with Aim lines
  // off.
  for (const attack of input.aimLines || playback.picked ? replay.attacks.slice(from, to) : []) {
    const attacker = replay.figures[attack.by];
    const defender = replay.figures[attack.target];
    if (attacker !== undefined && defender !== undefined) {
      ctx.moveTo(...centre(stage, attacker));
      ctx.lineTo(...centre(stage, defender));
    }
  }
  ctx.stroke();
  ctx.restore();

  const offsets = new Map<number, [number, number]>();
  for (const step of playback.active) {
    replay.attacks.slice(step.a, step.b).forEach((attack, k) => {
      const geometry = geometryOf(stage, attack, attack.harmed.length > 0, signOf(step.a + k, 0));
      if (geometry === null) {
        return;
      }
      // CRPLAY, Shots: a blade lunges to the defender and returns, and a kinetic shot that recoils kicks back.
      const moved = attackerOffset(geometry, attack, step.t, input.reducedMotion);
      const offset = offsets.get(attack.by) ?? [0, 0];
      offset[0] += moved[0];
      offset[1] += moved[1];
      offsets.set(attack.by, offset);
    });
  }
  const round = replay.rounds[roundShown(replay, playback) - 1];
  replay.figures.forEach((figure, index) => {
    const values = replay.frames[settled]?.[index];
    if (values === undefined) {
      return;
    }
    const offset = offsets.get(index) ?? [0, 0];
    const shown = {
      ...shownOf(stage, values, index, offset),
      covered: round?.covered[index] === true,
      placeless: round?.placeless[index] === true,
    };
    drawFigure(ctx, stage, figure, shown, offset, named.has(index));
  });

  for (const step of playback.active) {
    replay.attacks.slice(step.a, step.b).forEach((attack, k) => {
      drawAttack(ctx, stage, attack, step.a + k, step.t);
    });
    drawHarm(ctx, stage, step);
  }
}
