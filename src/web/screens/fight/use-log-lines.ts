/**
 * CSIM, Log lines, and MSCR: the lines of the Tactical log of the Tactical combat that shows, and the pressed one of them.
 */
import { useRef, useState } from 'react';
import type { PieceCatalog, TacticalLogEntry } from '../../../engine/index.ts';
import { logLines, type LogLine } from '../../tactical-combat/combat-model.ts';
import { knownLogLines, type KnownLog } from '../../missions/known-log.ts';
import type { Fight } from './fight.ts';

/** No line is pressed, so the Map view marks no Combatant. */
const NO_COMBATANTS: readonly string[] = [];
const NO_LINES: readonly LogLine[] = [];

export function useLogLines(
  fight: Fight | null,
  pieces: PieceCatalog,
  /** MSCR: whether only the lines show that the Agents' side may read. */
  agentsOnly: boolean,
) {
  const tactical = fight?.combat ?? null;
  // CSIM, Log lines: the Tactical log of one Tactical combat only grows, so as it does only its new entries are read,
  // and the lines of the entries it had are kept.
  const logKept = useRef<{
    number: number;
    log: readonly TacticalLogEntry[];
    lines: readonly LogLine[];
  } | null>(null);
  // MSCR: while the Player sees only what the Agents' side knows, the lines that this side may read.
  const knownKept = useRef<{ readonly number: number; readonly known: KnownLog } | null>(null);
  if (fight === null || tactical === null || !agentsOnly) {
    knownKept.current = null;
  } else {
    const kept = knownKept.current?.number === fight.number ? knownKept.current.known : null;
    knownKept.current = { number: fight.number, known: knownLogLines(tactical, pieces, 'agents', kept) };
  }
  if (fight === null || tactical === null || agentsOnly) {
    logKept.current = null;
  } else if (
    logKept.current?.number !== fight.number ||
    logKept.current.lines.length !== tactical.log.length
  ) {
    logKept.current = {
      number: fight.number,
      log: tactical.log,
      lines: logLines(tactical, pieces, logKept.current?.number === fight.number ? logKept.current : null),
    };
  }
  const linesRead = knownKept.current?.known.lines ?? logKept.current?.lines ?? NO_LINES;
  // CSIM, Log lines: the pressed line of the Tactical log, of the Tactical combat with that number.
  const [pressedLine, setPressedLine] = useState<{
    number: number;
    index: number;
  } | null>(null);
  // CSIM, Log lines: the pressed line, and the Combatants it names, which the Map view marks.
  const pressed = fight !== null && pressedLine?.number === fight.number ? pressedLine.index : null;
  const markedCombatants =
    (pressed === null ? undefined : linesRead.find(({ index }) => index === pressed))?.combatants ??
    NO_COMBATANTS;
  return {
    lines: linesRead,
    pressed,
    markedCombatants,
    /** Pressing a line marks the Combatants it names, and pressing it again takes the marks away. */
    press: (line: LogLine) => {
      setPressedLine(
        fight === null || pressed === line.index || line.combatants.length === 0
          ? null
          : { number: fight.number, index: line.index },
      );
    },
  };
}
