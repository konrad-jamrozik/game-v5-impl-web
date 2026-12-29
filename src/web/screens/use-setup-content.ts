/**
 * CSIM, Setup, TSIM, and TSUITE: what a simulator sets up Tactical combats with, by the values of the game or of the
 * Variant that is tried.
 */
import { useMemo } from 'react';
import type { CombatMap } from '../../engine/index.ts';
import { combatMapsBySize } from '../combat-simulator.ts';
import type { FightContent } from '../tactical-combat/fight-content.ts';
import { missionTeams, setupContentOf, type SetupContent } from '../tactical-combat/team-rows.ts';

/** The Combat maps of the Game build, the smallest first. */
export function useBuiltInMaps(tools: FightContent['tools']): readonly CombatMap[] {
  return useMemo(() => {
    const result = tools.getCombatMaps();
    return result.ok ? combatMapsBySize(result.value) : [];
  }, [tools]);
}

/**
 * What the Game build gives the rows of the two teams, e.g. its Combatant archetypes. The Enemies of each Mission come
 * after the teams of the Game build, so that a Combat map can be tried with those of its Mission.
 */
export function useSetupContent({ tools, content }: FightContent): SetupContent | null {
  return useMemo(() => {
    const given = setupContentOf(tools);
    return given === null || content === null
      ? given
      : { ...given, teams: [...given.teams, ...missionTeams(content.missionSiteArchetypes)] };
  }, [tools, content]);
}
