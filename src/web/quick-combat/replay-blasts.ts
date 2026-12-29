/**
 * CRPLAY, Blasts: what an Explosive looks like on the Battlefield: how it comes to the target, and how its Blast reaches
 * everybody whom it harms. As with a shot, every part is a function of the attack's place in the Attack list and of how
 * far the attack has played.
 */
import type { BlastLook, Explosive } from '../../engine/index.ts';
import { hash } from '../../simulators/hash.ts';
import { T_AIM, T_HIT, type ShotGeometry, type ShotPalette } from './replay-shots.ts';

type Ctx = CanvasRenderingContext2D;
type Point = readonly [number, number];

const TAU = Math.PI * 2;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const ease = (x: number) => 1 - (1 - clamp(x, 0, 1)) ** 3;

interface BlastInput {
  readonly explosive: Pick<Explosive, 'delivery' | 'blast'>;
  /** Where everybody else stands whom the Blast harms. */
  readonly reached: readonly Point[];
  /** The attack's place in the Attack list, from which where its fragments fly follows. */
  readonly seed: number;
  /** How far the attack has played, from 0 to 1. */
  readonly t: number;
}

/** CRPLAY, Blasts: how far each Blast spreads, in cells, in which colours, and how many fragments or flames it throws. */
interface Burst {
  readonly reach: number;
  readonly disc: 'muzzle' | 'tracer' | 'text';
  readonly ring: 'tracer' | 'tracerRed' | 'beam';
  readonly fragments: number;
  /** Whether what it throws rises and burns on. */
  readonly burns: boolean;
}

const BURSTS: Readonly<Record<BlastLook, Burst>> = {
  frag: { reach: 2.1, disc: 'muzzle', ring: 'tracer', fragments: 22, burns: false },
  incendiary: { reach: 2.2, disc: 'tracer', ring: 'tracerRed', fragments: 18, burns: true },
  rocket: { reach: 2.7, disc: 'muzzle', ring: 'tracerRed', fragments: 26, burns: false },
  charge: { reach: 3.1, disc: 'muzzle', ring: 'tracerRed', fragments: 32, burns: false },
  flash: { reach: 2.4, disc: 'text', ring: 'beam', fragments: 0, burns: false },
};

/** How high a thrown Explosive rises at the middle of its way, in cells at most. */
const RISE = 3;
/** How long a launched Explosive flies, as a fraction of the attack. */
const T_LAUNCHED = 0.16;

function dot(ctx: Ctx, [x, y]: Point, radius: number): void {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.01, radius), 0, TAU);
  ctx.fill();
}

function line(ctx: Ctx, [x1, y1]: Point, [x2, y2]: Point): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

/** Draws the Explosive on its way: thrown in an arc, launched straight with smoke behind it, or lying where it was set. */
function drawFlight(ctx: Ctx, palette: ShotPalette, g: ShotGeometry, { explosive, t }: BlastInput): void {
  const px = g.cell / 28;
  const { from, to } = g;
  const at = (k: number): Point => [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k];
  ctx.save();
  if (explosive.delivery === 'thrown') {
    const rise = Math.min(RISE * g.cell, Math.hypot(to[0] - from[0], to[1] - from[1]) * 0.25);
    const arc = (k: number): Point => [at(k)[0], at(k)[1] - Math.sin(Math.PI * k) * rise];
    const k = clamp((t - T_AIM) / (T_HIT - T_AIM), 0, 1);
    ctx.strokeStyle = palette.muted;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    for (let part = 0; part <= 12; part += 1) {
      const [x, y] = arc(k * (part / 12));
      if (part === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = palette.text;
    dot(ctx, arc(k), 3.4 * px);
  } else if (explosive.delivery === 'launched') {
    const k = clamp((t - (T_HIT - T_LAUNCHED)) / T_LAUNCHED, 0, 1);
    if (k > 0) {
      ctx.strokeStyle = palette.muted;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 2.5 * px;
      line(ctx, at(0), at(k));
      ctx.globalAlpha = 1;
      ctx.fillStyle = palette.tracerRed;
      dot(ctx, at(Math.max(0, k - 0.03)), 4 * px);
      ctx.fillStyle = palette.muzzle;
      dot(ctx, at(k), 2.6 * px);
    }
  } else if (t > T_AIM + 0.15) {
    // Its light blinks beside the target until it bursts.
    ctx.fillStyle = palette.muted;
    ctx.fillRect(to[0] - 3 * px, to[1] + g.r + 2 * px, 6 * px, 4 * px);
    if (Math.floor(t * 40) % 2 === 0) {
      ctx.fillStyle = palette.tracerRed;
      dot(ctx, [to[0], to[1] + g.r + 4 * px], 1.6 * px);
    }
  }
  ctx.restore();
}

/** Draws one attack made with an Explosive as far as it has played: the way of the Explosive, and then its Blast. */
export function drawBlast(ctx: Ctx, palette: ShotPalette, g: ShotGeometry, input: BlastInput): void {
  const { t, seed, reached } = input;
  if (t < T_AIM) {
    return;
  }
  if (t < T_HIT) {
    drawFlight(ctx, palette, g, input);
    return;
  }
  const px = g.cell / 28;
  const { to } = g;
  const burst = BURSTS[input.explosive.blast];
  const k = (t - T_HIT) / (1 - T_HIT);
  const reach = burst.reach * g.cell;
  ctx.save();
  // A faint line to everybody whom the Blast harms, so that it is seen that one Explosive did all of it.
  ctx.strokeStyle = palette.tracer;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.6 * (1 - k);
  for (const other of reached) {
    line(ctx, to, other);
  }
  ctx.globalCompositeOperation = 'lighter';
  const spread = reach * ease(k * 2.5);
  const glow = ctx.createRadialGradient(to[0], to[1], 0, to[0], to[1], Math.max(1, spread));
  glow.addColorStop(0, palette[burst.disc]);
  glow.addColorStop(1, 'transparent');
  ctx.globalAlpha = 0.75 * (1 - k) ** 1.5;
  ctx.fillStyle = glow;
  dot(ctx, to, spread);
  ctx.globalAlpha = 0.8 * (1 - k);
  ctx.strokeStyle = palette[burst.ring];
  ctx.lineWidth = Math.max(1, 2.5 * px * (1 - k));
  ctx.beginPath();
  ctx.arc(to[0], to[1], spread, 0, TAU);
  ctx.stroke();
  for (let each = 0; each < burst.fragments; each += 1) {
    const angle = hash(seed, each) * TAU;
    const out = reach * (0.35 + 0.65 * hash(seed, each + 50));
    if (burst.burns) {
      // Flames stand where they fell and lick upwards.
      const flicker = 0.5 + 0.5 * hash(Math.floor(t * 60), each);
      const x = to[0] + Math.cos(angle) * out * 0.8;
      const y = to[1] + Math.sin(angle) * out * 0.8;
      ctx.globalAlpha = (1 - k) * flicker;
      ctx.fillStyle = each % 3 === 0 ? palette.tracer : palette.tracerRed;
      dot(ctx, [x, y - 5 * px * k], (2 + 2.5 * flicker) * px);
    } else {
      const flown = out * ease(k * 1.6);
      const long = 5 * px * (1 - k);
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = each % 4 === 0 ? palette.muzzle : palette.tracer;
      ctx.lineWidth = 1;
      line(
        ctx,
        [to[0] + Math.cos(angle) * flown, to[1] + Math.sin(angle) * flown],
        [to[0] + Math.cos(angle) * (flown + long), to[1] + Math.sin(angle) * (flown + long)],
      );
    }
  }
  ctx.restore();
}
