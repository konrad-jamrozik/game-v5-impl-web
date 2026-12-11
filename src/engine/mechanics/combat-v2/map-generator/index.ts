/** MAPGEN: the Map generator, which makes Combat maps and remakes parts of them, and the Map score. */
export { PARCEL_KINDS, type ParcelKind } from '../../../../gdr/index.ts';
export type { Biome } from './draws.ts';
export {
  DRAFTS_MAX,
  GENERATED_SIZE_MAX,
  GENERATED_SIZE_MIN,
  MAP_SEED_MAX,
  MAP_SEED_MIN,
  generateCombatMap,
  regenerateRectangle,
  type GeneratedCombatMap,
  type GenerationRequest,
  type RegeneratedCombatMap,
  type RegenerationRequest,
} from './generate.ts';
export type { Rect } from './grid.ts';
export { GENERATION_METHODS, type GenerationMethod } from './methods.ts';
export { LANES_MAX, mapScoreOf, type MapScore } from './score.ts';
