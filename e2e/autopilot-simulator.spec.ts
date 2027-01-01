/**
 * Browser tests of ASIM, the Autopilot simulator: the whole way from a Launch to a What-if that somebody else opens by its
 * address, and the folder in which the game and the commands find each other's runs. Only a browser has the Web Workers
 * that play the Campaigns, and the storage and the folder that keep them. The rules of its parts are checked in
 * `tests/web/autopilot-simulator.test.ts`.
 */
import { expect, test, type Page } from '@playwright/test';
import { said, withFolder } from './commands.ts';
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
  await id(page, 'auto-combats-settled').click();
  await id(page, 'auto-seed').fill('browser');
  await id(page, 'auto-launch').click();
  for (const run of ['auto-run-1', 'auto-run-2']) {
    await expect(id(page, run)).toHaveAttribute('data-state', 'ended', { timeout: 60_000 });
  }
  await expect(id(page, 'auto-speed-up')).toContainText('×', { timeout: 30_000 });
  await expect(id(page, 'auto-run-seed')).toHaveText('browser-1');
  // Turn by Turn: what the Autopilot AI did is there without playing anything again.
  await expect(id(page, 'auto-turn-1')).toContainText('Agents');
  await id(page, 'auto-part-combats').click();
  const combats = await id(page, 'auto-combats').innerText();

  // Replay: it plays the same Campaign again, so that there is nothing new to keep.
  await id(page, 'auto-replay').click();
  await expect(id(page, 'auto-replay-line')).toBeVisible();
  await expect(id(page, 'auto-run-1')).toHaveAttribute('data-state', 'ended', { timeout: 60_000 });
  expect(await id(page, 'auto-combats').innerText()).toBe(combats);

  // Watching a Combat: nobody fought those of the run, so there is something to see of the What-if alone.
  await expect(id(page, 'auto-watch-1')).toBeDisabled();

  // What-if
  await id(page, 'auto-what-if-1').click();
  await id(page, 'auto-count').fill('2');
  await id(page, 'auto-what-if').click();
  await expect(id(page, 'auto-results')).toHaveAttribute('data-state', 'over', { timeout: 60_000 });
  await id(page, 'auto-watch-T1').click();
  await id(page, 'combat-simulator-close').click();
  await expect(id(page, 'mission-screen')).toHaveCount(0);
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
  // What was seen of the Combats of the What-if has a file of its own.
  expect(files.map((name) => name.split('_')[0]).toSorted()).toEqual([
    ...['launch', 'run', 'run'],
    ...['seen', 'what-if'],
  ]);
});

test('TREC, ASIM: on the computer that holds the folder, the game shows a run of a command and plays it just so, and a command reads one of the game', async ({
  page,
  baseURL,
}) => {
  await said('autopilot-run', '--why', 'For a browser test', '--turns', '25', '--seed', 'command');
  await page.goto(`${withFolder(baseURL)}/?autopilot-simulator`);
  await expect(id(page, 'auto-launch-why')).toHaveText('For a browser test');
  await expect(id(page, 'auto-run-seed')).toHaveText('command');
  // One seed gives the same Campaign on the screen and by a command.
  await id(page, 'auto-replay').click();
  await expect(id(page, 'auto-replay-line')).toContainText('went exactly the same', { timeout: 60_000 });

  // Recordings: what a command notes of a run stands beside it, also where the browser had the run before.
  const [, name = ''] = /([a-z0-9]{4}-1)\b/.exec(await said('autopilot-read')) ?? [];
  await said('autopilot-note', name, 'Worth a look');
  await page.reload();
  await id(page, 'auto-open-recordings').click();
  await id(page, 'auto-recorded-filter-notes').click();
  await id(page, 'auto-recorded-choices').getByText('With notes').click();
  await page.keyboard.press('Escape');
  await expect(id(page, 'auto-recorded-choices')).toHaveCount(0);
  await expect(id(page, `auto-recorded-${name}`)).toContainText('Worth a look');
  // A column keeps the width that its edge was pulled to.
  const edge = id(page, 'auto-recorded-edge-run');
  await edge.scrollIntoViewIfNeeded();
  const { x, y } = (await edge.boundingBox())!;
  await page.mouse.move(x + 3, y + 5);
  await page.mouse.down();
  await page.mouse.move(x + 103, y + 5);
  await page.mouse.up();
  await expect.poll(async () => Math.round((await edge.boundingBox())!.x - x)).toBe(100);
  await id(page, `auto-recorded-${name}`).click();
  await id(page, 'auto-recorded-load').click();
  await expect(id(page, 'auto-notes')).toHaveText('Worth a look');
  await expect(id(page, 'auto-turn-1')).toContainText('Agents');
  await id(page, 'auto-another-seed').click();
  await expect(id(page, 'auto-run-1')).toHaveAttribute('data-state', 'stopped', { timeout: 60_000 });
  await expect(id(page, 'auto-run-seed')).not.toHaveText('command');

  await id(page, 'auto-runs-count').fill('1');
  await id(page, 'auto-combats-settled').click();
  await id(page, 'auto-seed').fill('game');
  await id(page, 'auto-launch').click();
  await expect(id(page, 'auto-run-1')).toHaveAttribute('data-state', 'ended', { timeout: 60_000 });
  await expect.poll(() => said('autopilot-read'), { timeout: 30_000 }).toContain('seed game');
});
