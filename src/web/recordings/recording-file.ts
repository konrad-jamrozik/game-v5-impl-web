/**
 * TREC, Folder: the file of a Tactical recording, which `npm run ai:flag` and whoever else has no browser read: JSON with
 * what the list tells of it first, then its Tactical setup seed, and what was seen of it, compressed, last.
 */
import { recordingOf, type TacticalRecording } from './recording.ts';

const PREFIX = 'tactical-recording-';

export const fileNameOf = (id: string): string => `${PREFIX}${id}.json`;

/** Whether a file is named as that of a Tactical recording. */
export const isRecordingFile = (name: string): boolean => name.startsWith(PREFIX) && name.endsWith('.json');

/** Bytes as Base64, and back; the engine's own is for short texts. */
const toBase64 = (bytes: Uint8Array): string => {
  const pieces: string[] = [];
  for (let from = 0; from < bytes.length; from += 0x8000) {
    pieces.push(String.fromCharCode(...bytes.subarray(from, from + 0x8000)));
  }
  return btoa(pieces.join(''));
};

const ofBase64 = (text: string): Uint8Array<ArrayBuffer> => {
  const characters = atob(text);
  const bytes = new Uint8Array(characters.length);
  for (let place = 0; place < characters.length; place += 1) {
    bytes[place] = characters.charCodeAt(place);
  }
  return bytes;
};

export function fileTextOf(recording: TacticalRecording, seen: Uint8Array | null): string {
  const { setup, ...told } = recording;
  return `${JSON.stringify({ ...told, setup, seen: seen === null ? null : toBase64(seen) }, null, 2)}\n`;
}

/** What the text of a file holds; null where it is not that of a Tactical recording. */
export function recordingInFile(text: string): {
  readonly recording: TacticalRecording;
  readonly seen: Uint8Array<ArrayBuffer> | null;
} | null {
  try {
    const value = JSON.parse(text) as { readonly seen?: unknown };
    const recording = recordingOf(value);
    return recording === null
      ? null
      : { recording, seen: typeof value.seen === 'string' ? ofBase64(value.seen) : null };
  } catch {
    return null;
  }
}
