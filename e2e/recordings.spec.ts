/**
 * Browser test of TREC, Tactical recordings, the whole way from the F9 key to another browser. The browser of the tests
 * offers no WebGL 2, so the Map view shows its message, and the rest of the screen works.
 */
import { expect, test, type Page } from '@playwright/test';
import { selectCombatMap } from './combat-map.ts';
import { DESIGNER_WINDOW } from './windows.ts';

test.use({ viewport: DESIGNER_WINDOW });

const id = (page: Page, testId: string) => page.getByTestId(testId);

/** The time that a screen shows, in Time Units, e.g. 62.3 of "62.3 / 149.3 TU". */
const timeShown = async (page: Page): Promise<number> =>
  Number.parseFloat((await page.locator('.sim2-time').textContent()) ?? '');

/** What the Combat panel tells of everybody: their health, what they do, their Stance, and their Job. */
const everybody = (page: Page): Promise<string[]> =>
  page.locator('[data-testid^="combat-row-"]').allTextContents();

test('TREC: a Flag set with F9 while the fight goes on, and its link, lead back to the same moment of the same fight', async ({
  page,
  browser,
}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/?combat-simulator');
  await selectCombatMap(page, 'Compound');
  await id(page, 'combat-place').click();
  await id(page, 'combat-begin').click();
  await id(page, 'combat-row-agents-2').click();
  await id(page, 'combat-speed').selectOption('8');
  await id(page, 'combat-play').click();
  await expect.poll(() => timeShown(page)).toBeGreaterThan(60);
  await page.keyboard.press('F9');
  const then = await timeShown(page);
  await expect.poll(() => timeShown(page)).toBeGreaterThan(then + 5);
  await id(page, 'combat-play').click();
  const stopped = await timeShown(page);
  await id(page, 'flag-note').fill('Why do they wait?');
  await id(page, 'flag-note').press('Enter');

  // The Flag goes back to its moment, and the link of what shows is that of the moment.
  await id(page, 'combat-row-enemies-1').click();
  await id(page, 'flag-time').click();
  await expect.poll(() => timeShown(page)).toBeLessThan(stopped);
  const flagged = await timeShown(page);
  expect(flagged).toBeGreaterThan(60);
  await expect(id(page, 'combat-row-agents-2')).toHaveAttribute('aria-pressed', 'true');
  const there = await everybody(page);
  await id(page, 'fight-copy-link').click();
  const link = await page.evaluate(() => navigator.clipboard.readText());

  const other = await browser.newContext({ viewport: DESIGNER_WINDOW });
  const elsewhere = await other.newPage();
  await elsewhere.goto(link);
  await expect(id(elsewhere, 'recorded-slider')).toBeEnabled({ timeout: 60_000 });
  expect(await timeShown(elsewhere)).toBe(flagged);
  expect(await everybody(elsewhere)).toEqual(there);
  await expect(id(elsewhere, 'flag-note')).toHaveValue('Why do they wait?');
  await expect(id(elsewhere, 'combat-row-agents-2')).toHaveAttribute('aria-pressed', 'true');

  // From there the moment is one more Drill, with whoever is near it.
  await id(elsewhere, 'recorded-drill').click();
  await expect(id(elsewhere, 'combat-placement')).toBeVisible();
  await id(elsewhere, 'combat-begin').click();
  await id(elsewhere, 'combat-replay-step-on-1').click();
  await expect.poll(() => timeShown(elsewhere)).toBe(1);
  await other.close();
});
