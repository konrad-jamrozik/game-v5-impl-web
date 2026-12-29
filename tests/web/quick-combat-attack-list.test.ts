/** CRPLAY, Attack list colours and Attack being played: the rows of the Attack list, and an attack in words. */
import { describe, expect, it } from 'vite-plus/test';
import { bootstrapGdrCatalog } from '../../src/gdr/index.ts';
import type { QuickChange } from '../../src/engine/mechanics/quick-combat/quick-combat.ts';
import type { QuickAttack, QuickHarm } from '../../src/engine/index.ts';
import {
  attackFateText,
  attackOddsText,
  attackResultText,
  attackRow,
  outcomeOf,
} from '../../src/web/quick-combat/attack-list.ts';
import { buildReplay, type Replay } from '../../src/web/quick-combat/replay.ts';
import { SOURCE, attackOf, combatantOf, reportOf, stateOf } from '../helpers/quick-combat.ts';

const [grenade] = bootstrapGdrCatalog().explosives;
if (grenade === undefined) {
  throw new Error('The Game build has no Explosive.');
}

const harmOf = (combatant: number, values: Partial<QuickHarm> = {}): QuickHarm => ({
  combatant,
  hits: 1,
  armorRemoved: 0,
  healthRemovedHundredths: 1400,
  stun: 0,
  ...values,
});
const turnsTo = (combatant: number, values: Parameters<typeof stateOf>[0]): QuickChange => ({
  combatant,
  now: stateOf(values),
});

/** Two Agents, who are 0 and 1, against three Enemies, who are 2 to 4 and wear 8 armor, with these attacks alone. */
function replayOf(...attacks: readonly QuickAttack[]): Replay {
  const combatants = [
    combatantOf('agents', 'Ada Nowak', 490),
    combatantOf('agents', 'Jan Dyk', 900),
    ...[1, 2, 3].map((number) => combatantOf('enemies', `Initiate ${number}`, 200)),
  ];
  const start = combatants.map(({ side }) => stateOf({ armorPoints: side === 'enemies' ? 8 : 0 }));
  return buildReplay(reportOf({ combatants, start, attacks }), {
    ...SOURCE,
    explosives: [{ ...grenade!, id: 'frag', name: 'Frag grenade' }],
  });
}

const DEAD = { healthHundredths: 0, armorPoints: 0, condition: 'dead', rating: 0 } as const;
const OUT = { healthHundredths: 1600, armorPoints: 0, condition: 'incapacitated', rating: 0 } as const;
const blast = { kind: 'blast', explosive: 'frag', distance: 8, chance: 1, fires: 1 } as const;

describe('CRPLAY: Attack list colours', () => {
  it('tints a row by its attacker, and colours what it did by whom it favours and a miss muted', () => {
    const replay = replayOf(
      attackOf(1, 0, 2, { harmed: [harmOf(2)] }),
      attackOf(1, 2, 0, { harmed: [harmOf(0)] }),
      attackOf(1, 1, 3),
      attackOf(1, 3, 1),
    );
    expect([0, 1, 2, 3].map((index) => attackRow(replay, index))).toEqual([
      { tint: 'agents', tone: 'good', outcome: '−14' },
      { tint: 'enemies', tone: 'bad', outcome: '−14' },
      { tint: 'agents', tone: 'muted', outcome: 'miss' },
      { tint: 'enemies', tone: 'muted', outcome: 'miss' },
    ]);
  });

  it('tells what an attack took, armor and Health together, from how many, and whom it put out of the fight', () => {
    const outcomes = [
      attackOf(1, 0, 2, { harmed: [harmOf(2, { armorRemoved: 8 })], changed: [turnsTo(2, DEAD)] }),
      attackOf(1, 0, 2, { harmed: [harmOf(2)], changed: [turnsTo(2, OUT)] }),
      attackOf(1, 0, 2, {
        ...blast,
        harmed: [harmOf(2, { armorRemoved: 8 }), harmOf(3), harmOf(4, { healthRemovedHundredths: 150 })],
        changed: [turnsTo(2, DEAD), turnsTo(3, OUT)],
      }),
      attackOf(1, 0, 2, { ...blast, harmed: [harmOf(2, { healthRemovedHundredths: 0, stun: 35 })] }),
    ].map((attack) => attackRow(replayOf(attack), 0).outcome);
    expect(outcomes).toEqual(['−22 dead', '−14 out', '−38 to 3, 1 dead, 1 out', 'stun 35']);
  });

  it('adds up what several attacks did, whoever was out of the fight before counting for nobody', () => {
    const replay = replayOf(
      attackOf(1, 0, 2, { harmed: [harmOf(2)], changed: [turnsTo(2, OUT)] }),
      attackOf(1, 1, 3),
      attackOf(1, 1, 2, { harmed: [harmOf(2, { stun: 5 })], changed: [turnsTo(2, OUT)] }),
    );
    expect(outcomeOf(replay, 0, 3)).toEqual({
      hitting: 2,
      harmed: 2,
      damage: 28,
      stun: 5,
      dead: 0,
      incapacitated: 1,
    });
  });
});

describe('CRPLAY: Attack being played', () => {
  it('tells what the chance of an attack follows from: level, distance, and cover, or the two levels of a Blow', () => {
    const odds = (attack: QuickAttack, ...before: readonly QuickAttack[]) => {
      const replay = replayOf(...before, attack);
      return attackOddsText(replay, before.length);
    };
    expect(odds(attackOf(1, 0, 2, { chance: 0.2344, covered: true }))).toBe(
      'Hit chance 23.4%: Shooting accuracy 4.9, 14 Tiles, in cover',
    );
    expect(odds(attackOf(1, 0, 2, { distance: 1 }))).toBe(
      'Hit chance 25.0%: Shooting accuracy 4.9, 1 Tile, in the open',
    );
    // Somebody Ducking counts as covered whether or not there is cover.
    const down = attackOf(1, 1, 2, { changed: [turnsTo(2, { armorPoints: 8, ducking: true })] });
    expect(odds(attackOf(1, 0, 2, { covered: true }), down)).toBe(
      'Hit chance 25.0%: Shooting accuracy 4.9, 14 Tiles, Ducking',
    );
    expect(odds(attackOf(1, 1, 2, { kind: 'blows', chance: 0.54 }))).toBe(
      'Strike chance 54.0%: Melee skill 9.0 against 2.0',
    );
    expect(odds(attackOf(1, 0, 2, blast))).toBe('Frag grenade from 8 Tiles');
  });

  it('tells what an attack did, with the values of whom it hurt before and after it', () => {
    const result = (attack: QuickAttack) => attackResultText(replayOf(attack), 0);
    expect(result(attackOf(1, 0, 2))).toBe('5 Fires, no hit');
    expect(result(attackOf(1, 0, 2, { kind: 'blows', fires: 1 }))).toBe('1 Blow, no hit');
    const hurt = harmOf(2, { hits: 2, armorRemoved: 8, healthRemovedHundredths: 1500 });
    const now = { healthHundredths: 1500, armorPoints: 0 };
    expect(result(attackOf(1, 0, 2, { harmed: [hurt], changed: [turnsTo(2, now)] }))).toBe(
      '5 Fires, 2 hits for 23 damage, 8 absorbed, armor 8 → 0, Health 30 → 15',
    );
    // Fires that only pass somebody can have them duck, or shake them.
    const shaken = turnsTo(2, { armorPoints: 8, ducking: true, unnerved: true });
    expect(result(attackOf(1, 0, 2, { changed: [shaken] }))).toBe(
      '5 Fires, no hit, starts Ducking, Unnerved',
    );
    const three = [harmOf(2, { stun: 4 }), harmOf(3), harmOf(4)];
    expect(result(attackOf(1, 0, 2, { ...blast, harmed: three }))).toBe(
      '3 people harmed for 42 damage, stun 4',
    );
  });

  it('names whom an attack put out of the fight, and one who is only Unconscious so', () => {
    const fate = (harmed: readonly QuickHarm[], changed: readonly QuickChange[]) =>
      attackFateText(replayOf(attackOf(1, 0, 2, { harmed, changed })), 0);
    expect(fate([harmOf(2)], [turnsTo(2, { healthHundredths: 1600 })])).toBeNull();
    expect(fate([harmOf(2)], [turnsTo(2, DEAD)])).toBe('dead');
    expect(fate([harmOf(2)], [turnsTo(2, OUT)])).toBe('Incapacitated');
    expect(fate([harmOf(2)], [turnsTo(2, { ...OUT, unconscious: true })])).toBe('Unconscious');
    expect(
      fate([harmOf(2), harmOf(3), harmOf(4)], [turnsTo(2, DEAD), turnsTo(3, DEAD), turnsTo(4, OUT)]),
    ).toBe('2 dead, 1 Incapacitated');
  });
});
