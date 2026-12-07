/**
 * PERF, Profiling a Tactical combat, In the browser: the parameter `profile` of the address, e.g.
 * `?combat-simulator-v2&profile`, turns the probes of the engine on in the Combat simulator V2 and writes each frame
 * slower than 50 ms to the browser console, with its time in the engine, its time in drawing, and the probes of its
 * Ticks. Nothing of it is shown on the screen.
 *
 * A frame is the time from one step of the running Tactical combat to the next. Its time in the engine is that of the
 * operations of the engine on the page in it, e.g. what the screen read of a state, e.g. its Tile scores, and taking
 * over a state the Worker sent; its time in drawing that of the Map view drawing its scene; and the rest is React, the
 * browser, and waiting for the screen. The probes are those of the operations of the engine on the page. The Ticks are
 * worked out in the Worker, apart from the frames: each answer of the Worker that came in the frame is written with
 * the time the Worker took for it and the probes of that time, which no frame waited for.
 */
import { setTacticalProbes, takeTacticalProbes, type ProbeTotal } from '../../engine/index.ts';

/** The key of the query of an address that turns the profiling on. */
export const PROFILE_QUERY = 'profile';

/** A frame slower than this many milliseconds is written to the browser console. */
export const SLOW_FRAME_MILLISECONDS = 50;

/**
 * Whether the profiling is on, when the frame under way started, and what it has added up so far, each in
 * milliseconds.
 */
export const frameProfile = { on: false, started: 0, engine: 0, drawing: 0 };

/** The answers of the Worker that came in the frame under way: the time each took there, and their probes. */
const workerAnswers: { milliseconds: number; probes: Readonly<Record<string, ProbeTotal>> | null }[] = [];

/** Whether `search`, the query of an address with its question mark, turns the profiling on. */
export const profiles = (search: string): boolean => new URLSearchParams(search).has(PROFILE_QUERY);

/** Turns the profiling on, and returns what turns it off again. */
export function startFrameProfile(): () => void {
  frameProfile.on = true;
  frameProfile.started = performance.now();
  frameProfile.engine = 0;
  frameProfile.drawing = 0;
  setTacticalProbes(() => performance.now());
  return () => {
    frameProfile.on = false;
    setTacticalProbes(null);
  };
}

/** What `run` takes in the engine, added to the frame under way. */
export function inEngine<T>(run: () => T): T {
  if (!frameProfile.on) {
    return run();
  }
  const started = performance.now();
  try {
    return run();
  } finally {
    frameProfile.engine += performance.now() - started;
  }
}

/** An answer of the Worker that came in the frame under way, with the time it took there and its probes. */
export function inWorker(milliseconds: number, probes: Readonly<Record<string, ProbeTotal>> | null): void {
  if (frameProfile.on) {
    workerAnswers.push({ milliseconds, probes });
  }
}

/** What `run` takes in drawing, added to the frame under way. */
export function inDrawing(run: () => void): void {
  if (!frameProfile.on) {
    run();
    return;
  }
  const started = performance.now();
  try {
    run();
  } finally {
    frameProfile.drawing += performance.now() - started;
  }
}

/** Starts a frame anew when the Tactical combat starts to run, so that the time it stood still counts in none. */
export function restartFrame(): void {
  if (frameProfile.on) {
    takeTacticalProbes();
    workerAnswers.length = 0;
    frameProfile.started = performance.now();
    frameProfile.engine = 0;
    frameProfile.drawing = 0;
  }
}

/**
 * Ends the frame under way, i.e. the time since the last frame ended: writes it to the browser console where it is
 * slower than `SLOW_FRAME_MILLISECONDS`, and starts the next one.
 */
export function endFrame(): void {
  if (!frameProfile.on) {
    return;
  }
  const now = performance.now();
  const milliseconds = now - frameProfile.started;
  const probes = takeTacticalProbes();
  if (milliseconds > SLOW_FRAME_MILLISECONDS) {
    const { engine, drawing } = frameProfile;
    const linesOf = (totals: Readonly<Record<string, ProbeTotal>>): string[] =>
      Object.entries(totals)
        .sort(([, a], [, b]) => b.time - a.time || b.count - a.count)
        .map(
          ([name, total]) =>
            `  ${name.padEnd(28)} ${String(total.count).padStart(9)}${total.time > 0 ? `  ${total.time.toFixed(3)} ms` : ''}`,
        );
    console.log(
      [
        `Slow frame: ${milliseconds.toFixed(1)} ms, engine ${engine.toFixed(1)} ms, drawing ${drawing.toFixed(1)} ms, ` +
          `other ${Math.max(0, milliseconds - engine - drawing).toFixed(1)} ms`,
        ...linesOf(probes),
        ...workerAnswers.flatMap((answer) => [
          `  Worker answer: ${answer.milliseconds.toFixed(1)} ms in the Worker`,
          ...(answer.probes === null ? [] : linesOf(answer.probes).map((line) => `  ${line}`)),
        ]),
      ].join('\n'),
    );
  }
  workerAnswers.length = 0;
  frameProfile.started = now;
  frameProfile.engine = 0;
  frameProfile.drawing = 0;
}
