/**
 * TREC, Folder: how a command reads and writes whatever the folder of this computer keeps in one file each, e.g. the
 * Match-up runs and the Test runs, and how a command names one: by its short name, e.g. `m-k3f9`, or by its whole
 * identifier. How such a file is called and read is in `src/simulators/kept-files.ts`, and where the folder is in
 * `recordings-folder.ts`.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  idInFileName,
  isKeptNamed,
  keptFileName,
  keptFileText,
  keptInText,
  type KeptKind,
  type KeptRun,
} from '../src/simulators/kept-files.ts';
import { writeWhole } from './folder-here.ts';

/** The text of a file that is compressed by gzip. */
export const textIn = (path: string): string => gunzipSync(readFileSync(path)).toString('utf8');

/** The identifiers of all that the folder holds of a kind, that of the one that was begun last first. */
export function keptIds<Run extends KeptRun>(folder: string, kind: KeptKind<Run>): readonly string[] {
  const own = join(folder, kind.folder);
  return (existsSync(own) ? readdirSync(own) : [])
    .flatMap((name) => idInFileName(kind, name) ?? [])
    .sort((a, b) => b.localeCompare(a));
}

/** The one with an identifier; null where its file is damaged, or of another format. */
export function keptIn<Run extends KeptRun>(folder: string, kind: KeptKind<Run>, id: string): Run | null {
  try {
    return keptInText(kind, textIn(join(folder, kind.folder, keptFileName(kind, id))));
  } catch {
    return null;
  }
}

/** The one with a name, or the one that was begun last without one; it fails with what is wrong. */
export function keptRunNamed<Run extends KeptRun>(folder: string, kind: KeptKind<Run>, name?: string): Run {
  const ids = keptIds(folder, kind);
  const found = name === undefined ? ids.slice(0, 1) : ids.filter((id) => isKeptNamed(kind, id, name));
  const [id] = found;
  if (id === undefined || found.length > 1) {
    throw new Error(
      id === undefined
        ? `${join(folder, kind.folder)} holds no ${kind.what}${name === undefined ? '' : ` named ${name}`}. ${kind.madeBy} makes one.`
        : `${name} may be ${found.join(' or ')}. Name the whole of it.`,
    );
  }
  const run = keptIn(folder, kind, id);
  if (run === null) {
    throw new Error(
      `${keptFileName(kind, id)} is damaged, or another Game build wrote it in a way that is not read here.`,
    );
  }
  return run;
}

export async function keepRun<Run extends KeptRun>(
  folder: string,
  kind: KeptKind<Run>,
  run: Run,
): Promise<void> {
  const own = join(folder, kind.folder);
  await mkdir(own, { recursive: true });
  await writeWhole(join(own, keptFileName(kind, run.head.id)), gzipSync(keptFileText(kind, run)));
}
