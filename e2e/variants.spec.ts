/**
 * Browser test of MENU, The Variant that is tried: that one choice holds for every simulator, and that the folder is where
 * the Game designer and whoever works for them find each other's Variants. What a Variant may hold and which one is tried
 * after each change is checked in `tests/web/variants.test.ts`, and how the rules read one in
 * `tests/engine/variants.test.ts`.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { VARIANTS_FOLDER, variantFileName } from '../src/simulators/variants/variant-files.ts';
import { textOfVariant, variantInText } from '../src/simulators/variants/variant-text.ts';
import { storedConfiguration } from './stored-configuration.ts';
import { DESIGNER_WINDOW } from './windows.ts';

test.use({ viewport: DESIGNER_WINDOW });

const id = (page: Page, testId: string) => page.getByTestId(testId);

test('MENU, The Variant that is tried: a Variant of the folder holds for every simulator, and one that is kept in the game is in the folder', async ({
  page,
  baseURL,
}) => {
  const folder = join(process.env['GAME_V5_E2E_FOLDER'] ?? '', VARIANTS_FOLDER);
  const written = {
    name: 'written-by-hand',
    why: 'For a browser test',
    values: { 'weapon_handlings.rifle_handling': { start_spread: 9 } },
  };
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, variantFileName(written.name)), textOfVariant(written));

  // The server gives the folder to the game only at this name of the computer.
  const game = baseURL?.replace('127.0.0.1', 'localhost') ?? '';
  const choice = id(page, 'variant-choice');
  const startSpread = id(page, 'value-weapon_handlings.rifle_handling.start_spread');
  await page.goto(`${game}/?shooting-simulator`);
  await id(page, 'ssim-tab-values').click();
  const own = await startSpread.inputValue();
  await id(page, 'variant-select').selectOption(written.name);
  await expect(startSpread).toHaveValue('9');
  await expect.poll(() => storedConfiguration(page)).toContain(written.name);

  // Another simulator tries the same one. A value that is changed there makes another Variant of it.
  await page.goto(`${game}/?tactics-simulator`);
  await expect(choice).toHaveAttribute('data-variant', written.name);
  await id(page, 'tsim-tab-values').click();
  const rethinkTime = id(page, 'value-tactical_ai_parameters.rethink_time');
  await rethinkTime.fill('300');
  await rethinkTime.press('Enter');
  await expect(choice).not.toHaveAttribute('data-variant', written.name);

  await id(page, 'variant-open').click();
  await id(page, 'variant-name').fill('Kept in the game');
  await id(page, 'variant-why').fill('For the same test');
  await id(page, 'variant-keep').click();
  await expect(choice).toHaveAttribute('data-variant', 'kept-in-the-game');
  const textIn = (name: string): Promise<string> => readFile(join(folder, variantFileName(name)), 'utf8');
  expect(variantInText(await textIn('kept-in-the-game'))).toEqual({
    name: 'kept-in-the-game',
    why: 'For the same test',
    values: { ...written.values, tactical_ai_parameters: { rethink_time: 300 } },
  });
  expect(variantInText(await textIn(written.name))).toEqual(written);
  await id(page, 'variant-close').click();
  await expect.poll(() => storedConfiguration(page)).toContain('kept-in-the-game');

  await page.goto(`${game}/?shooting-simulator`);
  await id(page, 'ssim-tab-values').click();
  await expect(startSpread).toHaveValue('9');
  await id(page, 'variant-select').selectOption('');
  await expect(startSpread).toHaveValue(own);
});
