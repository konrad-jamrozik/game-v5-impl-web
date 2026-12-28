/**
 * CSCR, Missions dialog: a Tactical combat from above, as its figures in the looks of CRPLAY, Figures on the picture of
 * its Combat map. A figure moves from where one look at the fight has them to where the next one does, and a shot and a
 * Blast fade once they are drawn.
 */
import { useEffect, useRef } from 'react';
import { SIDES } from '../../engine/index.ts';
import type { KnownCombatMap } from '../combat-maps.ts';
import type { EnemyLook } from '../combat-replay.ts';
import { drawFigureBody, readPalette, type Point, type ReplayPalette } from '../combat-replay-draw.ts';
import { isOut, type FightLook, type PlaceLook, type ShotLook } from '../missions/fight-look.ts';
import { MapFromAbove } from './MapFromAbove.tsx';

/** For how many milliseconds a shot and a Blast are seen. */
const SHOT_TIME = 300;
const BLAST_TIME = 700;
/** The radius of the circle that stands for a Blast, in Tiles. */
const BLAST_RADIUS = 3;

/** What is drawn: the way from one look to the next, and what fades meanwhile, by `performance.now()`. */
interface Motion {
  readonly from: FightLook | null;
  readonly to: FightLook | null;
  readonly since: number;
  /** How long the way takes; 0 where the figures stand where they are at once. */
  readonly lasts: number;
  readonly shots: readonly (ShotLook & { readonly since: number })[];
  readonly blasts: readonly (PlaceLook & { readonly since: number })[];
}

const NOTHING: Motion = { from: null, to: null, since: 0, lasts: 0, shots: [], blasts: [] };

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

/** The cell of a figure in px: larger than its Tile, so that somebody is seen on a large Combat map too. */
const cellOf = (tile: number): number => clamp(tile * 1.6, 13, 26);

/** What is still seen at `now`, together with what comes now. */
const withNews = <T extends object>(
  before: readonly (T & { readonly since: number })[],
  news: readonly T[],
  now: number,
  lasts: number,
): readonly (T & { readonly since: number })[] => [
  ...before.filter(({ since }) => now - since < lasts),
  ...news.map((each) => ({ ...each, since: now })),
];

/** Draws everything as it is at `now`, and tells whether anything still moves or fades. */
function draw(
  pen: CanvasRenderingContext2D,
  tile: number,
  motion: Motion,
  now: number,
  looks: { readonly enemies: readonly EnemyLook[]; readonly armorScale: number },
  palette: ReplayPalette,
): boolean {
  const { from, to } = motion;
  const cell = cellOf(tile);
  const point = ({ x, y }: PlaceLook): Point => [x * tile, y * tile];
  const blasts = motion.blasts.filter((blast) => now - blast.since < BLAST_TIME);
  for (const blast of blasts) {
    const share = (now - blast.since) / BLAST_TIME;
    pen.globalAlpha = 0.55 * (1 - share);
    pen.fillStyle = palette.muzzle;
    pen.beginPath();
    pen.arc(...point(blast), BLAST_RADIUS * tile * (0.4 + 0.6 * share), 0, 2 * Math.PI);
    pen.fill();
  }
  const shots = motion.shots.filter((shot) => now - shot.since < SHOT_TIME);
  for (const shot of shots) {
    pen.globalAlpha = 1 - (now - shot.since) / SHOT_TIME;
    pen.strokeStyle = shot.side === 'agents' ? palette.positive : palette.danger;
    pen.lineWidth = 1.5;
    pen.beginPath();
    pen.moveTo(...point(shot.from));
    pen.lineTo(...point(shot.to));
    pen.stroke();
  }
  pen.globalAlpha = 1;
  const share = motion.lasts === 0 ? 1 : clamp((now - motion.since) / motion.lasts, 0, 1);
  const bodies =
    to === null
      ? []
      : [...SIDES].reverse().flatMap((side) =>
          to.sides[side].map((body, place) => {
            const before = from?.sides[side][place] ?? body;
            return {
              ...body,
              x: before.x + (body.x - before.x) * share,
              y: before.y + (body.y - before.y) * share,
              look: side === 'agents' ? null : (looks.enemies[place] ?? null),
            };
          }),
        );
  // Whoever is out of the fight lies under everybody else.
  for (const body of [...bodies.filter(isOut), ...bodies.filter((each) => !isOut(each))]) {
    drawFigureBody(pen, body, point(body), cell, looks.armorScale, palette);
  }
  return share < 1 || shots.length > 0 || blasts.length > 0;
}

export function FightFromAbove(props: {
  shown: KnownCombatMap;
  /** What the picture shows, for whoever cannot see it. */
  label: string;
  /** Null before the fight has begun: then nobody stands on the Combat map. */
  look: FightLook | null;
  /** How the figure of each Enemy looks, in the order of the look. */
  enemies: readonly EnemyLook[];
  /** The current armor that gets the thickest rim. */
  armorScale: number;
  testId?: string;
}) {
  const { look, enemies, armorScale } = props;
  const { width: tiles } = props.shown.map;
  const canvas = useRef<HTMLCanvasElement>(null);
  const motion = useRef<Motion>(NOTHING);
  useEffect(() => {
    const element = canvas.current;
    const pen = element?.getContext('2d') ?? null;
    if (element === null || pen === null) {
      return undefined;
    }
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const palette = readPalette(element);
    const { to: before, since, shots, blasts } = motion.current;
    const now = performance.now();
    if (look !== before) {
      const isNext = before !== null && look !== null && look.time >= before.time;
      motion.current = {
        from: isNext ? before : null,
        to: look,
        since: now,
        // The next look comes about as long after this one as this one came after the last.
        lasts: isNext && !still ? clamp(now - since, 50, 250) : 0,
        shots: isNext ? withNews(shots, look.shots, now, SHOT_TIME) : [],
        blasts: isNext ? withNews(blasts, look.blasts, now, BLAST_TIME) : [],
      };
    }
    let frame = 0;
    const paint = () => {
      const ratio = window.devicePixelRatio || 1;
      const [width, height] = [element.clientWidth, element.clientHeight];
      element.width = Math.round(width * ratio);
      element.height = Math.round(height * ratio);
      pen.setTransform(ratio, 0, 0, ratio, 0, 0);
      const goesOn = draw(
        pen,
        width / tiles,
        motion.current,
        performance.now(),
        { enemies, armorScale },
        palette,
      );
      frame = goesOn ? requestAnimationFrame(paint) : 0;
    };
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      paint();
    });
    observer.observe(element);
    paint();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [look, enemies, armorScale, tiles]);
  return (
    <MapFromAbove
      shown={props.shown}
      label={props.label}
      {...(props.testId === undefined ? {} : { testId: props.testId })}
    >
      <canvas ref={canvas} aria-hidden="true" />
    </MapFromAbove>
  );
}
