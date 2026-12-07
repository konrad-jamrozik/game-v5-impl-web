/**
 * CSIM2, Combatants on the Map view; TCOMBAT, Bodies, Bodies of a Game build: makes the bodies of the rules from the
 * figure by which a Combatant is drawn, and writes them to `src/engine/mechanics/combat-v2/generated/bodies.ts`, which
 * the engine reads. For each way a Combatant holds itself, a body is the Voxels whose middle lies in the figure as it
 * stands still in that way, with a vest and a helmet and its weapon raised, without the weapon; see
 * `src/web/combat-v2/body-voxels.ts`. Run it with `npm run bodies:generate` whenever the figure or its poses change;
 * the test `tests/web/body-voxels.test.ts` fails while the file holds anything else.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { bodiesFileText, bodyData } from '../src/web/combat-v2/body-voxels.ts';

const outFile = join(
  import.meta.dirname,
  '..',
  'src',
  'engine',
  'mechanics',
  'combat-v2',
  'generated',
  'bodies.ts',
);

const bodies = bodyData();
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, bodiesFileText(bodies));
console.log(`Wrote ${bodies.length} bodies to ${outFile}`);
