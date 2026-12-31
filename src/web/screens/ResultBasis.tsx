/**
 * RBASIS, What every result says: the table that stands directly below a chart, or below charts that rest on the same, and
 * says how what they show came about.
 */
import {
  BASIS_QUESTIONS,
  COMBAT_MODES,
  answerText,
  type CombatModeName,
  type ResultBasis,
} from '../../simulators/result-basis.ts';

/** The Specification page that says what each Combat mode leaves out. */
const PAGE = 'https://konrad-jamrozik.github.io/game-v5/specs/implementation/mandatory/result-basis.html';

const sectionOf = (name: string | undefined): string | undefined =>
  name !== undefined && Object.hasOwn(COMBAT_MODES, name) ? COMBAT_MODES[name as CombatModeName] : undefined;

export function ResultBasisTable({ bases, testId }: { bases: readonly ResultBasis[]; testId?: string }) {
  return (
    <div className="result-basis" data-testid={testId}>
      <table>
        <thead>
          <tr>
            <th scope="col">Result basis</th>
            {BASIS_QUESTIONS.map(({ key, name, asks }) => (
              <th key={key} scope="col" title={asks}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {bases.map((basis) => (
            <tr key={basis.part}>
              <th scope="row">{basis.part}</th>
              {BASIS_QUESTIONS.map(({ key, name }) => {
                const [first, ...beside] = basis[key] ?? [];
                const section = key === 'combatMode' ? sectionOf(first) : undefined;
                return (
                  <td key={key} data-question={name}>
                    {section === undefined ? (
                      answerText(basis[key])
                    ) : (
                      <>
                        <a
                          href={`${PAGE}#${section}`}
                          target="_blank"
                          rel="noreferrer"
                          title="What this Combat mode leaves out"
                        >
                          {first}
                        </a>
                        {beside.map((each) => `, ${each}`).join('')}
                      </>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
