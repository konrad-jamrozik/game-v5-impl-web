/**
 * ASIM, Keeping: the launches, the Autopilot runs, and the What-ifs that the Autopilot simulator wrote into a folder of
 * this computer, and how a command names one of them, or a Combat of one: by its short name, e.g. `k3f9-7/12` or
 * `p2w8/T7`, by its whole identifier, or by the address at which the game opens it. They lie in `autopilot_runs` within
 * the folder of the Tactical recordings; see `recordings-folder.ts`.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { constants, gunzipSync } from 'node:zlib';
import { bootstrapGdrCatalog } from '../src/gdr/index.ts';
import {
  isNamed,
  nameGiven,
  namedByAddress,
  namedByText,
  shortNameOf,
  wholeNameOf,
  type Named,
} from '../src/simulators/runs/addresses.ts';
import {
  RUNS_FOLDER,
  headInText,
  heldIn,
  keptInFile,
  type Kept,
  type KeptHead,
  type KeptKind,
} from '../src/simulators/runs/run-files.ts';
import {
  decidedBy,
  isFought,
  type CombatEnd,
  type DecidedBy,
  type Run,
  type RunCombat,
} from '../src/simulators/runs/run.ts';
import { seenFileName, seenInFile } from '../src/simulators/runs/seen-file.ts';
import { combatCalled, setupSeedOf } from '../src/simulators/runs/what-if.ts';
import { recordingOfMission } from '../src/web/missions/watched-fight.ts';
import type { TacticalRecording } from '../src/simulators/recordings/recording.ts';

/** A file of the folder, by what its name says of it. */
interface KeptFile {
  readonly name: string;
  readonly kind: KeptKind;
  readonly id: string;
}

/** The place of a run in its launch, by which its identifier ends; 0 for anything else. */
const placeIn = (id: string): number => Number(id.split('-')[3] ?? 0);
/** The time that an identifier begins with, and its letters. */
const madeIn = (id: string): string => id.split('-').slice(0, 3).join('-');

/** The files of the Autopilot simulator, those made last first, and the runs of a launch in the order of their places. */
export function filesIn(folder: string): readonly KeptFile[] {
  const own = join(folder, RUNS_FOLDER);
  return (existsSync(own) ? readdirSync(own) : [])
    .flatMap((name) => {
      const held = heldIn(name);
      return held === null ? [] : [{ name, ...held }];
    })
    .sort((a, b) => madeIn(b.id).localeCompare(madeIn(a.id)) || placeIn(a.id) - placeIn(b.id));
}

/** The files of the runs of a launch, in the order of their places. */
export const runFilesOf = (folder: string, launch: string): readonly KeptFile[] =>
  filesIn(folder).filter(({ kind, id }) => kind === 'run' && id.startsWith(`${launch}-`));

/** The runs of a launch, each reduced to what `of` takes of it as soon as it was read, since no more of them is held. */
export const runsOfLaunch = <T>(folder: string, launch: string, of: (run: Run) => T): readonly T[] =>
  runFilesOf(folder, launch).flatMap((file) => {
    const kept = readKept(folder, file);
    return kept?.kind === 'run' ? [of(kept)] : [];
  });

/** What a file holds; null where it is damaged, or of another format. */
export function readKept(folder: string, { name }: Pick<KeptFile, 'name'>): Kept | null {
  try {
    return keptInFile(gunzipSync(readFileSync(join(folder, RUNS_FOLDER, name))).toString('utf8'));
  } catch {
    return null;
  }
}

/** How much of a file is unpacked for its head, in bytes. */
const FOR_ITS_HEAD = 16_384;

/** What a file holds beside its body, which is read much faster than all of it; null as for `readKept`. */
export function readHead(folder: string, file: Pick<KeptFile, 'name'>): KeptHead | null {
  try {
    const bytes = readFileSync(join(folder, RUNS_FOLDER, file.name)).subarray(0, FOR_ITS_HEAD);
    const beginning = gunzipSync(bytes, { finishFlush: constants.Z_SYNC_FLUSH }).toString('utf8');
    return headInText(beginning) ?? readKept(folder, file);
  } catch {
    return null;
  }
}

/**
 * What was seen of a Combat from its beginning to its end, compressed, by its whole name, e.g.
 * "20261228-212400-k3f9-7/12"; null where the folder does not hold it, or no longer.
 */
export function seenKept(folder: string, wholeName: string): Uint8Array<ArrayBuffer> | null {
  const { id, combat } = namedByText(wholeName);
  const path = join(folder, RUNS_FOLDER, seenFileName(id));
  return combat === null || !existsSync(path) ? null : seenInFile(new Uint8Array(readFileSync(path)), combat);
}

/** A Combat of an Autopilot run or of a What-if. */
export interface KeptCombat {
  readonly shortName: string;
  readonly wholeName: string;
  /** The Game build that fought it, which for one of a What-if is not that of its Tactical setup seed. */
  readonly gameBuild: string;
  readonly kind: DecidedBy;
  readonly setupSeed: string;
  readonly end: CombatEnd;
  /** What the run holds of it; null for one of a What-if. */
  readonly ofRun: RunCombat | null;
}

/** What a text names: a file, and the Combat of it, where it names one. */
export interface FoundKept {
  readonly kept: Kept;
  readonly combat: KeptCombat | null;
}

/** What a text names by an address or by a name; null for an address that names nothing of the Autopilot simulator. */
const namedBy = (text: string): Named | null =>
  text.includes('#') ? namedByAddress(text.slice(text.indexOf('#'))) : namedByText(text);

/** Whether a text names a Combat of the Autopilot simulator, and not a Tactical recording. */
export const namesCombat = (text: string): boolean => (namedBy(text)?.combat ?? null) !== null;

function combatIn(kept: Kept, called: string): KeptCombat | null {
  const { id, gameBuild } = kept.head;
  const named = (combat: string) => ({
    shortName: shortNameOf({ id, combat }),
    wholeName: wholeNameOf({ id, combat }),
    gameBuild,
  });
  switch (kept.kind) {
    case 'launch':
      return null;
    case 'run': {
      const ofRun = kept.body.combats.find(({ n }) => String(n) === called);
      return ofRun === undefined
        ? null
        : {
            ...named(called),
            kind: decidedBy(kept.head),
            setupSeed: ofRun.setupSeed,
            end: ofRun.end,
            ofRun,
          };
    }
    case 'whatIf': {
      const fought = kept.body.combats.find((each) => combatCalled(each) === called.toUpperCase());
      const setupSeed = fought === undefined ? null : setupSeedOf(kept.head.setup, fought);
      return fought === undefined || setupSeed === null
        ? null
        : {
            ...named(combatCalled(fought)),
            kind: fought.kind,
            setupSeed,
            end: fought.end,
            ofRun: null,
          };
    }
  }
}

/** What a text names in the folder; it fails with what is wrong. */
export function keptNamed(folder: string, text: string): FoundKept {
  const named = namedBy(text);
  if (named === null) {
    throw new Error('The address names nothing of the Autopilot simulator.');
  }
  // The name of a launch looks like that of a What-if.
  const kinds: readonly KeptKind[] = named.kind === 'run' ? ['run'] : ['whatIf', 'launch'];
  const found = filesIn(folder).filter(({ kind, id }) => kinds.includes(kind) && isNamed(id, named));
  const [file] = found;
  if (file === undefined || found.length > 1) {
    throw new Error(
      file === undefined
        ? `${join(folder, RUNS_FOLDER)} holds nothing named ${nameGiven(named)}.`
        : `${nameGiven(named)} may be ${found.map(({ id }) => id).join(' or ')}. Name the whole of it.`,
    );
  }
  const kept = readKept(folder, file);
  if (kept === null) {
    throw new Error(
      `${file.name} is damaged, or another Game build wrote it in a way that is not read here.`,
    );
  }
  const combat = named.combat === null ? null : combatIn(kept, named.combat);
  if (named.combat !== null && combat === null) {
    throw new Error(`${nameGiven(named)} has no Combat ${named.combat}.`);
  }
  return { kept, combat };
}

/** The name of a Combat map of the Game build by its identifier. */
export const mapNameOf = (map: string): string =>
  bootstrapGdrCatalog().combatMaps.find(({ id }) => id === map)?.name ?? map;

/** A Tactical combat of the Autopilot simulator as a Tactical recording, for the commands that tell of one. */
export function recordingOfCombat({
  shortName,
  wholeName: name,
  gameBuild,
  kind,
  setupSeed,
  end,
}: KeptCombat): TacticalRecording {
  if (kind !== 'tactical') {
    throw new Error(
      isFought(kind)
        ? `${shortName} is a Quick combat, in which nobody stands anywhere. What went on in it is told by ` +
            `npm run autopilot:read -- ${shortName} --log.`
        : `${kind === 'dice' ? `Dice decided ${shortName}` : `${shortName} was settled quickly`}, so nobody fought it.`,
    );
  }
  const recording = recordingOfMission({ setupSeed, ...end }, mapNameOf, new Date(), { name, gameBuild });
  if (recording === null) {
    throw new Error(`The Tactical setup seed of ${shortName} is damaged.`);
  }
  return recording;
}
