/**
 * AVIEW, Agent details: everything about one Agent. The twelve Attributes come first, each as its word, with the level
 * and a bar beside it, and what it comes to in numbers once the Player asks for the Stats. Under them stand what the
 * Agent carries, how worn down they are, and what they have done with the Agency.
 */
import { useMemo, type ReactNode } from 'react';
import {
  ATTRIBUTE_GROUPS,
  ATTRIBUTE_NAMES,
  levelWord,
  pointsOfMissions,
  statsOfAttributes,
  type AgentView,
  type Attribute,
  type CurrentLiveWorldStateView,
  type CurrentRetiredWorldStateView,
} from '../../engine/index.ts';
import { LOAD_NOTE, missionsOf, overloaded, turnsServed, weightText } from '../agent-figures.ts';
import { AssignmentCell } from '../assignment-cell.tsx';
import { AttributeIcon } from '../attribute-icon.tsx';
import { ATTRIBUTE_NOTES, levelText, levelTone } from '../attributes.ts';
import { Exhaustion, exhaustionLevels, healthColor } from '../condition.tsx';
import { decimalText, groupDigits, wholeText } from '../format.ts';
import { itemNamesIn } from '../item-names.ts';
import { LevelFigure } from '../level-figure.tsx';
import { usePlaceState } from '../place.tsx';
import { RankText } from '../rank-insignia.tsx';
import { rankOf } from '../rank.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { statLines, type StatLine } from '../stat-lines.ts';
import type { Snapshot } from '../store.ts';
import { Button, Grid } from '../ui.tsx';
import { signedText } from '../equip-grid.ts';
import { EquipmentPicker } from './EquipmentPicker.tsx';
import { ExplosivesPicker, ExplosivesText } from './ExplosivesPicker.tsx';
import type { ReportTarget } from './TurnReportView.tsx';

/** AVIEW, Agent details: a bar has a segment for each whole level up to the highest one that has a word of its own. */
const BAR_LEVELS = 13;

/** AVIEW, Agent details: one Attribute as its word, its level, its bar, and, when asked for, its Stats. */
function AttributeSheet(props: {
  attribute: Attribute;
  level: number;
  /** Its Stats, or null while the Player has not asked for them. */
  stats: readonly StatLine[] | null;
}) {
  const { attribute, level } = props;
  const whole = Math.floor(level / 100) * 100;
  return (
    <div
      className={`attribute-sheet ${levelTone(level)}`}
      title={ATTRIBUTE_NOTES[attribute]}
      data-testid={`attribute-${attribute}`}
    >
      <div className="attribute-sheet-head">
        <span>
          <AttributeIcon attribute={attribute} />
          {ATTRIBUTE_NAMES[attribute]}
        </span>
        <span className="figure">{levelText(level)}</span>
      </div>
      <div className="attribute-sheet-word">{levelWord(attribute, level)}</div>
      <div className="level-bar" aria-hidden="true">
        {Array.from({ length: BAR_LEVELS }, (_, at) => (
          <span key={at}>
            <span style={{ width: `${Math.max(0, Math.min(100, level - at * 100))}%` }} />
          </span>
        ))}
      </div>
      <div className="attribute-sheet-note">
        {Math.floor(level - whole)}% of the way to {levelWord(attribute, whole + 100)}
      </div>
      {props.stats === null ? null : (
        <dl className="attribute-sheet-stats">
          {props.stats.map((stat) => (
            <div key={stat.name}>
              <dt>{stat.name}</dt>
              <dd>
                {stat.value} {stat.unit}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

/** AVIEW, Agent details: one row per Investigation or Mission, with where pressing it leads. */
interface ParticipationRow {
  readonly key: string;
  readonly what: string;
  readonly faction: string;
  readonly turn: number | null;
  readonly outcome: string;
  readonly target: ReportTarget | null;
}

/**
 * AVIEW, Agent details: an Investigation by its Lead, the Lead's Faction, and its Turn started; a Mission by
 * its Mission site, the target Faction, and its Turn deployed, the Turn whose Advance turn fought it.
 */
function participationRows(
  agent: AgentView,
  state: CurrentLiveWorldStateView,
  retired: CurrentRetiredWorldStateView | null,
): ParticipationRow[] {
  const factionName = (id: string | null) =>
    id === null ? '' : (state.factions.find((faction) => faction.id === id)?.name ?? id);
  return agent.participationHistory.map((item) => {
    if (item.kind === 'Investigation') {
      const investigation =
        state.investigations.find((one) => one.id === item.id) ??
        retired?.investigations.find((one) => one.id === item.id);
      // Every discovered Lead is in the Retired world state.
      const lead = retired?.leads.find((one) => one.id === investigation?.lead);
      return {
        key: `i-${item.id}`,
        what: `Investigation · ${investigation?.leadName ?? item.id}`,
        faction: factionName(lead?.faction ?? null),
        turn: investigation?.turnStarted ?? null,
        outcome: investigation?.lifecycle ?? '-',
        target: investigation === undefined ? null : { kind: 'lead', lead: investigation.lead },
      };
    }
    const mission =
      state.missions.find((one) => one.id === item.id) ?? retired?.missions.find((one) => one.id === item.id);
    const site = [...state.missionSites, ...(retired?.missionSites ?? [])].find(
      (one) => one.id === mission?.missionSite,
    );
    return {
      key: `m-${item.id}`,
      what: `Mission · ${site?.name ?? item.id}`,
      faction: factionName(site?.targetFaction ?? null),
      turn: mission?.turnDeployed ?? null,
      outcome: mission?.lifecycle ?? '-',
      target: mission === undefined ? null : { kind: 'missionSite', missionSite: mission.missionSite },
    };
  });
}

/** AVIEW, Agent details: Completed or Won in Positive, Lost in Danger, and Abandoned in Text muted. */
function outcomeTone(outcome: string): string {
  if (outcome === 'Won' || outcome === 'Completed') {
    return 'tone-good';
  }
  if (outcome === 'Lost') {
    return 'tone-bad';
  }
  return outcome === 'Abandoned' ? 'muted' : 'secondary';
}

/** One group of facts under the Attributes, e.g. what the Agent carries. */
function Facts(props: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="agent-sheet-title">{props.title}</h3>
      <dl className="pairs">{props.children}</dl>
    </section>
  );
}

function Fact(props: { name: string; title?: string; testId?: string; children: ReactNode }) {
  return (
    <>
      <dt title={props.title}>{props.name}</dt>
      <dd data-testid={props.testId}>{props.children}</dd>
    </>
  );
}

export function AgentDetails(props: {
  agent: AgentView;
  snapshot: Snapshot;
  state: CurrentLiveWorldStateView;
  locked: string | null;
  onShow: (target: ReportTarget) => void;
}) {
  const { agent, snapshot, state, locked } = props;
  const { gameData, retired } = snapshot;
  // AVIEW, Agent details, Stats: hidden until the Player asks for them, and then shown for whomever they look at.
  const [statsShown, setStatsShown] = usePlaceState('stats', false);
  const stats = useMemo(
    () => (statsShown ? statsOfAttributes(agent.attributes) : null),
    [statsShown, agent.attributes],
  );
  const terminated = agent.agentStatus === 'Killed' || agent.agentStatus === 'Dismissed';
  const participation = participationRows(agent, state, retired);
  const rank = rankOf(agent.averageLevel, gameData?.ranks ?? []);
  const missions = missionsOf(agent);
  // AGENT, Mission growth: the Mission in which somebody dies brings them nothing.
  const survived = agent.agentStatus === 'Killed' ? Math.max(0, missions - 1) : missions;
  return (
    <div className="stack agent-details" data-testid={`agent-details-view-${agent.id}`}>
      <div className="agent-details-head">
        <span data-testid="details-rank">{rank === null ? null : <RankText rank={rank} />}</span>
        <span>
          Average level <LevelFigure level={agent.averageLevel} />
        </span>
        {/* AVIEW, Agent details: the Combat rating, what it is when rested, and what the equipment adds to it; a
            Terminated Agent shows no Combat rating. */}
        {terminated ? null : (
          <span className="combat-rating" data-testid="details-combat-rating">
            <span className="label">Combat rating</span>
            <span className="figure tone-accent">{groupDigits(agent.combatRating ?? 0)}</span>
            <span className="figure secondary">
              · max {groupDigits(agent.restedCombatRating ?? 0)} · equipment{' '}
              <span className={equipmentTone(agent.equipmentCombatRating ?? 0)}>
                {signedText(agent.equipmentCombatRating ?? 0)}
              </span>
            </span>
          </span>
        )}
        <Button
          kind="plain"
          className="agent-details-stats"
          testId="stats-toggle"
          sound="select"
          pressed={statsShown}
          onClick={() => {
            setStatsShown(!statsShown);
          }}
        >
          {statsShown ? 'Hide the Stats' : 'Show the Stats'}
        </Button>
      </div>
      <div className="agent-sheet">
        {ATTRIBUTE_GROUPS.map((group) => (
          <section key={group.name}>
            <h3 className="agent-sheet-title">{group.name}</h3>
            {group.attributes.map((attribute) => (
              <AttributeSheet
                key={attribute}
                attribute={attribute}
                level={agent.attributes[attribute]}
                stats={stats === null ? null : statLines(attribute, stats)}
              />
            ))}
          </section>
        ))}
      </div>
      <div className="agent-sheet agent-sheet-facts">
        <Facts title="Equipment">
          <Fact name="Weapon">
            {terminated ? (
              <>
                {agent.weaponName}{' '}
                <span className="figure secondary">· damage {groupDigits(agent.weaponDamage)}</span>
              </>
            ) : (
              <EquipmentPicker
                agent={agent}
                kind="weapon"
                state={state}
                locked={locked}
                long
                testId="details-weapon"
              />
            )}
          </Fact>
          <Fact name="Armor" testId="details-armor">
            {terminated ? (
              <>
                {agent.armorName}{' '}
                <span className="figure secondary">· armor {groupDigits(agent.armorPoints)}</span>
              </>
            ) : (
              <EquipmentPicker
                agent={agent}
                kind="armor"
                state={state}
                locked={locked}
                long
                testId="details-armor-picker"
              />
            )}
          </Fact>
          <Fact name="Explosives" testId="details-explosives">
            {terminated ? (
              <ExplosivesText agent={agent} nameOf={itemNamesIn(state.agency.equipment)} long />
            ) : (
              <ExplosivesPicker
                agent={agent}
                state={state}
                locked={locked}
                long
                testId="details-explosives-picker"
              />
            )}
          </Fact>
          <Fact name="Load" title={LOAD_NOTE} testId="details-load">
            <span className={`figure${overloaded(agent) ? ' tone-warning' : ''}`}>
              {weightText(agent.loadHundredths)} kg of {weightText(agent.carryingCapacityHundredths)} kg
            </span>
          </Fact>
        </Facts>
        <Facts title="Condition">
          {/* GUI, Decimal quantities shown: the one place that shows these two values with two decimals. */}
          <Fact name="Health" testId="details-health">
            <span
              className="figure"
              style={{ color: healthColor(agent.healthHundredths, agent.mostHealthHundredths) }}
            >
              {terminated
                ? wholeText(agent.mostHealthHundredths)
                : `${decimalText(agent.healthHundredths)}/${decimalText(agent.mostHealthHundredths)}`}
            </span>
          </Fact>
          {terminated ? null : (
            <Fact name="Exhaustion" testId="details-exhaustion">
              <Exhaustion value={agent.exhaustion} levels={exhaustionLevels(gameData)}>
                {decimalText(agent.exactExhaustionHundredths)}
              </Exhaustion>
            </Fact>
          )}
          <Fact name="Assignment">
            <AssignmentCell
              agent={agent}
              state={state}
              retired={retired}
              onShow={props.onShow}
              picker={terminated ? undefined : { locked }}
            />
          </Fact>
        </Facts>
        <Facts title="Service record">
          <Fact name="Missions" testId="details-missions">
            <span className="figure">{groupDigits(missions)}</span>
          </Fact>
          <Fact name="Attribute points from them">
            <span className="figure">
              {groupDigits(gameData === null ? 0 : pointsOfMissions(gameData.attributeParameters, survived))}
            </span>{' '}
            in each Attribute
          </Fact>
          <Fact name="Average level when hired" testId="details-level-when-hired">
            <span className="figure">{levelText(agent.averageLevelWhenHired)}</span>
          </Fact>
          <Fact name="Turn hired">
            <span className="figure">{groupDigits(agent.turnHired)}</span>
          </Fact>
          <Fact name="Turns served" testId="details-turns-served">
            <span className="figure">{groupDigits(turnsServed(agent, state.turn))}</span>
          </Fact>
          {/* GUI, Agent shown by name: the one place where the GUI shows an Agent's Instance ID, labelled "ID". */}
          <Fact name="ID" testId="details-instance-id">
            <span className="figure">{agent.id}</span>
          </Fact>
        </Facts>
      </div>
      <section>
        <h3 className="agent-sheet-title">Participation history</h3>
        {participation.length === 0 ? (
          <p className="muted">No Investigation or Mission yet.</p>
        ) : (
          // VIS, Tables: Turn holds a Turn of four digits with its comma, "Turn 1,234".
          <Grid widths={['360px', '140px', '112px', '120px']} className="compact" testId="participation-grid">
            <thead>
              <tr>
                <th>Name</th>
                <th>Faction</th>
                <th>Turn</th>
                <th>Outcome</th>
              </tr>
            </thead>
            <tbody>
              {participation.map((item) => {
                const target = item.target;
                // AVIEW, Agent details: each row leads to what it records, as a Follow.
                // SOUNDS, Main click: pressing it opens a view.
                const open =
                  target === null
                    ? undefined
                    : () => {
                        playSound(SOUND.main);
                        props.onShow(target);
                      };
                return (
                  <tr
                    key={item.key}
                    className={open === undefined ? undefined : 'link-row'}
                    data-testid={`participation-${item.key}`}
                    onClick={open}
                  >
                    <td className="link-name">{item.what}</td>
                    <td>{item.faction}</td>
                    <td className="figure">{item.turn === null ? '' : `Turn ${groupDigits(item.turn)}`}</td>
                    <td className={outcomeTone(item.outcome)}>{item.outcome}</td>
                  </tr>
                );
              })}
            </tbody>
          </Grid>
        )}
      </section>
    </div>
  );
}

/** AVIEW, Agent details: Positive above 0, Danger below, and Text muted at 0. */
function equipmentTone(equipment: number): string {
  return equipment > 0 ? 'tone-good' : equipment < 0 ? 'tone-bad' : 'muted';
}
