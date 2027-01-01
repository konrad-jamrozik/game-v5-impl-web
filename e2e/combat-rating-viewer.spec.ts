/**
 * Browser tests of CRVIEW, the Combat rating viewer, and of VALUES, Whether the formula is right: that a Rating duel run which
 * a command has fought shows from the whole of it down to a single fight, which is watched; that an address leads to the same;
 * and that a changed value is judged by the same fights at once, or has them no longer count. What is counted, and how the
 * fights are put into groups, is tested in `tests/web/combat-rating-viewer.test.ts`.
 */
import { expect, test, type Page } from '@playwright/test';
import { said, withFolder } from './commands.ts';
import { DESIGNER_WINDOW } from './windows.ts';

test.use({ viewport: DESIGNER_WINDOW });

const id = (page: Page, testId: string) => page.getByTestId(testId);

/** Has a few Rating duels fought and gives the name of their run. */
async function fought(...options: readonly string[]): Promise<string> {
  const told = await said('rating-duels', '--why', 'For a browser test', '--judge', ...options);
  return /^(r-\w+): on /m.exec(told)?.[1] ?? '';
}

// Both tests look at the same two runs, which are fought once. No other test makes one, so the second is the newest.
test.describe.configure({ mode: 'serial' });
let [ofCombatants, ofExplosives] = ['', ''];
test.beforeAll(async () => {
  ofCombatants = await fought('combatants', '--pairs', '2');
  // So many are one fight of each two who meet.
  ofExplosives = await fought('explosives', '--most', '60');
});

test('CRVIEW: a run that a command has fought shows from the whole of it down to a fight, which is watched, and an address leads there', async ({
  page,
  baseURL,
}) => {
  await page.goto(`${withFolder(baseURL)}/?combat-rating-viewer`);
  await expect(id(page, `crv-run-${ofExplosives}`)).toHaveClass(/auto-row-selected/);
  await expect(id(page, 'crv-targets')).toBeVisible();
  await expect(id(page, 'crv-pair-name')).toHaveCount(0);

  // Two Items against each other: the table of the chart leads to their Rating pair.
  await id(page, 'crv-tab-explosives').click();
  await id(page, 'crv-against-table-frag_grenade-stun_grenade').click();
  const name = id(page, 'crv-pair-name');
  await expect(name).toHaveText(new RegExp(`^${ofExplosives}/\\d+$`));

  // Two Combatants: a usual question puts all fights into groups, which open down to a Rating pair.
  await id(page, `crv-run-${ofCombatants}`).click();
  await id(page, 'crv-tab-combatants').click();
  await page.getByRole('button', { name: 'Does the side matter?' }).click();
  const groups = id(page, 'crv-table').locator('tbody tr.auto-row');
  await expect(groups).toHaveCount(2);
  await expect(id(page, 'crv-shown')).toHaveText(/^120 fights$/);
  await groups.first().click();
  await expect(groups).toHaveCount(4);
  await groups.nth(1).click();
  const pair = groups.filter({ hasText: `${ofCombatants}/` }).first();
  await pair.click();
  const chosen = (await name.innerText()).trim();
  await expect(pair).toContainText(chosen);

  // One of its fights is fought again, and closing it leads back.
  await page.locator('.crv-square').first().click();
  const close = id(page, 'combat-simulator-close');
  await expect(close).toBeVisible({ timeout: 30_000 });
  await close.click();
  await expect(name).toHaveText(chosen);

  // The name of that fight in an address shows it at once.
  await page.goto(`${withFolder(baseURL)}/?values`);
  await page.goto(`${withFolder(baseURL)}/?combat-rating-viewer#duels=${chosen}/1`);
  await expect(close).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(`${chosen}/1`)).toBeVisible();
});

test('VALUES, Whether the formula is right: a changed Combat rating is judged by the same Rating duels at once, and these no longer count once they would go otherwise', async ({
  page,
  baseURL,
}) => {
  await page.goto(`${withFolder(baseURL)}/?values`);
  const tab = (name: string) => id(page, `values-tab-${name}`).click();
  const enter = async (value: string, text: string) => {
    const field = id(page, 'values-tab').getByTestId(`value-${value}`);
    await field.fill(text);
    await field.press('Enter');
  };
  const target = id(page, 'crv-target-explosives-rated-wrong');
  const gone = id(page, 'values-duels-gone');
  await tab('rating');
  await expect(target).toBeVisible();
  const before = await target.innerText();
  // Where all are rated the same, none of them is rated higher than it should be.
  for (const field of await id(page, 'values-tab').locator('[data-testid^="value-explosives."]').all()) {
    await field.fill('100');
    await field.press('Enter');
  }
  await expect(target).toContainText('Not judged');
  await expect(gone).toHaveCount(0);

  await id(page, 'values-reset-all').click();
  await expect.poll(() => target.innerText()).toBe(before);
  await tab('combat');
  await enter('weapons.rifle.base_weapon_damage', '1');
  await tab('rating');
  await expect(gone).toBeVisible();

  // The viewer that is opened here judges by the same Variant, and leads back here.
  await id(page, 'values-open-rating-viewer').click();
  await expect(id(page, 'crv-gone')).toBeVisible();
  await id(page, 'crv-close').click();
  await expect(gone).toBeVisible();
});
