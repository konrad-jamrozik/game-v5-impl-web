/**
 * CSIM, Teams: the rows of the Agents' side and of the Enemies' side: one row for each Combatant with its fields, its
 * Weapon and Armor or its EnemyArchetype, Add and Remove, and the preset select of each side. The Combat simulator
 * shows them in its Teams pane, and the Combat simulator V2 in the setup of its Combat panel (CSIM2, Setup), which
 * offers fewer Weapons and EnemyArchetypes.
 */
import type { ReactNode } from 'react';
import type { CombatSimulatorContent } from '../../engine/index.ts';
import {
  VALUE_FIELDS,
  enemyRow,
  newAgentRow,
  withArmor,
  withWeapon,
  type AgentRow,
  type EnemyRow,
  type RowValues,
} from '../combat-simulator.ts';
import { groupDigits } from '../format.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { Button } from '../ui.tsx';

/** CSIM, Teams: the fields of one row, one for each value of an explicit entry of a Detached Combat. */
function ValueFields(props: {
  side: 'agent' | 'enemy';
  index: number;
  values: RowValues;
  onChange: (values: RowValues) => void;
}) {
  return (
    <>
      {VALUE_FIELDS.map((field) => (
        <td key={field.key}>
          <input
            className="simulator-number"
            type="number"
            min={0}
            aria-label={`${field.title} of ${props.side} ${groupDigits(props.index + 1)}`}
            data-testid={`sim-${props.side}-${props.index + 1}-${field.key}`}
            value={props.values[field.key]}
            onChange={(event) => {
              props.onChange({ ...props.values, [field.key]: event.target.value });
            }}
          />
        </td>
      ))}
    </>
  );
}

function ValueHeads() {
  return (
    <>
      {VALUE_FIELDS.map((field) => (
        <th key={field.key} title={field.title}>
          {field.label}
        </th>
      ))}
    </>
  );
}

export function TeamSides(props: {
  content: CombatSimulatorContent;
  /** The Weapons the Weapon select of an Agent offers, and the EnemyArchetypes that of an Enemy offers. */
  weapons: CombatSimulatorContent['weapons'];
  enemyArchetypes: CombatSimulatorContent['enemyArchetypes'];
  team: string;
  site: string;
  agents: readonly AgentRow[];
  enemies: readonly EnemyRow[];
  /** A preset was selected: the DetachedCombatTeam or the MissionSiteArchetype whose rows the side then holds. */
  onTeam: (team: string) => void;
  onSite: (site: string) => void;
  onAgents: (rows: readonly AgentRow[]) => void;
  onEnemies: (rows: readonly EnemyRow[]) => void;
  /** CSIM2, Setup, Explosives: what stands under the rows of each side; the Combat simulator has nothing there. */
  underAgents?: ReactNode;
  underEnemies?: ReactNode;
}) {
  const { content, agents, enemies } = props;
  const setAgent = (index: number, row: AgentRow) => {
    props.onAgents(agents.map((item, at) => (at === index ? row : item)));
  };
  const setEnemy = (index: number, row: EnemyRow) => {
    props.onEnemies(enemies.map((item, at) => (at === index ? row : item)));
  };
  return (
    <div className="simulator-sides">
      <div className="simulator-side">
        <header className="simulator-side-head">
          <h3>
            Agents <span className="figure muted">{groupDigits(agents.length)}</span>
          </h3>
          <select
            aria-label="Agents' side preset"
            data-testid="sim-team"
            value={props.team}
            onChange={(event) => {
              playSound(SOUND.select);
              props.onTeam(event.target.value);
            }}
          >
            {content.teams.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <Button
            testId="sim-add-agent"
            sound="select"
            onClick={() => {
              props.onAgents([...agents, agents[agents.length - 1] ?? newAgentRow(content)]);
            }}
          >
            Add
          </Button>
        </header>
        <div className="simulator-rows" data-testid="sim-agents">
          <table className="simulator-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Weapon</th>
                <th>Armor</th>
                <ValueHeads />
                <th />
              </tr>
            </thead>
            <tbody>
              {agents.map((row, index) => (
                <tr key={index}>
                  <td className="figure muted">{groupDigits(index + 1)}</td>
                  <td>
                    <select
                      aria-label={`Weapon of agent ${groupDigits(index + 1)}`}
                      data-testid={`sim-agent-${index + 1}-weapon`}
                      value={row.weapon}
                      onChange={(event) => {
                        setAgent(index, withWeapon(content, row, event.target.value));
                      }}
                    >
                      {props.weapons.map((weapon) => (
                        <option key={weapon.id} value={weapon.id}>
                          {weapon.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <select
                      aria-label={`Armor of agent ${groupDigits(index + 1)}`}
                      data-testid={`sim-agent-${index + 1}-armor-item`}
                      value={row.armorItem}
                      onChange={(event) => {
                        setAgent(index, withArmor(content, row, event.target.value));
                      }}
                    >
                      {content.armors.map((armor) => (
                        <option key={armor.id} value={armor.id}>
                          {armor.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <ValueFields
                    side="agent"
                    index={index}
                    values={row.values}
                    onChange={(values) => {
                      setAgent(index, { ...row, values });
                    }}
                  />
                  <td>
                    <button
                      type="button"
                      className="btn btn-plain simulator-remove"
                      aria-label={`Remove agent ${groupDigits(index + 1)}`}
                      title="Remove"
                      data-testid={`sim-remove-agent-${index + 1}`}
                      data-sound="select"
                      onClick={() => {
                        props.onAgents(agents.filter((_, at) => at !== index));
                      }}
                    >
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {props.underAgents}
      </div>

      <div className="simulator-side">
        <header className="simulator-side-head">
          <h3>
            Enemies <span className="figure muted">{groupDigits(enemies.length)}</span>
          </h3>
          <select
            aria-label="Enemies' side preset"
            data-testid="sim-site"
            value={props.site}
            onChange={(event) => {
              playSound(SOUND.select);
              props.onSite(event.target.value);
            }}
          >
            {content.missionSiteArchetypes.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <Button
            testId="sim-add-enemy"
            sound="select"
            onClick={() => {
              props.onEnemies([
                ...enemies,
                enemies[enemies.length - 1] ?? enemyRow(content, props.enemyArchetypes[0]?.id ?? ''),
              ]);
            }}
          >
            Add
          </Button>
        </header>
        <div className="simulator-rows" data-testid="sim-enemies">
          <table className="simulator-table">
            <thead>
              <tr>
                <th>#</th>
                <th colSpan={2}>EnemyArchetype</th>
                <ValueHeads />
                <th />
              </tr>
            </thead>
            <tbody>
              {enemies.map((row, index) => (
                <tr key={index}>
                  <td className="figure muted">{groupDigits(index + 1)}</td>
                  <td colSpan={2}>
                    <select
                      aria-label={`EnemyArchetype of enemy ${groupDigits(index + 1)}`}
                      data-testid={`sim-enemy-${index + 1}-archetype`}
                      value={row.archetype}
                      onChange={(event) => {
                        setEnemy(index, enemyRow(content, event.target.value));
                      }}
                    >
                      {props.enemyArchetypes.map((archetype) => (
                        <option key={archetype.id} value={archetype.id}>
                          {archetype.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <ValueFields
                    side="enemy"
                    index={index}
                    values={row.values}
                    onChange={(values) => {
                      setEnemy(index, { ...row, values });
                    }}
                  />
                  <td>
                    <button
                      type="button"
                      className="btn btn-plain simulator-remove"
                      aria-label={`Remove enemy ${groupDigits(index + 1)}`}
                      title="Remove"
                      data-testid={`sim-remove-enemy-${index + 1}`}
                      data-sound="select"
                      onClick={() => {
                        props.onEnemies(enemies.filter((_, at) => at !== index));
                      }}
                    >
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {props.underEnemies}
      </div>
    </div>
  );
}
