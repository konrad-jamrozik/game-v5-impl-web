import { buildGdrCatalog } from './catalog.ts';
import { RAW_GDR_TEXTS } from './generated/raw-gdrs.ts';
import type { GdrCatalog } from './types.ts';

export {
  buildGdrCatalog,
  combatantArchetypesGdrFile,
  LEVEL_MAX,
  MAP_GENERATOR_DOORWAY,
  MAP_GENERATOR_WALL,
  shootingValuesGdrFiles,
  tacticalCombatParametersOfValue,
  TACTICAL_AI_PARAMETER_KEYS,
  tacticalAiParametersGdrFile,
  tacticalAiParametersOfValue,
  TACTICAL_DETECTION_PARAMETER_KEYS,
  tacticalDetectionParametersGdrFile,
  tacticalDetectionParametersOfValue,
  TACTICAL_STRAIN_PARAMETER_KEYS,
  tacticalStrainParametersGdrFile,
  tacticalStrainParametersOfValue,
  weaponHandlingsOfValues,
  type RawGdrFile,
} from './catalog.ts';
export { type TutorialAnchor } from './tutorial-bubbles.ts';
export { LISTED_UNDER_SECTIONS, MECHANICS_SECTIONS } from './compendium-articles.ts';
export {
  ATTRIBUTES,
  BIOME_SITES,
  BLAST_LOOKS,
  COMBATANT_SIDES,
  DELIVERIES,
  PARCEL_KINDS,
  TILE_OBJECT_SITES,
  ROOF_SHAPES,
  SHOT_TYPES,
} from './types.ts';
export type * from './types.ts';

/**
 * The GDRs of each file under `content/`, as the files author them. Each call reads them anew from their text and
 * nothing keeps them: once the catalog is built they are needed no more, and they would take more memory than the
 * rest of the engine, once for the page and once for each of its Web Workers.
 */
export function rawGdrFiles(): { path: string; gdrs: Record<string, unknown>[] }[] {
  return RAW_GDR_TEXTS.map(({ path, json }) => ({
    path,
    gdrs: JSON.parse(json) as Record<string, unknown>[],
  }));
}

let bootstrap: GdrCatalog | null = null;

/** The catalog of the GDRs this Game build supplies. Reports a data defect when they are invalid. */
export function bootstrapGdrCatalog(): GdrCatalog {
  bootstrap ??= buildGdrCatalog(rawGdrFiles());
  return bootstrap;
}
