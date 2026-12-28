/**
 * How a browser test, and the capture script, end a Turn in which a Mission is Deployed. CSCR, Missions dialog: the Advance
 * turn button first asks how each Mission is fought.
 */
import { expect, type Page } from '@playwright/test';

/** Auto-resolves the Mission that the Missions dialog shows, and waits until its Tactical combat is fought. */
export async function autoResolveMission(page: Page): Promise<void> {
  await page.getByTestId('mission-auto').click();
  // The Tactical combat is fought before the Turn ends, which takes seconds.
  await expect(page.getByTestId('missions-continue')).toBeEnabled({ timeout: 60_000 });
}
