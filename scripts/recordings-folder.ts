/**
 * TREC, Folder: the Tactical recordings that the game wrote into a folder of this computer, and how a command names one
 * of them, or a moment of one: by the number of a Flag in the list of `npm run ai:flag`, by the end of its identifier,
 * or by a link that was copied in the game. A Tactical combat of the Autopilot simulator is named as there, e.g.
 * `k3f9-7/12`; see `autopilot-files.ts`.
 *
 * The folder is the one that the option `--folder` names, else the one of the environment variable `GAME_V5_RECORDINGS`,
 * else `tactical_recordings` in the folder of the game in the Game designer's OneDrive, beside the Benchmark records. The
 * game cannot tell where the folder is that was chosen in it, since a browser keeps that to itself.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { TIME_UNIT } from '../src/engine/index.ts';
import { recordingInFile } from '../src/simulators/recordings/recording-file.ts';
import { isRecordingFile } from '../src/simulators/recordings/recording-name.ts';
import {
  recordingOfAddress,
  type Flag,
  type TacticalRecording,
} from '../src/simulators/recordings/recording.ts';
import { suiteAskedBy } from '../src/simulators/tactics/test-address.ts';
import { keptNamed, namesCombat, recordingOfCombat, seenKept } from './autopilot-files.ts';
import { FOLDER_VARIABLE, folderHere } from './folder-here.ts';

/** A Tactical recording that a command reads, with what was seen of it, compressed, where that is there. */
export interface RecordingRead {
  readonly recording: TacticalRecording;
  readonly seen: Uint8Array<ArrayBuffer> | null;
  /** What a Tactical combat of the Autopilot simulator is named by, e.g. "k3f9-7/12". */
  readonly combat?: string;
}

/** A moment of a Tactical recording, and the Flag that marks it, where one does. */
export interface NamedMoment extends RecordingRead {
  readonly time: number;
  readonly flag: Flag | null;
}

export function recordingsFolder(named?: string): string {
  const folder = folderHere(named);
  if (folder === null) {
    throw new Error(
      `There is no folder ${named ?? 'for the Tactical recordings'} here. Name the one that was chosen in the Simulators ` +
        `dialog of the game with --folder <folder> or ${FOLDER_VARIABLE}.`,
    );
  }
  return folder;
}

/** When something last happened to a Tactical recording: when it was fought, or when its newest Flag was set. */
const touched = ({ begun, flags }: TacticalRecording): string =>
  [begun, ...flags.map(({ set }) => set)].reduce((last, time) => (time > last ? time : last));

/** The Flags of a Tactical recording, the one set last first. */
export const newestFlags = ({ flags }: TacticalRecording): readonly Flag[] =>
  [...flags].sort((a, b) => b.set.localeCompare(a.set));

/** The Tactical recordings of a folder, the one that was fought or flagged last first, and the files it could not read. */
export function recordingsIn(folder: string): {
  readonly list: readonly RecordingRead[];
  readonly unread: readonly string[];
} {
  const list: RecordingRead[] = [];
  const unread: string[] = [];
  for (const name of readdirSync(folder).filter(isRecordingFile)) {
    const read = recordingInFile(readFileSync(join(folder, name), 'utf8'));
    if (read === null) {
      unread.push(name);
    } else {
      list.push(read);
    }
  }
  list.sort((a, b) => touched(b.recording).localeCompare(touched(a.recording)));
  return { list, unread };
}

/** Every Flag of a list in its order, by which the list numbers them from 1. */
export const flagsOf = (list: readonly RecordingRead[]): readonly NamedMoment[] =>
  list.flatMap((read) => newestFlags(read.recording).map((flag) => ({ ...read, flag, time: flag.time })));

/** The letters by which a Tactical recording is named: the last ones of its identifier. */
export const shortId = ({ id }: Pick<TacticalRecording, 'id'>): string => id.slice(id.lastIndexOf('-') + 1);

/** What a command is given to name a Tactical recording, or a Tactical combat of the Autopilot simulator. */
export const nameOfRead = ({ recording, combat }: RecordingRead): string => combat ?? shortId(recording);

/** The one Tactical recording of a list whose identifier ends with some letters. */
function namedRecording(name: string, list: readonly RecordingRead[]): RecordingRead {
  const found = list.filter(({ recording }) => recording.id.endsWith(name));
  if (found[0] === undefined || found.length > 1) {
    throw new Error(
      found.length === 0
        ? `No Tactical recording of the folder is named ${name}.`
        : `${name} may be ${found.map(({ recording }) => recording.id).join(' or ')}. Name the whole of it.`,
    );
  }
  return found[0];
}

/** A moment by the time of a Tactical recording; the Flag is the one of that very time. */
const momentAt = (read: RecordingRead, time: number): NamedMoment => ({
  ...read,
  time: Math.min(time, read.recording.time),
  flag: read.recording.flags.find((flag) => flag.time === time) ?? null,
});

/** The Tactical recording that a link holds, or the one of the folder whose identifier ends with some letters. */
export function recordingNamed(name: string, folder?: string): TacticalRecording {
  const needsFolder = !name.includes('#') || namesCombat(name);
  const own = needsFolder ? recordingsFolder(folder) : null;
  return momentNamed(name, own === null || namesCombat(name) ? [] : recordingsIn(own).list, own).recording;
}

/** The time that a name gives in Time Units, in Ticks. */
function ticksOf(time: string): number {
  const ticks = Math.round(Number(time) * TIME_UNIT);
  if (!(ticks >= 0)) {
    throw new Error(`${time} is no time in Time Units, e.g. 57.5.`);
  }
  return ticks;
}

/** What a name says: a moment of a Tactical recording, or a whole one, which has no time. */
type NamedRead = NamedMoment | (RecordingRead & { readonly time: null });

/** What a name says, without what was seen of a Combat of the Autopilot simulator. */
function readNamed(name: string, list: readonly RecordingRead[], folder: string | null): NamedRead {
  if (suiteAskedBy(name) !== null) {
    throw new Error('That is a fight of the Tactical AI tests. `npm run ai:look -- "<link>"` tells of it.');
  }
  if (namesCombat(name) && folder !== null) {
    const [called = '', at] = name.includes('#') ? [name] : name.split('@');
    const { combat } = keptNamed(folder, called);
    if (combat !== null) {
      const read = { recording: recordingOfCombat(combat), seen: null, combat: combat.shortName };
      return at === undefined ? { ...read, time: null } : momentAt(read, ticksOf(at));
    }
  }
  if (name.includes('#')) {
    const link = recordingOfAddress(name.slice(name.indexOf('#')));
    if (link.kind !== 'recording') {
      throw new Error('The link names no recorded fight, or it is damaged, e.g. cut off at its end.');
    }
    const { recording, time } = link;
    const own = list.find((read) => read.recording.id === recording.id) ?? null;
    // The link holds no more than the setup and the Flags; the file of the folder also holds what was seen.
    return momentAt(own !== null && own.recording.time >= time ? own : { recording, seen: null }, time);
  }
  if (/^\d{1,3}$/.test(name)) {
    const flagged = flagsOf(list)[Number(name) - 1];
    if (flagged === undefined) {
      throw new Error(`The folder has no Flag ${name}; it has ${flagsOf(list).length}.`);
    }
    return flagged;
  }
  const [id = '', time] = name.split('@');
  const read = namedRecording(id, list);
  if (time === undefined) {
    return { ...read, time: null };
  }
  return momentAt(read, ticksOf(time));
}

/**
 * What a name says: `2` is the second Flag of the list, `k3f9@57.5` the time 57.5 TU of the Tactical recording whose
 * identifier ends with k3f9, `k3f9` the whole of it, `k3f9-7/12@57.5` that time of a Tactical combat of the Autopilot
 * simulator, and any text with a `#` a link. `folder` is the one of the list, or null where there is none.
 */
export function momentNamed(name: string, list: readonly RecordingRead[], folder: string | null): NamedRead {
  const read = readNamed(name, list, folder);
  const { combat } = read.recording;
  // What was seen of a Combat of the Autopilot simulator is kept with its run, or with its What-if.
  return read.seen !== null || combat === undefined || folder === null
    ? read
    : { ...read, seen: seenKept(folder, combat) };
}
