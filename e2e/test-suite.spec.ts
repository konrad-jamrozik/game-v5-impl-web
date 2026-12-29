/**
 * Browser tests of TSUITE, the Test suite screen. The browser of the tests offers no WebGL 2, so the Map view shows its
 * message, and the rest of the screen works.
 */
import { expect, test, type Page } from '@playwright/test';
import { TIME_UNIT } from '../src/engine/index.ts';
import { eventsOf, fightName, heldText, outcomeText } from '../src/web/tactics/suite-lines.ts';
import { SUITE_STEPS, TEST_SEEDS } from '../src/simulators/tactics/tactical-ai-tests.ts';
import { testFightAddress, testRunAddress } from '../src/simulators/tactics/test-address.ts';
import {
  openArena,
  playFight,
  resultOf,
  suiteTestOf,
  type TestFight,
} from '../src/simulators/tactics/test-fights.ts';
import { TEST_RUNS, testRunName } from '../src/simulators/tactics/test-run-files.ts';
import { testRunOf } from '../src/simulators/tactics/test-run.ts';
import { rulesVariantOf, type Variant } from '../src/simulators/variants/variant.ts';
import { keepRun } from '../scripts/kept-files.ts';
import { said, withFolder } from './commands.ts';
import { DESIGNER_WINDOW } from './windows.ts';

test.use({ viewport: DESIGNER_WINDOW });

const id = (page: Page, testId: string) => page.getByTestId(testId);

test('TSUITE, The same fight: an address opens the fight of the Test run, whatever Variant is tried, and the next one is played with it', async ({
  page,
}) => {
  // The Tactics simulator tries another value, which no fight that an address names may have.
  const threshold = 'value-tactical_strain_parameters.ducking_threshold';
  await page.goto('/?tactics-simulator');
  await id(page, 'tsim-tab-values').click();
  await id(page, 'tsim-values-of').selectOption('tactical_strain_parameters');
  await id(page, threshold).fill('9');
  await id(page, threshold).press('Enter');
  await expect(id(page, 'values-count')).toHaveText('1 value is changed.');

  const arena = await openArena();
  const fights: readonly TestFight[] = [
    // DETERM, Scope of the guarantee. A defect once found: `Math.sin` and the like end on another digit in the browser than
    // in Node, so this fight took another course on the screen than in the Test run.
    { id: 'both_sides', mode: 'simultaneous', seed: '6' },
    { id: 'two_rooms', mode: 'turnBased', seed: '7' },
  ];
  for (const fight of fights) {
    const { state, record } = playFight(arena, fight);
    const result = resultOf(fight, record);
    const events = eventsOf(suiteTestOf(fight.id), record);
    await page.goto(`/${testFightAddress(fight)}`);
    await expect(id(page, 'suite-watched-outcome')).toHaveText(outcomeText(result), { timeout: 60_000 });
    await expect(id(page, 'suite-watched-held')).toHaveText(heldText(result));
    await expect(id(page, 'suite-slider')).toHaveAttribute('max', String(state.time));
    await expect(id(page, 'variant-of-fight')).toBeVisible();
    await id(page, 'suite-tab-fight').click();
    const listed = id(page, 'suite-events').getByRole('button');
    await expect(listed).toHaveCount(events.length);
    await expect(listed).toContainText(
      events.map(({ round, text }) => new RegExp(`Round ${round}\\D.*${text.replace(/[()]/g, '\\$&')}`)),
    );
  }

  const next: TestFight = { id: 'two_rooms', mode: 'turnBased', seed: '8' };
  const variant = { name: '', values: { tactical_strain_parameters: { ducking_threshold: 9 } } };
  const { state, record } = playFight(await openArena(variant), next);
  await id(page, 'suite-next').click();
  await expect(id(page, 'suite-watched')).toHaveText(fightName(next));
  await expect(id(page, 'suite-watched-outcome')).toHaveText(outcomeText(resultOf(next, record)), {
    timeout: 60_000,
  });
  await expect(id(page, 'suite-slider')).toHaveAttribute('max', String(state.time));
  await expect(id(page, 'suite-variant')).toContainText('ducking-threshold-9');
  await expect(id(page, 'variant-of-fight')).toHaveCount(0);
});

test('TSUITE, Kept Test runs: a name opens the fight that went wrong in it, with its Variant, and tells where that goes otherwise now', async ({
  page,
  baseURL,
}) => {
  const mode = 'turnBased';
  const variant: Variant = {
    name: 'ducking-later',
    why: '',
    values: { tactical_strain_parameters: { ducking_threshold: 9 } },
  };
  const arena = await openArena(rulesVariantOf(variant));
  // Of the first Test tier, whose last test went wrong from its third seed on, in a way in which it does not go today.
  const { tests } = SUITE_STEPS[0]!;
  const wrong: TestFight = { id: tests.at(-1)!.id, mode, seed: TEST_SEEDS[2]! };
  const today = resultOf(wrong, playFight(arena, wrong).record);
  const results = tests.flatMap((each) =>
    TEST_SEEDS.map((seed, place) => {
      const isWrong = each.id === wrong.id && place >= 2;
      return {
        ...today,
        id: each.id,
        seed,
        held: each.expects.map(() => !isWrong),
        nonsense: [],
        atStops: {},
        ...(isWrong ? { outcome: null, rounds: 77 } : {}),
      };
    }),
  );
  const run = testRunOf(
    {
      id: '20261229-101500-e2e1',
      begun: '2026-12-29T18:15:00.000Z',
      gameBuild: 'an earlier one',
      by: 'Claude',
      mode,
      variant,
    },
    results,
  );
  const name = testRunName(run.head.id);
  await keepRun(process.env['GAME_V5_E2E_FOLDER'] ?? '', TEST_RUNS, run);
  const told = await said('ai-test', name);
  expect(told).toContain(`Not passed: ${tests.at(-1)!.name}`);
  expect(told).toContain(testRunAddress(name, wrong));

  await page.goto(`${withFolder(baseURL)}/${testRunAddress(name)}`);
  await expect(id(page, 'suite-watched')).toHaveText(fightName(wrong));
  await expect(id(page, 'suite-watched-outcome')).toHaveText(outcomeText(today), { timeout: 60_000 });
  await expect(id(page, 'suite-run-line')).toContainText(`Not passed: ${tests.at(-1)!.name}`);
  await expect(id(page, 'suite-kept-made')).toContainText('by Claude · Game build an earlier one');
  await expect(id(page, `suite-fight-${wrong.id}-${wrong.seed}`)).toHaveAttribute('data-mark', 'failed');
  await expect(id(page, 'suite-variant')).toContainText(variant.name);
  await id(page, 'suite-tab-fight').click();
  await expect(id(page, 'suite-otherwise')).toContainText(`In ${name}: Stopped after Combat round 77`);
  await expect(id(page, 'suite-variant')).toContainText(variant.name);

  // What is judged here instead is the game as it is.
  await id(page, 'suite-tab-tests').click();
  await id(page, 'suite-kept').selectOption({ label: 'Judged here' });
  await expect(id(page, 'suite-variant')).toHaveCount(0);
  await expect(id(page, 'suite-watched')).toHaveText(fightName(wrong));
  await expect(id(page, 'suite-standing')).toHaveText(/passed$/, { timeout: 60_000 });
  await id(page, 'suite-tab-fight').click();
  await expect(id(page, 'suite-otherwise')).toHaveCount(0);
  await expect(id(page, 'suite-variant')).toHaveCount(0);
});

test('TSUITE: the address opens a fight at a time, an event takes the replay to its moment, and another fight is played', async ({
  page,
}) => {
  const fight: TestFight = { id: 'two_rooms', mode: 'turnBased', seed: '7' };
  await page.goto(`/${testFightAddress(fight, 123)}`);
  await expect(id(page, 'suite-watched-held')).toBeVisible({ timeout: 60_000 });
  await expect(id(page, 'suite-slider')).toHaveValue('123');
  await expect(id(page, 'combat-play')).toHaveText(/^Play/);

  // Shortly before somebody falls.
  const { record } = playFight(await openArena(), fight);
  const events = eventsOf(suiteTestOf(fight.id), record);
  const place = events.findIndex(({ kind }) => kind === 'falls');
  await id(page, 'suite-tab-fight').click();
  await id(page, 'suite-events').getByRole('button').nth(place).click();
  await expect(id(page, 'suite-slider')).toHaveValue(String(events[place]!.time - 2 * TIME_UNIT));

  await id(page, 'suite-tab-tests').click();
  await id(page, 'suite-fight-two_rooms-8').click();
  await expect(id(page, 'suite-watched')).toHaveText(fightName({ ...fight, seed: '8' }));
  await expect(id(page, 'combat-play')).toHaveText(/^Pause/, { timeout: 60_000 });
  await expect(id(page, 'suite-slider')).not.toHaveValue('0');
  await page.keyboard.press('PageDown');
  await expect(id(page, 'suite-watched')).toHaveText(fightName({ ...fight, seed: '9' }));

  // On another seed than those of the Test run it is judged as well.
  await expect(id(page, 'suite-watched-held')).toBeVisible({ timeout: 60_000 });
  await id(page, 'combat-restart-new-seed').click();
  await expect(id(page, 'suite-watched')).not.toHaveText(fightName({ ...fight, seed: '9' }));
  await expect(id(page, 'suite-watched')).toHaveText(/^Two rooms · seed \d+$/);
  await expect(id(page, 'suite-watched-held')).toBeVisible({ timeout: 60_000 });
  await expect(id(page, 'combat-play')).toHaveText(/^Pause/);
});
