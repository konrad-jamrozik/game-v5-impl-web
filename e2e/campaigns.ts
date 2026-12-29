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

/**
 * Puts Items into the Storage of the Current campaign, as if the Agency had had them since the start of the Turn, e.g.
 * one that it cannot buy yet: it changes the Campaign save in Game storage and opens the game again.
 */
export async function putInStorage(page: Page, items: Readonly<Record<string, number>>): Promise<void> {
  const change = () =>
    page.evaluate(
      (added) =>
        new Promise<number>((resolve, reject) => {
          const open = indexedDB.open('game-v5-impl-web', 1);
          open.onerror = () => {
            reject(open.error ?? new Error('IndexedDB cannot be opened'));
          };
          open.onsuccess = () => {
            const transaction = open.result.transaction('bodies', 'readwrite');
            const bodies = transaction.objectStore('bodies');
            const cursor = bodies.openCursor();
            let changed = 0;
            cursor.onsuccess = () => {
              if (cursor.result === null) {
                return;
              }
              const saved = JSON.parse(cursor.result.value as string) as {
                turnStart: { world: { current: { agency: { state: { storage: Record<string, number> } } } } };
              };
              Object.assign(saved.turnStart.world.current.agency.state.storage, added);
              cursor.result.update(JSON.stringify(saved));
              changed += 1;
              cursor.result.continue();
            };
            transaction.oncomplete = () => {
              open.result.close();
              resolve(changed);
            };
          };
        }),
      items,
    );
  // The game stores a new Campaign a moment after it shows it.
  await expect.poll(change).toBeGreaterThan(0);
  await page.reload();
  await expect(id(page, 'turn')).toBeVisible();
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
