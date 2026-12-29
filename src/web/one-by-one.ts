/**
 * Steps that are done one after the other in the order in which they were asked for, e.g. those that write into the
 * browser's storage and into a folder, so that none of them finds the work of another one half done.
 */

/** Does a step once those before it are done. It gives what the step came to, and null for one that failed. */
type Steps = <T>(failed: string, step: () => Promise<T>) => Promise<T | null>;

/** `onFailure` hears of each step that failed: what the caller said of it, and why. */
export function oneByOne(onFailure: (failure: string) => void): Steps {
  let last: Promise<unknown> = Promise.resolve();
  return (failed, step) => {
    const done = last.then(step).catch((error: unknown) => {
      onFailure(`${failed}: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    });
    last = done;
    return done;
  };
}
