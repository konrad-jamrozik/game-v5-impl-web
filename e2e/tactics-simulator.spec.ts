/**
 * Browser tests of TSIM, the Tactics simulator. The browser of the tests offers no WebGL 2, so the Map view shows its
 * message, and the rest of the screen works.
 */
import { expect, test, type Page } from '@playwright/test';

const id = (page: Page, testId: string) => page.getByTestId(testId);

test('TSIM: a Drill is placed and fought, and the Tactician, Decisions, Values, and Combatant archetypes tabs read it', async ({
  page,
}) => {
  await page.goto('/?tactics-simulator');
  await expect(id(page, 'tactics-simulator')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Tactics simulator' })).toBeVisible();
  // Layout: a Drill brings its Combat map, so neither the Combat map select nor the Map editor is shown.
  await expect(id(page, 'sim2-map')).toHaveCount(0);
  await expect(id(page, 'sim2-edit-map')).toHaveCount(0);
  await expect(id(page, 'tsim-drill').locator('option')).toHaveCount(14);
  // Setup: the Plain view checkbox opens at what the Drill says, and the line of a Combatant names its Combatant
  // archetype.
  await id(page, 'tsim-drill').selectOption('nerve');
  await expect(id(page, 'combat-plain-view')).not.toBeChecked();
  await expect(id(page, 'tsim-drill-agents')).toContainText('Recruit');
  // Combatant archetypes: each Combatant of a Drill has the values of the tab.
  await id(page, 'tsim-tab-archetypes').click();
  await id(page, 'archetype-recruit_archetype-health').fill('77');
  await id(page, 'archetype-recruit_archetype-health').press('Enter');
  await id(page, 'tsim-tab-drill').click();
  await expect(id(page, 'tsim-drill-agents')).toContainText('77 / 77');
  await id(page, 'tsim-drill').selectOption('flank');
  await expect(id(page, 'tsim-drill-enemies')).toContainText('Hold position');
  await expect(id(page, 'combat-plain-view')).toBeChecked();

  // Values: a field takes only a value the property permits; one that differs is counted, whichever GDR is shown.
  await id(page, 'tsim-tab-values').click();
  await id(page, 'tsim-value-field-rethink_time').fill('soon');
  await id(page, 'tsim-value-field-rethink_time').press('Enter');
  await expect(id(page, 'tsim-values-count')).toHaveText('The Tactics values are those of the Game build.');
  await id(page, 'tsim-value-field-rethink_time').fill('300');
  await id(page, 'tsim-value-field-rethink_time').press('Enter');
  await id(page, 'tsim-values-of').selectOption('strain');
  await id(page, 'tsim-value-field-ducking_start').fill('60');
  await id(page, 'tsim-value-field-ducking_start').press('Enter');
  await expect(id(page, 'tsim-values-count')).toHaveText('2 Tactics values differ from the Game build.');
  await id(page, 'tsim-values-reset-all').click();
  await expect(id(page, 'tsim-values-count')).toHaveText('The Tactics values are those of the Game build.');

  // Drills: the Agents have Tile scores here, and the Enemies Plans, as each side has them unless another is chosen.
  await id(page, 'tsim-tab-drill').click();
  await id(page, 'combat-ai-version-agents').selectOption('tileScores');
  await id(page, 'combat-place').click();
  await expect(id(page, 'combat-placement')).toBeVisible();
  await id(page, 'combat-begin').click();
  await expect(id(page, 'tsim-tab-fight')).toBeVisible();
  for (let unit = 1; unit <= 20; unit += 1) {
    await id(page, 'combat-replay-step-on-1').click();
    await expect(id(page, 'combat-time')).toContainText(`${unit} TU`);
  }

  // Decisions: every decision of the Decision trace is listed, and pressing one shows why it settled where it did.
  await id(page, 'tsim-tab-decisions').click();
  await id(page, 'tsim-decisions-of').selectOption('all');
  await expect(id(page, 'tsim-decision').first()).toBeVisible();
  await id(page, 'tsim-decision').first().click();
  await expect(id(page, 'tsim-decision-reason')).toHaveText(/^(Takes|Keeps) \(/);
  await expect(id(page, 'tsim-thinking')).toContainText('Decided at');

  // Tactician: a block for each side, whose Fire teams rows select their Combatants. The Drill is of a side both of
  // whose Fire teams have the Enemies Under fire from the start, and whose first one goes round once it is Stalled.
  await id(page, 'tsim-tab-tactician').click();
  await expect(id(page, 'tsim-under-fire-agents')).toContainText('Fire team 2: ');
  await expect(id(page, 'tsim-flanking-agents')).toContainText('Fire team 1 · flank ');
  await expect(id(page, 'tsim-bounding-agents')).toContainText('Not yet: nearest Contact 28.0 Tiles');
  await expect(id(page, 'tsim-search-agents')).toHaveText('None');
  await expect(id(page, 'tsim-pathfinder-agents')).not.toHaveText('');
  await expect(id(page, 'tsim-plans-enemies')).toContainText('Fire team 1: ');
  await id(page, 'tsim-team-agents-1').click();
  await id(page, 'tsim-tab-fight').click();
  await expect(id(page, 'combat-selected-more')).toBeVisible();

  // Restart combat: the same Tactical combat again, at the time 0.
  await id(page, 'combat-restart').click();
  await expect(id(page, 'combat-time')).toContainText('0 TU');
});
