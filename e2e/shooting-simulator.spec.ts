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

test('SSIM, Layout, Panel: the Panel button and the P key step the Shooting panel between half the screen and the whole, which the screen keeps', async ({
  page,
}) => {
  await page.goto('/?shooting-simulator');
  const body = id(page, 'ssim-body');
  await expect(body).toHaveAttribute('data-panel', 'half');
  await id(page, 'ssim-panel').click();
  await expect(body).toHaveAttribute('data-panel', 'whole');
  await page.keyboard.press('p');
  await expect(body).toHaveAttribute('data-panel', 'half');
  // The half is stored before the whole is set again, so that what is stored last is known from its value.
  await expect.poll(() => storedConfiguration(page)).toMatch(/panelWhole\W+false/);
  await page.keyboard.press('p');
  await expect(body).toHaveAttribute('data-panel', 'whole');
  await expect.poll(() => storedConfiguration(page)).toMatch(/panelWhole\W+true/);
  await page.reload();
  await expect(id(page, 'ssim-body')).toHaveAttribute('data-panel', 'whole');
});

test('SSIM, Shooter and target, Target: the Q and E keys turn the target by 45° from the Facing it has, and a Target crossing turns it across the line and disables its Facing select', async ({
  page,
}) => {
  await page.goto('/?shooting-simulator');
  const facing = id(page, 'ssim-target-facing');
  // The target opens toward the shooter, who stands 20 Tiles south of it; Q turns it 45° to its left.
  await expect(facing).toHaveValue('');
  await page.keyboard.press('q');
  await expect(facing).toHaveValue('southEast');
  await page.keyboard.press('e');
  await page.keyboard.press('e');
  await expect(facing).toHaveValue('southWest');
  // Crossing the line from the shooter, the target faces to the right of the shooter, and its select is disabled.
  await id(page, 'ssim-target-crossing').selectOption('sprint');
  await expect(facing).toBeDisabled();
  await expect(facing).toHaveValue('east');
  await page.keyboard.press('q');
  await expect(facing).toHaveValue('east');
});

test('SSIM, Shooter and target, Second Agent: its checkbox opens off and enables its Kneeling, and the readout gives its share while it is on', async ({
  page,
}) => {
  await page.goto('/?shooting-simulator');
  const second = id(page, 'ssim-second-agent');
  const kneeling = id(page, 'ssim-second-agent-kneeling');
  await expect(second).not.toBeChecked();
  await expect(kneeling).toBeDisabled();
  await expect(id(page, 'ssim-second-agent-hit')).toHaveCount(0);
  const alone = (await id(page, 'ssim-hit-chance').textContent()) ?? '';
  await second.check();
  // Kneeling right in front of a shooter that is not, it takes nothing from the shot; and Standing it leaves none.
  await expect(kneeling).toBeChecked();
  await expect(id(page, 'ssim-second-agent-hit')).toHaveText('0.0%');
  await expect(id(page, 'ssim-hit-chance')).toHaveText(alone);
  await kneeling.uncheck();
  await expect(id(page, 'ssim-hit-chance')).not.toHaveText(alone);
});

test('SSIM, Layout, Voxels: the Voxels checkbox opens off, and the screen keeps it', async ({ page }) => {
  await page.goto('/?shooting-simulator');
  const voxels = id(page, 'ssim-voxels');
  await expect(voxels).not.toBeChecked();
  await voxels.check();
  await expect.poll(() => storedConfiguration(page)).toMatch(/voxelsShown\W+true/);
  await page.reload();
  await expect(id(page, 'ssim-voxels')).toBeChecked();
});

test('SSIM, Volley playback: Play Volley plays one Volley, reads Pause while it plays, and stops at the end of the Volley', async ({
  page,
}) => {
  await page.goto('/?shooting-simulator');
  const play = id(page, 'ssim-play-volley');
  const bar = id(page, 'ssim-time-bar');
  await expect(id(page, 'ssim-playback-speed')).toHaveValue('0.25');
  await id(page, 'ssim-playback-speed').selectOption('1');
  const end = Number(await bar.getAttribute('aria-valuemax'));
  expect(end).toBeGreaterThan(0);
  await play.click();
  await expect(play).toHaveText('Pause');
  await expect.poll(async () => Number(await bar.getAttribute('aria-valuenow'))).toBeGreaterThan(0);
  // End: the playback stops at the last time of the Volley.
  await expect(play).toHaveText('Play Volley', { timeout: 30_000 });
  await expect(bar).toHaveAttribute('aria-valuenow', String(end));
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

test('SSIM, Charts: the Charts tab measures every Weapon, and its legend hides one', async ({ page }) => {
  await page.goto('/?shooting-simulator');
  await id(page, 'ssim-tab-charts').click();
  await expect(id(page, 'ssim-chart-spread')).toBeVisible();
  await expect(id(page, 'ssim-chart-hit-chance')).toBeVisible();
  await expect(id(page, 'ssim-chart-shot-after-shot')).toBeVisible();
  // SSIM, Charts, Hits expected in 400 Ticks: one decimal, the greatest of each Weapon in bold.
  await expect(id(page, 'ssim-hits-expected').locator('td.ssim-most').first()).toHaveText(/^\d+\.\d$/);
  const legend = id(page, 'ssim-chart-spread-legend-rifle');
  await expect(legend).toHaveAttribute('aria-pressed', 'true');
  await legend.click();
  await expect(legend).toHaveAttribute('aria-pressed', 'false');
});

test('SSIM, Values: an edit its GDR permits changes the Firing cone at once, and one it would not permit changes nothing', async ({
  page,
}) => {
  await page.goto('/?shooting-simulator');
  const opening = await id(page, 'ssim-spread').textContent();
  await id(page, 'ssim-tab-values').click();
  const startSpread = id(page, 'ssim-value-h-rifle-startSpread');
  await startSpread.fill('8');
  await startSpread.press('Enter');
  await expect(id(page, 'ssim-spread')).not.toHaveText(opening ?? '');
  const edited = await id(page, 'ssim-spread').textContent();
  // best_spread must be at most start_spread, so 20 is refused, and the field shows why.
  const bestSpread = id(page, 'ssim-value-h-rifle-bestSpread');
  await bestSpread.fill('20');
  await bestSpread.press('Enter');
  await expect(id(page, 'ssim-values-refusal')).toContainText('best_spread');
  await expect(id(page, 'ssim-spread')).toHaveText(edited ?? '');
  await id(page, 'ssim-reset-all').click();
  await expect(id(page, 'ssim-spread')).toHaveText(opening ?? '');
});

test('SSIM, Fire mode, When it fires: the Fire buttons are disabled while a control is set that a Volley fired does not follow, and name each one set', async ({
  page,
}) => {
  await page.goto('/?shooting-simulator');
  await expect(id(page, 'ssim-hit-chance')).toHaveText(/%$/);
  const fire = id(page, 'ssim-fire-1');
  await expect(fire).toBeEnabled();
  await id(page, 'ssim-spread-by-hand').check();
  await id(page, 'ssim-last-step').selectOption('sprint');
  await id(page, 'ssim-target-crossing').selectOption('sprint');
  await expect(fire).toBeDisabled();
  await expect(fire).toHaveAttribute('title', /Set Firing cone by hand.*Last Step.*Target crossing/);
  await id(page, 'ssim-spread-by-hand').uncheck();
  await id(page, 'ssim-last-step').selectOption('');
  await expect(fire).toBeDisabled();
  await id(page, 'ssim-target-crossing').selectOption('');
  await expect(fire).toBeEnabled();
});

test('SSIM, Fire mode: Fire ×10 fires ten Volleys and shows what was observed', async ({ page }) => {
  await page.goto('/?shooting-simulator');
  await expect(id(page, 'ssim-hit-chance')).toHaveText(/%$/);
  await id(page, 'ssim-fire-10').click();
  await expect(id(page, 'ssim-observed-volleys')).toHaveText('10 Volleys', { timeout: 30_000 });
  await expect(id(page, 'ssim-observed-hit')).toHaveText(/^\d+\.\d%$/);
  await expect(id(page, 'ssim-last-press')).toContainText('#1');
  // Clear marks removes them, and what was observed with them.
  await id(page, 'ssim-clear-marks').click();
  await expect(id(page, 'ssim-observed')).toHaveCount(0);
  // Marks: a change of the Combatants clears them, and taking the change back does not bring them back.
  await id(page, 'ssim-fire-10').click();
  await expect(id(page, 'ssim-observed-volleys')).toHaveText('10 Volleys', { timeout: 30_000 });
  await id(page, 'ssim-target-kneeling').check();
  await expect(id(page, 'ssim-observed')).toHaveCount(0);
  await id(page, 'ssim-target-kneeling').uncheck();
  await expect(id(page, 'ssim-target-kneeling')).not.toBeChecked();
  await expect(id(page, 'ssim-observed')).toHaveCount(0);
});
