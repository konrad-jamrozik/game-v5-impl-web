/**
 * CSCR, Missions dialog: what it tells of each Deployed Mission while the Turn ends, read from what the Tactical combat of
 * the Mission is fought from and from how that fight stands. Pure presentation; no gameplay rule.
 */
import {
  TIME_UNIT,
  decodeTacticalSetupSeed,
  type CombatOutcome,
  type CurrentLiveWorldStateView,
  type MissionCombat,
  type Side,
} from '../../engine/index.ts';
import { TIME_UNITS_A_SECOND } from '../tactical-combat/combat-model.ts';
import { groupDigits } from '../format.ts';
import { missionSiteTitle, type MissionSiteTitle } from '../mission-gains.ts';
import { outOfTheFight, type Standing } from './fight-look.ts';

/** A Mission whose Tactical combat is still to be fought, or can be fought anew. */
export interface MissionAhead extends MissionCombat {
  readonly title: MissionSiteTitle;
  /** The identifier of its Combat map. */
  readonly map: string;
  /** Who fights on each side, by name, in the order of the Tactical setup seed. */
  readonly names: Readonly<Record<Side, readonly string[]>>;
  /** ODDS, Odds of a Mission: from 0 to 1; null where they cannot be told. */
  readonly odds: number | null;
}

/**
 * Every Mission of `combats`, in their order; `titleOf` gives the Mission site title of one by its Instance ID, and `oddsOf`
 * the odds of one by its Tactical setup seed.
 */
export function missionsAhead(
  combats: readonly MissionCombat[],
  titleOf: (mission: string) => MissionSiteTitle,
  oddsOf: (setupSeed: string) => number | null,
): readonly MissionAhead[] {
  return combats.flatMap((combat) => {
    const held = decodeTacticalSetupSeed(combat.setupSeed);
    if (!held.ok) {
      return [];
    }
    const { map, agents, enemies } = held.value;
    return [
      {
        ...combat,
        title: titleOf(combat.mission),
        map: typeof map === 'string' ? map : map.id,
        names: { agents: agents.map(({ name }) => name), enemies: enemies.map(({ name }) => name) },
        odds: oddsOf(combat.setupSeed),
      },
    ];
  });
}

/** The Mission site title of a Deployed Mission. */
export function titleOfMission(
  { missions, missionSites, factions }: CurrentLiveWorldStateView,
  mission: string,
): MissionSiteTitle {
  const id = missions.find((each) => each.id === mission)?.missionSite ?? mission;
  return missionSiteTitle(
    id,
    missionSites.find((site) => site.id === id),
    { name: mission, kind: '' },
    (faction) => factions.find((each) => each.id === faction)?.name ?? faction,
  );
}

const counted = (count: number, one: string, many: string): string =>
  `${groupDigits(count)} ${count === 1 ? one : many}`;
const agentsText = (count: number): string => counted(count, 'Agent', 'Agents');
const enemiesText = (count: number): string => counted(count, 'Enemy', 'Enemies');
const are = (count: number): string => (count === 1 ? 'is' : 'are');

/** "8 Agents against 7 Enemies". */
export const sidesText = ({ agents, enemies }: MissionAhead['names']): string =>
  `${agentsText(agents.length)} against ${enemiesText(enemies.length)}`;

/** How a Tactical combat stands: "3 of 7 Enemies are out of the fight. 7 of 8 Agents are Able to fight." */
export function standingText({ agents, enemies }: MissionAhead['names'], standing: Standing | null): string {
  const out = outOfTheFight(standing);
  const able = agents.length - out.agents;
  return (
    `${groupDigits(out.enemies)} of ${enemiesText(enemies.length)} ${are(out.enemies)} out of the fight. ` +
    `${groupDigits(able)} of ${agentsText(agents.length)} ${are(able)} Able to fight.`
  );
}

/** What a Tactical combat came to, in one sentence. */
export function outcomeText(outcome: CombatOutcome): string {
  switch (outcome) {
    case 'Won':
      return 'All Enemies are out of the fight.';
    case 'Retreated':
      return 'Your Agents retreated.';
    case 'Wiped':
      return 'All your Agents are out of the fight.';
  }
}

/** How long a Tactical combat has lasted, e.g. "132 TU" and "13 seconds of the fight". */
export function timeTexts(time: number): { readonly units: string; readonly seconds: string } {
  const units = Math.floor(time / TIME_UNIT);
  const seconds = Math.floor(units / TIME_UNITS_A_SECOND);
  return {
    units: `${groupDigits(units)} TU`,
    seconds: `${counted(seconds, 'second', 'seconds')} of the fight`,
  };
}
