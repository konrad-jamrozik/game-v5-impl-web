/**
 * ODDS, How the Odds model learns: finds the numbers of the Odds model in the Tactical combats of an Odds sample, tells how
 * well they foretell who wins, and writes them.
 *
 * Usage: npm run odds:fit -- [name] [options]
 *
 * - `[name]`: the Odds sample, e.g. `o-k3f9`, by default the one that was begun last. Only the fights to learn from are
 *   read; those to test by are for `npm run odds:compare`.
 * - `--out <folder>`: where `odds_model.yaml` is written, e.g. `../game-v5/content/odds-of-a-mission`. Without it nothing is
 *   written, and only what came of it is told.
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
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { ratingOfArmor, ratingRulesOf } from '../src/engine/index.ts';
import type { OddsNumbers } from '../src/gdr/index.ts';
import { must } from '../src/kernel/index.ts';
import { ODDS_SAMPLES, oddsSampleName } from '../src/simulators/odds-sample/odds-sample-files.ts';
import { rulesVariantOf } from '../src/simulators/variants/variant.ts';
import { several } from '../src/web/autopilot-runs/run-lines.ts';
import { groupDigits } from '../src/web/format.ts';
import { keptRunNamed } from './kept-files.ts';
import { oddsFightsOf } from './odds-fights.ts';
import { oddsLeftOut, oddsModelFrom, type OddsNumber } from './odds-fitting.ts';
import { foretoldOf, gapLines } from './odds-gaps.ts';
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
const RATING_POWER = 4;
/** The mean slope of the fights, by which the Odds strength of a team turns into odds. */
const slope =
  fights.reduce((sum, { of }) => sum + must(model.missionSites[of.site], of.site).slope, 0) / fights.length;
const numberOf = new Map(numbers.map((number) => [number.name, number]));
const { baseRating } = gdrs.combatRatingParameters;
/** The Combat rating that a Standard Agent would need who is so many times as strong, a number counting `times` times. */
function follows(what: string, times = 1): string {
  const { value, from, to } = numberOf.get(what) ?? { value: 1, from: 1, to: 1 };
  const [rating, low, high] = [value, from, to].map((each) =>
    Math.round(baseRating * each ** ((times * slope) / RATING_POWER)),
  ) as [number, number, number];
  return low === high ? String(rating) : `${rating} (${low} to ${high})`;
}
const rules = ratingRulesOf(gdrs);
const priceText = (price: number | null): string => (price === null ? '–' : groupDigits(price));
const isSold = ({
  price,
  unlockedBy,
}: {
  price: number | null;
  unlockedBy: readonly string[] | null;
}): boolean => price !== null && unlockedBy?.length !== 0;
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
            follows(`weapons.${id}`),
          ]),
        ...[...gdrs.armors.values()].map(({ name: called, price, armor }) => [
          called,
          priceText(price),
          String(Math.round(ratingOfArmor(armor, rules))),
          follows('health', Math.log2((model.baseHealth + armor) / model.baseHealth)),
        ]),
        ...gdrs.explosives
          .filter(isSold)
          .flatMap(({ id, name: called, price, combatRating }) =>
            (['first', 'further'] as const).map((which) => [
              `${called}, ${which === 'first' ? 'the first one' : 'each further one'}`,
              priceText(price),
              String(Math.round(combatRating)),
              follows(`explosives.${id}.${which}`),
            ]),
          ),
      ],
      [1, 2],
    ),
  ),
);

/* The file */

/** The numbers as `content/odds-of-a-mission/odds_model.yaml` holds them. */
function modelText(model: OddsNumbers): string {
  // Whoever has nobody's Weapon in a Campaign needs no number for it; the knife is what is left without another one.
  const { fallbackWeapon } = gdrs.combatParameters;
  const weapons = [...gdrs.weapons.values()].filter(
    (weapon) => isSold(weapon) || weapon.id === fallbackWeapon,
  );
  const explosives = gdrs.explosives.filter(isSold);
  return [
    '# `npm run odds:fit` of the Implementation writes this whole file: it finds the numbers in the Tactical combats of an Odds',
    '# sample.',
    'id: odds_model',
    'type: OddsModel',
    `learned_from: ${name}`,
    `base_level: ${model.baseLevel}`,
    `base_health: ${model.baseHealth}`,
    `level: ${model.level} # how many times as strong one more level in every Attribute makes an Agent`,
    `health: ${model.health} # and twice as many points of Health and of armor together`,
    `exhaustion: ${model.exhaustion} # and each 10 points of exhaustion beyond the free ones`,
    `exhaustion_free_points: ${model.exhaustionFreePoints}`,
    'weapons:',
    ...weapons.map(({ id }) => `  ${id}: ${model.weapons[id]}`),
    'explosives:',
    ...explosives.map(({ id }) => {
      const { first, further } = must(model.explosives[id], id);
      return `  ${id}: { first: ${first}, further: ${further} }`;
    }),
    'mission_sites: # which Odds strength wins every second Mission there, and how steeply the odds rise with it',
    ...gdrs.missionSiteArchetypes.map(({ id }) => {
      const { even, slope: steep } = must(model.missionSites[id], id);
      return `  ${id}: { even: ${even}, slope: ${steep} }`;
    }),
    '',
  ].join('\n');
}
if (values.out !== undefined) {
  writeFileSync(join(values.out, 'odds_model.yaml'), modelText(model));
  say('', `Written to ${values.out}. Mirror it with \`npm run sync:spec\` once it is committed there.`);
}
