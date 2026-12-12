/**
 * Tests of CSIM2, Setup, Attributes: which Attributes and which `terror` each row of the setup gives its Combatant,
 * read from the Tactical combat that Place starts.
 */
import { describe, expect, it } from 'vite-plus/test';
import { layoutOf, type TacticalCombatant } from '../../src/engine/index.ts';
import { withAttribute, withProfile } from '../../src/web/combat-v2/attribute-rows.ts';
import {
  OPENING_SEED,
  openingTeams,
  tacticalSetupOf,
  type TeamsSetup,
} from '../../src/web/combat-v2/combat-model.ts';
import { pieceCatalogOfTools } from '../../src/web/combat-v2/map-model.ts';
import type { AgentRow } from '../../src/web/combat-simulator.ts';
import { ok, startEngine } from '../helpers/engine.ts';

/** The setup as it opens, and what Place makes of its rows. */
async function setup() {
  const { engine } = await startEngine();
  const tools = engine.session.combatSimulator;
  const content = ok(tools.getContent());
  const profiles = ok(tools.getAttributeProfiles());
  const map = ok(tools.getCombatMaps())[0]!;
  const opened = openingTeams(content, layoutOf(map, pieceCatalogOfTools(tools)));
  const placed = (teams: TeamsSetup): readonly TacticalCombatant[] =>
    ok(
      tools.startTacticalCombat(
        tacticalSetupOf(content, map, teams, OPENING_SEED, [], undefined, { profiles }),
      ),
    ).combatants;
  const [first, other] = profiles.filter((profile) => profile.enemyArchetype === null);
  return { profiles, opened, placed, first: first!, other: other! };
}

describe('CSIM2: Setup, Attributes', () => {
  it('an Agent has the first Attribute profile that names no EnemyArchetype until another is selected, and an Enemy that of its EnemyArchetype', async () => {
    const { profiles, opened, placed, first, other } = await setup();
    const [agent, second, third, ...rest] = opened.agents;
    const teams: TeamsSetup = {
      ...opened,
      agents: [
        agent!,
        withProfile(second!, other.id),
        // View options: an Attribute profile that the Game build no longer has gives way to the one the select opens at.
        withProfile(third!, 'gone_profile'),
        ...rest,
      ],
    };
    const combatants = placed(teams);
    const agents = combatants.filter((combatant) => combatant.side === 'agents');
    expect(agents.slice(0, 3).map((combatant) => combatant.attributes)).toEqual([
      first.attributes,
      other.attributes,
      first.attributes,
    ]);
    const enemies = combatants.filter((combatant) => combatant.side === 'enemies');
    expect(enemies.map(({ attributes, terror }) => ({ attributes, terror }))).toEqual(
      opened.enemies.map((row) => {
        const { attributes, terror } = profiles.find((profile) => profile.enemyArchetype === row.archetype)!;
        return { attributes, terror };
      }),
    );
  });

  it('a value set in a field stands in place of that of the Attribute profile until another is selected', async () => {
    const { profiles, opened, placed, first, other } = await setup();
    const attributesOf = (agent: AgentRow) => placed({ ...opened, agents: [agent] })[0]!.attributes;
    const set = withAttribute(profiles, opened.agents[0]!, 'stealth', '160');
    expect(attributesOf(set)).toEqual({ ...first.attributes, stealth: 160 });
    expect(attributesOf(withProfile(set, other.id))).toEqual(other.attributes);
  });
});
