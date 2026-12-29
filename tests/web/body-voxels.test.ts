/**
 * Test of TCOMBAT, Bodies, Bodies of a Game build, and of CSIM, Combatants on the Map view: the bodies that the engine
 * reads are the ones that `npm run bodies:generate` makes from the figure by which a Combatant is drawn.
 */
import { describe, expect, it } from 'vite-plus/test';
import { DIRECTIONS, FACINGS } from '../../src/engine/index.ts';
import {
  BODY_COUNT,
  DATA_FACINGS,
  bodyShape,
  bodyShapeOf,
  figureIndex,
  type BodyFigure,
} from '../../src/engine/mechanics/tactical-combat/bodies.ts';
import { BODY_DATA } from '../../src/engine/mechanics/tactical-combat/generated/bodies.ts';
import { bodyData, bodyOfPose, bodyPose } from '../../src/web/tactical-combat/body-voxels.ts';

describe('TCOMBAT: Bodies of a Game build', () => {
  it('the bodies the engine reads are what `npm run bodies:generate` makes from the figure', () => {
    // One body for each figure and each way it holds itself, of two Facings. Where this fails, the figure or its poses changed: run the script.
    const made = bodyData();
    expect(made).toHaveLength((BODY_COUNT * DATA_FACINGS.length) / FACINGS.length);
    expect(BODY_DATA).toEqual(made);
  });

  it('the body of each Facing, which the engine turns, is that of the figure turned to it', () => {
    const figure: BodyFigure = { build: 'plates', hold: 'pistol', carry: 'lowered' };
    for (const facing of FACINGS) {
      for (const lean of [null, ...DIRECTIONS]) {
        expect(bodyShape('standing', facing, lean, figureIndex(figure))).toEqual(
          bodyShapeOf(bodyOfPose(bodyPose(figure, 'standing', facing, lean))),
        );
      }
    }
  });
});
