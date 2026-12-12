/**
 * CSIM, Teams: the rows of the Agents' side and of the Enemies' side: one row for each Combatant with its fields, its
 * Weapon and Armor or its EnemyArchetype, Add and Remove, and the preset select of each side. The Combat simulator
 * shows them in its Teams pane, and the Combat simulator V2 in the setup of its Combat panel (CSIM2, Setup), which
 * offers fewer Weapons and EnemyArchetypes, and gives each Combatant its Attributes.
 */
import { Fragment, useState, type ReactNode } from 'react';
import { ATTRIBUTE_MAX, type AttributeProfileGdr, type CombatSimulatorContent } from '../../engine/index.ts';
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
import {
  ATTRIBUTE_FIELDS,
  agentProfiles,
  attributeText,
  attributesSet,
  isAttributeSet,
  profileOfRow,
  withAttribute,
  withProfile,
} from '../combat-v2/attribute-rows.ts';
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

/**
 * CSIM2, Setup, Attributes: the button of a row that opens the line with its single Attributes and closes it, marked
 * while one of them differs from that of its Attribute profile.
 */
function AttributesButton(props: {
  side: 'agent' | 'enemy';
  index: number;
  row: AgentRow | EnemyRow;
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  const set = attributesSet(props.row);
  const name = `Attributes of ${props.side} ${groupDigits(props.index + 1)}`;
  return (
    <button
      type="button"
      className={`btn btn-plain simulator-remove${set === 0 ? '' : ' combat-marked'}`}
      aria-label={name}
      aria-expanded={props.open}
      title={set === 0 ? name : `${name}: ${groupDigits(set)} not as in its Attribute profile`}
      data-testid={`sim-${props.side}-${props.index + 1}-attributes`}
      data-sound="select"
      onClick={() => {
        props.onOpen(!props.open);
      }}
    >
      {props.open ? '▾' : '▸'}
    </button>
  );
}

/**
 * CSIM2, Setup, Attributes: the line under a row: a number field for each Attribute that an Attribute profile holds.
 */
function AttributeLine<Row extends AgentRow | EnemyRow>(props: {
  side: 'agent' | 'enemy';
  index: number;
  row: Row;
  profiles: readonly AttributeProfileGdr[];
  onRow: (row: Row) => void;
}) {
  return (
    <tr data-testid={`sim-${props.side}-${props.index + 1}-attribute-line`}>
      <td />
      <td colSpan={ATTRIBUTE_LINE_COLUMNS}>
        <div className="simulator-attributes">
          {ATTRIBUTE_FIELDS.map(({ key, label }) => (
            <label key={key} className={isAttributeSet(props.row, key) ? 'set' : undefined}>
              <span>{label}</span>
              <input
                className="simulator-number"
                type="number"
                min={1}
                max={ATTRIBUTE_MAX}
                step={1}
                aria-label={`${label} of ${props.side} ${groupDigits(props.index + 1)}`}
                data-testid={`sim-${props.side}-${props.index + 1}-attribute-${key}`}
                value={attributeText(props.profiles, props.row, key)}
                onChange={(event) => {
                  props.onRow(withAttribute(props.profiles, props.row, key, event.target.value));
                }}
              />
            </label>
          ))}
        </div>
      </td>
    </tr>
  );
}

/** The line of the Attributes stands under every column of a row but its first, which holds its number. */
const ATTRIBUTE_LINE_COLUMNS = 5 + VALUE_FIELDS.length;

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
  /** CSIM2, Setup, Attributes: the Attribute profiles of the Game build; the Combat simulator gives no Attributes. */
  profiles?: readonly AttributeProfileGdr[];
}) {
  const { content, agents, enemies, profiles } = props;
  /** Which rows have the line of their Attributes open, e.g. `agent-1`. The screen does not keep it. */
  const [opened, setOpened] = useState<readonly string[]>([]);
  const isOpen = (side: 'agent' | 'enemy', index: number): boolean => opened.includes(`${side}-${index}`);
  const setOpen = (side: 'agent' | 'enemy', index: number, open: boolean) => {
    const others = opened.filter((item) => item !== `${side}-${index}`);
    setOpened(open ? [...others, `${side}-${index}`] : others);
  };
  /** The rows of a side are others, so none of them has its line open. */
  const closeAll = (side: 'agent' | 'enemy') => {
    setOpened(opened.filter((item) => !item.startsWith(side)));
  };
  const setAgent = (index: number, row: AgentRow) => {
    props.onAgents(agents.map((item, at) => (at === index ? row : item)));
  };
  const setEnemy = (index: number, row: EnemyRow) => {
    props.onEnemies(enemies.map((item, at) => (at === index ? row : item)));
  };
  /** The EnemyArchetype of an Enemy stands under the columns that an Agent has for what it is filled from. */
  const archetypeColumns = profiles === undefined ? 2 : 3;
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
              closeAll('agent');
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
                {profiles === undefined ? null : <th>Attribute profile</th>}
                <ValueHeads />
                {profiles === undefined ? null : <th />}
                <th />
              </tr>
            </thead>
            <tbody>
              {agents.map((row, index) => (
                <Fragment key={index}>
                  <tr>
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
                    {profiles === undefined ? null : (
                      <td>
                        <select
                          aria-label={`Attribute profile of agent ${groupDigits(index + 1)}`}
                          data-testid={`sim-agent-${index + 1}-profile`}
                          value={profileOfRow(profiles, row)?.id ?? ''}
                          onChange={(event) => {
                            setAgent(index, withProfile(row, event.target.value));
                          }}
                        >
                          {agentProfiles(profiles).map((profile) => (
                            <option key={profile.id} value={profile.id}>
                              {profile.name}
                            </option>
                          ))}
                        </select>
                      </td>
                    )}
                    <ValueFields
                      side="agent"
                      index={index}
                      values={row.values}
                      onChange={(values) => {
                        setAgent(index, { ...row, values });
                      }}
                    />
                    {profiles === undefined ? null : (
                      <td>
                        <AttributesButton
                          side="agent"
                          index={index}
                          row={row}
                          open={isOpen('agent', index)}
                          onOpen={(open) => {
                            setOpen('agent', index, open);
                          }}
                        />
                      </td>
                    )}
                    <td>
                      <button
                        type="button"
                        className="btn btn-plain simulator-remove"
                        aria-label={`Remove agent ${groupDigits(index + 1)}`}
                        title="Remove"
                        data-testid={`sim-remove-agent-${index + 1}`}
                        data-sound="select"
                        onClick={() => {
                          closeAll('agent');
                          props.onAgents(agents.filter((_, at) => at !== index));
                        }}
                      >
                        ×
                      </button>
                    </td>
                  </tr>
                  {profiles === undefined || !isOpen('agent', index) ? null : (
                    <AttributeLine
                      side="agent"
                      index={index}
                      row={row}
                      profiles={profiles}
                      onRow={(next) => {
                        setAgent(index, next);
                      }}
                    />
                  )}
                </Fragment>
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
              closeAll('enemy');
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
                <th colSpan={archetypeColumns}>EnemyArchetype</th>
                <ValueHeads />
                {profiles === undefined ? null : <th />}
                <th />
              </tr>
            </thead>
            <tbody>
              {enemies.map((row, index) => (
                <Fragment key={index}>
                  <tr>
                    <td className="figure muted">{groupDigits(index + 1)}</td>
                    <td colSpan={archetypeColumns}>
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
                    {profiles === undefined ? null : (
                      <td>
                        <AttributesButton
                          side="enemy"
                          index={index}
                          row={row}
                          open={isOpen('enemy', index)}
                          onOpen={(open) => {
                            setOpen('enemy', index, open);
                          }}
                        />
                      </td>
                    )}
                    <td>
                      <button
                        type="button"
                        className="btn btn-plain simulator-remove"
                        aria-label={`Remove enemy ${groupDigits(index + 1)}`}
                        title="Remove"
                        data-testid={`sim-remove-enemy-${index + 1}`}
                        data-sound="select"
                        onClick={() => {
                          closeAll('enemy');
                          props.onEnemies(enemies.filter((_, at) => at !== index));
                        }}
                      >
                        ×
                      </button>
                    </td>
                  </tr>
                  {profiles === undefined || !isOpen('enemy', index) ? null : (
                    <AttributeLine
                      side="enemy"
                      index={index}
                      row={row}
                      profiles={profiles}
                      onRow={(next) => {
                        setEnemy(index, next);
                      }}
                    />
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        {props.underEnemies}
      </div>
    </div>
  );
}
