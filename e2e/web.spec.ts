/**
 * Browser tests, for what only a browser shows; see TFOCUS, Where tests pay, Interface tests for what only an
 * interface shows. Each keeps to one subject: the web interface plays a Campaign as the engine API and the terminal
 * CLI do, a reload continues the Campaign, Global configuration survives a reload, and the Undo and Redo buttons take
 * the step that
 * `getAutosaveStatus()` reports. What the screen shows, e.g. sizes, colours, and wording, is checked by looking, and
 * the logic behind each view by the Vitest tests of `tests/web/`.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { AUTOPILOT_AIS } from '../src/ai/index.ts';
import { createCli } from '../src/cli/cli.ts';
import { MemoryStorage, createEngine, type Engine } from '../src/engine/index.ts';
import { campaignWithMission, putInStorage, showcaseCampaign } from './campaigns.ts';
import { autoResolveMission } from './missions-dialog.ts';
import { openView, showStatusBar } from './open-view.ts';
import { storedConfiguration } from './stored-configuration.ts';
import { REFERENCE_WINDOW } from './windows.ts';

const SEED = 'equivalence';

async function startEngine(): Promise<Engine> {
  let counter = 0;
  return createEngine(
    {
      storage: new MemoryStorage(),
      newId: () => {
        counter += 1;
        return `id-${counter}`;
      },
      randomNumbers: (count) => Array.from({ length: count }, (_, index) => index + 1),
    },
    { autopilotAis: [...AUTOPILOT_AIS] },
  );
}

function inspected(engine: Engine): unknown {
  const result = engine.developer.queries.getCampaignState();
  if (!result.ok) {
    throw new Error(result.error.message);
  }
  return JSON.parse(JSON.stringify(result.value));
}

/**
 * Fails at once when an action of the scenario is rejected, e.g. after a retune leaves too little Money for a hire,
 * instead of leaving the web half waiting for a disabled button until the test times out.
 */
function committed(step: string, result: { ok: boolean; error?: { message: string } }): void {
  if (!result.ok) {
    throw new Error(`The scenario step "${step}" was rejected: ${result.error?.message ?? ''}`);
  }
}

async function viaApi(): Promise<unknown> {
  const engine = await startEngine();
  const { player, session } = engine;
  committed('new', await session.campaign.create({ seed: SEED }));
  committed('assign', await player.actions.assignAgents(['agent-2', 'agent-3'], 'Training'));
  committed('investigate', await player.actions.startInvestigation('criminal_organizations', ['agent-4']));
  committed('hire', await player.actions.hireAgents(1));
  committed('next', await player.actions.advanceTurn());
  committed('next', await player.actions.advanceTurn());
  committed('assign', await player.actions.assignAgents(['agent-5'], 'Training'));
  committed('hire', await player.actions.hireAgents(1));
  committed('undo', await session.timeline.undoAction());
  committed('next', await player.actions.advanceTurn());
  session.developer.enable();
  return inspected(engine);
}

async function viaCli(): Promise<unknown> {
  const engine = await startEngine();
  const cli = createCli(engine, { json: true, write: () => undefined });
  for (const command of [
    `new ${SEED}`,
    'assign Training agent-2 agent-3',
    'investigate criminal_organizations agent-4',
    'hire',
    'next',
    'next',
    'assign Training agent-5',
    'hire',
    'undo',
    'next',
    'dev on',
  ]) {
    await cli.execute(command);
  }
  return inspected(engine);
}

const id = (page: Page, testId: string) => page.getByTestId(testId);

/**
 * Waits for the Turn an Advance turn requested through the GUI ends in, and dismisses its Turn summary when the
 * Advance turn did something the Turn summary lists. The Turn summary appears in the same render as the new Turn.
 */
async function afterAdvance(page: Page, turn: string): Promise<void> {
  await expect(id(page, 'turn')).toHaveText(turn);
  if ((await id(page, 'turn-summary').count()) > 0) {
    // TSUM, Showing and dismissing: Continue shows each Summary event not yet shown, in turn, and dismisses the Turn
    // summary only once every one was shown.
    const total = Number((await id(page, 'summary-count').innerText()).split('/')[1]?.trim());
    for (let shown = 2; shown <= total; shown += 1) {
      await id(page, 'turn-summary-continue').click();
      await expect(id(page, 'summary-count')).toHaveText(`${shown} / ${total}`);
    }
    await id(page, 'turn-summary-continue').click();
    // TSUM, Showing and dismissing: Continue after the last Summary event opens the Turn report.
    await expect(id(page, 'view-report')).toBeVisible();
  }
  await expect(id(page, 'turn-summary')).toHaveCount(0);
}

async function newCampaign(page: Page, seed: string): Promise<void> {
  await page.goto('/');
  await id(page, 'advanced-options').click();
  await id(page, 'seed-input').fill(seed);
  await id(page, 'new-campaign').click();
  await expect(id(page, 'turn')).toHaveText('1');
  // TSUM, Special events: the welcome stands over a Campaign just created, and Continue closes it.
  await expect(id(page, 'special-event-text')).toContainText('The year is 2030.');
  await id(page, 'special-event-continue').click();
  // TUTOR, Tutorial intro: it follows the welcome while Tutorials on is true, as it is by default.
  await expect(id(page, 'special-event')).toHaveAttribute('data-trigger', 'tutorial_intro');
  await id(page, 'special-event-continue').click();
  await expect(id(page, 'special-event')).toHaveCount(0);
}

/** Opens the Agents View, which shows the Agent table while the Agents View layout is Table. */
async function openAgents(page: Page): Promise<void> {
  await openView(page, 'agents');
  await expect(id(page, 'agents-grid')).toBeVisible();
}

/** Selects exactly `agents` in the Agents View, whatever the selection was. */
async function selectOnly(page: Page, agents: readonly string[]): Promise<void> {
  for (const row of await page.locator('[data-testid="agents-grid"] tbody tr').all()) {
    const testId = (await row.getAttribute('data-testid')) ?? '';
    const box = row.getByRole('checkbox');
    if (agents.some((agent) => testId === `agent-${agent}`)) {
      await box.check();
    } else if (await box.isChecked()) {
      await box.uncheck();
    }
  }
}

/**
 * CSCR, Autopilot settings: Autopilot controls shown is on by default, so the Autopilot controls show whether or not
 * Dev mode is enabled.
 */
async function showAutopilotControls(page: Page): Promise<void> {
  await expect(id(page, 'autopilot-bar')).toBeVisible();
}

async function viaWeb(page: Page): Promise<unknown> {
  await newCampaign(page, SEED);
  await openAgents(page);
  await selectOnly(page, ['agent-2', 'agent-3']);
  await id(page, 'order-training').click();
  await openView(page, 'leads');
  await id(page, 'lead-criminal_organizations').click();
  await id(page, 'team-pick-agent-4').check();
  await id(page, 'investigate-criminal_organizations').click();
  await openAgents(page);
  await id(page, 'hire').click();
  await showStatusBar(page);
  await id(page, 'advance-turn').click();
  await afterAdvance(page, '2');
  // CSCR, Keyboard shortcuts: the N, H, and U keys press Advance turn, Hire, and Undo.
  await page.keyboard.press('n');
  await afterAdvance(page, '3');
  await openAgents(page);
  await selectOnly(page, ['agent-5']);
  await id(page, 'order-training').click();
  // CSCR, Undo and redo: U takes the step the Undo button takes when it is pressed, so the Player sees the order
  // committed, which turns the Turn step into an action step, before pressing it.
  await expect(id(page, 'agent-agent-5')).toContainText('Training');
  await page.keyboard.press('h');
  await page.keyboard.press('u');
  await expect(id(page, 'redo')).toBeEnabled();
  await showStatusBar(page);
  await id(page, 'advance-turn').click();
  await afterAdvance(page, '4');

  // GUI, Settings panel: the developer tools open from the Tools row of the Settings panel.
  await id(page, 'open-settings').click();
  await id(page, 'open-developer').click();
  await id(page, 'dev-mode').check();
  await id(page, 'dev-inspect').click();
  return JSON.parse(await id(page, 'dev-state').innerText());
}

test('the web interface, the terminal CLI, and the engine API play the same Campaign', async ({ page }) => {
  const api = await viaApi();
  expect(await viaCli()).toEqual(api);
  expect(await viaWeb(page)).toEqual(api);
});

test('MENU, Layout: the large Resume button names the Campaign played last and its Campaign save, and resumes it', async ({
  page,
}) => {
  // Without a listed Campaign save the button is not shown.
  await page.goto('/');
  await expect(id(page, 'new-campaign')).toBeVisible();
  await expect(id(page, 'resume-latest')).toHaveCount(0);
  await newCampaign(page, 'resume');
  await id(page, 'to-menu').click();
  await expect(id(page, 'resume-latest')).toHaveText(/^Resume Campaign \d{4}-\d{2}-\d{2} T1 A0$/);
  // It stands above the New Campaign panel.
  const resume = (await id(page, 'resume-latest').boundingBox())!;
  const create = (await id(page, 'new-campaign').boundingBox())!;
  expect(resume.y + resume.height).toBeLessThan(create.y);
  await id(page, 'resume-latest').click();
  await expect(id(page, 'turn')).toHaveText('1');
});

test('MENU, Layout: Save in the Last Campaign panel writes a Campaign save and leaves the Main menu shown', async ({
  page,
}) => {
  await newCampaign(page, 'menu-save');
  // CSCR, Status bar controls: the status bar has no Save button.
  await expect(id(page, 'save')).toHaveCount(0);
  await id(page, 'to-menu').click();
  // The new Campaign has one Campaign save, its Current Autosave, and Save adds one of its own.
  const rows = page.locator('[data-testid^="campaign-"] tbody tr');
  await expect(rows).toHaveCount(1);
  await id(page, 'save-latest').click();
  await expect(page.locator('.notice', { hasText: 'Campaign saved.' })).toHaveCount(1);
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: 'Autosave' })).toHaveCount(1);
  // The Main menu stays shown, with its close control.
  await expect(id(page, 'resume-latest')).toBeVisible();
  await expect(id(page, 'menu-close')).toBeVisible();
  await expect(id(page, 'turn')).toHaveCount(0);
});

test('CSCR, Status bar controls: the F5 key saves the Campaign instead of reloading the page', async ({
  page,
}) => {
  await newCampaign(page, 'f5-save');
  await page.evaluate(() => {
    (window as unknown as { notReloaded: boolean }).notReloaded = true;
  });
  await page.keyboard.press('F5');
  await expect(page.locator('.notice', { hasText: 'Campaign saved.' })).toHaveCount(1);
  expect(await page.evaluate(() => (window as unknown as { notReloaded?: boolean }).notReloaded)).toBe(true);
});

test('CSCR, Status bar values: no value after the money moves when the money changes', async ({ page }) => {
  await newCampaign(page, 'money-width');
  // A value also moves once, when the fonts arrive.
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  const funding = page.locator('.fact', { hasText: 'Funding' });
  const before = (await funding.boundingBox())!;
  // Hiring an Agent changes the money or its projected upkeep.
  const moneyFact = page.locator('.fact', { hasText: 'Money' });
  const money = await moneyFact.innerText();
  await page.keyboard.press('h');
  await expect(moneyFact).not.toHaveText(money);
  const after = (await funding.boundingBox())!;
  expect(after.x).toBe(before.x);
});

test('GUI, Settings panel: on the Main menu, a setting of the Player is set without Dev mode', async ({
  page,
}) => {
  await page.goto('/');
  await expect(id(page, 'new-campaign')).toBeVisible();
  // MENU, Simulators: only the Game designer who has asked for the simulators sees a way to them.
  await expect(id(page, 'open-simulators')).toHaveCount(0);
  await id(page, 'open-settings').click();
  await expect(id(page, 'setting-autopilotControlsShown')).toBeChecked();
  await id(page, 'setting-autopilotControlsShown').click();
  await expect(id(page, 'setting-autopilotControlsShown')).not.toBeChecked();
  // VIS, Inputs: a row whose input is one checkbox names its setting only by the checkbox's label.
  const row = page.locator('.settings-row', { has: id(page, 'setting-autopilotControlsShown') });
  await expect(row).toHaveText('Show Autopilot controls');
  // GUI, Settings panel, Other settings: the rows of settings that are on or off come before those with a number.
  const shapes = await page
    .locator('.settings-row')
    .evaluateAll((rows) =>
      rows
        .map((row) =>
          row.querySelector('input[type="checkbox"][data-testid^="setting-"]') !== null
            ? 'checkbox'
            : row.querySelector('input[data-testid^="setting-"]') !== null
              ? 'number'
              : null,
        )
        .filter((shape) => shape !== null),
    );
  expect(shapes.indexOf('number')).toBeGreaterThan(shapes.lastIndexOf('checkbox'));
  // GUI, Settings panel, Tools: the developer tools wait for a Current campaign.
  await expect(id(page, 'open-developer')).toBeDisabled();
});

test('MENU, Layout: a Campaign the Game build rejects shows Incompatible build, and only Delete Campaign is enabled', async ({
  page,
}) => {
  await newCampaign(page, 'incompatible');
  await id(page, 'to-menu').click();
  await expect(id(page, 'resume-latest')).toBeVisible();
  // Every Campaign save in Game storage now names another Game build, of another Save format, as the one that wrote it.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('game-v5-impl-web', 1);
        open.onerror = () => {
          reject(open.error ?? new Error('IndexedDB cannot be opened'));
        };
        open.onsuccess = () => {
          const transaction = open.result.transaction('headers', 'readwrite');
          const headers = transaction.objectStore('headers');
          const all = headers.getAll();
          all.onsuccess = () => {
            for (const header of all.result as { saveId: string }[]) {
              headers.put({ ...header, gameBuild: 'another build', format: 0 }, header.saveId);
            }
          };
          transaction.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
  );
  await page.reload();
  const card = page.locator('[data-testid^="campaign-"]').filter({ hasText: 'Incompatible build' });
  await expect(card).toHaveCount(1);
  await expect(id(page, 'resume-latest')).toHaveCount(0);
  await expect(card.locator('[data-testid^="resume-"]')).toHaveCount(0);
  for (const button of await card.locator('tbody button').all()) {
    await expect(button).toBeDisabled();
  }
  await expect(card.locator('[data-testid^="delete-campaign-"]')).toBeEnabled();
  // MENU, Layout: a warning-triangle icon and the text in Danger, on one line beside Delete Campaign. When the header
  // is too narrow for the Campaign name, the Turn, and the buttons, the buttons take a second line and the name, with
  // no tooltip, is never cut short.
  const incompatible = card.locator('[data-testid^="incompatible-"]');
  await expect(incompatible.locator('svg')).toHaveCount(1);
  await card.locator('.campaign-card-head').evaluate((head) => {
    (head as HTMLElement).style.width = '420px';
  });
  const name = card.locator('[data-testid="campaign-name"]');
  await expect(name).not.toHaveAttribute('title');
  expect(
    await name.evaluate((element) => element.scrollWidth <= element.clientWidth),
    'the Campaign name is not cut short',
  ).toBe(true);
  const nameBox = (await name.boundingBox())!;
  const text = (await incompatible.boundingBox())!;
  const remove = (await card.locator('[data-testid^="delete-campaign-"]').boundingBox())!;
  expect(nameBox.height, 'the Campaign name on one line').toBeLessThan(40);
  expect(text.y, 'the buttons on a second line').toBeGreaterThan(nameBox.y + nameBox.height);
  expect(text.height, 'Incompatible build on one line').toBeLessThan(30);
  expect(Math.abs(text.y + text.height / 2 - (remove.y + remove.height / 2))).toBeLessThan(4);
  await card.locator('[data-testid^="delete-campaign-"]').click();
  // VIS, Dialogs: a deletion is confirmed in the game's own dialog, by its destructive button labelled with the action.
  await expect(id(page, 'confirm-ok')).toHaveText('Delete Campaign');
  await id(page, 'confirm-ok').click();
  await expect(card).toHaveCount(0);
});

test('a reload continues the Campaign from its Current Autosave, with its Undone actions', async ({
  page,
}) => {
  // What the Agents View and the status bar show of the Current campaign.
  const shown = async (): Promise<string[]> => {
    await openAgents(page);
    const agents = await id(page, 'agents-grid').locator('tbody').innerText();
    await showStatusBar(page);
    return [agents, await id(page, 'turn').innerText(), await id(page, 'money').innerText()];
  };
  await newCampaign(page, 'reload');
  await id(page, 'advance-turn').click();
  await afterAdvance(page, '2');
  await openAgents(page);
  await selectOnly(page, ['agent-1']);
  await id(page, 'order-training').click();
  await expect(id(page, 'agent-agent-1')).toContainText('Training');
  // AVIEW, Header: after an Assign to button acts, no Agent is selected.
  await expect(id(page, 'agents-selected')).toHaveText('0 selected');
  await expect(id(page, 'select-agent-1')).not.toBeChecked();
  await selectOnly(page, ['agent-2']);
  await id(page, 'order-training').click();
  await expect(id(page, 'agent-agent-2')).toContainText('Training');
  const beforeUndo = await shown();
  await id(page, 'undo').click();
  await expect(id(page, 'redo')).toBeEnabled();
  const afterUndo = await shown();
  // The Undone order must show, or the comparisons below could not fail.
  expect(afterUndo).not.toEqual(beforeUndo);

  await page.reload();
  await expect(id(page, 'turn')).toHaveText('2');
  expect(await shown()).toEqual(afterUndo);
  await expect(id(page, 'redo')).toBeEnabled();
  await id(page, 'redo').click();
  await expect(id(page, 'redo')).toBeDisabled();
  expect(await shown()).toEqual(beforeUndo);
});

test('Global configuration survives a reload of the browser', async ({ page }) => {
  await newCampaign(page, 'settings');
  await showAutopilotControls(page);
  await id(page, 'autopilot-toggle').click();
  // A Fixture value of Autopilot Turns, other than the one the field shows.
  const turns = String(Number(await id(page, 'autopilot-turns').inputValue()) + 7);
  await id(page, 'autopilot-turns').fill(turns);
  await id(page, 'autopilot-turns').press('Enter');
  // GUI, Changed settings: the row lists the value once Global configuration holds it.
  await id(page, 'open-settings').click();
  // GUI, Changed settings: the row opens collapsed, so it is expanded to read its lines.
  await id(page, 'changed-settings-toggle').click();
  await expect(id(page, 'changed-settings')).toContainText(turns);
  await id(page, 'open-developer').click();
  await id(page, 'dev-mode').check();
  await id(page, 'dev-reveal').check();
  await expect(id(page, 'dev-reveal')).toBeChecked();
  await id(page, 'close-developer').click();

  // A reload starts a new Session. GUI, Developer tools, Kept across Sessions: Dev mode on and Reveal hidden content on
  // survive it, and the GUI enables Dev mode once the Campaign is current again; CSCR, Autopilot settings: the
  // Autopilot controls stay shown and expanded, with the same Turns.
  await page.reload();
  await expect(id(page, 'autopilot-bar')).toBeVisible({ timeout: 60_000 });
  await expect(id(page, 'autopilot-turns')).toHaveValue(turns);
  await id(page, 'open-settings').click();
  await id(page, 'open-developer').click();
  await expect(id(page, 'dev-mode')).toBeChecked();
  await expect(id(page, 'dev-reveal')).toBeChecked();
  await expect(id(page, 'dev-reveal')).toBeEnabled();
});

test('CSCR, Autopilot controls: the Autopilot AI selector is hidden while an Autopilot engagement is active', async ({
  page,
}) => {
  await newCampaign(page, 'autopilot-selector');
  await showAutopilotControls(page);
  await id(page, 'autopilot-toggle').click();
  const selector = page.getByLabel('Autopilot AI');
  await expect(selector).toBeVisible();
  await id(page, 'autopilot-turns').fill('500');
  await id(page, 'autopilot-many').click();
  await expect(id(page, 'autopilot-active')).toBeVisible();
  await expect(selector).toHaveCount(0);
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(id(page, 'autopilot-active')).toHaveCount(0, { timeout: 60_000 });
  await expect(selector).toBeVisible();
});

test('Undo and Redo name the Autopilot step that getAutosaveStatus reports, and take it', async ({
  page,
}) => {
  await newCampaign(page, 'autopilot-step');
  // A Fixture Autopilot Autosave limit of 0: no Autopilot Autosave separates the Turns the Autopilot AI ends, so the
  // first undoToAutosave() loads the Engagement Autosave and crosses the Autopilot engagement; see TIMELINE, Autosave
  // navigation, Crossing an Autopilot engagement. With Autopilot Autosaves, the first step back would instead be a Turn
  // step to the last Turn the Autopilot AI ended, under CSCR, Undo and redo.
  await id(page, 'open-settings').click();
  await id(page, 'setting-autopilotAutosaveLimit').fill('0');
  await id(page, 'setting-autopilotAutosaveLimit').press('Enter');
  // GUI, Changed settings: the row opens collapsed, so it is expanded to read its lines.
  await id(page, 'changed-settings-toggle').click();
  await expect(id(page, 'changed-settings')).toContainText('Autopilot Autosave limit');
  await id(page, 'close-settings').click();

  await showAutopilotControls(page);
  await id(page, 'autopilot-toggle').click();
  // CSCR, Autopilot controls, Turns: the Turns button, pressed at once as the field loses the focus, engages with the
  // number the field shows, not the Autopilot Turns stored before.
  await id(page, 'autopilot-turns').fill('1');
  await id(page, 'autopilot-many').click();
  // A Turn of an Autopilot AI can take longer than the default wait of an assertion.
  await expect(id(page, 'turn')).toHaveText('2', { timeout: 60_000 });
  await expect(id(page, 'autopilot-active')).toHaveCount(0);

  // CSCR, Undo and redo: each button names the step it takes before it is pressed.
  const label = (button: string) => id(page, button).locator('.label-swap > span:not(.label-off)');
  await expect(label('undo')).toHaveText('Undo Autopilot');
  await id(page, 'undo').click();
  await expect(id(page, 'turn')).toHaveText('1');
  await expect(id(page, 'undo')).toBeDisabled();
  await expect(label('redo')).toHaveText('Redo Autopilot');
  await id(page, 'redo').click();
  await expect(id(page, 'turn')).toHaveText('2');
});

test('VIS, Tables: pressing a group row of the Storage View folds its group, and pressing it again unfolds it', async ({
  page,
}) => {
  await newCampaign(page, 'fold-groups');
  await id(page, 'nav-storage').click();
  const weapons = id(page, 'storage-group-weapon');
  const fold = id(page, 'fold-weapon');
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
  await expect(fold).toContainText('▾');
  const unfoldedRows = await weapons.locator('tr').count();
  expect(unfoldedRows).toBeGreaterThan(1);
  await fold.click();
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await expect(fold).toContainText('▸');
  await expect(weapons.locator('tr')).toHaveCount(1);
  await fold.click();
  await expect(weapons.locator('tr')).toHaveCount(unfoldedRows);
});

test('VIS, Charts: the Full screen button shows a chart alone over the whole screen, and Escape returns', async ({
  page,
}) => {
  await newCampaign(page, 'full-screen-chart');
  await id(page, 'advance-turn').click();
  await expect(id(page, 'turn')).toHaveText('2', { timeout: 60_000 });
  // The Turn summary, if shown, closes first.
  await page.keyboard.press('Escape');
  await id(page, 'nav-charts').click();
  const chart = id(page, 'money-flow-chart');
  const before = await chart.locator('svg').boundingBox();
  await id(page, 'money-flow-chart-full-screen').click();
  // The chart covers the status bar, the Side panel, and the Globe stage, and the other charts are not shown.
  const whole = page.locator('.whole-screen');
  await expect(whole).toBeVisible();
  await expect(whole.getByTestId('panic-chart')).toHaveCount(0);
  const full = await whole.getByTestId('money-flow-chart').locator('svg').boundingBox();
  expect(full?.height ?? 0).toBeGreaterThan((before?.height ?? 0) * 1.5);
  const box = await whole.boundingBox();
  expect(box?.y ?? 1).toBeLessThanOrEqual(0);
  await page.keyboard.press('Escape');
  await expect(whole).toHaveCount(0);
  await expect(id(page, 'view-charts')).toBeVisible();
  await expect(id(page, 'panic-chart')).toBeVisible();
});

test('AVIEW, Equip table and Memorial: the Agents View covers the whole screen, and Escape returns from each to the Agent table', async ({
  page,
}) => {
  await newCampaign(page, 'equip-and-memorial');
  await openAgents(page);
  // CSCR, Hiding the Side panel: the status bar and the Side panel are left out.
  await expect(id(page, 'turn')).toHaveCount(0);
  await expect(id(page, 'nav-agents')).toHaveCount(0);
  await id(page, 'filter-inBase').click();
  await id(page, 'open-equip').click();
  await expect(id(page, 'equip-view')).toBeVisible();
  // AVIEW, Row filters: the Equip table shows the Agent table's own row filters and Hide checkboxes.
  await expect(id(page, 'filter-inBase')).toHaveAttribute('aria-pressed', 'true');
  // AVIEW, Row filters: a Hide checkbox checked in the Equip table is the Agent table's own, and it outlasts the Session.
  // The keys work at once after the Player pressed a checkbox.
  await id(page, 'hide-recovering').check();
  await page.keyboard.press('Escape');
  await expect(id(page, 'equip-view')).toHaveCount(0);
  await expect(id(page, 'agents-grid')).toBeVisible();
  await expect(id(page, 'hide-recovering')).toBeChecked();
  await expect.poll(() => storedConfiguration(page)).toContain('agentsHideRecovering');
  await page.reload();
  await openAgents(page);
  await expect(id(page, 'hide-recovering')).toBeChecked();
  await expect(id(page, 'hide-exhausted')).not.toBeChecked();
  await id(page, 'hide-recovering').uncheck();
  await id(page, 'filter-inBase').click();
  // AVIEW, Memorial: its table alone, without the row filters or the buttons of the Agents View.
  await id(page, 'open-memorial').click();
  await expect(id(page, 'memorial-grid')).toBeVisible();
  await expect(id(page, 'filter-all')).toHaveCount(0);
  await expect(id(page, 'hire')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(id(page, 'memorial-grid')).toHaveCount(0);
  await expect(id(page, 'filter-inBase')).toHaveAttribute('aria-pressed', 'true');
  // From the Agent table, Escape closes the Agents View, and the status bar is back.
  await page.keyboard.press('Escape');
  await expect(id(page, 'turn')).toBeVisible();
});

test('CSCR, Hiding the Side panel: Undo and Redo stay in the Agents View, and N and V do nothing there', async ({
  page,
}) => {
  await newCampaign(page, 'agents-view-keys');
  await openAgents(page);
  const money = id(page, 'agents-money').locator('.figure');
  const before = await money.innerText();
  await id(page, 'hire').click();
  await expect(money).not.toHaveText(before);
  const after = await money.innerText();
  await id(page, 'undo').click();
  await expect(money).toHaveText(before);
  await id(page, 'redo').click();
  await expect(money).toHaveText(after);
  // Had N ended the Turn, U would take back the Turn in place of the hire.
  await page.keyboard.press('n');
  await page.keyboard.press('v');
  await page.keyboard.press('u');
  await expect(money).toHaveText(before);
  await page.keyboard.press('r');
  await expect(money).toHaveText(after);
  await showStatusBar(page);
  await expect(id(page, 'turn')).toHaveText('1');
  await expect(id(page, 'nav-agents')).toBeVisible();
});

test('AVIEW, Equip table, and STVIEW, Equip button: each opens the other as a Follow, and Back returns', async ({
  page,
}) => {
  await newCampaign(page, 'equip-and-storage');
  await openAgents(page);
  await id(page, 'open-equip').click();
  await id(page, 'equip-to-storage').click();
  await expect(id(page, 'view-storage')).toBeVisible();
  // The Back control already returns to the Equip table, so the Equip button is not shown beside it.
  await expect(id(page, 'view-back')).toHaveText('‹ Equip');
  await expect(id(page, 'storage-to-equip')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(id(page, 'equip-view')).toBeVisible();
  await expect(id(page, 'view-back')).toHaveText('‹ Agents');
  // From the Storage View opened from the Side panel, the Equip button leads to the Equip table and Back returns.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await id(page, 'nav-storage').click();
  await id(page, 'storage-to-equip').click();
  await expect(id(page, 'equip-view')).toBeVisible();
  await expect(id(page, 'view-back')).toHaveText('‹ Storage');
  await expect(id(page, 'equip-to-storage')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(id(page, 'view-storage')).toBeVisible();
});

test('AVIEW, Buy missing Ammo: the button stands in the Equip title row, disabled while no Ammo is missing', async ({
  page,
}) => {
  // A new Campaign starts with the rounds its Agents need, so there is no Missing Ammo and no text beside the button;
  // tests/web/missing-ammo.test.ts covers the text and the purchase.
  await newCampaign(page, 'buy-missing-ammo');
  await openAgents(page);
  await id(page, 'open-equip').click();
  const button = id(page, 'buy-missing-ammo');
  await expect(button).toHaveText('Buy missing Ammo');
  await expect(button).toBeDisabled();
  await expect(id(page, 'buy-missing-ammo-summary')).toHaveCount(0);
});

test('AVIEW, Assignment picker: an Assignment cell assigns its Agent alone, in the Agent table and the Equip table', async ({
  page,
}) => {
  await newCampaign(page, 'assignment-picker');
  await openAgents(page);
  await selectOnly(page, ['agent-1']);
  await id(page, 'assignment-picker-agent-2').click();
  // The current Assignment is marked and cannot be chosen; Contracting is not shown before its Lead unlocks it.
  await expect(id(page, 'assign-agent-2-standby')).toHaveAttribute('aria-selected', 'true');
  await expect(id(page, 'assign-agent-2-standby')).toHaveAttribute('aria-disabled', 'true');
  await expect(id(page, 'assign-agent-2-contracting')).toHaveCount(0);
  await id(page, 'assign-agent-2-training').click();
  await expect(id(page, 'agent-agent-2')).toContainText('Training');
  // Which Agents are selected does not change.
  await expect(id(page, 'select-agent-1')).toBeChecked();
  await id(page, 'open-equip').click();
  await expect(id(page, 'equip-view')).toBeVisible();
  await id(page, 'assignment-picker-agent-3').click();
  await id(page, 'assign-agent-3-training').click();
  await expect(id(page, 'assignment-picker-agent-3')).toContainText('Training');
});

test('AVIEW, Equipment picker: a right-click equips the Item last chosen, and a rejection shows its reason', async ({
  page,
}) => {
  await newCampaign(page, 'repeat-equip');
  await openAgents(page);
  await id(page, 'open-equip').click();
  // Before any Weapon was chosen, a right-click says to choose one first.
  await id(page, 'weapon-agent-2').click({ button: 'right' });
  await expect(id(page, 'notice-info')).toContainText('Choose a Weapon in the picker first');
  // Choosing the last row of agent-1's picker, the Fallback Weapon, makes it the Item a right-click repeats.
  await id(page, 'weapon-agent-1').click();
  const fallback = page.locator('.equipment-options > button').last();
  const name = (await fallback.locator('span').first().innerText()).trim();
  await fallback.click();
  await expect(id(page, 'weapon-agent-1')).toContainText(name);
  await expect(id(page, 'weapon-agent-2')).toHaveAttribute(
    'title',
    new RegExp(`\nRight-click: equip ${name}$`),
  );
  await id(page, 'weapon-agent-2').click({ button: 'right' });
  await expect(id(page, 'weapon-agent-2')).toContainText(name);
  // agent-2 already wears it, so the engine rejects the repeat, and the GUI shows its reason.
  await id(page, 'weapon-agent-2').click({ button: 'right' });
  await expect(id(page, 'notice-error')).toContainText(`already wears the ${name}`);
});

test('AVIEW, Explosives picker: it stays open while each press gives one or takes one, and a right-click gives the same again', async ({
  page,
}) => {
  await newCampaign(page, 'explosives-picker');
  await putInStorage(page, { frag_grenade: 3 });
  await openAgents(page);
  await id(page, 'open-equip').click();
  await id(page, 'explosives-agent-1').click();
  const count = id(page, 'explosives-count-frag_grenade');
  await expect(count).toHaveText('0');
  await expect(id(page, 'explosives-fewer-frag_grenade')).toBeDisabled();
  await id(page, 'explosives-more-frag_grenade').click();
  await id(page, 'explosives-more-frag_grenade').click();
  await expect(count).toHaveText('2');
  await id(page, 'explosives-fewer-frag_grenade').click();
  await expect(count).toHaveText('1');
  await page.keyboard.press('Escape');
  await expect(id(page, 'explosives-picker')).toHaveCount(0);
  await expect(id(page, 'explosives-agent-1')).toContainText('1F');
  await id(page, 'explosives-agent-2').click({ button: 'right' });
  await expect(id(page, 'explosives-agent-2')).toContainText('1F');
  // No Explosives takes all of them off.
  await id(page, 'explosives-agent-1').click();
  await id(page, 'explosives-none').click();
  await expect(count).toHaveText('0');
  await expect(id(page, 'explosives-row-frag_grenade')).toContainText('2 in store');
});

test('MVIEW, Deploy table: it picks the team and offers an Item that an Agent it does not show wears', async ({
  page,
}) => {
  // The Prologue leaves an Active Mission site and Agents wearing Weapons of several kinds.
  await showcaseCampaign(page, 'equip-team');
  await openView(page, 'missions');
  // MVIEW, Deployment: the Deploy button opens the Deploy table, whose enabled checkboxes are the Deployable Agents.
  await page.locator('[data-testid^="deploy-mission-site-"]').click();
  const deployable: string[] = [];
  for (const box of await page.locator('[data-testid^="deploy-pick-"]').all()) {
    if (await box.isEnabled()) {
      deployable.push(((await box.getAttribute('data-testid')) ?? '').slice('deploy-pick-'.length));
    }
  }
  await id(page, 'view-back').click();
  // The team member takes the Fallback Weapon, the row of their picker without a Storage count, in place of a Weapon that
  // an Agent Away wears too; Storage then sells every one of that Weapon, so that only other Agents wear it. An Agent
  // who already wears the Fallback Weapon has no such row.
  await openAgents(page);
  await id(page, 'open-equip').click();
  const weaponCells = id(page, 'equip-view').locator('[data-testid^="weapon-agent-"]');
  await id(page, 'filter-away').click();
  const awayWeapons = await weaponCells.allInnerTexts();
  await id(page, 'filter-all').click();
  let agent = '';
  let name = '';
  let awayWearers = 0;
  for (const candidate of deployable) {
    await id(page, `weapon-${candidate}`).click();
    const options = page.locator('.equipment-options > button');
    const worn = (await page.locator('.equipment-options > button.worn > span').first().innerText()).trim();
    const fallback = options.filter({ hasNotText: /in store|worn/ });
    awayWearers = awayWeapons.filter((cell) => cell.includes(worn)).length;
    if ((await fallback.count()) === 1 && awayWearers > 0) {
      await fallback.click();
      agent = candidate;
      name = worn;
      break;
    }
    await id(page, `weapon-${candidate}`).click();
  }
  expect(agent, 'a Deployable Agent who wears a Weapon that an Agent Away wears').not.toBe('');
  await expect(id(page, `weapon-${agent}`)).not.toContainText(name);
  await openView(page, 'storage');
  await page.getByTitle(`Sell every ${name} that can be sold`).click();
  await id(page, 'trade').click();
  await openView(page, 'missions');
  // MVIEW, Deployment: no table of Agents, but the best team of each of three kinds that the free places hold.
  for (const kind of ['rested', 'work', 'any']) {
    await expect(id(page, `best-team-${kind}-count`)).toHaveText(/^\d+ \/ \d+ Agents$/);
  }
  await page.locator('[data-testid^="deploy-mission-site-"]').click();
  // The Deploy table lists every Agent In base; checking one picks them for the team.
  const team = id(page, 'team-equip');
  await expect(team.locator('[data-testid^="weapon-agent-"]').nth(1)).toBeVisible();
  await expect(id(page, 'team-deploy')).toBeDisabled();
  // VIS, Alignment, Controls stay still: Buy missing Ammo keeps its place however large the team's figures grow.
  const buyLeft = async () => Math.round((await id(page, 'buy-missing-ammo').boundingBox())?.x ?? -1);
  const emptyTeamLeft = await buyLeft();
  await expect(id(page, 'team-odds')).toHaveText('–');
  await id(page, 'deploy-select-all').check();
  await expect(id(page, 'team-odds')).toHaveText(/^[A-Z][a-z ]+, (about|over|under) \d+%$/);
  expect(await buyLeft(), 'Buy missing Ammo with every Agent checked').toBe(emptyTeamLeft);
  await id(page, 'deploy-select-all').uncheck();
  // Storage holds none of the Weapon they had, yet the picker offers it, counting only the Agents the Deploy table does
  // not show, and takes it off one of them: every Agent it shows keeps what they wear.
  const shownWearers = await team.locator('[data-testid^="weapon-agent-"]').filter({ hasText: name }).count();
  await team.getByTestId(`weapon-${agent}`).click();
  const offered = page.locator('.equipment-options > button').filter({ hasText: name });
  await expect(offered).toContainText(`0 in store · ${awayWearers} on others`);
  await offered.click();
  await expect(team.getByTestId(`weapon-${agent}`)).toContainText(name);
  await expect(team.locator('[data-testid^="weapon-agent-"]').filter({ hasText: name })).toHaveCount(
    shownWearers + 1,
  );
  await expect(id(page, 'notice-error')).toHaveCount(0);
  await id(page, `deploy-pick-${agent}`).check();
  await expect(id(page, 'team-combat-rating')).toBeVisible();
  await expect(id(page, 'transport')).toHaveText(/^Transport \d+\/\d+$/);
  await expect(id(page, 'team-deploy')).toHaveText('Deploy 1');
  // MVIEW, Deploy table: a click beside Select all sorts by the selection column, the checked Agent first, and leaves
  // Select all as it was.
  await id(page, 'equip-sort-selected').click({ position: { x: 34, y: 10 } });
  await expect(id(page, 'equip-sort-selected')).toHaveAttribute('aria-sort', 'descending');
  await expect(team.locator('tbody tr').first().getByTestId(`deploy-pick-${agent}`)).toBeChecked();
  await expect(id(page, 'deploy-select-all')).not.toBeChecked();
  // MVIEW, Deploy table: Hide exhausted hides only Agents above the exhaustion that work may start at.
  await id(page, 'deploy-hide-exhausted').check();
  await expect(id(page, 'deploy-hide-exhausted')).toBeChecked();
  // It keeps what the Player last chose, apart from the Agents View's.
  await expect.poll(() => storedConfiguration(page)).toContain('deployHideExhausted');
  expect(await storedConfiguration(page)).not.toContain('agentsHideExhausted');
  await id(page, 'deploy-hide-exhausted').uncheck();
  // The Deploy button stands level with the Back control, whatever the height of the controls before it.
  const deployTop = (await id(page, 'team-deploy').boundingBox())?.y ?? -1;
  const backTop = (await id(page, 'view-back').boundingBox())?.y ?? -2;
  expect(Math.round(deployTop), 'the top of the Deploy button').toBe(Math.round(backTop));
  await id(page, 'team-deploy').click();
  if (await id(page, 'confirm').isVisible()) {
    await id(page, 'confirm-ok').click();
  }
  await expect(id(page, 'team-equip')).toHaveCount(0);
  await expect(id(page, `deploy-pick-${agent}`)).toHaveCount(0);
});

test('MVIEW, Deploy table: the Team limit of the Mission site and the Transport cap bound the team', async ({
  page,
}) => {
  await showcaseCampaign(page, 'too-many-agents');
  // The developer tools add more Agents than any Combat map has room for, and a Turn later they are Deployable.
  await id(page, 'open-settings').click();
  await id(page, 'open-developer').click();
  await id(page, 'dev-mode').check();
  await id(page, 'dev-agents').fill('20');
  await id(page, 'dev-add-agents').click();
  await id(page, 'close-developer').click();
  const turn = Number(await id(page, 'turn').innerText());
  await id(page, 'advance-turn').click();
  await afterAdvance(page, String(turn + 1));
  await openView(page, 'missions');
  await page.locator('[data-testid^="deploy-mission-site-"]').click();
  await id(page, 'deploy-select-all').check();

  /** How many places are taken, and how many there are, e.g. 26 and 16 of "Team 26/16". */
  const places = async (which: 'team-limit' | 'transport') => {
    const [taken = 0, most = 0] = ((await id(page, which).innerText()).match(/\d+/g) ?? []).map(Number);
    return { taken, most };
  };
  const uncheckDownTo = async (count: number) => {
    const checked = page.locator('[data-testid^="deploy-pick-"]:checked');
    for (let left = await checked.count(); left > count; left -= 1) {
      await checked.last().click();
      await expect(checked).toHaveCount(left - 1);
    }
  };
  const team = await places('team-limit');
  const transport = await places('transport');
  expect(team.taken, 'more Agents checked than the Team limit').toBeGreaterThan(team.most);
  expect(team.most, 'a Team limit above the Transport cap').toBeGreaterThan(transport.most);
  const deploy = id(page, 'team-deploy');
  await expect(deploy).toBeDisabled();
  await expect(deploy).toHaveAttribute('title', /exceed the Team limit/);
  await uncheckDownTo(team.most);
  await expect(deploy).toBeDisabled();
  await expect(deploy).toHaveAttribute('title', /exceed the Transport cap/);
  await uncheckDownTo(transport.most);
  await expect(deploy).toBeEnabled();
});

/** The Health that each row tells for the end of a fight, whole and in order, e.g. 3 of "54 → 3/54" or "3.4 / 54.6". */
async function healthLeft(rows: Locator, pattern: RegExp): Promise<number[]> {
  return (await rows.allInnerTexts())
    .map((text) => Math.floor(Number(pattern.exec(text)?.[1])))
    .sort((a, b) => a - b);
}

/** On the Mission screen: begins the Tactical combat, retreats at once, and plays it to its end. */
async function retreatFromMission(page: Page): Promise<void> {
  await id(page, 'combat-begin').click();
  await id(page, 'combat-retreat').click();
  await id(page, 'combat-speed').selectOption('16');
  await id(page, 'combat-play').click();
  await id(page, 'mission-continue').click({ timeout: 60_000 });
  await expect(id(page, 'mission-screen')).toHaveCount(0);
}

/** Goes on in the Turn summary to the Mission, which stands after the Mission sites that are new. */
async function expectRetreatedInSummary(page: Page): Promise<void> {
  const kind = id(page, 'summary-kind');
  await expect(kind).toBeVisible({ timeout: 60_000 });
  while (/New/.test((await kind.textContent()) ?? '')) {
    await id(page, 'summary-next').click();
  }
  await expect(kind).toHaveText(/Retreated/);
}

test('CSCR, Missions dialog, and MSCR: a Mission goes by the Tactical combat that the Player leads', async ({
  page,
}) => {
  await campaignWithMission(page, 'play-mission');
  const turn = await id(page, 'turn').innerText();
  const dialog = id(page, 'missions-dialog');

  // Not yet leads back to the Campaign, whose Turn goes on.
  await id(page, 'advance-turn').click();
  await expect(dialog).toHaveAttribute('data-stage', 'ask');
  await id(page, 'missions-not-yet').click();
  await expect(dialog).toHaveCount(0);
  await expect(id(page, 'turn')).toHaveText(turn);

  // Whoever leaves the Tactical combat halfway is asked anew how the Mission is fought.
  await id(page, 'advance-turn').click();
  await id(page, 'mission-play').click();
  await id(page, 'combat-begin').click();
  await id(page, 'mission-leave').click();
  await id(page, 'confirm-ok').click();
  await expect(id(page, 'mission-screen')).toHaveCount(0);
  await expect(dialog).toHaveAttribute('data-stage', 'ask');

  // One that the Player has played stands, also over a reload of the page: nothing offers to redo it.
  await id(page, 'mission-play').click();
  await retreatFromMission(page);
  await expect(dialog).toHaveAttribute('data-stage', 'done', { timeout: 60_000 });
  await page.reload();
  await id(page, 'advance-turn').click();
  await expect(id(page, 'missions-note')).toHaveText('Your Agents retreated. You led your Agents.', {
    timeout: 60_000,
  });
  await expect(id(page, 'mission-watch')).toBeVisible();
  await expect(id(page, 'mission-redo')).toHaveCount(0);
  await id(page, 'missions-continue').click();
  await expect(id(page, 'turn')).toHaveText(String(Number(turn) + 1));
  await id(page, 'turn-summary-report').click();
  await page.locator('[data-testid^="combat-mission-"]').click();
  await expect(id(page, 'watch-shown-mission')).toBeVisible();
  await expect(id(page, 'redo-shown-mission')).toHaveCount(0);
});

test('TRVIEW, Watching the Tactical combat of a Mission, and MISSION, Redoing a Mission: Watch shows the fight of the Tactical combat report, and Redo puts another in its place', async ({
  page,
}) => {
  await campaignWithMission(page, 'watch-mission');
  const turn = Number(await id(page, 'turn').innerText());
  await id(page, 'advance-turn').click();
  await autoResolveMission(page);
  await id(page, 'missions-continue').click();
  await expect(id(page, 'turn')).toHaveText(String(turn + 1));
  await id(page, 'turn-summary-report').click();
  await page.locator('[data-testid^="combat-mission-"]').click();
  const sides = id(page, 'combatants').locator('tbody');
  await expect(sides).toHaveCount(2);

  await id(page, 'watch-shown-mission').click();
  const slider = id(page, 'recorded-slider');
  await expect(slider).toBeEnabled({ timeout: 60_000 });
  // It can be watched from its start before the whole of it is played out, also by single Ticks.
  await id(page, 'combat-play').click();
  await expect(id(page, 'combat-play')).toHaveText(/^Play/);
  await slider.fill('100');
  const time = id(page, 'combat-replay-time');
  await expect(time).toHaveText(/^10\.0\//);
  await id(page, 'combat-replay-step-on-1-tick').click();
  await expect(time).toHaveText(/^10\.1\//);
  await id(page, 'combat-replay-step-back-1-tick').click();
  await expect(time).toHaveText(/^10\.0\//);
  await slider.fill((await slider.getAttribute('max')) ?? '');
  await expect(id(page, 'recorded-played')).toHaveCount(0, { timeout: 60_000 });
  for (const [place, side] of (['agents', 'enemies'] as const).entries()) {
    const told = await healthLeft(
      sides.nth(place).locator('tr[data-testid^="combatant-"] > td:nth-child(3)'),
      /→\s*(\d+)/,
    );
    expect(told.length, `the ${side} in the report`).toBeGreaterThan(0);
    await expect
      .poll(() => healthLeft(page.locator(`[data-testid^="combat-health-${side}-"]`), /^([\d.]+)/), {
        message: `the Health left of the ${side}`,
      })
      .toEqual(told);
  }
  await id(page, 'combat-simulator-close').click();
  await expect(id(page, 'mission-screen')).toHaveCount(0);

  // The Turn ends anew by the Tactical combat that the Player leads, and it can be redone once more.
  await id(page, 'redo-shown-mission').click();
  await retreatFromMission(page);
  await expectRetreatedInSummary(page);
  await expect(id(page, 'turn')).toHaveText(String(turn + 1));
  await expect(page.locator('[data-testid^="redo-summary-"]')).toBeVisible();
});

test('MISSION, Settling a Mission quickly: the Missions dialog tells the odds and settles a Mission by them, the Turn report says so, and it can be redone', async ({
  page,
}) => {
  await campaignWithMission(page, 'settled-mission');
  const turn = Number(await id(page, 'turn').innerText());
  await id(page, 'advance-turn').click();
  await expect(id(page, 'mission-odds')).toHaveText(/%$/);
  await id(page, 'mission-settle').click();
  await expect(id(page, 'missions-dialog')).toHaveAttribute('data-stage', 'done');
  await expect(id(page, 'missions-note')).toContainText('It was settled quickly.');
  await expect(id(page, 'mission-watch')).toHaveCount(0);
  await expect(id(page, 'mission-redo')).toBeVisible();
  await id(page, 'missions-continue').click();
  await expect(id(page, 'turn')).toHaveText(String(turn + 1));
  await id(page, 'turn-summary-report').click();
  await page.locator('[data-testid^="combat-mission-"]').click();
  await expect(id(page, 'view-report')).toContainText('· Settled quickly');
  await expect(id(page, 'watch-shown-mission')).toHaveCount(0);

  // Whoever redoes it leads its Tactical combat, which nobody has fought yet.
  await id(page, 'redo-shown-mission').click();
  await retreatFromMission(page);
  await expectRetreatedInSummary(page);
  await expect(id(page, 'turn')).toHaveText(String(turn + 1));
});

test('CSCR, Autopilot settings: with Settle quickly on, nobody fights the Missions that Autopilot ends a Turn with', async ({
  page,
}) => {
  await campaignWithMission(page, 'autopilot-settles');
  await showStatusBar(page);
  const turn = Number(await id(page, 'turn').innerText());
  await showAutopilotControls(page);
  await id(page, 'autopilot-toggle').click();
  await id(page, 'autopilot-settles-quickly').click();
  await expect(id(page, 'autopilot-settles-quickly')).toBeChecked();
  await id(page, 'autopilot-turns').fill('1');
  await id(page, 'autopilot-many').click();
  await expect(id(page, 'turn')).toHaveText(String(turn + 1), { timeout: 60_000 });
  await expect(id(page, 'autopilot-active')).toHaveCount(0);
  await id(page, 'turn-summary-report').click();
  await page.locator('[data-testid^="combat-mission-"]').click();
  await expect(id(page, 'view-report')).toContainText('· Settled quickly');
});

test('VIS, Tables: a table keeps its header row in view while its rows scroll, on its own or with its view', async ({
  page,
}) => {
  // The Prologue leaves a History and Agents enough for long tables.
  await page.setViewportSize(REFERENCE_WINDOW);
  await showcaseCampaign(page, 'sticky-headers');
  const checked: string[] = [];
  for (const viewId of ['history', 'agents', 'storage']) {
    await id(page, `nav-${viewId}`).click();
    await expect(id(page, `view-${viewId}`)).toBeVisible();
    // Scrolls the area the first long table's rows scroll in until the table's top has passed out of view, and
    // reports how far its header row then stands from the top of that area; null when no table is long enough.
    const gap = await id(page, `view-${viewId}`).evaluate((root) => {
      for (const table of root.querySelectorAll('table.grid')) {
        let box: HTMLElement | null = table.parentElement;
        while (
          box !== null &&
          !(
            ['auto', 'scroll'].includes(getComputedStyle(box).overflowY) &&
            box.scrollHeight > box.clientHeight
          )
        ) {
          box = box.parentElement;
        }
        const header = table.querySelector('thead th');
        if (box === null || header === null) {
          continue;
        }
        box.scrollTop += table.getBoundingClientRect().top - box.getBoundingClientRect().top + 40;
        if (table.getBoundingClientRect().top >= box.getBoundingClientRect().top) {
          continue;
        }
        return Math.round(header.getBoundingClientRect().top - box.getBoundingClientRect().top);
      }
      return null;
    });
    if (gap !== null) {
      expect(gap, `the header row of the ${viewId} table`).toBe(0);
      checked.push(viewId);
    }
    await page.keyboard.press('Escape');
  }
  expect(checked.length, 'views with a table long enough to scroll').toBeGreaterThan(0);

  // VIS, Tables; MVIEW, Concluded Mission site: a table in a pane that scrolls keeps its header row at the pane's top
  // edge, with nothing of its rows showing above it.
  await id(page, 'nav-missions').click();
  // MVIEW, Deployment: in the Reference window, the whole deployment part, its Deploy button included, is in view without
  // scrolling the pane.
  const activePane = page.locator('[data-testid^="site-details-"]');
  await expect(activePane.getByTestId('deployment')).toBeVisible();
  const paneBottom = await activePane.evaluate((pane) => pane.getBoundingClientRect().bottom);
  const deployBottom = await activePane
    .locator('[data-testid^="deploy-mission-site-"]')
    .evaluate((button) => button.getBoundingClientRect().bottom);
  expect(deployBottom, 'the bottom of the Deploy button in the Reference window').toBeLessThanOrEqual(
    paneBottom,
  );
  // VIS, Screen limit: Ctrl+X turns it on, and again off.
  await page.keyboard.press('Control+x');
  await expect(page.locator('.screen-limited')).toHaveCount(1);
  await page.keyboard.press('Control+x');
  await expect(page.locator('.screen-limited')).toHaveCount(0);
  await id(page, 'missions-concluded').click();
  const details = page.locator('[data-testid^="site-details-"]');
  await expect(details).toBeVisible();
  // Null for a Mission site without a Mission. The pane is made low, so that it scrolls past the header row even after a
  // Mission with few Enemies.
  let headerGap: number | null = null;
  for (const site of await id(page, 'view-missions').locator('.pane-list [data-testid^="site-"]').all()) {
    await site.click();
    headerGap = await details.evaluate((pane) => {
      pane.style.maxHeight = '240px';
      const table = pane.querySelector('[data-testid="concluded-enemies"] table.grid');
      const header = table?.querySelector('thead th');
      if (table === null || table === undefined || header === null || header === undefined) {
        return null;
      }
      pane.scrollTop = table.getBoundingClientRect().top - pane.getBoundingClientRect().top + 30;
      return Math.round(header.getBoundingClientRect().top - pane.getBoundingClientRect().top);
    });
    if (headerGap !== null) {
      break;
    }
  }
  expect(headerGap, 'the header row of the Enemies table of a Concluded Mission site').toBe(0);
  // MVIEW, Selected Mission site and Concluded Mission site: the Turn its Mission was deployed, and under the tables
  // the Equipment its Combat spent, as the Turn Report View shows it.
  await expect(details.getByTestId('site-turn-deployed')).toHaveText(/^\d+$/);
  await expect(details.getByTestId('concluded-equipment').getByTestId('equipment-spent')).toContainText(
    /worth \d/,
  );
  await page.keyboard.press('Escape');

  // VIS, Alignment, Controls stay still: expanding Archived in the Leads View makes its pane scroll, yet no count of
  // the Lead list moves sideways.
  await id(page, 'nav-leads').click();
  const toggle = id(page, 'leads-archived-toggle');
  await expect(toggle).toBeVisible();
  const counts = page.locator('.pane-list .sit-group-head .figure');
  const rightEdges = async () =>
    (await counts.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().right))).map(
      Math.round,
    );
  const before = await rightEdges();
  await toggle.click();
  await expect(toggle).toContainText('▾');
  expect(await rightEdges(), 'the right edges of the counts').toEqual(before);
  // Whether or not the list scrolls, its pane keeps the room of the scrollbar.
  const gutter = await page
    .locator('.pane-list')
    .evaluate((pane: HTMLElement) => pane.offsetWidth - pane.clientWidth);
  expect(gutter, 'the room of the scrollbar of the Lead list').toBeGreaterThan(0);
});

test('VIS, Tables: a right-click on a table opens no browser menu', async ({ page }) => {
  await newCampaign(page, 'no-context-menu');
  await openAgents(page);
  // A right-click on a cell that gives it no meaning, e.g. an Agent's exhaustion, is cancelled.
  const prevented = await page
    .locator('[data-testid="agents-grid"] tbody tr td')
    .last()
    .evaluate(
      (cell) => !cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })),
    );
  expect(prevented, 'the browser menu of a table cell').toBe(true);
  // Outside a table the browser keeps its menu.
  const outside = await id(page, 'view-agents')
    .locator('.detail-title')
    .first()
    .evaluate(
      (title) => !title.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })),
    );
  expect(outside, 'the browser menu outside a table').toBe(false);
});

test('VIS, Tooltips: a cell of the Agent table under the pointer stays the same element, so its tooltip stays', async ({
  page,
}) => {
  // The Window check measures the window every 500 ms; neither that nor a re-render may replace the cell's elements.
  await newCampaign(page, 'steady-cells');
  await openAgents(page);
  const cell = id(page, 'assignment-picker-agent-1');
  await cell.hover();
  await cell.evaluate((element) => {
    element.setAttribute('data-probe', '');
  });
  await page.waitForTimeout(1_500);
  await expect(page.locator('[data-probe]')).toHaveCount(1);
  // A Player action changes the state, which makes the columns again; the other rows' cells stay.
  await id(page, 'assignment-picker-agent-2').click();
  await id(page, 'assign-agent-2-training').click();
  await expect(id(page, 'agent-agent-2')).toContainText('Training');
  await expect(page.locator('[data-probe]')).toHaveCount(1);
});

test('AVIEW, Row filters: Rested shows only the Agents whose exhaustion is 0', async ({ page }) => {
  // A new Campaign's Agents start Rested, so the filter shows every one of them, as All does.
  await newCampaign(page, 'fully-rested');
  await openAgents(page);
  const all = (await id(page, 'filter-all').innerText()).replace(/\D/g, '');
  await expect(id(page, 'filter-rested')).toHaveText(`Rested ${all}`);
  // AVIEW, Row filters, Hide exhausted: its tooltip states the exhaustion above which it hides Agents.
  await expect(
    page.locator('label.hide-check').filter({ hasText: 'Hide exhausted' }).first(),
  ).toHaveAttribute(
    'title',
    'Hides every Agent whose exhaustion is above 30, i.e. too exhausted to start work',
  );
  await id(page, 'filter-rested').click();
  await expect(id(page, 'filter-rested')).toHaveAttribute('aria-pressed', 'true');
  await expect(id(page, 'agents-grid').locator('tbody tr')).toHaveCount(Number(all));
});

test('VIS, Dialogs: Dismiss asks in the game’s own dialog, naming each Agent with its number, and Escape cancels', async ({
  page,
}) => {
  await newCampaign(page, 'dismiss-confirmation');
  await openAgents(page);
  await selectOnly(page, ['agent-1']);
  const row = id(page, 'agent-agent-1');
  const name = (await row.locator('td').nth(1).innerText()).trim();
  await id(page, 'dismiss').click();
  await expect(id(page, 'confirm')).toContainText('Dismiss an Agent?');
  // AVIEW, Header: the confirmation names each Agent by its Agent name and the number of its Instance ID.
  await expect(id(page, 'confirm')).toContainText(`${name} (1)`);
  await expect(id(page, 'confirm-cancel')).toBeFocused();
  // Escape declines the confirmation only, leaving the Agents View open and the Agent Serving.
  await page.keyboard.press('Escape');
  await expect(id(page, 'confirm')).toHaveCount(0);
  await expect(id(page, 'agents-grid')).toBeVisible();
  await expect(row).toHaveCount(1);
  await id(page, 'dismiss').click();
  await id(page, 'confirm-ok').click();
  await expect(id(page, 'confirm')).toHaveCount(0);
  await expect(row).toHaveCount(0);
});

test('LVIEW, Team: an Agent name opens the Agent details, and Escape returns to the Leads View', async ({
  page,
}) => {
  await newCampaign(page, 'leads-agent-details');
  await id(page, 'nav-leads').click();
  const candidate = page.locator('[data-testid^="team-candidate-"]').first();
  // GUI, Agent shown by name: the button shows the Agent name, so the Agent is told apart by its test ID.
  const agentId = ((await candidate.getAttribute('data-testid')) ?? '').replace('team-candidate-', '');
  await candidate.click();
  await expect(id(page, `agent-details-view-${agentId}`)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(id(page, 'view-leads')).toBeVisible();
  // Opening the details checked nothing.
  await expect(id(page, `team-pick-${agentId}`)).not.toBeChecked();
});

test('STVIEW, Trading: the Storage View buys through its trade panel, on the right of its table', async ({
  page,
}) => {
  await newCampaign(page, 'storage-trade');
  await id(page, 'nav-storage').click();
  const ammo = id(page, 'storage-pistol_ammo');
  const ownedBefore = Number((await ammo.locator('td').nth(2).innerText()).replaceAll(',', ''));
  const control = id(page, 'trade-pistol_ammo');
  await control.getByRole('button', { name: 'Buy 10 more Pistol ammo' }).click({ modifiers: ['Shift'] });
  await control.getByRole('button', { name: 'Buy 10 more Pistol ammo' }).click();
  // STVIEW, Trade count: a purchase shows as a signed count above 0, in steps of the rounds that its price is for, and
  // the left arrow buys a step fewer.
  await expect(control.locator('input')).toHaveValue('+110');
  await control.getByRole('button', { name: 'Buy 10 fewer Pistol ammo' }).click();
  await expect(control.locator('input')).toHaveValue('+100');
  await expect(id(page, 'trade-bar')).toContainText('100 Pistol ammo');
  // STVIEW: the Storage View covers the whole screen, and the trade panel stands on the right of the table.
  await expect(id(page, 'nav-storage')).toHaveCount(0);
  const table = await id(page, 'storage-table').boundingBox();
  const bar = await id(page, 'trade-bar').boundingBox();
  expect(bar?.x ?? 0).toBeGreaterThanOrEqual((table?.x ?? 0) + (table?.width ?? 0));
  await id(page, 'trade').click();
  await expect(ammo.locator('td').nth(2)).toHaveText((ownedBefore + 100).toLocaleString('en-US'));
});

test('CSIM, Opening the Combat simulator: the developer tools show its button on the Main menu', async ({
  page,
}) => {
  await newCampaign(page, 'combat-simulator');
  await id(page, 'open-settings').click();
  await id(page, 'open-developer').click();
  // Dev mode gates the checkbox.
  await expect(id(page, 'dev-show-simulators')).toBeDisabled();
  await id(page, 'dev-mode').check();
  await expect(id(page, 'dev-show-simulators')).not.toBeChecked();
  await id(page, 'dev-show-simulators').click();
  await expect(id(page, 'dev-show-simulators')).toBeChecked();
  await id(page, 'close-developer').click();
  await id(page, 'to-menu').click();
  // The close control joins the header's buttons once the Campaign saves are listed, and moves them.
  await expect(id(page, 'menu-close')).toBeVisible();
  // MENU, Layout: the header's buttons keep their one row, to the right of the title.
  const title = await page.getByRole('heading', { name: 'Continuity – Demo' }).boundingBox();
  const simulators = await id(page, 'open-simulators').boundingBox();
  const close = await id(page, 'menu-close').boundingBox();
  expect(close!.y).toBe(simulators!.y);
  expect(simulators!.y).toBeLessThan(title!.y + title!.height);
  // MENU, Simulators: the Simulators dialog offers the Combat simulator.
  await id(page, 'open-simulators').click();
  await expect(id(page, 'open-combat-simulator')).toHaveText('Combat simulator');
  await id(page, 'open-combat-simulator').click();
  await expect(id(page, 'combat-simulator')).toBeVisible();
  await id(page, 'combat-simulator-close').click();
  await expect(id(page, 'open-simulators')).toBeVisible();
});

test('CSCR, Globe devastation controls: the developer tools show them at the top left of the Globe stage', async ({
  page,
}) => {
  await newCampaign(page, 'globe-devastation');
  await expect(id(page, 'globe-devastation')).toHaveCount(0);
  await id(page, 'open-settings').click();
  await id(page, 'open-developer').click();
  await id(page, 'dev-mode').check();
  await id(page, 'dev-show-devastation').click();
  await expect(id(page, 'dev-show-devastation')).toBeChecked();
  await id(page, 'close-developer').click();
  // At the top left corner of the Globe stage.
  const stage = await id(page, 'globe-stage').boundingBox();
  const controls = await id(page, 'globe-devastation').boundingBox();
  expect((controls?.x ?? 0) - (stage?.x ?? 0)).toBeLessThan(40);
  expect((controls?.y ?? 0) - (stage?.y ?? 0)).toBeLessThan(40);
  // A Session starts with the globe following Panic, which is 0 in a new Campaign, and with every effect on.
  await expect(id(page, 'globe-devastation-shown')).toHaveText('0%');
  await expect(id(page, 'globe-devastation-follow')).toBeDisabled();
  for (const [effect, label] of [
    ['debris', 'Ash in orbit'],
    ['bloom', 'Bloom'],
    ['sky', 'Dim sun'],
  ] as const) {
    await expect(id(page, `globe-devastation-${effect}`)).toBeChecked();
    await expect(id(page, 'globe-devastation').getByLabel(label)).toBeVisible();
  }
  await id(page, 'globe-devastation-level').fill('70');
  await expect(id(page, 'globe-devastation-shown')).toHaveText('70%');
  await id(page, 'globe-devastation-bloom').uncheck();
  // Hidden while a Detail view covers the Globe stage, and back holding what they held.
  await id(page, 'nav-agents').click();
  await expect(id(page, 'globe-devastation')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(id(page, 'globe-devastation-shown')).toHaveText('70%');
  await expect(id(page, 'globe-devastation-bloom')).not.toBeChecked();
  // "Follow Panic" gives the devastation back to Panic.
  await id(page, 'globe-devastation-follow').click();
  await expect(id(page, 'globe-devastation-shown')).toHaveText('0%');
  await expect(id(page, 'globe-devastation-follow')).toBeDisabled();
});

test('TUTOR: a Tutorial bubble opens its note, disappears after its lifetime, and stays in the Compendium', async ({
  page,
}) => {
  await newCampaign(page, 'tutorials');
  // A Fixture value of the Tutorial bubble lifetime: one of the Player's Advance turns.
  await id(page, 'open-settings').click();
  await id(page, 'setting-tutorialBubbleLifetime').fill('1');
  await id(page, 'setting-tutorialBubbleLifetime').press('Enter');
  // GUI, Changed settings: the row opens collapsed, so it is expanded to read its lines.
  await id(page, 'changed-settings-toggle').click();
  await expect(id(page, 'changed-settings')).toContainText('Tutorial bubble lifetime: 1 Turn');
  await id(page, 'close-settings').click();

  const bubble = id(page, 'tutorial-bubble-campaign_screen.panic');
  await expect(bubble).toHaveAttribute('data-look', 'new');
  await expect(bubble).toHaveAccessibleName(/^Tutorial: \S/);
  // Just outside the top right corner of the Panic value, covering none of it.
  const panic = await id(page, 'panic').boundingBox();
  const box = await bubble.boundingBox();
  expect(box!.x + box!.width).toBeGreaterThan(panic!.x + panic!.width);
  expect(box!.y).toBeLessThan(panic!.y);

  // Selecting it opens its note and records it; Escape closes the note and nothing else.
  await bubble.click();
  await expect(id(page, 'tutorial-note')).toBeVisible();
  await expect(id(page, 'tutorial-note-expiry')).toHaveText('Disappears after this Turn');
  await expect(bubble).toHaveAttribute('data-look', 'seen');
  await id(page, 'nav-agents').click();
  await expect(id(page, 'tutorial-note')).toHaveCount(0);
  await expect(id(page, 'tutorial-bubble-agents_view.hire')).toBeVisible();
  await id(page, 'tutorial-bubble-agents_view.hire').click();
  await expect(id(page, 'tutorial-note')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(id(page, 'tutorial-note')).toHaveCount(0);
  await expect(id(page, 'view-agents')).toBeVisible();
  // The note never blocks play: a click outside it closes it and still does what it clicks.
  await id(page, 'tutorial-bubble-agents_view.equip').click();
  await expect(id(page, 'tutorial-note')).toBeVisible();
  await expect(id(page, 'select-all')).not.toBeChecked();
  await id(page, 'select-all').click();
  await expect(id(page, 'tutorial-note')).toHaveCount(0);
  await expect(id(page, 'select-all')).toBeChecked();

  // Tutorial progress and the Player Turn count are left out of Changed settings.
  await showStatusBar(page);
  await id(page, 'open-settings').click();
  // GUI, Changed settings: the row opens collapsed, so it is expanded to read its lines.
  await id(page, 'changed-settings-toggle').click();
  await expect(id(page, 'changed-settings')).not.toContainText('Tutorial progress');
  await expect(id(page, 'changed-settings')).not.toContainText('Player Turn count');
  await id(page, 'close-settings').click();

  // After one Advance turn the Player requested, the opened bubbles disappear; the others stay.
  await id(page, 'advance-turn').click();
  await afterAdvance(page, '2');
  await expect(bubble).toHaveCount(0);
  await expect(id(page, 'tutorial-bubble-campaign_screen.advance_turn')).toHaveAttribute('data-look', 'new');

  // TUTOR, Tutorials in the Compendium: the Tutorials section of Guide, after its Guides, lists every bubble the Player
  // can see, whether opened or not and whether disappeared or not: the three opened ones and at least the new one
  // beside Advance turn. Tutorials is no category tab of its own.
  await id(page, 'nav-compendium').click();
  const tabs = id(page, 'compendium-categories').getByRole('tab');
  await expect(tabs.nth(0)).toHaveText('Guide');
  await expect(tabs.filter({ hasText: /^Tutorials$/ })).toHaveCount(0);
  const sections = id(page, 'compendium-articles').locator('.list-group');
  await expect(sections.nth(0)).toHaveAttribute('data-testid', 'article-section-Guides');
  await expect(sections.nth(1)).toHaveAttribute('data-testid', 'article-section-Tutorials');
  await expect(sections.nth(1).locator('.sit-group-head')).toHaveText('Tutorials');
  const tutorials = id(page, 'article-section-Tutorials').locator('.list-row');
  const listed = await tutorials.count();
  expect(listed).toBeGreaterThanOrEqual(4);
  await page.keyboard.press('Escape');

  // Whatever Tutorials on is, the section lists the same bubbles.
  await id(page, 'open-settings').click();
  await id(page, 'settings-tutorials').uncheck();
  await id(page, 'close-settings').click();
  await expect(bubble).toHaveCount(0);
  await expect(id(page, 'tutorial-bubble-campaign_screen.advance_turn')).toHaveCount(0);
  await id(page, 'nav-compendium').click();
  await expect(tutorials).toHaveCount(listed);
  await page.keyboard.press('Escape');

  // Reset tutorials makes every bubble new again.
  await id(page, 'open-settings').click();
  await id(page, 'settings-tutorials').check();
  await id(page, 'reset-tutorials').click();
  await id(page, 'close-settings').click();
  await expect(bubble).toHaveAttribute('data-look', 'new');
});

/** Drags one Agent badge onto an element, with the pointer, as the Player does. */
async function dragOnto(page: Page, from: string, onto: string): Promise<void> {
  const start = await id(page, from).boundingBox();
  const end = await id(page, onto).first().boundingBox();
  if (start === null || end === null) {
    throw new Error(`Cannot drag ${from} onto ${onto}`);
  }
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + 30, start.y + 30, { steps: 4 });
  await page.mouse.move(end.x + end.width / 2, end.y + 12, { steps: 8 });
  await page.mouse.up();
}

/** Opens the Agents View, which shows the Agent grid while the Agents View layout is Grid. */
async function openAgentsGrid(page: Page): Promise<void> {
  await openView(page, 'agents');
  await expect(id(page, 'agent-grid')).toBeVisible();
}

test('AVIEW, Agent grid: the layout switch shows the Agent grid, a drag assigns, and the layout outlasts a reload', async ({
  page,
}) => {
  await newCampaign(page, 'agent-grid');
  await openAgents(page);
  await id(page, 'layout-grid').click();
  await expect(id(page, 'agent-grid')).toBeVisible();
  await expect.poll(() => storedConfiguration(page)).toContain('agentsViewLayout');

  // AVIEW, Assignment groups: Deployed shows Free slots and New only while a Mission site is Active, and otherwise
  // "No Mission sites".
  const noSites = (await id(page, 'no-mission-sites').count()) > 0;
  await expect(id(page, 'new-mission')).toHaveCount(noSites ? 0 : 1);
  expect((await id(page, 'slot-deployed').count()) === 0).toBe(noSites);

  // AVIEW, Agent grid: every Agent the row filters show is an Agent badge in its Assignment group.
  const first = await id(page, 'group-standby').locator('[data-agent]').first().getAttribute('data-agent');
  expect(first).not.toBeNull();
  const agent = first ?? '';

  // AVIEW, Selecting and dragging: dropping on Training assigns the Agent there.
  await dragOnto(page, `badge-${agent}`, 'group-training');
  await expect(id(page, 'group-training').getByTestId(`badge-${agent}`)).toBeVisible();

  // AVIEW, Selecting and dragging: dropping on New opens the picker, and a choice starts the Investigation.
  const second = await id(page, 'group-standby').locator('[data-agent]').first().getAttribute('data-agent');
  await dragOnto(page, `badge-${second ?? ''}`, 'new-investigation');
  await expect(id(page, 'agent-grid-picker')).toBeVisible();
  await id(page, 'agent-grid-picker').locator('[data-testid^="pick-choice-"]').first().click();
  await expect(id(page, 'group-investigating').getByTestId(`badge-${second ?? ''}`)).toBeVisible();

  // AVIEW, Selecting and dragging: a click adds the Agent to the selection, without a held key, a click on a selected
  // Agent removes it, and Escape clears the selection.
  await id(page, `badge-${agent}`).click();
  await expect(id(page, 'agents-selected')).toHaveText('1 selected');
  const other =
    (await id(page, 'group-standby').locator('[data-agent]').first().getAttribute('data-agent')) ?? '';
  expect(other).not.toBe('');
  await id(page, `badge-${other}`).click();
  await expect(id(page, 'agents-selected')).toHaveText('2 selected');
  await id(page, `badge-${other}`).click();
  await expect(id(page, 'agents-selected')).toHaveText('1 selected');
  await page.keyboard.press('Escape');
  await expect(id(page, 'agents-selected')).toHaveText('0 selected');

  // AVIEW, Selecting and dragging: a drag from the empty Agent grid draws a rectangle that adds the Agent badges it
  // touches, without a held key.
  const standbyBox = await id(page, 'group-standby').boundingBox();
  if (standbyBox === null) {
    throw new Error('Standby is not shown');
  }
  const standbyCount = await id(page, 'group-standby').locator('[data-agent]').count();
  await page.mouse.move(standbyBox.x + standbyBox.width - 4, standbyBox.y + standbyBox.height - 4);
  await page.mouse.down();
  await page.mouse.move(standbyBox.x + 4, standbyBox.y + 30, { steps: 8 });
  await page.mouse.up();
  await expect(id(page, 'agents-selected')).toHaveText(`${standbyCount} selected`);
  await page.keyboard.press('Escape');
  await expect(id(page, 'agents-selected')).toHaveText('0 selected');

  // AVIEW, Selecting and dragging: a Ctrl-click opens the Agent details, and Escape returns to the Agent grid.
  await id(page, `badge-${other}`).click({ modifiers: ['Control'] });
  await expect(id(page, `agent-details-view-${other}`)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(id(page, 'agent-grid')).toBeVisible();
  await expect(id(page, 'agents-selected')).toHaveText('0 selected');
  await expect(id(page, 'agent-grid')).toBeVisible();

  // AVIEW, Agent badges: the "?" opens the Help note, which draws Agent badges.
  await id(page, 'agent-grid-help').click();
  await expect(id(page, 'agent-grid-help-note').locator('.agent-badge').first()).toBeVisible();
  await page.keyboard.press('Escape');

  // AVIEW, Row filters: they apply to the Agent grid as to the Agent table.
  await id(page, 'filter-away').click();
  await expect(id(page, 'group-training').locator('[data-agent]')).toHaveCount(0);
  await id(page, 'filter-all').click();

  // AVIEW, Agent grid: the choice is the Global configuration setting Agents View layout.
  await page.reload();
  await openAgentsGrid(page);
  await id(page, 'layout-table').click();
  await expect(id(page, 'agents-grid')).toBeVisible();
});

test('AVIEW, Agent grid: a drop on a Free slot of Deployed opens the Deploy table with the dropped Agent checked', async ({
  page,
}) => {
  // The Prologue leaves an Active Mission site and Agents on Standby.
  await showcaseCampaign(page, 'grid-deploy');
  await openAgents(page);
  await id(page, 'layout-grid').click();
  await expect(id(page, 'no-mission-sites')).toHaveCount(0);
  const inBase = id(page, 'group-standby').locator('[data-agent]:not(.agent-badge-transit)');
  const agent = (await inBase.first().getAttribute('data-agent')) ?? '';
  expect(agent).not.toBe('');

  // AVIEW, Selecting and dragging: the picker names the Mission site; the choice opens the Deploy table as a Follow,
  // with the Agent checked and nothing deployed yet. MVIEW, Deploy grid: while the Agents View layout is Grid, the
  // Deploy table stands as the Deploy grid, the checked Agent in Team.
  await dragOnto(page, `badge-${agent}`, 'slot-deployed');
  await expect(id(page, 'agent-grid-picker')).toBeVisible();
  await id(page, 'agent-grid-picker').locator('[data-testid^="pick-choice-"]').first().click();
  await expect(id(page, 'team-equip')).toBeVisible();
  await expect(id(page, 'equip-group-team').getByTestId(`equip-badge-${agent}`)).toBeVisible();
  await expect(id(page, 'team-deploy')).toHaveText('Deploy 1');

  // The Back control returns to the Agent grid, the Agent still on Standby.
  await id(page, 'view-back').click();
  await expect(id(page, 'group-standby').getByTestId(`badge-${agent}`)).toBeVisible();
});

/** Presses the pointer on an element and moves it past the drag threshold, as the Player starts a drag. */
async function startDrag(page: Page, from: ReturnType<Page['getByTestId']>): Promise<void> {
  const start = await from.boundingBox();
  if (start === null) {
    throw new Error('Cannot start a drag');
  }
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + start.width / 2 - 30, start.y + start.height / 2 + 20, { steps: 4 });
}

/** Moves a started drag over an element. */
async function dragOver(page: Page, onto: ReturnType<Page['getByTestId']>): Promise<void> {
  const end = await onto.boundingBox();
  if (end === null) {
    throw new Error('Cannot drag over the element');
  }
  await page.mouse.move(end.x + end.width / 2, end.y + Math.min(12, end.height / 2), { steps: 8 });
}

/** The Fallback Weapon's Item rack: the first Weapon rack that holds "∞". */
function fallbackWeaponRack(page: Page) {
  return id(page, 'item-racks').locator('[data-rack]').filter({ hasText: '∞' }).first();
}

/** The Item rack of the weakest Weapon that shoots: the last one with Ammo, because the racks go from the strongest down. */
function weakestGunRack(page: Page) {
  return id(page, 'item-racks').locator('[data-rack]').filter({ hasText: 'ammo' }).last();
}

test('AVIEW, Equip grid: with the layout Grid, an Item rack dragged onto an Equip badge or pressed equips Agents', async ({
  page,
}) => {
  await newCampaign(page, 'equip-grid');
  await openAgents(page);
  await id(page, 'layout-grid').click();
  await id(page, 'open-equip').click();
  await expect(id(page, 'equip-badge-grid')).toBeVisible();
  // AVIEW, Equip grid: the Table and Grid switch, the Storage button, and Buy missing Ammo.
  await expect(id(page, 'layout-table')).toBeVisible();
  // AVIEW, Equip grid: each Assignment group has its own sort control, by default by the value under Shade by; pressed
  // again, it reverses.
  const valueSort = id(page, 'equip-sort-standby-value');
  await expect(valueSort).toHaveAttribute('aria-pressed', 'true');
  await expect(id(page, 'equip-sort-training-value')).toHaveAttribute('aria-pressed', 'true');
  await valueSort.click();
  await expect(valueSort.locator('.sort-arrow')).toHaveText('▲');
  await id(page, 'equip-sort-training-armor').click();
  await expect(id(page, 'equip-sort-training-armor')).toHaveAttribute('aria-pressed', 'true');
  await expect(valueSort).toHaveAttribute('aria-pressed', 'true');
  // AVIEW, Equip grid: the Hold button holds the chosen order, so that equipping moves no Equip badge; the chosen
  // order keeps its arrow.
  const hold = id(page, 'equip-hold-standby');
  await expect(hold).toHaveAttribute('aria-pressed', 'false');
  await hold.click();
  await expect(hold).toHaveAttribute('aria-pressed', 'true');
  await expect(valueSort.locator('.sort-arrow')).toHaveText('▲');
  const standbyOrder = async () =>
    id(page, 'equip-group-standby')
      .locator('[data-agent]')
      .evaluateAll((elements) => elements.map((element) => element.getAttribute('data-agent')));
  const heldOrder = await standbyOrder();
  await expect(id(page, 'equip-to-storage')).toBeVisible();
  await expect(id(page, 'buy-missing-ammo')).toBeVisible();

  const badges = id(page, 'equip-badge-grid').locator('[data-agent]');
  const agents: string[] = [];
  for (const badge of await badges.all()) {
    agents.push((await badge.getAttribute('data-agent')) ?? '');
  }
  expect(agents.length).toBeGreaterThanOrEqual(3);
  const [first = '', second = '', third = ''] = agents;
  const rack = fallbackWeaponRack(page);
  const fallbackName = (await rack.locator('.item-rack-title').innerText()).replace(/\s*\d+\s*$/, '').trim();

  // AVIEW, Equip grid: while an Item rack is dragged, each Equip badge shows the change of CR its Item would make,
  // and the line under the title row sums it over the Agents the drop would equip.
  await startDrag(page, rack);
  await dragOver(page, id(page, `equip-badge-${first}`));
  await expect(id(page, `equip-delta-${first}`)).toBeVisible();
  await expect(id(page, 'equip-grid-line')).toContainText('CR');
  await page.mouse.up();
  await expect(id(page, 'equip-grid-line')).toContainText(`${fallbackName} → 1 Agent`);
  await expect(id(page, `equip-delta-${first}`)).toHaveCount(0);
  await id(page, `equip-badge-${first}`).hover();
  await expect(id(page, 'equip-grid-line')).toContainText(fallbackName);

  // AVIEW, Equip grid: each click adds an Agent to the selection, without a held key, and pressing an Item rack equips
  // every selected Agent, in one Player action.
  await id(page, `equip-badge-${second}`).click();
  await id(page, `equip-badge-${third}`).click();
  await expect(id(page, `equip-badge-${third}`)).toHaveClass(/agent-badge-selected/);
  await rack.click();
  await expect(id(page, 'equip-grid-line')).toContainText(`${fallbackName} → 2 Agents`);
  // The held order of Standby stands, though equipping changed the CR of its Agents.
  expect(await standbyOrder()).toEqual(heldOrder);
  // Pointer on an Item rack outlines the Equip badges of the Agents that wear its Item.
  await rack.hover();
  for (const agent of [first, second, third]) {
    await expect(id(page, `equip-badge-${agent}`)).toHaveClass(/equip-badge-wearer/);
  }
  // Escape clears the selection, before it leaves the Equip grid.
  await page.keyboard.press('Escape');
  await expect(id(page, `equip-badge-${third}`)).not.toHaveClass(/agent-badge-selected/);
  await expect(id(page, 'equip-badge-grid')).toBeVisible();

  // AVIEW, Equip grid: dragging an Equip badge onto Training moves its Agent there, as in the Agent grid.
  const mover =
    (await id(page, 'equip-group-standby').locator('[data-agent]').first().getAttribute('data-agent')) ?? '';
  expect(mover).not.toBe('');
  await startDrag(page, id(page, `equip-badge-${mover}`));
  await dragOver(page, id(page, 'equip-group-training'));
  await expect(id(page, 'equip-group-training')).toHaveClass(/drop-ok/);
  await expect(id(page, 'equip-grid-line')).toContainText('Training');
  await page.mouse.up();
  await expect(id(page, 'equip-group-training').getByTestId(`equip-badge-${mover}`)).toBeVisible();

  // AVIEW, Equip grid: the "?" opens the Help note, which draws Equip badges.
  await id(page, 'equip-grid-help').click();
  await expect(id(page, 'equip-grid-help-note').locator('.equip-badge').first()).toBeVisible();
  await page.keyboard.press('Escape');

  // AVIEW, Selecting and dragging: a Ctrl-click on an Equip badge opens its Agent details, as a Follow, from which
  // Escape returns to the Equip grid.
  await id(page, `equip-badge-${first}`).click({ modifiers: ['Control'] });
  await expect(id(page, `agent-details-view-${first}`)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(id(page, 'equip-badge-grid')).toBeVisible();

  // The switch sets the Agents View layout: Table shows the Equip table again.
  await id(page, 'layout-table').click();
  await expect(id(page, 'equip-grid')).toBeVisible();
  await expect(id(page, 'equip-badge-grid')).toHaveCount(0);
});

test('MVIEW, Deploy grid: a drag into Team checks an Agent, Best kit equips the team, and Deploy deploys it', async ({
  page,
}) => {
  // The Prologue leaves an Active Mission site and Deployable Agents.
  await showcaseCampaign(page, 'deploy-grid');
  await openAgents(page);
  await id(page, 'layout-grid').click();
  await expect(id(page, 'agent-grid')).toBeVisible();
  await openView(page, 'missions');
  await page.locator('[data-testid^="deploy-mission-site-"]').click();
  await expect(id(page, 'equip-badge-grid')).toBeVisible();
  await expect(id(page, 'equip-group-team').locator('[data-agent]')).toHaveCount(0);
  await expect(id(page, 'equip-slot-team').first()).toBeVisible();
  await expect(id(page, 'best-kit')).toBeDisabled();
  await expect(id(page, 'team-deploy')).toBeDisabled();

  // MVIEW, Deploy grid: Hide recovering stands checked and disabled, and the Deploy table keeps its own choice.
  await expect(id(page, 'deploy-hide-recovering')).toBeChecked();
  await expect(id(page, 'deploy-hide-recovering')).toBeDisabled();
  await id(page, 'layout-table').click();
  await expect(id(page, 'deploy-hide-recovering')).not.toBeChecked();
  await expect(id(page, 'deploy-hide-recovering')).toBeEnabled();
  await id(page, 'layout-grid').click();
  await expect(id(page, 'equip-badge-grid')).toBeVisible();

  // MVIEW, Deploy grid, Order by: it can be any Attribute, and the bar along each Equip badge's left edge tells its value,
  // full for the highest.
  const firstOfDeployable = async () =>
    (await id(page, 'equip-group-deployable').locator('[data-agent]').first().getAttribute('data-agent')) ??
    '';
  await id(page, 'order-by').selectOption('perception');
  const top = await firstOfDeployable();
  await expect(id(page, `equip-share-${top}`)).toHaveAttribute('style', /height: 100%/);
  // VIS, Merit scale: the bar is a gradient of it, or for exhaustion of the Danger scale.
  await expect(id(page, `equip-share-${top}`)).toHaveAttribute('data-scale', 'merit');
  await id(page, 'order-by').selectOption('exhaustion');
  await expect(id(page, `equip-share-${top}`)).toHaveAttribute('data-scale', 'danger');
  await id(page, 'order-by').selectOption('combatRating');

  // MVIEW, Deploy grid: dragging an Equip badge from Deployable into Team checks its Agent.
  const agent = await firstOfDeployable();
  expect(agent).not.toBe('');
  await startDrag(page, id(page, `equip-badge-${agent}`));
  await dragOver(page, id(page, 'equip-group-team'));
  await page.mouse.up();
  await expect(id(page, 'equip-group-team').getByTestId(`equip-badge-${agent}`)).toBeVisible();
  await expect(id(page, 'team-deploy')).toHaveText('Deploy 1');

  // MVIEW, Deploy grid: the Table and Grid switch stands in its title row and in the Deploy table's, and the team stays
  // checked either way.
  await id(page, 'layout-table').click();
  await expect(id(page, 'equip-badge-grid')).toHaveCount(0);
  await expect(id(page, `deploy-pick-${agent}`)).toBeChecked();
  await id(page, 'layout-grid').click();
  await expect(id(page, 'equip-group-team').getByTestId(`equip-badge-${agent}`)).toBeVisible();

  // The team member takes the weakest Weapon that shoots, so a better one is available to the team: Best kit gives it back
  // to them, which raises the team's Combat rating.
  await startDrag(page, weakestGunRack(page));
  await dragOver(page, id(page, `equip-badge-${agent}`));
  await page.mouse.up();
  await expect(id(page, 'equip-grid-line')).toContainText('→ 1 Agent');
  const rating = async () => Number((await id(page, 'team-combat-rating').innerText()).replace(/\D/g, ''));
  await expect(id(page, 'best-kit')).toBeEnabled();
  const before = await rating();
  await id(page, 'best-kit').click();
  await expect.poll(rating).toBeGreaterThan(before);

  // Dragging it back to Deployable unchecks it; into Team again, and Deploy deploys it.
  await startDrag(page, id(page, `equip-badge-${agent}`));
  await dragOver(page, id(page, 'equip-group-deployable'));
  await page.mouse.up();
  await expect(id(page, 'team-deploy')).toHaveText('Deploy 0');
  await startDrag(page, id(page, `equip-badge-${agent}`));
  await dragOver(page, id(page, 'equip-group-team'));
  await page.mouse.up();
  await expect(id(page, 'team-deploy')).toHaveText('Deploy 1');
  await id(page, 'team-deploy').click();
  if (await id(page, 'confirm').isVisible()) {
    await id(page, 'confirm-ok').click();
  }
  await expect(id(page, 'team-equip')).toHaveCount(0);
});
