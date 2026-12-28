/**
 * How a browser test goes from one Detail view to another. CSCR, Hiding the Side panel: the Agents View, the Storage View,
 * and the Compendium View cover the whole screen, the Side panel and the status bar included, so whatever covers them is
 * left first.
 */
import { expect, type Page } from '@playwright/test';

/** Shows the status bar and the Side panel: presses Escape once for each step into a view that covers them. */
export async function showStatusBar(page: Page): Promise<void> {
  const turn = page.getByTestId('turn');
  for (let steps = 0; steps < 6 && (await turn.count()) === 0; steps += 1) {
    await page.keyboard.press('Escape');
  }
  await expect(turn).toBeVisible();
}

/** Opens a Detail view with its button in the Side panel, unless it is open. */
export async function openView(page: Page, viewId: string): Promise<void> {
  const view = page.getByTestId(`view-${viewId}`);
  if ((await view.count()) === 0) {
    await showStatusBar(page);
  }
  // The view that covered the Side panel may have been opened from the one asked for, and Escape then returns to it.
  if ((await view.count()) === 0) {
    await page.getByTestId(`nav-${viewId}`).click();
  }
  await expect(view).toBeVisible();
}
