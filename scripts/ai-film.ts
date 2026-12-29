/**
 * TAITEST, Working on the Tactical AI: draws one fight of the Tactical AI tests as a strip of pictures, one for every so
 * many Time Units, each with the ways, the shots, and the falls of its time. In a fight of many Combatants it shows at a
 * glance where it goes wrong, e.g. who stands about while the others fight; why they do is then for `ai-look.ts` to tell.
 *
 * Usage: npm run ai:film -- --mode simultaneous --test meeting --seed 3 --out <file> [options]
 *
 * - `--out <file>`: the strip, as a `.png` or an `.svg` file.
 * - `--from 100 --to 300`: only what happens between these times, in Time Units; from the start to the end without them.
 * - `--every 50`: how many Time Units a picture stands for; 50 without it, which is a Combat round in real time.
 * - `--columns 4`: how many pictures stand side by side.
 * - `--variant shorter-ways`: plays the test with a Variant in place of the game, as `npm run ai:test` does.
 *
 * Agents are blue and Enemies red, each with the number in their name. A filled disc is upright, a white one Kneeling, and
 * a grey one Ducking; one with a broken rim has little Health left, and a cross has fallen. A thick line is the way that
 * somebody went; of the thin ones, which are shots, those that hit are the stronger.
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import {
  COMBAT_MODES,
  TIME_UNIT,
  type CombatMode,
  type TacticalCombatState,
  type TilePosition,
} from '../src/engine/index.ts';
import { answered, begunFight, openArena } from '../src/simulators/tactics/test-fights.ts';
import { groundOf } from './ai-test-drawing.ts';
import { fightVariantNamed } from './variant-file.ts';

const { values } = parseArgs({
  options: {
    mode: { type: 'string', default: 'simultaneous' },
    test: { type: 'string' },
    seed: { type: 'string', default: '1' },
    out: { type: 'string' },
    from: { type: 'string', default: '0' },
    to: { type: 'string', default: '1000000' },
    every: { type: 'string', default: '50' },
    columns: { type: 'string', default: '4' },
    variant: { type: 'string' },
    folder: { type: 'string' },
  },
});
const mode = COMBAT_MODES.find((each) => each === values.mode) as CombatMode;
if (mode === undefined || values.test === undefined || values.out === undefined) {
  throw new Error(
    `Name a test, e.g. --test meeting, a Combat mode of ${COMBAT_MODES.join(', ')}, and a file, e.g. --out film.png.`,
  );
}
const from = Number(values.from) * TIME_UNIT;
const to = Number(values.to) * TIME_UNIT;
const every = Number(values.every) * TIME_UNIT;

/** How many pixels a Tile is wide. */
const TILE = 14;
/** The least Health, in hundredths, of whoever is drawn with a whole rim. */
const HURT = 1500;
const OWN = {
  agents: { mark: '#1559c4', way: '#6a9be8' },
  enemies: { mark: '#c62222', way: '#ee8888' },
} as const;
const EDGES = {
  wall: 'stroke="#333" stroke-width="4"',
  low: 'stroke="#a63" stroke-width="3"',
  door: 'stroke="#48c" stroke-width="4" stroke-dasharray="3 3"',
} as const;

const arena = await openArena(
  values.variant === undefined ? undefined : fightVariantNamed(values.variant, values.folder),
);
let state: TacticalCombatState = begunFight(arena, { id: values.test, mode, seed: values.seed });
const width = state.map.width * TILE;
const height = state.map.height * TILE;
const { lines, objects } = groundOf(state.map, arena.pieces);
const ground = [
  ...objects.map(
    (object) =>
      `<rect x="${object.x * TILE}" y="${object.y * TILE}" width="${object.width * TILE}" height="${object.depth * TILE}" fill="#cb9"/>`,
  ),
  ...(['low', 'door', 'wall'] as const).flatMap((kind) =>
    lines[kind].map(
      ([[ax, ay], [bx, by]]) =>
        `<line x1="${ax * TILE}" y1="${ay * TILE}" x2="${bx * TILE}" y2="${by * TILE}" ${EDGES[kind]}/>`,
    ),
  ),
].join('');

const spotOf = ({ x, y }: TilePosition): readonly [number, number] => [(x + 0.5) * TILE, (y + 0.5) * TILE];
const lineOf = (a: TilePosition, b: TilePosition, looks: string): string => {
  const [ax, ay] = spotOf(a);
  const [bx, by] = spotOf(b);
  return `<line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" ${looks}/>`;
};

/** Everybody as they are now. */
function combatantsNow(): string {
  return state.combatants
    .map((c) => {
      const [x, y] = spotOf(c.tile);
      const { mark } = OWN[c.side];
      if (c.condition === 'dead' || c.condition === 'incapacitated' || c.unconscious) {
        return `<path d="M${x - 4} ${y - 4}l8 8m0 -8l-8 8" stroke="${mark}" stroke-width="2" opacity="0.6"/>`;
      }
      const [fill, text] = c.ducking ? ['#bbb', '#000'] : c.kneeling ? ['#fff', '#000'] : [mark, '#fff'];
      const rim = c.healthHundredths < HURT ? ' stroke-dasharray="3 2"' : '';
      return (
        `<circle cx="${x}" cy="${y}" r="6" fill="${fill}" stroke="${mark}" stroke-width="2"${rim}/>` +
        `<text x="${x}" y="${y + 3}" font-size="8" text-anchor="middle" fill="${text}">${/\d+/.exec(c.name)?.[0] ?? ''}</text>`
      );
    })
    .join('');
}

const pictures: string[] = [];
let happened: string[] = [];
let begun = state.time;
const finish = (): void => {
  const time = `TU ${begun / TIME_UNIT}–${state.time / TIME_UNIT}`;
  pictures.push(
    `${ground}${happened.join('')}${combatantsNow()}<text x="4" y="12" font-size="13" font-weight="bold">${time}</text>`,
  );
  happened = [];
  begun = state.time;
};
while (state.stage === 'fight' && state.time < to) {
  const before = state;
  state = answered(arena.tools.advanceTacticalCombat(state, 1));
  if (state.time <= from) {
    begun = state.time;
    continue;
  }
  const tiles = new Map(before.combatants.map((c) => [c.id, c.tile]));
  for (const { id, side, tile } of state.combatants) {
    const was = tiles.get(id);
    if (was !== undefined && (was.x !== tile.x || was.y !== tile.y)) {
      happened.push(lineOf(was, tile, `stroke="${OWN[side].way}" stroke-width="3" opacity="0.8"`));
    }
  }
  for (const entry of state.log.slice(before.log.length)) {
    const shooter = entry.kind === 'fire' ? state.combatants.find((c) => c.id === entry.shooter) : undefined;
    if (entry.kind !== 'fire' || shooter === undefined) {
      continue;
    }
    for (const { combatant } of entry.shots) {
      const met = tiles.get(combatant ?? entry.target);
      if (met !== undefined) {
        const looks =
          combatant === null ? 'stroke-width="0.35" opacity="0.5"' : 'stroke-width="1.6" opacity="0.9"';
        happened.push(lineOf(shooter.tile, met, `stroke="${OWN[shooter.side].mark}" ${looks}`));
      }
    }
  }
  if (state.time - begun >= every) {
    finish();
  }
}
if (state.time > begun) {
  finish();
}

const GAP = 8;
const columns = Math.min(Math.max(1, Number(values.columns)), pictures.length);
const wide = columns * (width + GAP);
const high = Math.ceil(pictures.length / columns) * (height + GAP);
const strip = `<svg xmlns="http://www.w3.org/2000/svg" width="${wide}" height="${high}" font-family="sans-serif"><rect width="100%" height="100%" fill="#ddd"/>${pictures
  .map(
    (picture, place) =>
      `<svg x="${(place % columns) * (width + GAP)}" y="${Math.floor(place / columns) * (height + GAP)}" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#fff"/>${picture}</svg>`,
  )
  .join('')}</svg>`;
const file = resolve(values.out);
if (file.endsWith('.svg')) {
  writeFileSync(file, strip);
} else {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: wide, height: high } });
  await page.setContent(`<body style="margin:0">${strip}</body>`);
  await page.screenshot({ path: file });
  await browser.close();
}
console.log(`${pictures.length} pictures, ${wide} × ${high} pixels, in ${file}`);
