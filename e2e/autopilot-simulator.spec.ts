/**
 * Browser test of ASIM, the Autopilot simulator, the whole way from a Launch to a What-if that somebody else opens by its
 * address. Only a browser has the Web Workers that play the Campaigns, and the storage and the folder that keep them. The
 * rules of its parts are checked in `tests/web/autopilot-simulator.test.ts`.
 */
import { expect, test, type Page } from '@playwright/test';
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
  await id(page, 'auto-runs-at-once').fill('2');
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
  expect(files.map((name) => name.split('_')[0]).toSorted()).toEqual(['launch', 'run', 'run', 'what-if']);
});
