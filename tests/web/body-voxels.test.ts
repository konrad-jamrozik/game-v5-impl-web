/**
 * Test of TCOMBAT, Bodies, Bodies of a Game build, and of CSIM2, Combatants on the Map view: the bodies that the engine
 * reads are the ones that `npm run bodies:generate` makes from the figure by which a Combatant is drawn.
 */
import { describe, expect, it } from 'vite-plus/test';
import { BODY_COUNT } from '../../src/engine/mechanics/combat-v2/bodies.ts';
import { BODY_DATA } from '../../src/engine/mechanics/combat-v2/generated/bodies.ts';
import { bodyData } from '../../src/web/combat-v2/body-voxels.ts';

describe('TCOMBAT: Bodies of a Game build', () => {
  it('the bodies the engine reads are what `npm run bodies:generate` makes from the figure', () => {
    // One body for each way a Combatant holds itself. Where this fails, the figure or its poses changed: run the script.
    const made = bodyData();
    expect(made).toHaveLength(BODY_COUNT);
    expect(BODY_DATA).toEqual(made);
  });
});
