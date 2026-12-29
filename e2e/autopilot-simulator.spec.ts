/**
 * Browser tests of ASIM, the Autopilot simulator: the whole way from a Launch to a What-if that somebody else opens by its
 * address, and the folder in which the game and the commands find each other's runs. Only a browser has the Web Workers
 * that play the Campaigns, and the storage and the folder that keep them. The rules of its parts are checked in
 * `tests/web/autopilot-simulator.test.ts`.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { expect, test, type Page } from '@playwright/test';
import { FOLDER_VARIABLE } from '../scripts/folder-here.ts';
import { DESIGNER_WINDOW } from './windows.ts';

test.use({ viewport: DESIGNER_WINDOW });

const id = (page: Page, testId: string) => page.getByTestId(testId);

/** What the page uses of a folder of the browser's own; the types of TypeScript lack how its names are read. */
interface OwnFolder {
  getDirectoryHandle(name: string, options?: { readonly create: true }): Promise<OwnFolder>;
  keys(): AsyncIterable<string>;
}

test('ASIM: whole Campaigns are played, a Replay goes as its run did, and a What-if persisted to disk opens by its address', async ({
  page,
}) => {
  // A folder of the browser's own stands in for the one that the Game designer chooses.
  await page.context().addInitScript(() => {
    (globalThis as { showDirectoryPicker?: unknown }).showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle('chosen', { create: true });
  });
  await page.goto('/?autopilot-simulator');
  await id(page, 'auto-runs-count').fill('2');
  await id(page, 'auto-combats-quick').click();
  await id(page, 'auto-seed').fill('browser');
  await id(page, 'auto-launch').click();
  for (const run of ['auto-run-1', 'auto-run-2']) {
    await expect(id(page, run)).toHaveAttribute('data-state', 'ended', { timeout: 60_000 });
  }
  await expect(id(page, 'auto-speed-up')).toContainText('×', { timeout: 30_000 });
  await expect(id(page, 'auto-run-seed')).toHaveText('browser-1');
  const combats = await id(page, 'auto-combats').innerText();

  // Replay: it plays the same Campaign again, so that there is nothing new to keep.
  await id(page, 'auto-replay').click();
  await expect(id(page, 'auto-replay-line')).toBeVisible();
  await expect(id(page, 'auto-run-1')).toHaveAttribute('data-state', 'ended', { timeout: 60_000 });
  expect(await id(page, 'auto-combats').innerText()).toBe(combats);

  // Watching a Combat
  await id(page, 'auto-watch-1').click();
  await id(page, 'sim-replay-close').click();

  // What-if
  await id(page, 'auto-what-if-1').click();
  await id(page, 'auto-count-tactical').fill('2');
  await id(page, 'auto-count-quick').fill('3');
  await id(page, 'auto-what-if').click();
  await expect(id(page, 'auto-results')).toHaveAttribute('data-state', 'over', { timeout: 60_000 });
  await id(page, 'auto-persist').click();
  await expect(id(page, 'auto-on-disk')).toBeVisible();
  const fought = await id(page, 'auto-what-if-combats').innerText();
  const address = await id(page, 'auto-reference-address').innerText();

  // Keeping: another tab, which knows nothing of this one, finds all of it, and so does whoever reads the folder.
  const other = await page.context().newPage();
  await other.goto(address);
  await expect(id(other, 'auto-results')).toHaveAttribute('data-state', 'over');
  expect(await id(other, 'auto-what-if-combats').innerText()).toBe(fought);
  await expect(id(other, 'auto-launches').locator('[data-testid^="auto-launch-"]')).toHaveCount(1);
  const files = await other.evaluate(async () => {
    const own = (await navigator.storage.getDirectory()) as unknown as OwnFolder;
    const folder = await (await own.getDirectoryHandle('chosen')).getDirectoryHandle('autopilot_runs');
    const names: string[] = [];
    for await (const name of folder.keys()) {
      names.push(name);
    }
    return names;
  });
  // What was seen of the Combats of the two runs and of the What-if has a file of its own each.
  expect(files.map((name) => name.split('_')[0]).toSorted()).toEqual([
    ...['launch', 'run', 'run'],
    ...['seen', 'seen', 'seen', 'what-if'],
  ]);
});

/** What a command says that reads and writes the folder which the server of the tests gives the game. */
async function said(command: string, ...options: readonly string[]): Promise<string> {
  const folder = process.env['GAME_V5_E2E_FOLDER'];
  // Its turn is taken for it, so that it does not wait for whatever else the computer plays.
  const env = { ...process.env, [FOLDER_VARIABLE]: folder, GAME_V5_TURN: 'browser tests' };
  const { stdout } = await promisify(execFile)(process.execPath, [`scripts/${command}.ts`, ...options], {
    env,
  });
  return stdout;
}

test('TREC, ASIM: on the computer that holds the folder, the game shows a run of a command and plays it just so, and a command reads one of the game', async ({
  page,
  baseURL,
}) => {
  await said('autopilot-run', '--why', 'For a browser test', '--turns', '25', '--seed', 'command');
  // The server gives the folder to the game only at this name of the computer.
  await page.goto(`${baseURL?.replace('127.0.0.1', 'localhost') ?? ''}/?autopilot-simulator`);
  await expect(id(page, 'auto-launch-why')).toHaveText('For a browser test');
  await expect(id(page, 'auto-run-seed')).toHaveText('command');
  await id(page, 'auto-watch-1').click();
  await id(page, 'sim-replay-close').click();
  // One seed gives the same Campaign on the screen and by a command.
  await id(page, 'auto-replay').click();
  await expect(id(page, 'auto-replay-line')).toContainText('went exactly the same', { timeout: 60_000 });

  await id(page, 'auto-runs-count').fill('1');
  await id(page, 'auto-combats-quick').click();
  await id(page, 'auto-seed').fill('game');
  await id(page, 'auto-launch').click();
  await expect(id(page, 'auto-run-1')).toHaveAttribute('data-state', 'ended', { timeout: 60_000 });
  await expect.poll(() => said('autopilot-read'), { timeout: 30_000 }).toContain('seed game');
});
