/**
 * CSIM and MSCR: what a Tactical combat is set up and shown with: the operations and the content of the game, or, as VARIANT
 * says, those of the Variant with which it is fought. What is formed of a Variant is kept, so that whoever asks for it
 * again, e.g. at each frame of a fight, has the very same objects. Nothing here reads a browser.
 */
import {
  createCombatTools,
  type CombatSimulatorContent,
  type CombatTools,
  type PieceCatalog,
  type RulesVariant,
} from '../../engine/index.ts';
import { pieceCatalogOfTools } from '../../simulators/pieces.ts';
import type { ShotOf } from './combat-model.ts';

export interface FightContent {
  /**
   * What the rules are asked by. A state and a Tactical setup seed are answered by the values that they were fought with,
   * whichever of these are asked about them.
   */
  readonly tools: CombatTools;
  readonly content: CombatSimulatorContent | null;
  /**
   * TCOMBAT, PieceKind: the kinds of Piece and the PieceMaterials, each kind with its Voxels, by which the Map view draws a
   * Piece and the Map editor makes its Brushes.
   */
  readonly pieces: PieceCatalog;
  /** CSIM, Combatants on the Map view: the `shot` of each Weapon, by which its figure and its shots are drawn. */
  readonly shotOf: ShotOf;
  /** The name of a Weapon, by its identifier. */
  readonly weaponName: (weapon: string) => string;
}

/** How many Variants are kept that nobody holds any more, e.g. each once a value was changed again. */
const KEPT_MOST = 4;

let ofTheGame: FightContent | null = null;
const byText = new Map<string, FightContent>();
const byVariant = new WeakMap<RulesVariant, FightContent>();

/** Whether a Variant makes a Piece otherwise than the game does. */
const changesPieces = ({ values }: RulesVariant): boolean =>
  Object.keys(values).some((group) => /^piece_(?:kinds|materials)\./.test(group));

function formed(tools: CombatTools, pieces: PieceCatalog): FightContent {
  const read = tools.getContent();
  const content = read.ok ? read.value : null;
  const weapons = new Map(content?.weapons.map((weapon) => [weapon.id, weapon]));
  return {
    tools,
    content,
    pieces,
    shotOf: (weapon) => weapons.get(weapon)?.shot ?? null,
    weaponName: (weapon) => weapons.get(weapon)?.name ?? weapon,
  };
}

function contentOfTheGame(): FightContent {
  if (ofTheGame === null) {
    const tools = createCombatTools(null);
    if (!tools.ok) {
      throw new Error(tools.error.message);
    }
    ofTheGame = formed(tools.value, pieceCatalogOfTools(tools.value));
  }
  return ofTheGame;
}

/** What a Tactical combat of a Variant is shown with, or for null one of the game as it is. */
export function fightContentOf(variant: RulesVariant | null): FightContent {
  if (variant === null) {
    return contentOfTheGame();
  }
  const held = byVariant.get(variant);
  if (held !== undefined) {
    return held;
  }
  const text = JSON.stringify(variant);
  let content = byText.get(text);
  if (content === undefined) {
    const own = contentOfTheGame();
    const tools = createCombatTools(variant);
    // What was seen of a fight still shows where the present Game build cannot have the values that it was fought with.
    content = tools.ok
      ? formed(tools.value, changesPieces(variant) ? pieceCatalogOfTools(tools.value) : own.pieces)
      : own;
  }
  byText.delete(text);
  byText.set(text, content);
  for (const oldest of [...byText.keys()].slice(0, -KEPT_MOST)) {
    byText.delete(oldest);
  }
  byVariant.set(variant, content);
  return content;
}
