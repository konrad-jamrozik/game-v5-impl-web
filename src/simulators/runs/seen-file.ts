/**
 * ASIM, Keeping: the file of what was seen of the Combats of an Autopilot run, or of a What-if. It takes nearly all the
 * room, so it stands apart from the file of the run, which is read as soon as a list shows it, and it is read only where
 * a Combat is watched. The first line is JSON that says what each Combat is called and how many bytes it has. Then come
 * these bytes, one Combat after the other, each as `foughtWhole` gives them. Nothing here reads a browser.
 */

const PREFIX = 'seen_';
const ENDING = '.bin';

/** The name of the file for the run or the What-if with an identifier. */
export const seenFileName = (id: string): string => `${PREFIX}${id}${ENDING}`;

export const isSeenFile = (name: string): boolean => name.startsWith(PREFIX) && name.endsWith(ENDING);

/** What was seen of some Combats, by what each is called in its run or What-if, e.g. "12" or "T7". */
export type SeenParts = ReadonlyMap<string, Uint8Array<ArrayBuffer>>;

/** Changed whenever a Game build could not read what an earlier one wrote. */
const FORMAT = 1;

interface Index {
  readonly format: typeof FORMAT;
  readonly parts: readonly (readonly [called: string, bytes: number])[];
}

const LINE_END = 10;

export function seenFileOf(parts: SeenParts): Uint8Array<ArrayBuffer> {
  const index: Index = {
    format: FORMAT,
    parts: [...parts].map(([called, bytes]) => [called, bytes.length] as const),
  };
  const line = new TextEncoder().encode(`${JSON.stringify(index)}\n`);
  const file = new Uint8Array(line.length + index.parts.reduce((sum, [, bytes]) => sum + bytes, 0));
  file.set(line);
  let from = line.length;
  for (const bytes of parts.values()) {
    file.set(bytes, from);
    from += bytes.length;
  }
  return file;
}

/** What was seen of one Combat of a file; null where the file does not hold it, or is damaged. */
export function seenInFile(file: Uint8Array<ArrayBuffer>, called: string): Uint8Array<ArrayBuffer> | null {
  try {
    const end = file.indexOf(LINE_END);
    const { format, parts } = JSON.parse(new TextDecoder().decode(file.subarray(0, end))) as Index;
    if (format !== FORMAT) {
      return null;
    }
    let from = end + 1;
    for (const [name, bytes] of parts) {
      if (name === called) {
        return from + bytes > file.length ? null : file.slice(from, from + bytes);
      }
      from += bytes;
    }
    return null;
  } catch {
    return null;
  }
}

/** How much all of these files may take together, in bytes: that is some 400 Campaigns with Tactical combats. */
const MOST = 1_000_000_000;

/**
 * Which of some files have to go, since the newest of what was seen takes all the room that there is for it. A name has
 * the time at which its run was launched, so the names tell which are the newest.
 */
export function seenToDrop(
  files: readonly { readonly name: string; readonly bytes: number }[],
): readonly string[] {
  let room = MOST;
  return files
    .filter(({ name }) => isSeenFile(name))
    .sort((a, b) => b.name.localeCompare(a.name))
    .filter(({ bytes }) => {
      room -= bytes;
      return room < 0;
    })
    .map(({ name }) => name);
}
