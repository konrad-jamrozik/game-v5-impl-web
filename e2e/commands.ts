/** The commands that read and write the folder in which the game and they find what the other has played. */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { FOLDER_VARIABLE } from '../scripts/folder-here.ts';

/** What a command says that reads and writes the folder which the server of the tests gives the game. */
export async function said(command: string, ...options: readonly string[]): Promise<string> {
  const folder = process.env['GAME_V5_E2E_FOLDER'];
  // Its turn is taken for it, so that it does not wait for whatever else the computer plays.
  const env = { ...process.env, [FOLDER_VARIABLE]: folder, GAME_V5_TURN: 'browser tests' };
  const { stdout } = await promisify(execFile)(process.execPath, [`scripts/${command}.ts`, ...options], {
    env,
  });
  return stdout;
}

/** The game at the one name of the computer at which the server gives it the folder. */
export const withFolder = (baseURL: string | undefined): string =>
  baseURL?.replace('127.0.0.1', 'localhost') ?? '';
