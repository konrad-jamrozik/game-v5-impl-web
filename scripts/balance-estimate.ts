/**
 * ESTIM: how a Campaign goes on average, by the Campaign estimator, as the Campaign tab of the Values screen shows it: at
 * some Turns, how many Agents the Agency has, how good they are, what they carry, and for which Missions that is enough,
 * and then by which Turn each kind of Initiative Mission is Won.
 *
 * Usage: npm run balance:estimate -- [options]
 *
 * - `--won 90`: how many of a hundred Missions the Player wins, of those on which they go. What is in brackets is for one
 *   who wins 10 more, and for one who wins 10 fewer. Several shares, e.g. `--won 70,80,90`, give a table for each.
 * - `--assume team=40,margin=100`: whatever else is assumed in place of the usual; `--assume` with a name that does not
 *   exist lists them.
 * - `--turns 400`: for how many Turns, unless the Campaign ends before.
 * - `--variant <name or file>`: with a Variant, and then the game as it is; `variant-file.ts` says how one is named.
 * - `--folder <folder>`: that of the Variants, as for `npm run autopilot:run`.
 *
 * It is worked out in no time and plays nothing.
 */
import { parseArgs } from 'node:util';
import type { GdrCatalog } from '../src/engine/index.ts';
import {
  USUAL_CAMPAIGN,
  campaignEstimates,
  type CampaignAssumptions,
} from '../src/simulators/values/campaign-estimate.ts';
import { rulesVariantOf } from '../src/simulators/variants/variant.ts';
import { groupDigits } from '../src/web/format.ts';
import { ASSUMED, campaignAnswers, campaignColumns, turnsTold } from '../src/web/values/campaign-lines.ts';
import { countOption } from './count-option.ts';
import { columns, indented } from './text-columns.ts';
import { gdrsWith, variantNamed } from './variant-file.ts';

const { values } = parseArgs({
  options: {
    won: { type: 'string', default: String(USUAL_CAMPAIGN.won) },
    assume: { type: 'string', default: '' },
    turns: { type: 'string', default: '400' },
    variant: { type: 'string' },
    folder: { type: 'string' },
  },
});

/** What `--assume` gives in place of the usual. */
const assumed = values.assume
  .split(',')
  .filter((each) => each.trim() !== '')
  .reduce<CampaignAssumptions>((all, each) => {
    const [name = '', given = ''] = each.split('=').map((part) => part.trim());
    const known = ASSUMED.find(({ key }) => key === name);
    if (known === undefined) {
      const names = ASSUMED.map(({ key, name: said }) => `  ${key}: ${said}, usually ${USUAL_CAMPAIGN[key]}`);
      throw new Error(`Nothing named ${name} is assumed. There are:\n${names.join('\n')}`);
    }
    return {
      ...all,
      [known.key]: countOption(`assume ${name}`, given, known.key === 'initiativeEvery' ? 1 : 0),
    };
  }, USUAL_CAMPAIGN);
const shares = values.won.split(',').map((each) => countOption('won', each.trim(), 0));
const turns = countOption('turns', values.turns);

function tell(name: string, gdrs: GdrCatalog): void {
  for (const won of shares) {
    const estimates = campaignEstimates(gdrs, { ...assumed, won }, turns);
    const told = campaignColumns(gdrs);
    const rows = turnsTold(estimates.usual).map((each) => [
      groupDigits(each.turn),
      ...told.map(({ of }) => of(each)),
    ]);
    const numbers = told.flatMap(({ isText = false }, at) => (isText ? [] : [at + 1]));
    const lines = [
      `${name}, a Player who wins ${won}% of the Missions on which they go:`,
      ...indented(columns([['Turn', ...told.map(({ head }) => head)], ...rows], [0, ...numbers])),
      '',
      ...indented(
        columns(campaignAnswers(estimates, gdrs).map(({ question, answer }) => [`${question}:`, answer])),
      ),
      '',
    ];
    console.log(lines.join('\n'));
  }
}

const variant = values.variant === undefined ? undefined : variantNamed(values.variant, values.folder);
const changed = ASSUMED.filter(({ key }) => key !== 'won' && assumed[key] !== USUAL_CAMPAIGN[key]);
console.log(
  [
    'How a Campaign goes on average, worked out by the Campaign estimator.',
    ...changed.map(({ key, name }) => `Assumed: ${name}: ${assumed[key]}, usually ${USUAL_CAMPAIGN[key]}`),
    '',
  ].join('\n'),
);
if (variant !== undefined) {
  tell(`The Variant ${variant.name}`, gdrsWith(rulesVariantOf(variant)));
}
tell('The game', gdrsWith(undefined));
