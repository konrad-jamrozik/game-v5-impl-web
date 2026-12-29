/**
 * MAPGEN, Biomes: what the Map generator draws from a Biome: the Parcel kind of a Parcel, the ground of a Site, the
 * variant of the Walls, a roof, and the Pieces of a Site. MAPGEN, Regeneration, Like the ground around: where it remakes
 * part of a Combat map, it draws among the entries that stand near, each as often as it stands there.
 */
import {
  TILE_OBJECT_SITES,
  type BiomeGdr,
  type BiomeSite,
  type GroundSite,
  type ParcelKind,
  type RoofShape,
  type TileObjectSite,
} from '../../../../gdr/index.ts';
import type { PieceKind, PieceKinds } from '../pieces.ts';
import type { MapRandom } from './random.ts';

/** MAPGEN, Biomes: a kind of place that a generated Combat map shows, with every property of its GDR. */
export type Biome = BiomeGdr;

/** MAPGEN, Regeneration, Like the ground around: what stands up to 8 Tiles outside the rectangle, and how often. */
export interface NearCounts {
  /** For each PieceMaterial of the ground: on how many Tiles it lies. */
  readonly ground: ReadonlyMap<string, number>;
  /** For each variant of the Wall, '' for the Wall without one: how many Edges hold a Wall of it. */
  readonly walls: ReadonlyMap<string, number>;
  /** For each roof, as `roofKey` names it: how many Tiles it covers. */
  readonly roofs: ReadonlyMap<string, number>;
  /** The kinds of Tile object that stand there. */
  readonly objectKinds: ReadonlySet<string>;
}

/** A roof's shape and PieceMaterial as one key. */
export const roofKey = (shape: RoofShape, material: string): string => `${shape} ${material}`;

/** MAPGEN, Regeneration, Like the ground around: a kind of Tile object that stands near is drawn this many times as often. */
const NEAR_OBJECT_FACTOR = 3;

/** A Piece drawn for a Site: its kind and the variant it shows. */
export interface DrawnPiece {
  readonly kind: PieceKind;
  readonly variant: string | null;
}

const isTileObjectSite = (site: BiomeSite): boolean =>
  (TILE_OBJECT_SITES as readonly string[]).includes(site);

export class BiomeDraws {
  readonly biome: Biome;
  readonly kinds: PieceKinds;
  readonly random: MapRandom;
  readonly near: NearCounts | null;

  constructor(biome: Biome, kinds: PieceKinds, random: MapRandom, near: NearCounts | null) {
    this.biome = biome;
    this.kinds = kinds;
    this.random = random;
    this.near = near;
  }

  /** MAPGEN, Generation methods: the Parcel kind of a Parcel, drawn from `parcels`. */
  parcelKind(): Exclude<ParcelKind, 'road'> {
    return this.random.weighted(this.biome.parcels, (entry) => entry.weight)?.kind ?? 'open_ground';
  }

  /** The entries of `ground` of a Site with the weight each is drawn with: as often as each lies near, where any does. */
  groundEntries(site: GroundSite): { readonly material: string; readonly weight: number }[] {
    const entries = this.biome.ground.filter((entry) => entry.site === site);
    const near = this.near;
    if (near !== null) {
      const seen = entries.filter((entry) => (near.ground.get(entry.material) ?? 0) > 0);
      if (seen.length > 0) {
        return seen.map((entry) => ({
          material: entry.material,
          weight: near.ground.get(entry.material) ?? 0,
        }));
      }
    }
    return entries.map((entry) => ({ material: entry.material, weight: entry.weight }));
  }

  /** MAPGEN, Biomes, `ground`: the ground of a Site. */
  ground(site: GroundSite): string | null {
    return this.random.weighted(this.groundEntries(site), (entry) => entry.weight)?.material ?? null;
  }

  /** The PieceMaterials of the ground of a Site, whatever their weight. */
  materialsOf(site: GroundSite): ReadonlySet<string> {
    return new Set(this.biome.ground.filter((entry) => entry.site === site).map((entry) => entry.material));
  }

  /** MAPGEN, Biomes, `walls` and `inner_walls`: the variant of the outer Walls, or of the inner ones, null for none. */
  wall(inner: boolean): string | null {
    const entries = inner ? this.biome.innerWalls : this.biome.walls;
    const near = this.near;
    if (near !== null) {
      const seen = entries.filter((entry) => (near.walls.get(entry.variant ?? '') ?? 0) > 0);
      if (seen.length > 0) {
        return (
          this.random.weighted(seen, (entry) => near.walls.get(entry.variant ?? '') ?? 0)?.variant ?? null
        );
      }
    }
    return this.random.weighted(entries, (entry) => entry.weight)?.variant ?? null;
  }

  /** MAPGEN, Biomes, `roofs`: the shape and the PieceMaterial of a roof. */
  roof(): { readonly shape: RoofShape; readonly material: string } | null {
    const entries = this.biome.roofs;
    const near = this.near;
    if (near !== null) {
      const seen = entries.filter((entry) => (near.roofs.get(roofKey(entry.shape, entry.material)) ?? 0) > 0);
      if (seen.length > 0) {
        return this.random.weighted(
          seen,
          (entry) => near.roofs.get(roofKey(entry.shape, entry.material)) ?? 0,
        );
      }
    }
    return this.random.weighted(entries, (entry) => entry.weight);
  }

  /**
   * MAPGEN, Biomes, `pieces`: a Piece of a Site, among the entries whose kind `accept` takes, or null where there is
   * none. The Piece shows the variant of its entry, or, where the entry names none, the kind without a variant or one
   * of its variants, each as often.
   */
  piece(
    site: Exclude<BiomeSite, 'floor'>,
    accept: (kind: PieceKind) => boolean = () => true,
  ): DrawnPiece | null {
    const objects = isTileObjectSite(site);
    const near = this.near;
    const entries = this.biome.pieces
      .filter((entry) => entry.site === site)
      .flatMap((entry) => {
        const kind = this.kinds.kind(entry.kind);
        return kind !== null && accept(kind) ? [{ entry, kind }] : [];
      });
    const drawn = this.random.weighted(
      entries,
      ({ entry }) =>
        entry.weight * (objects && near?.objectKinds.has(entry.kind) === true ? NEAR_OBJECT_FACTOR : 1),
    );
    if (drawn === null) {
      return null;
    }
    const variant = drawn.entry.anyLook
      ? this.random.pick([null, ...drawn.kind.variants.map((each) => each.id)])
      : drawn.entry.variant;
    return { kind: drawn.kind, variant };
  }

  /** Whether a Site has any entry of `pieces` whose kind `accept` takes. */
  hasPiece(site: Exclude<BiomeSite, 'floor'>, accept: (kind: PieceKind) => boolean = () => true): boolean {
    return this.biome.pieces.some((entry) => {
      if (entry.site !== site) {
        return false;
      }
      const kind = this.kinds.kind(entry.kind);
      return kind !== null && accept(kind);
    });
  }

  /** The kinds of the Tile objects of a Site, each once, in the authored order. */
  kindsOf(site: TileObjectSite): PieceKind[] {
    const kinds: PieceKind[] = [];
    for (const entry of this.biome.pieces) {
      const kind = entry.site === site ? this.kinds.kind(entry.kind) : null;
      if (kind !== null && !kinds.includes(kind)) {
        kinds.push(kind);
      }
    }
    return kinds;
  }

  /** MAPGEN, Biomes, `fill`: the percentage of the Tiles of a Site that its Tile objects fill. */
  fill(site: TileObjectSite): number {
    return this.biome.fill.find((entry) => entry.site === site)?.percent ?? 0;
  }
}
