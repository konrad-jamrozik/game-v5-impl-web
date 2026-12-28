/**
 * How a browser test selects the Combat map of the Combat simulator V2. CSIM2, Map selection: its button opens the screen
 * that shows every Combat map as a card, and a double click on a card uses it.
 */
import { expect, type Page } from '@playwright/test';

/** Shows the Combat map with a name in the simulator. */
export async function selectCombatMap(page: Page, name: string): Promise<void> {
  await page.getByTestId('sim2-map').click();
  await page.locator('.map-card-name', { hasText: new RegExp(`^${name}$`) }).dblclick();
  await expect(page.getByTestId('map-selection')).toHaveCount(0);
  await expect(page.getByTestId('sim2-map-name')).toHaveText(name);
}

/** The names of all Combat maps in the order in which the screen shows them; it is closed again. */
export async function combatMapNames(page: Page): Promise<string[]> {
  await page.getByTestId('sim2-map').click();
  await expect(page.getByTestId('map-selection')).toBeVisible();
  const names = await page.locator('.map-card-name').allTextContents();
  await page.getByTestId('map-selection-close').click();
  return names;
}
