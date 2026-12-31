/**
 * Captures one screenshot of the built web game per screen and state, for the screen specifications of the Spec repo.
 * Usage: npm run screens:capture [-- --out <dir>]
 *
 * It builds and serves the game as `playwright.config.ts` does, creates one Campaign from the PRESET preset, whose
 * Prologue (TURN, Prologue) hands it over already under way, takes the pictures of that Turn through the user interface
 * in Chromium, then deploys Agents and advances one Turn for the pictures of its Mission, the Turn summary, and the Turn
 * report. It writes one PNG per picture to the output directory, by default `../game-v5/docs/images/screens`, and removes
 * the PNG files there that it no longer writes. The pictures are generated: nobody edits them, and where a picture and the
 * game disagree, the game is right. It then writes the capture time under each picture whose content changed in the screen
 * specifications next to the output directory, since a picture may lag the game by up to 72 hours.
 *
 * The pictures are deterministic, so that running the script twice writes byte-identical files:
 * - a fixed window, WINDOW for the game and DESIGNER_WINDOW for a simulator, at one device pixel per CSS pixel, in the
 *   game's one dark theme;
 * - a fixed clock, and fixed values of `Math.random` and `crypto.randomUUID`, e.g. for save times and Campaign IDs;
 * - reduced motion, under which the globe starts still and stays still, and CSS animations and transitions switched
 *   off; the globe is drawn with WebGL in software (SwiftShader), the same on every run;
 * - every font and image loaded before each picture is taken.
 *
 * No Autopilot AI plays: the scenario advances one Turn by hand. It records no result of play other than the pictures.
 */
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect, type Locator, type Page } from '@playwright/test';
import { autoResolveMission } from '../e2e/missions-dialog.ts';
import { openView } from '../e2e/open-view.ts';
import { DESIGNER_WINDOW, REFERENCE_WINDOW } from '../e2e/windows.ts';
import config from '../playwright.config.ts';

/**
 * VIS, Reference window: the window every picture of the game is taken in; whole-screen pictures have this size, except
 * the Main menu, which is shown whole when it is longer.
 */
const WINDOW = REFERENCE_WINDOW;
const SEED = 'screens';
/** The Campaign configuration preset whose Prologue starts the Campaign with something on every screen. */
const PRESET = 'showcase';
/**
 * The most Agents the scenario deploys to a Mission site: enough for a Tactical combat in which both sides take harm, and
 * fewer than are Deployable, so that the Deploy grid shows some outside the team.
 */
const TEAM = 5;
/** The time the fixed clock shows, e.g. in the save times of the Main menu. */
const CLOCK = new Date('2026-01-15T12:00:00Z');

const root = resolve(import.meta.dirname, '..');
const outArg = process.argv.indexOf('--out');
const outDir = resolve(
  root,
  outArg >= 0 ? (process.argv[outArg + 1] ?? '') : '../game-v5/docs/images/screens',
);

const baseURL = config.use?.baseURL ?? 'http://127.0.0.1:5176';
const server = Array.isArray(config.webServer) ? config.webServer[0] : config.webServer;
const written = new Set<string>();

/** Starts the web server of `playwright.config.ts`, or reuses one already serving its URL, as the tests do. */
async function startServer(): Promise<ChildProcess | null> {
  if (server === undefined) {
    throw new Error('playwright.config.ts names no web server');
  }
  const url = server.url ?? baseURL;
  const up = async () => {
    try {
      return (await fetch(url)).ok;
    } catch {
      return false;
    }
  };
  if (await up()) {
    console.log(`Reusing the server at ${url}`);
    return null;
  }
  const child = spawn(server.command, { cwd: root, shell: true, stdio: 'inherit' });
  const deadline = Date.now() + (server.timeout ?? 120_000);
  while (!(await up())) {
    if (Date.now() > deadline || child.exitCode !== null) {
      stopServer(child);
      throw new Error(`The server did not start at ${url}`);
    }
    await new Promise((done) => setTimeout(done, 500));
  }
  return child;
}

function stopServer(child: ChildProcess | null): void {
  if (child?.pid === undefined || child.exitCode !== null) {
    return;
  }
  if (process.platform === 'win32') {
    execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    child.kill();
  }
}

/**
 * Fixes every value of the page that would otherwise differ between runs; runs before the game's own scripts. Only the
 * dates that the page reads are fixed: the fixed clock of Playwright also asks for sixty frames in a second, faster than
 * the globe is drawn in software, and the frames that wait then block the browser for minutes.
 */
function fixValues(clock: number): void {
  globalThis.Date = new Proxy(Date, {
    construct: (dates, args) => Reflect.construct(dates, args.length === 0 ? [clock] : args) as object,
    get: (dates, key) => (key === 'now' ? () => clock : (Reflect.get(dates, key) as unknown)),
  });
  let seed = 0x5eed;
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let uuid = 0;
  crypto.randomUUID = () => {
    uuid += 1;
    const hex = (uuid * 2654435761 + 0x1234567).toString(16).padStart(12, '0').slice(-12);
    return `${hex.slice(0, 8)}-0000-4000-8000-${hex}`;
  };
}

const NO_MOTION = '*, *::before, *::after { animation: none !important; transition: none !important; }';

const id = (page: Page, testId: string) => page.getByTestId(testId);

/** Waits until fonts, images, and the layout have settled, and leaves no hover or focus on any control. */
async function settle(page: Page): Promise<void> {
  if ((await page.locator('style#no-motion').count()) === 0) {
    await page.addStyleTag({ content: NO_MOTION }).then((tag) =>
      tag.evaluate((node) => {
        (node as HTMLStyleElement).id = 'no-motion';
      }),
    );
  }
  if ((await page.locator('.notice-error').count()) > 0) {
    throw new Error(`The game reported an error: ${await page.locator('.notice-error').first().innerText()}`);
  }
  while ((await page.locator('.notice-close').count()) > 0) {
    await page.locator('.notice-close').first().click();
  }
  await page.mouse.move(0, 0);
  await page.evaluate(async () => {
    (document.activeElement as HTMLElement | null)?.blur();
    await document.fonts.ready;
    const urls = new Set<string>();
    for (const element of document.querySelectorAll('*')) {
      const match = /url\("?([^")]+)"?\)/.exec(getComputedStyle(element).backgroundImage);
      if (match?.[1] !== undefined) {
        urls.add(match[1]);
      }
    }
    for (const image of document.images) {
      urls.add(image.currentSrc || image.src);
    }
    await Promise.all(
      [...urls].map(async (url) => {
        const image = new Image();
        image.src = url;
        await image.decode().catch(() => undefined);
      }),
    );
    for (let frame = 0; frame < 3; frame += 1) {
      await new Promise((done) => requestAnimationFrame(done));
    }
  });
  // Chromium first rasterizes a scaled image at low quality and redraws it at full quality soon after.
  await page.waitForTimeout(500);
  // The globe, when it is in view, has loaded its maps and stands still: it comes to its devastation within 30 frames that
  // count for at most 50 ms each.
  if (await page.locator('.globe-hud:not([hidden])').isVisible()) {
    await expect(page.locator('.globe-controls:not([hidden])')).toBeVisible({ timeout: 120_000 });
    await page.evaluate(async () => {
      const start = performance.now();
      for (let frame = 0; frame < 30 || performance.now() - start < 1_500; frame += 1) {
        await new Promise((done) => requestAnimationFrame(done));
      }
    });
  }
}

/** The content each picture had before this capture, by file name, so that only changed pictures are dated anew. */
const before = new Map<string, Buffer>();

function target(name: string): string {
  const file = join(outDir, `${name}.png`);
  if (!written.has(`${name}.png`) && existsSync(file)) {
    before.set(`${name}.png`, readFileSync(file));
  }
  written.add(`${name}.png`);
  return file;
}

/** Whether the picture differs from the one the output directory held before this capture, or is new. */
function changed(png: string): boolean {
  const previous = before.get(png);
  return previous === undefined || !previous.equals(readFileSync(join(outDir, png)));
}

/** A picture of the whole window; with `fullPage`, of the whole page, e.g. a Main menu longer than the window. */
async function shootWindow(page: Page, name: string, fullPage = false): Promise<void> {
  await settle(page);
  // A frame of the globe, drawn in software, can take seconds.
  await page.screenshot({
    path: target(name),
    animations: 'disabled',
    caret: 'hide',
    fullPage,
    timeout: 300_000,
  });
  console.log(`captured ${name}`);
}

/**
 * A picture of one element. A Detail view whose body scrolls is shown whole: the window grows by as much as its body
 * would scroll, for this picture only.
 */
async function shootElement(page: Page, name: string, element: Locator): Promise<void> {
  await expect(element).toBeVisible();
  const overflow = await element.evaluate((node) => {
    const body = node.querySelector('.detail-body');
    return body === null ? 0 : body.scrollHeight - body.clientHeight;
  });
  if (overflow > 0) {
    await page.setViewportSize({ width: WINDOW.width, height: WINDOW.height + overflow });
  }
  await settle(page);
  await element.screenshot({ path: target(name), animations: 'disabled', caret: 'hide' });
  if (overflow > 0) {
    await page.setViewportSize(WINDOW);
  }
  console.log(`captured ${name}`);
}

const view = (page: Page, viewId: string) => id(page, `view-${viewId}`);

/**
 * AVIEW and MVIEW: a picture of the Agents as a table and one as a grid of badges, by the Table and Grid switch that the
 * Agent table, the Equip table, and the Deploy table share. It leaves the table.
 */
async function shootTableAndGrid(
  page: Page,
  names: { readonly table: string; readonly grid: string },
  gridTestId: string,
  element: Locator,
): Promise<void> {
  await shootElement(page, names.table, element);
  await id(page, 'layout-grid').click();
  await expect(id(page, gridTestId)).toBeVisible();
  await shootElement(page, names.grid, element);
  await id(page, 'layout-table').click();
  await expect(id(page, gridTestId)).toHaveCount(0);
}

/** Closes the open Detail view, if any, so that the globe shows. */
async function closeViews(page: Page): Promise<void> {
  while ((await page.locator('[data-testid^="view-"]').count()) > 0) {
    await page.keyboard.press('Escape');
  }
}

async function currentTurn(page: Page): Promise<number> {
  return Number(await id(page, 'turn').innerText());
}

/**
 * MSCR: a picture of it before the Tactical combat begins, since one that goes on would be captured at
 * another moment on every run. It then leaves the Tactical combat, so that the Missions dialog asks again.
 */
async function shootMissionScreen(page: Page): Promise<void> {
  await id(page, 'mission-play').click();
  await expect(id(page, 'combat-begin')).toBeVisible();
  await shootWindow(page, 'mission-screen');
  await id(page, 'mission-leave').click();
  await expect(id(page, 'mission-screen')).toHaveCount(0);
}

/**
 * Advances the Turn with the Advance turn button and auto-resolves its Mission, with a picture of the Mission screen and
 * one of the Missions dialog once the Mission is fought; returns whether a Turn summary appeared.
 */
async function advance(page: Page): Promise<boolean> {
  const turn = await currentTurn(page);
  await id(page, 'advance-turn').click();
  await shootMissionScreen(page);
  await autoResolveMission(page);
  await shootElement(page, 'missions-dialog', id(page, 'missions-dialog'));
  await id(page, 'missions-continue').click();
  await expect(id(page, 'turn')).toHaveText(String(turn + 1));
  return (await id(page, 'turn-summary').count()) > 0;
}

/** Selects exactly `agents` in the Agents View. */
async function selectAgents(page: Page, agents: readonly string[]): Promise<void> {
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

/** The Active Mission sites the Missions View lists, by Instance ID. */
async function activeSites(page: Page): Promise<string[]> {
  await openView(page, 'missions');
  const ids = await page
    .locator('[data-testid="view-missions"] .pane-list [data-testid^="site-"]')
    .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-testid')?.slice('site-'.length) ?? ''));
  return ids.filter((item) => item !== '');
}

/** The Agents the open Deploy table lets the Player check, in its order. */
async function deployable(page: Page): Promise<string[]> {
  const boxes = page.locator('[data-testid^="deploy-pick-"]');
  const result: string[] = [];
  for (const box of await boxes.all()) {
    if (await box.isEnabled()) {
      result.push(((await box.getAttribute('data-testid')) ?? '').slice('deploy-pick-'.length));
    }
  }
  return result;
}

/**
 * Creates the Campaign from the PRESET preset, whose Prologue hands it over at a later Turn with a Killed Agent, a
 * Recovering one, Agents at work, Concluded and Active Mission sites, and a bought Upgrade.
 */
async function create(page: Page): Promise<void> {
  await page.goto(baseURL);
  await id(page, 'advanced-options').click();
  await id(page, 'preset-select').selectOption(PRESET);
  await id(page, 'seed-input').fill(SEED);
  await id(page, 'new-campaign').click();
  await expect(id(page, 'turn')).toBeVisible({ timeout: 60_000 });
  // TSUM, Special events: the welcome stands over the Campaign just created until Continue closes it, and TUTOR,
  // Tutorial intro: the Tutorial intro follows it while Tutorials on is true, as it is by default.
  await id(page, 'special-event-continue').click();
  if ((await id(page, 'special-event').count()) > 0) {
    await id(page, 'special-event-continue').click();
  }
  if ((await currentTurn(page)) <= 1) {
    throw new Error(`The ${PRESET} preset handed over the Campaign at Turn 1, without a Prologue`);
  }
}

/**
 * Deploys up to TEAM Agents to the first Active Mission site, with the pictures of the Deploy table and the Deploy grid,
 * and advances the Turn, which shows the Turn summary.
 */
async function deployAndAdvance(page: Page): Promise<void> {
  const [site] = await activeSites(page);
  if (site === undefined) {
    throw new Error('No Active Mission site is left to deploy to');
  }
  await id(page, `site-${site}`).click();
  // MVIEW, Deployment: the Deploy button opens the Deploy table, where the team is picked and deployed.
  await id(page, `deploy-${site}`).click();
  const picks = (await deployable(page)).slice(0, TEAM);
  if (picks.length === 0) {
    throw new Error(`No Agent can be deployed to ${site}`);
  }
  for (const agent of picks) {
    await id(page, `deploy-pick-${agent}`).check();
  }
  await shootTableAndGrid(
    page,
    { table: 'deploy-table', grid: 'deploy-grid' },
    'equip-badge-grid',
    page.locator('.whole-screen'),
  );
  // GUI, Warning before a deployment: the scenario confirms the deployment of a tired Agent. VIS, Dialogs: React
  // renders the confirmation within the click, so it is shown, or not, once the click returns.
  await id(page, 'team-deploy').click();
  if (await id(page, 'confirm').isVisible()) {
    await id(page, 'confirm-ok').click();
  }
  await expect(id(page, `deploy-pick-${picks[0]}`).or(page.locator('.notice-error'))).toHaveCount(0);
  if (!(await advance(page))) {
    throw new Error('The Advance turn after the deployment showed no Turn summary');
  }
}

async function capture(page: Page): Promise<void> {
  await create(page);
  // A Detail view stays open over the globe until its picture is taken: the globe, drawn in software, would slow every
  // step.
  await openView(page, 'upgrades');
  // The Autopilot controls, which Autopilot controls shown shows by default, expanded.
  await id(page, 'autopilot-toggle').click();
  await shootElement(page, 'autopilot-footer', page.locator('.side-footer'));

  if ((await activeSites(page)).length === 0) {
    throw new Error('The Prologue left no Active Mission site');
  }
  await shootElement(page, 'situation-panel', id(page, 'situation'));
  // The Missions View is one of the Detail views that leave the status bar and the Side panel in view.
  await shootWindow(page, 'campaign-screen-view');
  await shootElement(page, 'missions-view', view(page, 'missions'));
  await id(page, 'site-combat-map').click();
  await shootElement(page, 'combat-map', id(page, 'combat-map-dialog'));
  await id(page, 'close-combat-map').click();
  await id(page, 'missions-concluded').click();
  await shootElement(page, 'missions-view-concluded', view(page, 'missions'));

  await openView(page, 'agents');
  const onStandby = await page
    .locator('[data-testid="agents-grid"] tbody tr')
    .filter({ hasText: 'Standby' })
    .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-testid')?.slice('agent-'.length) ?? ''));
  await selectAgents(page, onStandby.slice(0, 2));
  await shootTableAndGrid(
    page,
    { table: 'agents-view', grid: 'agents-view-grid' },
    'agent-grid',
    view(page, 'agents'),
  );
  await id(page, 'open-equip').click();
  await expect(id(page, 'equip-view')).toBeVisible();
  await shootTableAndGrid(
    page,
    { table: 'equip-table', grid: 'equip-grid' },
    'equip-badge-grid',
    view(page, 'agents'),
  );
  await page.keyboard.press('Escape');
  await id(page, 'open-memorial').click();
  await expect(id(page, 'memorial-grid')).toBeVisible();
  await shootElement(page, 'agents-memorial', view(page, 'agents'));
  await page.keyboard.press('Escape');
  // The Agent with the most Missions, whose Participation history holds them.
  await id(page, 'agents-sort-missions').click();
  await id(page, 'agents-grid').locator('[data-testid^="agent-details-"]').first().click();
  await id(page, 'stats-toggle').click();
  await shootElement(page, 'agent-details', view(page, 'agents'));

  await openView(page, 'leads');
  await shootElement(page, 'leads-view', view(page, 'leads'));
  await openView(page, 'upgrades');
  await shootElement(page, 'upgrades-view', view(page, 'upgrades'));
  await openView(page, 'storage');
  await shootElement(page, 'storage-view', view(page, 'storage'));
  await openView(page, 'charts');
  await shootElement(page, 'charts-view', view(page, 'charts'));
  await openView(page, 'history');
  // The Player actions of the first Turn of the Prologue, under the last row of the table.
  await id(page, 'history-actions-1').click();
  await view(page, 'history').locator('.history-actions-row').scrollIntoViewIfNeeded();
  await shootElement(page, 'history-view', view(page, 'history'));
  await openView(page, 'compendium');
  // COMPV: the Exhaustion article is listed under the Agents category, with the Agent mechanics.
  await id(page, 'compendium-category-Agents').click();
  await id(page, 'compendium-articles').getByRole('button', { name: 'Exhaustion', exact: true }).click();
  await shootElement(page, 'compendium-view', view(page, 'compendium'));
  await id(page, 'compendium-category-Enemies').click();
  // The first Enemy the Agency has met, whichever the Prologue revealed.
  await id(page, 'compendium-articles').getByRole('button').first().click();
  await shootElement(page, 'compendium-view-subject', view(page, 'compendium'));
  // The status bar, which the Compendium View hides, holds the button of the Settings panel. A Detail view covers the
  // globe again at once: over the globe, drawn in software, a frame takes seconds, and a click on a control of the
  // Settings panel waits in vain for the control to stay still over new frames.
  await openView(page, 'missions');

  await id(page, 'open-settings').click();
  await shootElement(page, 'settings-panel', page.getByRole('dialog'));
  await id(page, 'open-shortcuts').click();
  await shootElement(page, 'keyboard-shortcuts', id(page, 'shortcuts'));
  await id(page, 'close-shortcuts').click();

  // CSCR, Status bar controls: the F5 key saves the Campaign.
  await page.keyboard.press('F5');
  await expect(page.locator('.notice')).toHaveCount(1);
  await page.locator('.notice-close').click();

  // One Turn played by hand, for the Turn summary and the Tactical combat of the Turn report.
  await deployAndAdvance(page);
  await shootElement(page, 'turn-summary', id(page, 'turn-summary'));
  await id(page, 'turn-summary-report').click();
  await shootElement(page, 'turn-report-view', view(page, 'report'));
  await view(page, 'report').locator('[data-testid^="combat-mission-"]').first().click();
  await expect(id(page, 'tactical-combat-report')).toBeVisible();
  await shootElement(page, 'tactical-combat-report', view(page, 'report'));

  // The globe, last: while it is drawn in software, the page barely responds.
  await closeViews(page);
  await shootWindow(page, 'campaign-screen');
}

/**
 * The Main menu, in a new page of the same browser context: it shares Game storage, so it lists the Campaign just
 * played, and it starts at the Main menu, because a page continues a Campaign only after a reload of itself.
 */
async function captureMainMenu(page: Page): Promise<void> {
  await page.goto(baseURL);
  await expect(id(page, 'new-campaign')).toBeVisible();
  await expect(id(page, 'saves-table')).toBeVisible();
  await shootWindow(page, 'main-menu', true);
}

/**
 * The Quick combat simulator, in a new page opened at the address that shows it at once: a team against the Enemies of a
 * Mission that it may beat or not, with the Combat ratings of both and the odds, and then, QSIM, Layout, the Quick combat replay,
 * which covers the teams once Fight is pressed, at rest half-way through its Attack list. CRPLAY, Playback: the slider
 * plays the attack it picks, so the picture waits until that attack has been played and the Pause button is disabled
 * again; it does not depend on how long anything took. The Player sees the replay too, so its picture is taken in the
 * window of the game.
 */
async function captureQuickCombatSimulator(page: Page): Promise<void> {
  await page.setViewportSize(DESIGNER_WINDOW);
  await page.goto(`${baseURL}/?quick-combat-simulator`);
  await expect(id(page, 'quick-combat-simulator')).toBeVisible();
  await id(page, 'combat-team-agents').selectOption('assault_team');
  await id(page, 'combat-team-enemies').selectOption('defend_against_office_raid');
  await shootWindow(page, 'quick-combat-simulator');
  await page.setViewportSize(WINDOW);
  await id(page, 'sim-fight').click();
  await expect(id(page, 'combat-replay')).toBeVisible();
  const slider = id(page, 'replay-slider');
  const attacks = Number(await slider.getAttribute('max'));
  await slider.fill(String(Math.ceil(attacks / 2)));
  await expect(id(page, 'replay-pause')).toBeDisabled({ timeout: 10_000 });
  await shootWindow(page, 'quick-combat-replay');
}

/**
 * SSIM, the Shooting simulator, in a new page opened at the address that shows it at once: the shooter on the Tile it
 * starts on, with the Shot tab, the Sights view, and the readout of its Hit chance.
 */
async function captureShootingSimulator(page: Page): Promise<void> {
  await page.setViewportSize(DESIGNER_WINDOW);
  await page.goto(`${baseURL}/?shooting-simulator`);
  await expect(id(page, 'shooting-simulator')).toBeVisible();
  await expect(id(page, 'ssim-hit-chance')).toHaveText(/%$/);
  await shootWindow(page, 'shooting-simulator');
}

/**
 * OSIM, the One-on-one simulator, in a new page opened at the address that shows it at once: the two Combatants it opens
 * with, their Compared Stats, and the counts of the Duels that its Fight button fights, once all of them are over.
 */
async function captureOneOnOneSimulator(page: Page): Promise<void> {
  await page.setViewportSize(DESIGNER_WINDOW);
  await page.goto(`${baseURL}/?one-on-one-simulator`);
  await expect(id(page, 'one-on-one-simulator')).toBeVisible();
  await expect(id(page, 'osim-compared').locator('.osim-line').first()).toBeVisible();
  await id(page, 'osim-fight').click();
  await expect(id(page, 'osim-progress')).toHaveText(/^20 of 20 Duels fought$/, { timeout: 300_000 });
  await shootWindow(page, 'one-on-one-simulator');
}

/**
 * Writes the time of this capture under each picture whose content changed, in the screen specifications next to the
 * output directory, i.e. `docs/specs/design/ui/screens` of the Spec repo, as a "_Captured on YYYY-MM-DD HH:MM UTC._"
 * paragraph, so that a reader sees how old each picture is. A picture that came out the same keeps its time. Uses the
 * real time, not the fixed clock of the pictures.
 */
function stampCaptureDates(): void {
  const specs = resolve(outDir, '../../specs/design/ui/screens');
  if (!existsSync(specs)) {
    console.log(`No screen specifications at ${specs}; no capture dates written`);
    return;
  }
  const now = `${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  const picture =
    /^(!\[[^\]]*\]\((?:\.\.\/)+images\/screens\/([\w-]+\.png)\))(?:\n\n_Captured on \d{4}-\d{2}-\d{2}(?: \d{2}:\d{2} UTC)?\._)?$/gm;
  for (const file of readdirSync(specs)) {
    if (!file.endsWith('.md')) {
      continue;
    }
    const path = join(specs, file);
    const text = readFileSync(path, 'utf8');
    const stamped = text.replace(picture, (line: string, image: string, png: string) =>
      written.has(png) && (changed(png) || !line.includes('_Captured on'))
        ? `${image}\n\n_Captured on ${now}._`
        : line,
    );
    if (stamped !== text) {
      writeFileSync(path, stamped);
      console.log(`dated the pictures in ${file}`);
    }
  }
}

mkdirSync(outDir, { recursive: true });
const child = await startServer();
// The globe is drawn with WebGL in software, the same on every run; the colour profile is fixed, and the page is
// rasterized on the CPU by one thread, each part of it anew and with its images ready, because parallel rasterization,
// and a part drawn over what it held before, vary by a shade.
const browser = await chromium.launch({
  args: [
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--force-color-profile=srgb',
    '--disable-gpu-rasterization',
    '--num-raster-threads=1',
    '--disable-partial-raster',
    '--disable-checker-imaging',
  ],
});
try {
  const context = await browser.newContext({
    viewport: WINDOW,
    deviceScaleFactor: 1,
    colorScheme: 'dark',
    reducedMotion: 'reduce',
    locale: 'en-US',
    timezoneId: 'UTC',
  });
  context.setDefaultTimeout(30_000);
  await context.addInitScript(fixValues, CLOCK.getTime());
  for (const step of [
    capture,
    captureMainMenu,
    captureQuickCombatSimulator,
    captureShootingSimulator,
    captureOneOnOneSimulator,
  ]) {
    const page = await context.newPage();
    try {
      await step(page);
    } catch (error) {
      const failure = join(tmpdir(), 'capture-screens-failure.png');
      await page.screenshot({ path: failure, timeout: 10_000 }).catch(() => undefined);
      console.error(`The page when the capture failed: ${failure}`);
      throw error;
    }
    await page.close();
  }
  for (const file of readdirSync(outDir)) {
    if (file.endsWith('.png') && !written.has(file)) {
      rmSync(join(outDir, file));
      console.log(`removed ${file}`);
    }
  }
  console.log(`${written.size} pictures in ${outDir}`);
  stampCaptureDates();
} finally {
  await browser.close();
  stopServer(child);
}
