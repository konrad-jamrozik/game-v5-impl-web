/**
 * CSIM, View options, TSIM, TSUITE, and MSCR: how a fight is looked at on a screen, which opens as it was last left. Each
 * is kept in a Global configuration setting: the Combat simulator and the Mission screen have one each, and the Tactics
 * simulator and the Test suite screen share one, which also holds what only these two have.
 */
import { useMemo, useRef } from 'react';
import { setSetting, settingValue, useSnapshot } from '../../store.ts';
import { viewOptionsOf, viewOptionsText, type ViewOptions } from '../../tactical-combat/view-options.ts';
import {
  TACTICS_VIEW_OPTIONS_SETTING,
  tacticsViewOptionsOf,
  tacticsViewOptionsText,
  type SuiteOptions,
  type TacticsOptions,
} from '../../tactics/options.ts';

/** The view options of `setting`; `opening` is the Game build default of the screen. */
export function useViewOptions(setting: string, opening?: ViewOptions) {
  const value = settingValue(useSnapshot().configuration, setting);
  const options = useMemo(() => viewOptionsOf(value, opening), [value, opening]);
  /** The same at once, before the screen is drawn again. */
  const optionsNow = useRef(options);
  optionsNow.current = options;
  const setOptions = (change: Partial<ViewOptions>) => {
    optionsNow.current = { ...optionsNow.current, ...change };
    void setSetting(setting, viewOptionsText(optionsNow.current));
  };
  return { options, setOptions, optionsNow };
}

/** The view options that the Tactics simulator and the Test suite screen share. */
export function useTacticsOptions() {
  const value = settingValue(useSnapshot().configuration, TACTICS_VIEW_OPTIONS_SETTING);
  const held = useMemo(() => tacticsViewOptionsOf(value), [value]);
  /** The same at once, before the screen is drawn again. */
  const heldNow = useRef(held);
  heldNow.current = held;
  const setBoth = (view: Partial<ViewOptions>, tactics: Partial<TacticsOptions>) => {
    const now = heldNow.current;
    heldNow.current = { view: { ...now.view, ...view }, tactics: { ...now.tactics, ...tactics } };
    void setSetting(
      TACTICS_VIEW_OPTIONS_SETTING,
      tacticsViewOptionsText(heldNow.current.view, heldNow.current.tactics),
    );
  };
  return {
    options: held.view,
    tactics: held.tactics,
    heldNow,
    setBoth,
    setOptions: (change: Partial<ViewOptions>) => {
      setBoth(change, {});
    },
    setTactics: (change: Partial<TacticsOptions>) => {
      setBoth({}, change);
    },
    setSuite: (change: Partial<SuiteOptions>) => {
      setBoth({}, { suite: { ...heldNow.current.tactics.suite, ...change } });
    },
  };
}
