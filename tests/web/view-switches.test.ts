/** Tests of CSIM and TSIM, Layout, View switches: what "Show all" turns on and off, and what it brings back. */
import { describe, expect, it } from 'vite-plus/test';
import {
  OPENING_VIEW_OPTIONS,
  viewOptionsOf,
  viewOptionsText,
  type ViewOptions,
} from '../../src/web/tactical-combat/view-options.ts';
import { showAllSwitch, shownSwitches } from '../../src/web/tactical-combat/view-switches.ts';

const press = (view: ViewOptions): ViewOptions => ({ ...view, ...showAllSwitch(view).pressed });

const onOf = (view: ViewOptions): readonly boolean[] => shownSwitches(view).map((item) => item.on);

describe('Show all', () => {
  it('turns all the others on, then all off, and then brings back what was on, also after a reload', () => {
    const chosen: ViewOptions = { ...OPENING_VIEW_OPTIONS, sightOf: 'enemies', jobsOn: false };
    const shown = press(chosen);
    expect(new Set(onOf(shown))).toEqual(new Set([true]));
    expect(shown.sightOf).toBe('enemies');
    const hidden = press(shown);
    expect(new Set(onOf(hidden))).toEqual(new Set([false]));
    expect(press(viewOptionsOf(viewOptionsText(hidden)))).toEqual(chosen);
  });

  it('brings back what was switched by hand since the last time, and not what was on before that', () => {
    const back = press(press(press({ ...OPENING_VIEW_OPTIONS, jobsOn: false })));
    const chosen: ViewOptions = { ...back, namesOn: true, healthBarsOn: false };
    expect(press(press(press(chosen)))).toEqual(chosen);
  });

  it('turns all the others on where they were all turned off by hand', () => {
    const none = { ...press(press(OPENING_VIEW_OPTIONS)), switchesKept: null };
    expect(new Set(onOf(press(none)))).toEqual(new Set([true]));
  });
});
