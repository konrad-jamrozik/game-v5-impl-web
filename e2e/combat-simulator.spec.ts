/**
 * Browser tests of CSIM, the Combat simulator, and of PCAT, the Piece catalogue, which opens on it. The browser of the
 * tests offers no WebGL 2, so the Map view shows its message, and the rest of the screen works.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { selectCombatMap } from './combat-map.ts';
import { storedConfiguration } from './stored-configuration.ts';
import { DESIGNER_WINDOW } from './windows.ts';

test.use({ viewport: DESIGNER_WINDOW });

const id = (page: Page, testId: string) => page.getByTestId(testId);

test('CSIM, Opening the Combat simulator: its address shows the screen, which closes to the Main menu', async ({
  page,
}) => {
  await page.goto('/?combat-simulator');
  await expect(id(page, 'combat-simulator')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Combat simulator' })).toBeVisible();
  await expect(id(page, 'sim2-map-name')).toHaveText(/./);
  // Layout, Walls: walls are cut down when the screen opens, so the button offers to show them all.
  await expect(id(page, 'sim2-walls')).toContainText('Show all walls');
  await expect(id(page, 'sim2-reset-view')).toBeEnabled();
  await expect(id(page, 'map-legend')).toContainText("Starting area of the Enemies' side");
  // CSIM, Map view: the browser of the tests offers no WebGL 2, so the message stands in its place, and the rest of
  // the screen works.
  await expect(id(page, 'map-view-message')).toHaveText(
    'The Map view needs WebGL 2, which this browser does not offer.',
  );
  await id(page, 'sim2-walls').click();
  await expect(id(page, 'sim2-walls')).toContainText('Cut walls');
  // The W key presses the button.
  await page.keyboard.press('w');
  await expect(id(page, 'sim2-walls')).toContainText('Show all walls');
  // Layout: the legend opens expanded, and its heading and the L key collapse and expand it.
  await expect(id(page, 'map-legend-heading')).toHaveText('▾ Legend');
  await id(page, 'map-legend-heading').click();
  await expect(id(page, 'map-legend-entries')).toHaveCount(0);
  await expect(id(page, 'map-legend-heading')).toHaveText('▸ Legend');
  // View options: the screen opens as it was last left, once the Global configuration setting is stored.
  await expect.poll(() => storedConfiguration(page)).toContain('combatSimulatorViewOptions');
  await page.reload();
  await expect(id(page, 'map-legend-heading')).toHaveText('▸ Legend');
  await page.keyboard.press('l');
  await expect(id(page, 'map-legend-entries')).toBeVisible();
  await expect(id(page, 'map-legend-heading')).toHaveText('▾ Legend');
  // Layout, Screen limit: the checkbox sets the Screen limit.
  await expect(id(page, 'sim2-screen-limit')).not.toBeChecked();
  await id(page, 'sim2-screen-limit').check();
  await expect(page.locator('.screen-limited')).toHaveCount(1);
  await id(page, 'sim2-screen-limit').uncheck();
  await expect(page.locator('.screen-limited')).toHaveCount(0);
  await id(page, 'sim2-reset-view').click();
  await page.keyboard.press('q');
  await expect(id(page, 'combat-simulator')).toBeVisible();
  // The Escape key never closes the screen, and the close control shows the Main menu again, without the button,
  // which waits for its two settings.
  await page.keyboard.press('Escape');
  await expect(id(page, 'combat-simulator')).toBeVisible();
  await id(page, 'combat-simulator-close').click();
  await expect(id(page, 'new-campaign')).toBeVisible();
  await expect(id(page, 'combat-simulator')).toHaveCount(0);
  await expect(id(page, 'open-combat-simulator')).toHaveCount(0);
});

test('CSIM, View options: the screen opens again with the Combat map and the seed it was left with', async ({
  page,
}) => {
  await page.goto('/?combat-simulator');
  await selectCombatMap(page, 'Compound');
  await id(page, 'combat-seed').fill('41');
  await expect.poll(() => storedConfiguration(page)).toContain('\\"seed\\":\\"41\\"');
  await page.reload();
  await expect(id(page, 'sim2-map-name')).toHaveText('Compound');
  await expect(id(page, 'combat-seed')).toHaveValue('41');
});

test('CSIM, Both kinds of Combat: both have the same teams, Combat map, and seed, and the screen opens again with the kind it was left with', async ({
  page,
}) => {
  await page.goto('/?combat-simulator');
  await selectCombatMap(page, 'Motel');
  await id(page, 'combat-seed').fill('41');
  await id(page, 'combat-kind-quick').click();
  await expect(id(page, 'sim-map')).toHaveValue('motel');
  await expect(id(page, 'sim-seed')).toHaveValue('41');
  await id(page, 'combat-team-enemies').selectOption('raid_outpost');
  await expect(id(page, 'sim-map')).toHaveValue('forest_outpost');
  await expect.poll(() => storedConfiguration(page)).toContain('\\"combatKind\\":\\"quick\\"');
  await expect.poll(() => storedConfiguration(page)).toContain('\\"mapId\\":\\"forest_outpost\\"');
  await page.reload();
  await expect(id(page, 'quick-combat-simulator')).toBeVisible();
  await id(page, 'combat-kind-tactical').click();
  await expect(id(page, 'sim2-map-name')).toHaveText('Forest outpost');
  await expect(id(page, 'combat-team-enemies')).toHaveValue('raid_outpost');
  await expect(id(page, 'combat-seed')).toHaveValue('41');
  // While a Tactical combat is set up there is no way to the other kind.
  await id(page, 'combat-place').click();
  await expect(id(page, 'combat-begin')).toBeVisible();
  await expect(id(page, 'combat-kind-quick')).toHaveCount(0);
});

test('CSIM, Setup: the Odds of a Mission follow the teams, are told only once all of their Quick combats are over, and are the same for both kinds of Combat', async ({
  page,
}) => {
  await page.goto('/?combat-simulator');
  const odds = id(page, 'odds');
  const settledFor = async (enemies: string): Promise<string> => {
    await id(page, 'combat-team-enemies').selectOption(enemies);
    await expect(odds).toHaveAttribute('data-settled', 'true');
    return odds.innerText();
  };
  await id(page, 'combat-team-agents').selectOption('assault_team');
  const against = { few: await settledFor('apprehend_member'), many: await settledFor('raid_hq') };
  expect(against.many).not.toBe(against.few);
  await id(page, 'combat-kind-quick').click();
  // The Combat map of a Mission comes with its Enemies.
  expect(await settledFor('apprehend_member')).toBe(against.few);
  expect(await settledFor('raid_hq')).toBe(against.many);
  // They hang on no seed.
  await id(page, 'sim-new-seed').click();
  await expect(odds).toHaveAttribute('data-settled', 'true');
  expect(await odds.innerText()).toBe(against.many);
});

test('CSIM, Many Tactical combats: the two teams fight ten at each press, a change of the teams begins anew, and each is fought again on the screen by its seed', async ({
  page,
}) => {
  await page.goto('/?combat-simulator');
  await selectCombatMap(page, 'Motel');
  const enemies = id(page, 'combat-team-enemies');
  const won = id(page, 'many-combats-won');
  const seeds = id(page, 'many-combats-seeds');
  await enemies.selectOption('apprehend_member');
  await expect(won).toHaveText('–');
  await id(page, 'many-combats-more').click();
  await expect(won).toHaveText(/^\d+ of 10 Won$/, { timeout: 60_000 });
  const first = await won.innerText();
  // Nothing was fought against other Enemies yet, and what was fought is still known.
  await enemies.selectOption('raid_safehouse');
  await expect(won).toHaveText('–');
  await expect(seeds).toHaveCount(0);
  await enemies.selectOption('apprehend_member');
  await expect(won).toHaveText(first);
  await id(page, 'many-combats-more').click();
  await expect(won).toHaveText(/^\d+ of 20 Won$/, { timeout: 60_000 });
  const [, outcome = ''] = /^12: (\w+),/.exec(await seeds.locator('option[value="12"]').innerText()) ?? [];
  await seeds.selectOption('12');
  await expect(id(page, 'combat-seed')).toHaveValue('12');
  await id(page, 'combat-place').click();
  await id(page, 'combat-begin').click();
  await id(page, 'combat-speed').selectOption('16');
  await id(page, 'combat-play').click();
  await expect(id(page, 'combat-outcome')).toHaveText(new RegExp(`^${outcome} after `), { timeout: 60_000 });
});

test('CSIM, Map selection: a Combat map is used alone or with the Enemies of its Mission, and going back changes nothing', async ({
  page,
}) => {
  await page.goto('/?combat-simulator');
  await selectCombatMap(page, 'Suburban house');
  await expect(id(page, 'sim2-map-mission')).toHaveText('Raid safehouse');
  const enemies = id(page, 'combat-team-enemies').locator('option:checked');
  await expect(enemies).not.toHaveText('Raid safehouse');
  // The screen opens at the Combat map shown. While it is open, the keys of the simulator wait, and Escape goes back.
  await id(page, 'sim2-map').click();
  await expect(id(page, 'map-details')).toContainText('Suburban house');
  await id(page, 'map-card-motel').click();
  await expect(id(page, 'map-details')).toContainText('Apprehend member');
  await page.keyboard.press('m');
  await page.keyboard.press('Escape');
  await expect(id(page, 'map-selection')).toHaveCount(0);
  await expect(id(page, 'map-editor')).toHaveCount(0);
  await expect(id(page, 'sim2-map-name')).toHaveText('Suburban house');
  await id(page, 'sim2-map').click();
  await id(page, 'map-use-enemies').click();
  await expect(id(page, 'sim2-map-name')).toHaveText('Suburban house');
  await expect(enemies).toHaveText('Raid safehouse');
});

test('CSIM, Layout: the Look button and the Roofs button switch, and the screen opens again as both were left', async ({
  page,
}) => {
  await page.goto('/?combat-simulator');
  // Look, Roofs: the screen opens in the textured look with roofs shown. Walls are cut down as it opens, and no roof
  // is drawn then, so the Roofs button is disabled.
  await expect(id(page, 'sim2-look')).toContainText('Flat colours');
  await expect(id(page, 'sim2-roofs')).toContainText('Hide roofs');
  await expect(id(page, 'sim2-roofs')).toBeDisabled();
  await id(page, 'sim2-walls').click();
  await id(page, 'sim2-roofs').click();
  await expect(id(page, 'sim2-roofs')).toContainText('Show roofs');
  // The R key presses the Roofs button.
  await page.keyboard.press('r');
  await expect(id(page, 'sim2-roofs')).toContainText('Hide roofs');
  await page.keyboard.press('r');
  await expect(id(page, 'sim2-roofs')).toContainText('Show roofs');
  // The look of flat colours draws no roof, so the Roofs button is disabled in it.
  await id(page, 'sim2-look').click();
  await expect(id(page, 'sim2-look')).toContainText('Mono colours');
  await expect(id(page, 'sim2-roofs')).toBeDisabled();
  // The F key presses the Look button, which steps through the three looks: flat colours, mono colours, textured.
  await page.keyboard.press('f');
  await expect(id(page, 'sim2-look')).toContainText('Textures');
  await page.keyboard.press('f');
  await expect(id(page, 'sim2-look')).toContainText('Flat colours');
  await page.keyboard.press('f');
  await expect(id(page, 'sim2-look')).toContainText('Mono colours');
  // Crowns: apart from the roofs, and in every look; the Y key presses its button.
  await expect(id(page, 'sim2-crowns')).toContainText('Hide crowns');
  await expect(id(page, 'sim2-crowns')).toBeEnabled();
  await page.keyboard.press('y');
  await expect(id(page, 'sim2-crowns')).toContainText('Show crowns');
  await expect(id(page, 'sim2-roofs')).toContainText('Show roofs');
  // View options: the screen opens with the look, the roofs, and the Crowns as they were left, once all are stored.
  await expect.poll(() => storedConfiguration(page)).toContain('\\"look\\":\\"flat\\"');
  await expect.poll(() => storedConfiguration(page)).toContain('\\"roofsShown\\":false');
  await expect.poll(() => storedConfiguration(page)).toContain('\\"crownsShown\\":false');
  await page.reload();
  await expect(id(page, 'sim2-look')).toContainText('Mono colours');
  await expect(id(page, 'sim2-crowns')).toContainText('Show crowns');
  await id(page, 'sim2-look').click();
  await expect(id(page, 'sim2-look')).toContainText('Textures');
  await expect(id(page, 'sim2-roofs')).toContainText('Show roofs');
});

test('PCAT, Opening the Piece catalogue: its button and the C key open its panel in the place of the Combat panel, never beside the Map editor, and not from Place until the Tactical combat is dropped', async ({
  page,
}) => {
  await page.goto('/?combat-simulator');
  await expect(id(page, 'sim2-map-name')).toHaveText(/./);
  // The button reads what pressing it does.
  await expect(id(page, 'sim2-catalogue')).toContainText('Catalogue');
  await expect(id(page, 'sim2-catalogue')).not.toContainText('Close');
  await expect(id(page, 'piece-catalogue')).toHaveCount(0);
  await id(page, 'sim2-catalogue').click();
  await expect(id(page, 'sim2-catalogue')).toContainText('Close catalogue');
  // Its panel stands in the place of the Combat panel.
  await expect(id(page, 'piece-catalogue')).toBeVisible();
  await expect(id(page, 'combat-panel')).toHaveCount(0);
  // The C key presses the button.
  await page.keyboard.press('c');
  await expect(id(page, 'piece-catalogue')).toHaveCount(0);
  await expect(id(page, 'combat-panel')).toBeVisible();
  await page.keyboard.press('c');
  await expect(id(page, 'piece-catalogue')).toBeVisible();
  // The Map editor and the Piece catalogue are never open together: opening one closes the other.
  await id(page, 'sim2-edit-map').click();
  await expect(id(page, 'map-editor')).toBeVisible();
  await expect(id(page, 'piece-catalogue')).toHaveCount(0);
  await expect(id(page, 'sim2-catalogue')).not.toContainText('Close');
  await id(page, 'sim2-catalogue').click();
  await expect(id(page, 'piece-catalogue')).toBeVisible();
  await expect(id(page, 'map-editor')).toHaveCount(0);
  await expect(id(page, 'sim2-edit-map')).toContainText('Edit map');
  await id(page, 'sim2-catalogue').click();
  // The button is disabled from Place until the Tactical combat is dropped, and the C key opens nothing then.
  await id(page, 'combat-place').click();
  await expect(id(page, 'combat-phase')).toHaveText('Placement');
  await expect(id(page, 'sim2-catalogue')).toBeDisabled();
  await page.keyboard.press('c');
  await expect(id(page, 'piece-catalogue')).toHaveCount(0);
  await id(page, 'combat-back-to-setup').click();
  await expect(id(page, 'combat-setup')).toBeVisible();
  await expect(id(page, 'sim2-catalogue')).toBeEnabled();
});

test('PCAT, Panel: Show, the Kinds, Variant and Quarter turn, the Facts, Voxel outlines, Break, and Restore, and the view options hold what they were last set to', async ({
  page,
}) => {
  await page.goto('/?combat-simulator');
  await expect(id(page, 'sim2-map-name')).toHaveText(/./);
  await id(page, 'sim2-catalogue').click();
  // Show: a select of what the Map view shows, which opens at "One kind".
  await expect(id(page, 'pcat-show').locator('option')).toHaveText(['One kind', 'All kinds', 'Combat map']);
  await expect(id(page, 'pcat-show').locator('option:checked')).toHaveText('One kind');
  // Kinds: every PieceKind by its name, the Edge pieces first and then the Tile objects, each in the order of their
  // names. The list opens with the first selected.
  const kinds = await id(page, 'pcat-kinds').locator('[role="radio"]').allTextContents();
  // The Tile objects start where the order of the names starts again.
  const firstObject = kinds.findIndex(
    (name, index) => index > 0 && name.localeCompare(kinds[index - 1]!) < 0,
  );
  expect(firstObject).toBeGreaterThan(0);
  const inOrder = (names: readonly string[]): string[] =>
    [...names].sort((one, other) => one.localeCompare(other));
  expect(kinds.slice(0, firstObject)).toEqual(inOrder(kinds.slice(0, firstObject)));
  expect(kinds.slice(firstObject)).toEqual(inOrder(kinds.slice(firstObject)));
  expect(kinds.slice(0, firstObject)).toContain('Wall with window');
  expect(kinds.slice(firstObject)).toContain('Sedan');
  await expect(id(page, 'pcat-kinds').locator('[role="radio"]').first()).toHaveAttribute(
    'aria-checked',
    'true',
  );
  // The picture of a kind is drawn once the kind comes into view, so that the list opens at once.
  const rows = id(page, 'pcat-kinds').locator('[role="radio"]');
  const pictureOf = (row: Locator): Locator => row.locator('img.piece-picture');
  await expect(pictureOf(rows.first())).toHaveCount(1);
  await expect(pictureOf(rows.last())).toHaveCount(0);
  await rows.last().scrollIntoViewIfNeeded();
  await expect(pictureOf(rows.last())).toHaveCount(1);
  // What the Map view shows is "One kind", which has no Starting area, so the legend has nothing to name.
  await expect(id(page, 'map-legend')).toHaveCount(0);
  // Facts of an Edge piece that is a Door: its Movement and the kind it opens as.
  await id(page, 'pcat-kind-door').click();
  await expect(id(page, 'pcat-fact-name')).toHaveText('Door');
  await expect(id(page, 'pcat-fact-id')).toHaveText('door');
  await expect(id(page, 'pcat-fact-stands')).toHaveText('Edge piece');
  await expect(id(page, 'pcat-fact-movement')).toHaveText('Open');
  await expect(id(page, 'pcat-fact-sight')).toHaveText('Blocked');
  await expect(id(page, 'pcat-fact-shelters')).toHaveText('Yes');
  await expect(id(page, 'pcat-fact-opens-as')).toHaveText('Doorway');
  // An Edge piece is not turned.
  await expect(id(page, 'pcat-turn')).toHaveCount(0);
  // Facts of a Tile object: its size in Tiles, no Movement, its top, its Voxels, and each PieceMaterial of its parts.
  await id(page, 'pcat-kind-sedan').click();
  await expect(id(page, 'pcat-fact-stands')).toHaveText('Tile object, 5 by 2 Tiles');
  await expect(id(page, 'pcat-fact-movement')).toHaveCount(0);
  await expect(id(page, 'pcat-fact-opens-as')).toHaveCount(0);
  await expect(id(page, 'pcat-fact-top')).toHaveText(/^\d+ Voxels, \d\.\d\d m$/);
  await expect(id(page, 'pcat-fact-voxels')).toHaveText(/^[\d,]+ Voxels in [\d,]+ Voxel columns$/);
  await expect(id(page, 'pcat-materials')).toContainText('Car glass');
  await expect(id(page, 'pcat-materials').locator('li', { hasText: 'Tyre' })).toContainText('Stops a shot');
  // Variant and Quarter turn: the controls of the Map editor by those names, for the kind selected.
  await expect(id(page, 'pcat-variant').locator('option').first()).toHaveText('Standard');
  await id(page, 'pcat-variant').selectOption({ label: 'Navy' });
  const arrow = id(page, 'pcat-turn').locator('.quarter-turn-arrow');
  await expect(arrow).toHaveAttribute('data-turns', '0');
  await id(page, 'pcat-turn').click();
  await expect(arrow).toHaveAttribute('data-turns', '1');
  await page.keyboard.press('z');
  await expect(arrow).toHaveAttribute('data-turns', '2');
  // Voxel outlines: a checkbox, which opens off. Break: a select that opens at "Nothing", with "Small hole" and each
  // Explosive of the Game build by its name. Restore: a neutral button.
  await expect(id(page, 'pcat-outlines')).not.toBeChecked();
  const breaks = await id(page, 'pcat-break').locator('option').allTextContents();
  expect(breaks.slice(0, 2)).toEqual(['Nothing', 'Small hole']);
  expect(breaks).toContain('Frag grenade');
  await expect(id(page, 'pcat-break').locator('option:checked')).toHaveText('Nothing');
  await expect(id(page, 'pcat-restore')).toHaveText('Restore');
  // Variant and Quarter turn stand only while "One kind" is shown.
  await id(page, 'pcat-show').selectOption({ label: 'All kinds' });
  await expect(id(page, 'pcat-variant')).toHaveCount(0);
  await expect(id(page, 'pcat-turn')).toHaveCount(0);
  // "Combat map" shows the Combat map of the Combat map select, so the legend names its Starting areas.
  await id(page, 'pcat-show').selectOption({ label: 'Combat map' });
  await expect(id(page, 'map-legend-entries')).toContainText("Starting area of the Agents' side");

  // View options: the setting holds what the Show select, the Voxel outlines checkbox, and the Break select were last
  // set to, and the kind last selected. It does not hold whether the Piece catalogue is open.
  await id(page, 'pcat-outlines').check();
  await id(page, 'pcat-break').selectOption({ label: 'Small hole' });
  await expect.poll(() => storedConfiguration(page)).toContain('\\"catalogueShow\\":\\"combatMap\\"');
  await expect.poll(() => storedConfiguration(page)).toContain('\\"catalogueOutlines\\":true');
  await expect.poll(() => storedConfiguration(page)).toContain('\\"catalogueBreak\\":\\"smallHole\\"');
  await expect.poll(() => storedConfiguration(page)).toContain('\\"catalogueKind\\":\\"sedan\\"');
  await page.reload();
  await expect(id(page, 'sim2-map-name')).toHaveText(/./);
  await expect(id(page, 'piece-catalogue')).toHaveCount(0);
  await expect(id(page, 'combat-panel')).toBeVisible();
  await id(page, 'sim2-catalogue').click();
  await expect(id(page, 'pcat-show').locator('option:checked')).toHaveText('Combat map');
  await expect(id(page, 'pcat-outlines')).toBeChecked();
  await expect(id(page, 'pcat-break').locator('option:checked')).toHaveText('Small hole');
  await expect(id(page, 'pcat-kind-sedan')).toHaveAttribute('aria-checked', 'true');
});

/** CSIM, Fight, Time line: the time the Combat panel reads, in Time Units. */
async function combatTime(page: Page): Promise<number> {
  const line = (await id(page, 'combat-time').textContent()) ?? '';
  return Number(/^([\d.]+) TU/.exec(line)?.[1] ?? 'NaN');
}

/** Moves a slider to a value as a drag of its thumb does: the value is set, and the page hears of it. */
async function slide(page: Page, testId: string, value: number): Promise<void> {
  await id(page, testId).evaluate((slider, to) => {
    // The value is set as the browser sets it, past the setter by which the page tracks what it wrote itself.
    Reflect.set(HTMLInputElement.prototype, 'value', String(to), slider);
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

test('CSIM, Combat panel: a Tactical combat is set up, placed, run, steered, and ended, and its replay shows it', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto('/?combat-simulator');
  // A Combat map on which the two sides take a while to meet, so that the fight still goes on wherever a step needs it.
  await selectCombatMap(page, 'Compound');
  // CSIM, Setup: the Combat panel shows the rows of the two teams and Place. Layout, Run controls: they are not shown
  // before the fight.
  await expect(id(page, 'combat-setup')).toBeVisible();
  await expect(id(page, 'sim2-run')).toHaveCount(0);
  await expect(id(page, 'sim2-edit-map')).toBeEnabled();
  // Help dialog: the "?" opens it. No other key reaches the screen while it is open, e.g. the L key, which would
  // collapse the legend, and the Escape key, the close control, and a click on the Scrim each close it.
  await id(page, 'sim2-help').click();
  await expect(id(page, 'sim2-help-dialog')).toBeVisible();
  await page.keyboard.press('l');
  await page.keyboard.press('Escape');
  await expect(id(page, 'sim2-help-dialog')).toHaveCount(0);
  await expect(id(page, 'map-legend-entries')).toBeVisible();
  await id(page, 'sim2-help').click();
  await id(page, 'sim2-help-close').click();
  await expect(id(page, 'sim2-help-dialog')).toHaveCount(0);
  await id(page, 'sim2-help').click();
  await id(page, 'sim2-help-scrim').click({ position: { x: 4, y: 4 } });
  await expect(id(page, 'sim2-help-dialog')).toHaveCount(0);
  await expect(id(page, 'combat-setup')).toBeVisible();
  await expect(id(page, 'combat-setup-agents-1-archetype')).toBeVisible();
  await expect(id(page, 'combat-setup-enemies-1-archetype')).toBeVisible();
  await expect(id(page, 'combat-seed')).toHaveValue('1');
  await id(page, 'combat-place').click();
  // CSIM, Placement: the row of a Combatant selects it, and Rotate right and Rotate left turn it there and back.
  await expect(id(page, 'combat-phase')).toHaveText('Placement');
  // MAPED, Opening the Map editor: its button is disabled from Place until the Tactical combat is dropped.
  await expect(id(page, 'sim2-edit-map')).toBeDisabled();
  // Placement, Randomize: starts a Tactical combat of the same rows with the next seed, in Placement again.
  await id(page, 'combat-randomize').click();
  await expect(id(page, 'combat-phase')).toHaveText('Placement');
  await id(page, 'combat-row-agents-1').click();
  await expect(id(page, 'combat-selected-name')).toHaveText('Agent 1');
  const facing = (await id(page, 'combat-selected-facing').textContent()) ?? '';
  await id(page, 'combat-rotate-right').click();
  await expect(id(page, 'combat-selected-facing')).not.toHaveText(facing);
  await id(page, 'combat-rotate-left').click();
  await expect(id(page, 'combat-selected-facing')).toHaveText(facing);
  await id(page, 'combat-begin').click();
  // CSIM, Fight: the fight opens paused at the time 0, and "+1 TU" lets 1 Time Unit pass.
  await expect(id(page, 'combat-time')).toHaveText('0 TU');
  await expect(id(page, 'combat-play')).toHaveText(/^Play/);
  await expect(id(page, 'combat-log')).toContainText('0 · The fight begins');
  await id(page, 'combat-replay-step-on-1').click();
  await expect(id(page, 'combat-time')).toHaveText('1 TU');
  // Layout, Run controls, Restart combat: the Tactical combat again as it stood right after Begin.
  await id(page, 'combat-restart').click();
  await expect(id(page, 'combat-time')).toHaveText('0 TU');
  // Restart with new seed: the same Combatants with another seed, which the tooltip names.
  const rows = page.locator('.combat-row-name');
  const stood = await rows.allInnerTexts();
  const seeded = (await id(page, 'combat-restart').getAttribute('title')) ?? '';
  await id(page, 'combat-replay-step-on-1').click();
  await id(page, 'combat-restart-new-seed').click();
  await expect(id(page, 'combat-time')).toHaveText('0 TU');
  await expect(id(page, 'combat-restart')).not.toHaveAttribute('title', seeded);
  const newSeed = /\d+$/.exec((await id(page, 'combat-restart').getAttribute('title')) ?? '')?.[0];
  expect(await rows.allInnerTexts()).toEqual(stood);
  // Voxels: opens off, and the legend names the outlines while it is on.
  const legend = id(page, 'map-legend');
  await expect(id(page, 'sim2-voxels')).not.toBeChecked();
  const entries = await legend.innerText();
  await id(page, 'sim2-voxels').check();
  await expect(legend).not.toHaveText(entries);
  await id(page, 'sim2-voxels').uncheck();
  await id(page, 'combat-replay-step-on-1').click();
  await expect(id(page, 'combat-time')).toHaveText('1 TU');
  // Layout, View switches: each button presses what the Combat panel holds, and is marked while that is on.
  await expect(id(page, 'sim2-switches').locator('button')).toHaveCount(17);
  await id(page, 'sim2-switch-sight-lines').click();
  await expect(id(page, 'combat-sight-lines')).not.toBeChecked();
  await id(page, 'sim2-switch-sight-lines').click();
  await expect(id(page, 'combat-sight-lines')).toBeChecked();
  await expect(id(page, 'sim2-switch-sight-lines')).toHaveAttribute(
    'title',
    'Sight lines: on (G) · Alt+click: help',
  );
  // Help of one View switch: a click with the Alt key held opens it and presses nothing, and on "Show all" the whole.
  await id(page, 'sim2-switch-sight-lines').click({ modifiers: ['Alt'] });
  await expect(page.getByRole('dialog', { name: 'Help: Sight lines' })).toBeVisible();
  await expect(id(page, 'combat-sight-lines')).toBeChecked();
  await page.keyboard.press('Escape');
  await id(page, 'sim2-switch-all').click({ modifiers: ['Alt'] });
  await expect(id(page, 'sim2-help-marks')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(id(page, 'sim2-help-dialog')).toHaveCount(0);
  // The button of the Aim lines and the A key press their checkbox, which opens on.
  await expect(id(page, 'combat-aim-lines')).toBeChecked();
  await id(page, 'sim2-switch-aim-lines').click();
  await expect(id(page, 'combat-aim-lines')).not.toBeChecked();
  await expect(id(page, 'sim2-switch-aim-lines')).toHaveAttribute('title', /^Aim lines: off \(A\)/);
  await page.keyboard.press('a');
  await expect(id(page, 'combat-aim-lines')).toBeChecked();
  // Sight, Firing cone: the checkbox opens off, and its button and the S key press it.
  await expect(id(page, 'combat-spread-cone')).not.toBeChecked();
  await id(page, 'sim2-switch-spread-cone').click();
  await expect(id(page, 'combat-spread-cone')).toBeChecked();
  await page.keyboard.press('s');
  await expect(id(page, 'combat-spread-cone')).not.toBeChecked();
  // Layout: the close control stands in the first line, and the Panel button below it, so neither covers the other.
  const closeNow = (await id(page, 'combat-simulator-close').boundingBox())!;
  const panelBox = (await id(page, 'sim2-panel').boundingBox())!;
  expect(closeNow.y + closeNow.height).toBeLessThanOrEqual(panelBox.y);
  // Symbols, Health bars: the checkbox opens on, and its button and the B key press it.
  await expect(id(page, 'combat-health-bars')).toBeChecked();
  await id(page, 'sim2-switch-health-bars').click();
  await expect(id(page, 'combat-health-bars')).not.toBeChecked();
  await page.keyboard.press('b');
  await expect(id(page, 'combat-health-bars')).toBeChecked();
  // Symbols, Strain bars: the checkbox opens on, and its button and the D key press it.
  await expect(id(page, 'combat-strain-bars')).toBeChecked();
  await id(page, 'sim2-switch-strain-bars').click();
  await expect(id(page, 'combat-strain-bars')).not.toBeChecked();
  await page.keyboard.press('d');
  await expect(id(page, 'combat-strain-bars')).toBeChecked();
  // Sight, Show: the I key steps through its choices, of which only the first shows everything; and
  // Contacts: the checkbox opens on, and its button and the U key press it.
  await expect(id(page, 'combat-knowledge')).toHaveValue('everything');
  await page.keyboard.press('i');
  await expect(id(page, 'combat-knowledge')).toHaveValue('agents');
  await page.keyboard.press('i');
  await expect(id(page, 'combat-knowledge')).toHaveValue('enemies');
  await page.keyboard.press('i');
  await expect(id(page, 'combat-knowledge')).toHaveValue('everything');
  await expect(id(page, 'combat-contacts')).toBeChecked();
  await id(page, 'sim2-switch-contacts').click();
  await expect(id(page, 'combat-contacts')).not.toBeChecked();
  await page.keyboard.press('u');
  await expect(id(page, 'combat-contacts')).toBeChecked();
  // Symbols, Names: the checkbox opens off, and its button and the N key press it.
  await expect(id(page, 'combat-names')).not.toBeChecked();
  await id(page, 'sim2-switch-names').click();
  await expect(id(page, 'combat-names')).toBeChecked();
  await expect(id(page, 'sim2-switch-names')).toHaveAttribute('title', /^Names: on \(N\)/);
  await page.keyboard.press('n');
  await expect(id(page, 'combat-names')).not.toBeChecked();
  // Show all turns every other button on, then every one off, and then brings back what was on.
  const others = id(page, 'sim2-switches').locator('button:not([data-testid="sim2-switch-all"])');
  await id(page, 'sim2-switch-all').click();
  await expect(others.and(page.locator('[aria-pressed="true"]'))).toHaveCount(16);
  await id(page, 'sim2-switch-all').click();
  await expect(others.and(page.locator('[aria-pressed="false"]'))).toHaveCount(16);
  await id(page, 'sim2-switch-all').click();
  await expect(others.and(page.locator('[aria-pressed="false"]'))).toHaveCount(3);
  await expect(id(page, 'combat-names')).not.toBeChecked();
  // Orders by pointer: the checkbox opens off, so that a click on the Map view only selects.
  await expect(id(page, 'combat-orders-by-pointer')).not.toBeChecked();
  // Combatants: the heading of a side folds its rows away, and reads how many are Able to fight.
  // Fight: the headings of the Sides part and of the Selected Combatant part fold them away and show them again.
  await id(page, 'combat-fold-sides').click();
  await expect(id(page, 'combat-ai-agents')).toHaveCount(0);
  await id(page, 'combat-fold-sides').click();
  await expect(id(page, 'combat-ai-agents')).toHaveCount(1);
  await id(page, 'combat-fold-selected').click();
  await expect(id(page, 'combat-orders-by-pointer')).toHaveCount(0);
  await id(page, 'combat-fold-selected').click();
  await expect(id(page, 'combat-orders-by-pointer')).toHaveCount(1);
  await id(page, 'combat-fold-enemies').click();
  await expect(id(page, 'combat-fold-enemies')).toContainText('Able to fight');
  await expect(id(page, 'combat-row-enemies-1')).toHaveCount(0);
  await id(page, 'combat-fold-enemies').click();
  await expect(id(page, 'combat-row-enemies-1')).toBeVisible();
  // Sides: the line of a side marks AI while the Stances of its Combatants are left to the Tactical AI.
  await expect(id(page, 'combat-side-stance-agents-ai')).toHaveClass(/combat-marked/);
  // It has a button for each side to go round by among its Stance buttons, and reads how many Explosive tokens the side holds of those it
  // held at Begin.
  await expect(id(page, 'combat-side-stance-agents-flank-left')).toHaveText(/^Flank/);
  await expect(id(page, 'combat-explosive-tokens-agents')).toHaveText(/^Explosive tokens \d+ \/ \d+$/);
  // Layout, Panel: a narrow Combat panel holds only the name, the health, and the Task in a row, and a hidden one
  // leaves the Run controls in the row of controls. The P key presses the button.
  await expect(id(page, 'sim2-panel')).toContainText('Panel ›');
  await id(page, 'sim2-panel').click();
  await expect(id(page, 'sim2-panel')).toContainText('Panel »');
  await expect(id(page, 'combat-doing-agents-1')).toHaveCount(0);
  await page.keyboard.press('p');
  await expect(id(page, 'sim2-panel')).toContainText('Panel «');
  await expect(id(page, 'combat-panel')).toHaveCount(0);
  await expect(id(page, 'combat-time')).toHaveText('1 TU');
  await expect(id(page, 'combat-play')).toBeVisible();
  await id(page, 'sim2-panel').click();
  await expect(id(page, 'sim2-panel')).toContainText('Panel ›');
  await expect(id(page, 'combat-doing-agents-1')).toBeVisible();
  // Sight, Aim lines: the checkbox opens on.
  await expect(id(page, 'combat-aim-lines')).toBeChecked();
  // Symbols: the two checkboxes open on and the select at Tiles, and the T, X, and O keys press and step them. The
  // legend names the symbol of each Task and shows the Exposure symbol while they are shown.
  await expect(id(page, 'combat-task-symbols')).toBeChecked();
  await expect(id(page, 'combat-exposure-symbols')).toBeChecked();
  await expect(id(page, 'combat-go-to-marks')).toBeChecked();
  await expect(id(page, 'map-legend-tasks').locator('li')).toHaveText([
    'Advancing',
    'Overwatching',
    'Flanking',
    'Holding',
    'Falling back',
  ]);
  await expect(id(page, 'map-legend-exposure').locator('li')).toHaveCount(3);
  // The legend shows a Task symbol in each of its looks.
  await expect(id(page, 'map-legend-symbol-looks').locator('li')).toHaveCount(3);
  await page.keyboard.press('t');
  await expect(id(page, 'combat-task-symbols')).not.toBeChecked();
  await expect(id(page, 'map-legend-tasks')).toHaveCount(0);
  await page.keyboard.press('x');
  await expect(id(page, 'combat-exposure-symbols')).not.toBeChecked();
  await expect(id(page, 'map-legend-exposure')).toHaveCount(0);
  await id(page, 'combat-task-symbols').check();
  await id(page, 'combat-exposure-symbols').check();
  await page.keyboard.press('o');
  await expect(id(page, 'combat-go-to-marks')).not.toBeChecked();
  await id(page, 'sim2-switch-go-to-marks').click();
  await expect(id(page, 'combat-go-to-marks')).toBeChecked();
  await page.keyboard.press('0');
  await expect(id(page, 'combat-outlines')).not.toBeChecked();
  await id(page, 'sim2-switch-outlines').click();
  await expect(id(page, 'combat-outlines')).toBeChecked();
  // Symbols: the line above the Map view tells the Stance of each side, which is left to the Tactical AI, and the Plans
  // of a side that has them.
  await expect(id(page, 'sim2-side-stance-agents')).toHaveText('Advance AI');
  await expect(id(page, 'sim2-side-stance-agents').locator('svg')).toHaveAttribute('data-symbol', 'arrow');
  await expect(id(page, 'sim2-side-enemies')).toContainText("Enemies' side");
  await expect(id(page, 'sim2-side-plans-enemies')).toHaveText(/./);
  // Run controls: the key 6 selects the Speed 4× and lets the paused Tactical combat run, Play reads Pause meanwhile,
  // and the Backquote key pauses it.
  await page.keyboard.press('2');
  await expect(id(page, 'combat-speed')).toHaveValue('0.25');
  await expect(id(page, 'combat-play')).toHaveText(/^Pause/);
  await page.keyboard.press('6');
  await expect(id(page, 'combat-speed')).toHaveValue('4');
  await expect(id(page, 'combat-play')).toHaveText(/^Pause/);
  // The steps are there while it runs: those on from the latest moment are of 1 Tick and of 1 Time Unit alone.
  await expect(id(page, 'combat-replay-step-on-1')).toBeEnabled();
  await expect(id(page, 'combat-replay-step-on-1-tick')).toBeEnabled();
  await expect(id(page, 'combat-replay-step-on-10')).toBeDisabled();
  await expect.poll(() => combatTime(page), { timeout: 60_000 }).toBeGreaterThanOrEqual(12);
  await page.keyboard.press('Backquote');
  await expect(id(page, 'combat-play')).toHaveText(/^Play/);
  // Play lets it run, and Pause stops it.
  await id(page, 'combat-play').click();
  await expect(id(page, 'combat-play')).toHaveText(/^Pause/);
  await id(page, 'combat-play').click();
  await expect(id(page, 'combat-play')).toHaveText(/^Play/);
  const paused = await combatTime(page);
  await id(page, 'combat-replay-step-on-1').click();
  await expect.poll(() => combatTime(page)).toBeCloseTo(paused + 1, 5);
  // End and replay: an unfinished fight is taken back and on again, up to its latest moment and no further, and takes
  // no Tactical order while an earlier moment shows.
  await id(page, 'combat-replay-step-back-10').click();
  await expect(id(page, 'combat-rewound')).toBeVisible();
  await expect(id(page, 'combat-retreat')).toHaveCount(0);
  await id(page, 'combat-replay-step-on-100').click();
  await expect(id(page, 'combat-fight')).toBeVisible();
  expect(await combatTime(page)).toBeCloseTo(paused + 1, 5);
  // Play from an earlier moment stops at the latest one.
  await id(page, 'combat-replay-step-back-1').click();
  await expect(id(page, 'combat-rewound')).toBeVisible();
  await id(page, 'combat-play').click();
  await expect(id(page, 'combat-fight')).toBeVisible();
  await expect(id(page, 'combat-play')).toHaveText(/^Play/);
  expect(await combatTime(page)).toBeCloseTo(paused + 1, 5);
  // Selected Combatant: Cancel order makes the Order input that takes its Tactical order from the Combatant, which
  // the Tactical AI gave it, and a Stance button makes the Set Stance input for it alone.
  await expect(id(page, 'combat-selected-order')).not.toHaveText('No Tactical order');
  await id(page, 'combat-cancel-order').click();
  await expect(id(page, 'combat-selected-order')).toHaveText('No Tactical order');
  await expect(id(page, 'combat-log')).toContainText('Agent 1 is ordered: no order');
  await id(page, 'combat-stance-holdPosition').click();
  await expect(id(page, 'combat-stance-agents-1')).toHaveText('Hold position set');
  await expect(id(page, 'combat-log')).toContainText('Agent 1 is set to Hold position');
  // Sides: a Stance button of a side makes the Set Stance input for every Combatant of it.
  await id(page, 'combat-side-stance-enemies-holdPosition').click();
  await expect(id(page, 'combat-stance-enemies-1')).toHaveText('Hold position set');
  await expect(id(page, 'sim2-side-stance-enemies')).toHaveText('Hold position');
  await expect(id(page, 'sim2-side-stance-enemies').locator('svg')).toHaveAttribute('data-symbol', 'shield');
  // Retreat makes the Start retreat input, and the Tactical combat runs to its end.
  await id(page, 'combat-retreat').click();
  await expect(id(page, 'combat-retreating')).toBeVisible();
  await expect(id(page, 'sim2-side-agents')).toContainText('Retreating');
  await expect(id(page, 'combat-retreat')).toHaveText(/^Cancel retreat/);
  await id(page, 'combat-play').click();
  await expect(id(page, 'combat-ended')).toBeVisible({ timeout: 120_000 });
  // CSIM, End and replay: the Outcome line, and the replay at the time of its slider.
  await expect(id(page, 'combat-outcome')).toHaveText(/^Retreated after [\d,]+ TU$/);
  await expect(id(page, 'combat-shots-of-agents')).toHaveText(/^Agents' side: \d+ shots?, \d+ hits?$/);
  await slide(page, 'combat-replay-slider', 0);
  await expect(id(page, 'combat-replay-time')).toHaveText(/^0\.0\//);
  await expect(id(page, 'combat-doing-agents-1')).toHaveText('Waits');
  // The time before the Set Stance input: Agent 1 has the Stance it had then, and the one it was set soon after it,
  // when it is still Able to fight.
  await slide(page, 'combat-replay-slider', paused * 10);
  await expect(id(page, 'combat-stance-agents-1')).not.toHaveText('Hold position set');
  await slide(page, 'combat-replay-slider', (paused + 2) * 10);
  await expect(id(page, 'combat-stance-agents-1')).toHaveText(/ set$/);
  // Pressing a line of the Tactical log moves the slider to its time, and the arrow keys move it by 1 Time Unit.
  // Log lines: pressing a line that names a Combatant marks it, and pressing it again takes the mark away.
  const stanceLine = id(page, 'combat-log').getByRole('button', {
    name: /Agent 1 is set to Hold position/,
  });
  await stanceLine.click();
  await expect(stanceLine).toHaveAttribute('aria-pressed', 'true');
  await stanceLine.click();
  await expect(stanceLine).toHaveAttribute('aria-pressed', 'false');
  await id(page, 'combat-log-line-0').click();
  await expect(id(page, 'combat-replay-time')).toHaveText(/^0\.0\//);
  // The Tactical log reads the latest first, and at the start of the replay every later line is faded.
  await expect(id(page, 'combat-log').locator('li').first()).toHaveClass(/future/);
  await expect(id(page, 'combat-log').locator('li').last()).toHaveClass(/marked/);
  await expect(id(page, 'combat-replay-step-back-1')).toBeDisabled();
  await page.keyboard.press('ArrowRight');
  await expect(id(page, 'combat-replay-time')).toHaveText(/^1\.0\//);
  // Run controls: the ten buttons move the slider of the replay, by Time Units and by Ticks.
  await expect(id(page, 'combat-replay-steps').locator('button')).toHaveCount(10);
  await id(page, 'combat-replay-step-on-5-tick').click();
  await expect(id(page, 'combat-replay-time')).toHaveText(/^1\.5\//);
  await id(page, 'combat-replay-step-back-1-tick').click();
  await expect(id(page, 'combat-replay-time')).toHaveText(/^1\.4\//);
  await id(page, 'combat-replay-step-back-5-tick').click();
  await id(page, 'combat-replay-step-on-1-tick').click();
  await expect(id(page, 'combat-replay-time')).toHaveText(/^1\.0\//);
  await id(page, 'combat-replay-step-on-1').click();
  await expect(id(page, 'combat-replay-time')).toHaveText(/^2\.0\//);
  await id(page, 'combat-replay-step-back-1').click();
  await expect(id(page, 'combat-replay-time')).toHaveText(/^1\.0\//);
  // Log lines, Expand: the Tactical log part takes the whole Combat panel, and Collapse brings the others back.
  await id(page, 'combat-log-expand').click();
  await expect(id(page, 'combat-replay-slider')).toBeHidden();
  await expect(id(page, 'combat-log-expand')).toHaveText('Collapse');
  await id(page, 'combat-log-expand').click();
  await expect(id(page, 'combat-replay-slider')).toBeVisible();
  // Play plays the Tactical combat again from the time of the slider.
  await id(page, 'combat-play').click();
  await expect(id(page, 'combat-play')).toHaveText(/^Pause/);
  await expect(id(page, 'combat-replay-time')).not.toHaveText(/^1\.0\//);
  await id(page, 'combat-play').click();
  await expect(id(page, 'combat-play')).toHaveText(/^Play/);
  // New combat shows the setup with its rows as they were, and the Seed field holds the next whole number after the
  // seed that Restart with new seed drew. The Tactical combat is dropped, so the Map editor opens again.
  await id(page, 'combat-new').click();
  await expect(id(page, 'combat-setup')).toBeVisible();
  await expect(id(page, 'sim2-run')).toHaveCount(0);
  await expect(id(page, 'combat-setup-agents-1-archetype')).toBeVisible();
  await expect(id(page, 'combat-seed')).toHaveValue(String(Number(newSeed) + 1));
  await expect(id(page, 'sim2-edit-map')).toBeEnabled();
});

test('CSIM, End and replay: a Turn-based Tactical combat goes on and back by its Phases and by what one Combatant does', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto('/?combat-simulator');
  await expect(id(page, 'sim2-map-name')).toHaveText(/./);
  await id(page, 'combat-mode').selectOption('turnBased');
  await id(page, 'combat-place').click();
  await id(page, 'combat-begin').click();
  const phase = id(page, 'combat-round-phase');
  await expect(phase).toHaveText("Combat round 1 · Agents' phase");
  // The two controls of Phases, the one of a Combatant, and the four smallest steps of time; no greater ones.
  await expect(id(page, 'combat-replay-steps').locator('button')).toHaveCount(7);
  await expect(id(page, 'combat-replay-step-on-1-tick')).toBeEnabled();
  await expect(id(page, 'combat-replay-step-on-10')).toHaveCount(0);
  await expect(id(page, 'combat-phase-back')).toBeDisabled();
  // What the selected Combatant does next is finished at once, and the fight stays paused.
  await id(page, 'combat-row-agents-1').click();
  await id(page, 'combat-finish-action').click();
  await expect.poll(() => combatTime(page)).toBeGreaterThan(0);
  await expect(id(page, 'combat-play')).toHaveText(/^Play/);
  await id(page, 'combat-finish-phase').click();
  await expect(phase).toHaveText("Combat round 1 · Enemies' phase");
  await page.keyboard.press('End');
  await expect(phase).toHaveText("Combat round 2 · Agents' phase");
  // Back to the start of the Phase before, and on again to the latest moment.
  await id(page, 'combat-phase-back').click();
  await expect(id(page, 'combat-rewound')).toBeVisible();
  await expect(phase).toHaveText("Combat round 1 · Enemies' phase");
  await page.keyboard.press('Home');
  await expect(phase).toHaveText("Combat round 1 · Agents' phase");
  await expect(id(page, 'combat-replay-time')).toHaveText(/^0\.0\//);
  await id(page, 'combat-finish-action').click();
  await expect(id(page, 'combat-replay-time')).not.toHaveText(/^0\.0\//);
  await id(page, 'combat-finish-phase').click();
  await expect(phase).toHaveText("Combat round 1 · Enemies' phase");
  await id(page, 'combat-finish-phase').click();
  await expect(id(page, 'combat-fight')).toBeVisible();
  await expect(phase).toHaveText("Combat round 2 · Agents' phase");
});

test('CSIM, Setup: no Tactical combat is fought on a Combat map that is not valid', async ({ page }) => {
  await page.goto('/?combat-simulator');
  const first = (await id(page, 'sim2-map-name').textContent())!;
  // MAPED, Map controls, New: a new Custom Combat map holds nothing, so neither side has room to stand.
  await id(page, 'sim2-edit-map').click();
  await id(page, 'maped-new').click();
  await expect(id(page, 'sim2-map-name')).toHaveText('Custom map');
  // The Combat panel shows whenever the Map editor is closed.
  await expect(id(page, 'combat-panel')).toHaveCount(0);
  await id(page, 'sim2-edit-map').click();
  await expect(id(page, 'map-editor')).toHaveCount(0);
  await expect(id(page, 'combat-panel')).toBeVisible();
  await expect(id(page, 'sim2-edit-map')).toContainText('Edit map');
  await expect(id(page, 'combat-setup-message')).toHaveText(
    'This Combat map is not valid, so no Tactical combat is fought on it.',
  );
  await expect(id(page, 'combat-place')).toBeDisabled();
  // A valid Combat map can be fought on.
  await selectCombatMap(page, first);
  await expect(id(page, 'combat-setup-message')).toHaveCount(0);
  await id(page, 'combat-place').click();
  await expect(id(page, 'combat-placement')).toBeVisible();
});

test('CSIM, Setup: what a row and the Combatant archetypes tab set is still there after a reload, and the Combatant has it in the Tactical combat', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto('/?combat-simulator');
  await expect(id(page, 'sim2-map-name')).toHaveText(/./);
  // Teams: Add and Remove, and a Combatant archetype, which fills its row again when it is selected.
  const rows = id(page, 'combat-setup-agents').locator('tbody tr');
  const count = await rows.count();
  await id(page, 'combat-add-agents').click();
  await expect(rows).toHaveCount(count + 1);
  await id(page, `combat-remove-agents-${count + 1}`).click();
  await expect(rows).toHaveCount(count);
  const weapon = id(page, 'combat-setup-agents-1-weapon');
  await weapon.selectOption('shotgun');
  await id(page, 'combat-setup-agents-1-archetype').selectOption('elite');
  await expect(weapon).toHaveValue('augmented_rifle');
  // Explosives: a field holds a whole number from 0 to 9: a digit typed after the one it holds takes its place, and a
  // field without a digit holds 0.
  const rocket = id(page, 'combat-setup-agents-1-rocket');
  await rocket.fill('25');
  await expect(rocket).toHaveValue('5');
  await rocket.fill('');
  await expect(rocket).toHaveValue('0');
  await rocket.fill('9');
  // Combatant archetypes: the level of all of a kind is a value of the Variant that is tried.
  await id(page, 'combat-setup-tab-archetypes').click();
  const level = id(page, 'value-enemy_archetypes.elite.level');
  const given = await level.inputValue();
  await level.fill('9.5');
  await level.press('Enter');
  // The screen opens again with both.
  await expect.poll(() => storedConfiguration(page)).toContain('\\"level\\":9.5');
  await page.reload();
  await expect(id(page, 'combat-setup-agents-1-archetype')).toHaveValue('elite');
  await expect(rocket).toHaveValue('9');
  // Place: the Combatant is named after their Combatant archetype, and has the Health of the level in the tab.
  await id(page, 'combat-place').click();
  await id(page, 'combat-row-agents-1').click();
  await expect(id(page, 'combat-selected-name')).toHaveText('Elite 1');
  await expect(id(page, 'combat-health-agents-1')).toContainText('95 / 95');
  // Back to the level of the game: Reset all.
  await id(page, 'combat-back-to-setup').click();
  await id(page, 'combat-setup-tab-archetypes').click();
  await expect(level).toHaveValue('9.5');
  await id(page, 'values-reset-all').click();
  await expect(level).toHaveValue(given);
});

test('CSIM, Selected Combatant: a button for each Explosive it carries marks it for a Use explosive by pointer, with the readout of its Blast', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto('/?combat-simulator');
  await expect(id(page, 'sim2-map-name')).toHaveText(/./);
  const explosives = ['frag_grenade', 'incendiary_grenade', 'stun_grenade', 'rocket', 'c4_charge'];
  for (const explosive of explosives) {
    await id(page, `combat-setup-agents-1-${explosive}`).fill('2');
  }
  await id(page, 'combat-place').click();
  await id(page, 'combat-row-agents-1').click();
  await id(page, 'combat-begin').click();
  await expect(id(page, 'combat-time')).toHaveText('0 TU');
  const row = id(page, 'combat-explosive-buttons');
  await expect(row.locator('button')).toHaveCount(explosives.length);
  const button = (explosive: string) => id(page, `combat-explosive-button-${explosive}`);
  const readout = id(page, 'combat-blast-readout');
  /** The button of one Explosive is marked, or none is, and the readout stands while one is. */
  const expectMarked = async (marked: string | null): Promise<void> => {
    await expect(row.locator('.combat-marked')).toHaveCount(marked === null ? 0 : 1);
    await expect(readout).toHaveCount(marked === null ? 0 : 1);
    if (marked !== null) {
      await expect(button(marked)).toHaveClass(/combat-marked/);
    }
  };
  await expectMarked(null);
  // A button of an Explosive that is not set marks it for a Use explosive by pointer, and gives no Tactical order.
  await button('frag_grenade').click();
  await expectMarked('frag_grenade');
  await expect(readout).not.toHaveClass(/tone-warning/);
  await expect(id(page, 'combat-log')).not.toContainText('is ordered');
  // Pressing it again takes the mark away, and the readout with it.
  await button('frag_grenade').click();
  await expectMarked(null);
  // Where the rules would not let the Explosive be sent there, the readout says why, in Warning: a launched
  // Explosive is sent to another Tile than the one its Combatant stands on.
  await button('rocket').click();
  await expectMarked('rocket');
  await expect(readout).toHaveClass(/tone-warning/);
  // Another button marks its Explosive in place of the one marked.
  await button('incendiary_grenade').click();
  await expectMarked('incendiary_grenade');
  // The Escape key takes the mark away before it deselects anything, then deselects, and leaves the screen open.
  await page.keyboard.press('Escape');
  await expectMarked(null);
  await expect(id(page, 'combat-selected-name')).toHaveText('Agent 1');
  await page.keyboard.press('Escape');
  await expect(row).toHaveCount(0);
  await expect(id(page, 'combat-simulator')).toBeVisible();
  // The mark goes with another selection.
  await id(page, 'combat-row-agents-1').click();
  await button('rocket').click();
  await expectMarked('rocket');
  await id(page, 'combat-row-agents-2').click();
  await expect(id(page, 'combat-selected-name')).toHaveText('Agent 2');
  await expectMarked(null);
});

test('CSIM, Selected Combatant: the three Step type buttons set the Step type that a Go to by pointer names', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto('/?combat-simulator');
  await expect(id(page, 'sim2-map-name')).toHaveText(/./);
  await id(page, 'combat-place').click();
  await id(page, 'combat-row-agents-1').click();
  await id(page, 'combat-begin').click();
  await expect(id(page, 'combat-time')).toHaveText('0 TU');
  await expect(id(page, 'combat-selected-name')).toHaveText('Agent 1');
  // Three buttons, each named by its Step type, and the Standard step is in force when the screen opens.
  const labels = { cautious: 'Cautious step', standard: 'Standard step', sprint: 'Sprint step' } as const;
  const stepTypes = Object.keys(labels) as (keyof typeof labels)[];
  const expectMarked = async (marked: keyof typeof labels): Promise<void> => {
    for (const stepType of stepTypes) {
      const button = id(page, `combat-step-type-${stepType}`);
      await (stepType === marked
        ? expect(button).toHaveClass(/combat-marked/)
        : expect(button).not.toHaveClass(/combat-marked/));
    }
  };
  for (const stepType of stepTypes) {
    await expect(id(page, `combat-step-type-${stepType}`)).toHaveText(labels[stepType]);
    await expect(id(page, `combat-step-type-${stepType}`)).toBeEnabled();
  }
  await expectMarked('standard');
  // They stand under the Stance buttons and Cancel order, in the Selected Combatant part.
  const cancel = (await id(page, 'combat-cancel-order').boundingBox())!;
  for (const stepType of stepTypes) {
    const box = (await id(page, `combat-step-type-${stepType}`).boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(cancel.y + cancel.height);
  }
  // A button puts its Step type in force for the next Go to by pointer, and gives no Tactical order itself: the
  // Tactical AI gave Agent 1 the one it has, and the Tactical log holds no Order input.
  await id(page, 'combat-replay-step-on-1').click();
  await expect(id(page, 'combat-time')).toHaveText('1 TU');
  const order = (await id(page, 'combat-selected-order').textContent()) ?? '';
  expect(order).not.toMatch(/by hand$/);
  for (const stepType of ['sprint', 'cautious', 'standard', 'sprint'] as const) {
    await id(page, `combat-step-type-${stepType}`).click();
    await expectMarked(stepType);
  }
  await expect(id(page, 'combat-selected-order')).toHaveText(order);
  await expect(id(page, 'combat-log')).not.toContainText('is ordered');
  // The Step type in force is that of the screen, whichever Combatant is selected.
  await id(page, 'combat-row-agents-2').click();
  await expect(id(page, 'combat-selected-name')).toHaveText('Agent 2');
  await expectMarked('sprint');
  // The heading of the part folds the buttons away with it.
  await id(page, 'combat-fold-selected').click();
  await expect(id(page, 'combat-step-type-sprint')).toHaveCount(0);
  await expect.poll(() => storedConfiguration(page)).toContain('\\"selectedFolded\\":true');
  await id(page, 'combat-fold-selected').click();
  await expectMarked('sprint');
  // It is the Standard step again when the screen opens again. The fold is stored a moment after its click, so the
  // reload waits for it.
  await expect.poll(() => storedConfiguration(page)).toContain('\\"selectedFolded\\":false');
  await page.reload();
  await expect(id(page, 'sim2-map-name')).toHaveText(/./);
  await id(page, 'combat-place').click();
  await id(page, 'combat-begin').click();
  await expectMarked('standard');
});

test('CSIM, Selected Combatant: a button for each Shot type of its Weapon handling sets the Shot type that a Shoot by pointer names', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto('/?combat-simulator');
  await expect(id(page, 'sim2-map-name')).toHaveText(/./);
  // Agent 1 carries a Shotgun, whose Weapon handling offers the Hip shot and the Snap shot, and Agent 2 a Rifle,
  // whose Weapon handling offers the Aimed shot and the Burst as well.
  await id(page, 'combat-setup-agents-1-weapon').selectOption('shotgun');
  await id(page, 'combat-setup-agents-2-weapon').selectOption('rifle');
  await id(page, 'combat-place').click();
  await id(page, 'combat-row-agents-2').click();
  await id(page, 'combat-begin').click();
  await expect(id(page, 'combat-time')).toHaveText('0 TU');
  await expect(id(page, 'combat-selected-name')).toHaveText('Agent 2');
  const buttons = id(page, 'combat-shot-types').locator('button');
  const expectMarked = async (marked: string): Promise<void> => {
    await expect(id(page, 'combat-shot-types').locator('.combat-marked')).toHaveText([marked]);
  };
  // One button for each Shot type that the Weapon handling of the Combatant offers, each named by its Shot type, and
  // Strike as the last, and the Snap shot is in force when the screen opens.
  await expect(buttons).toHaveText(['Hip shot', 'Snap shot', 'Aimed shot', 'Burst', 'Strike']);
  await expectMarked('Snap shot');
  // They stand under the Step type buttons, in the Selected Combatant part.
  const stepTypes = (await id(page, 'combat-step-type-standard').boundingBox())!;
  const shotTypes = (await id(page, 'combat-shot-types').boundingBox())!;
  expect(shotTypes.y).toBeGreaterThanOrEqual(stepTypes.y + stepTypes.height);
  // A button puts its Shot type in force for the next Shoot by pointer, and gives no Tactical order itself.
  await id(page, 'combat-shot-type-burst').click();
  await expectMarked('Burst');
  // Strike is marked in place of the Shot type in force, until a Shot type is pressed.
  await id(page, 'combat-strike').click();
  await expectMarked('Strike');
  await id(page, 'combat-shot-type-burst').click();
  await expectMarked('Burst');
  await expect(id(page, 'combat-log')).not.toContainText('is ordered');
  // The Weapon handling of Agent 1 does not offer the Burst, so the Snap shot is in force while it is selected.
  await id(page, 'combat-row-agents-1').click();
  await expect(id(page, 'combat-selected-name')).toHaveText('Agent 1');
  await expect(buttons).toHaveText(['Hip shot', 'Snap shot', 'Strike']);
  await expectMarked('Snap shot');
  // The Burst is in force again for a Combatant whose Weapon handling offers it.
  await id(page, 'combat-row-agents-2').click();
  await expectMarked('Burst');
  // A Shot type that both offer is in force whichever of them is selected.
  await id(page, 'combat-shot-type-hipShot').click();
  await id(page, 'combat-row-agents-1').click();
  await expectMarked('Hip shot');
  // The heading of the part folds the buttons away with it.
  await id(page, 'combat-fold-selected').click();
  await expect(id(page, 'combat-shot-types')).toHaveCount(0);
  await expect.poll(() => storedConfiguration(page)).toContain('\\"selectedFolded\\":true');
  await id(page, 'combat-fold-selected').click();
  await expectMarked('Hip shot');
  // It is the Snap shot again when the screen opens again. The fold is stored a moment after its click, so the
  // reload waits for it.
  await expect.poll(() => storedConfiguration(page)).toContain('\\"selectedFolded\\":false');
  await page.reload();
  await expect(id(page, 'sim2-map-name')).toHaveText(/./);
  await id(page, 'combat-place').click();
  await id(page, 'combat-row-agents-2').click();
  await id(page, 'combat-begin').click();
  await expectMarked('Snap shot');
});

test('CSIM, Selected Combatant: Kneel and the four Lean buttons each give the Face that changes the body of the Combatant', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto('/?combat-simulator');
  await expect(id(page, 'sim2-map-name')).toHaveText(/./);
  await id(page, 'combat-place').click();
  await id(page, 'combat-row-agents-1').click();
  await id(page, 'combat-begin').click();
  await expect(id(page, 'combat-time')).toHaveText('0 TU');
  await expect(id(page, 'combat-selected-name')).toHaveText('Agent 1');
  const directions = ['north', 'east', 'south', 'west'] as const;
  const marked = id(page, 'combat-body').locator('.combat-marked');
  /** Lets 1 Time Unit pass at a time until the screen shows what is expected. */
  const stepUntil = async (shown: () => Promise<void>): Promise<void> => {
    await expect(async () => {
      await id(page, 'combat-replay-step-on-1').click();
      await shown();
    }).toPass({ timeout: 60_000 });
  };
  // Five buttons under the Shot type buttons: Kneel, and a Lean button for each direction. None is marked, and the
  // part reads nothing of the body of a Combatant that neither kneels nor leans, and no Unsteadiness of 1.
  await expect(id(page, 'combat-body').locator('button')).toHaveText([
    'Kneel',
    'Lean north',
    'Lean east',
    'Lean south',
    'Lean west',
  ]);
  await expect(marked).toHaveCount(0);
  await expect(id(page, 'combat-selected-body')).toHaveCount(0);
  await expect(id(page, 'combat-selected-steadiness')).toHaveCount(0);
  const shotTypes = (await id(page, 'combat-shot-types').boundingBox())!;
  const body = (await id(page, 'combat-body').boundingBox())!;
  expect(body.y).toBeGreaterThanOrEqual(shotTypes.y + shotTypes.height);
  // A Lean button is disabled where the rules allow no Lean out that way from the Tile of the Combatant, and its
  // tooltip says so. Some Combatant stands at such a Tile, e.g. at the rim of the Combat map.
  let disabled = 0;
  for (const row of await page.locator('[data-testid^="combat-row-"]').all()) {
    await row.click();
    for (const direction of directions) {
      const button = id(page, `combat-body-${direction}`);
      if (await button.isDisabled()) {
        disabled += 1;
        await expect(button).toHaveAttribute(
          'title',
          `The rules allow no Lean out to the ${direction} from this Tile`,
        );
      }
    }
  }
  expect(disabled).toBeGreaterThan(0);
  await id(page, 'combat-row-agents-1').click();
  // Neither side is left to the Tactical AI, so that Agent 1 does only what its buttons order.
  await id(page, 'combat-ai-agents').uncheck();
  await id(page, 'combat-ai-enemies').uncheck();
  // Kneel makes the Order input that gives the Face with the Facing of the Combatant, in which it is Kneeling.
  await id(page, 'combat-body-kneel').click();
  await expect(id(page, 'combat-selected-order')).toHaveText(/^Face [a-z-]+, Kneeling by hand$/);
  await expect(id(page, 'combat-log')).toContainText(/Agent 1 is ordered: Face [a-z-]+, Kneeling/);
  // A Lean button pressed before that Face is carried out adds its Lean to it.
  let lean: (typeof directions)[number] | null = null;
  for (const direction of directions) {
    if (lean === null && (await id(page, `combat-body-${direction}`).isEnabled())) {
      lean = direction;
    }
  }
  expect(lean).not.toBeNull();
  await id(page, `combat-body-${lean}`).click();
  await expect(id(page, 'combat-selected-order')).toHaveText(
    new RegExp(`^Face [a-z-]+, Kneeling, Lean ${lean} by hand$`),
  );
  // The Combatant kneels and leans out. Once it has, the part reads both, Kneel reads Stand up, and it and the button
  // of the Lean are marked.
  await stepUntil(async () => {
    await expect(id(page, 'combat-selected-body')).toContainText(`Kneeling · Lean ${lean}`, {
      timeout: 500,
    });
  });
  await expect(marked).toHaveText(['Stand up', `Lean ${lean}`]);
  // The marked Lean button takes the Lean away, and Stand up ends the Kneeling.
  await id(page, `combat-body-${lean}`).click();
  await expect(id(page, 'combat-selected-order')).toHaveText(/^Face [a-z-]+, Kneeling by hand$/);
  await id(page, 'combat-body-kneel').click();
  await expect(id(page, 'combat-selected-order')).toHaveText(/^Face [a-z-]+ by hand$/);
  await stepUntil(async () => {
    await expect(id(page, 'combat-selected-body')).toHaveCount(0, { timeout: 500 });
  });
  await expect(marked).toHaveCount(0);
  await expect(id(page, 'combat-body-kneel')).toHaveText('Kneel');
  // The part reads the Unsteadiness of a Combatant while it is above 1, e.g. while it makes a Step that is not a
  // Cautious step, which the Tactical AI has Agent 1 make once it plays its side again.
  await id(page, 'combat-ai-agents').check();
  await stepUntil(async () => {
    await expect(id(page, 'combat-selected-steadiness')).toHaveText(/Unsteadiness ×\d+\.\d\d$/, {
      timeout: 500,
    });
  });
  // The heading of the part folds the buttons away with it.
  await id(page, 'combat-fold-selected').click();
  await expect(id(page, 'combat-body')).toHaveCount(0);
});

test('CSIM, PoV view: the Combatant menu opens it on a Combatant and closes it, and it shows the selected one', async ({
  page,
}) => {
  await page.goto('/?combat-simulator');
  await expect(id(page, 'sim2-map-name')).toHaveText(/./);
  await id(page, 'combat-place').click();
  await id(page, 'combat-begin').click();
  await expect(id(page, 'combat-time')).toHaveText('0 TU');
  const menu = id(page, 'combatant-menu');
  const view = id(page, 'pov-view');
  const first = id(page, 'combat-row-agents-1');
  const second = id(page, 'combat-row-agents-2');
  const opponent = id(page, 'combat-row-enemies-1');
  const nameOf = (row: Locator): Promise<string> => row.locator('.combat-row-name').innerText();
  // The menu closes on a press anywhere else, and on the Escape key, which then leaves the Selection as it is.
  await first.click();
  await second.click({ button: 'right' });
  await expect(menu).toContainText(await nameOf(second));
  await id(page, 'combat-time').click();
  await expect(menu).toHaveCount(0);
  await second.click({ button: 'right' });
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  // Its entry PoV selects its Combatant and opens the PoV view on that one.
  await second.click({ button: 'right' });
  await id(page, 'combatant-menu-pov').click();
  await expect(menu).toHaveCount(0);
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await expect(view).toContainText(await nameOf(second));
  await expect(id(page, 'combat-pov')).toBeChecked();
  await id(page, 'pov-view-aim-circles').click();
  await expect(id(page, 'pov-view-aim-circles')).toHaveAttribute('aria-pressed', 'true');
  await expect(id(page, 'pov-view-legend')).toHaveCount(0);
  await id(page, 'pov-view-line-of-fire').click();
  await expect(id(page, 'pov-view-legend').locator('li')).toHaveCount(4);
  // Selecting another Combatant shows that one, and the entry then closes the PoV view.
  await opponent.click();
  await expect(view).toContainText(await nameOf(opponent));
  await opponent.click({ button: 'right' });
  await id(page, 'combatant-menu-pov').click();
  await expect(view).toHaveCount(0);
  await expect(id(page, 'combat-pov')).not.toBeChecked();
  // The Z key opens it as well. With no Combatant selected it says why it shows none.
  await page.keyboard.press('z');
  await expect(view).toContainText(await nameOf(opponent));
  await page.keyboard.press('Escape');
  await expect(opponent).toHaveAttribute('aria-pressed', 'false');
  await expect(id(page, 'pov-view-message')).toBeVisible();
  await id(page, 'pov-view-close').click();
  await expect(view).toHaveCount(0);
});
