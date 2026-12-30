/**
 * ODDS, How the Odds model learns: finds the numbers of the Odds model and of the Aftermath model in the Tactical combats of an
 * Odds sample, tells how well they foretell what comes of a fight, and writes them.
 *
 * Usage: npm run odds:fit -- [name] [options]
 *
 * - `[name]`: the Odds sample, e.g. `o-k3f9`, by default the one that was begun last. Only the fights to learn from are
 *   read; those to test by are for `npm run odds:compare`.
 * - `--out <folder>`: where `odds_model.yaml` and `aftermath_model.yaml` are written, e.g.
 *   `../game-v5/content/odds-of-a-mission`. Without it nothing is written, and only what came of it is told.
 * - `--variant <name or file>`: finds the numbers for a Variant, with which the sample was fought; `variant-file.ts` says
 *   how one is named. It is that of the sample without the option.
 * - `--folder <folder>`: another folder; `folder-here.ts` says which it is without it.
 *
 * It has nothing fought, so it needs no approval. What it prints:
 *
 * - How far the odds, the Combat rating, and the Quick combats are off. The odds of each fight are those by numbers that
 *   were found without it, so that no fight foretells itself.
 * - Each number with the bounds of one standard error.
 * - What each Weapon, Armor, and Explosive does to a team by these numbers, as the Combat rating that a Standard Agent would
 *   need with it, beside the one that they have.
 * - What the fights left behind, beside what the Aftermath model draws.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { ratingOfArmor, ratingRulesOf } from '../src/engine/index.ts';
import { must } from '../src/kernel/index.ts';
import { isSold } from '../src/simulators/match-ups/moments.ts';
import { ODDS_SAMPLES, oddsSampleName } from '../src/simulators/odds-sample/odds-sample-files.ts';
import { rulesVariantOf } from '../src/simulators/variants/variant.ts';
import { several } from '../src/web/autopilot-runs/run-lines.ts';
import { groupDigits } from '../src/web/format.ts';
import { aftermathModelFrom, fightsWithEnds } from './aftermath-fitting.ts';
import { aftermathLines } from './aftermath-gaps.ts';
import { keptRunNamed } from './kept-files.ts';
import { oddsFightsOf } from './odds-fights.ts';
import { oddsLeftOut, oddsModelFrom, type OddsNumber } from './odds-fitting.ts';
import { foretoldOf, gapLines } from './odds-gaps.ts';
import { aftermathModelText, oddsModelText } from './odds-model-files.ts';
import { recordingsFolder } from './recordings-folder.ts';
import { columns, indented } from './text-columns.ts';
import { gdrsWith, variantNamed } from './variant-file.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { out: { type: 'string' }, variant: { type: 'string' }, folder: { type: 'string' } },
});

const folder = recordingsFolder(values.folder);
const sample = keptRunNamed(folder, ODDS_SAMPLES, positionals[0]);
const name = oddsSampleName(sample.head.id);
const variant = values.variant === undefined ? sample.head.variant : variantNamed(values.variant, folder);
const gdrs = gdrsWith(rulesVariantOf(variant));
const fights = oddsFightsOf(sample, gdrs, 'learn');
if (fights.length === 0) {
  throw new Error(`${name} has no Tactical combat to learn from yet.`);
}

const say = (...lines: readonly string[]): void => {
  console.log(lines.join('\n'));
};

say(`${name}: ${several(fights.length, 'Tactical combat')} to learn from`, '');
say(...gapLines(foretoldOf(fights, oddsLeftOut(fights, gdrs), gdrs), gdrs));

const { model, numbers } = oddsModelFrom(fights, gdrs);
const boundsText = ({ value, from, to }: OddsNumber): readonly string[] =>
  [value, from, to].map((each) => each.toPrecision(3));
say(
  'The numbers, each with the bounds of one standard error',
  ...indented(
    columns(
      numbers.map((number) => [number.name, ...boundsText(number)]),
      [1, 2, 3],
    ),
  ),
  '',
);

/* What the numbers mean for the Combat rating */

/** COMBAT, What a higher Combat rating is worth: the odds to win grow with this power of it. */
const RATING_SLOPE = 4;
/** The mean slope of the fights, by which the Odds strength of a team turns into odds. */
const slope =
  fights.reduce((sum, { of }) => sum + must(model.missionSites[of.site], of.site).slope, 0) / fights.length;
const numberOf = new Map(numbers.map((number) => [number.name, number]));
const { baseRating } = gdrs.combatRatingParameters;
/** The Combat rating that somebody would need who is so many times as strong as a Standard Agent, by some of the numbers. */
function follows(timesBy: (numberNamed: (what: string) => number) => number): string {
  const [rating, low, high] = (['value', 'from', 'to'] as const).map((bound) =>
    Math.round(baseRating * timesBy((what) => numberOf.get(what)?.[bound] ?? 1) ** (slope / RATING_SLOPE)),
  ) as [number, number, number];
  return low === high ? String(rating) : `${rating} (${low} to ${high})`;
}
const rules = ratingRulesOf(gdrs);
const priceText = (price: number | null): string => (price === null ? '–' : groupDigits(price));
say(
  'The Combat rating of a Standard Agent with each thing, and the one that follows from the fights',
  ...indented(
    columns(
      [
        ['', 'Price', 'Combat rating', 'The one that follows'],
        ...[...gdrs.weapons.values()]
          .filter(isSold)
          .map(({ id, name: called, price, combatRating }) => [
            called,
            priceText(price),
            String(Math.round(combatRating)),
            follows((of) => of(`weapons.${id}`)),
          ]),
        ...[...gdrs.armors.values()].map(({ name: called, price, armor }) => [
          called,
          priceText(price),
          String(Math.round(ratingOfArmor(armor, rules))),
          follows((of) => of('health') ** Math.log2((model.baseHealth + armor) / model.baseHealth)),
        ]),
        ...gdrs.explosives.filter(isSold).flatMap(({ id, name: called, price, combatRating }) =>
          [0, 1, 2].map((before) => [
            `${called}, ${['the first one', 'a second one', 'a third one'][before]}`,
            priceText(price),
            String(Math.round(combatRating)),
            // How many times as strong it makes a Standard Agent who has so many of them already.
            follows((of) => {
              const having = (count: number) =>
                count === 0
                  ? 1
                  : 1 + of(`explosives.${id}.first`) + (count - 1) * of(`explosives.${id}.further`);
              return having(before + 1) / having(before);
            }),
          ]),
        ),
      ],
      [1, 2],
    ),
  ),
);

/* What the fights left behind */

const ended = fightsWithEnds(sample, fights, model, gdrs);
const aftermathModel = aftermathModelFrom(ended, gdrs);
say('', ...aftermathLines(ended, aftermathModel, gdrs));

/* The files */

if (values.out !== undefined) {
  writeFileSync(join(values.out, 'odds_model.yaml'), oddsModelText(model, name, gdrs));
  writeFileSync(join(values.out, 'aftermath_model.yaml'), aftermathModelText(aftermathModel, name, gdrs));
  say(`Written to ${values.out}. Mirror it with \`npm run sync:spec\` once it is committed there.`);
}
