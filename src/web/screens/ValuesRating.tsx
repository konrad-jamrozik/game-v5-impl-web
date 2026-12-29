/**
 * VALUES, The formula of the Combat rating: the numbers and the form of the formula, what it says once it is written out,
 * and the Combat rating that it gives an Agent of each level with each Weapon.
 */
import { RATING_FORMS, ratingOfArmor, ratingRulesOf } from '../../engine/index.ts';
import { LEVELS_RATED, ratingsByWeapon, writtenFormula } from '../../simulators/values/rating.ts';
import { groupOf } from '../../simulators/variants/values.ts';
import { groupDigits } from '../format.ts';
import { ValueTable, type ValueRow } from './ValueFields.tsx';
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

export function ValuesRating({ editing, gdrs }: ValuesTabProps) {
  const rowsOf = (kind: string, items: Iterable<{ readonly id: string; readonly name: string }>) =>
    [...items].map(({ id, name }): ValueRow => ({ name, place: { group: groupOf(kind, id), path: [] } }));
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
          />
        </ValuesPane>
      </div>
      <div className="values-stack">
        <ValuesPane title="Explosives" help="The Combat rating of a Standard Agent who has one">
          <ValueTable
            editing={editing}
            parts={[{ head: '', rows: rowsOf('explosives', gdrs.explosives) }]}
            columns={[{ name: 'combat_rating' }]}
          />
        </ValuesPane>
        <ValuesPane title="Armors" help="The Combat rating of a Standard Agent who wears it">
          <table className="values-table values-made-table">
            <tbody>
              {[...gdrs.armors.values()].map(({ id, name, armor }) => (
                <tr key={id}>
                  <th scope="row">{name}</th>
                  <td className="value-made">{groupDigits(ratingOfArmor(armor, ratingRulesOf(gdrs)))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ValuesPane>
      </div>
      <div className="values-stack values-made">
        <Formula gdrs={gdrs} />
        <RatingsByWeapon gdrs={gdrs} />
      </div>
    </div>
  );
}
