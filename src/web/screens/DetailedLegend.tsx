/**
 * The Detailed legend of a chart: a table that is closed at first and says of each line, each dot, and each axis what it
 * shows and where that comes from.
 */
import type { LegendRow } from '../rating-duels/legends.ts';

export function DetailedLegend({
  of,
  rows,
  testId,
}: {
  of: string;
  rows: readonly LegendRow[];
  testId: string;
}) {
  return (
    <details className="detailed-legend" data-testid={testId}>
      <summary>Detailed legend: {of}</summary>
      <table>
        <thead>
          <tr>
            <th scope="col">What is drawn</th>
            <th scope="col">What it shows</th>
            <th scope="col">Where it comes from</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ drawn, shows, from, source }) => (
            <tr key={drawn}>
              <th scope="row">{drawn}</th>
              <td>{shows}</td>
              <td>
                {from}
                {source === undefined ? null : (
                  <>
                    {': '}
                    <a href={source.href} target="_blank" rel="noreferrer">
                      {source.name}
                    </a>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
