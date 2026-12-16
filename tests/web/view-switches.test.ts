/** Tests of CSIM2 and TSIM, Layout, View switches: what "Show all" turns on and off. */
import { describe, expect, it } from 'vite-plus/test';
import { OPENING_VIEW_OPTIONS } from '../../src/web/combat-v2/view-options.ts';
import { showAllSwitch, shownSwitches, type SwitchedOptions } from '../../src/web/combat-v2/view-switches.ts';
import { OPENING_TACTICS_OPTIONS } from '../../src/web/tactics/options.ts';

const press = (options: SwitchedOptions): SwitchedOptions => {
  const { pressed } = showAllSwitch(options);
  return {
    view: { ...options.view, ...pressed.view },
    tactics: options.tactics === null ? null : { ...options.tactics, ...pressed.tactics },
  };
};

const onOf = (options: SwitchedOptions): readonly boolean[] => shownSwitches(options).map((item) => item.on);

describe('Show all', () => {
  it('turns all the others on while one is off, and all of them off while all are on', () => {
    const opening: SwitchedOptions = {
      view: { ...OPENING_VIEW_OPTIONS, sightOf: 'off', scoreTerm: 'travel' },
      tactics: { ...OPENING_TACTICS_OPTIONS, fireTeamsOn: false },
    };
    const shown = press(opening);
    expect(new Set(onOf(shown))).toEqual(new Set([true]));
    expect(shown.view).toMatchObject({ sightOf: 'selected', scoreTerm: 'score' });
    const hidden = press(shown);
    expect(new Set(onOf(hidden))).toEqual(new Set([false]));
  });

  it('leaves a select at the option it is at when it turns the others on', () => {
    const shown = press({ view: { ...OPENING_VIEW_OPTIONS, sightOf: 'enemies' }, tactics: null });
    expect(shown.view.sightOf).toBe('enemies');
  });
});
