/**
 * TREC, Folder: where the folder of this computer is that holds whatever is played for the Game designer, and how a file is
 * written into it. The commands and the local server use this. It loads nothing of the game, since `vite.config.ts` does.
 */
import { existsSync } from 'node:fs';
import { rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

/** The environment variable that names the folder; where it is empty there is none. */
export const FOLDER_VARIABLE = 'GAME_V5_RECORDINGS';

/** The folder in the Game designer's OneDrive, beside the Benchmark records. */
const DEFAULT = join(homedir(), 'OneDrive', 'personal', 'projects', 'ufo_game', 'tactical_recordings');

/**
 * The folder: the one that is named, else that of the environment variable, else that of the Game designer; null where it
 * is not there.
 */
export function folderHere(named = process.env[FOLDER_VARIABLE] ?? DEFAULT): string | null {
  const folder = named === '' ? null : resolve(named);
  return folder !== null && existsSync(folder) ? folder : null;
}

/** So often a file is tried to be put in its place, while OneDrive or somebody else holds the one that is there. */
const TRIES = 8;

/** Writes a file whole: it gets its name only once all of it is there, so that nobody ever reads a part of it. */
export async function writeWhole(path: string, content: string | Uint8Array): Promise<void> {
  const draft = `${path}.${process.pid}.part`;
  await writeFile(draft, content);
  for (let tries = 1; ; tries += 1) {
    try {
      await rename(draft, path);
      return;
    } catch (error) {
      if (tries === TRIES) {
        await rm(draft, { force: true });
        throw error;
      }
      await wait(50 * tries);
    }
  }
}
