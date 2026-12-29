/** Helpers for tests that play through the public engine API. */
import { createBasicAutopilotAi } from '../../src/ai/index.ts';
import type { DisengagementResult } from '../../src/engine/session/core.ts';
import {
  MemoryStorage,
  createEngine,
  type AutopilotAi,
  type AutopilotLimit,
  type CampaignState,
  type Engine,
  type Result,
  type TacticalCombatResult,
} from '../../src/engine/index.ts';
import type { RawGdrFile } from '../../src/gdr/index.ts';
import { decidedAtOnce } from './fights.ts';

export function ok<T>(result: Result<T>): T {
  if (!result.ok) {
    throw new Error(`Expected success, got ${result.error.code}: ${result.error.message}`);
  }
  return result.value;
}

export function errorCode(result: Result<unknown>): string {
  return result.ok ? 'ok' : result.error.code;
}

export interface TestEngine {
  engine: Engine;
  storage: MemoryStorage;
  /** Starts a new Session over the same Game storage. */
  restart(): Promise<Engine>;
}

let counter = 0;

/** An engine whose Missions end as `fight` has it, by default as `decidedAtOnce`, or, with `realFights`, as fought. */
export async function startEngine(
  options: {
    storage?: MemoryStorage;
    autopilotAis?: AutopilotAi[];
    gdrFiles?: readonly RawGdrFile[];
    saveSizeLimitBytes?: number;
    realFights?: boolean;
    fight?: (setupSeed: string) => TacticalCombatResult;
  } = {},
): Promise<TestEngine> {
  const storage = options.storage ?? new MemoryStorage();
  const fight = options.fight ?? ((setupSeed) => decidedAtOnce(setupSeed));
  const make = () =>
    createEngine(
      {
        storage,
        newId: () => {
          counter += 1;
          return `id-${counter}`;
        },
        randomNumbers: (count) => Array.from({ length: count }, (_, i) => counter * 17 + i * 5),
        ...(options.saveSizeLimitBytes === undefined
          ? {}
          : { saveSizeLimitBytes: options.saveSizeLimitBytes }),
        ...(options.realFights === true
          ? {}
          : {
              fightTacticalCombats: (setupSeeds) => Promise.resolve(setupSeeds.map(fight)),
            }),
      },
      {
        autopilotAis: options.autopilotAis ?? [createBasicAutopilotAi()],
        ...(options.gdrFiles === undefined ? {} : { gdrFiles: options.gdrFiles }),
      },
    );
  const test: TestEngine = {
    engine: await make(),
    storage,
    async restart() {
      test.engine = await make();
      return test.engine;
    },
  };
  return test;
}

/** Full Campaign state through Developer API, in its inspection form. */
export function inspect(engine: Engine): any {
  const devMode = ok(engine.session.getStatus()).devMode;
  if (!devMode) {
    ok(engine.session.developer.enable());
  }
  const state = ok(engine.developer.queries.getCampaignState());
  if (!devMode) {
    ok(engine.session.developer.disable());
  }
  return state;
}

/** The Current world state, i.e. the World state the Timeline pointer is on, from full inspection. */
export function currentWorld(state: any): any {
  const pointer = state.timelinePointer as number;
  return pointer === 0
    ? state.timeline.turnStartState
    : state.timeline.timelineEntries[pointer - 1].worldState;
}

/** The Live world state of the Current world state, through Developer API. */
export function liveWorld(engine: Engine): any {
  return currentWorld(inspect(engine)).liveWorldState;
}

/**
 * ECON, Contracting cap: unlocks Contracting through play, as the Player does. The last Agent of the roster
 * investigates `contracting_opportunities` until the Investigation completes, and arrives back on Standby one Advance
 * turn later.
 */
export async function unlockContracting(engine: Engine): Promise<void> {
  const live = () => ok(engine.player.queries.getCurrentLiveWorldState());
  const investigator = live().agents.at(-1)!.id;
  ok(await engine.player.actions.startInvestigation('contracting_opportunities', [investigator]));
  for (let turn = 0; turn < 30 && !live().agency.contractingUnlocked; turn += 1) {
    ok(await engine.player.actions.advanceTurn());
  }
  if (!live().agency.contractingUnlocked) {
    throw new Error('Contracting was not unlocked within 30 Advance turns.');
  }
  ok(await engine.player.actions.advanceTurn());
}

/** Engages Autopilot and waits for disengagement. */
export async function autopilot(
  engine: Engine,
  limit: AutopilotLimit,
  autopilotAiId = 'basic',
): Promise<DisengagementResult> {
  const { engagementId } = ok(await engine.session.autopilot.engage(autopilotAiId, limit));
  return ok(await engine.session.autopilot.whenDisengaged(engagementId));
}

export type { CampaignState };
