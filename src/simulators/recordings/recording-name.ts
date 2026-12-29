/**
 * TREC, Folder: how the file of a Tactical recording is named. It loads nothing else, since the local server of the game
 * needs it, and starts before there are game data.
 */
const PREFIX = 'tactical-recording-';

export const fileNameOf = (id: string): string => `${PREFIX}${id}.json`;

/** Whether a file is named as that of a Tactical recording. */
export const isRecordingFile = (name: string): boolean => name.startsWith(PREFIX) && name.endsWith('.json');
