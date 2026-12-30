/** Tests of MVIEW, Final state and Concluded Mission site: what a finished Mission site shows from its History entry. */
import { describe, expect, it } from 'vite-plus/test';
import { TIME_UNIT, type ConsequenceRecord, type HistoryEntry } from '../../src/engine/index.ts';
import {
  appliedConsequence,
  combatantRowClass,
  conditionText,
  finalState,
  historyMission,
  missionResultText,
  type HistoryMission,
} from '../../src/web/mission-outcome.ts';

const none: ConsequenceRecord = {
  money: 0,
  fundingChange: 0,
  panicIncreaseHundredths: 0,
  panicReductionHundredths: 0,
  eliminatedFaction: null,
  defeat: false,
};

function mission(
  site: string,
  result: 'Won' | 'Lost',
  outcome: HistoryMission['combatOutcome'],
): HistoryMission {
  return {
    mission: `mission-${site}`,
    missionSite: site,
    missionSiteArchetype: 'raid_safehouse',
    kind: 'Initiative',
    result,
    combatOutcome: outcome,
    combatTime: 500,
    killed: [],
    wounded: [],
    unharmed: [],
    combatants: [],
    ratingsStart: { agents: 296, enemies: 240 },
    ratingsEnd: { agents: 88, enemies: 0 },
    consequence: { ...none, money: 100 },
    equipment: { used: {}, lost: {}, returned: {}, spoils: {} },
  };
}

function entry(
  missions: HistoryMission[],
  expired: { missionSite: string; consequence: ConsequenceRecord }[],
) {
  return { report: { missions, expiredConsequences: expired } } as unknown as HistoryEntry;
}

describe('MVIEW, Final state', () => {
  it('shows Won for a Won Mission and the Combat outcome of a Lost one, never Concluded', () => {
    expect(finalState('Concluded', mission('s', 'Won', 'Won'))).toEqual({ text: 'Won', tone: 'good' });
    expect(finalState('Concluded', mission('s', 'Lost', 'Retreated'))).toEqual({
      text: 'Retreated',
      tone: 'bad',
    });
    expect(finalState('Concluded', mission('s', 'Lost', 'Wiped'))).toEqual({ text: 'Wiped', tone: 'bad' });
    expect(finalState('Expired', null)).toEqual({ text: 'Expired', tone: 'accent' });
    expect(finalState('Cancelled', null)).toEqual({ text: 'Cancelled', tone: 'muted' });
    expect(finalState('Active', null)).toBeNull();
  });

  it('tells in the Turn report also how long the fight took, in whole Time Units, or that nobody fought it', () => {
    expect(missionResultText({ outcome: 'Won', time: 85 * TIME_UNIT + 9 })).toBe('Won in 85 TU');
    expect(missionResultText({ outcome: 'Wiped', time: 1200 * TIME_UNIT })).toBe('Lost · Wiped in 1,200 TU');
    expect(missionResultText({ outcome: 'Wiped', time: 0, settled: true })).toBe(
      'Lost · Wiped · Settled quickly',
    );
  });
});

describe('MVIEW, Selected Mission site: Consequences that applied', () => {
  const won = mission('mission-site-3', 'Won', 'Won');
  const expiredPanic = { ...none, panicIncreaseHundredths: 300 };
  const entries = [
    entry([won], []),
    entry([], [{ missionSite: 'mission-site-4', consequence: expiredPanic }]),
  ];

  it('reads a Mission site in a final state from its History entry', () => {
    expect(historyMission(entries, 'mission-site-3')).toBe(won);
    expect(appliedConsequence(entries, 'mission-site-3', won)).toEqual({ ...none, money: 100 });
    expect(appliedConsequence(entries, 'mission-site-4', null)).toEqual(expiredPanic);
    // A Cancelled Mission site never had a Consequence applied.
    expect(appliedConsequence(entries, 'mission-site-5', null)).toBeNull();
  });
});

describe('MVIEW, Concluded Mission site', () => {
  it('names a dead Agent Killed and a dead Enemy Dead, in Danger, and an Incapacitated one in Warning', () => {
    expect(conditionText({ side: 'agent', condition: 'dead' })).toBe('Killed');
    expect(conditionText({ side: 'enemy', condition: 'dead' })).toBe('Dead');
    expect(conditionText({ side: 'enemy', condition: 'incapacitated' })).toBe('Incapacitated');
    expect(conditionText({ side: 'agent', condition: 'ableToFight' })).toBe('');
    expect(combatantRowClass({ condition: 'dead' })).toBe('tone-bad');
    expect(combatantRowClass({ condition: 'incapacitated' })).toBe('tone-warning');
    expect(combatantRowClass({ condition: 'ableToFight' })).toBe('');
  });
});
