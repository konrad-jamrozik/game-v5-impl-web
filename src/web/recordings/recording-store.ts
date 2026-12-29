/**
 * TREC, What is recorded: the Tactical recordings in the browser's IndexedDB, in a database of their own beside the
 * Game storage: each with what the list tells of it, and apart from it what was seen of it, which is larger and read
 * only where somebody watches it.
 */
import { BrowserDatabase } from '../browser-database.ts';
import type { TacticalRecording } from '../../simulators/recordings/recording.ts';

/** TREC, What is recorded: so many of the newest Tactical recordings are kept, and every one that has a Flag. */
export const RECORDINGS_KEPT = 50;

/** The newest first. */
export const newestFirst = (list: readonly TacticalRecording[]): readonly TacticalRecording[] =>
  [...list].sort((a, b) => b.begun.localeCompare(a.begun) || b.id.localeCompare(a.id));

/** Those of the Tactical recordings that are kept. */
export const keptOf = (list: readonly TacticalRecording[]): readonly TacticalRecording[] =>
  newestFirst(list).filter(({ flags }, place) => place < RECORDINGS_KEPT || flags.length > 0);

export class RecordingStore {
  private readonly database: BrowserDatabase<'recordings' | 'seen' | 'settings'>;

  constructor(factory: IDBFactory, name = 'game-v5-tactical-recordings') {
    this.database = new BrowserDatabase(factory, name, ['recordings', 'seen', 'settings']);
  }

  /** Every Tactical recording that is kept, the newest first. */
  async all(): Promise<readonly TacticalRecording[]> {
    return newestFirst((await this.database.all('recordings')) as readonly TacticalRecording[]);
  }

  /** Keeps a Tactical recording in place of the one with its identifier. */
  keep(recording: TacticalRecording): Promise<void> {
    return this.database.write(['recordings'], (of) => of('recordings').put(recording, recording.id));
  }

  /** Lets go of Tactical recordings, with what was seen of them. */
  drop(ids: readonly string[]): Promise<void> {
    return this.database.write(['recordings', 'seen'], (of) => {
      for (const id of ids) {
        of('recordings').delete(id);
        of('seen').delete(id);
      }
    });
  }

  /** What was seen of the Tactical recording with an identifier, as `packed` made it; null where none is kept. */
  async seen(id: string): Promise<Uint8Array<ArrayBuffer> | null> {
    const kept = await this.database.read('seen', id);
    return kept instanceof Uint8Array ? (kept as Uint8Array<ArrayBuffer>) : null;
  }

  /** Keeps what was seen of a Tactical recording together with what else holds of it once that is known. */
  keepSeen(recording: TacticalRecording, seen: Uint8Array<ArrayBuffer>): Promise<void> {
    return this.database.write(['recordings', 'seen'], (of) => {
      of('recordings').put(recording, recording.id);
      of('seen').put(seen, recording.id);
    });
  }

  /** What is kept beside the Tactical recordings, e.g. the folder they are written into. */
  setting(name: string): Promise<unknown> {
    return this.database.read('settings', name);
  }

  keepSetting(name: string, value: unknown): Promise<void> {
    return this.database.write(['settings'], (of) => of('settings').put(value, name));
  }
}
