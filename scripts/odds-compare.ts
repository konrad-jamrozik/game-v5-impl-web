/**
 * ODDS, How exact the odds are: judges the Odds model of the game by the Tactical combats of an Odds sample, beside the Combat
 * rating and the Quick combats, and the Aftermath model by what they left behind. Of the sample from which both learned, only
 * the fights to test by are read.
 *
 * Usage: npm run odds:compare -- [name] [options]
 *
 * - `[name]`: the Odds sample, e.g. `o-k3f9`, by default the one that was begun last.
 * - `--variant <name or file>`: judges the numbers of a Variant; `variant-file.ts` says how one is named. It is that of the
 *   sample without the option.
 * - `--folder <folder>`: another folder; `folder-here.ts` says which it is without it.
 *
 * It needs no approval, since it has nothing fought but for a few fights of the sample, when the rules or the values of the
 * game have changed since: they are fought again to find out whether they still end alike. Where they do not, the sample tells
 * of a game that is no more, and the Odds model has to learn anew. A star marks a number that is off by more than chance
 * explains.
 */
import { parseArgs } from 'node:util';
import { ODDS_SAMPLES, oddsSampleName } from '../src/simulators/odds-sample/odds-sample-files.ts';
import { rulesVariantOf } from '../src/simulators/variants/variant.ts';
import { several } from '../src/web/autopilot-runs/run-lines.ts';
import { groupDigits } from '../src/web/format.ts';
import { fightsWithEnds } from './aftermath-fitting.ts';
import { aftermathLines } from './aftermath-gaps.ts';
import { isSampleFoughtAlike } from './fought-alike.ts';
import { keptRunNamed } from './kept-files.ts';
import { fightsThatCount, oddsFightsOf, partToTestBy } from './odds-fights.ts';
import { foretoldOf, gapLines, oddsByModel } from './odds-gaps.ts';
import { recordingsFolder } from './recordings-folder.ts';
import { indented } from './text-columns.ts';
import { gdrsWith, variantNamed } from './variant-file.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    variant: { type: 'string' },
    folder: { type: 'string' },
  },
});

const folder = recordingsFolder(values.folder);
const sample = keptRunNamed(folder, ODDS_SAMPLES, positionals[0]);
const { head } = sample;
const name = oddsSampleName(head.id);
const variant = values.variant === undefined ? head.variant : variantNamed(values.variant, folder);
const gdrs = gdrsWith(rulesVariantOf(variant));
const part = partToTestBy(sample, gdrs);
const all = oddsFightsOf(sample, gdrs, part);
const fights = oddsFightsOf({ fights: fightsThatCount(sample, variant ?? null, gdrs) }, gdrs, part);
if (fights.length === 0) {
  throw new Error(`${name} has no Tactical combat that tells of the game with these values.`);
}
const isFoughtAlike = await isSampleFoughtAlike(sample);
console.log(
  [
    `${name}: ${head.why}. ${several(fights.length, 'Tactical combat')}${part === undefined ? '' : ' to test by'}`,
    ...indented([
      `Fought by the Game build ${head.gameBuild}`,
      isFoughtAlike
        ? 'This Game build still fights them alike, so they count'
        : 'This Game build fights them otherwise, so they tell of a game that is no more, and the Odds model has to learn anew',
      ...(fights.length === all.length
        ? []
        : [
            `Left out, since with these values they would go otherwise: ${groupDigits(all.length - fights.length)}`,
          ]),
    ]),
    '',
    ...gapLines(foretoldOf(fights, oddsByModel(fights, gdrs.oddsModel), gdrs), gdrs),
    ...aftermathLines(fightsWithEnds(sample, fights, gdrs.oddsModel, gdrs), gdrs.aftermathModel, gdrs),
  ].join('\n'),
);
