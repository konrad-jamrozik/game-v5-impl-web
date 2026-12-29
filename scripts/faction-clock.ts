/**
 * BALANCE, Limit cases: the clock of the Factions, worked out: from which Turn on a Mission site of each Faction operation
 * level can be there, and by which Turn one has come in half of all Campaigns. The rules of the game are asked again and
 * again, once with every random outcome that they can have. So nothing is played, and none of them is written here once
 * more.
 */
import { applyFactionActivity, createFaction } from '../src/engine/mechanics/factions/factions.ts';
import type { Random } from '../src/engine/random.ts';
import type { FactionState } from '../src/engine/state/types.ts';
import type { FactionActivityLevelGdr, GdrCatalog } from '../src/gdr/index.ts';
import { must } from '../src/kernel/index.ts';

/** One way in which something goes, and how likely it is, from 0 to 1. */
interface Way<T> {
  readonly result: T;
  readonly chance: number;
}

/** Every way in which `play` goes, by the random outcomes that it asks for. */
function waysOf<T>(play: (random: Random) => T): readonly Way<T>[] {
  const ways: Way<T>[] = [];
  /** Which of its values each outcome takes this time, in the order in which they are asked for, and how likely each is. */
  const taken: { place: number; readonly chances: readonly number[] }[] = [];
  do {
    let asked = 0;
    let chance = 1;
    const decided = (chances: readonly number[]): number => {
      const own = taken[asked] ?? { place: 0, chances };
      taken[asked] = own;
      asked += 1;
      chance *= own.chances[own.place] ?? 0;
      return own.place;
    };
    const result = play({
      uniform: (_outcome, lo, hi) =>
        lo + decided(Array.from({ length: hi - lo + 1 }, () => 1 / (hi - lo + 1))),
      chance: (_outcome, { n, d }) => {
        const yes = Number(n) / Number(d);
        return decided([yes, 1 - yes]) === 0;
      },
      weighted: (_outcome, entries) => {
        const all = entries.reduce((sum, [, weight]) => sum + weight, 0);
        return must(entries[decided(entries.map(([, weight]) => weight / all))], 'the outcome')[0];
      },
    });
    if (chance > 0) {
      ways.push({ result, chance });
    }
    // The next time, the last outcome that still has another value takes it.
    while ((taken.at(-1)?.place ?? 0) + 1 >= (taken.at(-1)?.chances.length ?? Infinity)) {
      taken.pop();
    }
    const last = taken.at(-1);
    if (last !== undefined) {
      last.place += 1;
    }
  } while (taken.length > 0);
  return ways;
}

/** How a Faction can stand, each way with how likely it is; only what its rules go by tells two of them apart. */
class Standings {
  private readonly held = new Map<string, { readonly result: FactionState; chance: number }>();

  add(result: FactionState, chance: number): void {
    const key = `${result.activityLevel} ${result.turnsUntilNextLevel} ${result.turnsUntilNextOperation}`;
    const own = this.held.get(key);
    if (own === undefined) {
      this.held.set(key, { result, chance });
    } else {
      own.chance += chance;
    }
  }

  all(): Iterable<Way<FactionState>> {
    return this.held.values();
  }

  chance(): number {
    return [...this.held.values()].reduce((sum, { chance }) => sum + chance, 0);
  }
}

type Levels = (id: string) => FactionActivityLevelGdr;

/** The Standings of a Faction after one more Turn, as long as no operation of a level comes, and whether one can come. */
function afterTurn(
  faction: string,
  before: Standings,
  turn: number,
  levels: Levels,
  operationLevel: number,
): { readonly waiting: Standings; readonly canCome: boolean } {
  const waiting = new Standings();
  let canCome = false;
  for (const { result: state, chance } of before.all()) {
    const ways = waysOf((random) => {
      const own = { ...state };
      return { own, came: applyFactionActivity(faction, own, turn, levels, random) };
    });
    for (const way of ways) {
      if (way.result.came?.operationLevel === operationLevel) {
        canCome = true;
      } else {
        waiting.add(way.result.own, chance * way.chance);
      }
    }
  }
  return { waiting, canCome };
}

/** When the Mission sites of a Faction operation level come. */
interface LevelClock {
  readonly level: number;
  readonly name: string;
  /** The first Turn in which one of each FactionArchetype can be there, in their order; null where none ever can. */
  readonly first: readonly (number | null)[];
  /** The Turn in which one of any of them has come in half of all Campaigns; null where that never happens. */
  readonly half: number | null;
}

/** No Campaign goes on for so many Turns. */
const MOST_TURNS = 1_000;

/** The clock of the Factions, as long as none of them is Eliminated; without the Scheduled Mission sites. */
export function factionClock(
  gdrs: Pick<GdrCatalog, 'factionActivityLevels' | 'factionArchetypes' | 'factionOperationLevels'>,
): readonly LevelClock[] {
  const levels: Levels = (id) => must(gdrs.factionActivityLevels.get(id), `FactionActivityLevel ${id}`);
  const start = must(
    [...gdrs.factionActivityLevels.values()].find(({ lastsTurns }) => lastsTurns === 'per_faction'),
    'the first FactionActivityLevel',
  );
  return gdrs.factionOperationLevels.map(({ level, name }): LevelClock => {
    const factions = gdrs.factionArchetypes.map((archetype) => {
      const waiting = new Standings();
      for (const { result, chance } of waysOf((random) =>
        createFaction(archetype.id, archetype, start, levels, random),
      )) {
        waiting.add(result.state, chance);
      }
      return { id: archetype.id, waiting, first: null as number | null };
    });
    let half: number | null = null;
    for (let turn = 1; turn < MOST_TURNS; turn += 1) {
      for (const faction of factions) {
        const { waiting, canCome } = afterTurn(faction.id, faction.waiting, turn, levels, level);
        faction.waiting = waiting;
        // What an Advance turn creates is there from the next Turn on.
        faction.first ??= canCome ? turn + 1 : null;
      }
      const none = factions.reduce((chance, { waiting }) => chance * waiting.chance(), 1);
      half ??= none <= 0.5 ? turn + 1 : null;
      if (half !== null && factions.every(({ first }) => first !== null)) {
        break;
      }
    }
    return { level, name, first: factions.map(({ first }) => first), half };
  });
}
