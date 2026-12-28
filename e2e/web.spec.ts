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
import { combatMapNames, selectCombatMap } from './combat-map.ts';
import { autoResolveMission } from './missions-dialog.ts';
import { openView, showStatusBar } from './open-view.ts';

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
 * The Global configuration text that Game storage holds in the browser, or an empty text while it holds none. The GUI
 * shows a setting at once and stores it a moment later, so a test that reloads the page waits for the text first.
 */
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

/** Starts a Campaign with the showcase preset, which plays the Prologue, and closes the Special events over it. */
async function showcaseCampaign(page: Page, seed: string): Promise<void> {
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

test('GUI, Settings panel: on the Main menu, the Quick combat simulator shown setting is set without Dev mode', async ({
  page,
}) => {
  await page.goto('/');
  await expect(id(page, 'new-campaign')).toBeVisible();
  // CSIM, Opening the Quick combat simulator: an ordinary setting, on by default, which Dev mode does not gate. MENU,
  // Layout: while the Simulators dialog offers it, the Simulators button stands.
  await expect(id(page, 'open-simulators')).toBeVisible();
  await id(page, 'open-settings').click();
  await expect(id(page, 'setting-combatSimulatorShown')).toBeChecked();
  await id(page, 'setting-combatSimulatorShown').click();
  await expect(id(page, 'setting-combatSimulatorShown')).not.toBeChecked();
  // VIS, Inputs: a row whose input is one checkbox names its setting only by the checkbox's label.
  const row = page.locator('.settings-row', { has: id(page, 'setting-combatSimulatorShown') });
  await expect(row).toHaveText('Show Quick combat simulator on the Main menu');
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
  await id(page, 'close-settings').click();
  // The dialog offers no screen now, so the Simulators button is gone.
  await expect(id(page, 'open-simulators')).toHaveCount(0);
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
  await id(page, 'nav-storage').click();
  const buy = id(page, 'trade-frag_grenade').getByRole('button', { name: 'Buy one more Frag grenade' });
  for (let bought = 0; bought < 3; bought += 1) {
    await buy.click();
  }
  await id(page, 'trade').click();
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
  await id(page, 'deploy-select-all').check();
  await expect(id(page, 'team-combat-share')).toBeVisible();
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
  await showcaseCampaign(page, 'team-limit');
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

/** Starts a Campaign with the showcase preset, and deploys everybody who can be to its Active Mission site. */
async function campaignWithMission(page: Page, seed: string): Promise<void> {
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

/** On the Mission screen: begins the Tactical combat, retreats at once, and plays it to its end. */
async function retreatFromMission(page: Page): Promise<void> {
  await id(page, 'combat-begin').click();
  await id(page, 'combat-retreat').click();
  await id(page, 'combat-speed').selectOption('16');
  await id(page, 'combat-play').click();
  await id(page, 'mission-continue').click({ timeout: 60_000 });
  await expect(id(page, 'mission-screen')).toHaveCount(0);
}

test('CSCR, Missions dialog, and CSIM2, Mission screen: a Mission goes by the Tactical combat that the Player leads', async ({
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
  await id(page, 'simulator-v2-close').click();
  await expect(id(page, 'mission-screen')).toHaveCount(0);

  // The Turn ends anew by the Tactical combat that the Player leads, and it can be redone once more.
  await id(page, 'redo-shown-mission').click();
  await retreatFromMission(page);
  await expect(id(page, 'summary-kind')).toHaveText(/Retreated/, { timeout: 60_000 });
  await expect(id(page, 'turn')).toHaveText(String(turn + 1));
  await expect(page.locator('[data-testid^="redo-summary-"]')).toBeVisible();
});

test('CSCR, Autopilot settings, and TRVIEW, Watching the Quick combat of a Mission: with Quick combats on, Autopilot fights a Mission so, and the Turn report says it and shows it', async ({
  page,
}) => {
  await campaignWithMission(page, 'quick-mission');
  await showStatusBar(page);
  const turn = Number(await id(page, 'turn').innerText());
  await showAutopilotControls(page);
  await id(page, 'autopilot-toggle').click();
  await id(page, 'autopilot-quick-combats').click();
  await expect(id(page, 'autopilot-quick-combats')).toBeChecked();
  await id(page, 'autopilot-turns').fill('1');
  await id(page, 'autopilot-many').click();
  await expect(id(page, 'turn')).toHaveText(String(turn + 1), { timeout: 60_000 });
  await expect(id(page, 'autopilot-active')).toHaveCount(0);
  await id(page, 'turn-summary-report').click();
  await page.locator('[data-testid^="combat-mission-"]').click();
  await expect(id(page, 'view-report')).toContainText('· Quick combat');
  await id(page, 'watch-shown-mission').click();
  await expect(id(page, 'combat-replay')).toBeVisible();
  await expect(id(page, 'sim-replay-outcome')).toHaveText(/\S/);
  await page.keyboard.press('Escape');
  await expect(id(page, 'combat-replay')).toHaveCount(0);
  await expect(id(page, 'watch-shown-mission')).toBeVisible();
});

test('VIS, Tables: a table keeps its header row in view while its rows scroll, on its own or with its view', async ({
  page,
}) => {
  // The Prologue leaves a History and Agents enough for long tables.
  await page.setViewportSize({ width: 1408, height: 784 });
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

test('CSIM2, Opening the Combat simulator V2: its address shows the screen, which closes to the Main menu', async ({
  page,
}) => {
  await page.goto('/?combat-simulator-v2');
  await expect(id(page, 'combat-simulator-v2')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Combat simulator V2' })).toBeVisible();
  await expect(id(page, 'sim2-map-name')).toHaveText(/./);
  // Layout, Walls: walls are cut down when the screen opens, so the button offers to show them all.
  await expect(id(page, 'sim2-walls')).toContainText('Show all walls');
  await expect(id(page, 'sim2-reset-view')).toBeEnabled();
  await expect(id(page, 'map-legend')).toContainText("Starting area of the Enemies' side");
  // CSIM2, Map view: the browser of the tests offers no WebGL 2, so the message stands in its place, and the rest of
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
  await expect.poll(() => storedConfiguration(page)).toContain('combatSimulatorV2ViewOptions');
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
  await expect(id(page, 'combat-simulator-v2')).toBeVisible();
  // The Escape key never closes the screen, and the close control shows the Main menu again, without the button,
  // which waits for its two settings.
  await page.keyboard.press('Escape');
  await expect(id(page, 'combat-simulator-v2')).toBeVisible();
  await id(page, 'simulator-v2-close').click();
  await expect(id(page, 'new-campaign')).toBeVisible();
  await expect(id(page, 'combat-simulator-v2')).toHaveCount(0);
  await expect(id(page, 'open-combat-simulator-v2')).toHaveCount(0);
});

test('CSIM2, View options: the screen opens again with the Combat map and the seed it was left with', async ({
  page,
}) => {
  await page.goto('/?combat-simulator-v2');
  await selectCombatMap(page, 'Compound');
  await id(page, 'combat-seed').fill('41');
  await expect.poll(() => storedConfiguration(page)).toContain('\\"seed\\":\\"41\\"');
  await page.reload();
  await expect(id(page, 'sim2-map-name')).toHaveText('Compound');
  await expect(id(page, 'combat-seed')).toHaveValue('41');
});

test('CSIM2, Map selection: a Combat map is used alone or with the Enemies of its Mission, and going back changes nothing', async ({
  page,
}) => {
  await page.goto('/?combat-simulator-v2');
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

test('CSIM2, Layout: the Look button and the Roofs button switch, and the screen opens again as both were left', async ({
  page,
}) => {
  await page.goto('/?combat-simulator-v2');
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

test('CSIM2, Opening the Combat simulator V2: the developer tools show its button on the Main menu', async ({
  page,
}) => {
  await newCampaign(page, 'combat-simulator-v2');
  await id(page, 'open-settings').click();
  await id(page, 'open-developer').click();
  // Dev mode gates the checkbox.
  await expect(id(page, 'dev-show-combat-simulator-v2')).toBeDisabled();
  await id(page, 'dev-mode').check();
  await expect(id(page, 'dev-show-combat-simulator-v2')).not.toBeChecked();
  await id(page, 'dev-show-combat-simulator-v2').click();
  await expect(id(page, 'dev-show-combat-simulator-v2')).toBeChecked();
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
  // MENU, Simulators: the Simulators dialog offers the Combat simulator V2 after the Quick combat simulator.
  await id(page, 'open-simulators').click();
  await expect(id(page, 'open-quick-combat-simulator')).toBeVisible();
  await expect(id(page, 'open-combat-simulator-v2')).toHaveText('Combat simulator V2');
  await id(page, 'open-combat-simulator-v2').click();
  await expect(id(page, 'combat-simulator-v2')).toBeVisible();
  await id(page, 'simulator-v2-close').click();
  await expect(id(page, 'open-simulators')).toBeVisible();
});

test('MAPED: the Map editor makes, names, sizes, and deletes Custom Combat maps, which outlast the Session', async ({
  page,
}) => {
  await page.goto('/?combat-simulator-v2');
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
  await page.goto('/?combat-simulator-v2');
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
  await page.goto('/?combat-simulator-v2');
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
  await page.goto('/?combat-simulator-v2');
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

test('PCAT, Opening the Piece catalogue: its button and the C key open its panel in the place of the Combat panel, never beside the Map editor, and not from Place until the Tactical combat is dropped', async ({
  page,
}) => {
  await page.goto('/?combat-simulator-v2');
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
  await page.goto('/?combat-simulator-v2');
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

test('MAPED, Generate dialog and Regenerate: the Map generator makes a Custom Combat map, which the editor shows, and remakes a Region as one step', async ({
  page,
}) => {
  await page.goto('/?combat-simulator-v2');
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
  await page.goto('/?combat-simulator-v2');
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
  await expect(id(page, 'combat-simulator-v2')).toBeVisible();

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
  await id(page, 'simulator-v2-close').click();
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
  await page.goto('/?combat-simulator-v2');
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

/** CSIM2, Fight, Time line: the time the Combat panel reads, in Time Units. */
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

test('CSIM2, Combat panel: a Tactical combat is set up, placed, run, steered, and ended, and its replay shows it', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto('/?combat-simulator-v2');
  // A Combat map on which the two sides take a while to meet, so that the fight still goes on wherever a step needs it.
  await selectCombatMap(page, 'Compound');
  // CSIM2, Setup: the Combat panel shows the rows of the two teams and Place. Layout, Run controls: they are not shown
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
  // CSIM2, Placement: the row of a Combatant selects it, and Rotate right and Rotate left turn it there and back.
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
  // CSIM2, Fight: the fight opens paused at the time 0, and "+1 TU" lets 1 Time Unit pass.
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
  const closeNow = (await id(page, 'simulator-v2-close').boundingBox())!;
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
  // CSIM2, End and replay: the Outcome line, and the replay at the time of its slider.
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

test('CSIM2, End and replay: a Turn-based Tactical combat goes on and back by its Phases and by what one Combatant does', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto('/?combat-simulator-v2');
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

test('CSIM2, Setup: no Tactical combat is fought on a Combat map that is not valid', async ({ page }) => {
  await page.goto('/?combat-simulator-v2');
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

test('CSIM2, Setup: what a row and the Combatant archetypes tab set is kept with the view options, and the Combatant has it in the Tactical combat', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto('/?combat-simulator-v2');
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
  // Combatant archetypes, Edits: a field goes back from a value that is not permitted, and takes one that is.
  await id(page, 'combat-setup-tab-archetypes').click();
  const level = id(page, 'archetype-elite-level');
  const given = await level.inputValue();
  await level.fill('-1');
  await level.press('Enter');
  await expect(level).toHaveValue(given);
  await level.fill('9.5');
  await level.press('Enter');
  // View options: the screen opens again with both.
  await expect.poll(() => storedConfiguration(page)).toContain('\\"level\\":950');
  await page.reload();
  await expect(id(page, 'combat-setup-agents-1-archetype')).toHaveValue('elite');
  await expect(rocket).toHaveValue('9');
  // Place: the Combatant is named after their Combatant archetype, and has the Health of the level in the tab.
  await id(page, 'combat-place').click();
  await id(page, 'combat-row-agents-1').click();
  await expect(id(page, 'combat-selected-name')).toHaveText('Elite 1');
  await expect(id(page, 'combat-health-agents-1')).toContainText('95 / 95');
  // Back to the Game build: Reset all.
  await id(page, 'combat-back-to-setup').click();
  await id(page, 'combat-setup-tab-archetypes').click();
  await expect(level).toHaveValue('9.5');
  await id(page, 'archetypes-reset-all').click();
  await expect(level).toHaveValue(given);
});

test('CSIM2, Selected Combatant: a button for each Explosive it carries marks it for a Use explosive by pointer, with the readout of its Blast', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto('/?combat-simulator-v2');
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
  await expect(id(page, 'combat-simulator-v2')).toBeVisible();
  // The mark goes with another selection.
  await id(page, 'combat-row-agents-1').click();
  await button('rocket').click();
  await expectMarked('rocket');
  await id(page, 'combat-row-agents-2').click();
  await expect(id(page, 'combat-selected-name')).toHaveText('Agent 2');
  await expectMarked(null);
});

test('CSIM2, Selected Combatant: the three Step type buttons set the Step type that a Go to by pointer names', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto('/?combat-simulator-v2');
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

test('CSIM2, Selected Combatant: a button for each Shot type of its Weapon handling sets the Shot type that a Shoot by pointer names', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto('/?combat-simulator-v2');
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

test('CSIM2, Selected Combatant: Kneel and the four Lean buttons each give the Face that changes the body of the Combatant', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto('/?combat-simulator-v2');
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

test('CSIM2, PoV view: the Combatant menu opens it on a Combatant and closes it, and it shows the selected one', async ({
  page,
}) => {
  await page.goto('/?combat-simulator-v2');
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
  const agent =
    (await id(page, 'group-standby').locator('[data-agent]').first().getAttribute('data-agent')) ?? '';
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
