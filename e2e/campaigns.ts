/** The Campaigns with which a browser test begins when it needs one that is already under way. */
import { expect, type Page } from '@playwright/test';
import { openView } from './open-view.ts';

const id = (page: Page, testId: string) => page.getByTestId(testId);

/** Starts a Campaign with the showcase preset, which plays the Prologue, and closes the Special events over it. */
export async function showcaseCampaign(page: Page, seed: string): Promise<void> {
  await page.goto('/');
  await id(page, 'advanced-options').click();
  await id(page, 'preset-select').selectOption('showcase');
  await id(page, 'seed-input').fill(seed);
  await id(page, 'new-campaign').click();
  await expect(id(page, 'turn')).toBeVisible({ timeout: 60_000 });
  while ((await id(page, 'special-event').count()) > 0) {
    await id(page, 'special-event-continue').click();
  }
}

/** Starts a Campaign with the showcase preset, and deploys everybody who can be to its Active Mission site. */
export async function campaignWithMission(page: Page, seed: string): Promise<void> {
  await showcaseCampaign(page, seed);
  await openView(page, 'missions');
  await page.locator('[data-testid^="deploy-mission-site-"]').click();
  await id(page, 'deploy-select-all').check();
  await id(page, 'team-deploy').click();
  if (await id(page, 'confirm').isVisible()) {
    await id(page, 'confirm-ok').click();
  }
  await expect(id(page, 'team-equip')).toHaveCount(0);
}
