/** MVIEW, Combat map from above: the Combat maps of the Game build with the kinds of Piece that stand on them. */
import type { CombatMap, PieceCatalog } from '../engine/index.ts';
import { pieceCatalogOfTools } from './tactical-combat/map-model.ts';
import { theEngine } from './store.ts';

export interface KnownCombatMap {
  readonly map: CombatMap;
  readonly pieces: PieceCatalog;
}

/** What the Session API told, asked once, so that what is worked out of a Combat map is kept with it. */
let read: {
  readonly tools: unknown;
  readonly maps: readonly CombatMap[];
  readonly pieces: PieceCatalog;
} | null = null;

/** The Combat map with this `id`, or null where the Game build has none. */
export function combatMapCalled(id: string): KnownCombatMap | null {
  const tools = theEngine().session.combatSimulator;
  if (read?.tools !== tools) {
    const maps = tools.getCombatMaps();
    read = { tools, maps: maps.ok ? maps.value : [], pieces: pieceCatalogOfTools(tools) };
  }
  const map = read.maps.find((each) => each.id === id);
  return map === undefined ? null : { map, pieces: read.pieces };
}
