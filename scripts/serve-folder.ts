/**
 * TREC, Folder: the local server of the game, i.e. that of `npm run web:dev` or `npm run web:preview`, gives the game the
 * folder of this computer that `folder-here.ts` names, so that the Game designer never has to choose it there. The game
 * asks for it with `src/web/recordings/served-folder.ts`:
 *
 * - `GET /_folder` tells its name as JSON, or `null` where there is none.
 * - `GET /_folder/` and `GET /_folder/<part>/`, e.g. `GET /_folder/variants/`, list the files of the game there, each
 *   with its size in bytes.
 * - `GET`, `PUT`, and `DELETE` with the name of such a file read it, with the status 204 where there is none, write it, or
 *   remove it.
 *
 * Only a page of the same server may ask, and it reaches no file but those that the game itself names.
 */
import { mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { basename, join } from 'node:path';
import { idInFileName } from '../src/simulators/kept-files.ts';
import { RATING_DUEL_RUNS } from '../src/simulators/rating-duels/rating-duel-files.ts';
import { isRecordingFile } from '../src/simulators/recordings/recording-name.ts';
import { RUNS_FOLDER, isRunsFile } from '../src/simulators/runs/run-files.ts';
import { TEST_RUNS } from '../src/simulators/tactics/test-run-files.ts';
import { VARIANTS_FOLDER, isVariantFile } from '../src/simulators/variants/variant-files.ts';
import { writeWhole } from './folder-here.ts';

const ADDRESS = '/_folder';

const isMissing = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === 'ENOENT';

/** Whether a page of this very server asks, by what the browser says of the page, which no page can change. */
const isOwnPage = ({ headers }: IncomingMessage): boolean =>
  /^localhost(:\d+)?$/.test(headers.host ?? '') && headers['sec-fetch-site'] === 'same-origin';

/** The parts of the folder, each with what tells the files of the game in it by their names. */
const PARTS: ReadonlyMap<string, (name: string) => boolean> = new Map([
  ['', isRecordingFile],
  [RUNS_FOLDER, isRunsFile],
  [RATING_DUEL_RUNS.folder, (name) => idInFileName(RATING_DUEL_RUNS, name) !== null],
  [TEST_RUNS.folder, (name) => idInFileName(TEST_RUNS, name) !== null],
  [VARIANTS_FOLDER, isVariantFile],
]);

/** Whether a name in a part of the folder is that of a file of the game. */
const isOwnFile = (part: string, name: string): boolean =>
  /^[\w.-]+$/.test(name) && PARTS.get(part)?.(name) === true;

async function sizesIn(folder: string, part: string): Promise<Record<string, number>> {
  const names = await readdir(join(folder, part)).catch((error: unknown) => {
    if (isMissing(error)) {
      return [];
    }
    throw error;
  });
  const own = names.filter((name) => isOwnFile(part, name));
  return Object.fromEntries(
    await Promise.all(own.map(async (name) => [name, (await stat(join(folder, part, name))).size] as const)),
  );
}

async function bodyOf(request: IncomingMessage): Promise<Uint8Array> {
  const pieces: Uint8Array[] = [];
  for await (const piece of request) {
    pieces.push(piece as Uint8Array);
  }
  return Buffer.concat(pieces);
}

type Answer = readonly [status: number, body?: string | Uint8Array];

async function answerOf(folder: string | null, request: IncomingMessage, path: string): Promise<Answer> {
  if (!isOwnPage(request)) {
    return [403, 'Only the game that this server serves may ask for the folder, at localhost.'];
  }
  if (path === '') {
    return [200, JSON.stringify(folder === null ? null : { name: basename(folder) })];
  }
  const [name = '', ...parts] = path.slice(1).split('/').reverse();
  const part = parts.reverse().join('/');
  if (folder === null || !PARTS.has(part)) {
    return [404, 'There is no such folder.'];
  }
  if (name === '') {
    return [200, JSON.stringify(await sizesIn(folder, part))];
  }
  if (!isOwnFile(part, name)) {
    return [404, 'The game names no file so.'];
  }
  const file = join(folder, part, name);
  switch (request.method) {
    case 'GET':
      return readFile(file).then(
        (content): Answer => [200, content],
        (error: unknown): Answer => {
          if (isMissing(error)) {
            return [204];
          }
          throw error;
        },
      );
    case 'PUT':
      await mkdir(join(folder, part), { recursive: true });
      await writeWhole(file, await bodyOf(request));
      return [204];
    case 'DELETE':
      await rm(file, { force: true });
      return [204];
    default:
      return [405, 'A file is read, written, or removed.'];
  }
}

/** Answers what the game asks for of `folder`, and leaves everything else to whatever answers next. */
export const folderServer =
  (folder: string | null) =>
  (request: IncomingMessage, response: ServerResponse, next: () => void): void => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    if (pathname !== ADDRESS && !pathname.startsWith(`${ADDRESS}/`)) {
      next();
      return;
    }
    answerOf(folder, request, pathname.slice(ADDRESS.length))
      .catch((error: unknown): Answer => [500, error instanceof Error ? error.message : String(error)])
      .then(([status, body]) => {
        response.writeHead(status, { 'Cache-Control': 'no-store' });
        response.end(body);
      })
      .catch(() => {
        response.destroy();
      });
  };
