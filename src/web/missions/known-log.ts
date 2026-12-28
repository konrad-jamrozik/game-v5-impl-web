/**
 * CSIM2, Mission screen: the lines of the Tactical log as whoever leads one side may read them, each by what that side knew
 * of its opponents when it was read. What a side knows comes from the state, and nothing here decides it.
 */
import type { PieceCatalog, Side, TacticalCombatState, TacticalLogEntry } from '../../engine/index.ts';
import { logCombatants, logLine, logTone, type LogLine } from '../combat-v2/combat-model.ts';
import { shownAs } from '../combat-v2/known-view.ts';

/** The lines that a side may read of the first `read` entries of a Tactical log. */
export interface KnownLog {
  readonly read: number;
  readonly lines: readonly LogLine[];
}

/** What a line calls an opponent of whom the side knows nothing. */
const NOT_KNOWN = 'Somebody unseen';

/** Whether a side learns of an entry at all; `isKnown` says of whom it knows. */
function learnsOf(entry: TacticalLogEntry, side: Side, isKnown: (combatant: string) => boolean): boolean {
  switch (entry.kind) {
    case 'contact':
      return entry.side === side;
    case 'burn':
    case 'nerve':
    case 'unconscious':
    case 'cameTo':
    case 'collapsed':
      return isKnown(entry.combatant);
    default:
      return true;
  }
}

/**
 * The lines that `side` may read of the Tactical log of a state. `kept` holds those of an earlier state of the same
 * Tactical combat, whose Tactical log only grows: they stay as they were read, and only the entries past them are read now.
 */
export function knownLogLines(
  state: TacticalCombatState,
  pieces: PieceCatalog,
  side: Side,
  kept: KnownLog | null,
): KnownLog {
  const { log, combatants } = state;
  const before = kept !== null && kept.read <= log.length ? kept : null;
  if (before !== null && before.read === log.length) {
    return before;
  }
  const from = before?.read ?? 0;
  const hidden = new Set(
    combatants.flatMap((combatant) =>
      shownAs(state, combatant, side).kind === 'hidden' ? [combatant.id] : [],
    ),
  );
  const isKnown = (combatant: string): boolean => !hidden.has(combatant);
  const told: TacticalCombatState = {
    ...state,
    combatants: combatants.map((combatant) =>
      hidden.has(combatant.id) ? { ...combatant, name: NOT_KNOWN } : combatant,
    ),
  };
  const lines = log.slice(from).flatMap((given, at): LogLine[] => {
    if (!learnsOf(given, side, isKnown)) {
      return [];
    }
    const entry =
      given.kind === 'blast'
        ? { ...given, harmed: given.harmed.filter(({ combatant }) => isKnown(combatant)) }
        : given;
    return [
      {
        index: from + at,
        time: entry.time,
        text: logLine(told, pieces, entry),
        tone: logTone(told, entry),
        combatants: logCombatants(entry).filter(isKnown),
      },
    ];
  });
  return { read: log.length, lines: [...(before?.lines ?? []), ...lines] };
}
