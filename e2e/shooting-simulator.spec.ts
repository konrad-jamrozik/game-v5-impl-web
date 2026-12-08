/**
 * Browser tests of SSIM, the Shooting simulator, and of MENU, Simulators, the dialog that offers it. The browser of the
 * tests offers no WebGL 2, so the Map view and the Sights view show their message, and the rest of the screen works.
 */
import { expect, test, type Page } from '@playwright/test';

const id = (page: Page, testId: string) => page.getByTestId(testId);

/** The Global configuration text that Game storage holds in the browser, or an empty text while it holds none. */
const storedConfiguration = (page: Page): Promise<string> =>
  page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const opening = indexedDB.open('game-v5-impl-web');
        opening.onerror = () => {
          reject(new Error('Game storage cannot be opened'));
        };
        opening.onsuccess = () => {
          const database = opening.result;
          const reading = database
            .transaction('configuration', 'readonly')
            .objectStore('configuration')
            .get('global');
          reading.onerror = () => {
            database.close();
            reject(new Error('Global configuration cannot be read'));
          };
          reading.onsuccess = () => {
            database.close();
            resolve(typeof reading.result === 'string' ? reading.result : '');
          };
        };
      }),
  );

test('SSIM, Opening the Shooting simulator: its address shows the screen, which reads the Hit chance and opens as it was left', async ({
  page,
}) => {
  await page.goto('/?shooting-simulator');
  await expect(id(page, 'shooting-simulator')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Shooting simulator' })).toBeVisible();
  // SSIM, Shooter and target: the shooter starts 20 Tiles south of the target, and the readout gives its Hit chance.
  await expect(id(page, 'ssim-distance')).toHaveText('20 Tiles');
  await expect(id(page, 'ssim-hit-chance')).toHaveText(/^\d+\.\d%$/);
  // SSIM, Ground, Wall to lean from: while it is on, the Edge select is disabled.
  await expect(id(page, 'ssim-edge')).toBeEnabled();
  await id(page, 'ssim-wall-to-lean-from').check();
  await expect(id(page, 'ssim-edge')).toBeDisabled();
  // SSIM, Values: the screen opens as it was left, by the Global configuration setting Shooting simulator options.
  await expect.poll(() => storedConfiguration(page)).toContain('shootingSimulatorOptions');
  await page.reload();
  await expect(id(page, 'ssim-wall-to-lean-from')).toBeChecked();
  await expect(id(page, 'ssim-hit-chance')).toHaveText(/./);
  // The Escape key shows the Main menu again.
  await page.keyboard.press('Escape');
  await expect(id(page, 'new-campaign')).toBeVisible();
  await expect(id(page, 'shooting-simulator')).toHaveCount(0);
});

test('MENU, Simulators: with Combat simulator V2 shown and Dev mode on, the Simulators dialog offers the Shooting simulator', async ({
  page,
}) => {
  // GUI, Developer tools: Dev mode and its checkbox wait for a Current campaign.
  await page.goto('/');
  await id(page, 'new-campaign').click();
  await expect(id(page, 'turn')).toHaveText('1');
  while ((await id(page, 'special-event').count()) > 0) {
    await id(page, 'special-event-continue').click();
  }
  await id(page, 'open-settings').click();
  await id(page, 'open-developer').click();
  await id(page, 'dev-mode').check();
  await id(page, 'dev-show-combat-simulator-v2').click();
  await expect(id(page, 'dev-show-combat-simulator-v2')).toBeChecked();
  await id(page, 'close-developer').click();
  await id(page, 'to-menu').click();
  // The Escape key and a click outside close the dialog and leave the Main menu as it was.
  await id(page, 'open-simulators').click();
  await expect(id(page, 'open-shooting-simulator')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(id(page, 'simulators')).toHaveCount(0);
  await expect(id(page, 'open-simulators')).toBeVisible();
  await id(page, 'open-simulators').click();
  await page.mouse.click(4, 4);
  await expect(id(page, 'simulators')).toHaveCount(0);
  // Its button shows the Shooting simulator in place of the Main menu, and its close control the Main menu again.
  await id(page, 'open-simulators').click();
  await id(page, 'open-shooting-simulator').click();
  await expect(id(page, 'shooting-simulator')).toBeVisible();
  await id(page, 'shooting-simulator-close').click();
  await expect(id(page, 'open-simulators')).toBeVisible();
});
