/** The terminal CLI and its file storage: an adapter over the engine API that adds no gameplay rule. */
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { AUTOPILOT_AIS } from '../../src/ai/index.ts';
import { createCli } from '../../src/cli/cli.ts';
import { FileStorage } from '../../src/cli/file-storage.ts';
import { MemoryStorage, createEngine, type Engine, type GameStorage } from '../../src/engine/index.ts';
import { ok } from '../helpers/engine.ts';
import { decidedAtOnce } from '../helpers/fights.ts';

let dir = '';

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'gv5-cli-test-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function start(storage: GameStorage): Promise<Engine> {
  let counter = 0;
  return createEngine(
    {
      storage,
      newId: () => {
        counter += 1;
        return `id-${counter}`;
      },
      randomNumbers: (count) => Array.from({ length: count }, (_, index) => index + 1),
      fightTacticalCombats: (setupSeeds) =>
        Promise.resolve(setupSeeds.map((setupSeed) => decidedAtOnce(setupSeed))),
    },
    { autopilotAis: [...AUTOPILOT_AIS] },
  );
}

async function run(engine: Engine, commands: string[], json = true): Promise<string[]> {
  const lines: string[] = [];
  const cli = createCli(engine, { json, write: (text) => lines.push(text) });
  for (const command of commands) {
    await cli.execute(command);
  }
  return lines;
}

const parse = (line: string | undefined) => JSON.parse(line ?? 'null') as Record<string, any>;

describe('File storage', () => {
  it('stores, lists, reads, and deletes Campaign saves and the Global configuration', async () => {
    const storage = new FileStorage(dir);
    expect(await storage.readGlobalConfiguration()).toBeNull();
    expect(await storage.listSaveHeaders()).toEqual([]);
    expect(await storage.readSave('a')).toBeNull();

    await storage.writeGlobalConfiguration('{"x":1}');
    expect(await storage.readGlobalConfiguration()).toBe('{"x":1}');

    const header = {
      saveId: 'c1.turn-end.1',
      campaignId: 'c1',
      kind: 'turnEnd',
      turn: 1,
      gameBuild: 'b',
      stamp: 's',
      writtenAt: '2026-11-17T00:00:00.000Z',
    };
    await storage.writeSave(header as never, 'body-text');
    expect(await storage.listSaveHeaders()).toEqual([header]);
    expect(await storage.readSave('c1.turn-end.1')).toBe('body-text');

    await storage.deleteSave('c1.turn-end.1');
    expect(await storage.listSaveHeaders()).toEqual([]);
    expect(await storage.readSave('c1.turn-end.1')).toBeNull();
  });

  it('skips a header file that cannot be parsed', async () => {
    const storage = new FileStorage(dir);
    await storage.writeSave({ saveId: 'good', campaignId: 'c', kind: 'manual', turn: 1 } as never, 'x');
    await writeFile(join(dir, 'saves', 'bad.header.json'), '{not json');
    expect((await storage.listSaveHeaders()).map((header) => header.saveId)).toEqual(['good']);
  });

  it('keeps a Campaign across Sessions: a second Session loads what the first saved', async () => {
    const first = await start(new FileStorage(dir));
    const saved = await run(first, ['new seed-one', 'hire', 'next', 'save', 'live']);
    const saveId = parse(saved[3]).value.saveId as string;
    const stateBefore = parse(saved[4]).value;

    const second = await start(new FileStorage(dir));
    const loaded = await run(second, [`load ${saveId}`, 'live']);
    expect(parse(loaded[0]).ok).toBe(true);
    expect(parse(loaded[1]).value).toEqual(stateBefore);
    expect((await readdir(join(dir, 'saves'))).length).toBeGreaterThan(0);
  });
});

describe('Terminal CLI', () => {
  it('prints exactly what the engine API returns, in JSON mode', async () => {
    const engine = await start(new MemoryStorage());
    const lines = await run(engine, [
      'new s',
      'live',
      'actions',
      'report',
      'history',
      'timeline',
      'ais',
      'retired',
      'campaignconfig',
      'leads',
    ]);
    expect(parse(lines[1]).value).toEqual(
      JSON.parse(JSON.stringify(ok(engine.player.queries.getCurrentLiveWorldState()))),
    );
    expect(parse(lines[7]).value).toEqual(
      JSON.parse(JSON.stringify(ok(engine.player.queries.getCurrentRetiredWorldState()))),
    );
    expect(parse(lines[8]).value).toEqual(ok(engine.player.queries.getCampaignConfiguration()));
    expect(parse(lines[9]).value).toEqual(
      JSON.parse(JSON.stringify(ok(engine.player.queries.getCurrentRetiredWorldState()).leads)),
    );
    expect(parse(lines[2]).value).toEqual(
      JSON.parse(JSON.stringify(ok(engine.player.queries.getAvailableActions()))),
    );
    expect(parse(lines[3]).value).toBeNull();
    expect(parse(lines[4]).value).toEqual(JSON.parse(JSON.stringify(ok(engine.player.queries.getHistory()))));
    expect(parse(lines[5]).value).toEqual(ok(engine.session.timeline.getStatus()));
    expect(parse(lines[6]).value[0].autopilotAiId).toBe('basic');
  });

  it('plays the same Campaign as the same calls on the engine API', async () => {
    const viaCli = await start(new MemoryStorage());
    await run(viaCli, [
      'new same-seed',
      'assign Training agent-2 agent-3',
      'investigate criminal_organizations agent-4',
      'next',
      'next',
      'undo',
      'hire',
      'next',
    ]);

    const viaApi = await start(new MemoryStorage());
    ok(await viaApi.session.campaign.create({ seed: 'same-seed' }));
    // An Agent is hired after the undone turn, because no Upgrade costs as little as the money left.
    ok(await viaApi.player.actions.assignAgents(['agent-2', 'agent-3'], 'Training'));
    ok(await viaApi.player.actions.startInvestigation('criminal_organizations', ['agent-4']));
    ok(await viaApi.player.actions.advanceTurn());
    ok(await viaApi.player.actions.advanceTurn());
    await viaApi.session.timeline.undoAction();
    ok(await viaApi.player.actions.hireAgents(1));
    ok(await viaApi.player.actions.advanceTurn());

    expect(ok(viaCli.player.queries.getCurrentLiveWorldState())).toEqual(
      ok(viaApi.player.queries.getCurrentLiveWorldState()),
    );
    expect(ok(viaCli.player.queries.getCurrentRetiredWorldState())).toEqual(
      ok(viaApi.player.queries.getCurrentRetiredWorldState()),
    );
    expect(ok(viaCli.player.queries.getCampaignConfiguration())).toEqual(
      ok(viaApi.player.queries.getCampaignConfiguration()),
    );
    expect(ok(viaCli.player.queries.getHistory())).toEqual(ok(viaApi.player.queries.getHistory()));
  });

  it('reports a rejected command with the engine error and changes nothing', async () => {
    const engine = await start(new MemoryStorage());
    const lines = await run(engine, ['hire', 'new s', 'deploy nowhere agent-2', 'buy nothing', 'inspect']);
    expect(parse(lines[0]).error.code).toBe('no_current_campaign');
    expect(parse(lines[2]).ok).toBe(false);
    expect(parse(lines[3]).ok).toBe(false);
    expect(parse(lines[4]).error.code).toBe('dev_mode_disabled');
    expect(ok(engine.session.timeline.getStatus()).timelineEntries).toBe(0);
  });

  // CTEST, Limits: one Campaign of 20 Turns, checking only that play runs through the `auto` command.
  it('plays Turns with the Basic Autopilot AI under the auto command, readable for a person', async () => {
    const engine = await start(new FileStorage(dir));
    const lines = await run(
      engine,
      ['new auto-campaign', 'auto basic turns 20', 'live', 'agents', 'factions'],
      false,
    );
    expect(lines[1]).toMatch(/^reason: (campaignEnded|limitReached)$/m);
    expect(lines[2]).toMatch(/^turn: \d+$/m);
    expect(lines[3]).toMatch(/^-\n {2}id: agent-/);
    expect(lines.every((line) => !line.startsWith('error ('))).toBe(true);
  });

  it('gives Developer access only in Dev mode and reaches every cheat operation', async () => {
    const engine = await start(new MemoryStorage());
    await run(engine, ['new s']);
    const startingMoney = ok(engine.player.queries.getCurrentLiveWorldState()).agency.money;
    const lines = await run(engine, [
      'live',
      'addmoney 5',
      'dev on',
      'addmoney 5',
      'addagents 2',
      'inspect',
      'levels',
      'dev off',
      'levels',
    ]);
    expect(parse(lines[1]).error.code).toBe('dev_mode_disabled');
    expect(parse(lines[3]).ok).toBe(true);
    expect(parse(lines[4]).ok).toBe(true);
    expect(parse(lines[5]).value.timeline).toBeDefined();
    expect(parse(lines[8]).error.code).toBe('dev_mode_disabled');
    ok(engine.session.developer.enable());
    expect(parse(lines[6]).value).toEqual(
      JSON.parse(JSON.stringify(ok(engine.developer.queries.getInitiativeOperationLevels()))),
    );
    // Only the `addmoney 5` made in Dev mode added money.
    expect(ok(engine.player.queries.getCurrentLiveWorldState()).agency.money).toBe(startingMoney + 5);
  });

  it('fights Quick combats from a setup as JSON or a Tactical setup seed, without a Campaign or Dev mode', async () => {
    const engine = await start(new MemoryStorage());
    // The command that the usage of `fight` and of `fights` gives as its example.
    const exampleOf = async (command: string): Promise<string> => {
      const { error } = parse((await run(engine, [command]))[0]);
      expect(error.code).toBe('invalid_command');
      return (error.message as string).split('e.g. ')[1] ?? '';
    };
    const [one, many] = [await exampleOf('fight'), await exampleOf('fights')];
    const lines = await run(engine, [one, many, 'fight {not json', 'fights 3', 'fight {"agents":[]}']);
    const report = parse(lines[0]).value;
    expect(report.record.attacks.length).toBeGreaterThan(0);
    expect(parse(lines[1]).value.fought).toBe(100);
    expect(lines.slice(2).map((line) => parse(line).error.code)).toEqual([
      'invalid_command',
      'invalid_command',
      'invalid_input',
    ]);
    const [again] = await run(engine, [`fight ${report.setupSeed}`]);
    expect(parse(again).value).toEqual(report);
    // The readable form carries the whole result, with every attack.
    const [readable] = await run(engine, [one], false);
    expect(readable).toContain('attacks:');
  });

  it('has Missions settled quickly where a command says "settled": those of Autopilot, or one of the player', async () => {
    const engine = await start(new MemoryStorage());
    const asked: unknown[] = [];
    const { session } = engine;
    const watched: Engine = {
      ...engine,
      session: {
        ...session,
        autopilot: {
          ...session.autopilot,
          engage: (id, limit, options) => {
            asked.push([limit, options]);
            return session.autopilot.engage(id, limit, options);
          },
        },
      },
    };
    await run(watched, ['engage basic turns 3 settled', 'auto basic turn settled', 'auto basic single']);
    expect(asked).toEqual([
      [{ kind: 'turnAdvancements', count: 3 }, { settlesQuickly: true }],
      [{ kind: 'turnActions' }, { settlesQuickly: true }],
      [{ kind: 'singleAction' }, { settlesQuickly: false }],
    ]);
    const [, refused] = await run(engine, ['new settled', 'next mission-99 settled']);
    expect(parse(refused).error.reason).toBe('unknown_mission');
  });

  it('prints the whole result in both Output forms', async () => {
    const engine = await start(new MemoryStorage());
    await run(engine, ['new forms']);
    const [json] = await run(engine, ['agents']);
    const [text] = await run(engine, ['agents'], false);
    const agents = parse(json).value as Record<string, unknown>[];
    expect(agents).toHaveLength(ok(engine.player.queries.getCurrentLiveWorldState()).agents.length);
    // Every scalar of every Agent appears in the readable form, under its own key.
    for (const agent of agents) {
      for (const [key, value] of Object.entries(agent)) {
        if (value === null || typeof value !== 'object') {
          expect(text).toContain(
            `${key}: ${value === null ? '-' : String(value as string | number | boolean)}`,
          );
        }
      }
    }
  });

  it('reports a Compendium article in its resolved form, in both Output forms, and looks up an Article term', async () => {
    const engine = await start(new MemoryStorage());
    await run(engine, ['new compendium']);
    const [json, term, none] = await run(engine, ['articles', 'term Combat rating', 'term no such term']);
    // CLI, Output forms: exactly what the engine API returns: the text, the inserted values, and the Article links.
    expect(parse(json).value).toEqual(ok(engine.player.queries.getCompendiumArticles()));
    const exhaustion = (parse(json).value as Record<string, any>[]).find(
      (article) => article['id'] === 'mechanics_exhaustion',
    )!;
    const segments = [
      ...exhaustion['body'],
      ...exhaustion['formulas'].flatMap((row: Record<string, any>) => [...row['label'], ...row['text']]),
    ] as { kind: string; text: string; article?: string }[];
    expect(segments.some((segment) => segment.kind === 'value')).toBe(true);
    expect(segments.find((segment) => segment.kind === 'link')?.article).toMatch(/^[a-z_]+$/);
    expect(segments.map((segment) => segment.text).join('')).not.toMatch(/[{}]/);
    expect(parse(term)).toMatchObject({ command: 'term', ok: true, value: 'mechanics_combat_rating' });
    expect(parse(none)).toMatchObject({ command: 'term', ok: true, value: null });
    // The readable form gives the same segments, as a table of each segment's kind, text, and linked article.
    const [text] = await run(engine, ['articles'], false);
    expect(text).toContain('id: mechanics_exhaustion');
    expect(text).toMatch(/^\s+kind\s+text\s+article$/m);
    expect(text).toMatch(/^\s+link\s+Agent\s+mechanics_agents$/m);
    expect(text).toMatch(/^\s+value\s+\d+$/m);
  });

  it('ends a Turn by the Missions that somebody played, and redoes one that was auto-resolved', async () => {
    const engine = await start(new MemoryStorage());
    await run(engine, ['select showcase', 'new s']);
    const { missionSites, agents } = ok(engine.player.queries.getCurrentLiveWorldState());
    const site = missionSites.find(({ lifecycle }) => lifecycle === 'Active')!.id;
    const agent = agents.find(({ deployable }) => deployable)!.id;
    const [deployed, told] = await run(engine, [`deploy ${site} ${agent}`, 'combats']);
    expect(parse(deployed).ok).toBe(true);
    const [combat] = parse(told).value;
    const how = `${combat.mission} ${combat.setupSeed}`;

    const played = await run(engine, [
      `next ${combat.mission}`,
      `next ${how}`,
      'redoable',
      `redomission ${how}`,
    ]);
    expect(parse(played[0]).error.code).toBe('invalid_command');
    expect(parse(played[1]).ok).toBe(true);
    expect(parse(played[2]).value).toEqual([]);
    expect(parse(played[3]).error.code).toBe('no_target');

    const resolved = await run(engine, ['back', 'next', 'redoable', `redomission ${how}`]);
    expect(resolved.map((line) => parse(line).ok)).toEqual([true, true, true, true]);
    expect(parse(resolved[2]).value).toEqual([combat]);
  });

  it('reaches the New-Campaign setup and an Autopilot engagement while it runs', async () => {
    const engine = await start(new MemoryStorage());
    const lines = await run(engine, ['setup', 'new reach', 'engage basic turns 50']);
    expect(parse(lines[0]).ok).toBe(true);
    const engagement = parse(lines[2]).value.engagementId as string;
    const after = await run(engine, [
      `autostatus ${engagement}`,
      `disengage ${engagement}`,
      `wait ${engagement}`,
    ]);
    expect(parse(after[0]).ok).toBe(true);
    expect(parse(after[1]).ok).toBe(true);
    expect(parse(after[2]).value.reason).toBeDefined();
  });
});
