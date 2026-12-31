/**
 * Browser tests of TSIM, the Tactics simulator. The browser of the tests offers no WebGL 2, so the Map view shows its
 * message, and the rest of the screen works.
 */
import { expect, test, type Page } from '@playwright/test';
import { DESIGNER_WINDOW } from './windows.ts';

test.use({ viewport: DESIGNER_WINDOW });

const id = (page: Page, testId: string) => page.getByTestId(testId);

test('TSIM: a Drill is placed and fought, and the Tactician, Values, and Combatant archetypes tabs read it', async ({
  page,
}) => {
  await page.goto('/?tactics-simulator');
  await expect(id(page, 'tactics-simulator')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Tactics simulator' })).toBeVisible();
  // Layout: a Drill brings its Combat map, so neither the Combat map select nor the Map editor is shown.
  await expect(id(page, 'sim2-map')).toHaveCount(0);
  await expect(id(page, 'sim2-edit-map')).toHaveCount(0);
  // The Drills, and after them the Tactical AI tests by their Test tiers, each with what must come of it.
  await expect(id(page, 'tsim-drill').locator('optgroup')).toHaveCount(6);
  await id(page, 'tsim-drill').selectOption('one_room');
  await expect(id(page, 'tsim-expected')).toContainText(
    'Every Enemy is out of the fight within 14 Combat rounds',
  );
  // Setup: the Plain view checkbox opens at what the Drill says, and the line of a Combatant names its Combatant
  // archetype.
  await id(page, 'tsim-drill').selectOption('nerve');
  await expect(id(page, 'combat-plain-view')).not.toBeChecked();
  await expect(id(page, 'tsim-drill-enemies')).toContainText('Cult leader');
  // Combatant archetypes: each Combatant of a Drill has the values of the tab, e.g. the Health of the level in it.
  await id(page, 'tsim-tab-archetypes').click();
  await id(page, 'value-enemy_archetypes.cult_leader.level').fill('7.7');
  await id(page, 'value-enemy_archetypes.cult_leader.level').press('Enter');
  await id(page, 'tsim-tab-drill').click();
  await expect(id(page, 'tsim-drill-enemies')).toContainText('77 / 77');
  await id(page, 'tsim-drill').selectOption('flank');
  await expect(id(page, 'tsim-drill-enemies')).toContainText('Hold position');
  await expect(id(page, 'combat-plain-view')).toBeChecked();

  // Values: a value that the game cannot have changes nothing, and each one that is changed is counted, whichever GDR is
  // shown, but not those of another tab.
  await id(page, 'tsim-tab-values').click();
  const rethink = id(page, 'value-tactical_ai_parameters.rethink_time');
  await rethink.fill('soon');
  await rethink.press('Enter');
  await expect(id(page, 'values-refusal')).toContainText('rethink_time');
  await expect(id(page, 'values-count')).toHaveText('Every value is as in the game.');
  await rethink.fill('300');
  await rethink.press('Enter');
  await expect(id(page, 'values-refusal')).toHaveCount(0);
  await id(page, 'tsim-values-of').selectOption('tactical_strain_parameters');
  await id(page, 'value-tactical_strain_parameters.ducking_threshold').fill('9');
  await id(page, 'value-tactical_strain_parameters.ducking_threshold').press('Enter');
  await expect(id(page, 'values-count')).toHaveText('2 values are changed.');
  await id(page, 'values-reset-all').click();
  await expect(id(page, 'values-count')).toHaveText('Every value is as in the game.');

  await id(page, 'tsim-tab-drill').click();
  await id(page, 'combat-place').click();
  await expect(id(page, 'combat-placement')).toBeVisible();
  await id(page, 'combat-begin').click();
  await expect(id(page, 'tsim-tab-fight')).toBeVisible();
  for (let unit = 1; unit <= 20; unit += 1) {
    await id(page, 'combat-replay-step-on-1').click();
    await expect(id(page, 'combat-time')).toContainText(`${unit} TU`);
  }

  // Tactician: a block for each side with the Plan of each Fire team, whose Fire teams rows select their Combatants.
  await id(page, 'tsim-tab-tactician').click();
  await expect(id(page, 'tsim-search-agents')).toHaveText('None');
  await expect(id(page, 'tsim-plans-agents')).toContainText('Fire team 1: ');
  await expect(id(page, 'tsim-plans-enemies')).toContainText('Fire team 1: ');
  await id(page, 'tsim-team-agents-1').click();
  await id(page, 'tsim-tab-fight').click();
  await expect(id(page, 'combat-selected-more')).toBeVisible();

  // Restart combat: the same Tactical combat again, at the time 0.
  await id(page, 'combat-restart').click();
  await expect(id(page, 'combat-time')).toContainText('0 TU');
});
