/** CSIM2, Symbols: what one side as a whole is commanded to do, as the line above the Map view reads it. */
import type { SideCommand } from '../combat-v2/combat-model.ts';
import { MAP_PALETTE } from '../combat-v2/palette.ts';
import { TASK_SYMBOLS } from '../combat-v2/symbols.ts';
import { SymbolIcon } from './SymbolIcon.tsx';

/** `testId` is given where the line is that of the Map view, and left out in a picture of it in the Help dialog. */
export function SideLine({ command, testId }: { command: SideCommand; testId?: string }) {
  const idOf = (part: string): string | undefined =>
    testId === undefined ? undefined : `${testId}${part}-${command.side}`;
  return (
    <span className="sim2-side" data-testid={idOf('')}>
      <strong style={{ color: MAP_PALETTE.areas[command.side] }}>{command.name}</strong>
      {command.stanceText === null ? null : (
        <span className="sim2-side-part" data-testid={idOf('-stance')}>
          {command.stanceSymbol === null ? null : <SymbolIcon symbol={command.stanceSymbol} />}
          {command.stanceText}
          {command.ai ? <span className="muted"> AI</span> : null}
        </span>
      )}
      {command.fireTeam === null ? null : (
        <span className="sim2-side-part" data-testid={idOf('-bound')}>
          <SymbolIcon symbol={TASK_SYMBOLS.bounding} />
          {command.fireTeam}
        </span>
      )}
      {command.plans === null ? null : (
        <span className="sim2-side-part" data-testid={idOf('-plans')} title="Plan of each Fire team">
          {command.plans}
        </span>
      )}
      {command.retreating ? <span className="sim2-side-part tone-warning">Retreating</span> : null}
    </span>
  );
}
