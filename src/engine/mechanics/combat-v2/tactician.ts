/**
 * TAI, Tactician of a side: what makes the Combatants of one side fight together. The Tactician of a side gives no
 * Tactical order. It settles who goes with whom, by which way, and whose turn it is to go: it divides the side into two
 * Fire teams, draws its Pathfinder, and, once the side is near an opponent, has the Fire teams make Bounds in turn.
 * What it settles only changes which Candidate Tiles a Combatant has and where Push forward draws it, which
 * `tactical-ai.ts` reads.
 */
import { seedRng } from '../../../kernel/index.ts';
import { seededRandom } from '../../random.ts';
import { SIDES, type Side } from './map.ts';
import { tileDistance } from './shots.ts';
import { decideBy } from './tactical-orders.ts';
import type { Sim, Unit } from './tactical-sim.ts';
import type { FireTeam } from './tactical-state.ts';

/**
 * TAI, Combatants the Tactical AI decides for: whether the Tactical AI decides for a Combatant Able to fight of a side
 * whose Tactical AI is on, i.e. whether it has no Tactical order that an Order input gave it.
 */
const decidedByAi = (unit: Unit): boolean => unit.c.order === null || unit.c.order.by !== 'input';

/**
 * TAI, Bounds, Start of a Bound: each Combatant of the Fire team that starts it has its Bound to make, from the Tile on
 * which it then stands, and a decision falls due for it at once. At the first Bound of a side a decision falls due at
 * once for every Combatant of the side, so that those of the other Fire team stop where they are. A Combatant with the
 * Stance Fall back takes no part in a Bound.
 */
function startBound(sim: Sim, side: Side, own: readonly Unit[], team: FireTeam, first: boolean): void {
  const tactician = sim.tacticians[side];
  tactician.bounding = team;
  tactician.boundSince = sim.time;
  for (const unit of own) {
    if (unit.c.stance === 'fallBack') {
      continue;
    }
    if (unit.c.fireTeam === team) {
      unit.c.boundFrom = unit.c.tile;
      decideBy(unit, sim.time);
    } else if (first) {
      decideBy(unit, sim.time);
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
  const inTeam = (team: FireTeam): boolean => own.some((unit) => unit.c.fireTeam === team);

  // Fire teams: when no Combatant of one Fire team is Able to fight and at least two of the other are, the Tactician
  // divides those the same way anew: alternately, in the order of the side, the first of them to the first Fire team.
  if (own.length >= 2 && (!inTeam(0) || !inTeam(1))) {
    own.forEach((unit, place) => {
      unit.c.fireTeam = place % 2 === 0 ? 0 : 1;
    });
  }

  // Pathfinder: a random outcome whose possible values are the Combatants of the side that are Able to fight and have
  // the Stance Push forward, each with the same Probability. It is drawn whenever the side has no Pathfinder or its
  // Pathfinder is no longer one of those Combatants, and a side with no such Combatant has none.
  const eligible = own.filter((unit) => unit.c.stance === 'pushForward');
  if (!eligible.some((unit) => unit.c.id === tactician.pathfinder)) {
    const roll = seededRandom(seedRng(`${sim.from.seed}#pathfinder#${side}#${sim.time}`), []);
    tactician.pathfinder =
      eligible.length === 0
        ? null
        : (eligible[roll.uniform('tai.pathfinder', 0, eligible.length - 1)]?.c.id ?? null);
  }

  if (tactician.bounding === null) {
    // Bounds: a side starts to bound once one of its Combatants Able to fight stands at a distance of at most
    // bounding_distance from an opponent, whether or not it sees it. The first Bound is that of the first Fire team,
    // or of the second while no Combatant of the first is Able to fight.
    const foes = sim.units.filter((unit) => unit.able && unit.c.side !== side);
    const near = own.some((unit) =>
      foes.some((foe) => tileDistance(unit.c.tile, foe.c.tile) <= sim.ai.boundingDistance),
    );
    if (near) {
      startBound(sim, side, own, inTeam(0) ? 0 : 1, true);
    }
    return;
  }

  // Bounds, End of a Bound: the other Fire team starts its Bound once bound_pause has passed since the Bound started
  // and, of the Bounding Combatants for which the Tactical AI decides and whose Stance is not Fall back, none has its
  // Bound to make and each has its weapon raised. While no Combatant of the other Fire team is Able to fight, the
  // Bounding Fire team starts its next Bound instead.
  const bounding = tactician.bounding;
  const made = own.every(
    (unit) =>
      unit.c.fireTeam !== bounding ||
      unit.c.stance === 'fallBack' ||
      !decidedByAi(unit) ||
      (unit.c.boundFrom === null && unit.c.raised),
  );
  if (made && sim.time >= tactician.boundSince + sim.ai.boundPause) {
    const other: FireTeam = bounding === 0 ? 1 : 0;
    startBound(sim, side, own, inTeam(other) ? other : bounding, false);
  }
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
