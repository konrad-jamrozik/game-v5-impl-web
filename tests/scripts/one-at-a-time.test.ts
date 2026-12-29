/** Test of PLACE, Playing the game many times: that the commands which do so take turns. */
import { expect, it } from 'vite-plus/test';
import { turnTaken } from '../../scripts/one-at-a-time.ts';

it('PLACE: a command waits until the one before it is done, and says for which one it waits', async () => {
  const turn = `game-v5-test-${process.pid}`;
  const said: string[] = [];
  const endFirst = await turnTaken(turn, 'npm run first', () => undefined);
  let isTurnOfSecond = false;
  const second = turnTaken(turn, 'npm run second', (line) => said.push(line)).then((end) => {
    isTurnOfSecond = true;
    return end;
  });
  await expect.poll(() => said).toEqual([expect.stringContaining('npm run first')]);
  expect(isTurnOfSecond).toBe(false);
  endFirst();
  (await second)();
});
