/**
 * PERF, Profiling a Tactical combat, Frames in a browser: plays a Tactical combat of one CombatMap in the Combat
 * simulator, in Chromium on the graphics card, as it opens with Place and Begin, saves what it measured as a
 * Benchmark record, and prints the spread of its frame times, its long tasks, and the frames slower than 50 ms that the
 * page writes with the address parameter `profile`.
 *
 * Usage: npm run perf:browser [-- --map <id>] [--teams <agents>,<enemies>] [--speed <speed>] [--seconds <n>]
 * [--after <n>] [--replay [--from <n>]] [--pov] [--profile] [--trace] [--no-build] [--plain] [--headed]
 * [--label <text>] [--store <folder>] [--no-record]
 *
 * - `--teams` names the TacticalCombatTeam of each side, e.g. `--teams hq_garrison_team,hq_assault_team` for the large
 *   fight of the Tactical combat benchmark; without it they are those with which the setup opens on the CombatMap.
 * - `--map` is the CombatMap, by default `depot`; `--speed` the Speed, by default 1; `--seconds` how long the fight is
 *   played at most, by default 120, and it stops sooner where the Tactical combat ends. It also prints how many Time
 *   Units passed in a second, against the 10 × Speed that the Speed asks for. `--after` plays the fight that many
 *   seconds first, unmeasured, e.g. so that a trace begins where the two sides meet.
 * - `--replay` plays the fight to its end at the Speed 4× first, unmeasured, and then measures its replay from the
 *   start, or from `--from` Time Units on, e.g. `--from 3000`, played at `--speed` for `--seconds`, by default 30.
 * - `--pov` opens the PoV view on the first Combatant of the Agents' side, so that the fight is drawn twice.
 * - `--profile` takes a profile of the JavaScript of the page while the fight runs, saves it as a `.cpuprofile`, and
 *   prints each stretch of 30 ms or more in which it ran without a pause, with the functions it ran.
 * - `--trace` takes a Chrome trace while the fight runs, saves it, and prints how busy each thread of the browser was,
 *   the Worker of the rules among them, and the tasks of the graphics card and of drawing, e.g. the uploads of textures,
 *   by their total and longest time. A trace grows by megabytes a second and slows what it traces, so it is taken over
 *   few seconds, e.g. `--after 20 --seconds 15`, and the frame times are read from a run without one.
 * - `--no-build` serves the build already made; `--plain` builds without minifying, so that a profile names the
 *   functions; `--headed` shows the browser.
 * - `--label`, `--store`, and `--no-record` are those of `perf-tactical.ts`.
 *
 * It serves the build on its own port, 5199, so that it never measures a server of another checkout. The browser is
 * headless but draws on the graphics card, whose name it prints first: where it names SwiftShader, the frames measured
 * are those of drawing on the CPU.
 */
import { spawn, spawnSync, execFileSync, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { chromium, type Browser, type CDPSession, type Page } from '@playwright/test';
import { callersOf, functionTimesOf, type CpuProfile, type FunctionTime } from './cpu-profile.ts';
import { myTurn } from './one-at-a-time.ts';
import {
  machineSpeed,
  openRecord,
  spreadOf,
  startLoad,
  type OpenRecord,
  type RecordBase,
  type Spread,
} from './perf-records.ts';
import { threadTimesOf, type ThreadTime, type TraceEvent } from './thread-times.ts';

const root = resolve(import.meta.dirname, '..');
const PORT = 5199;
const base = `http://127.0.0.1:${PORT}`;
/** A stretch of JavaScript at least this long, in milliseconds, is printed from a profile. */
const STRETCH_MILLISECONDS = 30;

const args = process.argv.slice(2);
const option = (name: string, fallback: string): string => {
  const at = args.indexOf(name);
  return at >= 0 ? (args[at + 1] ?? fallback) : fallback;
};
const flag = (name: string): boolean => args.includes(name);
const mapId = option('--map', 'depot');
const [agentsTeam, enemiesTeam] = option('--teams', '').split(',');
const speed = option('--speed', '1');
const replaying = flag('--replay');
const seconds = Number(option('--seconds', replaying ? '30' : '120'));
/** The Speed at which `--replay` plays the fight to its end. */
const FASTEST = '4';
/** How long `--replay` waits at most for the fight to end, in seconds. */
const LONGEST_FIGHT_SECONDS = 1200;
/** How long the fight plays before the measuring begins, in seconds. */
const after = Number(option('--after', '0'));
if (replaying && after > 0) {
  throw new Error('--after is of the fight; a replay starts at --from.');
}

/** The `run.json` of a run of this script. Times are in milliseconds. */
export interface BrowserRecord extends RecordBase {
  readonly kind: 'browser';
  readonly play: {
    readonly map: string;
    /** The two teams where they were named, and null for those with which the setup opens; absent in older records. */
    readonly teams?: readonly string[] | null;
    readonly speed: number;
    readonly replay: boolean;
    readonly pov: boolean;
    /** Whether the build named its functions as the code does. */
    readonly plain: boolean;
    readonly graphics: string;
    /** How long was measured, in seconds, and the Time Units it went from and to. */
    readonly seconds: number;
    readonly ended: boolean;
    readonly from: number | null;
    readonly to: number | null;
  };
  readonly machineSpeed: number;
  readonly busyThreads: number;
  readonly frames: Spread & { readonly over20: number; readonly over33: number; readonly over50: number };
  readonly longTasks: { readonly count: number; readonly total: number; readonly longest: number };
  /** What the page wrote of each frame slower than 50 ms. */
  readonly slowFrames: readonly string[];
  /** The functions of the page by self time, with `--profile`. */
  readonly functions: { readonly time: number; readonly times: readonly FunctionTime[] } | null;
  /** The threads of the browser, the busiest first, with `--trace`. */
  readonly threads: readonly ThreadTime[] | null;
}

/** How many functions of the page `run.json` keeps; the `.cpuprofile` holds them all. */
const FUNCTIONS_KEPT = 60;

/** What the page keeps of its frames from the start, read by the script. */
interface FramesKept {
  __frames: number[];
  __long: number[];
}

async function serving(): Promise<boolean> {
  try {
    return (await fetch(base)).ok;
  } catch {
    return false;
  }
}

async function startServer(): Promise<ChildProcess> {
  if (await serving()) {
    throw new Error(`Something already serves ${base}`);
  }
  const child = spawn(`npx vp preview --host 127.0.0.1 --port ${PORT} --strictPort`, {
    cwd: root,
    shell: true,
    stdio: 'ignore',
  });
  const deadline = Date.now() + 60_000;
  while (!(await serving())) {
    if (Date.now() > deadline || child.exitCode !== null) {
      stopServer(child);
      throw new Error(`The server did not start at ${base}`);
    }
    await new Promise((done) => setTimeout(done, 300));
  }
  return child;
}

function stopServer(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null) {
    return;
  }
  if (process.platform === 'win32') {
    execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    child.kill();
  }
}

/**
 * Opens the Combat simulator with the profiling on, places and begins a Tactical combat, sets the Speed, and returns
 * the name of the graphics card.
 */
async function begin(page: Page): Promise<string> {
  await page.addInitScript(() => {
    const kept = window as unknown as FramesKept;
    kept.__frames = [];
    kept.__long = [];
    let last = 0;
    const onFrame = (now: number): void => {
      if (last > 0) {
        kept.__frames.push(now - last);
      }
      last = now;
      requestAnimationFrame(onFrame);
    };
    requestAnimationFrame(onFrame);
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        kept.__long.push(entry.duration);
      }
    }).observe({ type: 'longtask', buffered: true });
  });
  await page.goto(`${base}/?combat-simulator&profile`);
  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (gl === null) {
      return 'no WebGL 2';
    }
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return String(gl.getParameter(info === null ? gl.RENDERER : info.UNMASKED_RENDERER_WEBGL));
  });
  console.log(`Graphics: ${renderer}`);
  await page.getByTestId('sim2-map').click();
  const maps = await page
    .getByTestId('map-selection')
    .locator('.map-card')
    .evaluateAll((cards) => cards.map((each) => each.getAttribute('data-map') ?? ''));
  if (!maps.includes(mapId)) {
    throw new Error(`No CombatMap ${mapId}; there are ${maps.join(', ')}`);
  }
  await page.getByTestId(`map-card-${mapId}`).dblclick();
  if (agentsTeam && enemiesTeam) {
    await page.getByTestId('combat-team-agents').selectOption(agentsTeam);
    await page.getByTestId('combat-team-enemies').selectOption(enemiesTeam);
  }
  await page.getByTestId('combat-place').click();
  await page.getByTestId('combat-begin').click();
  await page.getByTestId('combat-speed').selectOption(replaying ? FASTEST : speed);
  if (flag('--pov')) {
    await page.getByTestId('combat-row-agents-1').click();
    await page.getByTestId('combat-pov').check();
  }
  // The scene is drawn and made ready on the graphics card before the frames are measured.
  await page.waitForTimeout(1500);
  await forgetFrames(page);
  return renderer;
}

/** Drops the frames and the long tasks the page kept so far. */
async function forgetFrames(page: Page): Promise<void> {
  await page.evaluate(() => {
    const kept = window as unknown as FramesKept;
    kept.__frames.length = 0;
    kept.__long.length = 0;
  });
}

/** The whole Time Units of a time as the Run controls read it, e.g. 1856 of "1,856.3 TU"; null where it has none. */
function wholeUnits(text: string): number | null {
  const digits = (text.split(/[.T]/)[0] ?? '').replace(/\D/g, '');
  return digits === '' ? null : Number(digits);
}

/** The Time Units that the time of the Run controls reads, e.g. 412 of "412 TU" or of "412.5/1,856.3 TU". */
async function timeUnitsShown(page: Page): Promise<number | null> {
  for (const id of ['combat-replay-time', 'combat-time']) {
    const label = page.getByTestId(id);
    if ((await label.count()) > 0) {
      const text = (await label.first().textContent()) ?? '';
      return wholeUnits(text.split('/')[0] ?? '');
    }
  }
  return null;
}

/** Whether the Tactical combat has ended, as the Run controls say. */
const hasEnded = async (page: Page): Promise<boolean> =>
  (await page.getByTestId('sim2-run').getAttribute('data-stage')) === 'ended';

/** How long a fight or its replay played, whether it came to the end, and the Time Units it went from and to. */
interface Played {
  readonly played: number;
  readonly ended: boolean;
  readonly from: number | null;
  readonly to: number | null;
}

/**
 * Fails where the fight stopped before its end, e.g. because the Worker refused a request, which stops the run with
 * nothing written to the console.
 */
async function checkRunning(page: Page): Promise<void> {
  if ((await page.getByTestId('combat-play').textContent()) !== 'Pause' && !(await hasEnded(page))) {
    throw new Error(`The fight stopped at ${await timeUnitsShown(page)} TU before its end`);
  }
}

/** Plays the Tactical combat on, unmeasured, for the seconds of `--after`. */
async function playFirst(page: Page): Promise<void> {
  await page.getByTestId('combat-play').click();
  for (let second = 0; second < after; second += 1) {
    await page.waitForTimeout(1000);
    await checkRunning(page);
  }
  await forgetFrames(page);
}

/** Plays the Tactical combat until it ends or `seconds` pass. */
async function play(page: Page): Promise<Played> {
  const from = await timeUnitsShown(page);
  const started = Date.now();
  if (after === 0) {
    await page.getByTestId('combat-play').click();
  }
  while (Date.now() < started + seconds * 1000) {
    await page.waitForTimeout(1000);
    if (await hasEnded(page)) {
      return { played: (Date.now() - started) / 1000, ended: true, from, to: await timeUnitsShown(page) };
    }
    await checkRunning(page);
  }
  return { played: (Date.now() - started) / 1000, ended: false, from, to: await timeUnitsShown(page) };
}

/** Plays the Tactical combat to its end at the Speed `FASTEST`, then sets the Speed measured and forgets the frames. */
async function playToTheEnd(page: Page): Promise<void> {
  const started = Date.now();
  await page.getByTestId('combat-play').click();
  while (!(await hasEnded(page))) {
    if (Date.now() > started + LONGEST_FIGHT_SECONDS * 1000) {
      throw new Error(`The fight did not end in ${LONGEST_FIGHT_SECONDS} s`);
    }
    await page.waitForTimeout(1000);
    await checkRunning(page);
  }
  console.log(
    `The fight ended after ${((Date.now() - started) / 1000).toFixed(0)} s at the Speed ${FASTEST}×`,
  );
  // The Map view plays on for a while at the end, and stops.
  await page.waitForTimeout(2000);
  await page.getByTestId('combat-speed').selectOption(speed);
  await page.waitForTimeout(500);
  await forgetFrames(page);
}

/**
 * Plays the replay from its start, or from `--from` Time Units taken back from the end by 100 at a time, until it comes
 * to the end or `seconds` pass.
 */
async function playReplay(page: Page): Promise<Played> {
  const time = (await page.getByTestId('combat-replay-time').textContent()) ?? '';
  const end = wholeUnits(time.split('/')[1] ?? '') ?? 0;
  const fromOption = option('--from', '');
  if (fromOption !== '') {
    for (let back = 0; back < Math.round((end - Number(fromOption)) / 100); back += 1) {
      await page.getByTestId('combat-replay-step-back-100').click();
    }
    await page.waitForTimeout(1500);
    await forgetFrames(page);
  }
  const from = await timeUnitsShown(page);
  const started = Date.now();
  // At the end, Play starts the replay over from the time 0, and elsewhere plays it on from where it is.
  await page.getByTestId('combat-play').click();
  let to = await timeUnitsShown(page);
  while (Date.now() < started + seconds * 1000) {
    await page.waitForTimeout(1000);
    to = await timeUnitsShown(page);
    if (to !== null && to >= end) {
      break;
    }
  }
  return {
    played: (Date.now() - started) / 1000,
    ended: to !== null && to >= end,
    from: fromOption === '' ? 0 : from,
    to,
  };
}

/** Prints each stretch of a profile in which the page ran JavaScript without a pause, with what ran in it. */
function printStretches(profile: CpuProfile): void {
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]));
  const parents = callersOf(profile);
  const label = (node: CpuProfile['nodes'][number]): string =>
    `${node.callFrame.functionName || '(anonymous)'}:${node.callFrame.lineNumber + 1}`;
  const idle = (id: number): boolean =>
    ['(idle)', '(program)'].includes(nodes.get(id)?.callFrame.functionName ?? '(idle)');
  let time = profile.startTime;
  const samples = profile.samples.map((id, at) => ({ id, at: (time += profile.timeDeltas[at] ?? 0) / 1000 }));
  const stretches: { readonly from: number; readonly to: number }[] = [];
  let from: number | null = null;
  samples.forEach((sample, at) => {
    const busy = !idle(sample.id);
    if (busy && from === null) {
      from = at;
    }
    if ((!busy || at === samples.length - 1) && from !== null) {
      if (sample.at - (samples[from]?.at ?? sample.at) >= STRETCH_MILLISECONDS) {
        stretches.push({ from, to: at });
      }
      from = null;
    }
  });
  console.log(`Stretches of JavaScript of ${STRETCH_MILLISECONDS} ms or more: ${stretches.length}`);
  const top = (totals: Map<string, number>, count: number): string =>
    [...totals]
      .sort((a, b) => b[1] - a[1])
      .slice(0, count)
      .map(([name, ms]) => `${name} ${ms.toFixed(1)}`)
      .join('; ');
  for (const stretch of stretches) {
    const self = new Map<string, number>();
    const within = new Map<string, number>();
    for (let at = stretch.from; at < stretch.to; at += 1) {
      const sample = samples[at];
      const next = samples[at + 1];
      if (sample === undefined || next === undefined) {
        continue;
      }
      const ms = next.at - sample.at;
      let node = nodes.get(sample.id);
      if (node !== undefined) {
        self.set(label(node), (self.get(label(node)) ?? 0) + ms);
      }
      const seen = new Set<string>();
      while (node !== undefined) {
        const name = label(node);
        if (!seen.has(name)) {
          seen.add(name);
          within.set(name, (within.get(name) ?? 0) + ms);
        }
        const parent = parents.get(node.id);
        node = parent === undefined ? undefined : nodes.get(parent);
      }
    }
    const start = samples[stretch.from]?.at ?? 0;
    const end = samples[stretch.to]?.at ?? start;
    console.log(`  ${(end - start).toFixed(1)} ms at ${(start - (samples[0]?.at ?? 0)).toFixed(0)} ms`);
    console.log(`    self: ${top(self, 8)}`);
    console.log(`    within: ${top(within, 25)}`);
  }
}

/** The tasks of a Chrome trace that tell of the graphics card and of drawing. */
const DRAWING_TASKS =
  /Tex(Sub)?Image|BufferData|BufferSubData|Upload|GPUTask|CommandBufferStub|SwapBuffers|Paint|FireAnimationFrame|FunctionCall/i;

function printTrace(events: readonly TraceEvent[], threads: readonly ThreadTime[]): void {
  const byName = new Map<string, { count: number; total: number; most: number }>();
  for (const event of events) {
    if (event.ph !== 'X' || event.dur === undefined || !DRAWING_TASKS.test(event.name)) {
      continue;
    }
    const totals = byName.get(event.name) ?? { count: 0, total: 0, most: 0 };
    totals.count += 1;
    totals.total += event.dur / 1000;
    totals.most = Math.max(totals.most, event.dur / 1000);
    byName.set(event.name, totals);
  }
  console.log(
    `Trace: ${events.length} events; the threads of the browser that were busy for 1% of the time or more:`,
  );
  for (const thread of threads.filter((each) => each.share >= 0.01)) {
    console.log(
      `  ${`${thread.process}, ${thread.thread}`.slice(0, 60).padEnd(60)} ${(100 * thread.share).toFixed(1).padStart(5)}%  ` +
        thread.work
          .slice(0, 4)
          .map((each) => `${each.name} ${each.self.toFixed(0)} ms`)
          .join('; '),
    );
  }
  console.log('The tasks of the graphics card and of drawing:');
  for (const [name, totals] of [...byName].sort((a, b) => b[1].total - a[1].total).slice(0, 20)) {
    console.log(
      `  ${name.slice(0, 50).padEnd(50)} ${String(totals.count).padStart(7)}  total ${totals.total.toFixed(0).padStart(6)} ms  longest ${totals.most.toFixed(1)} ms`,
    );
  }
}

async function measure(browser: Browser, record: OpenRecord | null): Promise<void> {
  const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
  const slow: string[] = [];
  page.on('console', (message) => {
    const text = message.text();
    if (text.startsWith('Slow frame')) {
      slow.push(text);
    } else if (message.type() === 'error') {
      console.log(`Console error: ${text.slice(0, 300)}`);
    }
  });
  const graphics = await begin(page);
  const speedBefore = machineSpeed();
  if (replaying) {
    await playToTheEnd(page);
  } else if (after > 0) {
    await playFirst(page);
  }
  slow.length = 0;
  if (flag('--trace')) {
    await browser.startTracing(page, {
      categories: [
        'devtools.timeline',
        'disabled-by-default-devtools.timeline',
        'gpu',
        'disabled-by-default-gpu.service',
        'toplevel',
        'viz',
      ],
    });
  }
  let cdp: CDPSession | null = null;
  if (flag('--profile')) {
    cdp = await page.context().newCDPSession(page);
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 250 });
    await cdp.send('Profiler.start');
  }
  // What starting the trace and the profile held up is not of the fight.
  await forgetFrames(page);
  slow.length = 0;
  const load = startLoad();
  const { played, ended, from, to } = replaying ? await playReplay(page) : await play(page);
  const busyThreads = load();
  const time = await page
    .getByTestId(ended || replaying ? 'combat-replay-time' : 'combat-time')
    .textContent({ timeout: 2000 })
    .catch(() => null);
  const { frames, long } = await page.evaluate(() => {
    const kept = window as unknown as FramesKept;
    return { frames: kept.__frames, long: kept.__long };
  });
  const trace = flag('--trace') ? await browser.stopTracing() : null;
  const speeds = (speedBefore + machineSpeed()) / 2;
  const spread = spreadOf(frames);
  const over = (ms: number): number => frames.filter((frame) => frame > ms).length;
  const measured: BrowserRecord['frames'] = {
    ...spread,
    over20: over(20),
    over33: over(33),
    over50: over(50),
  };
  const longTasks = {
    count: long.length,
    total: long.reduce((sum, ms) => sum + ms, 0),
    longest: Math.max(0, ...long),
  };
  const pace =
    from === null || to === null
      ? 'pace not read'
      : `${((to - from) / played).toFixed(1)} TU a second of ${10 * Number(speed)} asked`;
  console.log(
    `${mapId} ${replaying ? 'replay ' : ''}at Speed ${speed}: played ${played.toFixed(0)} s${ended ? ' to the end' : ''}, ` +
      `${time ?? 'time not read'}, ${pace}; ` +
      `${spread.count} frames, median ${spread.median.toFixed(1)} ms, 90th percentile ${spread.p90.toFixed(1)} ms, ` +
      `99th ${spread.p99.toFixed(1)} ms, slowest ${spread.slowest.toFixed(1)} ms; over 20 ms ${measured.over20}, ` +
      `over 33 ms ${measured.over33}, over 50 ms ${measured.over50}`,
  );
  console.log(
    `Long tasks: ${longTasks.count}, total ${longTasks.total.toFixed(0)} ms, longest ${longTasks.longest.toFixed(0)} ms; ` +
      `Machine speed ${speeds.toFixed(2)}, ${busyThreads.toFixed(1)} threads of the machine busy`,
  );
  console.log(`Slow frames the page wrote: ${slow.length}`);
  for (const text of slow.slice(0, 12)) {
    console.log(text.split('\n').slice(0, 8).join('\n'));
  }
  let functions: BrowserRecord['functions'] = null;
  if (cdp !== null) {
    const { profile } = (await cdp.send('Profiler.stop')) as unknown as { profile: CpuProfile };
    const times = functionTimesOf(profile);
    functions = {
      time: times.reduce((sum, each) => sum + each.self, 0),
      times: times.slice(0, FUNCTIONS_KEPT),
    };
    record?.write(
      'page.cpuprofile',
      'The sampled profile of the JavaScript of the page; open it in the DevTools of Chrome, under Performance.',
      JSON.stringify(profile),
    );
    printStretches(profile);
  }
  let threads: BrowserRecord['threads'] = null;
  if (trace !== null) {
    const events = (JSON.parse(trace.toString('utf8')) as { traceEvents?: TraceEvent[] }).traceEvents ?? [];
    threads = threadTimesOf(events);
    record?.write(
      'browser.trace.json.gz',
      'A Chrome trace of the browser; open it at ui.perfetto.dev.',
      trace,
    );
    printTrace(events, threads);
  }
  if (record !== null) {
    record.write(
      'frames.json.gz',
      'The time of every frame and of every long task of the page, in milliseconds, in order.',
      JSON.stringify({ frames, longTasks: long }),
    );
    const numbers: Omit<BrowserRecord, keyof RecordBase> = {
      play: {
        map: mapId,
        teams: agentsTeam && enemiesTeam ? [agentsTeam, enemiesTeam] : null,
        speed: Number(speed),
        replay: replaying,
        pov: flag('--pov'),
        plain: flag('--plain'),
        graphics,
        seconds: played,
        ended,
        from,
        to,
      },
      machineSpeed: speeds,
      busyThreads,
      frames: measured,
      longTasks,
      slowFrames: slow,
      functions,
      threads,
    };
    console.log(`Saved as ${record.finish(numbers)}`);
  }
}

await myTurn();
const record = openRecord('browser');
if (!flag('--no-build')) {
  const built = spawnSync(flag('--plain') ? 'npx vp build --minify false' : 'npm run web:build', {
    cwd: root,
    shell: true,
    stdio: 'ignore',
  });
  if (built.status !== 0) {
    throw new Error('The build failed');
  }
}
const server = await startServer();
try {
  const browser = await chromium.launch({
    headless: !flag('--headed'),
    args: [
      '--enable-gpu',
      '--ignore-gpu-blocklist',
      '--enable-gpu-rasterization',
      '--force_high_performance_gpu',
    ],
  });
  try {
    await measure(browser, record);
  } finally {
    await browser.close();
  }
} finally {
  stopServer(server);
}
