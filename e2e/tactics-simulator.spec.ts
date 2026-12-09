/**
 * Browser tests of TSIM, the Tactics simulator. The browser of the tests offers no WebGL 2, so the Map view shows its
 * message, and the rest of the screen works.
 */
import { expect, test, type Page } from '@playwright/test';

const id = (page: Page, testId: string) => page.getByTestId(testId);

test('TSIM: a Drill is placed and fought, and the Tactician, Decisions, and AI values tabs read it', async ({
  page,
}) => {
  await page.goto('/?tactics-simulator');
  await expect(id(page, 'tactics-simulator')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Tactics simulator' })).toBeVisible();
  // Layout: a Drill brings its Combat map, so neither the Combat map select nor the Map editor is shown.
  await expect(id(page, 'sim2-map')).toHaveCount(0);
  await expect(id(page, 'sim2-edit-map')).toHaveCount(0);
  await expect(id(page, 'tsim-drill').locator('option')).toHaveCount(9);
  await id(page, 'tsim-drill').selectOption('flank');
  await expect(id(page, 'tsim-drill-enemies')).toContainText('Hold position');

  // AI values: a field takes only a value the property permits; one that differs is counted.
  await id(page, 'tsim-tab-aiValues').click();
  await id(page, 'tsim-ai-field-rethink_time').fill('soon');
  await id(page, 'tsim-ai-field-rethink_time').press('Enter');
  await expect(id(page, 'tsim-ai-count')).toHaveText('The AI values are those of the Game build.');
  await id(page, 'tsim-ai-field-rethink_time').fill('300');
  await id(page, 'tsim-ai-field-rethink_time').press('Enter');
  await expect(id(page, 'tsim-ai-count')).toHaveText('1 AI value differs from the Game build.');
  await id(page, 'tsim-ai-reset-all').click();
  await expect(id(page, 'tsim-ai-count')).toHaveText('The AI values are those of the Game build.');

  await id(page, 'tsim-tab-drill').click();
  await id(page, 'combat-place').click();
  await expect(id(page, 'combat-placement')).toBeVisible();
  await id(page, 'combat-begin').click();
  await expect(id(page, 'tsim-tab-fight')).toBeVisible();
  for (let unit = 1; unit <= 4; unit += 1) {
    await id(page, 'combat-step').click();
    await expect(id(page, 'combat-time')).toContainText(`${unit} TU`);
  }

  // Decisions: every decision of the Decision trace is listed, and pressing one shows why it settled where it did.
  await id(page, 'tsim-tab-decisions').click();
  await id(page, 'tsim-decisions-of').selectOption('all');
  await expect(id(page, 'tsim-decision').first()).toBeVisible();
  await id(page, 'tsim-decision').first().click();
  await expect(id(page, 'tsim-decision-reason')).toHaveText(/^(Takes|Keeps) \(/);
  await expect(id(page, 'tsim-thinking')).toContainText('Decided at');

  // Tactician: a block for each side, whose Fire teams rows select their Combatants.
  await id(page, 'tsim-tab-tactician').click();
  await expect(id(page, 'tsim-bounding-agents')).toContainText('Not yet');
  await expect(id(page, 'tsim-pathfinder-agents')).not.toHaveText('');
  await id(page, 'tsim-team-agents-1').click();
  await id(page, 'tsim-tab-fight').click();
  await expect(id(page, 'combat-selected-more')).toBeVisible();

  // Restart combat: the same Tactical combat again, at the time 0.
  await id(page, 'combat-restart').click();
  await expect(id(page, 'combat-time')).toContainText('0 TU');
});
