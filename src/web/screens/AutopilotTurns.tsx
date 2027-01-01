/**
 * ASIM, Keeping: an Autopilot run Turn by Turn: how the Agency stood, every Player action of the Autopilot AI in its order,
 * and what came of the Turn. It shows what the run holds, so nothing is played again. Every Turn is open from the
 * beginning, since whoever looks here wants to read what happened and not to press hundreds of buttons.
 */
import { memo } from 'react';
import type { RunBody, RunTurn } from '../../simulators/runs/run.ts';
import { groupDigits, panicText } from '../format.ts';

const moneyText = (change: number): string => `${change < 0 ? '−' : '+'}${groupDigits(Math.abs(change))}`;

const TurnRow = memo(function TurnRow({
  turn: { entry, told, moneyAtStart, panicAfterHundredths },
}: {
  turn: RunTurn;
}) {
  const { turn, turnEnd, report } = entry;
  return (
    <tr data-testid={`auto-turn-${turn}`}>
      <th scope="row" className="num">
        {groupDigits(turn)}
      </th>
      <td className="num">{moneyAtStart === null ? '–' : groupDigits(moneyAtStart)}</td>
      <td className="num">{moneyText(report.income - report.upkeep)}</td>
      <td className="num">{panicText(panicAfterHundredths)}</td>
      <td className="num">{groupDigits(turnEnd.servingAgents)}</td>
      <td>
        {told === undefined || told.actions.length === 0 ? (
          <span className="muted">{told === undefined ? 'Not kept' : 'Nothing'}</span>
        ) : (
          <ol className="auto-told">
            {told.actions.map(({ numbers, text, moneyChange }) => (
              <li key={numbers}>
                {text}
                {moneyChange === 0 ? null : (
                  <span className={`figure ${moneyChange < 0 ? 'tone-bad' : 'tone-good'}`}>
                    {' '}
                    {moneyText(moneyChange)}
                  </span>
                )}
              </li>
            ))}
          </ol>
        )}
      </td>
      <td>
        <ul className="auto-told">
          {told?.events.map(({ text, tone }, place) => (
            <li key={`${place} ${text}`} className={`tone-${tone}`}>
              {text}
            </li>
          ))}
        </ul>
      </td>
    </tr>
  );
});

export const TurnsTold = memo(function TurnsTold({ body: { turns } }: { body: RunBody }) {
  return (
    <div className="auto-combats auto-turns">
      {turns.length > 0 && turns.every(({ told }) => told === undefined) ? (
        <p className="tone-warning" data-testid="auto-turns-not-kept">
          An earlier Game build kept this run without its Player actions. A Launch with the same seed has
          them.
        </p>
      ) : null}
      <table data-testid="auto-turns-told">
        <colgroup>
          <col className="auto-col-turn" />
          <col className="auto-col-money" />
          <col className="auto-col-money" />
          <col className="auto-col-money" />
          <col className="auto-col-sides" />
          <col />
          <col className="auto-col-events" />
        </colgroup>
        <thead>
          <tr>
            <th className="num">Turn</th>
            <th className="num" title="Money at the start of the Turn">
              Money
            </th>
            <th className="num" title="Income less upkeep, as the Turn ended">
              Net
            </th>
            <th className="num" title="Panic after the Turn">
              Panic
            </th>
            <th className="num" title="Serving Agents at the end of the Turn">
              Agents
            </th>
            <th title="Every Player action of the Turn in its order, and the money that it cost or brought">
              Player actions
            </th>
            <th title="What came of the Turn as it ended">Events</th>
          </tr>
        </thead>
        <tbody>
          {turns.map((turn) => (
            <TurnRow key={turn.entry.turn} turn={turn} />
          ))}
        </tbody>
      </table>
    </div>
  );
});
