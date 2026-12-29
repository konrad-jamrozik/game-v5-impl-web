/**
 * VALUES, How well the winner is foretold: lays how often the teams of a Match-up run should have won, by their Combat
 * ratings and by the Odds of a Mission, beside how often they won their Tactical combats, and tells which Combat rating each
 * Weapon would need for that. It tells the same as the Values screen of the game does.
 *
 * Usage: npm run rating:compare -- [name] [options]
 *
 * - `[name]`: the Match-up run, e.g. `m-k3f9`, by default the one that was begun last.
 * - `--variant <name or file>`: judges the Combat ratings of a Variant, e.g. of another formula, by the same Combats;
 *   `variant-file.ts` says how one is named. Without it they are those with which the run was fought.
 * - `--folder <folder>`: another folder; `folder-here.ts` says which it is without it.
 *
 * It has nothing fought, so it needs no approval, but for a few Tactical combats of a run of another Game build: they are
 * fought again to find out whether the present one still fights them alike.
 */
import './name-build.ts';
import { parseArgs } from 'node:util';
import { fightTacticalCombat } from '../src/engine/index.ts';
import { comparisonOf, goneOf, teamsCompared } from '../src/simulators/match-ups/comparing.ts';
import { matchUpRunName } from '../src/simulators/match-ups/match-up-files.ts';
import { combatsToFightAgain, countingWith, endedAlike } from '../src/simulators/match-ups/still-counts.ts';
import { rulesVariantOf, variantLines } from '../src/simulators/variants/variant.ts';
import {
  comparisonFacts,
  goneLines,
  placeTables,
  runFacts,
  shareTable,
  thingTable,
  type MatchUpFact,
  type MatchUpTable,
} from '../src/web/match-ups/lines.ts';
import { answered } from '../src/web/tactics/test-fights.ts';
import { buildHere } from './build-here.ts';
import { matchUpRunNamed } from './match-up-files.ts';
import { recordingsFolder } from './recordings-folder.ts';
import { columns, indented } from './text-columns.ts';
import { gdrsWith, variantNamed } from './variant-file.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { variant: { type: 'string' }, folder: { type: 'string' } },
});

const folder = recordingsFolder(values.folder);
const run = matchUpRunNamed(folder, positionals[0]);
const { head } = run;
const name = matchUpRunName(head.id);
const tried = values.variant === undefined ? head.variant : variantNamed(values.variant, folder);
const gdrs = gdrsWith(rulesVariantOf(tried));

const say = (...lines: readonly string[]): void => {
  console.log(lines.join('\n'));
};

/** Whether this Game build fights the Combats of the run as the one did that fought it. */
function isFoughtAlike(): boolean {
  const here = buildHere();
  if (head.gameBuild === here.name && !here.changed) {
    return true;
  }
  const again = combatsToFightAgain(run);
  return (
    again !== null &&
    again.every(({ setupSeed, was }) => endedAlike(answered(fightTacticalCombat(setupSeed)), was))
  );
}

const facts = (lines: readonly MatchUpFact[]): readonly string[] =>
  lines.flatMap(({ question, answer, note }) => [
    `${question}: ${answer}`,
    ...indented(note?.split('\n') ?? []),
  ]);

say(
  `${name}: ${head.why}`,
  ...indented([
    ...facts(runFacts(run)),
    ...(tried === undefined || tried === head.variant
      ? []
      : [`Judged with the Variant ${tried.name}`, ...indented(variantLines(tried))]),
  ]),
  '',
);

const table = ({ title, help, heads, rows }: MatchUpTable): readonly string[] => [
  help === undefined ? title : `${title} (${help.charAt(0).toLowerCase()}${help.slice(1)})`,
  ...indented(
    columns(
      [
        heads.map((each) => each.name),
        ...rows.map((row) => row.map(({ text, isOff }) => `${text}${isOff === true ? '*' : ' '}`)),
      ],
      heads.map((_, at) => at).slice(1),
    ),
  ),
  '',
];

if (!isFoughtAlike()) {
  say('This Game build fights otherwise, so these Combats no longer count.');
} else {
  const teams = teamsCompared(run, gdrs, countingWith(run, tried ?? null, gdrs));
  const comparison = comparisonOf(teams, gdrs);
  const gone = goneLines(goneOf(teams));
  if (gone.length > 0) {
    say(...gone, '');
  }
  if (comparison === null) {
    say('There is no Tactical combat to tell of.');
  } else {
    say(
      'A star marks a number that is off by more than chance explains.',
      '',
      ...table(shareTable(comparison)),
      ...facts(comparisonFacts(comparison, gdrs)),
      '',
      ...comparison.things.flatMap((things) => table(thingTable(things, gdrs))),
      ...placeTables(comparison).flatMap(table),
    );
  }
}
