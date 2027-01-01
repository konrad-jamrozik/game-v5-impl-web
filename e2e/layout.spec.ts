/**
 * VIS, Reference window, and Tools of the Game designer: in the window for which a screen is designed, it does not scroll
 * sideways, and no heading, label, or button of it wraps onto a second line. Only a browser lays a screen out, so this is
 * a browser test: it walks every screen and state of one Campaign of the showcase preset, as the capture script does, and
 * then every simulator, and looks at the layout of each.
 */
import { expect, test, type Page } from '@playwright/test';
import { ATTRIBUTES } from '../src/engine/index.ts';
import { campaignWithMission } from './campaigns.ts';
import { autoResolveMission } from './missions-dialog.ts';
import { openView } from './open-view.ts';
import { DESIGNER_WINDOW, REFERENCE_WINDOW } from './windows.ts';

test.use({ viewport: REFERENCE_WINDOW });

const id = (page: Page, testId: string) => page.getByTestId(testId);
const view = (page: Page, viewId: string) => id(page, `view-${viewId}`);

/**
 * Runs in the page: what of the layout as it stands does not fit the window, one line each; empty when it fits.
 * - A region that scrolls sideways: its content is wider than it is.
 * - A page wider than the window.
 * - A heading, a label, a table header, or a button whose own text takes more than one line.
 */
function layoutProblems(): string[] {
  const describe = (element: Element): string => {
    const parts: string[] = [];
    let node: Element | null = element;
    for (let depth = 0; node !== null && node !== document.body && depth < 4; depth += 1) {
      const testId = node.getAttribute('data-testid');
      const classes = typeof node.className === 'string' ? node.className.trim().split(/\s+/).join('.') : '';
      parts.unshift(
        testId === null
          ? `${node.tagName.toLowerCase()}${classes === '' ? '' : `.${classes}`}`
          : `[${testId}]`,
      );
      if (testId !== null) {
        break;
      }
      node = node.parentElement;
    }
    return parts.join(' > ');
  };
  const linesOf = (element: Element): number => {
    const tops = new Set<number>();
    for (const child of element.childNodes) {
      if (child.nodeType === Node.TEXT_NODE && (child.textContent ?? '').trim() !== '') {
        const range = document.createRange();
        range.selectNodeContents(child);
        for (const rect of range.getClientRects()) {
          tops.add(Math.round(rect.top / 4));
        }
      }
    }
    return tops.size;
  };
  const problems: string[] = [];
  const pageOverflow = document.documentElement.scrollWidth - window.innerWidth;
  if (pageOverflow > 0) {
    problems.push(`the page is ${pageOverflow} px wider than the window`);
  }
  for (const element of document.querySelectorAll('body *')) {
    const box = element.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) {
      continue;
    }
    const style = getComputedStyle(element);
    const over = element.scrollWidth - element.clientWidth;
    if (over > 1 && (style.overflowX === 'auto' || style.overflowX === 'scroll')) {
      problems.push(`${describe(element)} scrolls sideways by ${over} px`);
    }
    const oneLine =
      style.fontFamily.includes('Condensed') || element.tagName === 'TH' || element.tagName === 'BUTTON';
    if (oneLine && linesOf(element) > 1) {
      problems.push(`${describe(element)} wraps: "${(element.textContent ?? '').trim().slice(0, 60)}"`);
    }
  }
  return problems;
}

/** Looks at the screen as it stands, once its fonts are loaded, and fails with every problem of its layout. */
async function expectFits(page: Page, screen: string): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  expect(await page.evaluate(layoutProblems), `the layout of ${screen} in its window`).toEqual([]);
}

/** The Agents the open Deploy table lets the Player check, in its order. */
async function deployable(page: Page): Promise<string[]> {
  const result: string[] = [];
  for (const box of await page.locator('[data-testid^="deploy-pick-"]').all()) {
    if (await box.isEnabled()) {
      result.push(((await box.getAttribute('data-testid')) ?? '').slice('deploy-pick-'.length));
    }
  }
  return result;
}

test('every screen of the Campaign screen fits the Reference window', async ({ page }) => {
  await page.goto('/');
  await id(page, 'advanced-options').click();
  await id(page, 'preset-select').selectOption('showcase');
  await id(page, 'seed-input').fill('layout');
  await id(page, 'new-campaign').click();
  await expect(id(page, 'turn')).toBeVisible({ timeout: 60_000 });
  // TSUM, Special events: the welcome stands over the Campaign just created.
  await expect(id(page, 'special-event')).toBeVisible();
  await expectFits(page, 'the welcome Special event');
  await id(page, 'special-event-continue').click();
  // TUTOR, Tutorial intro: it follows the welcome while Tutorials on is true, and its page never scrolls.
  await expect(id(page, 'special-event')).toHaveAttribute('data-trigger', 'tutorial_intro');
  await expectFits(page, 'the Tutorial intro');
  await id(page, 'special-event-continue').click();
  await expect(id(page, 'special-event')).toHaveCount(0);
  await expectFits(page, 'the Campaign screen');

  // CSCR, Autopilot controls: shown by default; expanded, One action and Turn actions share one row of the Side
  // panel.
  await id(page, 'autopilot-toggle').click();
  await expect(id(page, 'autopilot-turn')).toBeVisible();
  await expectFits(page, 'the expanded Autopilot controls');
  const singleBox = await id(page, 'autopilot-single').boundingBox();
  const turnBox = await id(page, 'autopilot-turn').boundingBox();
  expect(Math.round(turnBox?.y ?? -1), 'Turn actions on the row of One action').toBe(
    Math.round(singleBox?.y ?? -2),
  );
  await id(page, 'autopilot-toggle').click();

  await openView(page, 'agents');
  await expectFits(page, 'the Agents View');
  // AVIEW, Ordering Agents: with Agents selected, their number and their Combat rating stand in the row of the orders.
  for (const box of (await page.locator('[data-testid^="select-agent-"]').all()).slice(0, 3)) {
    await box.check();
  }
  await expect(id(page, 'selection-combat-rating')).toBeVisible();
  await expectFits(page, 'the Agents View with Agents selected');
  await id(page, 'open-memorial').click();
  await expect(id(page, 'memorial-grid')).toBeVisible();
  await expectFits(page, 'the Memorial');
  await page.keyboard.press('Escape');
  await id(page, 'agents-grid').locator('[data-testid^="agent-details-"]').first().click();
  await expectFits(page, 'the Agent details');
  await id(page, 'stats-toggle').click();
  await expectFits(page, 'the Agent details with the Stats');
  await page.keyboard.press('Escape');

  // AVIEW, Equip table, and the two grids that stand in place of the tables while the Agents View layout is Grid.
  await id(page, 'open-equip').click();
  await expect(id(page, 'equip-grid').locator('[data-testid^="weapon-"]').first()).toBeVisible();
  await expectFits(page, 'the Equip table');
  await id(page, 'layout-grid').click();
  await expect(id(page, 'equip-badge-grid')).toBeVisible();
  await expectFits(page, 'the Equip grid');
  await page.keyboard.press('Escape');
  await expect(id(page, 'agent-grid')).toBeVisible();
  await expectFits(page, 'the Agent grid');
  await id(page, 'layout-table').click();
  await expect(id(page, 'agents-grid')).toBeVisible();

  await openView(page, 'missions');
  await expectFits(page, 'the Missions View');
  await id(page, 'site-combat-map').click();
  await expect(id(page, 'combat-map-dialog')).toBeVisible();
  await expectFits(page, 'the Combat map of a Mission site');
  await id(page, 'close-combat-map').click();
  await id(page, 'missions-concluded').click();
  await expectFits(page, 'the Missions View with a Concluded Mission site');
  await id(page, 'missions-concluded').click();

  for (const viewId of ['leads', 'storage', 'upgrades', 'charts', 'history', 'compendium']) {
    await openView(page, viewId);
    await expectFits(page, `the Detail view ${viewId}`);
  }
  // COMPV: the page of each Attribute tells what it gives at every Attribute level from 0 to 13.
  await id(page, 'compendium-category-Agents').click();
  const attributePages = page.locator('[data-testid^="article-attribute_"]');
  await expect(attributePages).toHaveCount(ATTRIBUTES.length);
  for (const article of await attributePages.all()) {
    await article.click();
    await expect(id(page, 'article-levels').locator('tbody tr')).toHaveCount(14);
    await expectFits(page, `the Compendium page of ${await article.innerText()}`);
  }
  // COMPV, Panes: Enter shows the first match and leaves the search field; Escape then clears the search text and
  // keeps the Compendium View open, and only an Escape with the field empty closes it.
  await page.keyboard.press('s');
  await page.keyboard.type('agent');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(id(page, 'compendium-search')).toHaveValue('');
  await expect(view(page, 'compendium')).toBeVisible();
  // CSCR, Hiding the Side panel: the Compendium View leaves the status bar out, so it is closed first.
  await page.keyboard.press('Escape');
  await expect(view(page, 'compendium')).toHaveCount(0);

  await id(page, 'open-settings').click();
  await expectFits(page, 'the Settings panel');
  await id(page, 'open-shortcuts').click();
  await expectFits(page, 'the keyboard shortcuts');
  await id(page, 'close-shortcuts').click();

  // One Turn played by hand, for the Turn summary and the Tactical combat report.
  await openView(page, 'missions');
  // MVIEW, Deployment: the Deploy button opens the Deploy table, where the team is picked and deployed.
  await page.locator('[data-testid^="deploy-mission-site-"]').click();
  await expect(id(page, 'team-equip')).toBeVisible();
  const team = (await deployable(page)).slice(0, 3);
  expect(team.length, 'Agents that can be deployed to the Active Mission site').toBeGreaterThan(0);
  for (const agent of team) {
    await id(page, `deploy-pick-${agent}`).check();
  }
  await expectFits(page, 'the Deploy table');
  await id(page, 'layout-grid').click();
  await expect(id(page, 'equip-badge-grid')).toBeVisible();
  await expectFits(page, 'the Deploy grid');
  await id(page, 'layout-table').click();
  // GUI, Warning before a deployment: the scenario confirms the deployment of a tired Agent.
  // VIS, Dialogs: React renders the confirmation within the click, so it is shown, or not, once the click returns.
  await id(page, 'team-deploy').click();
  if (await id(page, 'confirm').isVisible()) {
    await expectFits(page, 'the warning before a deployment');
    await id(page, 'confirm-ok').click();
  }
  await expect(id(page, `deploy-pick-${team[0] ?? ''}`)).toHaveCount(0);
  const turn = Number((await id(page, 'turn').innerText()).replaceAll(',', ''));
  await id(page, 'advance-turn').click();
  await expect(id(page, 'missions-dialog')).toBeVisible();
  await expectFits(page, 'the Missions dialog');
  await id(page, 'mission-play').click();
  await expect(id(page, 'mission-screen')).toBeVisible();
  await expectFits(page, 'the Mission screen during the Placement');
  await id(page, 'combat-begin').click();
  await expect(id(page, 'sim2-run')).toBeVisible();
  await expectFits(page, 'the Mission screen');
  await id(page, 'mission-leave').click();
  await id(page, 'confirm-ok').click();
  await autoResolveMission(page);
  await expectFits(page, 'the Missions dialog once the Mission is fought');
  await id(page, 'missions-continue').click();
  await expect(id(page, 'turn')).toHaveText(String(turn + 1));
  await expect(id(page, 'turn-summary')).toBeVisible();
  await expectFits(page, 'the Turn summary');
  // TSUM, Stepping through events: the Turn summary opens at its first Summary event, a New Mission site or a Mission,
  // and steps through them with "›", "‹", and the arrow keys.
  await expect(id(page, 'summary-count')).toHaveText(/^1 \/ /);
  await expect(id(page, 'summary-kind')).toContainText('Mission');
  await expect(id(page, 'summary-prev')).toBeDisabled();
  const total = Number((await id(page, 'summary-count').innerText()).split('/')[1]?.trim());
  if (total > 1) {
    await id(page, 'summary-next').click();
    await expect(id(page, 'summary-count')).toHaveText(`2 / ${total}`);
    await expectFits(page, 'the second Summary event');
    await page.keyboard.press('ArrowLeft');
    await expect(id(page, 'summary-count')).toHaveText(`1 / ${total}`);
  }
  await id(page, 'turn-summary-report').click();
  await expectFits(page, 'the Turn Report View');
  await view(page, 'report').locator('[data-testid^="combat-mission-"]').first().click();
  await expect(id(page, 'tactical-combat-report')).toBeVisible();
  await expectFits(page, 'the Tactical combat report');
});

test('the Main menu fits the Reference window', async ({ page }) => {
  await page.goto('/');
  await expect(id(page, 'new-campaign')).toBeVisible();
  // MENU, Layout: the title, the browser tab's title, and no Music control; MENU, New Campaign: the fields under
  // Advanced options are folded when the Main menu opens.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Continuity – Demo');
  await expect(page).toHaveTitle('Continuity Demo');
  await expect(id(page, 'music-title')).toHaveCount(0);
  await expect(id(page, 'advanced-fields')).toHaveCount(0);
  await id(page, 'open-settings').click();
  // MUSIC, Music control in the Settings panel: the Music playback row; MUSIC, Playback, Start: the music plays on the
  // Main menu, at the latest from the first click, so the Track title names the Current Track and Skip is enabled.
  await expect(id(page, 'settings-music-toggle')).toBeVisible();
  await expect(id(page, 'settings-music-title')).toContainText('♪');
  await expect(id(page, 'settings-music-skip')).toBeEnabled();
  // VIS, Close controls: the Settings panel's close control stands in the dialog's upper right corner, on the title's
  // line, above the Music playback row rather than over it.
  const dialogBox = await id(page, 'settings').boundingBox();
  const closeBox = await id(page, 'close-settings').boundingBox();
  const playbackBox = await id(page, 'settings-music-control').boundingBox();
  expect(dialogBox !== null && closeBox !== null && closeBox.y - dialogBox.y <= 24).toBe(true);
  expect(closeBox !== null && playbackBox !== null && closeBox.y + closeBox.height <= playbackBox.y).toBe(
    true,
  );
  await id(page, 'close-settings').click();
  await expectFits(page, 'the Main menu');
  await id(page, 'advanced-options').click();
  await expect(id(page, 'preset-select')).toBeVisible();
  await expectFits(page, 'the Main menu with its Advanced options unfolded');
});

test('a Mission that is settled quickly fits the Reference window, in the Missions dialog and in its report', async ({
  page,
}) => {
  await campaignWithMission(page, 'layout-settled');
  await id(page, 'advance-turn').click();
  await id(page, 'mission-settle').click();
  await expect(id(page, 'missions-dialog')).toHaveAttribute('data-stage', 'done');
  await expectFits(page, 'the Missions dialog with a Mission that is settled quickly');
  await id(page, 'missions-continue').click();
  await id(page, 'turn-summary-report').click();
  await page.locator('[data-testid^="combat-mission-"]').click();
  await expectFits(page, 'the Tactical combat report of a Mission that was settled quickly');
});

/** The box of an element, in whole px of the window. */
async function boxOf(page: Page, selector: string) {
  const box = await page.locator(selector).first().boundingBox();
  return box === null
    ? null
    : {
        x: Math.round(box.x),
        y: Math.round(box.y),
        width: Math.round(box.width),
        height: Math.round(box.height),
      };
}

test('the Screen limit draws every screen at the size of the Reference window, centred in a larger window', async ({
  page,
}) => {
  // VIS, Screen limit: in a window of 1920 × 1080 the area starts 256 px from the left and 148 px from the top.
  const area = { x: 256, y: 148, width: 1408, height: 784 };
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/');
  await expect(id(page, 'new-campaign')).toBeVisible();
  expect((await boxOf(page, '#root'))?.width, 'without the Screen limit a screen fills the window').toBe(
    1920,
  );

  // MENU, Layout: the Settings panel opens from the Settings button of the header.
  await id(page, 'open-settings').click();
  // The store applies a setting after the click returns, so the checkbox is clicked and then waited for.
  await id(page, 'setting-screenLimit').click();
  await expect(id(page, 'setting-screenLimit')).toBeChecked();
  expect(await boxOf(page, '#root'), 'the area of the Main menu').toEqual(area);
  // GUI, Changed settings: the row opens collapsed, so it is expanded to read its lines.
  await id(page, 'changed-settings-toggle').click();
  await expect(id(page, 'changed-settings')).toContainText('Screen limit: on (default off)');
  await id(page, 'close-settings').click();
  await expectFits(page, 'the Main menu under the Screen limit');

  await id(page, 'advanced-options').click();
  await id(page, 'preset-select').selectOption('showcase');
  await id(page, 'seed-input').fill('layout');
  await id(page, 'new-campaign').click();
  await expect(id(page, 'turn')).toBeVisible({ timeout: 60_000 });
  await id(page, 'special-event-continue').click();
  // TUTOR, Tutorial intro: it follows the welcome while Tutorials on is true.
  await expect(id(page, 'special-event')).toHaveAttribute('data-trigger', 'tutorial_intro');
  await id(page, 'special-event-continue').click();
  expect(await boxOf(page, '.campaign'), 'the area of the Campaign screen').toEqual(area);
  for (const viewId of ['agents', 'storage', 'missions', 'history']) {
    await openView(page, viewId);
    await expectFits(page, `the Detail view ${viewId} under the Screen limit`);
  }

  // Everything shown over a screen stays in the area, e.g. the Settings panel.
  await id(page, 'open-settings').click();
  const dialog = await boxOf(page, '[data-testid="settings"]');
  expect(dialog, 'the Settings panel').not.toBeNull();
  if (dialog !== null) {
    expect(dialog.y).toBeGreaterThanOrEqual(area.y);
    expect(dialog.y + dialog.height).toBeLessThanOrEqual(area.y + area.height);
    expect(dialog.x).toBeGreaterThanOrEqual(area.x);
    expect(dialog.x + dialog.width).toBeLessThanOrEqual(area.x + area.width);
  }

  // Off again, the screen fills the window.
  await id(page, 'setting-screenLimit').click();
  await expect(id(page, 'setting-screenLimit')).not.toBeChecked();
  await id(page, 'close-settings').click();
  expect(await boxOf(page, '.campaign'), 'the Campaign screen without the Screen limit').toEqual({
    x: 0,
    y: 0,
    width: 1920,
    height: 1080,
  });
});

/** Looks at the screen once for each tab of a panel. */
async function expectEveryTabFits(page: Page, panel: string, screen: string): Promise<void> {
  const tabs = page.locator(`[data-testid^="${panel}-tab-"]`);
  await expect(tabs).not.toHaveCount(0);
  for (const tab of await tabs.all()) {
    await tab.click();
    await expectFits(page, `${screen}, tab ${await tab.innerText()}`);
  }
}

test.describe('VIS, Tools of the Game designer: in the window of the Game designer fits', () => {
  test.use({ viewport: DESIGNER_WINDOW });

  test('the Quick combat simulator', async ({ page }) => {
    await page.goto('/?quick-combat-simulator');
    await expect(id(page, 'quick-combat-simulator')).toBeVisible();
    // QSIM, Seed: New seed changes the seed and fights nothing.
    const seed = await id(page, 'sim-seed').inputValue();
    await id(page, 'sim-new-seed').click();
    await expect(id(page, 'sim-seed')).not.toHaveValue(seed);
    await expect(id(page, 'combat-replay')).toHaveCount(0);
    // QSIM, Teams: the Mission with the most Enemies brings its Combat map.
    const map = await id(page, 'sim-map').inputValue();
    await id(page, 'combat-team-enemies').selectOption('defend_against_hq_assault');
    await expect(id(page, 'sim-map')).not.toHaveValue(map);
    await expectFits(page, 'the Quick combat simulator');
    // QSIM, Layout: the Quick combat replay covers the teams, and its close control shows them again.
    await id(page, 'sim-fight').click();
    await expect(id(page, 'combat-replay')).toBeVisible();
    await expect(id(page, 'sim-fight')).toHaveCount(0);
    // CRPLAY, Attack being played: the title row gives the Combat outcome.
    await expect(id(page, 'sim-replay-outcome')).toHaveText(/\S/);
    await expectFits(page, 'the Quick combat replay');
    await id(page, 'replay-options').click();
    await expectFits(page, 'the Quick combat replay with its options shown');
    await page.keyboard.press('Escape');
    await expect(id(page, 'sim-fight')).toBeVisible();
  });

  test('the Shooting simulator', async ({ page }) => {
    await page.goto('/?shooting-simulator');
    await expect(id(page, 'ssim-hit-chance')).toHaveText(/%$/);
    await expectFits(page, 'the Shooting simulator');
    // SSIM, Hit counts and Fire mode: the Shot tab of a Burst, with what Fire ×10 observed.
    await id(page, 'ssim-shot-type-burst').click();
    await id(page, 'ssim-fire-10').click();
    await expect(id(page, 'ssim-observed-volleys')).toHaveText('10 Volleys', { timeout: 30_000 });
    await expectFits(page, 'the Shot tab of the Shooting simulator with Hit counts');
    await id(page, 'ssim-tab-charts').click();
    await expect(id(page, 'ssim-hits-expected')).toBeVisible();
    await expectFits(page, 'the Charts tab of the Shooting simulator');
    await id(page, 'ssim-tab-values').click();
    await expect(id(page, 'ssim-values')).toBeVisible();
    await expectFits(page, 'the Values tab of the Shooting simulator');
    // SSIM, Layout, Panel: the Shooting panel over the whole screen, in each tab.
    await id(page, 'ssim-panel').click();
    await expect(id(page, 'ssim-body')).toHaveAttribute('data-panel', 'whole');
    await expectFits(page, 'the Values tab of the Shooting simulator over the whole screen');
    await id(page, 'ssim-tab-charts').click();
    await expectFits(page, 'the Charts tab of the Shooting simulator over the whole screen');
    await id(page, 'ssim-tab-shot').click();
    await expectFits(page, 'the Shot tab of the Shooting simulator over the whole screen');
    // SSIM, Layout, Enlarge sights: the Sights view in the place of the Map view.
    await id(page, 'ssim-panel').click();
    await id(page, 'ssim-enlarge-sights').click();
    await expect(id(page, 'ssim-body')).toHaveAttribute('data-sights', 'enlarged');
    await expectFits(page, 'the Shooting simulator with its sights enlarged');
  });

  test('the Combat simulator', async ({ page }) => {
    await page.goto('/?combat-simulator');
    await expect(id(page, 'sim2-map-name')).toHaveText(/./);
    await expectEveryTabFits(page, 'combat-setup', 'the setup of the Combat simulator');
    await id(page, 'sim2-map').click();
    await expect(id(page, 'map-selection')).toBeVisible();
    await expectFits(page, 'the choice of a Combat map');
    await page.keyboard.press('Escape');
    await id(page, 'sim2-catalogue').click();
    await expect(id(page, 'piece-catalogue')).toBeVisible();
    await expectFits(page, 'the Piece catalogue');
    await id(page, 'sim2-catalogue').click();
    await id(page, 'sim2-edit-map').click();
    await expect(id(page, 'map-editor')).toBeVisible();
    await expectFits(page, 'the Map editor');
    await id(page, 'maped-try-it').click();
    await expect(id(page, 'combat-placement')).toBeVisible();
    await expectFits(page, 'the Placement on the Combat simulator');
    await id(page, 'combat-begin').click();
    await id(page, 'combat-row-agents-1').click();
    await expect(id(page, 'combat-selected-name')).toHaveText('Agent 1');
    await expectFits(page, 'the Combat simulator with a Combatant selected');
  });

  test('the Demolition simulator', async ({ page }) => {
    await page.goto('/?demolition-simulator');
    const explosives = page.locator('[data-testid^="demolition-explosive-"]');
    await expect(explosives.first()).toBeVisible();
    for (const explosive of await explosives.all()) {
      await explosive.click();
      await expect(id(page, 'demolition-facts')).toBeVisible();
      await expectFits(page, 'the Demolition simulator');
    }
    for (const weapon of await page.locator('[data-testid^="demolition-rail-rail_"]').all()) {
      await weapon.click();
      await expect(id(page, 'demolition-rail-facts')).toBeVisible();
      await expectFits(page, 'the Demolition simulator with a rail weapon');
    }
    await id(page, 'demolition-place').click();
    await expectFits(page, 'the Demolition simulator while the Combatant is placed');
  });

  test('the Tactics simulator', async ({ page }) => {
    await page.goto('/?tactics-simulator');
    await expect(id(page, 'tsim-drill')).toBeVisible();
    await expectEveryTabFits(page, 'tsim', 'the Tactics simulator before a fight');
    await id(page, 'tsim-tab-drill').click();
    await id(page, 'combat-place').click();
    await id(page, 'combat-begin').click();
    await expect(id(page, 'tsim-tab-fight')).toBeVisible();
    await expectEveryTabFits(page, 'tsim', 'the Tactics simulator in a fight');
  });

  test('the Values screen', async ({ page }) => {
    await page.goto('/?values');
    await expect(id(page, 'values-screen')).toBeVisible();
    await expectEveryTabFits(page, 'values', 'the Values screen');
  });

  test('the Test suite screen', async ({ page }) => {
    await page.goto('/?tactical-ai-tests');
    await expect(id(page, 'test-suite')).toBeVisible();
    await expect(id(page, 'suite-watched-held')).toBeVisible({ timeout: 60_000 });
    await expectEveryTabFits(page, 'suite', 'the Test suite screen');
  });

  test('the Autopilot simulator', async ({ page }) => {
    await page.goto('/?autopilot-simulator');
    await expect(id(page, 'auto-launch')).toBeVisible();
    await expectFits(page, 'the Autopilot simulator before its first Launch');
    await id(page, 'auto-runs-count').fill('2');
    // As many Turns as fill every table and chart.
    await id(page, 'auto-turns').fill('100');
    await id(page, 'auto-turns').press('Enter');
    await id(page, 'auto-combats-settled').click();
    await id(page, 'auto-seed').fill('layout');
    await id(page, 'auto-launch').click();
    for (const run of ['auto-run-1', 'auto-run-2']) {
      await expect(id(page, run)).toHaveAttribute('data-state', /^(ended|stopped)$/, { timeout: 60_000 });
    }
    await expectFits(page, 'the Autopilot simulator with its Autopilot runs');
    await id(page, 'auto-view-summary').click();
    await expect(id(page, 'auto-summary')).toBeVisible();
    await expectFits(page, 'the Summary of a Launch');
    await id(page, 'auto-part-combats').click();
    await expectFits(page, 'the Combats of an Autopilot run');
    await id(page, 'auto-what-if-1').click();
    await expect(id(page, 'auto-count')).toBeVisible();
    await expectFits(page, 'the What-ifs of a Combat');
  });
});
