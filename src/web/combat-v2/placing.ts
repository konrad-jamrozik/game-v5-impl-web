/**
 * CSIM2, Run controls, Restart with new seed, and TSIM, Tactics panel, Place and Restart combat: the Place inputs that
 * put Combatants where they are to stand. Nothing here reads a browser.
 */
import {
  STARTING_AREA_LETTERS,
  type TacticalCombatState,
  type TacticalInput,
  type TilePosition,
} from '../../engine/index.ts';

/** A Place input of one Combatant. */
export type PlaceInput = Extract<TacticalInput, { kind: 'place' }>;

/** The Place input that puts each Combatant of `state` as it stands there. */
export const placesOf = (state: TacticalCombatState): PlaceInput[] =>
  state.combatants.map(({ id, tile, facing, kneeling, lean }) => ({
    kind: 'place',
    combatant: id,
    tile,
    facing,
    kneeling,
    lean,
  }));

/**
 * The Place inputs, in the order in which the rules take them, that put the Combatants of `state` as `places` say.
 * Start drew the Tiles the Combatants stand on, so a Combatant may stand on the Tile of another: each is put down only
 * once its Tile is free, and where each of those left waits for another, one steps aside first to a Tile of the Starting
 * area of its side that no Combatant stands on and none is put down on.
 */
export function placeInputs(places: readonly PlaceInput[], state: TacticalCombatState): PlaceInput[] {
  const pending = [...places];
  const keyOf = (tile: TilePosition): string => `${tile.x},${tile.y}`;
  const standing = new Map(state.combatants.map((item) => [keyOf(item.tile), item.id]));
  const tileOf = new Map(state.combatants.map((item) => [item.id, keyOf(item.tile)]));
  const inputs: PlaceInput[] = [];
  const put = (input: PlaceInput): void => {
    standing.delete(tileOf.get(input.combatant) ?? '');
    standing.set(keyOf(input.tile), input.combatant);
    tileOf.set(input.combatant, keyOf(input.tile));
    inputs.push(input);
  };
  while (pending.length > 0) {
    const free = pending.findIndex((input) => {
      const there = standing.get(keyOf(input.tile));
      return there === undefined || there === input.combatant;
    });
    const [placed] = free >= 0 ? pending.splice(free, 1) : [];
    if (placed !== undefined) {
      put(placed);
      continue;
    }
    // Each waits for another: one that stands on the Tile of another steps aside.
    const targets = new Set(pending.map((input) => keyOf(input.tile)));
    const aside = pending.find((input) => targets.has(tileOf.get(input.combatant) ?? ''));
    const side = state.combatants.find((item) => item.id === aside?.combatant)?.side;
    const { width, height, startingAreas } = state.map;
    let spare: TilePosition | undefined;
    for (let y = 0; y < height && spare === undefined && side !== undefined; y += 1) {
      for (let x = 0; x < width && spare === undefined; x += 1) {
        const tile = { x, y };
        if (
          startingAreas[y]?.[x] === STARTING_AREA_LETTERS[side] &&
          !standing.has(keyOf(tile)) &&
          !targets.has(keyOf(tile))
        ) {
          spare = tile;
        }
      }
    }
    if (aside === undefined || spare === undefined) {
      // No Tile to step aside to: the inputs left are made as they are, and the first of them is rejected.
      inputs.push(...pending);
      break;
    }
    put({ kind: 'place', combatant: aside.combatant, tile: spare, facing: aside.facing });
  }
  return inputs;
}
