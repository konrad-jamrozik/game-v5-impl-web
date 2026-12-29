/** CSIM and MSCR: what the Game build gives every screen on which a Tactical combat shows. */
import { useCallback, useMemo } from 'react';
import type { CombatSimulatorContent, Engine, PieceCatalog } from '../../../engine/index.ts';
import type { ShotOf } from '../../tactical-combat/combat-model.ts';
import { pieceCatalogOfTools } from '../../tactical-combat/map-model.ts';
import { theEngine } from '../../store.ts';

export interface FightContent {
  readonly tools: Engine['session']['combatSimulator'];
  readonly content: CombatSimulatorContent | null;
  /**
   * TCOMBAT, PieceKind: the kinds of Piece and the PieceMaterials of the Game build, each kind with its Voxels, by which
   * the Map view draws a Piece and the Map editor makes its Brushes.
   */
  readonly pieces: PieceCatalog;
  /** CSIM, Combatants on the Map view: the `shot` of each Weapon, by which its figure and its shots are drawn. */
  readonly shotOf: ShotOf;
  /** The name of a Weapon, by its identifier. */
  readonly weaponName: (weapon: string) => string;
}

export function useFightContent(): FightContent {
  const tools = theEngine().session.combatSimulator;
  const pieces = useMemo(() => pieceCatalogOfTools(tools), [tools]);
  const content = useMemo<CombatSimulatorContent | null>(() => {
    const result = tools.getContent();
    return result.ok ? result.value : null;
  }, [tools]);
  const shotOf = useMemo<ShotOf>(() => {
    const shots = new Map(content?.weapons.map((weapon) => [weapon.id, weapon.shot]));
    return (weapon) => shots.get(weapon) ?? null;
  }, [content]);
  const weaponName = useCallback(
    (weapon: string) => content?.weapons.find((item) => item.id === weapon)?.name ?? weapon,
    [content],
  );
  return { tools, content, pieces, shotOf, weaponName };
}
