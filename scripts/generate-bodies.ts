/**
 * CSIM, Combatants on the Map view; TCOMBAT, Bodies, Bodies of a Game build: makes the bodies of the rules from the
 * figure by which a Combatant is drawn, and writes them to `src/engine/mechanics/tactical-combat/generated/bodies.ts`, which
 * the engine reads. For each figure and each way it holds itself, a body is the Voxels whose middle lies in the figure
 * as it stands still in that way, without the weapon; see `src/web/tactical-combat/body-voxels.ts`. Run it with `npm run bodies:generate` whenever the figure or its poses change;
 * the test `tests/web/body-voxels.test.ts` fails while the file holds anything else.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { bodiesFileText, bodyData } from '../src/web/tactical-combat/body-voxels.ts';

const outFile = join(
  import.meta.dirname,
  '..',
  'src',
  'engine',
  'mechanics',
  'tactical-combat',
  'generated',
  'bodies.ts',
);

const bodies = bodyData();
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, bodiesFileText(bodies));
console.log(`Wrote ${bodies.length} bodies to ${outFile}`);
