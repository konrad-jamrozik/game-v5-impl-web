/** Tests of CSIM2 and TSIM, Layout, View switches: what "Show all" turns on and off. */
import { describe, expect, it } from 'vite-plus/test';
import { OPENING_VIEW_OPTIONS, type ViewOptions } from '../../src/web/combat-v2/view-options.ts';
import { showAllSwitch, shownSwitches } from '../../src/web/combat-v2/view-switches.ts';

const press = (view: ViewOptions): ViewOptions => ({ ...view, ...showAllSwitch(view).pressed });

const onOf = (view: ViewOptions): readonly boolean[] => shownSwitches(view).map((item) => item.on);

describe('Show all', () => {
  it('turns all the others on while one is off, and all of them off while all are on', () => {
    const shown = press({ ...OPENING_VIEW_OPTIONS, sightOf: 'off', jobsOn: false });
    expect(new Set(onOf(shown))).toEqual(new Set([true]));
    expect(shown.sightOf).toBe('selected');
    const hidden = press(shown);
    expect(new Set(onOf(hidden))).toEqual(new Set([false]));
  });

  it('leaves a select at the option it is at when it turns the others on', () => {
    expect(press({ ...OPENING_VIEW_OPTIONS, sightOf: 'enemies' }).sightOf).toBe('enemies');
  });
});
