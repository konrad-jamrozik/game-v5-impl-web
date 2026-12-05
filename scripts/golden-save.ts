/**
 * Writes the golden save, `tests/golden/golden-save.json`, again with the current code: run it with
 * `npm run saves:golden` after bumping SAVE_FORMAT, or when the golden save test reports a change that you judge
 * leaves Campaign saves of the current Save format loading as they were saved; see SAVES, Game build compatibility.
 */
import { GOLDEN_SAVE_PATH, writeGoldenSave } from '../tests/golden/golden-save.ts';

const golden = await writeGoldenSave();
console.log(
  `Wrote ${GOLDEN_SAVE_PATH}: Save format ${golden.saveFormat}, ${golden.actions.length} Player actions to replay, ` +
    `${Math.round(golden.body.length / 1024)} KiB.`,
);
