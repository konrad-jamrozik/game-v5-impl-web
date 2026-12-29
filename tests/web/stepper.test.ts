import { describe, expect, it } from 'vite-plus/test';
import { stepOf } from '../../src/web/stepper.ts';

const click = { shiftKey: false, ctrlKey: false, metaKey: false };

describe('VIS: Steppers', () => {
  it('steps by 1, by 10 with Shift, and by 100 with Ctrl or Cmd', () => {
    expect(stepOf(click)).toBe(1);
    expect(stepOf({ ...click, shiftKey: true })).toBe(10);
    expect(stepOf({ ...click, ctrlKey: true })).toBe(100);
    expect(stepOf({ ...click, metaKey: true })).toBe(100);
    expect(stepOf({ ...click, shiftKey: true, ctrlKey: true })).toBe(100);
  });
});
