/**
 * Browser tests of VALUES, the Values screen: that a value is changed where it is read, that what follows from it changes
 * with it, and that it stands beside every tab until it is taken back; that the Test team fights at every kind of Mission
 * site; that the Campaign estimator follows the values and what is assumed; and that the Match-ups which a command has
 * fought show. How what follows is worked out, and where the Test team fights again, is tested in
 * `tests/web/values-screen.test.ts`, the estimate in `tests/web/campaign-estimate.test.ts`, what the Match-ups tell in
 * `tests/web/match-ups.test.ts`, and that a Variant holds for every simulator in `e2e/variants.spec.ts`.
 */
import { expect, test, type Page } from '@playwright/test';
import { said, withFolder } from './commands.ts';
import { DESIGNER_WINDOW } from './windows.ts';

test.use({ viewport: DESIGNER_WINDOW });

const id = (page: Page, testId: string) => page.getByTestId(testId);

/** Changes a value where a tab has it. */
async function enter(page: Page, value: string, text: string): Promise<void> {
  const field = id(page, 'values-tab').getByTestId(`value-${value}`);
  await field.fill(text);
  await field.press('Enter');
}

test('VALUES, Layout: a value is changed where it is read, shows what follows from it, and is taken back beside any tab', async ({
  page,
}) => {
  await page.goto('/?values');
  const changed = id(page, 'values-changed');
  await id(page, 'values-tab-money').click();
  const price = 'economy_parameters.hire_cost';
  const field = id(page, 'values-tab').getByTestId(`value-${price}`);
  const follows = () => id(page, 'values-money').textContent();
  const own = await field.inputValue();
  const before = await follows();
  await enter(page, price, String(2 * Number(own)));
  await expect.poll(follows).not.toBe(before);

  // One part of a list is changed, and the list keeps the others.
  await id(page, 'values-tab-factions').click();
  await enter(page, 'faction_operation_levels.operation_level_2.on_win.funding', '77');
  await expect(changed.getByTestId('value-faction_operation_levels.operation_level_2.on_win')).toHaveValue(
    /"money":\d+.*"funding":77/,
  );

  // A Lead that each Faction has takes one number for all of them, or one for each.
  await id(page, 'values-tab-leads').click();
  const ofNext = changed.getByTestId('value-leads.locate_exalt_member.required_progress');
  await enter(page, 'leads.locate_red_dawn_member.required_progress', '71');
  await expect(ofNext).toHaveValue('71');
  await enter(page, 'leads.locate_red_dawn_member.required_progress', '71, 72, 73');
  await expect(ofNext).toHaveValue('72');

  await changed.getByTestId(`value-reset-${price}`).click();
  await id(page, 'values-tab-money').click();
  await expect(field).toHaveValue(own);
  await expect.poll(follows).toBe(before);
});

test('VALUES, What follows from the values: a slider moves the drawings while it is used, and its value becomes part of the Variant', async ({
  page,
}) => {
  await page.goto('/?values');
  const changed = id(page, 'values-changed');

  // The one looked at stands 23 Tiles off, past the Noticing distance of 20 Tiles at equal Stealth and Perception.
  await id(page, 'values-tab-stealth').click();
  const chance = id(page, 'stealth-chance');
  await expect(chance).toHaveText('0%');
  const distance = 'tactical_detection_parameters.standard_noticing_distance';
  const slider = id(page, `slider-${distance}`);
  for (let step = 0; step < 5; step += 1) {
    await slider.press('ArrowRight');
  }
  await expect(chance).toHaveText('100%');
  await expect(changed.getByTestId(`value-${distance}`)).toHaveValue('25');
  await id(page, 'stealth-stealth').fill('8');
  await expect(chance).toHaveText('0%');

  // What a level costs follows the growth of the cost.
  await id(page, 'values-tab-attributePoints').click();
  const last = id(page, 'apts-level-13');
  const before = await last.innerText();
  await id(page, 'slider-attribute_parameters.level_cost_growth').press('ArrowLeft');
  await expect.poll(() => last.innerText()).not.toBe(before);
  await expect(changed.getByTestId('value-attribute_parameters.level_cost_growth')).toHaveValue('1.45');
});

test('VALUES, The Test team: has odds at every kind of Mission site but where a changed value has it fight otherwise, and fights Tactical combats on request', async ({
  page,
}) => {
  await page.goto('/?values');
  const odds = page.locator('[data-testid^="made-mission_site_archetypes."][data-testid$=".odds"]');
  await expect(odds).not.toHaveCount(0);
  await expect(odds.filter({ hasText: '%' })).toHaveCount(await odds.count());

  const cell = id(page, 'made-mission_site_archetypes.apprehend_member.odds');
  const before = await cell.innerText();
  await enter(page, 'enemy_archetypes.initiate.level', '12');
  await expect(cell).toHaveText('–');
  await id(page, 'values-reset-all').click();
  await expect(cell).toHaveText(before);

  await id(page, 'values-tactical-combats').fill('1');
  await id(page, 'values-tactical-combats').press('Enter');
  await id(page, 'values-fight-apprehend_member').click();
  await expect(id(page, 'made-mission_site_archetypes.apprehend_member.tactical-wins')).toHaveText(/%/, {
    timeout: 60_000,
  });
});

test('ESTIM: the Campaign that is estimated follows a changed value, beside that of the game, and what is assumed of the Player', async ({
  page,
}) => {
  await page.goto('/?values');
  await id(page, 'values-tab-campaign').click();
  const table = id(page, 'values-campaign-turns-table');
  const own = await table.innerText();
  const ofGame = id(page, 'values-campaign-charts').getByText('In the game as it is').first();
  await expect(ofGame).toBeHidden();

  await enter(page, 'economy_parameters.hire_cost', '500');
  await expect(table).not.toHaveText(own, { useInnerText: true });
  await expect(ofGame).toBeVisible();
  await id(page, 'values-reset-all').click();
  await expect(table).toHaveText(own, { useInnerText: true });

  // What is assumed is kept, also for the next time that the screen is opened.
  const won = id(page, 'values-campaign-won');
  await won.fill('60');
  await won.press('Enter');
  await expect(table).not.toHaveText(own, { useInnerText: true });
  await page.reload();
  await expect(won).toHaveValue('60');
});

test('VALUES, How well the winner is foretold: the Match-ups that a command has fought are judged by a changed Combat rating at once, and no longer count once their Combats would go otherwise', async ({
  page,
  baseURL,
}) => {
  await said(
    'match-ups',
    ...['--why', 'For a browser test', '--sites', 'foil_business_extortion'],
    ...['--change', 'explosives', '--fights', '1'],
  );
  await page.goto(`${withFolder(baseURL)}/?values`);
  const tab = (name: string) => id(page, `values-tab-${name}`).click();
  const foretold = id(page, 'match-ups-share');
  await tab('rating');
  // The command may count as another Game build, and then its Combats are fought again first.
  await expect(foretold).toBeVisible({ timeout: 60_000 });
  const before = await foretold.innerText();
  // Every Agent has this Weapon at the first moment.
  await enter(page, 'weapons.combat_pistol.combat_rating', '300');
  await expect.poll(() => foretold.innerText()).not.toBe(before);
  await expect(id(page, 'match-ups-gone')).toHaveCount(0);

  await tab('combat');
  await enter(page, 'weapons.combat_pistol.base_weapon_damage', '1');
  await tab('matchUps');
  await expect(id(page, 'match-ups-gone')).toBeVisible();
  await expect(foretold).toHaveCount(0);
  await id(page, 'values-reset-all').click();
  await expect.poll(() => foretold.innerText()).toBe(before);
});
