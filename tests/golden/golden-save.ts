/**
 * SAVES, Game build compatibility: the golden save, a Campaign save that a Game build of the current Save format
 * wrote, kept in `golden-save.json` beside this file. The golden save test loads it with the current code and fails
 * when the result differs from what was saved, so that a change that would mis-load a Campaign save of the current
 * Save format cannot be published without a new Save format. `npm run saves:golden` writes it again.
 *
 * The golden Campaign is played with the Basic Autopilot AI for GOLDEN_TURNS Turns, on to the end of the next Turn in
 * which a Mission is resolved and somebody is on Training, so that the Turn report of the Campaign save holds both, and
 * then for the Player actions of one more Turn without its Advance turn, so that its Timeline holds Player actions to
 * replay. Writing it is not a Campaign test of CTEST: it plays 1 Campaign of few Turns and checks nothing of balance.
 * Its Missions end as `decidedAtOnce` has it, so that a change of what happens in a Tactical combat leaves the golden
 * save as it is.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createBasicAutopilotAi } from '../../src/ai/index.ts';
import { MemoryStorage, createEngine, type AutopilotLimit, type Result } from '../../src/engine/index.ts';
import { createGameRules } from '../../src/engine/game-rules.ts';
import { SAVE_FORMAT, decodeSave } from '../../src/engine/saves/encoding.ts';
import type { CampaignState } from '../../src/engine/state/types.ts';
import { fromSaved } from '../../src/engine/timeline/campaign-runtime.ts';
import { bootstrapGdrCatalog } from '../../src/gdr/index.ts';
import { decidedAtOnce } from '../helpers/fights.ts';

export const GOLDEN_SAVE_PATH = join(import.meta.dirname, 'golden-save.json');

const GOLDEN_SEED = 'golden';
const GOLDEN_TURNS = 10;

/** What `golden-save.json` holds. */
export interface GoldenSave {
  /** The Save format of the Game build that wrote `body`. */
  readonly saveFormat: number;
  /** The hash of every World state that loading `body` gave when it was written, under `canonicalHash`. */
  readonly statesHash: string;
  /** The names of the Player actions of its Timeline, for the reader. */
  readonly actions: readonly string[];
  /** The Campaign save body. */
  readonly body: string;
}

function ok<T>(result: Result<T>): T {
  if (!result.ok) {
    throw new Error(`${result.error.code}: ${result.error.message}`);
  }
  return result.value;
}

/** Plays the golden Campaign with the current code and returns its Campaign save body. */
export async function playGoldenCampaign(): Promise<string> {
  const storage = new MemoryStorage();
  let counter = 0;
  const engine = await createEngine(
    {
      storage,
      newId: () => {
        counter += 1;
        return `golden-${counter}`;
      },
      randomNumbers: (count) => Array.from({ length: count }, (_, i) => 7 + i * 13),
      now: () => Date.parse('2026-12-04T00:00:00Z'),
      fightTacticalCombats: (setupSeeds) =>
        Promise.resolve(setupSeeds.map((setupSeed) => decidedAtOnce(setupSeed))),
    },
    { autopilotAis: [createBasicAutopilotAi()] },
  );
  ok(await engine.session.campaign.create({ seed: GOLDEN_SEED }));
  const play = async (limit: AutopilotLimit): Promise<void> => {
    const { engagementId } = ok(await engine.session.autopilot.engage('basic', limit));
    ok(await engine.session.autopilot.whenDisengaged(engagementId));
  };
  const { actions, queries } = engine.player;
  /** Gives an Assignment to the first Agent who can take it. */
  const assignOne = async (assignment: 'Training' | 'Contracting' | 'Standby'): Promise<void> => {
    for (const agent of ok(queries.getCurrentLiveWorldState()).agents) {
      if ((await actions.assignAgents([agent.id], assignment)).ok) {
        break;
      }
    }
  };
  const reportHoldsBoth = (): boolean => {
    const report = ok(queries.getTurnReport());
    return report !== null && report.tacticalCombats.length > 0 && report.training.length > 0;
  };
  await play({ kind: 'turnAdvancements', count: GOLDEN_TURNS });
  while (!reportHoldsBoth()) {
    await play({ kind: 'turnActions' });
    await assignOne('Training');
    ok(await actions.advanceTurn());
  }
  await play({ kind: 'turnActions' });
  // Player actions of several kinds in the Turn the Campaign save stops in, whatever the Autopilot AI did in it, so
  // that loading replays them. One that the World state does not allow is left out.
  await actions.hireAgents(1);
  for (const ammoType of bootstrapGdrCatalog().ammoTypes.keys()) {
    await actions.buyItems([{ id: ammoType, count: 10 }]);
  }
  for (const assignment of ['Training', 'Contracting', 'Standby'] as const) {
    await assignOne(assignment);
  }
  const { saveId } = ok(await engine.session.saves.save());
  const save = storage.saves.get(saveId);
  if (save === undefined) {
    throw new Error('The golden Campaign save was not written.');
  }
  return save.body;
}

/** JSON text with the keys of every object sorted, so that it does not depend on the order Properties were set in. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function canonicalHash(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

/** What loading a Campaign save body gives with the current code. */
export interface Loaded {
  readonly saveFormat: number;
  /** Every World state of the Timeline: the Turn-start state and one per Player action, replayed. */
  readonly states: readonly CampaignState[];
  readonly turnStart: CampaignState;
  readonly actions: readonly string[];
}

/** Loads a Campaign save body as `session.saves.load` does, without Game storage. */
export function loadBody(body: string): Loaded {
  const rules = createGameRules(bootstrapGdrCatalog());
  const saveFormat = (JSON.parse(body) as { format: number }).format;
  const decoded = decodeSave(body, (value): value is CampaignState => rules.isCampaignState(value));
  if (typeof decoded === 'string') {
    throw new Error(`The golden save does not decode: ${decoded}.`);
  }
  const campaign = fromSaved(decoded.campaignId, decoded.saved, rules);
  if ('rejected' in campaign) {
    throw new Error(
      `Replaying the golden save rejects a Player action: ${campaign.code}: ${campaign.message}`,
    );
  }
  const broken = campaign.states.flatMap((state) => rules.checkInvariants(state));
  if (broken.length > 0) {
    throw new Error(`The golden save loads into World states that break invariants: ${broken.join('; ')}`);
  }
  return {
    saveFormat,
    states: campaign.states,
    turnStart: decoded.saved.turnStart,
    actions: decoded.saved.entries.map((entry) => entry.name),
  };
}

export function statesHash(loaded: Loaded): string {
  return canonicalHash(loaded.states);
}

/** An Instance ID or other identifier used as a key, e.g. `agent-12`, stands for every key of its kind. */
function shapeKey(key: string): string {
  return /^[a-z][a-z0-9_]*(-[a-z0-9_]+)*-\d+$/.test(key) || /^\d+$/.test(key) ? '<id>' : key;
}

function kindOf(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  return Array.isArray(value) ? 'array' : typeof value;
}

/**
 * The shape of a value: each path from the root to a value, with array items and identifier keys merged, mapped to
 * the kinds of value found there, e.g. `world.current.agents[].<id>.health` to `number`.
 */
export function shapeOf(value: unknown): Map<string, Set<string>> {
  const shape = new Map<string, Set<string>>();
  const visit = (item: unknown, path: string): void => {
    const kinds = shape.get(path) ?? new Set<string>();
    kinds.add(kindOf(item));
    shape.set(path, kinds);
    if (Array.isArray(item)) {
      for (const element of item) {
        visit(element, `${path}[]`);
      }
    } else if (typeof item === 'object' && item !== null) {
      for (const [key, child] of Object.entries(item)) {
        if (child !== undefined) {
          visit(child, `${path}.${shapeKey(key)}`);
        }
      }
    }
  };
  visit(value, '$');
  return shape;
}

/**
 * The paths that the current code writes and the golden save lacks, or holds with another kind of value: what a
 * Game build of the current code would expect and not find when loading a Campaign save of the golden save's Save
 * format.
 */
export function missingShape(current: Map<string, Set<string>>, saved: Map<string, Set<string>>): string[] {
  const missing: string[] = [];
  for (const [path, kinds] of current) {
    const savedKinds = saved.get(path);
    if (savedKinds === undefined) {
      missing.push(`${path} is missing`);
      continue;
    }
    // A path that is sometimes null, e.g. an optional reference, may be null in one save and set in the other.
    const unexpected = [...kinds].filter(
      (kind) => kind !== 'null' && !savedKinds.has(kind) && !savedKinds.has('null'),
    );
    if (unexpected.length > 0) {
      missing.push(
        `${path} holds ${[...savedKinds].join('|')}, the current code writes ${[...kinds].join('|')}`,
      );
    }
  }
  return missing;
}

export function readGoldenSave(): GoldenSave {
  return JSON.parse(readFileSync(GOLDEN_SAVE_PATH, 'utf8')) as GoldenSave;
}

/** Plays the golden Campaign and writes `golden-save.json` from it. */
export async function writeGoldenSave(): Promise<GoldenSave> {
  const body = await playGoldenCampaign();
  const loaded = loadBody(body);
  const golden: GoldenSave = {
    saveFormat: SAVE_FORMAT,
    statesHash: statesHash(loaded),
    actions: loaded.actions,
    body,
  };
  writeFileSync(GOLDEN_SAVE_PATH, `${JSON.stringify(golden, null, 2)}\n`);
  return golden;
}
