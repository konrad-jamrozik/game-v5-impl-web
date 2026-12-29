/** SSIM: which Tactical combats the Volleys of a firing are part of. */
import { expect, it } from 'vite-plus/test';
import { combatSeeds } from '../../src/web/shooting/fire.ts';

it('SSIM, Aim again: each Volley has a Tactical combat of its own unless it is on', () => {
  expect(combatSeeds({ aimAgain: false, seed: 'S#2', volleys: 3 })).toEqual(['S#2#1', 'S#2#2', 'S#2#3']);
  expect(combatSeeds({ aimAgain: true, seed: 'S#2', volleys: 3 })).toEqual(['S#2']);
});
