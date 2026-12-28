/** AVIEW, Memorial: the Killed by and Mission site columns. */
import { describe, expect, it } from 'vite-plus/test';
import { memorialDeath } from '../../src/web/memorial.ts';

const site = {
  id: 'mission-site-75',
  name: 'Raid outpost',
  enemies: [
    { id: 'enemy-301', archetype: 'soldier', archetypeAbbreviation: 'sold', archetypeName: 'Soldier' },
    { id: 'enemy-302', archetype: 'soldier', archetypeAbbreviation: 'sold', archetypeName: 'Soldier' },
    {
      id: 'enemy-303',
      archetype: 'high_commander',
      archetypeAbbreviation: 'hcmd',
      archetypeName: 'High commander',
    },
  ],
};

describe('AVIEW: Memorial', () => {
  it('names the Enemy by its Enemy label and the Mission site by its name and number', () => {
    expect(memorialDeath({ enemy: 'enemy-302', missionSite: 'mission-site-75' }, [site])).toEqual({
      killedBy: 'soldier-2',
      byNoEnemy: false,
      missionSite: { id: 'mission-site-75', name: 'Raid outpost', number: '#75' },
    });
    expect(memorialDeath({ enemy: 'enemy-303', missionSite: 'mission-site-75' }, [site])?.killedBy).toBe(
      'high-commander-1',
    );
  });

  it('says that no Enemy killed an Agent whom fire, or a shot or an Explosive of their own side killed', () => {
    const death = memorialDeath({ enemy: null, missionSite: 'mission-site-75' }, [site]);
    expect(death).toMatchObject({ killedBy: 'no Enemy', byNoEnemy: true, missionSite: { number: '#75' } });
  });
});
