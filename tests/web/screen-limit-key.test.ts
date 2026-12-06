/** VIS, Screen limit: Ctrl+X, or Command+X on a Mac, turns it on and off. */
import { describe, expect, it } from 'vite-plus/test';
import { isScreenLimitKey } from '../../src/web/screen-limit-key.ts';

const press = (
  key: string,
  held: { ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; shiftKey?: boolean },
) => ({
  key,
  ctrlKey: held.ctrlKey ?? false,
  metaKey: held.metaKey ?? false,
  altKey: held.altKey ?? false,
  shiftKey: held.shiftKey ?? false,
});

describe('isScreenLimitKey', () => {
  it('is Ctrl+X or Command+X alone', () => {
    expect(isScreenLimitKey(press('x', { ctrlKey: true }))).toBe(true);
    expect(isScreenLimitKey(press('X', { metaKey: true }))).toBe(true);
    expect(isScreenLimitKey(press('x', {}))).toBe(false);
    expect(isScreenLimitKey(press('x', { ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(isScreenLimitKey(press('c', { ctrlKey: true }))).toBe(false);
  });
});
