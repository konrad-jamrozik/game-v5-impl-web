/**
 * TAI, Tactician of a side: what makes the Combatants of one side fight together in a Simultaneous Tactical combat. After
 * every Tick the Tactician of a side makes the Plans of those Fire teams that are to have another (`tactical-ai/live.ts`), from which
 * their Combatants have their Jobs, settles where to look for an opponent while the side knows of none (`tactical-ai/search.ts`), and
 * keeps the Explosive tokens of the side. The Tactician knows what their side knows.
 */
import { SIDES, type Side } from '../map.ts';
import { commandLayers } from './live.ts';
import { keepSearch } from './search.ts';
import type { Sim, Unit } from '../tactical-sim.ts';
import type { Stance } from '../tactical-state.ts';

/**
 * TAI, Stance and Task: the Stance a Combatant has, by the first of these that holds: an Agent has Fall back while the
 * Agents' side is retreating; a Combatant to which a Set Stance input gave a Stance has that Stance; every other
 * Combatant has Advance.
 */
export function stanceOf(sim: Sim, unit: Unit): Stance {
  const c = unit.c;
  if (c.side === 'agents' && sim.retreating) {
    return 'fallBack';
  }
  return c.stanceChoice ?? 'advance';
}

/** TAI, Stance and Task: gives every Combatant Able to fight the Stance that they have by `stanceOf`. */
export function updateStances(sim: Sim): void {
  for (const unit of sim.units) {
    if (unit.able) {
      unit.c.stance = stanceOf(sim, unit);
    }
  }
}

/** What the Tactician of one side settles, by the state as it stands. */
function commandSide(sim: Sim, side: Side): void {
  const own = sim.units.filter((unit) => unit.able && unit.c.side === side);
  if (own.length === 0) {
    return;
  }
  const tactician = sim.tacticians[side];
  // Explosive tokens: one that has come back is held again, so the state keeps only those still to come back.
  if (tactician.tokensBack.some((at) => at <= sim.time)) {
    tactician.tokensBack = tactician.tokensBack.filter((at) => at > sim.time);
  }
  keepSearch(sim, side, own);
  commandLayers(sim, side, own);
}

/**
 * TAI, Tactician of a side: the Tactician of each side acts while the Tactical AI of its side is on: at Begin, after
 * every Tick, and after every Tactical input made in the fight, each time by the state as it then stands.
 */
export function command(sim: Sim): void {
  if (sim.stage !== 'fight') {
    return;
  }
  for (const side of SIDES) {
    if (sim.aiOn[side]) {
      commandSide(sim, side);
    }
  }
}
