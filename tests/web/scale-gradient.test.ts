/** VIS, Danger scale and Merit scale: each whole scale as a gradient from its 0% stop at the bottom to its 100% stop. */
import { describe, expect, it } from 'vite-plus/test';
import { darkShade, scaleGradient } from '../../src/web/condition-scale.ts';

describe('VIS: scale gradients', () => {
  it('runs the Merit scale from Text through Positive to Positive bright', () => {
    expect(scaleGradient('merit')).toBe(
      'linear-gradient(to top, var(--text) 0%, var(--positive) 50%, var(--positive-bright) 100%)',
    );
  });

  it('runs the Danger scale through all its stops', () => {
    expect(scaleGradient('danger')).toBe(
      'linear-gradient(to top, var(--text) 0%, var(--warning) 25%, var(--accent-text) 50%, var(--danger) 75%, var(--danger-deep) 100%)',
    );
  });

  it('may start from the dark shade of the next stop in place of Text', () => {
    expect(darkShade('merit')).toBe('color-mix(in srgb, var(--positive) 45%, var(--background))');
    expect(darkShade('danger')).toBe('color-mix(in srgb, var(--warning) 45%, var(--background))');
    expect(scaleGradient('merit', darkShade('merit'))).toBe(
      'linear-gradient(to top, color-mix(in srgb, var(--positive) 45%, var(--background)) 0%, var(--positive) 50%, var(--positive-bright) 100%)',
    );
  });
});
