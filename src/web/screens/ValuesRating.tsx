/**
 * VALUES, The formula of the Combat rating: the numbers and the form of the formula, what it says once it is written out,
 * the Combat rating that it gives an Agent of each level with each Weapon, and whether the formula is right, by the newest
 * Rating duel run.
 */
import { useMemo, type ReactNode } from 'react';
import { RATING_FORMS, ratingOfArmor, ratingRulesOf } from '../../engine/index.ts';
import { winsOfItems, type DuelTargetId } from '../../simulators/rating-duels/comparing.ts';
import { ratingDuelRunName } from '../../simulators/rating-duels/rating-duel-files.ts';
import type { ItemKind } from '../../simulators/rating-duels/rating-duel-run.ts';
import type { RatingPair } from '../../simulators/rating-duels/rating-pairs.ts';
import { LEVELS_RATED, ratingsByWeapon, writtenFormula } from '../../simulators/values/rating.ts';
import { groupOf } from '../../simulators/variants/values.ts';
import { groupDigits } from '../format.ts';
import { basisOfDuels, wonText } from '../rating-duels/lines.ts';
import { useRatingDuels, type RatingDuelsShown } from '../rating-duels/use-rating-duels.ts';
import { Button } from '../ui.tsx';
import { useTried } from '../variants/tried.ts';
import { wonStyle } from './RatingDuelPlots.tsx';
import { DUELS_MADE_BY, NO_DUELS, RatingDuelsFolder } from './RatingDuelRuns.tsx';
import { DuelTargets } from './RatingDuelWhole.tsx';
import { ResultBasisTable } from './ResultBasis.tsx';
import { PropertyName, ValueTable, type MadeColumn, type ValueRow } from './ValueFields.tsx';
import { GroupValues, ValuesPane, type ValuesTabProps } from './ValuesParts.tsx';

const PARAMETERS = 'combat_rating_parameters';

const FORM_NAMES: Readonly<Record<(typeof RATING_FORMS)[number], string>> = {
  multiply: 'Multiplied',
  add: 'Added',
};
const FORMS = {
  choices: RATING_FORMS.map((form) => ({ value: form, name: FORM_NAMES[form] })),
};

function Formula({ gdrs }: Pick<ValuesTabProps, 'gdrs'>) {
  const { rating, parts } = writtenFormula(gdrs);
  return (
    <ValuesPane title="The formula">
      <p className="figure values-formula" data-testid="values-formula">
        Combat rating = {rating}
      </p>
      <table
        className="values-table values-made-table values-formula-parts"
        data-testid="values-formula-parts"
      >
        <tbody>
          {parts.map(({ letter, formula, what }) => (
            <tr key={letter}>
              <th scope="row" className="figure">
                {letter}
              </th>
              <td className="figure">= {formula}</td>
              <td className="secondary">{what}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ValuesPane>
  );
}

/** The Combat rating of an Agent of each level with each Weapon. */
function RatingsByWeapon({ gdrs }: Pick<ValuesTabProps, 'gdrs'>) {
  return (
    <ValuesPane
      title="An Agent of each level with each Weapon"
      help="Unhurt and rested, without armor and without Explosives"
    >
      <table className="values-table values-made-table" data-testid="values-ratings">
        <tbody>
          <tr>
            <th scope="col">Level</th>
            {LEVELS_RATED.map((level) => (
              <th key={level} scope="col" className="value-made-name">
                {level / 100}
              </th>
            ))}
          </tr>
          {ratingsByWeapon(gdrs).map(({ weapon, ratings }) => (
            <tr key={weapon}>
              <th scope="row">{gdrs.weapons.get(weapon)?.name ?? weapon}</th>
              {ratings.map((rating, at) => (
                <td
                  key={LEVELS_RATED[at]}
                  className="value-made"
                  data-testid={`values-rating-${weapon}-${(LEVELS_RATED[at] ?? 0) / 100}`}
                >
                  {groupDigits(rating)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </ValuesPane>
  );
}

/* Whether the formula is right */

/** A row that is about one Item, e.g. a Weapon. */
interface ItemRow extends ValueRow {
  readonly id: string;
}

/** The column with how often each Item of a kind wins against all others of it; none where no fight tells of that. */
function winsColumn(
  pairs: readonly RatingPair[],
  kind: ItemKind,
): readonly (Omit<MadeColumn, 'of'> & { readonly of: (row: Pick<ItemRow, 'id'>) => ReactNode })[] {
  const wins = winsOfItems(pairs, kind);
  return wins.size === 0
    ? []
    : [
        {
          key: 'wins',
          head: 'Wins',
          note: 'How often it wins against all others of its kind, one against one, with everything else alike',
          of: ({ id }) => {
            const share = wins.get(id);
            return share === undefined ? (
              '–'
            ) : (
              <span className="crv-won" style={wonStyle(share.won)}>
                {wonText(share)}
              </span>
            );
          },
        },
      ];
}

/** The Balance targets that judge the formula. */
const RATED_WRONG: readonly DuelTargetId[] = [
  'weapons-rated-wrong',
  'armors-rated-wrong',
  'explosives-rated-wrong',
  'combatants-rated-wrong',
];

/** What the newest Rating duel run says of the formula as it is set on the screen. */
function FormulaRight({
  shown: { kept, run, pairs, judged, gone },
  onRatingViewer,
}: {
  shown: RatingDuelsShown;
} & Pick<ValuesTabProps, 'onRatingViewer'>) {
  const { chosen } = useTried();
  return (
    <ValuesPane
      title="Whether the formula is right"
      help="By the newest Rating duel run, with the Combat ratings that the formula gives as it is set here"
      aside={
        <span
          className="secondary"
          title={run === null ? DUELS_MADE_BY : run.head.why}
          data-testid="values-duels-name"
        >
          {run === null ? (kept.read ? NO_DUELS : '') : ratingDuelRunName(run.head.id)}
        </span>
      }
    >
      {gone === null ? null : (
        <p className="tone-warning values-gone" data-testid="values-duels-gone">
          {gone}
        </p>
      )}
      {run === null ? (
        <RatingDuelsFolder failure={kept.failure} testId="values-duels-folder" />
      ) : (
        <>
          <DuelTargets pairs={pairs} judged={judged} ids={RATED_WRONG} />
          <ResultBasisTable testId="values-duels-basis" bases={[basisOfDuels(run.head, chosen)]} />
        </>
      )}
      <div>
        <Button
          testId="values-open-rating-viewer"
          tooltip="Which Items and Combatants are out of order, and in which fights"
          onClick={onRatingViewer}
        >
          Combat rating viewer
        </Button>
      </div>
    </ValuesPane>
  );
}

/* The tab */

function Armors({ gdrs, wins }: Pick<ValuesTabProps, 'gdrs'> & { wins: ReturnType<typeof winsColumn> }) {
  return (
    <ValuesPane title="Armors" help="The Combat rating of a Standard Agent who wears it">
      <table className="values-table values-made-table">
        <tbody>
          <tr>
            <th />
            {[{ key: 'rating', head: 'Combat rating', note: undefined }, ...wins].map(
              ({ key, head, note }) => (
                <th key={key} scope="col" className="value-made-name" title={note}>
                  <PropertyName name={head} />
                </th>
              ),
            )}
          </tr>
          {[...gdrs.armors.values()].map(({ id, name, armor }) => (
            <tr key={id}>
              <th scope="row">{name}</th>
              <td className="value-made">{groupDigits(ratingOfArmor(armor, ratingRulesOf(gdrs)))}</td>
              {wins.map(({ key, of }) => (
                <td key={key} className="value-made" data-testid={`values-armor-${id}-${key}`}>
                  {of({ id })}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </ValuesPane>
  );
}

export function ValuesRating({ editing, gdrs, onRatingViewer }: ValuesTabProps) {
  const duels = useRatingDuels('', gdrs);
  const { pairs } = duels;
  const wins = useMemo(
    () => ({
      weapons: winsColumn(pairs, 'weapons'),
      armors: winsColumn(pairs, 'armors'),
      explosives: winsColumn(pairs, 'explosives'),
    }),
    [pairs],
  );
  const rowsOf = (kind: string, items: Iterable<{ readonly id: string; readonly name: string }>) =>
    [...items].map(({ id, name }): ItemRow => ({ id, name, place: { group: groupOf(kind, id), path: [] } }));
  return (
    <div className="values-row">
      <div className="values-stack">
        <ValuesPane title="Its form and numbers">
          <GroupValues
            editing={editing}
            group={PARAMETERS}
            names={[
              'level_form',
              'item_form',
              'base_rating',
              'base_level',
              'base_health',
              'exhaustion_free_points',
              'exhaustion_span',
            ]}
            kinds={{ level_form: FORMS, item_form: FORMS }}
            notes={{
              level_form: 'How what each Attribute is worth is put together',
              item_form: 'How the level, the Weapon, and the Explosives are put together',
              base_rating: 'The Combat rating of the Standard Agent',
              base_level: 'The level of the Standard Agent in each Attribute',
              base_health: 'The Health of the Standard Agent',
              exhaustion_free_points: 'The exhaustion up to which nobody is worth less',
              exhaustion_span: 'So many points of exhaustion more, and they are worth nothing',
            }}
          />
        </ValuesPane>
        <ValuesPane
          title="What a level more is worth"
          help="The Combat rating is multiplied by it, or as many hundredths of it are added, for each level above that of the Standard Agent"
        >
          <GroupValues
            editing={editing}
            group={PARAMETERS}
            names={Object.keys(gdrs.combatRatingParameters.levelGrowth).map(
              (attribute) =>
                `level_growth.${attribute.replaceAll(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)}`,
            )}
          />
        </ValuesPane>
      </div>
      <div className="values-stack">
        <ValuesPane title="Weapons" help="The Combat rating of a Standard Agent who has it">
          <ValueTable
            editing={editing}
            parts={[{ head: '', rows: rowsOf('weapons', gdrs.weapons.values()) }]}
            columns={[{ name: 'combat_rating' }]}
            made={wins.weapons}
          />
        </ValuesPane>
      </div>
      <div className="values-stack">
        <ValuesPane title="Explosives" help="The Combat rating of a Standard Agent who has one">
          <ValueTable
            editing={editing}
            parts={[{ head: '', rows: rowsOf('explosives', gdrs.explosives) }]}
            columns={[{ name: 'combat_rating' }]}
            made={wins.explosives}
          />
        </ValuesPane>
        <Armors gdrs={gdrs} wins={wins.armors} />
      </div>
      <div className="values-stack values-made">
        <Formula gdrs={gdrs} />
        <RatingsByWeapon gdrs={gdrs} />
      </div>
      <div className="values-stack values-duels">
        <FormulaRight shown={duels} onRatingViewer={onRatingViewer} />
      </div>
    </div>
  );
}
