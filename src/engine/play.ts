/**
 * Applying one Player action to Campaign state: an action other than Advance turn, or Advance turn itself. The Game
 * rules and the Prologue both play through these two functions.
 */
import { produce } from 'immer';
import { detach } from '../kernel/values.ts';
import type { GdrCatalog } from '../gdr/index.ts';
import { applyGameAction } from './actions/actions.ts';
import {
  fightMission,
  setupSeedOfMission,
  type FoughtMission,
  type MissionFight,
} from './mechanics/missions/mission-fight.ts';
import { seededRandom, type Random } from './random.ts';
import { reject, type Rejection } from './result.ts';
import type { ActionRecord } from './rules.ts';
import type { CampaignState, CurrentWorldState } from './state/types.ts';
import { applyAdvanceTurn, type ProcessingOrder } from './turn/advance.ts';

/**
 * Where the random outcomes of one action come from: by default, from the Campaign seed through the generator state in
 * Campaign state; a Random, which replaces them; or a function that wraps the seeded source of the World state the
 * action changes, e.g. to fix some named outcomes and leave every other one to the Campaign seed.
 */
export type RandomSource = Random | ((seeded: Random) => Random) | null;

function resolveRandom(source: RandomSource, world: CurrentWorldState): Random | null {
  return typeof source === 'function' ? source(seededRandom(world.rng, world.randomOverrides)) : source;
}

/**
 * Applies one action other than Advance turn; a rejection discards every change. `random` replaces the random
 * outcomes derived from the Campaign seed, or wraps them.
 */
export function applyActionTo(
  state: CampaignState,
  record: ActionRecord,
  gdrs: GdrCatalog,
  random: RandomSource = null,
): CampaignState | Rejection {
  let rejection: Rejection | null = null;
  const next = produce(state, (draft) => {
    rejection = applyGameAction(
      draft.world.current,
      record,
      gdrs,
      resolveRandom(random, draft.world.current),
    );
  });
  if (rejection !== null) {
    return rejection;
  }
  // An action with no effect is not a Player action, so it adds nothing to the Action record.
  if (next === state) {
    return state;
  }
  // WHIST, Action record, and ECON, Money in the Action record: every Player action other than Advance turn, including
  // a Player cheat action, adds its item to the end of the current Turn's Action record.
  return produce(next, (draft) => {
    draft.world.history.currentActions.push({
      operation: record.name,
      args: detach(record.args),
      moneyChange: next.world.current.agency.state.money - state.world.current.agency.state.money,
    });
  });
}

/** The rejection that Advance turn would give, or null: ENDING, After a Campaign ending. */
export const checkAdvanceTurn = ({ world }: CampaignState): Rejection | null =>
  world.current.ending === null
    ? null
    : reject('campaign_ended', `The Campaign has ended in ${world.current.ending}.`, 'campaign_ended');

/** What Advance turn takes beside the World state, each with a value of its own where it is left out. */
export interface AdvanceTurnOptions {
  /**
   * MISSION, Mission resolution: how the Tactical combat of a Deployed Mission went. Where it is left out, or for a
   * Mission of which it knows nothing, the Tactical combat is fought here and now, which takes from about a second to
   * more than a minute.
   */
  readonly fought?: (fight: MissionFight) => FoughtMission | undefined;
  /** Replaces the random outcomes derived from the Campaign seed, or wraps them. */
  readonly random?: RandomSource;
  /** The order in which Campaign instances are processed within a step; for tests. */
  readonly order?: ProcessingOrder;
}

/** Applies Advance turn atomically. */
export function advanceTurnOf(
  state: CampaignState,
  gdrs: GdrCatalog,
  { fought, random = null, order }: AdvanceTurnOptions = {},
): CampaignState | Rejection {
  const rejection = checkAdvanceTurn(state);
  if (rejection !== null) {
    return rejection;
  }
  const foughtNow = (fight: MissionFight): FoughtMission => {
    const setupSeed = setupSeedOfMission(state.world.current, fight, gdrs);
    return { setupSeed, result: fightMission(setupSeed, gdrs), redoable: true };
  };
  return produce(state, (draft) => {
    applyAdvanceTurn(
      draft,
      state,
      gdrs,
      (fight) => fought?.(fight) ?? foughtNow(fight),
      resolveRandom(random, draft.world.current) ??
        seededRandom(draft.world.current.rng, draft.world.current.randomOverrides),
      order,
    );
  });
}
