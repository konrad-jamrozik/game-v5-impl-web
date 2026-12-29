/**
 * TREC, Folder: the files of whatever the folder keeps in one file each and names by a letter, e.g. the Match-up runs, such
 * as "m-k3f9", and the Test runs, such as "t-k3f9": how a file is called, how its text is made and read, and by which name
 * somebody tells somebody else which one they mean. Each is JSON compressed by gzip. This loads nothing of the game, since
 * `vite.config.ts` reads it.
 */

/** What is kept in such a file: a head, by which it is known, and lists of whatever it holds. */
export interface KeptRun {
  readonly head: { readonly id: string };
}

/** A kind of them, by all in which it differs from the others. */
export interface KeptKind<Run extends KeptRun> {
  /** What one of them is called, e.g. "Match-up run", and the command that makes one. */
  readonly what: string;
  readonly madeBy: string;
  /** The folder of the files, within the one that holds whatever is played for the Game designer. */
  readonly folder: string;
  /** With what the name of each file begins. */
  readonly file: string;
  /** With what each name begins by which somebody calls one of them. */
  readonly letter: string;
  /** Changed whenever a Game build could not read what an earlier one wrote. */
  readonly format: number;
  /** The lists that a file holds beside its head. */
  readonly lists: readonly (keyof Run & string)[];
}

const ENDING = '.json.gz';

export const keptFileName = ({ file }: Pick<KeptKind<KeptRun>, 'file'>, id: string): string =>
  `${file}_${id}${ENDING}`;

/** The identifier of what a file with a name holds; null where it is no file of this kind. */
export function idInFileName({ file }: Pick<KeptKind<KeptRun>, 'file'>, name: string): string | null {
  const start = `${file}_`;
  const id = name.startsWith(start) && name.endsWith(ENDING) ? name.slice(start.length, -ENDING.length) : '';
  return /^[\w-]+$/.test(id) ? id : null;
}

/** What the one with an identifier is called, e.g. "m-k3f9", which no launch of the Autopilot simulator is. */
export const keptName = ({ letter }: Pick<KeptKind<KeptRun>, 'letter'>, id: string): string =>
  `${letter}-${id.slice(id.lastIndexOf('-') + 1)}`;

/** Whether an identifier is the one that is named: by its short name, by the letters of it, or by the whole of it. */
export function isKeptNamed(kind: Pick<KeptKind<KeptRun>, 'letter'>, id: string, name: string): boolean {
  const short = name.toLowerCase();
  return id === name || [short, `${kind.letter}-${short}`].includes(keptName(kind, id));
}

export const keptFileText = <Run extends KeptRun>(
  { format }: Pick<KeptKind<Run>, 'format'>,
  run: Run,
): string => JSON.stringify({ format, ...run });

/** What the text of a file holds; null where it is damaged, or where this Game build cannot read it. */
export function keptInText<Run extends KeptRun>(
  kind: Pick<KeptKind<Run>, 'format' | 'lists'>,
  text: string,
): Run | null {
  try {
    const { format, ...run } = JSON.parse(text) as {
      readonly format: unknown;
      readonly head: KeptRun['head'];
    };
    const lists: Readonly<Record<string, unknown>> = run;
    return format === kind.format &&
      typeof run.head.id === 'string' &&
      kind.lists.every((name) => Array.isArray(lists[name]))
      ? (run as unknown as Run)
      : null;
  } catch {
    return null;
  }
}
