/**
 * Browser tests of MAPED, the Map editor, which opens on the Combat simulator. The browser of the tests offers no WebGL
 * 2, so the Map view shows its message, and the rest of the screen works.
 */
import { expect, test, type Page } from '@playwright/test';
import { combatMapNames, selectCombatMap } from './combat-map.ts';
import { storedConfiguration } from './stored-configuration.ts';
import { DESIGNER_WINDOW } from './windows.ts';

test.use({ viewport: DESIGNER_WINDOW });

const id = (page: Page, testId: string) => page.getByTestId(testId);

test('MAPED: the Map editor makes, names, sizes, and deletes Custom Combat maps, which outlast the Session', async ({
  page,
}) => {
  await page.goto('/?combat-simulator');
  const builtIn = await combatMapNames(page);
  const first = (await id(page, 'sim2-map-name').textContent())!;
  // Opening the Map editor: the M key presses the button, which reads what pressing it does.
  await expect(id(page, 'sim2-edit-map')).toContainText('Edit map');
  await expect(id(page, 'map-editor')).toHaveCount(0);
  await page.keyboard.press('m');
  await expect(id(page, 'sim2-edit-map')).toContainText('Close editor');
  await expect(id(page, 'map-editor')).toBeVisible();
  // A CombatMap of the Game build is not edited: the line says so, and what would change it is disabled.
  await expect(id(page, 'maped-not-edited')).toHaveText(
    'A Combat map of the Game build is not edited. Duplicate it to edit a copy.',
  );
  for (const control of ['maped-name', 'maped-width', 'maped-height', 'maped-resize', 'maped-delete']) {
    await expect(id(page, control)).toBeDisabled();
  }
  await expect(id(page, 'maped-brush-wall')).toBeDisabled();
  await expect(id(page, 'maped-undo')).toBeDisabled();
  // Every CombatMap of the Game build is a valid Combat map, so each check holds.
  await expect(id(page, 'maped-checks').locator('li')).toHaveText([
    "Room to stand, Agents' side ✓",
    "Room to stand, Enemies' side ✓",
    'One ground ✓',
  ]);

  // Duplicate: a Custom Combat map named after the Combat map shown, and shown.
  await id(page, 'maped-duplicate').click();
  await expect(id(page, 'sim2-map-name')).toHaveText(`${first} copy`);
  await expect(id(page, 'sim2-map-mission')).toHaveText('Custom');
  await expect(id(page, 'maped-not-edited')).toHaveCount(0);
  await expect(id(page, 'maped-name')).toHaveValue(`${first} copy`);
  // The Map editor opens with Wall, and one Brush is selected at a time.
  await expect(id(page, 'maped-brush-wall')).toHaveAttribute('aria-checked', 'true');
  await id(page, 'maped-brush-room').click();
  await expect(id(page, 'maped-brush-room')).toHaveAttribute('aria-checked', 'true');
  await expect(id(page, 'maped-brush-wall')).toHaveAttribute('aria-checked', 'false');

  // Name: a name another Combat map has is not taken, and the field shows the earlier name again.
  await id(page, 'maped-name').fill(first);
  await id(page, 'maped-name').press('Enter');
  await expect(id(page, 'maped-name')).toHaveValue(`${first} copy`);
  await id(page, 'maped-name').fill('Yard');
  await id(page, 'maped-name').press('Enter');
  await expect(id(page, 'sim2-map-name')).toHaveText('Yard');
  // Undo and redo: a new name is one step, which Ctrl+Z takes back and Ctrl+Y makes again.
  await id(page, 'map-editor').click({ position: { x: 4, y: 4 } });
  await page.keyboard.press('Control+z');
  await expect(id(page, 'maped-name')).toHaveValue(`${first} copy`);
  await expect(id(page, 'maped-undo')).toBeDisabled();
  await page.keyboard.press('Control+y');
  await expect(id(page, 'maped-name')).toHaveValue('Yard');

  // Size: the north-west corner stays; a Combat map too small for its Starting areas fails Room to stand.
  await id(page, 'maped-width').fill('1');
  await id(page, 'maped-height').fill('1');
  await id(page, 'maped-resize').click();
  await expect(id(page, 'maped-check-roomToStand-agents')).toContainText('of 8 Tiles');
  await expect(id(page, 'maped-check-roomToStand-agents')).toHaveClass(/tone-bad/);
  await id(page, 'maped-undo').click();
  await expect(id(page, 'maped-check-roomToStand-agents')).toHaveText("Room to stand, Agents' side ✓");
  await id(page, 'maped-width').fill('121');
  await expect(id(page, 'maped-resize')).toBeDisabled();

  // New: named "Custom map", 40 Tiles wide and 32 high, holding nothing, so neither side has room to stand.
  await id(page, 'maped-new').click();
  await expect(id(page, 'sim2-map-name')).toHaveText('Custom map');
  await expect(id(page, 'maped-width')).toHaveValue('40');
  await expect(id(page, 'maped-height')).toHaveValue('32');
  await expect(id(page, 'maped-checks').locator('li')).toHaveText([
    "Room to stand, Agents' side: 0 of 8 Tiles",
    "Room to stand, Enemies' side: 0 of 8 Tiles",
    'One ground ✓',
  ]);

  // The Custom Combat maps are a Global configuration setting, so they outlast the Session.
  await expect.poll(() => storedConfiguration(page)).toContain('Custom map');
  await page.reload();
  await expect(id(page, 'sim2-map-name')).toHaveText('Custom map');
  // Map selection: the Custom Combat maps come after those of the Game build.
  expect(await combatMapNames(page)).toEqual([...builtIn, 'Yard', 'Custom map']);

  // Delete: after a confirmation, the Custom Combat map is gone and the screen shows its first Combat map.
  await id(page, 'sim2-edit-map').click();
  await id(page, 'maped-delete').click();
  await expect(id(page, 'confirm')).toContainText('Delete Custom map?');
  await id(page, 'confirm-cancel').click();
  await expect(id(page, 'sim2-map-name')).toHaveText('Custom map');
  await id(page, 'maped-delete').click();
  await id(page, 'confirm-ok').click();
  await expect(id(page, 'sim2-map-name')).toHaveText(first);
  // Closing the Map editor loses nothing.
  await page.keyboard.press('m');
  await expect(id(page, 'map-editor')).toHaveCount(0);
  expect(await combatMapNames(page)).toEqual([...builtIn, 'Yard']);
});

test('MAPED, Brushes: only the group of the selected Brush shows its Brushes, and the Variant select, the Material select, and the Quarter turn button say which of several is put', async ({
  page,
}) => {
  await page.goto('/?combat-simulator');
  await expect(id(page, 'sim2-map-name')).toHaveText(/./);
  await id(page, 'sim2-edit-map').click();
  await id(page, 'maped-new').click();
  // The five groups, in their order. The Map editor opens with Wall, so the Edge pieces show their Brushes.
  await expect(page.locator('.map-editor-group-heading')).toHaveText([
    /Edge pieces/,
    /Tile objects/,
    /Ground/,
    /Roofs/,
    /Starting areas/,
  ]);
  await expect(id(page, 'maped-group-edges')).toHaveAttribute('aria-expanded', 'true');
  await expect(id(page, 'maped-brush-wall')).toHaveAttribute('aria-checked', 'true');
  await expect(id(page, 'maped-brush-eraseEdge')).toBeVisible();
  await expect(id(page, 'maped-brush-sedan')).toHaveCount(0);
  // Each Brush stands by its name beside a small picture of what it puts.
  await expect(id(page, 'maped-brush-fence')).toHaveText('Fence');
  await expect(id(page, 'maped-brush-fence').locator('img.piece-picture')).toHaveCount(1);
  // Variant: the kind of the Brush has variants, so the select stands under the groups, at "Standard".
  await expect(id(page, 'maped-variant').locator('option:checked')).toHaveText('Standard');
  await expect(id(page, 'maped-turn')).toHaveCount(0);
  await expect(id(page, 'maped-material')).toHaveCount(0);

  // The heading of a group selects a Brush of it: its first, where none of the group was selected yet.
  await id(page, 'maped-group-objects').click();
  await expect(id(page, 'maped-group-edges')).toHaveAttribute('aria-expanded', 'false');
  await expect(id(page, 'maped-brush-wall')).toHaveCount(0);
  await expect(
    page.getByRole('radiogroup', { name: 'Tile objects' }).getByRole('radio').first(),
  ).toHaveAttribute('aria-checked', 'true');
  await expect(id(page, 'maped-brush-eraseTile')).toBeVisible();
  // Quarter turn: the arrow points north while the kind is put unturned, and the button and the Z key turn it.
  const arrow = id(page, 'maped-turn').locator('.quarter-turn-arrow');
  await expect(arrow).toHaveAttribute('data-turns', '0');
  await id(page, 'maped-turn').click();
  await expect(arrow).toHaveAttribute('data-turns', '1');
  await page.keyboard.press('z');
  await expect(arrow).toHaveAttribute('data-turns', '2');
  // Variant: the variants of the kind by their names, after "Standard", at which it opens with every Brush.
  await id(page, 'maped-brush-sedan').click();
  await expect(id(page, 'maped-variant').locator('option').first()).toHaveText('Standard');
  await id(page, 'maped-variant').selectOption({ label: 'Navy' });
  await expect(id(page, 'maped-variant')).toHaveValue('navy');
  await id(page, 'maped-brush-pickup').click();
  await expect(id(page, 'maped-variant')).toHaveValue('');
  // A Brush that removes puts nothing of several, so it has neither control.
  await id(page, 'maped-brush-eraseTile').click();
  await expect(id(page, 'maped-variant')).toHaveCount(0);
  await expect(id(page, 'maped-turn')).toHaveCount(0);

  // Ground: a Brush for each PieceMaterial that covers the ground, and Bare ground.
  await id(page, 'maped-group-ground').click();
  await expect(id(page, 'maped-brush-ground:grass')).toHaveAttribute('aria-checked', 'true');
  await expect(id(page, 'maped-brush-ground:asphalt')).toHaveText('Asphalt');
  await expect(id(page, 'maped-brush-bareGround')).toHaveText('Bare ground');
  // Roofs: Flat roof and Gable roof put a roof of the PieceMaterial of the Material select, and Erase roof of none.
  await id(page, 'maped-group-roofs').click();
  await expect(id(page, 'maped-brush-flatRoof')).toHaveAttribute('aria-checked', 'true');
  await expect(id(page, 'maped-material').locator('option')).toHaveText([
    'Gravel roof',
    'Roof tiles',
    'Corrugated roof',
    'Adobe roof',
    'Thatch',
    'Rusted sheet roof',
    'Slate roof',
    'Green steel roof',
    'Snow-covered roof',
    'White roof membrane',
    'Copper roof',
    'Aluminium roof',
    'Glass roof',
  ]);
  await id(page, 'maped-material').selectOption({ label: 'Roof tiles' });
  await id(page, 'maped-brush-gableRoof').click();
  await expect(id(page, 'maped-material')).toHaveValue('roof_tiles');
  await id(page, 'maped-brush-eraseRoof').click();
  await expect(id(page, 'maped-material')).toHaveCount(0);
  // Starting areas: a Brush for each side.
  await id(page, 'maped-group-areas').click();
  await expect(id(page, 'maped-brush-agents')).toHaveAttribute('aria-checked', 'true');
  await expect(id(page, 'maped-brush-enemies')).toBeVisible();
  // The heading of a group selects the Brush of that group that was selected last.
  await id(page, 'maped-group-objects').click();
  await expect(id(page, 'maped-brush-eraseTile')).toHaveAttribute('aria-checked', 'true');
  await id(page, 'maped-group-roofs').click();
  await expect(id(page, 'maped-brush-eraseRoof')).toHaveAttribute('aria-checked', 'true');

  // A CombatMap of the Game build is not edited: its Brushes are disabled, and nothing says which of several is put.
  await selectCombatMap(page, 'Compound');
  await expect(id(page, 'maped-not-edited')).toBeVisible();
  await expect(id(page, 'maped-brush-eraseRoof')).toBeDisabled();
  await expect(id(page, 'maped-puts')).toHaveCount(0);
});

test('MAPED, Regions and Stamps: Ctrl+A marks the whole Combat map, each operation on it is one step, Ctrl+X cuts in place of the Screen limit, and a Stamp outlasts the Combat map it came from', async ({
  page,
}) => {
  await page.goto('/?combat-simulator');
  await expect(id(page, 'sim2-map-name')).toHaveText(/./);
  await id(page, 'sim2-edit-map').click();
  await id(page, 'maped-new').click();
  // The Region part shows while a Region is marked, with its size and Acts on, which takes every part at first.
  await expect(id(page, 'maped-region')).toHaveCount(0);
  await id(page, 'map-editor').click({ position: { x: 4, y: 4 } });
  await page.keyboard.press('Control+a');
  await expect(id(page, 'maped-region-size')).toHaveText('40 × 32 Tiles');
  for (const part of ['edges', 'objects', 'ground', 'roofs', 'areas']) {
    await expect(id(page, `maped-acts-on-${part}`)).toBeChecked();
  }
  // Turn: a Region that turned would leave the Combat map is not turned.
  await expect(id(page, 'maped-region-turn')).toBeDisabled();

  // Fill: puts what the selected Brush puts over the Region, and the Brush joins Recent. Acts on leaving out what the
  // Brush puts disables it.
  await id(page, 'maped-group-areas').click();
  await id(page, 'maped-acts-on-areas').uncheck();
  await expect(id(page, 'maped-fill')).toBeDisabled();
  await id(page, 'maped-acts-on-areas').check();
  await id(page, 'maped-fill').click();
  await expect(id(page, 'maped-check-roomToStand-agents')).toHaveText("Room to stand, Agents' side ✓");
  await expect(id(page, 'maped-recent').getByRole('button')).toHaveCount(1);
  await expect(id(page, 'maped-recent-1')).toHaveAttribute('aria-label', /Agents/);
  // Cut: Ctrl+X copies and deletes as one step, the Region stays marked, and the Screen limit stays off.
  await page.keyboard.press('Control+x');
  await expect(id(page, 'maped-check-roomToStand-agents')).toHaveText(
    "Room to stand, Agents' side: 0 of 8 Tiles",
  );
  await expect(page.locator('.screen-limited')).toHaveCount(0);
  await expect(id(page, 'maped-region-size')).toHaveText('40 × 32 Tiles');
  await page.keyboard.press('Control+z');
  await expect(id(page, 'maped-check-roomToStand-agents')).toHaveText("Room to stand, Agents' side ✓");
  // Delete: the Delete key presses it.
  await page.keyboard.press('Delete');
  await expect(id(page, 'maped-check-roomToStand-agents')).toHaveText(
    "Room to stand, Agents' side: 0 of 8 Tiles",
  );
  await page.keyboard.press('Control+z');

  // Paste: Ctrl+V presses it, and the Escape key ends the Paste, then unmarks the Region.
  await page.keyboard.press('Control+v');
  await expect(id(page, 'maped-paste')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(id(page, 'maped-paste')).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(id(page, 'maped-region')).toHaveCount(0);

  // On a CombatMap of the Game build, every operation on a Region but Copy is disabled.
  await selectCombatMap(page, 'Compound');
  await id(page, 'map-editor').click({ position: { x: 4, y: 4 } });
  await page.keyboard.press('Control+a');
  await expect(id(page, 'maped-copy')).toBeEnabled();
  for (const control of [
    'maped-cut',
    'maped-region-delete',
    'maped-fill',
    'maped-region-turn',
    'maped-mirror-westEast',
    'maped-mirror-northSouth',
    'maped-paste',
  ]) {
    await expect(id(page, control)).toBeDisabled();
  }
  await page.keyboard.press('Control+c');
  // The Stamp outlasts a change of the Combat map shown, and Ctrl+V pastes it also while no Region is marked; during
  // the Paste, the Mirror buttons act on it.
  await selectCombatMap(page, 'Custom map');
  await id(page, 'map-editor').click({ position: { x: 4, y: 4 } });
  await expect(id(page, 'maped-region')).toHaveCount(0);
  await page.keyboard.press('Control+v');
  await expect(id(page, 'maped-region-size')).toHaveCount(0);
  await expect(id(page, 'maped-paste')).toBeDisabled();
  await expect(id(page, 'maped-mirror-westEast')).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(id(page, 'maped-region')).toHaveCount(0);
});

test('MAPED, Finding a Brush: the Slash key puts the focus in Find, which shows the Brushes whose names hold its text, and the keys 1 to 8 select the Brushes of Recent', async ({
  page,
}) => {
  await page.goto('/?combat-simulator');
  await expect(id(page, 'sim2-map-name')).toHaveText(/./);
  await id(page, 'sim2-edit-map').click();
  await id(page, 'maped-new').click();
  await id(page, 'map-editor').click({ position: { x: 4, y: 4 } });
  // Find: while it holds text, whatever its case, the Brushes found stand in the place of the groups.
  await page.keyboard.press('/');
  await expect(id(page, 'maped-find')).toBeFocused();
  await page.keyboard.type('GABLE');
  await expect(page.locator('.map-editor-group-heading')).toHaveCount(0);
  await expect(id(page, 'maped-found').getByTestId('maped-brush-gableRoof')).toBeVisible();
  await expect(id(page, 'maped-brush-wall')).toHaveCount(0);
  // The Escape key empties the field, and in an empty field gives the keys back to the screen.
  await page.keyboard.press('Escape');
  await expect(id(page, 'maped-find')).toHaveValue('');
  await expect(page.locator('.map-editor-group-heading')).toHaveCount(5);
  await page.keyboard.press('Escape');
  await expect(id(page, 'maped-find')).not.toBeFocused();

  // Recent: a Brush joins it once a change is made with it, here by Fill, and the key of its place selects it.
  await expect(id(page, 'maped-recent')).toHaveCount(0);
  await page.keyboard.press('Control+a');
  await id(page, 'maped-group-areas').click();
  await id(page, 'maped-fill').click();
  await id(page, 'maped-brush-enemies').click();
  await expect(id(page, 'maped-brush-agents')).toHaveAttribute('aria-checked', 'false');
  await id(page, 'map-editor').click({ position: { x: 4, y: 4 } });
  await page.keyboard.press('1');
  await expect(id(page, 'maped-brush-agents')).toHaveAttribute('aria-checked', 'true');
});

test('MAPED, Generate dialog and Regenerate: the Map generator makes a Custom Combat map, which the editor shows, and remakes a Region as one step', async ({
  page,
}) => {
  await page.goto('/?combat-simulator');
  await expect(id(page, 'sim2-map-name')).toHaveText(/./);
  await id(page, 'sim2-edit-map').click();
  await id(page, 'maped-generate').click();
  // At the first, the dialog opens at the first Biome by name, Mosaic, 48 by 40 Tiles, the Map seed 1, and 8 Drafts.
  const biomeNames = await id(page, 'maped-generate-biome').locator('option').allTextContents();
  await expect(id(page, 'maped-generate-biome').locator('option:checked')).toHaveText(
    [...biomeNames].sort((a, b) => a.localeCompare(b, 'en'))[0]!,
  );
  await expect(id(page, 'maped-generate-method')).toHaveValue('mosaic');
  await expect(id(page, 'maped-generate-width')).toHaveValue('48');
  await expect(id(page, 'maped-generate-height')).toHaveValue('40');
  await expect(id(page, 'maped-generate-seed')).toHaveValue('1');
  await expect(id(page, 'maped-generate-drafts')).toHaveValue('8');
  await id(page, 'maped-generate-width').fill('15');
  await expect(id(page, 'maped-generate-ok')).toBeDisabled();
  await id(page, 'maped-generate-width').fill('24');
  await id(page, 'maped-generate-height').fill('20');
  await id(page, 'maped-generate-drafts').selectOption('1');
  await id(page, 'maped-generate-ok').click();
  // The Draft kept becomes a Custom Combat map named after the Biome, the Generation method, and the Map seed, which
  // the Map editor shows and the setting keeps, and the dialog closes. Generate is no step.
  await expect(id(page, 'maped-generate-dialog')).toHaveCount(0);
  await expect(id(page, 'sim2-map-name')).toHaveText(`${biomeNames[0]}, Mosaic 1`);
  await expect(id(page, 'maped-name')).toHaveValue(`${biomeNames[0]}, Mosaic 1`);
  await expect(id(page, 'maped-undo')).toBeDisabled();
  await expect(id(page, 'maped-measures')).toHaveText(/^Map score \d+/);
  // The next generation opens with the values of the last, with the Map seed after it.
  await id(page, 'maped-generate').click();
  await expect(id(page, 'maped-generate-seed')).toHaveValue('2');
  await expect(id(page, 'maped-generate-width')).toHaveValue('24');
  await expect(id(page, 'maped-generate-drafts')).toHaveValue('1');
  await page.keyboard.press('Escape');
  await expect(id(page, 'maped-generate-dialog')).toHaveCount(0);

  // Regenerate: the Make select opens at Fitting; the Region is remade as one step, which Undo takes back.
  await id(page, 'map-editor').click({ position: { x: 4, y: 4 } });
  await page.keyboard.press('Control+a');
  await expect(id(page, 'maped-make')).toHaveValue('fitting');
  await id(page, 'maped-make').selectOption('plaza');
  await id(page, 'maped-regenerate').click();
  await expect(id(page, 'maped-undo')).toBeEnabled();
  await page.keyboard.press('Control+z');
  await expect(id(page, 'maped-undo')).toBeDisabled();
  await expect(id(page, 'maped-redo')).toBeEnabled();
});

test('MAPED, Export and import: a Combat map leaves and enters as the text of a CombatMap GDR file', async ({
  page,
}) => {
  await page.goto('/?combat-simulator');
  const first = (await id(page, 'sim2-map-name').textContent())!;
  await id(page, 'sim2-edit-map').click();
  // Export: the Combat map shown, of either kind, as read-only text.
  await id(page, 'maped-export').click();
  await expect(id(page, 'maped-export-dialog')).toContainText('Export Combat map');
  const exported = await id(page, 'maped-export-text').inputValue();
  expect(exported).toContain('type: CombatMap');
  expect(exported).toContain(`name: ${first}`);
  await expect(id(page, 'maped-export-text')).toHaveAttribute('readonly', '');
  // The Escape key closes the dialog and leaves the screen open.
  await page.keyboard.press('Escape');
  await expect(id(page, 'maped-export-dialog')).toHaveCount(0);
  await expect(id(page, 'combat-simulator')).toBeVisible();

  // Import: a text that is not a CombatMap makes nothing, and the dialog says what is wrong with it.
  await id(page, 'maped-import').click();
  await expect(id(page, 'maped-import-dialog')).toContainText('Import Combat map');
  await expect(id(page, 'maped-import-ok')).toBeDisabled();
  await id(page, 'maped-import-text').fill(exported.replace('type: CombatMap', 'type: Weapon'));
  await id(page, 'maped-import-ok').click();
  await expect(id(page, 'maped-import-problem')).toHaveText('The text is a Weapon, not a CombatMap.');
  await expect(id(page, 'sim2-map-name')).toHaveText(first);
  // The text of a CombatMap GDR file makes a Custom Combat map with the name the text gives, made new, and shows it.
  await id(page, 'maped-import-text').fill(exported);
  await expect(id(page, 'maped-import-problem')).toHaveCount(0);
  await id(page, 'maped-import-ok').click();
  await expect(id(page, 'maped-import-dialog')).toHaveCount(0);
  await expect(id(page, 'sim2-map-name')).toHaveText(`${first} 2`);
  await expect(id(page, 'maped-name')).toBeEnabled();
  // What was imported is what was exported, but for its name.
  await id(page, 'maped-export').click();
  const again = await id(page, 'maped-export-text').inputValue();
  expect(again.split('\n').slice(3)).toEqual(exported.split('\n').slice(3));
  await id(page, 'maped-export-close').click();
  // GUI, Changed settings: the Custom Combat maps are a Global configuration setting. The Escape key never closes the
  // screen, so its close control shows the Main menu again.
  await id(page, 'combat-simulator-close').click();
  await id(page, 'open-settings').click();
  await id(page, 'changed-settings-toggle').click();
  await expect(id(page, 'changed-settings')).toContainText('Custom Combat maps: 1 Combat map (default none)');
});

/**
 * The text of a CombatMap GDR file as TCOMBAT, CombatMap, has it: a Combat map 10 Tiles wide and 4 high, with a nook of
 * two Tiles that has a Wall and a Door on its north side and a Wall on its west and on its east side, Sandbags on one
 * Tile, and the Starting area of each side in a row of its own.
 */
const DRAWN_MAP = [
  'id: yard',
  'type: CombatMap',
  'name: Yard',
  'width: 10',
  'height: 4',
  'edge_pieces:',
  '  W: { kind: wall }',
  '  D: { kind: door }',
  'north_edges:',
  "  - '..........'",
  "  - '....WD....'",
  "  - '..........'",
  "  - '..........'",
  "  - '..........'",
  'west_edges:',
  "  - '...........'",
  "  - '....W.W....'",
  "  - '...........'",
  "  - '...........'",
  'starting_areas:',
  "  - 'AAAAAAAA..'",
  "  - '..........'",
  "  - '..........'",
  "  - '..EEEEEEEE'",
  'objects:',
  '  - { kind: sandbags, x: 8, y: 1 }',
  '',
].join('\n');

/** Makes a Custom Combat map of the text of a CombatMap GDR file in the Map editor, which is open, and shows it. */
async function importMap(page: Page, text: string): Promise<void> {
  await id(page, 'maped-import').click();
  await id(page, 'maped-import-text').fill(text);
  await id(page, 'maped-import-ok').click();
  await expect(id(page, 'maped-import-dialog')).toHaveCount(0);
}

test('MAPED: a Combat map with its `edge_pieces` and its Tile objects is imported, changed, exported, kept, and fought on', async ({
  page,
}) => {
  await page.goto('/?combat-simulator');
  await expect(id(page, 'sim2-map-name')).toHaveText(/./);
  await id(page, 'sim2-edit-map').click();
  // Import: a text in the earlier format, which drew what each Tile holds as `tiles`, makes nothing.
  await id(page, 'maped-import').click();
  await id(page, 'maped-import-text').fill(DRAWN_MAP.replace('starting_areas:', 'tiles:'));
  await id(page, 'maped-import-ok').click();
  await expect(id(page, 'maped-import-problem')).toHaveText('Line 20: a CombatMap has no property "tiles".');
  await id(page, 'maped-import-cancel').click();
  // A text with the properties of a CombatMap makes a Custom Combat map, here a valid one.
  await importMap(page, DRAWN_MAP);
  await expect(id(page, 'sim2-map-name')).toHaveText('Yard');
  await expect(id(page, 'maped-checks').locator('li')).toHaveText([
    "Room to stand, Agents' side ✓",
    "Room to stand, Enemies' side ✓",
    'One ground ✓',
  ]);
  // Export: the text that was imported, with each character of an Edge beside its kind, and each Tile object.
  await id(page, 'maped-export').click();
  await expect(id(page, 'maped-export-text')).toHaveValue(DRAWN_MAP);
  await id(page, 'maped-export-close').click();
  // Size: 8 Tiles wide, the Sandbags in column 8 are dropped with their Tile, and the Starting area of the Enemies'
  // side loses 2 of its 8 Tiles. Undo brings both back.
  await id(page, 'maped-width').fill('8');
  await id(page, 'maped-resize').click();
  await expect(id(page, 'maped-check-roomToStand-enemies')).toHaveText(
    "Room to stand, Enemies' side: 6 of 8 Tiles",
  );
  await id(page, 'maped-export').click();
  expect(await id(page, 'maped-export-text').inputValue()).toContain('objects: []');
  await id(page, 'maped-export-close').click();
  await id(page, 'maped-undo').click();
  await expect(id(page, 'maped-check-roomToStand-enemies')).toHaveText("Room to stand, Enemies' side ✓");
  await id(page, 'maped-export').click();
  await expect(id(page, 'maped-export-text')).toHaveValue(DRAWN_MAP);
  await id(page, 'maped-export-close').click();
  // The Global configuration keeps it with the kind of each Tile object, so it outlasts the Session.
  await expect.poll(() => storedConfiguration(page)).toContain('\\"kind\\":\\"sandbags\\"');
  await page.reload();
  await expect(id(page, 'sim2-map-name')).toHaveText('Yard');
  // Try it: a Tactical combat is fought on it.
  await id(page, 'sim2-edit-map').click();
  await id(page, 'maped-try-it').click();
  await expect(id(page, 'map-editor')).toHaveCount(0);
  await expect(id(page, 'combat-phase')).toHaveText('Placement');
  await id(page, 'combat-begin').click();
  await expect(id(page, 'combat-time')).toHaveText('0 TU');
  await id(page, 'combat-replay-step-on-1').click();
  await expect(id(page, 'combat-time')).toHaveText('1 TU');
});
