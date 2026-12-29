/**
 * VIS, Tables: each column is wide enough for the widest value of its quantity, its Digit grouping commas included,
 * e.g. "13.0" for a level or "1,234" for a Combat rating, so that a veteran Agent's row late in a long Campaign is never
 * cut short; each header holds its label with its sort arrow; and a table fits its view in the Reference window. Only a
 * browser lays a table out, so this is a browser test. It gives a Campaign of the showcase preset large values, walks
 * the views that show them, and looks at every table cell. For a widest value the Campaign does not reach, e.g. a Turn
 * of four digits or the longest Enemy label, it also lays out a copy of a row holding that value.
 */
import { expect, test, type Page } from '@playwright/test';
import { ATTRIBUTE_ABBREVIATIONS } from '../src/engine/index.ts';
import { autoResolveMission } from './missions-dialog.ts';
import { openView } from './open-view.ts';
import { REFERENCE_WINDOW } from './windows.ts';

test.use({ viewport: REFERENCE_WINDOW });

const id = (page: Page, testId: string) => page.getByTestId(testId);
const view = (page: Page, viewId: string) => id(page, `view-${viewId}`);

/**
 * Runs in the page: rewrites every Campaign save so that its Turn-start state holds large values: of the Serving Agents,
 * an exhaustion of 999 for one in three, and for another level 13 in every Attribute, with the Weapon and the Armor of
 * the longest names; 999 Enemies killed for every Agent; money of eight digits; and Storage counts of five. The saves
 * hold no Player action after the Turn start, so the state loads exactly so.
 */
async function enlargeValues(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const database: IDBDatabase = await new Promise((resolve, reject) => {
      const request = indexedDB.open('game-v5-impl-web', 1);
      request.onsuccess = () => {
        resolve(request.result);
      };
      request.onerror = () => {
        reject(request.error ?? new Error('IndexedDB cannot be opened'));
      };
    });
    const transaction = database.transaction('bodies', 'readwrite');
    const bodies = transaction.objectStore('bodies');
    const keys: IDBValidKey[] = await new Promise((resolve) => {
      const request = bodies.getAllKeys();
      request.onsuccess = () => {
        resolve(request.result);
      };
    });
    for (const key of keys) {
      const text: string = await new Promise((resolve) => {
        const request = bodies.get(key);
        request.onsuccess = () => {
          resolve(request.result as string);
        };
      });
      const body = JSON.parse(text) as {
        entries: unknown[];
        turnStart: {
          world: {
            current: {
              agency: { state: { money: number; storage: Record<string, number> } };
              agents: Record<string, { state: Record<string, unknown> }>;
            };
          };
        };
      };
      if (body.entries.length > 0) {
        throw new Error('the save holds Player actions after its Turn start');
      }
      const current = body.turnStart.world.current;
      current.agency.state.money = 12_345_678;
      for (const item of Object.keys(current.agency.state.storage)) {
        current.agency.state.storage[item] = 12_345;
      }
      let serving = 0;
      for (const agent of Object.values(current.agents)) {
        const state = agent.state;
        state['enemiesKilled'] = 999;
        // AGENT, Service record: a Terminated Agent has no Current assignment.
        if (state['assignment'] !== null) {
          if (serving % 3 === 0) {
            state['exactExhaustionHundredths'] = 99_900;
          } else if (serving % 3 === 1) {
            // ATTR, Attribute points: level 13 takes 200 × (1.5^13 − 1) of them.
            const points = state['attributePoints'] as Record<string, number>;
            state['attributePoints'] = Object.fromEntries(
              Object.keys(points).map((attribute) => [attribute, 38_800]),
            );
            state['weapon'] = 'augmented_laser_rifle';
            state['armor'] = 'reinforced_ballistic_vest';
          }
          serving += 1;
        }
      }
      bodies.put(JSON.stringify(body), key);
    }
    await new Promise((resolve) => {
      transaction.oncomplete = resolve;
    });
  });
}

/** What a table may cut short, and the widest values to lay out in it, by its name. */
interface TableRules {
  /** The headers of the columns in which VIS, Tables lets a value be cut short, e.g. a long Agent name. */
  readonly cuts?: readonly string[];
  /** The widest value of a column, by its header, or by "#" and its index for a table without headers. */
  readonly widest?: Readonly<Record<string, string>>;
  /**
   * The columns whose widest value is followed by the widest Rank insignia, by header, with that insignia's width in
   * px; the value replaces the text of the cell's button and the insignia stands after it, 6 px away.
   */
  readonly widestInsignia?: Readonly<Record<string, number>>;
}

/**
 * Runs in the page: what breaks VIS, Tables in the tables shown, one line each; empty when nothing does.
 * - A table wider than the box that holds it.
 * - A cell cut short: its content is wider than its box, or than the box of an element in it that clips, or its text
 *   ends in "…", except in the column of free text.
 * - A widest value that a copy of the table's first full body row, holding it, cuts short. The copy is laid out after
 *   the rows and removed at once.
 * A table is named by its test ID or else by the nearest test ID around it; a name in `rules` ending in "*" names every
 * table whose name starts with what precedes it.
 */
function tableProblems(rules: Record<string, TableRules>): { problems: string[]; seen: string[] } {
  const problems: string[] = [];
  const seen: string[] = [];
  const clips = (element: Element): boolean => {
    const style = getComputedStyle(element);
    return style.overflowX !== 'visible' || style.textOverflow === 'ellipsis';
  };
  const isCut = (cell: Element): boolean =>
    [cell, ...cell.querySelectorAll('*')].some(
      (element) =>
        element.getBoundingClientRect().width > 0 &&
        clips(element) &&
        element.scrollWidth > element.clientWidth,
    );
  for (const table of document.querySelectorAll('table')) {
    const box = table.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) {
      continue;
    }
    const name =
      table.getAttribute('data-testid') ??
      table.closest('[data-testid]')?.getAttribute('data-testid') ??
      table.className;
    const ruleName = Object.keys(rules).find(
      (key) => key === name || (key.endsWith('*') && name.startsWith(key.slice(0, -1))),
    );
    const rule = ruleName === undefined ? {} : (rules[ruleName] ?? {});
    if (ruleName !== undefined) {
      seen.push(ruleName);
    }
    let holder = table.parentElement;
    while (holder !== null && holder !== document.body && !clips(holder)) {
      holder = holder.parentElement;
    }
    if (holder !== null && box.width > holder.clientWidth + 0.5) {
      problems.push(`${name} is ${Math.round(box.width)} px wide in a box of ${holder.clientWidth} px`);
    }
    // The headers of the columns stand in the last row of headers, under the names of groups of columns.
    const heads = [...table.querySelectorAll('thead tr')].filter((row) => row.querySelector('th') !== null);
    const headers = [...(heads.at(-1)?.children ?? [])].map((th) =>
      (th.textContent ?? '').replace(/[▲▼]/g, '').trim(),
    );
    const columnName = (column: number) => headers[column] ?? `#${column}`;
    for (const row of table.querySelectorAll('tr')) {
      let column = 0;
      for (const cell of row.children) {
        const header = columnName(column);
        column += (cell as HTMLTableCellElement).colSpan;
        if ((cell as HTMLTableCellElement).colSpan > 1 || rule.cuts?.includes(header) === true) {
          continue;
        }
        const text = (cell.textContent ?? '').trim();
        if (isCut(cell) || text.endsWith('…')) {
          problems.push(
            `${name}, ${header}: "${text}" is cut short, ${cell.scrollWidth} px in ${cell.clientWidth} px`,
          );
        }
      }
    }
    const widest = rule.widest ?? {};
    const full = [...table.querySelectorAll('tbody tr')].find((row) =>
      [...row.children].every((cell) => (cell as HTMLTableCellElement).colSpan === 1),
    );
    if (Object.keys(widest).length > 0 && full !== undefined) {
      const copy = full.cloneNode(true) as HTMLTableRowElement;
      full.parentElement?.appendChild(copy);
      [...copy.children].forEach((cell, column) => {
        const value = widest[columnName(column)];
        const insignia = rule.widestInsignia?.[columnName(column)];
        const button = cell.querySelector('button');
        if (value !== undefined && insignia !== undefined && button !== null) {
          button.textContent = value;
          cell.querySelectorAll('.deploy-rank').forEach((mark) => {
            mark.remove();
          });
          const mark = document.createElement('span');
          mark.className = 'deploy-rank';
          const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          svg.setAttribute('class', 'rank-insignia');
          svg.setAttribute('width', String(insignia));
          svg.setAttribute('height', '14');
          mark.appendChild(svg);
          cell.appendChild(mark);
          if (isCut(cell)) {
            problems.push(
              `${name}, ${columnName(column)}: the widest value "${value}" and its insignia need ${cell.scrollWidth} px of ${cell.clientWidth} px`,
            );
          }
        } else if (value !== undefined) {
          cell.textContent = value;
          if (isCut(cell)) {
            problems.push(`${name}, ${columnName(column)}: the widest value "${value}" is cut short`);
          }
        }
      });
      copy.remove();
    }
  }
  return { problems, seen };
}

/** Four digits with their comma, the widest Combat rating, Damage dealt, and Turn. */
const FOUR = '1,234';
/** The widest level: two digits and a decimal. */
const LEVEL = '13.0';
/** The columns of the twelve Attributes in the tables of Agents, each headed by the abbreviation of its Attribute. */
const LEVELS = Object.fromEntries(Object.values(ATTRIBUTE_ABBREVIATIONS).map((name) => [name, LEVEL]));

/**
 * VIS, Tables: the columns of each table that may cut a value short, and its widest values. A Combat rating, a Damage
 * dealt or taken, and a Turn take four digits; an exhaustion, a Health, an armor, and a count of Missions or Enemies killed
 * three; an Enemy the longest Enemy label with a two-digit number. Money takes eight digits and a change of money six; a
 * Storage count five, and a price four, as the dearest Item's does. AVIEW, Tables of Agents: an Agent name shows 25 of its
 * characters.
 */
const RULES: Record<string, TableRules> = {
  'agents-grid': {
    cuts: ['Agent'],
    widest: {
      Missions: '123',
      Level: LEVEL,
      CR: FOUR,
      Health: '123/123',
      'Exh.': '123',
      ...LEVELS,
      Assignment: 'Recovery · 123 T left ▾',
    },
  },
  'memorial-grid': {
    cuts: ['Agent', 'Mission site'],
    widest: {
      Level: LEVEL,
      Ended: `T${FOUR}`,
      Cause: 'Killed by high-commander-12',
      Missions: '123',
      Turns: FOUR,
      Kills: '123',
    },
  },
  'participation-grid': { widest: { Turn: `Turn ${FOUR}` } },
  'storage-table': {
    widest: {
      Item: 'Reinforced ballistic vest',
      Owned: '12,345',
      'Equip.': '123',
      'Avail.': '12,345',
      Price: FOUR,
      Value: FOUR,
    },
  },
  // The Equip table and the Deploy table.
  'equip-grid': {
    cuts: ['Agent'],
    widest: {
      'Miss.': '123',
      CR: FOUR,
      Health: '123/123',
      'Exh.': '123',
      ...LEVELS,
      'Load, kg': '12.3/123',
      Explosives: '1F 1I 1R 1C ▾',
      Assignment: 'Recovery · 123 T left ▾',
    },
  },
  'current-team': { widest: { Level: LEVEL } },
  'agents-to-add': { widest: { Level: LEVEL, 'Exh.': '123' } },
  'concluded-agents': { widest: { Level: LEVEL, Health: '123 → 123', Condition: 'Incapacitated' } },
  'concluded-enemies': {
    widest: { Enemy: 'high-commander-12', Level: LEVEL, Health: '123 → 123', Condition: 'Incapacitated' },
  },
  'history-table': {
    cuts: ['Events'],
    widest: {
      Turn: FOUR,
      Money: '12,345,678',
      Spent: '−123,456',
      Income: '+123,456',
      Upkeep: '−123,456',
      Panic: '100.00%',
    },
  },
  // TRVIEW, Tactical combat report: a Combatant is an Agent name of 30 characters or an Enemy label.
  combatants: {
    cuts: ['New levels'],
    widest: {
      Combatant: 'W'.repeat(30),
      Level: LEVEL,
      Health: '123 → 123/123',
      Armor: '123 → 123',
      'Exh.': '123 → 123',
      Dealt: FOUR,
      Taken: FOUR,
      Condition: 'Incapacitated',
    },
  },
  'campaign-*': { widest: { '#0': 'Furthest progress Autosave', '#1': `T${FOUR} A123` } },
};

/** The tables of RULES that a look has found, so that the test can tell that it looked at each. */
const looked = new Set<string>();

/**
 * Looks at the tables shown, once their fonts are loaded, and fails with every problem; the test goes on to the
 * other screens, so that one run names every problem.
 */
async function expectWhole(page: Page, screen: string): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  const { problems, seen } = await page.evaluate(tableProblems, RULES);
  for (const name of seen) {
    looked.add(name);
  }
  expect.soft(problems, `the tables of ${screen}`).toEqual([]);
}

/** VIS, Tables: sorts the table by each of its column headers in turn and looks at it each time, its arrow shown. */
async function sortByEach(page: Page, headerPrefix: string, screen: string): Promise<void> {
  for (const header of await page.locator(`[data-testid^="${headerPrefix}"]`).all()) {
    await header.click();
    await expectWhole(page, `${screen} sorted by ${(await header.getAttribute('data-testid')) ?? ''}`);
  }
}

test('no table cuts the widest values short, and every table fits its view', async ({ page }) => {
  await page.goto('/');
  await id(page, 'advanced-options').click();
  await id(page, 'preset-select').selectOption('showcase');
  await id(page, 'seed-input').fill('table-widths');
  await id(page, 'new-campaign').click();
  await expect(id(page, 'turn')).toBeVisible({ timeout: 60_000 });
  await id(page, 'special-event-continue').click();
  // TUTOR, Tutorial intro: it follows the welcome while Tutorials on is true.
  await expect(id(page, 'special-event')).toHaveAttribute('data-trigger', 'tutorial_intro');
  await id(page, 'special-event-continue').click();
  await expect
    .poll(() => page.evaluate(async () => (await indexedDB.databases()).length), { timeout: 10_000 })
    .toBeGreaterThan(0);
  await enlargeValues(page);
  // MENU: opening the game resumes the Campaign played last, here from its enlarged save.
  await page.goto('/');
  await expect(id(page, 'turn')).toBeVisible({ timeout: 60_000 });
  await expect(id(page, 'money')).toHaveText('12,345,678');

  await openView(page, 'agents');
  await expectWhole(page, 'the Agents View');
  await sortByEach(page, 'agents-sort-', 'the Agents View');
  await id(page, 'open-memorial').click();
  await expectWhole(page, 'the Memorial');
  await sortByEach(page, 'memorial-sort-', 'the Memorial');
  await page.keyboard.press('Escape');
  // The details of an Agent with a Participation history, for its table.
  // GUI, Agent shown by name: the buttons show Agent names, so the Agents are told apart by their test IDs.
  const agents = await id(page, 'agents-grid')
    .locator('[data-testid^="agent-details-"]')
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('data-testid') ?? ''));
  for (const agent of agents) {
    await id(page, agent).click();
    if ((await id(page, 'participation-grid').count()) > 0) {
      break;
    }
    await page.keyboard.press('Escape');
  }
  await expect(id(page, 'participation-grid')).toBeVisible();
  await expectWhole(page, 'the Agent details');

  await openView(page, 'storage');
  await expectWhole(page, 'the Storage View');
  await openView(page, 'agents');
  await id(page, 'open-equip').click();
  await expect(id(page, 'equip-view')).toBeVisible();
  await expectWhole(page, 'the Equip table');
  await sortByEach(page, 'equip-sort-', 'the Equip table');

  await openView(page, 'leads');
  await expectWhole(page, 'the Leads View');
  await sortByEach(page, 'team-sort-', 'the Leads View');
  await openView(page, 'missions');
  await expectWhole(page, 'the Missions View');
  await id(page, 'missions-concluded').click();
  // The latest Mission site may have expired without a Mission; the tables of Combatants need one that had one.
  for (const site of await view(page, 'missions').locator('.pane-list [data-testid^="site-"]').all()) {
    await site.click();
    if ((await id(page, 'concluded-enemies').count()) > 0) {
      break;
    }
  }
  await expectWhole(page, 'the Missions View with a Concluded Mission site');
  await id(page, 'missions-concluded').click();
  await openView(page, 'history');
  await expectWhole(page, 'the History View');

  // One Turn played with Agents of level 13, whom the Deploy table lists first, for a Tactical combat report of them.
  await openView(page, 'missions');
  // MVIEW, Deployment: the Deploy button opens the Deploy table, where the team is picked and deployed.
  await page.locator('[data-testid^="deploy-mission-site-"]').click();
  const team: string[] = [];
  for (const box of await page.locator('[data-testid^="deploy-pick-"]').all()) {
    if (await box.isEnabled()) {
      team.push(((await box.getAttribute('data-testid')) ?? '').slice('deploy-pick-'.length));
    }
  }
  expect(team.length, 'Agents that can be deployed to the Active Mission site').toBeGreaterThan(0);
  for (const agent of team.slice(0, 4)) {
    await id(page, `deploy-pick-${agent}`).check();
  }
  await expectWhole(page, 'the Deploy table with a team picked');
  await sortByEach(page, 'equip-sort-', 'the Deploy table');
  // GUI, Warning before a deployment: the scenario confirms the deployment of a tired Agent.
  // VIS, Dialogs: React renders the confirmation within the click, so it is shown, or not, once the click returns.
  await id(page, 'team-deploy').click();
  if (await id(page, 'confirm').isVisible()) {
    await id(page, 'confirm-ok').click();
  }
  await id(page, 'advance-turn').click();
  await autoResolveMission(page);
  await id(page, 'missions-continue').click();
  await expect(id(page, 'turn-summary')).toBeVisible();
  await expectWhole(page, 'the Turn summary');
  await id(page, 'turn-summary-report').click();
  await expectWhole(page, 'the Turn Report View');
  await view(page, 'report').locator('[data-testid^="combat-mission-"]').first().click();
  await expect(id(page, 'combatants')).toBeVisible();
  await expectWhole(page, 'the Tactical combat report');
  await openView(page, 'history');
  await expectWhole(page, 'the History View after a Turn');

  await id(page, 'to-menu').click();
  await expect(id(page, 'saves-table')).toBeVisible();
  // MENU, New Campaign: the GUI names the first Campaign of the day by the date of its creation alone.
  await expect(id(page, 'campaign-name').first()).toHaveText(/^Campaign \d{4}-\d{2}-\d{2}$/);
  await expectWhole(page, 'the Main menu');
  expect([...looked].sort(), 'the tables looked at').toEqual(Object.keys(RULES).sort());
});
