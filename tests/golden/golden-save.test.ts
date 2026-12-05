/**
 * SAVES, Game build compatibility: a Game build loads a Campaign save of its own Save format, whichever Game build
 * wrote it, so a change that would load such a Campaign save into another World state must bump SAVE_FORMAT. This
 * test loads the golden save, which a Game build of the current Save format wrote, with the current code.
 */
import { describe, expect, it } from 'vite-plus/test';
import { SAVE_FORMAT } from '../../src/engine/saves/encoding.ts';
import {
  loadBody,
  missingShape,
  playGoldenCampaign,
  readGoldenSave,
  shapeOf,
  statesHash,
} from './golden-save.ts';

const REGENERATE =
  'If the change does make Campaign saves of the current Save format load differently, bump SAVE_FORMAT in ' +
  'src/engine/saves/encoding.ts and run `npm run saves:golden`. If you judge that they still load as they were ' +
  'saved, e.g. the change only adds an optional Property, run `npm run saves:golden` without bumping it.';

describe('SAVES: the golden save', () => {
  const golden = readGoldenSave();

  it('is of the current Save format', () => {
    expect(
      golden.saveFormat,
      `SAVE_FORMAT is ${SAVE_FORMAT} but the golden save is of Save format ${golden.saveFormat}: ` +
        'run `npm run saves:golden` to write it with the current Save format.',
    ).toBe(SAVE_FORMAT);
    expect(golden.actions.length, 'The golden save holds no Player action to replay.').toBeGreaterThan(2);
  });

  it('holds every Property that the current code writes', async () => {
    const current = shapeOf(loadBody(await playGoldenCampaign()).turnStart);
    const missing = missingShape(current, shapeOf(loadBody(golden.body).turnStart));
    expect(
      missing,
      'Structure: the current code writes World state that the golden save lacks, so a Campaign save of Save ' +
        `format ${golden.saveFormat} would load without it.\n${REGENERATE}`,
    ).toEqual([]);
  }, 120_000);

  it('notices a Property that a Campaign save lacks and a Player action replayed differently', () => {
    const loaded = loadBody(golden.body);
    const stripped = structuredClone(loaded.turnStart) as unknown as {
      world: { current: Record<string, unknown> };
    };
    delete stripped.world.current['panicHundredths'];
    expect(missingShape(shapeOf(loaded.turnStart), shapeOf(stripped))).toEqual([
      '$.world.current.panicHundredths is missing',
    ]);
    const changed = golden.body.replace('"count":10', '"count":11');
    expect(changed).not.toBe(golden.body);
    expect(statesHash(loadBody(changed))).not.toBe(golden.statesHash);
  });

  it('replays into the World states that were saved', () => {
    expect(
      statesHash(loadBody(golden.body)),
      'Replay: loading the golden save gives World states other than those it was saved with, i.e. its Player ' +
        `actions or its stored World state are read differently.\n${REGENERATE}`,
    ).toBe(golden.statesHash);
  });
});
