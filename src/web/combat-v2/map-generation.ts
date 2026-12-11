/**
 * MAPED, Generate dialog, Regions, Regenerate, and Measures: what the Map editor decides about the Map generator without
 * drawing: the names of the Generation methods and the Parcel kinds, the values a generation opens with, the name of a
 * generated Custom Combat map, the line of the Measures, and the messages to and from the Web Worker that generates.
 * Nothing here reads a browser.
 */
import {
  GENERATED_SIZE_MAX,
  GENERATED_SIZE_MIN,
  GENERATION_METHODS,
  MAP_SEED_MAX,
  MAP_SEED_MIN,
  PARCEL_KINDS,
  type Biome,
  type GeneratedCombatMap,
  type GenerationMethod,
  type GenerationRequest,
  type MapScore,
  type ParcelKind,
} from '../../engine/index.ts';

/** MAPGEN, Generation methods: the name of each, in the order the Method select lists them. */
export const GENERATION_METHOD_NAMES: Readonly<Record<GenerationMethod, string>> = {
  mosaic: 'Mosaic',
  subdivision: 'Subdivision',
  districts: 'Districts',
  scatter: 'Scatter',
};

/** MAPGEN, Glossary, Parcel kind: the name of each. */
export const PARCEL_KIND_NAMES: Readonly<Record<ParcelKind, string>> = {
  road: 'Road',
  building: 'Building',
  yard: 'Yard',
  open_ground: 'Open ground',
  plaza: 'Plaza',
};

/** MAPED, Regions, Regenerate: what the Make select offers: Fitting, then the five Parcel kinds. */
export type Make = 'fitting' | ParcelKind;

/** MAPED, Regions, Regenerate: the entries of the Make select, each with its name, at which it opens first. */
export const MAKE_CHOICES: readonly { readonly make: Make; readonly name: string }[] = [
  { make: 'fitting', name: 'Fitting' },
  ...PARCEL_KINDS.map((kind) => ({ make: kind, name: PARCEL_KIND_NAMES[kind] })),
];

/** MAPED, Generate dialog, Drafts: the numbers of Drafts the select offers. */
export const DRAFT_CHOICES: readonly number[] = [1, 4, 8, 16];

/** MAPED, Generate dialog: the values of the dialog, which the next generation opens with. */
export interface GenerationValues {
  /** The identifier of the Biome. */
  readonly biome: string;
  readonly method: GenerationMethod;
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  readonly drafts: number;
}

/** MAPED, Generate dialog: the Biomes as the Biome selects list them, by their `name`. */
export function biomesByName(biomes: readonly Biome[]): readonly Biome[] {
  return [...biomes].sort((a, b) => a.name.localeCompare(b.name, 'en') || (a.id < b.id ? -1 : 1));
}

/**
 * MAPED, Generate dialog: the values the dialog opens with: those of the last generation with the Map seed after it,
 * e.g. 13 after 12, and at the first the first Biome by name, Mosaic, 48 by 40 Tiles, the Map seed 1, and 8 Drafts.
 */
export function openingValues(last: GenerationValues | null, biomes: readonly Biome[]): GenerationValues {
  if (last !== null) {
    return { ...last, seed: last.seed >= MAP_SEED_MAX ? MAP_SEED_MIN : last.seed + 1 };
  }
  return {
    biome: biomesByName(biomes)[0]?.id ?? '',
    method: GENERATION_METHODS[0] ?? 'mosaic',
    width: 48,
    height: 40,
    seed: MAP_SEED_MIN,
    drafts: 8,
  };
}

/** A whole number written in `text` from `min` to `max`, or null where the text holds none. */
function wholeIn(text: string, min: number, max: number): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const value = Number(trimmed);
  return value >= min && value <= max ? value : null;
}

/** MAPED, Generate dialog, Width and Height: a whole number from 16 to 120, or null. */
export function generatedSizeOf(text: string): number | null {
  return wholeIn(text, GENERATED_SIZE_MIN, GENERATED_SIZE_MAX);
}

/** MAPED, Generate dialog, Map seed: a whole number from 1 to 999999, or null. */
export function mapSeedOf(text: string): number | null {
  return wholeIn(text, MAP_SEED_MIN, MAP_SEED_MAX);
}

/** MAPED, Regions, Regenerate: a Map seed drawn from a number in [0, 1), e.g. of `Math.random()`. */
export function drawnMapSeed(fraction: number): number {
  const range = MAP_SEED_MAX - MAP_SEED_MIN + 1;
  return MAP_SEED_MIN + Math.min(range - 1, Math.floor(fraction * range));
}

/**
 * MAPED, Generate dialog: the name of a generated Custom Combat map, after its Biome, its Generation method, and its
 * Map seed, e.g. "Desert, Districts 12".
 */
export function generatedMapName(biome: Biome, method: GenerationMethod, seed: number): string {
  return `${biome.name}, ${GENERATION_METHOD_NAMES[method]} ${seed}`;
}

/** The generation that `values` ask for, of a Combat map with the identifier and the name given. */
export function generationRequestOf(
  values: GenerationValues,
  biome: Biome,
  id: string,
  name: string,
): GenerationRequest {
  return {
    biome,
    method: values.method,
    width: values.width,
    height: values.height,
    seed: values.seed,
    drafts: values.drafts,
    id,
    name,
  };
}

/**
 * MAPED, Generate dialog: how far a generation has come, as the bar shows it: the Draft under way, e.g. "Draft 3 of 8"
 * once 2 are made, and the share of the Drafts made.
 */
export function draftProgress(made: number, of: number): { readonly line: string; readonly share: number } {
  return { line: `Draft ${Math.min(made + 1, of)} of ${of}`, share: of === 0 ? 0 : made / of };
}

/**
 * MAPED, Measures: the line of the Map score of a Combat map with the measures it is made of, e.g. "Map score 74:
 * Separation 52 Tiles, Lanes 3, Sheltering share 31%, Evenness 88%".
 */
export function measuresLine(score: MapScore): string {
  if (score.separation === null) {
    return 'Map score 0: no way between the Starting areas';
  }
  return (
    `Map score ${score.score}: Separation ${score.separation} Tiles, Lanes ${score.lanes}, ` +
    `Sheltering share ${score.shelteringShare}%, Evenness ${score.evenness}%`
  );
}

/** MAPED, Generate dialog: what the page asks of the Worker that generates: one generation. */
export interface GenerationAsk {
  readonly request: GenerationRequest;
}

/** What the Worker answers: each Draft once it is made, then the Combat map kept, or why there is none. */
export type GenerationAnswer =
  | { readonly kind: 'draft'; readonly made: number; readonly of: number }
  | { readonly kind: 'done'; readonly generated: GeneratedCombatMap }
  | { readonly kind: 'failed'; readonly message: string };
