import type { ActionRecord, ShellState } from '../rules.ts';
import type { SavedCampaign } from '../timeline/campaign-runtime.ts';
import type { SaveHeader, SaveKind } from './storage.ts';

/** The Save size limit: 100 MiB; see SAVES, Save size limit. */
export const SAVE_SIZE_LIMIT_BYTES = 100 * 1024 * 1024;

/**
 * SAVES, Save format: this Game build's Save format. A Game build loads a Campaign save of its own Save format,
 * whichever Game build wrote it; see SAVES, Game build compatibility. Bump it whenever loading a Campaign save of the
 * previous one would not give the saved World state, and regenerate the golden save with
 * `npm run saves:golden`; the golden save test fails until both are done.
 */
export const SAVE_FORMAT = 18;

/**
 * The Save format of a Campaign save whose header records none: such headers were written before headers kept it,
 * by Game builds of Save format 18 or earlier. An earlier one is listed as accepted and fails when loaded.
 */
const UNRECORDED_HEADER_FORMAT = 18;

/** SAVES, Listing Campaign saves: whether this Game build rejects a Campaign save, judged from its header alone. */
export function rejectsHeader(header: SaveHeader): boolean {
  return (header.format ?? UNRECORDED_HEADER_FORMAT) !== SAVE_FORMAT;
}

/** Encoded Turn-start states, reused while the same Turn-start state is written again. */
const turnStartCache = new WeakMap<object, string>();

function encodeTurnStart(state: object): string {
  let text = turnStartCache.get(state);
  if (text === undefined) {
    text = JSON.stringify(state);
    turnStartCache.set(state, text);
  }
  return text;
}

/** The body of a Campaign save: one JSON text. */
export function encodeSave<S extends ShellState>(header: SaveHeader, saved: SavedCampaign<S>): string {
  const rest = JSON.stringify({
    pastStamps: saved.pastStamps,
    entries: saved.entries,
    stamps: saved.stamps,
    position: saved.position,
    configuration: saved.configuration,
  });
  const head = JSON.stringify({
    format: SAVE_FORMAT,
    gameBuild: header.gameBuild,
    saveId: header.saveId,
    campaignId: header.campaignId,
    campaignName: header.campaignName ?? '',
    kind: header.kind,
    writtenAt: header.writtenAt,
  });
  return `${head.slice(0, -1)},"turnStart":${encodeTurnStart(saved.turnStart)},${rest.slice(1)}`;
}

/** The size of a text in bytes when written as UTF-8. */
export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

export interface DecodedSave<S extends ShellState> {
  readonly campaignId: string;
  /** Empty for a Campaign save written before the Campaign name was kept. */
  readonly campaignName: string;
  readonly saveId: string;
  readonly kind: SaveKind;
  readonly writtenAt: string;
  readonly saved: SavedCampaign<S>;
}

export type DecodeFailure = 'incompatible_game_build' | 'corrupt_campaign_save';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isConfiguration(value: unknown): value is Readonly<Record<string, number>> {
  return isRecord(value) && Object.values(value).every((item) => typeof item === 'number');
}

function isActionRecord(value: unknown): value is ActionRecord {
  return (
    isRecord(value) &&
    (value['surface'] === 'player' || value['surface'] === 'developer') &&
    typeof value['name'] === 'string' &&
    'args' in value &&
    (value['configuration'] === undefined || isConfiguration(value['configuration']))
  );
}

const KINDS: readonly string[] = [
  'manual',
  'currentAutosave',
  'turnEndAutosave',
  'autopilotAutosave',
  'engagementAutosave',
  'disengagementAutosave',
  'furthestProgressAutosave',
];

/**
 * Reads the body of a Campaign save, or says why the Game build does not load it: SAVES, Game build compatibility
 * accepts any Game build's Campaign save of this Save format. A Campaign save written before Autopilot memory was
 * removed also holds `memoryBase` and `memoryWrites`, which are ignored, and holds no `configuration`, so its
 * Campaign configuration is that of its saved World state; it loads.
 */
export function decodeSave<S extends ShellState>(
  body: string,
  isCampaignState: (value: unknown) => value is S,
): DecodedSave<S> | DecodeFailure {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return 'corrupt_campaign_save';
  }
  if (!isRecord(parsed) || typeof parsed['gameBuild'] !== 'string' || typeof parsed['format'] !== 'number') {
    return 'corrupt_campaign_save';
  }
  if (parsed['format'] !== SAVE_FORMAT) {
    return 'incompatible_game_build';
  }
  const {
    campaignId,
    campaignName,
    saveId,
    kind,
    writtenAt,
    pastStamps,
    turnStart,
    entries,
    stamps,
    position,
    configuration,
  } = parsed;
  if (
    typeof campaignId !== 'string' ||
    !(campaignName === undefined || typeof campaignName === 'string') ||
    typeof saveId !== 'string' ||
    typeof kind !== 'string' ||
    !KINDS.includes(kind) ||
    typeof writtenAt !== 'string' ||
    !isStringArray(pastStamps) ||
    !isStringArray(stamps) ||
    !Array.isArray(entries) ||
    !entries.every(isActionRecord) ||
    typeof position !== 'number' ||
    !Number.isSafeInteger(position) ||
    position < 0 ||
    position > entries.length ||
    stamps.length !== entries.length + 1 ||
    !(configuration === undefined || isConfiguration(configuration)) ||
    !isCampaignState(turnStart)
  ) {
    return 'corrupt_campaign_save';
  }
  return {
    campaignId,
    campaignName: campaignName ?? '',
    saveId,
    kind: kind as SaveKind,
    writtenAt,
    saved:
      configuration === undefined
        ? { pastStamps, turnStart, entries, stamps, position }
        : { pastStamps, turnStart, entries, stamps, position, configuration },
  };
}

/** The stamps of every World state from creation up to the saved one, read from a Campaign save body. */
export function lineOfSave(body: string): string[] | null {
  try {
    const parsed: unknown = JSON.parse(body);
    if (!isRecord(parsed)) {
      return null;
    }
    const { pastStamps, stamps, position } = parsed;
    if (!isStringArray(pastStamps) || !isStringArray(stamps) || typeof position !== 'number') {
      return null;
    }
    return [...pastStamps, ...stamps.slice(0, position + 1)];
  } catch {
    return null;
  }
}
