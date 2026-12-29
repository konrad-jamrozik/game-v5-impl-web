/** CSIM, Setup, TSIM, and TSUITE: what the Game build gives a simulator to set up Tactical combats with. */
import { useMemo } from 'react';
import type { CombatMap } from '../../engine/index.ts';
import { combatMapsBySize } from '../combat-simulator.ts';
import {
  NO_ARCHETYPE_EDITS,
  keptArchetypeEdits,
  type ArchetypeEdits,
} from '../tactical-combat/archetypes.ts';
import {
  missionTeams,
  setupContentOf,
  setupContentWith,
  type SetupContent,
} from '../tactical-combat/team-rows.ts';
import type { ViewOptions } from '../tactical-combat/view-options.ts';
import type { TacticsValues } from '../tactics/values.ts';
import type { FightContent } from './fight/use-fight-content.ts';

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

/** CSIM, Combatant archetypes, Edits: the values changed on that tab, as the view options hold them. */
export function useArchetypeEdits(
  given: SetupContent | null,
  { archetypes }: Pick<ViewOptions, 'archetypes'>,
): ArchetypeEdits {
  return useMemo(
    () => (given === null ? NO_ARCHETYPE_EDITS : keptArchetypeEdits(given.archetypes, archetypes)),
    [given, archetypes],
  );
}

/** CSIM, Combatant archetypes: what the Game build gives, with the values that the tab holds in place of its own. */
export const withArchetypeEdits = (
  given: SetupContent | null,
  { archetypes }: Pick<ViewOptions, 'archetypes'>,
): SetupContent | null =>
  given === null ? null : setupContentWith(given, keptArchetypeEdits(given.archetypes, archetypes));

/** TSIM, Values: the three GDRs of the Game build whose values the Tactics simulator can change. */
export function useTacticsValues(tools: FightContent['tools']): TacticsValues | null {
  return useMemo(() => {
    const ai = tools.getTacticalAiParameters();
    const detection = tools.getTacticalDetectionParameters();
    const strained = tools.getTacticalStrainParameters();
    return ai.ok && detection.ok && strained.ok
      ? { ai: ai.value, detection: detection.value, strain: strained.value }
      : null;
  }, [tools]);
}
