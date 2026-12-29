/**
 * TCOMBAT, Result of a Tactical combat: what an ended Tactical combat comes to for each of its Combatants, without how
 * it came about. It is plain data, so that a Tactical combat can be fought in another thread than the one that needs its
 * result, e.g. in a Web Worker of a browser.
 */
import { EngineDefect } from '../../../kernel/index.ts';
import { isRejection, type Rejection } from '../../result.ts';
import type { CombatOutcome } from '../../state/types.ts';
import type { Side } from './map.ts';
import { decodeTacticalSetupSeed, foughtAgain, type SetupSeedBuild } from './setup-seed.ts';
import type { TacticalCombatState, TacticalCondition, TacticalLogEntry } from './tactical-state.ts';

/** One Combatant when a Tactical combat has ended. */
export interface CombatantResult {
  readonly healthHundredths: number;
  /** Their current armor. */
  readonly armorPoints: number;
  readonly exhaustionHundredths: number;
  readonly condition: TacticalCondition;
  /** Whether it is their Stun that has them Incapacitated. */
  readonly unconscious: boolean;
  /**
   * Of one who is dead: who killed them, by their side and their place in it from 0 on, which may be somebody of their
   * own side; null for one whom a burn killed, and for whoever is alive.
   */
  readonly killedBy: { readonly side: Side; readonly place: number } | null;
  /** The Health that they took from the other side, and the Health that they lost. */
  readonly damageDealtHundredths: number;
  readonly damageTakenHundredths: number;
  /** The rounds they have left, those in their Magazine among them; null for one who never runs out of them. */
  readonly rounds: number | null;
  /** How many of each Explosive they have left, without those of which they have none. */
  readonly explosives: Readonly<Record<string, number>>;
}

export interface TacticalCombatResult {
  readonly outcome: CombatOutcome;
  /** How long it took, in Ticks. */
  readonly time: number;
  /** The Combatants of each side, in the order in which whoever started the Tactical combat supplied them. */
  readonly agents: readonly CombatantResult[];
  readonly enemies: readonly CombatantResult[];
}

/** One harm that an entry of the Tactical log tells of: whom it hit, whose it was, and what it did. */
interface Harm {
  readonly to: string;
  readonly by: string | null;
  readonly health: number;
  readonly killed: boolean;
}

function harmsOf(entry: TacticalLogEntry): readonly Harm[] {
  if (entry.kind === 'fire') {
    return entry.shots.flatMap((shot) =>
      shot.combatant === null
        ? []
        : [
            {
              to: shot.combatant,
              by: entry.shooter,
              health: shot.healthRemovedHundredths,
              killed: shot.left === 'dead',
            },
          ],
    );
  }
  const from =
    entry.kind === 'blow'
      ? { by: entry.striker, harms: entry.harm === null ? [] : [entry.harm] }
      : entry.kind === 'blast'
        ? { by: entry.by, harms: entry.harmed }
        : entry.kind === 'burn'
          ? { by: null, harms: [entry] }
          : { by: null, harms: [] };
  return from.harms.map((harm) => ({
    to: harm.combatant,
    by: from.by,
    health: harm.healthRemovedHundredths,
    killed: harm.left === 'dead',
  }));
}

/** The Result of an ended Tactical combat. */
export function resultOfTacticalCombat(state: TacticalCombatState): TacticalCombatResult {
  if (state.stage !== 'ended' || state.outcome === null) {
    throw new EngineDefect('A Tactical combat has a result once it has ended');
  }
  const placeOf = new Map<string, { side: Side; place: number }>();
  for (const side of ['agents', 'enemies'] as const) {
    state.combatants
      .filter((combatant) => combatant.side === side)
      .forEach((combatant, place) => placeOf.set(combatant.id, { side, place }));
  }
  const killedBy = new Map<string, string | null>();
  const dealt = new Map<string, number>();
  const taken = new Map<string, number>();
  for (const { to, by, health, killed } of state.log.flatMap(harmsOf)) {
    taken.set(to, (taken.get(to) ?? 0) + health);
    if (by !== null && placeOf.get(by)?.side !== placeOf.get(to)?.side) {
      dealt.set(by, (dealt.get(by) ?? 0) + health);
    }
    if (killed && !killedBy.has(to)) {
      killedBy.set(to, by);
    }
  }
  const sideOf = (side: Side): CombatantResult[] =>
    state.combatants
      .filter((combatant) => combatant.side === side)
      .map((combatant) => {
        const killer = killedBy.get(combatant.id) ?? null;
        return {
          healthHundredths: combatant.healthHundredths,
          armorPoints: combatant.currentArmor,
          exhaustionHundredths: combatant.exhaustionHundredths,
          condition: combatant.condition,
          unconscious: combatant.condition === 'incapacitated' && combatant.unconscious,
          killedBy: combatant.condition === 'dead' && killer !== null ? (placeOf.get(killer) ?? null) : null,
          damageDealtHundredths: dealt.get(combatant.id) ?? 0,
          damageTakenHundredths: taken.get(combatant.id) ?? 0,
          rounds: combatant.spareRounds === null ? null : combatant.spareRounds + combatant.magazine,
          explosives: combatant.explosives,
        };
      });
  return {
    outcome: state.outcome,
    time: state.time,
    agents: sideOf('agents'),
    enemies: sideOf('enemies'),
  };
}

/**
 * Fights the Tactical combat of a Tactical setup seed, given as its text, to its end, and tells its Result. `each`,
 * where given, is handed the state after each Tick, as it stands only for the call, with a Decision trace where `trace`
 * asks for one.
 */
export function foughtOut(
  build: Pick<SetupSeedBuild, 'content' | 'maps'>,
  setupSeed: string,
  each?: (state: TacticalCombatState) => void,
  trace = false,
): TacticalCombatResult | Rejection {
  const held = decodeTacticalSetupSeed(setupSeed);
  const state = isRejection(held) ? held : foughtAgain(build, held, null, trace, each);
  return isRejection(state) ? state : resultOfTacticalCombat(state);
}
