/**
 * MISSION, Playing a Mission, Auto-resolving a Mission, Settling a Mission quickly, and Redoing a Mission: a Turn goes by the
 * Tactical combats as the player fought them or had them fought, by the draws of a Mission that nobody fights, and by the last
 * one of a Mission that is redone.
 */
import { describe, expect, it } from 'vite-plus/test';
import { createBasicAutopilotAi } from '../../src/ai/index.ts';
import {
  createTacticalTools,
  decodeTacticalSetupSeed,
  encodeTacticalSetupSeed,
  fightTacticalCombat,
  playedSetupSeedOf,
  setupOfTacticalSetupSeed,
  tacticalCombatResultOf,
  type AutopilotAi,
  type Engine,
  type TacticalCombatState,
  type TacticalInput,
} from '../../src/engine/index.ts';
import { GAME_BUILD } from '../../src/engine/game-build.ts';
import { SAVE_FORMAT, encodeSave } from '../../src/engine/saves/encoding.ts';
import { MemoryStorage, type SaveHeader } from '../../src/engine/saves/storage.ts';
import { newCampaignRuntime, toSaved } from '../../src/engine/timeline/campaign-runtime.ts';
import { bootstrapGdrCatalog } from '../../src/gdr/index.ts';
import { autopilot, errorCode, inspect, ok, startEngine } from '../helpers/engine.ts';
import { decidedAtOnce } from '../helpers/fights.ts';
import { act, addMissionSite, agentIds, newCampaign } from '../helpers/game.ts';

/** Game storage with a Campaign in which a team of two is Deployed on each of two Missions. */
async function withTwoMissions(): Promise<MemoryStorage> {
  const catalog = bootstrapGdrCatalog();
  let state = newCampaign({ catalog });
  for (const place of [0, 1]) {
    const { state: withSite, site } = addMissionSite(state, 'apprehend_member', { catalog });
    const team = agentIds(withSite).slice(2 * place, 2 * place + 2);
    state = act(withSite, 'deployAgents', { missionSite: site, agents: team }, 'player', catalog);
  }
  const campaign = newCampaignRuntime('campaign', state, 'first');
  const header: SaveHeader = {
    saveId: 'two-missions',
    campaignId: campaign.campaignId,
    campaignName: '',
    kind: 'manual',
    turn: state.world.current.turn,
    actions: 0,
    gameBuild: GAME_BUILD,
    format: SAVE_FORMAT,
    stamp: 'first',
    writtenAt: '2026-12-28T00:00:00.000Z',
  };
  const storage = new MemoryStorage();
  await storage.writeSave(header, encodeSave(header, toSaved(campaign)));
  return storage;
}

/** Plays the Tactical combat of `setupSeed` from its Placement on to its end by these Tactical inputs. */
function play(setupSeed: string, inputs: readonly TacticalInput[]): TacticalCombatState {
  const tools = createTacticalTools();
  const begun = ok(setupOfTacticalSetupSeed(ok(decodeTacticalSetupSeed(setupSeed))));
  const placed = inputs.reduce(
    (state, input) => ok(tools.applyTacticalInput(state, input)),
    ok(tools.startTacticalCombat(begun)),
  );
  return ok(tools.advanceTacticalCombat(placed, 20_000));
}

/** The Agents turn round and run as soon as the Tactical combat begins. */
const RUN: readonly TacticalInput[] = [{ kind: 'begin' }, { kind: 'startRetreat' }];

/** An Autopilot AI that does nothing but end the Turn. */
const WAITS: AutopilotAi = {
  id: 'waits',
  name: 'Waits',
  step: async ({ player }) => {
    ok(await player.actions.advanceTurn());
  },
};

/** A Session with the two Missions, whose host fights what somebody played and decides the rest at once. */
async function session(storage: MemoryStorage) {
  const { engine } = await startEngine({
    storage,
    autopilotAis: [createBasicAutopilotAi(), WAITS],
    fight: (setupSeed) => {
      const { inputs } = ok(decodeTacticalSetupSeed(setupSeed));
      return inputs.length === 1 ? decidedAtOnce(setupSeed) : ok(fightTacticalCombat(setupSeed));
    },
  });
  return engine;
}

async function loaded(storage: MemoryStorage, saveId = 'two-missions'): Promise<Engine> {
  const engine = await session(storage);
  ok(await engine.session.saves.load(saveId));
  return engine;
}

const report = (engine: Engine) => ok(engine.player.queries.getTurnReport())!;
const combats = (engine: Engine) =>
  report(engine).tacticalCombats.map(({ mission, outcome, redoable }) => [mission, outcome, redoable]);

describe('MISSION: playing, auto-resolving, and redoing a Mission', () => {
  it('a Turn goes by the Mission that was played, and by the last Result of the one that is redone', async () => {
    const storage = await withTwoMissions();
    const engine = await loaded(storage);
    const [first, second] = ok(engine.session.missions.getTacticalCombats());
    const ranFrom = (setupSeed: string) => {
      const ended = play(setupSeed, RUN);
      return { seed: ok(playedSetupSeedOf(setupSeed, ended)), result: tacticalCombatResultOf(ended) };
    };
    const played = ranFrom(first!.setupSeed);
    // The text of a Tactical combat that somebody played fights it again to the same Result.
    expect(ok(fightTacticalCombat(played.seed))).toEqual(played.result);
    expect(played.result.outcome).toBe('Retreated');

    ok(await engine.player.actions.advanceTurn([{ mission: first!.mission, setupSeed: played.seed }]));
    const outcome = decidedAtOnce(second!.setupSeed).outcome;
    expect(combats(engine)).toEqual([
      [first!.mission, 'Retreated', false],
      [second!.mission, outcome, true],
    ]);
    expect(ok(engine.session.missions.getRedoable())).toEqual([second]);
    const { turn } = ok(engine.session.getStatus());
    ok(await engine.player.actions.hireAgents(1));

    // The Mission is redone in another Session, which knows nothing of the first but the Campaign save.
    const later = await loaded(storage, ok(await engine.session.saves.save()).saveId);
    const [firstReport] = report(later).tacticalCombats;
    const again = ranFrom(second!.setupSeed);
    ok(await later.session.missions.redo({ mission: second!.mission, setupSeed: again.seed }));
    expect(combats(later)).toEqual([
      [first!.mission, 'Retreated', false],
      [second!.mission, 'Retreated', true],
    ]);
    expect(report(later).tacticalCombats[0]).toEqual(firstReport);
    expect(ok(later.session.getStatus()).turn).toBe(turn);
    expect(ok(later.session.timeline.getStatus()).timelineEntries).toBe(0);
    expect(
      errorCode(await later.session.missions.redo({ mission: first!.mission, setupSeed: played.seed })),
    ).toBe('no_target');

    // Whoever plays both from the start comes to the same World state, but may redo neither.
    const both = await loaded(await withTwoMissions());
    ok(
      await both.player.actions.advanceTurn([
        { mission: first!.mission, setupSeed: played.seed },
        { mission: second!.mission, setupSeed: again.seed, redoable: true },
      ]),
    );
    expect(inspect(both)).toEqual(inspect(later));

    // It can be redone again, back to what it was at first, until the next Turn ends.
    ok(await later.session.missions.redo(second!));
    expect(inspect(later)).toEqual(inspect(await atFirst(first!.mission, played.seed)));
    ok(await later.player.actions.advanceTurn());
    expect(ok(later.session.missions.getRedoable())).toEqual([]);
  });

  it('refuses what is not the Tactical combat of the Mission, or tells an Enemy what to do', async () => {
    const engine = await loaded(await withTwoMissions());
    const [first, second] = ok(engine.session.missions.getTacticalCombats());
    const held = ok(decodeTacticalSetupSeed(first!.setupSeed));
    const before = inspect(engine);
    const advance = async (mission: string, setupSeed: string) =>
      errorCode(await engine.player.actions.advanceTurn([{ mission, setupSeed }]));
    const withInput = (input: TacticalInput) =>
      encodeTacticalSetupSeed({ ...held, inputs: [...held.inputs, { time: 0, input }] });
    expect(await advance('mission-99', first!.setupSeed)).toBe('rejected');
    expect(await advance(first!.mission, 'ts1-nothing')).toBe('rejected');
    expect(await advance(first!.mission, second!.setupSeed)).toBe('rejected');
    const [recruit, ...others] = held.agents;
    const armed = { ...held, agents: [{ ...recruit!, weapon: 'laser_rifle' }, ...others] };
    expect(await advance(first!.mission, encodeTacticalSetupSeed(armed))).toBe('rejected');
    for (const input of [
      { kind: 'order', combatant: 'enemies-1', order: { kind: 'reload' } },
      { kind: 'setStance', combatants: ['agents-1', 'enemies-2'], stance: 'fallBack' },
      { kind: 'setStance', side: 'enemies', stance: 'fallBack' },
      { kind: 'setTacticalAi', side: 'enemies', on: false },
    ] as const) {
      expect(await advance(first!.mission, withInput(input))).toBe('rejected');
    }
    expect(inspect(engine)).toEqual(before);
  });

  it('a Mission can be redone only while the Autosave of the end of its Turn is kept, and not under Autopilot', async () => {
    const engine = await loaded(await withTwoMissions());
    expect(ok(engine.session.missions.getRedoable())).toEqual([]);
    ok(await engine.session.globalConfiguration.set('autosaveLimit', 0));
    const [first] = ok(engine.session.missions.getTacticalCombats());
    ok(await engine.player.actions.advanceTurn());
    expect(ok(engine.session.missions.getRedoable())).toEqual([]);
    expect(errorCode(await engine.session.missions.redo(first!))).toBe('no_target');
    ok(await engine.session.autopilot.engage('basic', { kind: 'turnActions' }));
    expect(errorCode(engine.session.missions.getRedoable())).toBe('autopilot_active');
    expect(errorCode(engine.session.missions.getTacticalCombats())).toBe('autopilot_active');
  });
});

describe('MISSION, Settling a Mission quickly', () => {
  const marks = (engine: Engine) => report(engine).tacticalCombats.map(({ settled }) => settled);

  it('ends a Mission by draws from its Tactical setup seed, and it can be redone like any that nobody played', async () => {
    const storage = await withTwoMissions();
    const engine = await loaded(storage);
    const [first, second] = ok(engine.session.missions.getTacticalCombats());
    ok(await engine.player.actions.advanceTurn([{ mission: first!.mission, settled: true }]));
    const drawn = ok(engine.session.combatSimulator.settleQuickly(first!.setupSeed));
    expect(combats(engine)).toEqual([
      [first!.mission, drawn.outcome, true],
      [second!.mission, decidedAtOnce(second!.setupSeed).outcome, true],
    ]);
    const [settled] = report(engine).tacticalCombats;
    expect(settled).toMatchObject({ settled: true, setupSeed: first!.setupSeed, time: 0 });
    expect(settled!.combatants.map(({ final }) => final.healthHundredths)).toEqual(
      [...drawn.agents, ...drawn.enemies].map(({ healthHundredths }) => healthHundredths),
    );
    expect(ok(engine.session.missions.getRedoable())).toEqual([first, second]);

    // That nobody fought it outlasts a save and a redo of the other Mission, and goes with a redo of its own.
    const later = await loaded(storage, ok(await engine.session.saves.save()).saveId);
    ok(await later.session.missions.redo(second!));
    expect(marks(later)).toEqual([true, undefined]);
    expect(report(later).tacticalCombats[0]).toEqual(settled);
    ok(await later.session.missions.redo(first!));
    expect(marks(later)).toEqual([undefined, undefined]);
    expect(report(later).tacticalCombats[0]?.outcome).toBe(decidedAtOnce(first!.setupSeed).outcome);
  });

  it('is what Autopilot does with every Mission when asked, and with none otherwise', async () => {
    const oneTurn = { kind: 'turnAdvancements', count: 1 } as const;
    const engine = await loaded(await withTwoMissions());
    const missions = ok(engine.session.missions.getTacticalCombats());
    const { engagementId } = ok(
      await engine.session.autopilot.engage('waits', oneTurn, { settlesQuickly: true }),
    );
    ok(await engine.session.autopilot.whenDisengaged(engagementId));
    expect(marks(engine)).toEqual([true, true]);

    // The same as if the player had them settled.
    const byHand = await loaded(await withTwoMissions());
    ok(
      await byHand.player.actions.advanceTurn(
        missions.map(({ mission }) => ({ mission, settled: true as const })),
      ),
    );
    expect(report(byHand).tacticalCombats).toEqual(report(engine).tacticalCombats);

    const other = await loaded(await withTwoMissions());
    await autopilot(other, oneTurn, 'waits');
    expect(marks(other)).toEqual([undefined, undefined]);
  });
});

/** The Campaign after a Turn in which the first Mission was played and the second auto-resolved. */
async function atFirst(mission: string, setupSeed: string): Promise<Engine> {
  const engine = await loaded(await withTwoMissions());
  ok(await engine.player.actions.advanceTurn([{ mission, setupSeed }]));
  return engine;
}
