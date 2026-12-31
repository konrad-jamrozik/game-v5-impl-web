/**
 * BPASS, Balance targets: lays each Balance target beside what was measured last with the same values; see
 * `target-lines.ts`. So one table tells how far the game is from being balanced, and at which Balance tier the work begins.
 * It also says when the Odds model has to learn anew, since the fights from which it learned would go otherwise now.
 *
 * Usage: npm run balance:targets -- [options]
 *
 * - `--play limits,3,4`: plays these before it tells of them, the quickest first:
 *   - `limits`: the Limit cases, as `npm run balance:limits` plays them.
 *   - `1`: Match-ups in which the Weapons, the Armors, and the Explosives change. What still counts of the Match-up run that
 *     was begun last is taken over, unless `--seed` names another seed than it has.
 *   - `2`: an Odds sample of 300 teams. It tells how far the Combat rating and the odds are off, and `npm run odds:fit` finds
 *     the numbers of the Odds model in a larger one.
 *   - `3`: 12 Campaigns with Tactical combats, 100 Turns of each.
 *   - `4`: an Expectations run, i.e. 200 Campaigns with Modeled odds, each of at most 400 Turns.
 * - `--variant <name or file>`: with a Variant in place of the game; `variant-file.ts` says how one is named.
 * - `--seed <seed>`: that of whatever is played, so that two Variants meet the same luck.
 * - `--minutes 120`: how long all of it is played at most.
 * - `--fights 4`: how many Tactical combats each team of the Match-ups fights.
 * - `--by <name>` and `--folder <folder>`: as for `npm run autopilot:run`.
 *
 * Without `--play` it plays nothing, so it needs no approval, but for a few Tactical combats of a Match-up run or an Odds
 * sample since which the rules or the values of the game have changed: they are fought again to find out whether they still end
 * alike. With `--play` it is a Balancing run, which nobody starts before the Game designer has approved the Balancing request
 * for it. A whole Balance pass goes by `npm run balance:pass`, which keeps to what was approved.
 */
import './name-build.ts';
import { parseArgs } from 'node:util';
import { countOption } from './count-option.ts';
import { myTurn } from './one-at-a-time.ts';
import { recordingsFolder } from './recordings-folder.ts';
import { basesOfTargets, basisLines } from './target-basis.ts';
import { limitCheckLines, targetTable, targetsTold, type TargetLine } from './target-lines.ts';
import { TIERS, targetOf, tiersGiven, verdictOf, type Tier } from './targets.ts';
import { indented } from './text-columns.ts';
import { QUICKEST_FIRST, ended, playOf } from './tier-plays.ts';
import { variantWithoutCheat } from './variant-file.ts';

const { values } = parseArgs({
  options: {
    play: { type: 'string', default: '' },
    variant: { type: 'string' },
    seed: { type: 'string' },
    minutes: { type: 'string', default: '120' },
    fights: { type: 'string', default: '4' },
    by: { type: 'string' },
    folder: { type: 'string' },
  },
});

const wanted = new Set(values.play === '' ? [] : tiersGiven('play', values.play));
const minutes = countOption('minutes', values.minutes);
const fights = countOption('fights', values.fights);
const folder = recordingsFolder(values.folder);
const tried = values.variant === undefined ? undefined : variantWithoutCheat(values.variant, folder);

const say = (...lines: readonly string[]): void => {
  console.log(lines.join('\n'));
};

if (wanted.size > 0) {
  // The commands that it starts play in the same turn.
  await myTurn();
  const until = Date.now() + minutes * 60_000;
  for (const tier of QUICKEST_FIRST.filter((each) => wanted.has(each))) {
    const left = Math.floor((until - Date.now()) / 60_000);
    if (left < 1) {
      say(`The time was up before ${TIERS[tier]} could be played.`, '');
      continue;
    }
    const { command, options } = await playOf(tier, {
      folder,
      tried,
      seed: values.seed,
      variantOption: values.variant,
      fights,
    });
    const code = await ended(command, [
      ...options,
      ...['--minutes', String(left)],
      ...(values.by === undefined ? [] : ['--by', values.by]),
    ]);
    say('');
    if (code !== 0) {
      say(`${TIERS[tier]} could not be played as it should have been; see above.`, '');
      process.exitCode = 1;
    }
  }
}

const told = await targetsTold({ folder, tried });
const { lines, notes, outOfLine } = told;
say(
  `The Balance targets with ${tried === undefined ? 'the values of the game' : `the Variant ${tried.name}`}, and what was measured last`,
  ...indented(targetTable(lines)),
  '',
  ...indented(basisLines(basesOfTargets(lines, { variant: tried }))),
  '',
  'In brackets: between which values the true one lies in 95 of 100 cases. Open: too little was played to tell.',
  ...notes,
  '',
);
if (outOfLine.length > 0) {
  say(...outOfLine, '');
}
const checks = limitCheckLines(folder, told);
if (checks.length > 0) {
  say(...checks, '');
}

const tiersWith = (is: (line: TargetLine) => boolean): readonly Tier[] => [
  ...new Set(lines.filter(is).map(({ id }) => targetOf(id).tier)),
];
const [first] = tiersWith(
  ({ id, measured }) => measured !== null && verdictOf(targetOf(id).target, measured) === 'missed',
);
const unknown = tiersWith(({ measured }) => measured === null);
say(
  ...(first === undefined ? [] : [`The first that misses a Balance target: ${TIERS[first]}`]),
  ...(unknown.length === 0
    ? []
    : [
        `Not all measured: ${unknown.map((tier) => TIERS[tier]).join(', ')}. Once the Game designer has approved it, --play ${unknown.join(',')} plays them.`,
      ]),
  'More of a launch: npm run autopilot:read -- <name>. More of a Match-up run: npm run rating:compare -- <name>. More of an Odds sample: npm run odds:compare -- <name>',
);
