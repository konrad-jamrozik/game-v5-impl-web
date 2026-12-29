/**
 * Tests of TREC, Tactical Recordings, on the modules that decide them without a page: which Tactical recordings are kept,
 * what one still tells where this Game build fights its Tactical combat otherwise, which links are refused, and how
 * everybody stands in a Cut-out; and of TRVIEW, on the one that the Tactical combat of a Mission is watched as. That a
 * Flag and its link lead back to their moment is checked in `e2e/recordings.spec.ts`.
 */
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  COMBAT_MODES,
  decodeTacticalSetupSeed,
  encodeTacticalSetupSeed,
  fightAgain,
  tacticalSetupSeedOf,
  type CombatMode,
  type TacticalCombatState,
} from '../../src/engine/index.ts';
import { TacticalRunner } from '../../src/web/tactical-combat/tactical-runner.ts';
import { rowsOfTeam, tacticalSetupOf, withRowValue } from '../../src/web/tactical-combat/team-rows.ts';
import { recordingOfMission } from '../../src/web/missions/watched-fight.ts';
import { setUpAgain, teamsOfSetup } from '../../src/web/recordings/fight-again.ts';
import { openedOfAddress } from '../../src/web/recordings/opening.ts';
import { recordingInFile } from '../../src/simulators/recordings/recording-file.ts';
import { recordingAddress, type TacticalRecording } from '../../src/simulators/recordings/recording.ts';
import {
  otherwiseFrom,
  seenAsOf,
  seenOf,
  type Fields,
  type Seen,
} from '../../src/simulators/recordings/seen.ts';
import { inputsOfFight, statesSeen } from '../../src/web/recordings/states-seen.ts';
import { nextStretch, playedOut } from '../../src/web/recordings/play-out.ts';
import { isAsRecorded, workedOut } from '../../src/web/recordings/work-out.ts';
import { cutOutOf } from '../../src/web/tactics/cut-out.ts';
import { drillBeginInputs, drillPlaceInputs, drillSetup } from '../../src/web/tactics/drills.ts';
import { openArena, type Arena } from '../../src/web/tactics/test-fights.ts';
import { ok } from '../helpers/engine.ts';

/** The Tactical combat of two teams of the Game build on its smallest Combat map, right after Begin. */
function begun({ tools, content, maps }: Arena, seed: string, mode: CombatMode): TacticalCombatState {
  const sideOf = (team: string) => ({ team, rows: rowsOfTeam(content, team) });
  const teams = { agents: sideOf('field_team'), enemies: sideOf('patrol_team') };
  const map = maps.find(({ id }) => id === 'compound')!;
  const placed = ok(tools.startTacticalCombat(tacticalSetupOf(content, map, teams, { seed, mode })));
  return ok(tools.applyTacticalInput(placed, { kind: 'begin' }));
}

const textOf = (state: TacticalCombatState): string =>
  encodeTacticalSetupSeed(ok(tacticalSetupSeedOf(state)));

/** A Tactical recording with one Flag, by its Tactical setup seed. */
const recordingAs = (setup: string): TacticalRecording => ({
  format: 1,
  id: '20261227-074213-k3f9',
  begun: '2026-12-27T15:42:13.000Z',
  screen: 'combatSimulator',
  ground: 'Compound',
  setup,
  gameBuild: ok(decodeTacticalSetupSeed(setup)).gameBuild,
  mode: 'turnBased',
  seed: 'link',
  sides: { agents: [], enemies: [] },
  time: 900,
  mark: 'abc',
  outcome: null,
  flags: [
    {
      set: '2026-12-27T15:43:00.000Z',
      time: 423,
      note: 'Why does “Łukasz” + 1 walk & wait?',
      selected: ['agents-2', 'agents-1'],
      camera: { targetX: 10, targetZ: 12.5, azimuth: 0.78, viewHeight: 14 },
      mark: 'def',
    },
  ],
  findings: null,
  otherwise: null,
});

/** A folder on the disk as a browser gives it, with what the browser says to writing into it. */
class FolderPlayed {
  readonly name = 'tactical_recordings';
  readonly files: Record<string, string> = {};
  allowed: PermissionState = 'granted';
  answer: PermissionState = 'granted';
  isGone = false;

  queryPermission() {
    return Promise.resolve(this.allowed);
  }

  requestPermission() {
    this.allowed = this.answer;
    return Promise.resolve(this.allowed);
  }

  getFileHandle(name: string) {
    const write = (text: string) => {
      this.files[name] = text;
      return Promise.resolve();
    };
    return this.isGone
      ? Promise.reject(new Error('There is no such folder.'))
      : Promise.resolve({ createWritable: () => Promise.resolve({ write, close: () => Promise.resolve() }) });
  }
}

/** What everybody can see of the Combatants of a state. */
const seenIn = ({ combatants }: TacticalCombatState) =>
  combatants.map(({ name, tile, facing, kneeling, condition, healthHundredths, magazine }) => ({
    ...{ name, tile, facing, kneeling, condition, healthHundredths, magazine },
  }));

/** What had happened by a state, as its Tactical log tells it. */
const happenedIn = ({ log }: TacticalCombatState) => log.map(({ time, kind }) => ({ time, kind }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('TREC: Tactical recordings', () => {
  it('keeps the last 50 fights by themselves, and an older one as long as it has a Flag', async () => {
    const factory = new IDBFactory();
    vi.stubGlobal('indexedDB', factory);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 27) });
    const { FightRecorder } = await import('../../src/web/recordings/fight-recorder.ts');
    const { deleteFlag, openRecordings, recordingWith, writeNote } =
      await import('../../src/web/recordings/recordings.ts');
    const { RecordingStore } = await import('../../src/web/recordings/recording-store.ts');
    const arena = await openArena();
    const recorder = new FightRecorder(() => ({ screen: 'combatSimulator', ground: 'Compound' }));
    for (let course = 0; course < 53; course += 1) {
      const combat = ok(arena.tools.advanceTacticalCombat(begun(arena, `${course}`, 'turnBased'), 1));
      recorder.follow({ course, combat, over: false, byItself: true });
      if (course === 1) {
        recorder.flag(combat, { selected: ['agents-1'], camera: null });
      }
      vi.advanceTimersByTime(60_000);
      vi.setSystemTime(Date.now() + 60_000);
    }
    recorder.end();
    const kept = async (): Promise<readonly TacticalRecording[]> => {
      await openRecordings();
      return new RecordingStore(factory).all();
    };
    const newest = Array.from({ length: 50 }, (_, place) => `${52 - place}`);
    const list = await kept();
    expect(list.map(({ seed }) => seed)).toEqual([...newest, '1']);
    const flagged = list.at(-1)!;
    const { set } = flagged.flags[0]!;
    // A note stays that is written while a screen reads the list anew.
    const opening = openRecordings();
    writeNote(flagged.id, set, 'Why?');
    await opening;
    expect(recordingWith(flagged.id)?.flags[0]?.note).toBe('Why?');
    deleteFlag(flagged.id, set);
    expect((await kept()).map(({ seed }) => seed)).toEqual(newest);
  });

  it('writes into the folder once it may, and until then keeps in the browser what the folder lacks', async () => {
    vi.resetModules();
    const factory = new IDBFactory();
    const folder = new FolderPlayed();
    vi.stubGlobal('indexedDB', factory);
    vi.stubGlobal('showDirectoryPicker', () => Promise.resolve(folder));
    const { askForFolder, keepRecording, openRecordings, writeNote } =
      await import('../../src/web/recordings/recordings.ts');
    const { RecordingStore } = await import('../../src/web/recordings/recording-store.ts');
    const recording = recordingAs(textOf(begun(await openArena(), 'folder', 'turnBased')));
    keepRecording(recording);
    const note = (text: string): void => {
      writeNote(recording.id, recording.flags[0]!.set, text);
    };
    /** The note as the browser and the folder hold it. */
    const notes = async () => {
      await openRecordings();
      const kept = await new RecordingStore(factory).all();
      const files = Object.values(folder.files).map((text) => recordingInFile(text)?.recording);
      return [kept, files].map((list) => list.map((each) => each?.flags[0]?.note).join());
    };
    note('No folder yet');
    expect(await notes()).toEqual(['No folder yet', '']);
    await askForFolder(true);
    expect(await notes()).toEqual(['No folder yet', 'No folder yet']);
    // After the page is loaded again, the browser wants to be asked, and only a press of the user may ask it.
    folder.allowed = 'prompt';
    note('Asked first');
    expect(await notes()).toEqual(['Asked first', 'No folder yet']);
    folder.answer = 'denied';
    await askForFolder(false);
    expect(await notes()).toEqual(['Asked first', 'No folder yet']);
    folder.answer = 'granted';
    await askForFolder(false);
    expect(await notes()).toEqual(['Asked first', 'Asked first']);
    // The folder is moved away, and back.
    folder.isGone = true;
    note('Moved');
    expect(await notes()).toEqual(['Moved', 'Asked first']);
    folder.isGone = false;
    expect(await notes()).toEqual(['Moved', 'Moved']);
    // Where the browser refuses to store it, the folder holds it all the same.
    vi.spyOn(RecordingStore.prototype, 'keep').mockRejectedValueOnce(new Error('The storage is full.'));
    note('Refused');
    expect(await notes()).toEqual(['Moved', 'Refused']);
  });

  it.each(COMBAT_MODES)(
    'shows a fight as it was, also where this Game build fights it otherwise or no longer takes a part of it, %s',
    async (mode) => {
      const arena = await openArena();
      const { tools, pieces } = arena;
      const was = ok(decodeTacticalSetupSeed(textOf(begun(arena, 'as it was', mode))));
      const worked = ok(workedOut(encodeTacticalSetupSeed(was), 903));
      const seen = seenOf(worked.seen)!;
      const end = worked.state.time;
      // On another seed the fight goes otherwise, as it does by the rules of another Game build.
      const now = { ...was, seed: 'as it is now' };
      const other = ok(fightAgain(now, { until: end, trace: true }));
      expect(otherwiseFrom(seen, worked.state)).toBeNull();
      expect(otherwiseFrom(seen, other)).toBeLessThan(end);
      const then = [0, 152, 700, end].map((time) => ({
        time,
        state: ok(fightAgain(was, { until: seenAsOf(time, end) })),
      }));
      // A value of one field that this Game build knows no more.
      const strange: Seen = {
        ...seen,
        moments: seen.moments.map(([time, whole, changed]) => [
          time,
          whole,
          changed.map(([place, news]): [number, Fields] => [
            place,
            'stance' in news ? { ...news, stance: 'a Stance of old' } : news,
          ]),
        ]),
      };
      for (const told of [seen, strange]) {
        const states = statesSeen(tools, pieces, now, told, end)!;
        for (const { time, state } of then) {
          const shown = states(time);
          expect(seenIn(shown), `${time}`).toEqual(seenIn(state));
          expect(happenedIn(shown), `${time}`).toEqual(happenedIn(state));
        }
      }
    },
  );

  it('sets up the two teams of a fight again, each Agent by the Missions behind their level', async () => {
    const { tools, content, maps } = await openArena();
    const map = maps.find(({ id }) => id === 'compound')!;
    const field = rowsOfTeam(content, 'field_team');
    const changed = field.map((row, place) =>
      withRowValue(content, withRowValue(content, row, 'missions', `${7 * place}`), 'currentHealth', '9.5'),
    );
    const veterans = { team: 'veteran_team', rows: rowsOfTeam(content, 'veteran_team') };
    const patrol = { team: 'patrol_team', rows: rowsOfTeam(content, 'patrol_team') };
    for (const teams of [
      { agents: veterans, enemies: patrol },
      { agents: { team: 'field_team', rows: changed }, enemies: patrol },
    ]) {
      const setup = tacticalSetupOf(content, map, teams, { seed: 'again', mode: 'turnBased' });
      const { setup: again } = ok(setUpAgain(tools, textOf(ok(tools.startTacticalCombat(setup)))));
      const back = teamsOfSetup(content, again, {
        agents: { team: 'field_team', rows: field },
        enemies: { team: 'every_enemy_team', rows: [] },
      })!;
      expect([back.agents.team, back.enemies.team]).toEqual([teams.agents.team, teams.enemies.team]);
      expect(tacticalSetupOf(content, map, back, { seed: 'again', mode: 'turnBased' })).toEqual(setup);
    }
  });

  it('opens a link at its moment with the Flags in it, and refuses one that is cut short', async () => {
    const arena = await openArena();
    const setup = textOf(begun(arena, 'link', 'turnBased'));
    const recording = recordingAs(setup);
    const hash = recordingAddress(recording, 423).replace(/^[^#]*/, '');
    const opened = openedOfAddress(hash);
    expect(opened).toMatchObject({
      kind: 'watch',
      time: 423,
      selected: ['agents-2', 'agents-1'],
      recording: { id: recording.id, setup, flags: recording.flags },
    });
    for (const length of [20, 200, hash.indexOf('about=') + 40]) {
      expect(openedOfAddress(hash.slice(0, length)), `${length}`).toBeTypeOf('string');
    }
  });
});

describe('TRVIEW: the Tactical combat of a Mission, watched as a Tactical recording', () => {
  const nameOf = (map: string): string => `The Combat map ${map}`;
  const setupOf = async (seed: string): Promise<string> =>
    textOf(begun(await openArena(), seed, 'simultaneous'));

  it('is the fight of its Tactical setup seed, under one identifier however often it is watched', async () => {
    const setupSeed = await setupOf('mission');
    const report = { setupSeed, time: 640, outcome: 'Won' } as const;
    const watched = recordingOfMission(report, nameOf, new Date(0));
    expect(watched).toMatchObject({
      setup: setupSeed,
      seed: 'mission',
      ground: 'The Combat map compound',
      time: 640,
      outcome: 'Won',
    });
    expect(recordingOfMission(report, nameOf, new Date(1))?.id).toBe(watched?.id);
    const other = recordingOfMission({ ...report, setupSeed: await setupOf('other') }, nameOf, new Date(0));
    expect(other?.id).not.toBe(watched?.id);
  });

  it('there is none of a Mission that was not fought, i.e. in the Prologue, or whose Tactical setup seed is damaged', async () => {
    const report = { time: 640, outcome: 'Won' } as const;
    const cutShort = (await setupOf('mission')).slice(0, 40);
    for (const setupSeed of [null, cutShort]) {
      expect(recordingOfMission({ ...report, setupSeed }, nameOf, new Date(0))).toBeNull();
    }
  });

  it('goes as it did where its time and its outcome are the same, as a Turn report keeps no mark of it', async () => {
    const report = { setupSeed: await setupOf('mission'), time: 640, outcome: 'Won' } as const;
    const watched = recordingOfMission(report, nameOf, new Date(0))!;
    const fought = { time: 640, outcome: 'Won', marks: ['abc'] } as const;
    expect(isAsRecorded(watched, fought)).toBe(true);
    expect(isAsRecorded(watched, { ...fought, time: 650 })).toBe(false);
    expect(isAsRecorded(watched, { ...fought, outcome: 'Retreated' })).toBe(false);
    expect(isAsRecorded({ ...watched, mark: 'abd' }, fought)).toBe(false);
  });
});

describe('TREC, Coming back to a fight: a fight of which only its start and its orders are kept', () => {
  it('is played out a stretch at a time to the same end as at once, and stops once nobody watches', async () => {
    const arena = await openArena();
    const first = begun(arena, 'stretches', 'simultaneous');
    const time = 600;
    const setup = ok(decodeTacticalSetupSeed(textOf(ok(arena.tools.advanceTacticalCombat(first, time)))));
    const start = ok(fightAgain(setup, { until: 0, trace: true }));
    const fight = { begun: start, inputs: inputsOfFight(setup), time, course: 1 };
    const runner = new TacticalRunner(arena.tools);
    const times: number[] = [];
    const end = await playedOut(
      runner,
      fight,
      () => false,
      async (state) => {
        times.push(state.time);
      },
    );
    expect(times.length).toBeGreaterThan(1);
    expect(times).toEqual([...new Set(times)].toSorted((a, b) => a - b));
    expect(times.at(-1)).toBe(time);
    expect(end).toEqual(ok(fightAgain(setup, { until: time, trace: true })));

    let told = 0;
    const left = await playedOut(
      runner,
      fight,
      () => told > 0,
      async () => {
        told += 1;
      },
    );
    expect(left).toBeNull();
    expect(told).toBe(1);
  });

  it('goes on by longer stretches where they take little time, and by shorter ones where they take long', () => {
    expect(nextStretch(20, 1)).toBe(40);
    expect(nextStretch(100, 250)).toBe(100);
    expect(nextStretch(100, 1000)).toBe(25);
    expect(nextStretch(1, 100_000)).toBe(1);
  });
});

describe('TREC: Cut-outs', () => {
  it.each(COMBAT_MODES)(
    'begins with everybody near the moment as they stood, were hurt, and were tired, %s',
    async (mode) => {
      const arena = await openArena();
      const { tools, content, values } = arena;
      const before = ok(tools.advanceTacticalCombat(begun(arena, 'cut out', mode), 1900));
      const [worst] = before.combatants
        .filter(({ condition }) => condition === 'ableToFight')
        .sort((a, b) => a.healthHundredths - b.healthHundredths);
      const { drill, map, from, taken } = ok(cutOutOf(before, { combatants: [worst!.id] }, arena));
      const were = [...taken.agents, ...taken.enemies];
      expect(were).toContain(worst);
      let state = ok(
        tools.startTacticalCombat(
          drillSetup(content, drill, map, { seed: '1', mode, plainView: false, values }),
        ),
      );
      const act = (inputs: ReturnType<typeof drillPlaceInputs>): void => {
        for (const input of inputs) {
          state = ok(tools.applyTacticalInput(state, input));
        }
      };
      act(drillPlaceInputs(drill, state));
      act([{ kind: 'begin' }]);
      act(drillBeginInputs(drill, state));
      const toldOf = (combatant: TacticalCombatState['combatants'][number], by = { x: 0, y: 0 }) => {
        const { name, side, tile, facing, kneeling, weapon, attributes, explosives } = combatant;
        const { healthHundredths, exhaustionHundredths, currentArmor } = combatant;
        return {
          ...{ name, side, facing, kneeling, weapon, attributes, explosives },
          ...{ healthHundredths, exhaustionHundredths, currentArmor },
          tile: { x: tile.x - by.x, y: tile.y - by.y },
        };
      };
      expect(state.combatants.map((combatant) => toldOf(combatant))).toEqual(
        were.map((combatant) => toldOf(combatant, from)),
      );
      expect(ok(tools.advanceTacticalCombat(state, 100)).time).toBe(100);
    },
  );
});
