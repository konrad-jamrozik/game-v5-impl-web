import { buildGdrCatalog } from './catalog.ts';
import { RAW_GDR_FILES } from './generated/raw-gdrs.ts';
import type { GdrCatalog } from './types.ts';

export {
  ATTRIBUTE_KEYS,
  buildGdrCatalog,
  COMBAT_GDR_VALUE_NAMES,
  COMBATANT_ARCHETYPES_FILE,
  combatantArchetypesGdrFile,
  MAP_GENERATOR_DOORWAY,
  MAP_GENERATOR_WALL,
  SHOOTING_VALUES_FILES,
  shootingValuesGdrFiles,
  tacticalCombatParametersOfValue,
  TACTICAL_AI_PARAMETER_KEYS,
  TACTICAL_AI_PARAMETERS_FILE,
  tacticalAiParametersGdrFile,
  tacticalAiParametersOfValue,
  TACTICAL_DETECTION_PARAMETER_KEYS,
  TACTICAL_DETECTION_PARAMETERS_FILE,
  tacticalDetectionParametersGdrFile,
  tacticalDetectionParametersOfValue,
  TACTICAL_STRAIN_PARAMETER_KEYS,
  TACTICAL_STRAIN_PARAMETERS_FILE,
  tacticalStrainParametersGdrFile,
  tacticalStrainParametersOfValue,
  weaponHandlingsOfValues,
  withCombatGdrValues,
  type RawGdrFile,
} from './catalog.ts';
export { RAW_GDR_FILES };
export { TUTORIAL_ANCHORS, type TutorialAnchor } from './tutorial-bubbles.ts';
export { LISTED_UNDER_SECTIONS, MECHANICS_SECTIONS } from './compendium-articles.ts';
export {
  ATTRIBUTES,
  BIOME_SITES,
  BLAST_LOOKS,
  COMBATANT_SIDES,
  DELIVERIES,
  EDGE_PIECE_SITES,
  GROUND_SITES,
  PARCEL_KINDS,
  TILE_OBJECT_SITES,
  PIECE_AXES,
  PIECE_COVERS,
  PIECE_PATTERNS,
  PIECE_RUBBLES,
  PIECE_SHAPES,
  ROOF_SHAPES,
  SHOT_TYPES,
  SHOT_TYPE_KEYS,
} from './types.ts';
export type * from './types.ts';

let bootstrap: GdrCatalog | null = null;

/** The catalog of the GDRs this Game build supplies. Reports a data defect when they are invalid. */
export function bootstrapGdrCatalog(): GdrCatalog {
  bootstrap ??= buildGdrCatalog(RAW_GDR_FILES);
  return bootstrap;
}
