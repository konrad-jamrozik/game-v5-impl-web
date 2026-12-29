/** MAPGEN: the Map generator, which makes Combat maps and remakes parts of them, and the Map score. */
export { PARCEL_KINDS, type ParcelKind } from '../../../../gdr/index.ts';
export type { Biome } from './draws.ts';
export {
  GENERATED_SIZE_MAX,
  GENERATED_SIZE_MIN,
  MAP_SEED_MAX,
  MAP_SEED_MIN,
  generateCombatMap,
  regenerateRectangle,
  type GeneratedCombatMap,
  type GenerationRequest,
} from './generate.ts';
export { GENERATION_METHODS, type GenerationMethod } from './methods.ts';
export { mapScoreOf, type MapScore } from './score.ts';
