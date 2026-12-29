/**
 * Takes pictures of Combat maps as the Map view of the game draws them, so that whoever draws a Combat map, e.g. with the
 * map tool of the Spec repo, looks at it from all sides before it is published.
 *
 * Usage: npm run maps:pictures -- <file or folder of CombatMap GDRs>... --out <folder> [options]
 *
 * - `--views se,ne!`: from which sides it is seen, i.e. `n`, `ne`, `e`, `se`, `s`, `sw`, `w`, `nw`, or `top`; `se`
 *   without it. A view that ends in `!` shows no roofs and no Crowns, so that one looks into the rooms.
 * - `--at 20,14 --span 24`: only the part around a Tile, so many Tiles across; the whole Combat map without them.
 * - `--tilt 42`: by how many degrees the camera looks down.
 * - `--areas`: shows the Starting areas as well.
 * - `--size 1600x1000`: the size of each picture in pixels.
 * - `--name=-hall`: goes into the name of each picture after the `id` of the Combat map.
 * - `--port 5391`: the port at which it serves the game while it runs, unless the game is served there already.
 *
 * The Combat maps are read from the files named, whether the content of this repository has them or not, and all their
 * Pieces from the last `npm run gdr:build`.
 */
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium, type Page } from '@playwright/test';
import { parse } from 'yaml';
import { emptyCombatMap, type CombatMap, type CombatMapRoof } from '../src/engine/index.ts';
import type * as TestFights from '../src/simulators/tactics/test-fights.ts';
import type * as MapModel from '../src/web/tactical-combat/map-model.ts';
import type * as MapScene from '../src/web/tactical-combat/map-scene.ts';
import type * as Palette from '../src/web/tactical-combat/palette.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string' },
    views: { type: 'string', default: 'se' },
    at: { type: 'string' },
    span: { type: 'string', default: '24' },
    tilt: { type: 'string' },
    areas: { type: 'boolean', default: false },
    size: { type: 'string', default: '1600x1000' },
    name: { type: 'string', default: '' },
    port: { type: 'string', default: '5391' },
  },
});
const root = resolve(import.meta.dirname, '..');
const base = `http://127.0.0.1:${values.port}`;
const [width = 1600, height = 1000] = values.size.split('x').map(Number);

/** TCOMBAT, CombatMap: a CombatMap GDR as its file holds it. */
interface AuthoredMap {
  readonly id: string;
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly edge_pieces: Readonly<Record<string, { readonly kind: string; readonly variant?: string }>>;
  readonly north_edges: readonly string[];
  readonly west_edges: readonly string[];
  readonly starting_areas: readonly string[];
  readonly objects?: readonly (Pick<CombatMap['objects'][number], 'kind' | 'x' | 'y'> &
    Partial<CombatMap['objects'][number]>)[];
  readonly ground_materials?: Readonly<Record<string, string>>;
  readonly ground?: readonly string[];
  readonly roofs?: readonly CombatMapRoof[];
}

/** The Combat map that a file with a CombatMap GDR draws. */
function mapOf(file: string): CombatMap {
  const gdr = parse(readFileSync(file, 'utf8')) as AuthoredMap;
  const bare = emptyCombatMap(gdr.id, gdr.name, gdr.width, gdr.height);
  return {
    ...bare,
    edgePieces: Object.entries(gdr.edge_pieces).map(([letter, { kind, variant = null }]) => ({
      letter,
      kind,
      variant,
    })),
    northEdges: gdr.north_edges,
    westEdges: gdr.west_edges,
    startingAreas: gdr.starting_areas,
    objects: (gdr.objects ?? []).map((object) => ({ turns: 0, variant: null, ...object })),
    groundMaterials: Object.entries(gdr.ground_materials ?? {}).map(([letter, material]) => ({
      letter,
      material,
    })),
    ground: gdr.ground ?? bare.ground,
    roofs: gdr.roofs ?? [],
  };
}

/** The files named, and those of each folder named. */
const filesOf = (paths: readonly string[]): readonly string[] =>
  paths.flatMap((path) =>
    statSync(path).isDirectory()
      ? readdirSync(path)
          .filter((file) => file.endsWith('.yaml'))
          .map((file) => join(path, file))
      : [path],
  );

async function isServed(): Promise<boolean> {
  try {
    return (await fetch(base)).ok;
  } catch {
    return false;
  }
}

/** Serves the game at the port; null where it is served there already. */
async function startServer(): Promise<ChildProcess | null> {
  if (await isServed()) {
    return null;
  }
  const child = spawn(`npx vp dev --host 127.0.0.1 --port ${values.port} --strictPort`, {
    cwd: root,
    shell: true,
    stdio: 'ignore',
  });
  const deadline = Date.now() + 90_000;
  while (!(await isServed())) {
    if (Date.now() > deadline || child.exitCode !== null) {
      stopServer(child);
      throw new Error(`The game is not served at ${base}.`);
    }
    await new Promise((done) => setTimeout(done, 300));
  }
  return child;
}

function stopServer(child: ChildProcess | null): void {
  if (child?.pid === undefined || child.exitCode !== null) {
    return;
  }
  if (process.platform === 'win32') {
    execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    child.kill();
  }
}

/** Where the camera stands and what it looks at, in Tiles from the north-west corner of the floor. */
interface View {
  readonly label: string;
  readonly camera: MapScene.SightsCamera;
  /** Whether the roofs and the Crowns are left out. */
  readonly isOpen: boolean;
}

/** How wide the camera sees from top to bottom, in degrees. */
const FOV = 38;
/** The sides from which a Combat map is seen, clockwise from the east, an eighth of a turn from one to the next. */
const VIEW_SIDES = ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne'];
/** What of the picture is filled by what it shows. */
const FILLED = 0.97;

/**
 * The view from a side of so many Tiles from west to east and from north to south around a point of the floor. The camera
 * comes as near as it can with every corner of that in the picture, up to the height of a roof. What is near takes more of
 * a picture than what is far, so the camera looks at a point nearer than the middle.
 */
function viewOf(name: string, x: number, z: number, wide: number, deep: number): View {
  const isOpen = name.endsWith('!');
  const side = isOpen ? name.slice(0, -1) : name;
  const isTop = side === 'top';
  const eighths = VIEW_SIDES.indexOf(isTop ? 's' : side);
  if (eighths < 0) {
    throw new Error(`There is no view ${name}; name one of ${[...VIEW_SIDES, 'top'].join(', ')}.`);
  }
  const around = (eighths * Math.PI) / 4;
  const tilt = Number(values.tilt ?? (isTop ? 89.5 : isOpen ? 58 : 42));
  const [level, rise] = [Math.cos((tilt * Math.PI) / 180), Math.sin((tilt * Math.PI) / 180)];
  const half = Math.tan((FOV * Math.PI) / 360);
  const corners = [-0.5, 0.5].flatMap((a) =>
    [-0.5, 0.5].flatMap((b) => [0, isOpen ? 2.4 : 4].map((high) => [a * wide, high, b * deep] as const)),
  );
  let [distance, toward] = [Math.hypot(wide, deep) * 3, 0];
  for (let step = 0; step < 40; step += 1) {
    // Where the corners lie in the picture: 1 is its rim.
    const seen = corners.map(([dx, high, dz]) => {
      const near = dx * Math.cos(around) + dz * Math.sin(around) - toward;
      const depth = (distance - near * level - high * rise) * half;
      return {
        across: Math.abs(dz * Math.cos(around) - dx * Math.sin(around)) / (depth * (width / height)),
        up: (high * level - near * rise) / depth,
      };
    });
    const top = Math.max(...seen.map(({ up }) => up));
    const bottom = Math.min(...seen.map(({ up }) => up));
    toward -= (((top + bottom) / 2) * distance * half * 0.6) / rise;
    distance *= Math.max((top - bottom) / 2, ...seen.map(({ across }) => across)) / FILLED;
  }
  const target = { x: x + toward * Math.cos(around), y: 0, z: z + toward * Math.sin(around) };
  return {
    label: `${side}${isOpen ? '-open' : ''}`,
    camera: {
      eye: {
        x: target.x + distance * level * Math.cos(around),
        y: distance * rise,
        z: target.z + distance * level * Math.sin(around),
      },
      target,
      fov: FOV,
    },
    isOpen,
  };
}

/** What the page keeps from one Combat map to the next. */
interface Kept {
  arena?: TestFights.Arena;
  handle?: MapScene.MapSceneHandle;
}

/** Shows a Combat map on the page, in place of the one before it. */
async function show(page: Page, map: CombatMap): Promise<void> {
  await page.evaluate(
    async ({ map: shown, areas }) => {
      const load = (path: string): Promise<unknown> => import(/* @vite-ignore */ `/src/${path}`);
      const { openArena } = (await load('simulators/tactics/test-fights.ts')) as typeof TestFights;
      const { mapShown } = (await load('web/tactical-combat/map-model.ts')) as typeof MapModel;
      const { mountMapScene } = (await load('web/tactical-combat/map-scene.ts')) as typeof MapScene;
      const { MAP_PALETTE } = (await load('web/tactical-combat/palette.ts')) as typeof Palette;
      const kept = window as unknown as Kept;
      kept.arena ??= await openArena();
      kept.handle?.dispose();
      kept.handle = await mountMapScene(document.getElementById('host') as HTMLElement, {
        map: mapShown(shown, kept.arena.pieces),
        cutWalls: false,
        look: 'textured',
        roofs: true,
        crowns: true,
        grid: false,
        startingAreas: areas,
        palette: MAP_PALETTE,
      });
    },
    { map, areas: values.areas },
  );
}

/** Takes a picture of the Combat map shown. */
async function take(page: Page, { camera, isOpen }: View, file: string): Promise<void> {
  await page.evaluate(
    async (view) => {
      const { handle } = window as unknown as Kept;
      handle?.setRoofs(!view.isOpen);
      handle?.setCrowns(!view.isOpen);
      handle?.setSights(view.camera);
      // The light and the shadows follow a few frames later.
      for (let frame = 0; frame < 6; frame += 1) {
        await new Promise((done) => requestAnimationFrame(done));
      }
    },
    { camera, isOpen },
  );
  await page.screenshot({ path: file, timeout: 120_000 });
}

if (positionals.length === 0 || values.out === undefined) {
  throw new Error('Name files or folders of CombatMap GDRs, and with --out a folder for the pictures.');
}
const out = resolve(values.out);
mkdirSync(out, { recursive: true });
const maps = filesOf(positionals).map(mapOf);
const server = await startServer();
const browser = await chromium.launch({
  args: [
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    '--enable-gpu-rasterization',
    '--force_high_performance_gpu',
  ],
});
try {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (error) => {
    console.error(error.message);
  });
  await page.route('**/map-pictures', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><style>html, body, #host { margin: 0; height: 100%; overflow: hidden }</style><div id="host"></div>',
    }),
  );
  await page.goto(`${base}/map-pictures`);
  const [atX, atZ] = values.at?.split(',').map(Number) ?? [];
  const span = Number(values.span);
  for (const map of maps) {
    await show(page, map);
    for (const name of values.views.split(',')) {
      const view =
        atX === undefined || atZ === undefined
          ? viewOf(name, map.width / 2, map.height / 2, map.width, map.height)
          : viewOf(name, atX, atZ, span, (span * height) / width);
      const file = join(out, `${map.id}${values.name}-${view.label}.png`);
      await take(page, view, file);
      console.log(file);
    }
  }
} finally {
  await browser.close();
  stopServer(server);
}
