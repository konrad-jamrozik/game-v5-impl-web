/**
 * CRPLAY: what the Quick combat replay needs beside the report of a Quick combat to show it, as the Game build that is
 * open has it, or the Variant with which the Quick combat was fought.
 */
import { decodeTacticalSetupSeed, type QuickCombatReport } from '../../engine/index.ts';
import { fightContentOf } from '../tactical-combat/fight-content.ts';
import { buildReplay, type Replay } from './replay.ts';

interface ShownReplay {
  readonly replay: Replay;
  /** The most armor that anything worn gives, by which the bars of all of them are drawn. */
  readonly armorScale: number;
  /** The name of the Combat map. */
  readonly map: string;
  /** VARIANT: the name of the one with which it was fought; null for the game as it is. */
  readonly variant: string | null;
}

/** Null where the Game build cannot be read. */
export function shownReplay(report: QuickCombatReport): ShownReplay | null {
  const held = decodeTacticalSetupSeed(report.setupSeed);
  const variant = held.ok ? (held.value.variant ?? null) : null;
  const { tools, content } = fightContentOf(variant);
  const explosives = tools.getExplosives();
  const maps = tools.getCombatMaps();
  return content !== null && explosives.ok
    ? {
        replay: buildReplay(report, { ...content, explosives: explosives.value }),
        armorScale: Math.max(1, ...content.armors.map(({ armor }) => armor)),
        map: (maps.ok ? maps.value.find(({ id }) => id === report.map)?.name : undefined) ?? report.map,
        variant: variant?.name ?? null,
      }
    : null;
}
