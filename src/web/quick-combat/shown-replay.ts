/**
 * CRPLAY: what the Quick combat replay needs beside the report of a Quick combat to show it, as the Game build that is
 * open has it.
 */
import type { QuickCombatReport } from '../../engine/index.ts';
import { theEngine } from '../store.ts';
import { buildReplay, type Replay } from './replay.ts';

interface ShownReplay {
  readonly replay: Replay;
  /** The most armor that anything worn gives, by which the bars of all of them are drawn. */
  readonly armorScale: number;
  /** The name of the Combat map. */
  readonly map: string;
}

/** Null where the Game build cannot be read. */
export function shownReplay(report: QuickCombatReport): ShownReplay | null {
  const { combatSimulator } = theEngine().session;
  const content = combatSimulator.getContent();
  const explosives = combatSimulator.getExplosives();
  const maps = combatSimulator.getCombatMaps();
  return content.ok && explosives.ok
    ? {
        replay: buildReplay(report, { ...content.value, explosives: explosives.value }),
        armorScale: Math.max(1, ...content.value.armors.map(({ armor }) => armor)),
        map: (maps.ok ? maps.value.find(({ id }) => id === report.map)?.name : undefined) ?? report.map,
      }
    : null;
}
