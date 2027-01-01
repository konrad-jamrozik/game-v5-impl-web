/**
 * ASIM, Recordings: notes what a report says of a kept Autopilot run, or of one of its Combats, so that the Game designer
 * finds it beside the run on the Autopilot simulator. Whoever names a run in a report notes it here as well.
 *
 * Usage: npm run autopilot:note -- <run or Combat> "<note>" [--folder <folder>]
 *
 * E.g. `npm run autopilot:note -- k3f9-7/12 "One Lieutenant dealt 247 damage"`. Another note of the same run or Combat
 * takes the place of the one before, and an empty one takes it away. It changes nothing but the notes.
 */
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { packed } from '../src/simulators/recordings/seen.ts';
import { RUNS_FOLDER, fileNameOf, fileTextOf } from '../src/simulators/runs/run-files.ts';
import { withNote } from '../src/simulators/runs/run.ts';
import { keptNamed } from './autopilot-files.ts';
import { writeWhole } from './folder-here.ts';
import { recordingsFolder } from './recordings-folder.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { folder: { type: 'string' } },
});
const [named, text] = positionals;
if (named === undefined || text === undefined || positionals.length > 2) {
  throw new Error('Name a run or a Combat, and then the note in quotes, e.g. k3f9-7/12 "Lost by bad luck".');
}
const folder = recordingsFolder(values.folder);
const { kept, combat } = keptNamed(folder, named);
if (kept.kind !== 'run') {
  throw new Error(`${named} is no Autopilot run and no Combat of one.`);
}
const { launch, place } = kept.head;
const found = keptNamed(folder, launch).kept;
if (found.kind !== 'launch') {
  throw new Error(`The launch of ${named} is not kept, so there is nowhere to note anything.`);
}
const n = combat === null ? undefined : Number(named.slice(named.lastIndexOf('/') + 1));
const head = withNote(found.head, { place, ...(n === undefined ? {} : { combat: n }), text: text.trim() });
await writeWhole(
  join(folder, RUNS_FOLDER, fileNameOf('launch', launch)),
  await packed(fileTextOf({ kind: 'launch', head, body: null })),
);
console.log(text.trim() === '' ? `${named} has no note any more.` : `${named}: ${text.trim()}`);
