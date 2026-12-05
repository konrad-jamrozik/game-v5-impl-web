/**
 * TAI, Tactician of a side: what makes the Combatants of one side fight together. The Tactician of a side gives no
 * Tactical order. It settles who goes with whom, by which way, and which Fire team goes: it divides the side into two
 * Fire teams, draws its Pathfinder, and, once the side is near an opponent, has the Fire teams go in turn, the
 * Combatants of one Advancing while those of the other are Covering. What it settles only changes whether a Combatant
 * is Advancing or Covering, which Candidate Tiles it has, and where it is drawn, which `tactical-ai.ts` reads.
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

/** Whether a Combatant takes part when its side goes by Fire teams, i.e. it is Advancing or Covering. */
const takesPart = (unit: Unit): boolean => unit.c.task === 'advancing' || unit.c.task === 'covering';

/**
 * TAI, Stance and Task: of the Combatants of a side that take part, each of the Fire team that goes is Advancing and
 * each of the other is Covering, and all are Advancing while the side does not go by Fire teams. A Combatant has yet
 * to go only while it is Advancing.
 */
function giveTasks(own: readonly Unit[], going: FireTeam | null): void {
  for (const unit of own) {
    if (!takesPart(unit)) {
      continue;
    }
    unit.c.task = going === null || unit.c.fireTeam === going ? 'advancing' : 'covering';
    if (unit.c.task === 'covering') {
      unit.c.advanceFrom = null;
    }
  }
}

/**
 * TAI, Advancing and Covering, Starting to go: when a Fire team starts to go, each Advancing Combatant of it has yet
 * to go, from the Tile on which it then stands, and a decision falls due for it at once. When a side starts to go by
 * Fire teams, a decision falls due at once for each Covering Combatant of it too, so that it stops where it is. A
 * Combatant that is Holding or Falling back takes no part.
 */
function startToGo(sim: Sim, side: Side, own: readonly Unit[], team: FireTeam, first: boolean): void {
  const tactician = sim.tacticians[side];
  tactician.going = team;
  tactician.goingSince = sim.time;
  giveTasks(own, team);
  for (const unit of own) {
    if (unit.c.task === 'advancing') {
      unit.c.advanceFrom = unit.c.tile;
      decideBy(unit, sim.time);
    } else if (first && unit.c.task === 'covering') {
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
    giveTasks(own, tactician.going);
  }

  // Pathfinder: a random outcome whose possible values are the Combatants of the side that are Able to fight and have
  // the Task Advancing or Covering, each with the same Probability. It is drawn whenever the side has no Pathfinder or
  // its Pathfinder is no longer one of those Combatants, and a side with no such Combatant has none.
  const eligible = own.filter(takesPart);
  if (!eligible.some((unit) => unit.c.id === tactician.pathfinder)) {
    const roll = seededRandom(seedRng(`${sim.from.seed}#pathfinder#${side}#${sim.time}`), []);
    tactician.pathfinder =
      eligible.length === 0
        ? null
        : (eligible[roll.uniform('tai.pathfinder', 0, eligible.length - 1)]?.c.id ?? null);
  }

  if (tactician.going === null) {
    // Advancing and Covering: a side starts to go by Fire teams once one of its Combatants Able to fight stands at a
    // distance of at most advance_distance from an opponent, whether or not it sees it. The first Fire team goes
    // first, or the second while no Combatant of the first is Able to fight.
    const foes = sim.units.filter((unit) => unit.able && unit.c.side !== side);
    const near = own.some((unit) =>
      foes.some((foe) => tileDistance(unit.c.tile, foe.c.tile) <= sim.ai.advanceDistance),
    );
    if (near) {
      startToGo(sim, side, own, inTeam(0) ? 0 : 1, true);
    }
    return;
  }

  // Advancing and Covering, Changing over: the other Fire team starts to go once advance_pause has passed since the
  // Fire team that goes started to and, of the Advancing Combatants for which the Tactical AI decides, none has yet
  // to go and each has its weapon raised. While no Combatant of the other Fire team is Able to fight, the same Fire
  // team starts to go again instead.
  const going = tactician.going;
  const there = own.every(
    (unit) =>
      unit.c.task !== 'advancing' || !decidedByAi(unit) || (unit.c.advanceFrom === null && unit.c.raised),
  );
  if (there && sim.time >= tactician.goingSince + sim.ai.advancePause) {
    const other: FireTeam = going === 0 ? 1 : 0;
    startToGo(sim, side, own, inTeam(other) ? other : going, false);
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
