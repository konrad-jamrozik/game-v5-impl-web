/**
 * TCOMBAT, Strikes: whom a Combatant reaches beside it, and how likely its Blow hits. The Ticks, the Tactical orders,
 * and the Tactical AI all ask it here, the first of the Tactical combat and the others of what a side knows of it.
 */
import { strikeChanceOf } from './attributes.ts';
import type { Ground } from './ground.ts';
import type { Sim, Unit } from './tactical-sim.ts';

/** TCOMBAT, Strikes: the Tiles, by their indexes, from which a Strike reaches one on a Tile where nothing burns. */
export function strikingTiles({ stepTo, stepOpens }: Ground, tile: number): number[] {
  const tiles: number[] = [];
  for (let place = tile * 8; place < tile * 8 + 8; place += 1) {
    const from = stepTo[place] as number;
    if (from >= 0 && stepOpens[place] === 0) {
      tiles.push(from);
    }
  }
  return tiles;
}

/**
 * TCOMBAT, Strikes: whether a Strike of a Combatant reaches one on a Tile, by its index: whether the Tile is one of the
 * eight around it to which it could make a Step that opens no Door if nobody stood there.
 */
export function strikeReaches(sim: Sim, unit: Unit, tile: number): boolean {
  const { stepTo, stepOpens } = sim.ground;
  for (let place = unit.at * 8; place < unit.at * 8 + 8; place += 1) {
    if (stepTo[place] === tile) {
      // Burning Tiles, Steps: a Step goes to a Burning Tile only from a Burning Tile.
      return stepOpens[place] === 0 && (sim.flames[tile] !== 1 || sim.flames[unit.at] === 1);
    }
  }
  return false;
}

/**
 * TCOMBAT, Strikes, Strike chance: the Probability that a Blow hits, in thousandths. `warded` is whether the Tile of
 * the striker lies in front of the target: nobody wards off what they do not see coming.
 */
export const strikeChance = (sim: Sim, striker: Unit, target: Unit, warded: boolean): number =>
  warded ? strikeChanceOf(sim.rules, striker.stats.meleeSkill, target.stats.meleeSkill) : 1000;
