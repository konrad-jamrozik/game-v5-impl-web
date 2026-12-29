/**
 * BALANCE, Limit cases: the clock of the Factions, on a Faction whose clock can be worked out by hand. It is worked out
 * with the rules of the game themselves, so only how their random outcomes are gone through is tested here.
 */
import { expect, it } from 'vite-plus/test';
import { factionClock } from '../../scripts/faction-clock.ts';
import type { FactionActivityLevelGdr, GdrCatalog } from '../../src/gdr/index.ts';

const activityLevel = (
  id: string,
  values: Pick<
    FactionActivityLevelGdr,
    'lastsTurns' | 'operationEveryTurns' | 'operationLevelWeights' | 'next'
  >,
): readonly [string, FactionActivityLevelGdr] => [
  id,
  { type: 'FactionActivityLevel', id, name: id, ...values },
];

it('BALANCE, Limit cases: tells the first Turn of each operation level, and by when half of all Campaigns have one', () => {
  const clock = factionClock({
    factionActivityLevels: new Map([
      activityLevel('asleep', {
        lastsTurns: 'per_faction',
        operationEveryTurns: null,
        operationLevelWeights: [],
        next: 'awake',
      }),
      activityLevel('awake', {
        lastsTurns: [3, 4],
        operationEveryTurns: [2, 3],
        operationLevelWeights: [[1, 1]],
        next: 'loud',
      }),
      activityLevel('loud', {
        lastsTurns: null,
        operationEveryTurns: [1, 1],
        operationLevelWeights: [
          [1, 1],
          [2, 1],
        ],
        next: null,
      }),
    ]),
    factionArchetypes: [{ type: 'FactionArchetype', id: 'one', name: 'One', initialLastsTurns: [2, 2] }],
    factionOperationLevels: [
      { level: 1, id: 'first', name: 'First', minTurnsBetween: null },
      { level: 2, id: 'second', name: 'Second', minTurnsBetween: null },
    ],
  } as unknown as Pick<GdrCatalog, 'factionActivityLevels' | 'factionArchetypes' | 'factionOperationLevels'>);
  expect(clock).toEqual([
    // Two Turns asleep, then two or three Turns up to the first operation, each in half of all Campaigns.
    { level: 1, name: 'First', first: [5], half: 5 },
    // From the Turn on in which the Faction is loud, after three or four Turns awake, every second operation is one.
    { level: 2, name: 'Second', first: [6], half: 8 },
  ]);
});
