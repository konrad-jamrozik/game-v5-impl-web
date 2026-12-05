/**
 * Browser tests, for what only a browser shows; see TFOCUS, Where tests pay, Interface tests for what only an
 * interface shows. Each keeps to one subject: the web interface plays a Campaign as the engine API and the terminal
 * CLI do, a reload continues the Campaign, Global configuration survives a reload, and the Undo and Redo buttons take
 * the step that
 * `getAutosaveStatus()` reports. What the screen shows, e.g. sizes, colours, and wording, is checked by looking, and
 * the logic behind each view by the Vitest tests of `tests/web/`.
 */
import { expect, test, type Page } from '@playwright/test';
import { AUTOPILOT_AIS } from '../src/ai/index.ts';
import { createCli } from '../src/cli/cli.ts';
import {
  FACING_NAMES,
  MemoryStorage,
  SHOT_TYPE_NAMES,
  createEngine,
  emptyCombatMap,
  rotatedFacing,
  timeUnitsText,
  withStartingArea,
  type Engine,
  TACTICAL_HEALTH_MAX,
  SHOOTING_ACCURACY_MAX,
  type TacticalAction,
  type TacticalCombatState,
  type TacticalLogEntry,
} from '../src/engine/index.ts';
import { AIMING_HELP_LINE, PLACEMENT_HELP_LINE } from '../src/web/combat-v2/combat-model.ts';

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

/** The value of a result of the engine API; a rejection fails the test with its message. */
function valueOf<T>(
  result:
    | { readonly ok: true; readonly value: T }
    | { readonly ok: false; readonly error: { readonly message: string } },
): T {
  if (!result.ok) {
    throw new Error(result.error.message);
  }
  return result.value;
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

/** Opens the Agents View unless it is open; selecting the button of the open Detail view would close it. */
async function openAgents(page: Page): Promise<void> {
  if ((await id(page, 'view-agents').count()) === 0) {
    await id(page, 'nav-agents').click();
  }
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
  await id(page, 'nav-leads').click();
  await id(page, 'lead-criminal_organizations').click();
  await id(page, 'team-pick-agent-4').check();
  await id(page, 'investigate-criminal_organizations').click();
  await openAgents(page);
  await id(page, 'hire').click();
  await id(page, 'advance-turn').click();
  await afterAdvance(page, '2');
  // CSCR, Keyboard shortcuts: the N, H, and U keys press Advance turn, Hire, and Undo.
  await page.keyboard.press('n');
  await afterAdvance(page, '3');
  await openAgents(page);
  await selectOnly(page, ['agent-5']);
  await id(page, 'order-training').click();
  // CSCR, Undo and redo: U takes the step the Undo button names when it is pressed, so the Player sees the order
  // committed, which turns the Turn step into an action step, before pressing it.
  await expect(id(page, 'undo').locator('.label-swap > span:not(.label-off)')).toHaveText('Undo Action');
  await page.keyboard.press('h');
  await page.keyboard.press('u');
  await expect(id(page, 'redo')).toBeEnabled();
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

test('GUI, Settings panel: on the Main menu, the Combat simulator button is set without Dev mode', async ({
  page,
}) => {
  await page.goto('/');
  await expect(id(page, 'new-campaign')).toBeVisible();
  // CSIM, Opening the Combat simulator: an ordinary setting, on by default, which Dev mode does not gate.
  await expect(id(page, 'open-combat-simulator')).toBeVisible();
  await id(page, 'open-settings').click();
  await expect(id(page, 'setting-combatSimulatorShown')).toBeChecked();
  await id(page, 'setting-combatSimulatorShown').click();
  await expect(id(page, 'setting-combatSimulatorShown')).not.toBeChecked();
  // VIS, Inputs: a row whose input is one checkbox names its setting only by the checkbox's label.
  const row = page.locator('.settings-row', { has: id(page, 'setting-combatSimulatorShown') });
  await expect(row).toHaveText('Show Combat simulator on the Main menu');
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
  await expect(id(page, 'open-combat-simulator')).toHaveCount(0);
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
  // What the Status bar and the Agents View show of the Current campaign.
  const shown = async (): Promise<string[]> => {
    await openAgents(page);
    return [
      await id(page, 'turn').innerText(),
      await id(page, 'money').innerText(),
      await id(page, 'agents-grid').locator('tbody').innerText(),
    ];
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

test('AVIEW, Equip table and Memorial: each covers the whole screen, and Escape returns to the Agent table', async ({
  page,
}) => {
  await newCampaign(page, 'equip-and-memorial');
  await openAgents(page);
  const whole = page.locator('.whole-screen');
  await id(page, 'filter-inBase').click();
  await id(page, 'open-equip').click();
  await expect(whole.getByTestId('equip-view')).toBeVisible();
  // AVIEW, Row filters: the Equip table shows the Agent table's own row filters and Hide checkboxes.
  await expect(whole.getByTestId('filter-inBase')).toHaveAttribute('aria-pressed', 'true');
  await expect(whole.getByTestId('hide-recovering')).toBeVisible();
  // AVIEW, Row filters: a Hide checkbox checked in the Equip table is the Agent table's own, and it outlasts the Session.
  await whole.getByTestId('hide-recovering').check();
  await whole.getByTestId('hide-recovering').blur();
  await page.keyboard.press('Escape');
  await expect(whole).toHaveCount(0);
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
  await expect(whole.getByTestId('memorial-grid')).toBeVisible();
  await expect(whole.getByTestId('filter-all')).toHaveCount(0);
  await expect(whole.getByTestId('hire')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(whole).toHaveCount(0);
  await expect(id(page, 'filter-inBase')).toHaveAttribute('aria-pressed', 'true');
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
  const whole = page.locator('.whole-screen');
  const button = whole.getByTestId('buy-missing-ammo');
  await expect(button).toHaveText('Buy missing Ammo');
  await expect(button).toBeDisabled();
  await expect(whole.getByTestId('buy-missing-ammo-summary')).toHaveCount(0);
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
  const whole = page.locator('.whole-screen');
  await whole.getByTestId('assignment-picker-agent-3').click();
  await id(page, 'assign-agent-3-training').click();
  await expect(whole.getByTestId('assignment-picker-agent-3')).toContainText('Training');
});

test('AVIEW, Equipment picker: a right-click equips the Item last chosen, and a rejection shows its reason', async ({
  page,
}) => {
  await newCampaign(page, 'repeat-equip');
  await openAgents(page);
  await id(page, 'open-equip').click();
  const whole = page.locator('.whole-screen');
  // Before any Weapon was chosen, a right-click says to choose one first.
  await whole.getByTestId('weapon-agent-2').click({ button: 'right' });
  await expect(id(page, 'notice-info')).toContainText('Choose a Weapon in the picker first');
  // Choosing the last row of agent-1's picker, the Fallback Weapon, makes it the Item a right-click repeats.
  await whole.getByTestId('weapon-agent-1').click();
  const fallback = page.locator('.equipment-options > button').last();
  const name = (await fallback.locator('span').first().innerText()).trim();
  await fallback.click();
  await expect(whole.getByTestId('weapon-agent-1')).toContainText(name);
  await expect(whole.getByTestId('weapon-agent-2')).toHaveAttribute('title', `Right-click: equip ${name}`);
  await whole.getByTestId('weapon-agent-2').click({ button: 'right' });
  await expect(whole.getByTestId('weapon-agent-2')).toContainText(name);
  // agent-2 already wears it, so the engine rejects the repeat, and the GUI shows its reason.
  await whole.getByTestId('weapon-agent-2').click({ button: 'right' });
  await expect(id(page, 'notice-error')).toContainText(`already wears the ${name}`);
});

test('MVIEW, Deploy table: Deploy opens it to pick the team, and an Item worn by an Agent it does not show is available', async ({
  page,
}) => {
  // The showcase preset plays the Prologue, which leaves Active Mission sites and Agents wearing Weapons of several kinds.
  await page.goto('/');
  await id(page, 'advanced-options').click();
  await id(page, 'preset-select').selectOption('showcase');
  await id(page, 'seed-input').fill('equip-team');
  await id(page, 'new-campaign').click();
  await expect(id(page, 'turn')).toBeVisible({ timeout: 60_000 });
  while ((await id(page, 'special-event').count()) > 0) {
    await id(page, 'special-event-continue').click();
  }
  await id(page, 'nav-missions').click();
  // MVIEW, Deployment: the Deploy button opens the Deploy table, whose enabled checkboxes are the Deployable Agents.
  await page.locator('[data-testid^="deploy-mission-site-"]').click();
  const deployable: string[] = [];
  for (const box of await page.locator('[data-testid^="deploy-pick-"]').all()) {
    if (await box.isEnabled()) {
      deployable.push(((await box.getAttribute('data-testid')) ?? '').slice('deploy-pick-'.length));
    }
  }
  await id(page, 'view-back').click();
  // The team member takes the Fallback Weapon, the row of its picker without a Storage count, in place of a Weapon that
  // an Agent Away wears too; Storage then sells every one of that Weapon, so that only other Agents wear it. An Agent
  // that already wears the Fallback Weapon has no such row.
  await openAgents(page);
  await id(page, 'open-equip').click();
  const whole = page.locator('.whole-screen');
  const weaponCells = whole.locator('[data-testid^="weapon-agent-"]');
  await whole.getByTestId('filter-away').click();
  const awayWeapons = await weaponCells.allInnerTexts();
  await whole.getByTestId('filter-all').click();
  let agent = '';
  let name = '';
  let awayWearers = 0;
  for (const candidate of deployable) {
    await whole.getByTestId(`weapon-${candidate}`).click();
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
    await whole.getByTestId(`weapon-${candidate}`).click();
  }
  expect(agent, 'a deployable Agent that wears a Weapon an Agent Away wears').not.toBe('');
  await expect(whole.getByTestId(`weapon-${agent}`)).not.toContainText(name);
  await page.keyboard.press('Escape');
  await id(page, 'nav-storage').click();
  await page.getByTitle(`Sell every ${name} that can be sold`).click();
  await id(page, 'trade').click();
  await page.keyboard.press('Escape');
  await id(page, 'nav-missions').click();
  // MVIEW, Deployment: no table of Agents, but the best team of each of three kinds that the free places hold.
  await expect(id(page, 'deploy-grid')).toHaveCount(0);
  for (const kind of ['rested', 'work', 'any']) {
    await expect(id(page, `best-team-${kind}-count`)).toHaveText(/^\d+ \/ \d+ Agents$/);
  }
  await page.locator('[data-testid^="deploy-mission-site-"]').click();
  // The Deploy table lists every Agent In base; checking one picks it for the team.
  const team = id(page, 'team-equip');
  await expect(team.locator('[data-testid^="weapon-agent-"]').nth(1)).toBeVisible();
  await expect(id(page, 'team-deploy')).toBeDisabled();
  // VIS, Alignment, Controls stay still: Buy missing Ammo keeps its place however large the team's figures grow.
  const buyLeft = async () => Math.round((await id(page, 'buy-missing-ammo').boundingBox())?.x ?? -1);
  const emptyTeamLeft = await buyLeft();
  await id(page, 'equip-select-all').check();
  await expect(id(page, 'team-combat-share')).toBeVisible();
  expect(await buyLeft(), 'Buy missing Ammo with every Agent checked').toBe(emptyTeamLeft);
  await id(page, 'equip-select-all').uncheck();
  await id(page, `deploy-pick-${agent}`).check();
  await expect(id(page, 'team-combat-rating')).toBeVisible();
  await expect(id(page, 'transport')).toHaveText(/^Transport \d+ \/ \d+$/);
  await expect(id(page, 'team-deploy')).toHaveText('Deploy 1');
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
  // Storage holds none of the Weapon, yet the picker offers it, counting only the Agents the Deploy table does not
  // show, and takes it off one of them: every Agent it shows keeps what it wears.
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
  await id(page, 'team-deploy').click();
  if (await id(page, 'confirm').isVisible()) {
    await id(page, 'confirm-ok').click();
  }
  await expect(id(page, 'team-equip')).toHaveCount(0);
  await expect(id(page, `deploy-pick-${agent}`)).toHaveCount(0);
});

test('VIS, Tables: a table keeps its header row in view while its rows scroll, on its own or with its view', async ({
  page,
}) => {
  // The showcase preset plays the Prologue, which leaves a History and Agents enough for long tables.
  await page.setViewportSize({ width: 1408, height: 784 });
  await page.goto('/');
  await id(page, 'advanced-options').click();
  await id(page, 'preset-select').selectOption('showcase');
  await id(page, 'seed-input').fill('sticky-headers');
  await id(page, 'new-campaign').click();
  await expect(id(page, 'turn')).toBeVisible({ timeout: 60_000 });
  while ((await id(page, 'special-event').count()) > 0) {
    await id(page, 'special-event-continue').click();
  }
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

test('AVIEW, Row filters: Fully rested shows only the Agents whose exhaustion is 0', async ({ page }) => {
  // A new Campaign's Agents start Fully rested, so the filter shows every one of them, as All does.
  await newCampaign(page, 'fully-rested');
  await openAgents(page);
  const all = (await id(page, 'filter-all').innerText()).replace(/\D/g, '');
  await expect(id(page, 'filter-rested')).toHaveText(`Fully rested ${all}`);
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
  // AVIEW, Agent details: the Rank, by its `name`, stands right under the Instance ID.
  const labels = id(page, `agent-details-view-${agentId}`).locator('dl.pairs > dt');
  await expect(labels.nth(0)).toHaveText('ID');
  await expect(labels.nth(1)).toHaveText('Rank');
  await expect(id(page, 'details-rank')).not.toBeEmpty();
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
  await control.getByRole('button', { name: 'Buy one more Pistol ammo' }).click({ modifiers: ['Shift'] });
  await control.getByRole('button', { name: 'Buy one more Pistol ammo' }).click();
  // STVIEW, Trade count: a purchase shows as a signed count above 0, and the left arrow buys one fewer.
  await expect(control.locator('input')).toHaveValue('+11');
  await control.getByRole('button', { name: 'Buy one fewer Pistol ammo' }).click();
  await expect(control.locator('input')).toHaveValue('+10');
  await expect(id(page, 'trade-bar')).toContainText('10 Pistol ammo');
  // STVIEW: the Storage View covers the whole screen, and the trade panel stands on the right of the table.
  await expect(id(page, 'nav-storage')).toHaveCount(0);
  const table = await id(page, 'storage-table').boundingBox();
  const bar = await id(page, 'trade-bar').boundingBox();
  expect(bar?.x ?? 0).toBeGreaterThanOrEqual((table?.x ?? 0) + (table?.width ?? 0));
  await id(page, 'trade').click();
  await expect(ammo.locator('td').nth(2)).toHaveText((ownedBefore + 10).toLocaleString('en-US'));
});

test('CSIM2, Opening the Combat simulator V2: its address shows the screen, which closes to the Main menu', async ({
  page,
}) => {
  await page.goto('/?combat-simulator-v2');
  await expect(id(page, 'combat-simulator-v2')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Combat simulator V2' })).toBeVisible();
  // CSIM2, Layout: the select holds every CombatMap by its name, and the screen opens with the first.
  const maps = await id(page, 'sim2-map').locator('option').allTextContents();
  expect(maps.length).toBeGreaterThan(0);
  await expect(id(page, 'sim2-map').locator('option:checked')).toHaveText(maps[0]!);
  // Layout, Walls: walls are cut down when the screen opens, so the button offers to show them all.
  await expect(id(page, 'sim2-walls')).toContainText('Show all walls');
  await expect(id(page, 'sim2-reset-view')).toBeEnabled();
  await expect(id(page, 'map-legend')).toContainText('Wall with window');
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
  // Layout, Legend: the legend is shown when the screen opens, and the button and the L key hide and show it.
  await expect(id(page, 'sim2-legend')).toContainText('Hide legend');
  await id(page, 'sim2-legend').click();
  await expect(id(page, 'map-legend')).toHaveCount(0);
  await expect(id(page, 'sim2-legend')).toContainText('Show legend');
  await page.keyboard.press('l');
  await expect(id(page, 'map-legend')).toBeVisible();
  await expect(id(page, 'sim2-legend')).toContainText('Hide legend');
  await id(page, 'sim2-reset-view').click();
  await page.keyboard.press('q');
  await expect(id(page, 'combat-simulator-v2')).toBeVisible();
  // The Escape key shows the Main menu again, without the button, which waits for its two settings.
  await page.keyboard.press('Escape');
  await expect(id(page, 'new-campaign')).toBeVisible();
  await expect(id(page, 'combat-simulator-v2')).toHaveCount(0);
  await expect(id(page, 'open-combat-simulator-v2')).toHaveCount(0);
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
  // MENU, Layout: it stands after the Combat simulator button, and the header's buttons keep their one row, to the
  // right of the title.
  const title = await page.getByRole('heading', { name: 'Continuity – Demo' }).boundingBox();
  const first = await id(page, 'open-combat-simulator').boundingBox();
  const second = await id(page, 'open-combat-simulator-v2').boundingBox();
  const close = await id(page, 'menu-close').boundingBox();
  expect(second!.x).toBeGreaterThanOrEqual(first!.x + first!.width);
  expect(second!.y).toBe(first!.y);
  expect(close!.y).toBe(first!.y);
  expect(first!.y).toBeLessThan(title!.y + title!.height);
  await expect(id(page, 'open-combat-simulator-v2')).toHaveText('Combat simulator V2');
  await id(page, 'open-combat-simulator-v2').click();
  await expect(id(page, 'combat-simulator-v2')).toBeVisible();
  await id(page, 'simulator-v2-close').click();
  await expect(id(page, 'open-combat-simulator-v2')).toBeVisible();
});

test('MAPED: the Map editor makes, names, sizes, and deletes Custom Combat maps, which outlast the Session', async ({
  page,
}) => {
  await page.goto('/?combat-simulator-v2');
  await expect(id(page, 'sim2-map').locator('option:checked')).toHaveText(/./);
  const builtIn = await id(page, 'sim2-map').locator('option').allTextContents();
  const first = builtIn[0]!;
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

  // Duplicate: a Custom Combat map named after the Combat map shown, listed under "Custom", and shown.
  await id(page, 'maped-duplicate').click();
  await expect(id(page, 'sim2-map').locator('option:checked')).toHaveText(`${first} copy`);
  await expect(id(page, 'sim2-map').locator('optgroup')).toHaveAttribute('label', 'Custom');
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
  await id(page, 'maped-name').fill('Depot');
  await id(page, 'maped-name').press('Enter');
  await expect(id(page, 'sim2-map').locator('option:checked')).toHaveText('Depot');
  // Undo and redo: a new name is one step, which Ctrl+Z takes back and Ctrl+Y makes again.
  await id(page, 'map-editor').click({ position: { x: 4, y: 4 } });
  await page.keyboard.press('Control+z');
  await expect(id(page, 'maped-name')).toHaveValue(`${first} copy`);
  await expect(id(page, 'maped-undo')).toBeDisabled();
  await page.keyboard.press('Control+y');
  await expect(id(page, 'maped-name')).toHaveValue('Depot');

  // Size: the north-west corner stays; a Combat map too small for its Starting areas fails Room to stand.
  await id(page, 'maped-width').fill('1');
  await id(page, 'maped-height').fill('1');
  await id(page, 'maped-resize').click();
  await expect(id(page, 'maped-check-roomToStand-agents')).toContainText('of 8 Tiles');
  await expect(id(page, 'maped-check-roomToStand-agents')).toHaveClass(/tone-bad/);
  await id(page, 'maped-undo').click();
  await expect(id(page, 'maped-check-roomToStand-agents')).toHaveText("Room to stand, Agents' side ✓");
  await id(page, 'maped-width').fill('101');
  await expect(id(page, 'maped-resize')).toBeDisabled();

  // New: named "Custom map", 40 Tiles wide and 32 high, holding nothing, so neither side has room to stand.
  await id(page, 'maped-new').click();
  await expect(id(page, 'sim2-map').locator('option:checked')).toHaveText('Custom map');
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
  await expect(id(page, 'sim2-map').locator('option')).toHaveText([...builtIn, 'Depot', 'Custom map']);

  // Delete: after a confirmation, the Custom Combat map is gone and the select shows its first Combat map.
  await id(page, 'sim2-map').selectOption({ label: 'Custom map' });
  await id(page, 'sim2-edit-map').click();
  await id(page, 'maped-delete').click();
  await expect(id(page, 'confirm')).toContainText('Delete Custom map?');
  await id(page, 'confirm-cancel').click();
  await expect(id(page, 'sim2-map').locator('option:checked')).toHaveText('Custom map');
  await id(page, 'maped-delete').click();
  await id(page, 'confirm-ok').click();
  await expect(id(page, 'sim2-map').locator('option:checked')).toHaveText(first);
  await expect(id(page, 'sim2-map').locator('option')).toHaveText([...builtIn, 'Depot']);
  // Closing the Map editor loses nothing.
  await page.keyboard.press('m');
  await expect(id(page, 'map-editor')).toHaveCount(0);
  await expect(id(page, 'sim2-map').locator('option')).toHaveText([...builtIn, 'Depot']);
});

test('MAPED, Export and import: a Combat map leaves and enters as the text of a CombatMap GDR file', async ({
  page,
}) => {
  await page.goto('/?combat-simulator-v2');
  await expect(id(page, 'sim2-map').locator('option:checked')).toHaveText(/./);
  const builtIn = await id(page, 'sim2-map').locator('option').allTextContents();
  const first = builtIn[0]!;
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
  await expect(id(page, 'sim2-map').locator('option')).toHaveText(builtIn);
  // The text of a CombatMap GDR file makes a Custom Combat map with the name the text gives, made new, and shows it.
  await id(page, 'maped-import-text').fill(exported);
  await expect(id(page, 'maped-import-problem')).toHaveCount(0);
  await id(page, 'maped-import-ok').click();
  await expect(id(page, 'maped-import-dialog')).toHaveCount(0);
  await expect(id(page, 'sim2-map').locator('option:checked')).toHaveText(`${first} 2`);
  await expect(id(page, 'maped-name')).toBeEnabled();
  // What was imported is what was exported, but for its name.
  await id(page, 'maped-export').click();
  const again = await id(page, 'maped-export-text').inputValue();
  expect(again.split('\n').slice(3)).toEqual(exported.split('\n').slice(3));
  await id(page, 'maped-export-close').click();
  // GUI, Changed settings: the Custom Combat maps are a Global configuration setting.
  await page.keyboard.press('Escape');
  await id(page, 'open-settings').click();
  await id(page, 'changed-settings-toggle').click();
  await expect(id(page, 'changed-settings')).toContainText('Custom Combat maps: 1 Combat map (default none)');
});

test('CSIM2, Combat panel: a Tactical combat is set up, placed, and played by hand through its Tactical phases', async ({
  page,
}) => {
  // What the panel must read comes from the engine API, on the same Combat map and Combatants.
  const tools = (await startEngine()).session.combatSimulator;
  const maps = tools.getCombatMaps();
  if (!maps.ok) {
    throw new Error(maps.error.message);
  }
  const map = maps.value[0]!;
  const stateOf = (result: ReturnType<typeof tools.applyTacticalAction>): TacticalCombatState => {
    if (!result.ok) {
      throw new Error(result.error.message);
    }
    return result.value;
  };
  const weapons = tools.getTacticalWeapons();
  if (!weapons.ok) {
    throw new Error(weapons.error.message);
  }
  const firstWeapon = weapons.value[0];
  const otherWeapon = weapons.value.at(-1);
  // Setup: what a Combatant of the setup starts with.
  const opening = { speed: 60, maxHealth: 30, armor: 0, accuracy: 60, weapon: firstWeapon!.id };
  const four = (noun: string) => [1, 2, 3, 4].map((place) => ({ ...opening, name: `${noun} ${place}` }));
  const placing = stateOf(
    tools.startTacticalCombat({
      map,
      agents: [{ ...opening, name: 'Sable', speed: 61 }, ...four('Agent').slice(1)],
      enemies: four('Enemy').slice(0, 1),
      seed: '1',
    }),
  );
  const sable = placing.combatants[0]!;
  const units = (left: number, max: number) => `${timeUnitsText(left)} / ${timeUnitsText(max)} TU`;
  const { rotationCost } = placing.rules;

  await page.goto('/?combat-simulator-v2');
  await expect(id(page, 'sim2-map').locator('option:checked')).toHaveText(map.name);
  // Layout, Combat: the button reads what pressing it does, and the C key presses it.
  await expect(id(page, 'sim2-combat')).toContainText('Set up combat');
  await expect(id(page, 'combat-panel')).toHaveCount(0);
  await page.keyboard.press('c');
  await expect(id(page, 'sim2-combat')).toContainText('Close combat');
  await expect(id(page, 'combat-setup')).toBeVisible();
  // MAPED, Opening the Map editor: its button is disabled while the Combat panel is open.
  await expect(id(page, 'sim2-edit-map')).toBeDisabled();
  await page.keyboard.press('m');
  await expect(id(page, 'map-editor')).toHaveCount(0);

  // Setup: 4 Combatants on each side, each with the same values and the first Tactical weapon, and the seed "1".
  for (const side of ['agents', 'enemies']) {
    await expect(id(page, `combat-setup-row-${side}-4`)).toBeVisible();
    await expect(id(page, `combat-setup-row-${side}-5`)).toHaveCount(0);
    await expect(id(page, `combat-maxHealth-${side}-2`)).toHaveValue(String(opening.maxHealth));
    await expect(id(page, `combat-armor-${side}-2`)).toHaveValue(String(opening.armor));
    await expect(id(page, `combat-speed-${side}-2`)).toHaveValue(String(opening.speed));
    await expect(id(page, `combat-accuracy-${side}-2`)).toHaveValue(String(opening.accuracy));
    await expect(id(page, `combat-weapon-${side}-2`)).toHaveValue(opening.weapon);
  }
  await expect(id(page, 'combat-weapon-agents-1').locator('option')).toHaveText(
    weapons.value.map((weapon) => weapon.name),
  );
  await expect(id(page, 'combat-seed')).toHaveValue('1');
  await expect(id(page, 'combat-name-agents-1')).toHaveValue('Agent 1');
  await expect(id(page, 'combat-name-enemies-4')).toHaveValue('Enemy 4');
  // Add appends a row named after its side and its place, with the values of the row above it.
  await id(page, 'combat-speed-agents-4').fill('85');
  await id(page, 'combat-weapon-agents-4').selectOption(otherWeapon!.id);
  await id(page, 'combat-add-agents').click();
  await expect(id(page, 'combat-name-agents-5')).toHaveValue('Agent 5');
  await expect(id(page, 'combat-speed-agents-5')).toHaveValue('85');
  await expect(id(page, 'combat-weapon-agents-5')).toHaveValue(otherWeapon!.id);
  await id(page, 'combat-remove-agents-5').click();
  await expect(id(page, 'combat-setup-row-agents-5')).toHaveCount(0);
  await id(page, 'combat-speed-agents-4').fill('60');
  await id(page, 'combat-weapon-agents-4').selectOption(opening.weapon);
  // Remove is disabled on the only row of a side.
  for (const place of [4, 3, 2]) {
    await id(page, `combat-remove-enemies-${place}`).click();
  }
  await expect(id(page, 'combat-setup-row-enemies-2')).toHaveCount(0);
  await expect(id(page, 'combat-remove-enemies-1')).toBeDisabled();
  await id(page, 'combat-name-agents-1').fill('Sable');
  // A field has its keys to itself: typing the key of a button presses none.
  await expect(id(page, 'combat-panel')).toBeVisible();
  // A setup the operation rejects: its message stands above Place, and the setup stays.
  await id(page, 'combat-speed-agents-1').fill('');
  await id(page, 'combat-place').click();
  await expect(id(page, 'combat-setup-message')).toContainText(
    "Combatant 1 of the Agents' side: the Tactical speed must be a whole number from 0 to 200.",
  );
  await expect(id(page, 'combat-setup')).toBeVisible();
  await id(page, 'combat-speed-agents-1').fill(String(sable.speed));
  await expect(id(page, 'combat-setup-message')).toHaveCount(0);

  // Place starts the Tactical combat and shows Placement. The Combat map select is disabled while it is under way.
  await id(page, 'combat-place').click();
  await expect(id(page, 'combat-placement')).toBeVisible();
  await expect(id(page, 'combat-phase')).toHaveText('Placement');
  await expect(id(page, 'combat-placement')).toContainText(PLACEMENT_HELP_LINE);
  await expect(id(page, 'sim2-map')).toBeDisabled();
  await expect(id(page, 'combat-side-agents').locator('.combat-row-name')).toHaveText([
    'Sable',
    'Agent 2',
    'Agent 3',
    'Agent 4',
  ]);
  await expect(id(page, 'combat-side-enemies').locator('.combat-row-name')).toHaveText(['Enemy 1']);
  // Maximum Time Units follow from the Tactical speed.
  await expect(id(page, 'combat-row-agents-1')).toContainText(units(sable.maxTimeUnits, sable.maxTimeUnits));
  const second = placing.combatants[1]!;
  await expect(id(page, 'combat-row-agents-2')).toContainText(
    units(second.maxTimeUnits, second.maxTimeUnits),
  );
  // With no Combatant selected, neither Rotate button can be pressed.
  await expect(id(page, 'combat-rotate-left')).toBeDisabled();
  // Pressing a row selects its Combatant; in Placement, one of either side.
  await id(page, 'combat-row-enemies-1').click();
  await expect(id(page, 'combat-selected-name')).toHaveText('Enemy 1');
  await id(page, 'combat-row-agents-1').click();
  await expect(id(page, 'combat-row-agents-1')).toHaveAttribute('aria-pressed', 'true');
  await expect(id(page, 'combat-row-enemies-1')).toHaveAttribute('aria-pressed', 'false');
  await expect(id(page, 'combat-selected-name')).toHaveText('Sable');
  const facing = (eighths: number) => `· Facing ${FACING_NAMES[rotatedFacing(sable.facing, eighths)]}`;
  await expect(id(page, 'combat-selected-facing')).toHaveText(facing(0));
  await expect(id(page, 'combat-selected-weapon')).toHaveText(`· ${firstWeapon!.name}`);
  // Combatants: current health over effective max health.
  await expect(id(page, 'combat-health-agents-1')).toHaveText(`${opening.maxHealth} / ${opening.maxHealth}`);
  // Rotate left and Rotate right: the Facing 45° to that side, which the arrow keys press; in Placement at no cost.
  await expect(id(page, 'combat-rotate-right')).toHaveText('Rotate right');
  await id(page, 'combat-rotate-right').click();
  await expect(id(page, 'combat-selected-facing')).toHaveText(facing(1));
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(id(page, 'combat-selected-facing')).toHaveText(facing(-1));
  await page.keyboard.press('ArrowRight');
  await expect(id(page, 'combat-selected-facing')).toHaveText(facing(0));
  await expect(id(page, 'combat-row-agents-1')).toContainText(units(sable.maxTimeUnits, sable.maxTimeUnits));
  // The Escape key deselects while a Combatant is selected, and leaves the screen open.
  await page.keyboard.press('Escape');
  await expect(id(page, 'combat-row-agents-1')).toHaveAttribute('aria-pressed', 'false');
  await expect(id(page, 'combat-simulator-v2')).toBeVisible();

  // Back to setup drops the Tactical combat and shows the setup with its rows as they were.
  await id(page, 'combat-back-to-setup').click();
  await expect(id(page, 'combat-name-agents-1')).toHaveValue('Sable');
  await expect(id(page, 'combat-setup-row-enemies-2')).toHaveCount(0);
  await expect(id(page, 'sim2-map')).toBeEnabled();
  await id(page, 'combat-place').click();

  // Begin shows the Tactical rounds, which start with the Tactical phase of the Agents' side.
  await id(page, 'combat-begin').click();
  await expect(id(page, 'combat-rounds')).toBeVisible();
  await expect(id(page, 'combat-phase')).toHaveText("Tactical round 1 · Agents' side");
  // Only the side whose Tactical phase it is can be selected.
  await expect(id(page, 'combat-row-enemies-1')).toBeDisabled();
  await expect(id(page, 'combat-rotate-right')).toBeDisabled();
  await id(page, 'combat-row-agents-1').click();
  await expect(id(page, 'combat-selected-name')).toHaveText('Sable');
  // Aiming by click: the readouts say what a click of the secondary mouse button does, and no rejection stands.
  await expect(id(page, 'combat-readouts')).toContainText(AIMING_HELP_LINE);
  await expect(id(page, 'combat-rejection')).toHaveCount(0);
  // The Rotate buttons read the cost of their Rotation, which the Combatant then pays.
  await expect(id(page, 'combat-rotate-left')).toHaveText(`Rotate left (${timeUnitsText(rotationCost)} TU)`);
  await id(page, 'combat-rotate-left').click();
  await expect(id(page, 'combat-selected-facing')).toHaveText(facing(-1));
  await expect(id(page, 'combat-row-agents-1')).toContainText(
    units(sable.maxTimeUnits - rotationCost, sable.maxTimeUnits),
  );
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(id(page, 'combat-selected-facing')).toHaveText(facing(1));
  const left = sable.maxTimeUnits - 3 * rotationCost;
  await expect(id(page, 'combat-row-agents-1')).toContainText(units(left, sable.maxTimeUnits));
  // The readouts of a selected Combatant: no Enemy stands in Line of sight of a Starting area, so it has no shot.
  await expect(id(page, 'combat-outlook-readout')).toHaveText(
    "No Combatant of the Enemies' side in Line of sight.",
  );
  await expect(id(page, 'combat-no-target')).toHaveText('No Combatant of the other side in Line of sight.');
  // Tactical log: the Begin action reads the Tactical phase it starts, and each Rotation its Facing and its cost.
  await expect(id(page, 'combat-log').locator('li')).toHaveText([
    "Tactical round 1 · Agents' side",
    ...[-1, 0, 1].map(
      (eighths) =>
        `Sable faces ${FACING_NAMES[rotatedFacing(sable.facing, eighths)]} (${timeUnitsText(rotationCost)} TU)`,
    ),
  ]);
  // Retreat: each Agent Able to fight stands in the Starting area of the Agents' side, in its Tactical phase.
  await expect(id(page, 'combat-retreat')).toBeEnabled();

  // End phase, which the N key presses, makes the End phase action and deselects.
  await page.keyboard.press('n');
  await expect(id(page, 'combat-phase')).toHaveText("Tactical round 1 · Enemies' side");
  await expect(id(page, 'combat-row-agents-1')).toHaveAttribute('aria-pressed', 'false');
  await expect(id(page, 'combat-row-agents-1')).toBeDisabled();
  // Retreat is an action of the Agents' side in its own Tactical phase.
  await expect(id(page, 'combat-retreat')).toBeDisabled();
  // What a Combatant had left stands until the next Tactical phase of its side.
  await expect(id(page, 'combat-row-agents-1')).toContainText(units(left, sable.maxTimeUnits));
  await id(page, 'combat-row-enemies-1').click();
  await expect(id(page, 'combat-selected-name')).toHaveText('Enemy 1');

  // Closing the Combat panel loses nothing: the Tactical combat stands as it was when the panel opens again.
  await page.keyboard.press('c');
  await expect(id(page, 'combat-panel')).toHaveCount(0);
  await expect(id(page, 'sim2-map')).toBeDisabled();
  await id(page, 'sim2-combat').click();
  await expect(id(page, 'combat-phase')).toHaveText("Tactical round 1 · Enemies' side");
  await expect(id(page, 'combat-row-agents-1')).toContainText(units(left, sable.maxTimeUnits));

  await id(page, 'combat-end-phase').click();
  await expect(id(page, 'combat-phase')).toHaveText("Tactical round 2 · Agents' side");
  await expect(id(page, 'combat-row-agents-1')).toContainText(units(sable.maxTimeUnits, sable.maxTimeUnits));

  // End combat: after a confirmation, the Tactical combat is dropped and the setup shows.
  await id(page, 'combat-end').click();
  await id(page, 'confirm-cancel').click();
  await expect(id(page, 'combat-rounds')).toBeVisible();
  await id(page, 'combat-end').click();
  await id(page, 'confirm-ok').click();
  await expect(id(page, 'combat-setup')).toBeVisible();
  await expect(id(page, 'combat-name-agents-1')).toHaveValue('Sable');
  await expect(id(page, 'sim2-map')).toBeEnabled();
  // With the setup showing, the Escape key shows the Main menu again.
  await page.keyboard.press('Escape');
  await expect(id(page, 'new-campaign')).toBeVisible();
});

test('CSIM2, Setup: no Tactical combat is fought on a Combat map that is not valid', async ({ page }) => {
  await page.goto('/?combat-simulator-v2');
  await expect(id(page, 'sim2-map').locator('option:checked')).toHaveText(/./);
  const first = (await id(page, 'sim2-map').locator('option').allTextContents())[0]!;
  // MAPED, Map controls, New: a new Custom Combat map holds nothing, so neither side has room to stand.
  await id(page, 'sim2-edit-map').click();
  await id(page, 'maped-new').click();
  await expect(id(page, 'sim2-map').locator('option:checked')).toHaveText('Custom map');
  // Opening the Combat panel closes the Map editor.
  await id(page, 'sim2-combat').click();
  await expect(id(page, 'map-editor')).toHaveCount(0);
  await expect(id(page, 'sim2-edit-map')).toContainText('Edit map');
  await expect(id(page, 'combat-setup-message')).toHaveText(
    'This Combat map is not valid, so no Tactical combat is fought on it.',
  );
  await expect(id(page, 'combat-place')).toBeDisabled();
  // A Custom Combat map is chosen in the same select, and a valid Combat map can be fought on.
  await id(page, 'sim2-map').selectOption({ label: first });
  await expect(id(page, 'combat-setup-message')).toHaveCount(0);
  await id(page, 'combat-place').click();
  await expect(id(page, 'combat-placement')).toBeVisible();
});

test('CSIM2, Shot rows, Tactical log, End and replay: shots are made by hand, a Tactical combat ends, and its replay shows it', async ({
  page,
}) => {
  // What the panel must read comes from the engine API, which makes each Tactical action the page makes.
  const tools = (await startEngine()).session.combatSimulator;
  const weapons = valueOf(tools.getTacticalWeapons());
  // The Agents carry a Tactical weapon that makes both Shot types, and the Enemy the first one.
  const carried = weapons.find((weapon) => weapon.aimedShot !== null);
  if (carried === undefined) {
    throw new Error('No Tactical weapon makes an Aimed shot.');
  }
  // A Combat map 8 Tiles wide and 4 high that holds nothing but its two Starting areas, so that each side stands in
  // Line of sight of the other.
  let range = emptyCombatMap('range', 'Range', 8, 4);
  for (let y = 0; y < range.height; y += 1) {
    for (const x of [0, 1]) {
      range = withStartingArea(range, { x, y }, 'agents');
      range = withStartingArea(range, { x: range.width - 1 - x, y }, 'enemies');
    }
  }
  const quoted = (row: string) => `  - '${row}'`;
  const rangeText = [
    'id: range',
    'type: CombatMap',
    `name: ${range.name}`,
    `width: ${range.width}`,
    `height: ${range.height}`,
    'north_edges:',
    ...range.northEdges.map(quoted),
    'west_edges:',
    ...range.westEdges.map(quoted),
    'tiles:',
    ...range.tiles.map(quoted),
  ].join('\n');
  // Setup: what a Combatant of the setup starts with. Here each has so much health that no shot ends the Tactical
  // combat, until the Enemy is given an effective max health of 1.
  const opening = { speed: 60, maxHealth: TACTICAL_HEALTH_MAX, armor: 0, accuracy: 60, weapon: carried.id };
  const setup = (agentAccuracy: number, enemyMaxHealth: number) => ({
    map: range,
    agents: [
      { ...opening, name: 'Agent 1', accuracy: agentAccuracy },
      { ...opening, name: 'Agent 2' },
    ],
    enemies: [{ ...opening, name: 'Enemy 1', maxHealth: enemyMaxHealth, weapon: weapons[0]!.id }],
    seed: '7',
  });
  let state = valueOf(tools.startTacticalCombat(setup(opening.accuracy, opening.maxHealth)));
  const act = (action: TacticalAction) => {
    state = valueOf(tools.applyTacticalAction(state, action));
  };
  const shoot = (combatant: string, target: string, shotType: 'standard' | 'aimed') => {
    act({ kind: 'shoot', combatant, target, shotType });
  };
  const who = (combatant: string, of: TacticalCombatState = state) =>
    of.combatants.find((item) => item.id === combatant)!;
  const units = (combatant: string, of?: TacticalCombatState) => {
    const { timeUnits, maxTimeUnits } = who(combatant, of);
    return `${timeUnitsText(timeUnits)} / ${timeUnitsText(maxTimeUnits)} TU`;
  };
  const health = (combatant: string, of?: TacticalCombatState) =>
    `${who(combatant, of).health} / ${who(combatant, of).maxHealth}`;
  const percent = (thousandths: number) => `${Math.trunc(thousandths / 10)}.${thousandths % 10}%`;
  const shotsOf = (combatant: string) => valueOf(tools.getTacticalOptions(state, combatant)).shots;
  const shotOf = (combatant: string, shotType: 'standard' | 'aimed') =>
    shotsOf(combatant).find((shot) => shot.shotType === shotType)!;
  // CSIM2, Shot rows: what a Shot button reads.
  const label = (shot: { shotType: 'standard' | 'aimed'; hitChance: number; cost: number }) =>
    `${shot.shotType === 'standard' ? 'Standard' : 'Aimed'} ${percent(shot.hitChance)} · ${timeUnitsText(shot.cost)} TU`;
  // CSIM2, Log lines: the line of each Tactical action of the Tactical log.
  const logLine = (entry: TacticalLogEntry) => {
    const { action, shot } = entry;
    if (action.kind === 'begin') {
      return "Tactical round 1 · Agents' side";
    }
    if (action.kind === 'endPhase') {
      return entry.phase === 'agents'
        ? `Tactical round ${entry.round} · Enemies' side`
        : `Tactical round ${entry.round + 1} · Agents' side`;
    }
    if (action.kind === 'retreat') {
      return 'The Agents retreat.';
    }
    if (action.kind !== 'shoot' || shot === null) {
      throw new Error(`The test makes no ${action.kind} action.`);
    }
    const target = who(action.target).name;
    const head = `${who(action.combatant).name} → ${target}: ${SHOT_TYPE_NAMES[action.shotType]} (${timeUnitsText(entry.cost)} TU), ${percent(shot.hitChance)}`;
    const margin = percent(Math.abs(shot.hitChance - shot.hitRoll));
    if (!shot.hit) {
      return `${head}, Miss (by ${margin})`;
    }
    const left =
      shot.left === 'dead'
        ? `, ${target} is dead`
        : shot.left === 'incapacitated'
          ? `, ${target} is Incapacitated`
          : '';
    return `${head}, Hit (by ${margin}): health −${shot.healthRemoved}${left}`;
  };
  const logged = () => state.log.map(logLine);
  const lines = id(page, 'combat-log').locator('li');

  await page.goto('/?combat-simulator-v2');
  await expect(id(page, 'sim2-map').locator('option:checked')).toHaveText(/./);
  // Setup: 2 Agents against 1 Enemy, with the seed "7".
  await id(page, 'sim2-combat').click();
  for (const row of ['agents-4', 'agents-3', 'enemies-4', 'enemies-3', 'enemies-2']) {
    await id(page, `combat-remove-${row}`).click();
  }
  for (const row of ['agents-1', 'agents-2', 'enemies-1']) {
    await id(page, `combat-maxHealth-${row}`).fill(String(opening.maxHealth));
  }
  await id(page, 'combat-weapon-agents-1').selectOption(carried.id);
  await id(page, 'combat-weapon-agents-2').selectOption(carried.id);
  await id(page, 'combat-seed').fill('7');
  await id(page, 'sim2-combat').click();
  await expect(id(page, 'combat-panel')).toHaveCount(0);

  // MAPED, Try it: disabled while a check of the Combat map shown fails, e.g. on a new Custom Combat map.
  await id(page, 'sim2-edit-map').click();
  await id(page, 'maped-new').click();
  await expect(id(page, 'sim2-map').locator('option:checked')).toHaveText('Custom map');
  await expect(id(page, 'maped-try-it')).toBeDisabled();
  await id(page, 'maped-import').click();
  await id(page, 'maped-import-text').fill(rangeText);
  await id(page, 'maped-import-ok').click();
  await expect(id(page, 'sim2-map').locator('option:checked')).toHaveText(range.name);
  // Try it opens the Combat panel, which closes the Map editor, and starts a Tactical combat of the setup as it is on
  // the Combat map shown, as Place does.
  await expect(id(page, 'maped-try-it')).toHaveText('Try it');
  await id(page, 'maped-try-it').click();
  await expect(id(page, 'map-editor')).toHaveCount(0);
  await expect(id(page, 'combat-placement')).toBeVisible();
  await expect(id(page, 'combat-side-agents').locator('.combat-row-name')).toHaveText(['Agent 1', 'Agent 2']);
  await expect(id(page, 'combat-side-enemies').locator('.combat-row-name')).toHaveText(['Enemy 1']);
  await expect(id(page, 'combat-health-enemies-1')).toHaveText(health('enemies-1'));
  // Try it is disabled while a Tactical combat is under way.
  await id(page, 'sim2-combat').click();
  await id(page, 'sim2-edit-map').click();
  await expect(id(page, 'maped-try-it')).toBeDisabled();
  await id(page, 'sim2-combat').click();
  await expect(id(page, 'combat-placement')).toBeVisible();

  await id(page, 'combat-begin').click();
  act({ kind: 'begin' });
  await id(page, 'combat-row-agents-1').click();
  await expect(id(page, 'combat-selected-weapon')).toHaveText(`· ${carried.name}`);
  // Shot rows: the only target is picked. Its Target line gives its name, the distance, and its cover, and each Shot
  // button reads its Shot type, its Hit chance, and its cost.
  const first = shotsOf('agents-1');
  expect(first.map((shot) => [shot.target, shot.shotType, shot.cover, shot.unseenAttacker])).toEqual([
    ['enemies-1', 'standard', 'none', false],
    ['enemies-1', 'aimed', 'none', false],
  ]);
  await expect(id(page, 'combat-shot-row-enemies-1')).toHaveAttribute('data-picked', 'true');
  await expect(id(page, 'combat-shot-target-enemies-1')).toHaveText(
    `Enemy 1 · ${first[0]!.distance} Tiles · no cover`,
  );
  await expect(id(page, 'combat-shot-enemies-1-standard')).toHaveText(label(first[0]!));
  await expect(id(page, 'combat-shot-enemies-1-aimed')).toHaveText(label(first[1]!));
  // Outlook: the Hit chance of each shot from the Tile the selected Combatant stands on.
  await expect(id(page, 'combat-outlook-readout')).toHaveText(
    `Enemy 1: no cover · Standard ${percent(first[0]!.hitChance)} · Aimed ${percent(first[1]!.hitChance)}`,
  );

  // The S key makes the Standard shot at the picked target, and the A key the Aimed shot.
  await page.keyboard.press('s');
  shoot('agents-1', 'enemies-1', 'standard');
  await expect(lines).toHaveText(logged());
  await expect(id(page, 'combat-units-agents-1')).toHaveText(units('agents-1'));
  await expect(id(page, 'combat-health-enemies-1')).toHaveText(health('enemies-1'));
  await id(page, 'combat-row-agents-2').click();
  await expect(id(page, 'combat-shot-row-enemies-1')).toHaveAttribute('data-picked', 'true');
  await page.keyboard.press('a');
  shoot('agents-2', 'enemies-1', 'aimed');
  await expect(lines).toHaveText(logged());
  await expect(id(page, 'combat-units-agents-2')).toHaveText(units('agents-2'));
  await expect(id(page, 'combat-health-enemies-1')).toHaveText(health('enemies-1'));
  // A Shot button whose cost the Combatant cannot pay is disabled, and its key makes no shot: Agent 1 makes its
  // Standard shot until it has too few Time Units for another.
  await id(page, 'combat-row-agents-1').click();
  while (shotOf('agents-1', 'standard').affordable) {
    await id(page, 'combat-shot-enemies-1-standard').click();
    shoot('agents-1', 'enemies-1', 'standard');
    await expect(lines).toHaveCount(state.log.length);
  }
  await expect(lines).toHaveText(logged());
  await expect(id(page, 'combat-units-agents-1')).toHaveText(units('agents-1'));
  await expect(id(page, 'combat-shot-enemies-1-standard')).toBeDisabled();
  await page.keyboard.press('s');
  await expect(lines).toHaveCount(state.log.length);

  // The Tactical phase of the Enemies' side: with two targets none is picked, so a key makes no shot; a Shot button
  // makes its own.
  await page.keyboard.press('n');
  act({ kind: 'endPhase' });
  await expect(id(page, 'combat-retreat')).toBeDisabled();
  await id(page, 'combat-row-enemies-1').click();
  await expect(id(page, 'combat-shot-row-agents-1')).toHaveAttribute('data-picked', 'false');
  await expect(id(page, 'combat-shot-row-agents-2')).toHaveAttribute('data-picked', 'false');
  await page.keyboard.press('s');
  await expect(lines).toHaveCount(state.log.length);
  await id(page, 'combat-shot-agents-2-standard').click();
  shoot('enemies-1', 'agents-2', 'standard');
  await expect(lines).toHaveText(logged());
  await expect(id(page, 'combat-health-agents-2')).toHaveText(health('agents-2'));
  await expect(id(page, 'combat-units-enemies-1')).toHaveText(units('enemies-1'));
  await id(page, 'combat-end-phase').click();
  act({ kind: 'endPhase' });
  await expect(id(page, 'combat-phase')).toHaveText("Tactical round 2 · Agents' side");

  // Retreat: after a confirmation, the Tactical combat ends with the Combat outcome Retreated.
  await id(page, 'combat-retreat').click();
  await id(page, 'confirm-cancel').click();
  await expect(id(page, 'combat-rounds')).toBeVisible();
  await id(page, 'combat-retreat').click();
  await id(page, 'confirm-ok').click();
  act({ kind: 'retreat' });
  expect([state.stage, state.outcome]).toEqual(['ended', 'Retreated']);
  await expect(id(page, 'combat-ended')).toBeVisible();
  await expect(id(page, 'combat-outcome')).toHaveText('Retreated in Tactical round 2');
  // Outcome line: the shots each side made and those that hit.
  const counted = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;
  const shotsLine = (side: 'agents' | 'enemies') => {
    const made = state.log.flatMap((entry) =>
      entry.phase === side && entry.shot !== null ? [entry.shot] : [],
    );
    return `${side === 'agents' ? "Agents' side" : "Enemies' side"}: ${counted(made.length, 'shot')}, ${counted(made.filter((shot) => shot.hit).length, 'hit')}`;
  };
  await expect(id(page, 'combat-shots-of-agents')).toHaveText(shotsLine('agents'));
  await expect(id(page, 'combat-shots-of-enemies')).toHaveText(shotsLine('enemies'));
  // Once it has ended, no Combatant is selected.
  await expect(id(page, 'combat-row-agents-1')).toBeDisabled();

  // Replay: it opens at the last Tactical action, whose line of the Tactical log is marked.
  const replay = valueOf(tools.getTacticalReplay(state)).states;
  const total = state.log.length;
  expect(replay).toHaveLength(total + 1);
  const position = id(page, 'combat-replay-position');
  await expect(position).toHaveText(`Tactical action ${total} of ${total}`);
  await expect(lines).toHaveText(logged());
  await expect(id(page, `combat-log-line-${total}`)).toHaveText('The Agents retreat.');
  await expect(id(page, `combat-log-line-${total}`)).toHaveAttribute('aria-current', 'true');
  await expect(id(page, 'combat-replay-forward')).toBeDisabled();
  await expect(id(page, 'combat-replay-last')).toBeDisabled();
  // The Left arrow key presses Back, and the Right arrow key Forward.
  await page.keyboard.press('ArrowLeft');
  await expect(position).toHaveText(`Tactical action ${total - 1} of ${total}`);
  await expect(id(page, `combat-log-line-${total - 1}`)).toHaveAttribute('aria-current', 'true');
  await expect(id(page, `combat-log-line-${total}`)).toHaveAttribute('aria-current', 'false');
  // Pressing a line shows the Tactical combat as its Tactical action left it: the Begin action, and then the first
  // shot.
  await id(page, 'combat-log-line-1').click();
  await expect(position).toHaveText(`Tactical action 1 of ${total}`);
  await expect(id(page, 'combat-units-agents-1')).toHaveText(units('agents-1', replay[1]));
  await expect(id(page, 'combat-health-enemies-1')).toHaveText(health('enemies-1', replay[1]));
  await page.keyboard.press('ArrowRight');
  await expect(position).toHaveText(`Tactical action 2 of ${total}`);
  await expect(id(page, 'combat-units-agents-1')).toHaveText(units('agents-1', replay[2]));
  await expect(id(page, 'combat-health-enemies-1')).toHaveText(health('enemies-1', replay[2]));
  await id(page, 'combat-replay-forward').click();
  await expect(position).toHaveText(`Tactical action 3 of ${total}`);
  await expect(id(page, 'combat-units-agents-2')).toHaveText(units('agents-2', replay[3]));
  // First shows the Tactical combat as it started, where no line is marked.
  await id(page, 'combat-replay-first').click();
  await expect(position).toHaveText('Start');
  await expect(id(page, 'combat-units-agents-1')).toHaveText(units('agents-1', replay[0]));
  await expect(id(page, 'combat-log-line-1')).toHaveAttribute('aria-current', 'false');
  await expect(id(page, 'combat-replay-first')).toBeDisabled();
  await expect(id(page, 'combat-replay-back')).toBeDisabled();
  await id(page, 'combat-replay-last').click();
  await expect(position).toHaveText(`Tactical action ${total} of ${total}`);
  await expect(id(page, 'combat-health-agents-2')).toHaveText(health('agents-2'));

  // New combat drops the Tactical combat and shows the setup with its rows and its seed as they were.
  await id(page, 'combat-new').click();
  await expect(id(page, 'combat-setup')).toBeVisible();
  await expect(id(page, 'combat-maxHealth-enemies-1')).toHaveValue(String(opening.maxHealth));
  await expect(id(page, 'combat-weapon-agents-1')).toHaveValue(carried.id);
  await expect(id(page, 'combat-seed')).toHaveValue('7');

  // A shot that leaves the last Combatant of the Enemies' side dead ends the Tactical combat with the Combat outcome
  // Won: Agent 1, with the greatest Shooting accuracy, shoots at an Enemy with an effective max health of 1 until the
  // engine API says the Tactical combat has ended.
  await id(page, 'combat-maxHealth-enemies-1').fill('1');
  await id(page, 'combat-accuracy-agents-1').fill(String(SHOOTING_ACCURACY_MAX));
  await id(page, 'combat-place').click();
  await id(page, 'combat-begin').click();
  state = valueOf(tools.startTacticalCombat(setup(SHOOTING_ACCURACY_MAX, 1)));
  act({ kind: 'begin' });
  for (let step = 0; state.stage !== 'ended'; step += 1) {
    if (step === 60) {
      throw new Error('The Tactical combat did not end.');
    }
    await id(page, 'combat-row-agents-1').click();
    if (shotOf('agents-1', 'standard').affordable) {
      await id(page, 'combat-shot-enemies-1-standard').click();
      shoot('agents-1', 'enemies-1', 'standard');
    } else {
      // The Enemy does nothing in its Tactical phase.
      await id(page, 'combat-end-phase').click();
      await id(page, 'combat-end-phase').click();
      act({ kind: 'endPhase' });
      act({ kind: 'endPhase' });
    }
  }
  expect([state.outcome, state.log.at(-1)!.shot?.left]).toEqual(['Won', 'dead']);
  await expect(id(page, 'combat-outcome')).toHaveText(`Won in Tactical round ${state.round}`);
  await expect(id(page, 'combat-health-enemies-1')).toHaveText('0 / 1');
  await expect(id(page, 'combat-units-enemies-1')).toHaveText('Dead');
  await expect(lines).toHaveText(logged());
  await expect(id(page, `combat-log-line-${state.log.length}`)).toHaveText(/Enemy 1 is dead$/);
  await expect(id(page, 'combat-shots-of-agents')).toHaveText(shotsLine('agents'));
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
  await id(page, 'open-settings').click();
  // GUI, Changed settings: the row opens collapsed, so it is expanded to read its lines.
  await id(page, 'changed-settings-toggle').click();
  await expect(id(page, 'changed-settings')).not.toContainText('Tutorial progress');
  await expect(id(page, 'changed-settings')).not.toContainText('Player Turn count');
  await id(page, 'close-settings').click();

  // After one Advance turn the Player requested, the opened bubbles disappear; the others stay.
  await page.keyboard.press('Escape');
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
