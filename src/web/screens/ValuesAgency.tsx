/**
 * VALUES, What follows from the values: the tabs of the Agents, of the money, and of the Leads, each with its values and
 * with the answers to what the Game designer asks of them.
 */
import { GAME_BUILD, requiredProgressRange } from '../../engine/index.ts';
import { valuesAnswer } from '../../simulators/result-basis.ts';
import { agentAnswers } from '../../simulators/values/agents.ts';
import { STANDARD_START, economyAnswers } from '../../simulators/values/economy.ts';
import { gainOf, leadAnswers, leadSteps, turnsOfLead, type LeadStep } from '../../simulators/values/leads.ts';
import { groupOf } from '../../simulators/variants/values.ts';
import { groupDigits } from '../format.ts';
import { agentLines, leadLines, moneyLines, roundedText } from '../values/answer-lines.ts';
import { useTried } from '../variants/tried.ts';
import { ResultBasisTable } from './ResultBasis.tsx';
import { SpanChart } from './SpanChart.tsx';
import { armorChoices, weaponChoices } from './ValuesCombat.tsx';
import { ValueTable, type ValueRow } from './ValueFields.tsx';
import {
  Answers,
  GroupValues,
  InvestigatorOptions,
  ValuesPane,
  type ValuesTabProps,
} from './ValuesParts.tsx';

export function ValuesAgents({ editing, gdrs }: ValuesTabProps) {
  const answers = agentAnswers(gdrs);
  const { chosen } = useTried();
  return (
    <div className="values-row">
      <div className="values-stack">
        <ValuesPane title="As they are hired">
          <GroupValues
            editing={editing}
            group="agent_archetypes"
            names={['level', 'level_spread', 'weapon', 'armor']}
            kinds={{ weapon: { choices: weaponChoices(gdrs) }, armor: { choices: armorChoices(gdrs) } }}
            notes={{
              level: 'Their level on average in each of the twelve Attributes',
              level_spread: 'By how many levels chance can make an Attribute better or worse than that',
            }}
          />
        </ValuesPane>
        <ValuesPane title="Their work">
          <GroupValues editing={editing} group="agent_parameters" />
        </ValuesPane>
        <ValuesPane title="Attribute points">
          <GroupValues editing={editing} group="attribute_parameters" />
        </ValuesPane>
        <ValuesPane title="Recovery">
          <GroupValues editing={editing} group="recovery_parameters" />
        </ValuesPane>
      </div>
      <div className="values-stack values-made">
        <ValuesPane title="An average Agent as they are hired" help="Before the Agency buys any Upgrade">
          <Answers testId="values-agents" lines={agentLines(answers)} />
        </ValuesPane>
        <ValuesPane title="Work capacity">
          <SpanChart
            title="By their exhaustion"
            testId="values-work-capacity"
            from={0}
            to={100}
            unit="exhaustion"
            series={[
              { key: 'capacity', name: 'Work capacity', color: '#8BC34A', values: answers.workCapacity },
            ]}
            markers={[gdrs.agentParameters.exhaustionWorkLimit]}
            top={100}
            valueText={(value) => `${groupDigits(value)}%`}
          />
          <ResultBasisTable bases={[{ part: 'The line', values: valuesAnswer(chosen, GAME_BUILD) }]} />
        </ValuesPane>
      </div>
    </div>
  );
}

export function ValuesMoney({ editing, gdrs }: ValuesTabProps) {
  const answers = economyAnswers(gdrs);
  const turns = new Map(answers.upgrades.map((upgrade) => [upgrade.id, upgrade.turns]));
  return (
    <div className="values-row">
      <div className="values-stack">
        <ValuesPane title="The start of a Campaign">
          <GroupValues
            editing={editing}
            group={groupOf('campaign_configurations', STANDARD_START)}
            names={['starting_money', 'starting_funding']}
          />
        </ValuesPane>
        <ValuesPane title="In every Turn">
          <GroupValues editing={editing} group="economy_parameters" />
        </ValuesPane>
      </div>
      <div className="values-stack">
        <ValuesPane title="Upgrades">
          <ValueTable<ValueRow & { readonly id: string }>
            editing={editing}
            parts={[
              {
                head: '',
                rows: gdrs.upgrades.map(({ id, name }) => ({
                  id,
                  name,
                  place: { group: groupOf('upgrades', id), path: [] },
                })),
              },
            ]}
            columns={[{ name: 'price' }, { name: 'increment' }, { name: 'max_acquisitions' }]}
            made={[
              {
                key: 'turns',
                head: 'Turns of Contracting',
                note: 'After so many Turns, one Agent on Contracting has earned the price, as they are hired and less their own upkeep',
                of: ({ id }) => {
                  const own = turns.get(id) ?? null;
                  return own === null ? 'Never' : roundedText(own);
                },
              },
            ]}
          />
        </ValuesPane>
        <ValuesPane title="Equipment">
          <GroupValues
            editing={editing}
            group="equipment_parameters"
            kinds={{ fallback_armor: { choices: armorChoices(gdrs) } }}
          />
        </ValuesPane>
        <ValuesPane title="Ammo">
          <ValueTable
            editing={editing}
            parts={[
              {
                head: '',
                rows: [...gdrs.ammoTypes.values()].map(({ id, name }) => ({
                  name,
                  place: { group: groupOf('ammo_types', id), path: [] },
                })),
              },
            ]}
            columns={[{ name: 'price' }]}
          />
        </ValuesPane>
      </div>
      <div className="values-stack values-made">
        <ValuesPane title="What comes of it" help="Before the Agency buys any Upgrade">
          <Answers
            testId="values-money"
            lines={moneyLines(answers, gdrs.agentParameters.initialRosterSize)}
          />
        </ValuesPane>
      </div>
    </div>
  );
}

export function ValuesLeads({ editing, gdrs, options, onOptions }: ValuesTabProps) {
  const team = options.investigators;
  const gain = gainOf(team, gdrs);
  const rows = leadSteps(gdrs).map((step): ValueRow & LeadStep => {
    const [first, ...others] = step.leads.map(({ id }) => ({ group: groupOf('leads', id), path: [] }));
    return {
      ...step,
      place: first ?? { group: '', path: [] },
      alike: others,
      title: step.leads[0].description,
    };
  });
  return (
    <div className="values-row">
      <ValuesPane title="Leads">
        <ValueTable<ValueRow & LeadStep>
          editing={editing}
          parts={[
            { head: 'Of no Faction', rows: rows.filter(({ ofFactions }) => !ofFactions) },
            { head: 'Of each Faction', rows: rows.filter(({ ofFactions }) => ofFactions) },
          ]}
          columns={[
            {
              name: 'required_progress',
              note: 'A Lead that each Faction has shows it once where it is the same for all of them. One number entered then holds for all, and as many as there are Factions, with commas between them, hold for each',
            },
          ]}
          made={[
            {
              key: 'range',
              head: 'In the end',
              note: 'From where to where the Actual required progress lies',
              of: ({ leads: [lead] }) => {
                const { min, max } = requiredProgressRange(
                  lead.requiredProgress,
                  gdrs.investigationParameters,
                );
                return `${groupDigits(min)}–${groupDigits(max)}`;
              },
            },
            {
              key: 'turns',
              head: 'Turns',
              note: 'How many Turns the team investigates for it, on average',
              of: ({ leads: [lead] }) => {
                const turns = turnsOfLead(lead, gain, gdrs);
                return turns === null ? 'Never' : roundedText(turns);
              },
            },
          ]}
        />
      </ValuesPane>
      <ValuesPane title="Investigations">
        <GroupValues editing={editing} group="investigation_parameters" />
      </ValuesPane>
      <div className="values-stack values-made">
        <ValuesPane
          title="The team"
          help="All of them rested, and each of one level in each of the twelve Attributes"
        >
          <div className="values-options">
            <InvestigatorOptions
              testId="values-investigators"
              team={team}
              onTeam={(investigators) => {
                onOptions({ investigators });
              }}
            />
          </div>
          <Answers testId="values-leads" lines={leadLines(leadAnswers(team, gdrs))} />
        </ValuesPane>
      </div>
    </div>
  );
}
