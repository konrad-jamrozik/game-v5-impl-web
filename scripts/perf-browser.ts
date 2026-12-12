/**
 * PERF, Profiling a Tactical combat, Frames in a browser: plays a Tactical combat of one CombatMap in the Combat
 * simulator V2, in Chromium on the graphics card, as it opens with Place and Begin, and prints the spread of its frame
 * times, its long tasks, and the frames slower than 50 ms that the page writes with the address parameter `profile`.
 *
 * Usage: npm run perf:browser [-- --map <id>] [--speed <speed>] [--seconds <n>] [--replay [--from <n>]] [--pov]
 * [--profile] [--trace] [--no-build] [--plain] [--headed] [--out <dir>]
 *
 * - `--map` is the CombatMap, by default `depot`; `--speed` the Speed, by default 1; `--seconds` how long the fight is
 *   played at most, by default 120, and it stops sooner where the Tactical combat ends. It also prints how many Time
 *   Units passed in a second, against the 10 × Speed that the Speed asks for.
 * - `--replay` plays the fight to its end at the Speed 4× first, unmeasured, and then measures its replay from the
 *   start, or from `--from` Time Units on, e.g. `--from 3000`, played at `--speed` for `--seconds`, by default 30.
 * - `--pov` opens the PoV view on the first Combatant of the Agents' side, so that the fight is drawn twice.
 * - `--profile` takes a profile of the JavaScript of the page while the fight runs, writes it to `--out` as a
 *   `.cpuprofile`, and prints each stretch of 30 ms or more in which it ran without a pause, with the functions it ran.
 * - `--trace` takes a Chrome trace while the fight runs, writes it to `--out`, and prints the tasks of the graphics card
 *   and of drawing, e.g. the uploads of textures, by their total and longest time.
 * - `--no-build` serves the build already made; `--plain` builds without minifying, so that a profile names the
 *   functions; `--headed` shows the browser.
 *
 * It serves the build on its own port, 5199, so that it never measures a server of another checkout. The browser is
 * headless but draws on the graphics card, whose name it prints first: where it names SwiftShader, the frames measured
 * are those of drawing on the CPU.
 */
import { spawn, spawnSync, execFileSync, type ChildProcess } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, type Browser, type CDPSession, type Page } from '@playwright/test';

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
const speed = option('--speed', '1');
const replaying = flag('--replay');
const seconds = Number(option('--seconds', replaying ? '30' : '120'));
/** The Speed at which `--replay` plays the fight to its end. */
const FASTEST = '4';
/** How long `--replay` waits at most for the fight to end, in seconds. */
const LONGEST_FIGHT_SECONDS = 1200;
const outDir = resolve(option('--out', tmpdir()));
mkdirSync(outDir, { recursive: true });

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

/** Opens the Combat simulator V2 with the profiling on, places and begins a Tactical combat, and sets the Speed. */
async function begin(page: Page): Promise<void> {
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
  await page.goto(`${base}/?combat-simulator-v2&profile`);
  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (gl === null) {
      return 'no WebGL 2';
    }
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return String(gl.getParameter(info === null ? gl.RENDERER : info.UNMASKED_RENDERER_WEBGL));
  });
  console.log(`Graphics: ${renderer}`);
  const select = page.getByTestId('sim2-map');
  await select.waitFor();
  const maps = await select
    .locator('option')
    .evaluateAll((options) => options.map((each) => (each as HTMLOptionElement).value));
  if (!maps.includes(mapId)) {
    throw new Error(`No CombatMap ${mapId}; there are ${maps.join(', ')}`);
  }
  await select.selectOption(mapId);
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
}

/** Drops the frames and the long tasks the page kept so far. */
async function forgetFrames(page: Page): Promise<void> {
  await page.evaluate(() => {
    const kept = window as unknown as FramesKept;
    kept.__frames.length = 0;
    kept.__long.length = 0;
  });
}

/** The Time Units that the time of the Run controls reads, e.g. 412 of "412 TU" or of "412/1,856 TU". */
async function timeUnitsShown(page: Page): Promise<number | null> {
  for (const id of ['combat-replay-time', 'combat-time']) {
    const label = page.getByTestId(id);
    if ((await label.count()) > 0) {
      const text = (await label.first().textContent()) ?? '';
      const digits = (text.split(/[/T]/)[0] ?? '').replace(/\D/g, '');
      return digits === '' ? null : Number(digits);
    }
  }
  return null;
}

/** Whether the Tactical combat has ended, i.e. whether the Run controls offer the steps of the replay. */
const hasEnded = async (page: Page): Promise<boolean> =>
  (await page.getByTestId('combat-replay-steps').count()) > 0;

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

/** Plays the Tactical combat until it ends or `seconds` pass. */
async function play(page: Page): Promise<Played> {
  const from = await timeUnitsShown(page);
  const started = Date.now();
  await page.getByTestId('combat-play').click();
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
  const end = Number(
    ((await page.getByTestId('combat-replay-time').textContent()) ?? '').split('/')[1]?.replace(/\D/g, ''),
  );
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

interface ProfileNode {
  readonly id: number;
  readonly callFrame: { readonly functionName: string; readonly lineNumber: number };
  readonly children?: readonly number[];
}

interface Profile {
  readonly nodes: readonly ProfileNode[];
  readonly startTime: number;
  readonly samples: readonly number[];
  readonly timeDeltas: readonly number[];
}

/** Prints each stretch of a profile in which the page ran JavaScript without a pause, with what ran in it. */
function printStretches(profile: Profile): void {
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]));
  const parents = new Map<number, number>();
  for (const node of profile.nodes) {
    for (const child of node.children ?? []) {
      parents.set(child, node.id);
    }
  }
  const label = (node: ProfileNode): string =>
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

interface TraceEvent {
  readonly name: string;
  readonly ph: string;
  readonly dur?: number;
}

/** The tasks of a Chrome trace that tell of the graphics card and of drawing. */
const DRAWING_TASKS =
  /Tex(Sub)?Image|BufferData|BufferSubData|Upload|GPUTask|CommandBufferStub|SwapBuffers|Paint|FireAnimationFrame|FunctionCall/i;

function printTrace(trace: Buffer, file: string): void {
  writeFileSync(file, trace);
  const events = (JSON.parse(trace.toString('utf8')) as { traceEvents?: TraceEvent[] }).traceEvents ?? [];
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
  console.log(`Trace: ${events.length} events, written to ${file}`);
  for (const [name, totals] of [...byName].sort((a, b) => b[1].total - a[1].total).slice(0, 20)) {
    console.log(
      `  ${name.slice(0, 50).padEnd(50)} ${String(totals.count).padStart(7)}  total ${totals.total.toFixed(0).padStart(6)} ms  longest ${totals.most.toFixed(1)} ms`,
    );
  }
}

async function measure(browser: Browser): Promise<void> {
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
  await begin(page);
  if (replaying) {
    await playToTheEnd(page);
    slow.length = 0;
  }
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
  const { played, ended, from, to } = replaying ? await playReplay(page) : await play(page);
  const time = await page
    .getByTestId(ended || replaying ? 'combat-replay-time' : 'combat-time')
    .textContent({ timeout: 2000 })
    .catch(() => null);
  const { frames, long } = await page.evaluate(() => {
    const kept = window as unknown as FramesKept;
    return { frames: kept.__frames, long: kept.__long };
  });
  const trace = flag('--trace') ? await browser.stopTracing() : null;
  const sorted = [...frames].sort((a, b) => a - b);
  const at = (share: number): string =>
    (sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0).toFixed(1);
  const over = (ms: number): number => frames.filter((frame) => frame > ms).length;
  const pace =
    from === null || to === null
      ? 'pace not read'
      : `${((to - from) / played).toFixed(1)} TU a second of ${10 * Number(speed)} asked`;
  console.log(
    `${mapId} ${replaying ? 'replay ' : ''}at Speed ${speed}: played ${played.toFixed(0)} s${ended ? ' to the end' : ''}, ` +
      `${time ?? 'time not read'}, ${pace}; ` +
      `${frames.length} frames, median ${at(0.5)} ms, 95th percentile ${at(0.95)} ms, 99th ${at(0.99)} ms, ` +
      `slowest ${at(1)} ms; over 20 ms ${over(20)}, over 33 ms ${over(33)}, over 50 ms ${over(50)}`,
  );
  console.log(
    `Long tasks: ${long.length}, total ${long.reduce((sum, ms) => sum + ms, 0).toFixed(0)} ms, ` +
      `longest ${Math.max(0, ...long).toFixed(0)} ms`,
  );
  console.log(`Slow frames the page wrote: ${slow.length}`);
  for (const text of slow.slice(0, 12)) {
    console.log(text.split('\n').slice(0, 8).join('\n'));
  }
  if (cdp !== null) {
    const { profile } = (await cdp.send('Profiler.stop')) as unknown as { profile: Profile };
    const file = join(outDir, `perf-browser-${mapId}.cpuprofile`);
    writeFileSync(file, JSON.stringify(profile));
    console.log(`Profile written to ${file}`);
    printStretches(profile);
  }
  if (trace !== null) {
    printTrace(trace, join(outDir, `perf-browser-${mapId}-trace.json`));
  }
}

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
    await measure(browser);
  } finally {
    await browser.close();
  }
} finally {
  stopServer(server);
}
