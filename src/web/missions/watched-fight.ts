/**
 * TRVIEW, Watching the Tactical combat of a Mission: that fight as a Tactical recording, so that it is watched as one. A
 * Turn report keeps the Tactical setup seed of the fight, from which it is fought again. Nothing here reads a browser.
 */
import { decodeTacticalSetupSeed, type CombatMap, type TacticalCombatReport } from '../../engine/index.ts';
import {
  RECORDING_FORMAT,
  shortHash,
  toldBySetup,
  type TacticalRecording,
} from '../../simulators/recordings/recording.ts';

/** ASIM, Watching a Combat: a Combat of the Autopilot simulator. */
export interface CombatOfSimulator {
  /** Its whole name, e.g. "20261228-212400-k3f9-7/12". */
  readonly name: string;
  /** The Game build that fought it, which for one of a What-if may be another than its Tactical setup seed names. */
  readonly gameBuild: string;
}

/**
 * The Tactical recording of a Mission's Tactical combat, or null where it was never fought, i.e. in the Prologue.
 * `mapName` gives the name of a Combat map by its identifier.
 */
export function recordingOfMission(
  { setupSeed, time, outcome }: Pick<TacticalCombatReport, 'setupSeed' | 'time' | 'outcome'>,
  mapName: (map: string) => string,
  now: Date,
  combat: CombatOfSimulator | null = null,
): TacticalRecording | null {
  const held = setupSeed === null ? null : decodeTacticalSetupSeed(setupSeed);
  if (setupSeed === null || held === null || !held.ok) {
    return null;
  }
  const map: string | CombatMap = held.value.map;
  return {
    format: RECORDING_FORMAT,
    // The same fight has the same identifier each time, so that a browser that watches it twice keeps it once.
    id: `00000000-000000-${shortHash(setupSeed).padStart(4, '0').slice(-4)}`,
    begun: now.toISOString(),
    screen: 'combatSimulator',
    ground: typeof map === 'string' ? mapName(map) : map.name,
    setup: setupSeed,
    ...toldBySetup(held.value),
    ...(combat === null ? {} : { combat: combat.name, gameBuild: combat.gameBuild }),
    time,
    mark: '',
    outcome,
    flags: [],
    findings: null,
    otherwise: null,
  };
}
