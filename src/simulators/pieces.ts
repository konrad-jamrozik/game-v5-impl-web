/**
 * TCOMBAT, PieceKind: the kinds of Piece of the Game build, as whatever plays Tactical combats and the screens read them.
 * Nothing here reads a browser.
 */
import {
  pieceCatalogOf,
  type PieceCatalog,
  type PieceKind,
  type PieceMaterial,
  type PieceVoxels,
} from '../engine/index.ts';

/** The operations of `session.combatSimulator` that tell of the kinds of Piece of the Game build. */
interface PieceTools {
  getPieceKinds(): { readonly ok: true; readonly value: readonly PieceKind[] } | { readonly ok: false };
  getPieceMaterials():
    | { readonly ok: true; readonly value: readonly PieceMaterial[] }
    | { readonly ok: false };
  getPieceVoxels(kind: string): { readonly ok: true; readonly value: PieceVoxels } | { readonly ok: false };
}

/**
 * The kinds of Piece and the PieceMaterials of the Game build, as `getPieceKinds` and `getPieceMaterials` return them,
 * each kind with its Voxels as `getPieceVoxels` returns them, so that nobody forms a Voxel again. It asks for those of a
 * kind when they are first needed, so that a screen opens without those of every kind.
 */
export function pieceCatalogOfTools(tools: PieceTools): PieceCatalog {
  const kinds = tools.getPieceKinds();
  const materials = tools.getPieceMaterials();
  if (!kinds.ok || !materials.ok) {
    return pieceCatalogOf([], []);
  }
  return pieceCatalogOf(kinds.value, materials.value, (kind) => {
    const voxels = tools.getPieceVoxels(kind.id);
    if (!voxels.ok) {
      throw new Error(`The Session API refuses the Voxels of ${kind.id}, a kind of Piece that it names.`);
    }
    return voxels.value;
  });
}
