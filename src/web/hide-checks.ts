/**
 * AVIEW, Row filters; MVIEW, Deploy table: the Hide checkboxes keep what the Player last chose, whatever Campaign is
 * loaded and in every later Session. They are Global configuration settings, off by default: one pair for the Agents
 * View and its Equip table, and another for the Deploy table.
 */
import { useMemo } from 'react';
import type { HideChecks } from './agent-selection.ts';
import { setSetting, settingValue, useSnapshot } from './store.ts';

/** Where the checkboxes stand: the Agents View with its Equip table, or the Deploy table. */
export type HideChecksPlace = 'agents' | 'deploy';

const SETTINGS: Readonly<Record<HideChecksPlace, Readonly<Record<keyof HideChecks, string>>>> = {
  agents: { hideExhausted: 'agentsHideExhausted', hideRecovering: 'agentsHideRecovering' },
  deploy: { hideExhausted: 'deployHideExhausted', hideRecovering: 'deployHideRecovering' },
};

/** The checkboxes of a place, and how to set one of them. */
export function useHideChecks(
  place: HideChecksPlace,
): [HideChecks, (key: keyof HideChecks, value: boolean) => void] {
  const configuration = useSnapshot().configuration;
  const settings = SETTINGS[place];
  const hideExhausted = settingValue(configuration, settings.hideExhausted) === true;
  const hideRecovering = settingValue(configuration, settings.hideRecovering) === true;
  // The same object while neither changes, so that what depends on the checks is not worked out again.
  const checks = useMemo<HideChecks>(
    () => ({ hideExhausted, hideRecovering }),
    [hideExhausted, hideRecovering],
  );
  return [checks, (key, value) => void setSetting(settings[key], value)];
}
