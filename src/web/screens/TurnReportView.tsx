/**
 * TRVIEW: the Turn Report View. It shows exactly what the Turn report of the most recent committed Advance turn
 * holds, in sections, with each Tactical combat report one step away.
 */
import type { ReactNode } from 'react';
import type { CurrentLiveWorldStateView, MissionSiteView, TurnReport } from '../../engine/index.ts';
import { Consequences, GainLineText, toneClass } from '../consequences.tsx';
import { agentNameOf, agentNames } from '../agent-names.ts';
import { enemyLabels } from '../enemy-labels.ts';
import { groupDigits, progressGain, progressPoints } from '../format.ts';
import { exhaustionLevels } from '../condition.tsx';
import {
  equipmentCatalog,
  joinedLines,
  missionConsequenceLines,
  missionEquipment,
  missionSiteTitle,
  missionSiteTitleText,
  type GainLine,
  type MissionSiteTitle,
} from '../mission-gains.ts';
import { missionResultText } from '../mission-outcome.ts';
import { MissionSiteTitleView } from '../mission-site-title.tsx';
import { newLevels } from '../new-levels.ts';
import { usePlace, usePlaceName, usePlaceState } from '../place.tsx';
import { campaignStartEvent } from '../special-events.ts';
import type { Snapshot } from '../store.ts';
import { turnSummaryHasContent } from '../turn-summary.ts';
import { backLabel, turnSummaryPlace } from '../view-trail.ts';
import { Button } from '../ui.tsx';
import { TableLink } from '../table-link.tsx';
import { EquipmentLists } from './EquipmentLists.tsx';
import { DetailView } from './DetailView.tsx';
import { TacticalCombatReportView } from './TacticalCombatReportView.tsx';
import { FoughtMissionButtons } from './FoughtMission.tsx';

/**
 * Where following an item leads: from the Turn report, the History View, an Agent's Participation history, or a
 * Concluded Mission site's Agent.
 */
export type ReportTarget =
  | { readonly kind: 'missionSite'; readonly missionSite: string }
  | { readonly kind: 'lead'; readonly lead: string }
  /** MVIEW, Concluded Mission site: an Agent's details in the Agents View. */
  | { readonly kind: 'agent'; readonly agent: string }
  /** TRVIEW, Sections, New acquisitions: the Storage View, where they can be bought. */
  | { readonly kind: 'storage' }
  /** MVIEW, Deployment: the Agents View. */
  | { readonly kind: 'agents' }
  /** STVIEW, Equip button: the Equip table of the Agents View. */
  | { readonly kind: 'equip' }
  /** AVIEW, Selecting and dragging: the Deploy table of a Mission site, with the dropped Agents checked. */
  | { readonly kind: 'deploy'; readonly missionSite: string; readonly agents: readonly string[] };

function Section(props: { title: string; count: number; testId: string; children: ReactNode }) {
  return props.count === 0 ? null : (
    <section className="report-section" data-testid={props.testId}>
      <div className="sit-group-head">
        <span className="label">{props.title}</span>
        <span className="figure tone-accent">{groupDigits(props.count)}</span>
      </div>
      {props.children}
    </section>
  );
}

export function TurnReportView(props: {
  snapshot: Snapshot;
  state: CurrentLiveWorldStateView;
  onOpen: (target: ReportTarget) => void;
  onOpenSummary: () => void;
  onClose: () => void;
}) {
  const { snapshot, state } = props;
  const report = snapshot.report;
  const place = usePlace();
  // CSCR, View trail: the Tactical combat report shown one step away is part of the place.
  const [combat, setCombat] = usePlaceState<string | null>('combat', null);
  const shownCombat = report?.tacticalCombats.find((item) => item.mission === combat);
  usePlaceName(shownCombat === undefined ? null : 'Tactical combat report');
  // TRVIEW, Turn summary button: while there is no Turn report yet, it replays the Special event of campaign_start.
  // Disabled, not hidden, when there is nothing to show. While the Back control returns to the Turn summary, the Back
  // control stands in its place and the button is not shown.
  const backToSummary = place.back?.label === backLabel([turnSummaryPlace(null)]);
  const summaryButton = backToSummary ? undefined : (
    <Button
      testId="reopen-summary"
      disabledReason={
        report === null
          ? campaignStartEvent(snapshot.gameData) === null
            ? 'There is no Turn report yet.'
            : null
          : turnSummaryHasContent(report)
            ? null
            : 'This Turn report has nothing for the Turn summary.'
      }
      onClick={props.onOpenSummary}
    >
      Turn summary
    </Button>
  );
  if (report === null) {
    return (
      <DetailView
        id="report"
        title="Turn report"
        lead={summaryButton}
        backInLead={backToSummary}
        onClose={props.onClose}
      >
        <p className="muted" data-testid="turn-report">
          There is no Turn report yet. Advance the turn to get the first one.
        </p>
      </DetailView>
    );
  }
  const heading = `Turn ${groupDigits(report.turn)} ended · Turn ${groupDigits(report.turn + 1)} began`;
  if (shownCombat !== undefined) {
    const mission = report.missions.find((item) => item.mission === shownCombat.mission);
    const site = [...state.missionSites, ...(snapshot.retired?.missionSites ?? [])].find(
      (item) => item.id === mission?.missionSite,
    );
    // GUI, Mission site titles: the Tactical combat report names its Mission site by its title.
    const title =
      mission === undefined
        ? null
        : missionSiteTitle(
            mission.missionSite,
            site,
            {
              name:
                snapshot.gameData?.missionSiteArchetypes.find(
                  (item) => item.id === mission.missionSiteArchetype,
                )?.name ?? mission.missionSiteArchetype,
              kind: mission.kind,
            },
            (faction) => state.factions.find((item) => item.id === faction)?.name ?? faction,
          );
    const siteName = title === null ? '' : missionSiteTitleText(title);
    // GUI, Enemy labels and Agent shown by name: each Enemy by their Enemy label, each Agent by their Agent name.
    const labels = new Map([
      ...agentNames(state.agents, snapshot.retired?.agents),
      ...enemyLabels(site?.enemies ?? []),
    ]);
    const result = missionResultText(shownCombat);
    const gameData = snapshot.gameData;
    return (
      <DetailView
        id="report"
        title="Tactical combat report"
        lead={
          title === null ? undefined : (
            <FoughtMissionButtons report={shownCombat} title={title} testId="shown-mission" />
          )
        }
        aside={
          <>
            <span className={shownCombat.outcome === 'Won' ? 'tone-good' : 'tone-bad'}>{result}</span>
            {' · '}
            {siteName}
          </>
        }
        // The same line as text, which the pointer resting on a line cut short shows in full.
        asideText={`${result} · ${siteName}`}
        onClose={props.onClose}
      >
        <TacticalCombatReportView
          report={shownCombat}
          growth={mission?.growth ?? []}
          nameOf={(id) => labels.get(id) ?? id}
          itemName={(id) =>
            [...(gameData?.weapons ?? []), ...(gameData?.armors ?? [])].find((item) => item.id === id)
              ?.name ?? id
          }
          levels={exhaustionLevels(gameData)}
          onOpen={props.onOpen}
        />
      </DetailView>
    );
  }
  return (
    <DetailView
      id="report"
      title="Turn report"
      aside={heading}
      // TRVIEW, Turn summary button: right after the Turn the report covers; "‹ Turn summary" stands in its place.
      lead={summaryButton}
      backInLead={backToSummary}
      onClose={props.onClose}
    >
      <div className="stack" data-testid="turn-report">
        {report.ending === null ? null : (
          <p className={report.ending.ending === 'Victory' ? 'tone-good' : 'tone-bad'}>
            Campaign ending: {report.ending.ending}
          </p>
        )}
        <Sections
          report={report}
          snapshot={snapshot}
          state={state}
          onOpen={props.onOpen}
          onCombat={(mission) => {
            // TRVIEW, Tactical combat report: it opens one step away as a Follow.
            place.follow();
            setCombat(mission);
          }}
        />
      </div>
    </DetailView>
  );
}

/** TRVIEW, Sections: a source Mission's title indented under the section's title, and its items indented under it. */
function SourceBlock(props: { title: MissionSiteTitle; testId?: string; children: ReactNode }) {
  return (
    <div className="report-source" data-testid={props.testId}>
      <MissionSiteTitleView title={props.title} className="report-source-title" />
      <div className="report-source-items">{props.children}</div>
    </div>
  );
}

function Sections(props: {
  report: TurnReport;
  snapshot: Snapshot;
  state: CurrentLiveWorldStateView;
  onOpen: (target: ReportTarget) => void;
  onCombat: (mission: string) => void;
}) {
  const { report, snapshot, state, onOpen } = props;
  const sites: readonly MissionSiteView[] = [
    ...state.missionSites,
    ...(snapshot.retired?.missionSites ?? []),
  ];
  const site = (id: string) => sites.find((item) => item.id === id);
  const expiresIn = (id: string) => {
    const found = site(id);
    return found === undefined ? '-' : groupDigits(found.turnsUntilExpiration);
  };
  const gameData = snapshot.gameData;
  const archetype = (id: string) => gameData?.missionSiteArchetypes.find((item) => item.id === id);
  const leadName = (lead: string) => snapshot.retired?.leads.find((item) => item.id === lead)?.name ?? lead;
  const factionName = (faction: string) =>
    state.factions.find((item) => item.id === faction)?.name ?? faction;
  // GUI, Mission site titles: e.g. "Apprehend member · Red Dawn · Initiative · #3".
  const titleOf = (id: string, archetypeId?: string, kind?: string) => {
    const found = site(id);
    const name = archetypeId === undefined ? id : (archetype(archetypeId)?.name ?? archetypeId);
    return missionSiteTitle(id, found, { name, kind: found?.kind ?? kind ?? '' }, factionName);
  };
  const siteRow = (id: string, what: ReactNode, archetypeId?: string) => (
    <button
      key={id}
      type="button"
      className="list-row"
      onClick={() => {
        onOpen({ kind: 'missionSite', missionSite: id });
      }}
    >
      {/* TRVIEW, Sections, Mission sites: each by its Mission site title. */}
      <MissionSiteTitleView title={titleOf(id, archetypeId)} className="list-name" />
      <span className="list-value">{what}</span>
    </button>
  );
  const itemName = (id: string) =>
    gameData?.weapons.find((item) => item.id === id)?.name ??
    gameData?.armors.find((item) => item.id === id)?.name ??
    gameData?.ammoTypes.find((item) => item.id === id)?.name ??
    id;
  const catalog = equipmentCatalog(gameData, state.agency.equipment.salePriceFraction);
  const missionTitle = (mission: (typeof report.missions)[number]) =>
    titleOf(mission.missionSite, mission.missionSiteArchetype, mission.kind);
  const names = agentNames(state.agents, snapshot.retired?.agents);
  // TRVIEW, Sections, Consequences: the lines of the Turn summary's group, under the Mission each came from.
  const consequences = report.missions.flatMap((mission) => {
    const lines = missionConsequenceLines(
      mission,
      archetype(mission.missionSiteArchetype)?.firstWinPhrase ?? null,
      factionName,
    );
    return lines.length === 0 ? [] : [{ mission, lines }];
  });
  // TRVIEW, Sections, Equipment: Recovered and Spent for each Mission resolved, each left out when empty.
  const equipment = report.missions.flatMap((mission) => {
    const lists = missionEquipment(mission, catalog);
    return lists.recovered.entries.length + lists.spent.entries.length === 0 ? [] : [{ mission, lists }];
  });
  // TRVIEW, Sections, Leads discovered: under each Mission it is credited to, then under each completed Investigation
  // it is credited to, then those credited to none.
  const credited = report.missions.flatMap((mission) => {
    const leads = report.discoveredLeads.filter((lead) => mission.discoveredLeads.includes(lead));
    return leads.length === 0 ? [] : [{ mission, leads }];
  });
  const creditedToInvestigations = report.investigationsCompleted.flatMap((item) => {
    const leads = report.discoveredLeads.filter((lead) => item.discoveredLeads?.includes(lead) === true);
    const lead = report.investigations.find((one) => one.investigation === item.investigation)?.lead ?? '';
    return leads.length === 0 ? [] : [{ investigation: item.investigation, name: leadName(lead), leads }];
  });
  const uncredited = report.discoveredLeads.filter(
    (lead) =>
      !report.missions.some((mission) => mission.discoveredLeads.includes(lead)) &&
      !report.investigationsCompleted.some((item) => item.discoveredLeads?.includes(lead) === true),
  );
  const leadRow = (lead: string) => (
    <button
      key={lead}
      type="button"
      className="list-row report-item"
      onClick={() => {
        onOpen({ kind: 'lead', lead });
      }}
    >
      <span className="list-name">{leadName(lead)}</span>
    </button>
  );
  // TRVIEW, Sections, Consequences: a Mission's Consequences joined on one line, e.g. "+50 money, −5 funding", each
  // in its own tone, and its rise in the Contracting cap on a line of its own.
  const gainRows = (lines: readonly GainLine[]) =>
    joinedLines(lines).map((line, index) => (
      <div key={index} className={`report-item ${line.parts === undefined ? toneClass(line) : 'muted'}`}>
        <GainLineText line={line} />
      </div>
    ));
  const levels = newLevels(report);
  const siteCount =
    report.createdMissionSites.length +
    report.expiredMissionSites.length +
    report.cancelledMissionSites.length;
  if (
    report.missions.length +
      report.investigationsCompleted.length +
      siteCount +
      report.discoveredLeads.length +
      report.unlockedEquipment.length +
      report.investigationsInterrupted.length +
      levels.length ===
    0
  ) {
    return (
      <p className="muted">
        No Mission was fought, no Investigation completed, no Mission site changed, no Lead was discovered,
        and no Agent reached a new level.
      </p>
    );
  }

  return (
    <>
      {/* TRVIEW, Sections: Mission sites come first, because they are what the Player acts on next. */}
      <Section title="Mission sites" count={siteCount} testId="report-sites">
        {report.createdMissionSites.map((id) =>
          siteRow(id, <span className="secondary">Created · {expiresIn(id)} T to expire</span>),
        )}
        {report.expiredMissionSites.map((item) =>
          siteRow(
            item.missionSite,
            <span>
              <span className="tone-accent">Expired</span> <Consequences consequence={item.consequence} />
            </span>,
            item.missionSiteArchetype,
          ),
        )}
        {report.cancelledMissionSites.map((id) => siteRow(id, <span className="muted">Cancelled</span>))}
      </Section>

      <Section title="Missions" count={report.missions.length} testId="report-missions">
        {/* TRVIEW, Sections, Missions: one item of two lines for each Tactical combat report, because its facts are too
            many for one line of a table that fits its view. */}
        {report.missions.map((mission) => {
          const combat = report.tacticalCombats.find((item) => item.mission === mission.mission);
          const agents = combat?.combatants.filter((who) => who.side === 'agent') ?? [];
          const enemies = combat?.combatants.filter((who) => who.side === 'enemy') ?? [];
          const dead = enemies.filter((who) => who.final.condition === 'dead').length;
          const incapacitated = enemies.filter((who) => who.final.condition === 'incapacitated').length;
          return (
            <div
              key={mission.mission}
              className="report-mission"
              data-testid={`report-mission-${mission.mission}`}
            >
              {/* The first line: the Mission site title, the outcome with the time it took, and the two buttons. */}
              <div className="report-mission-line">
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    onOpen({ kind: 'missionSite', missionSite: mission.missionSite });
                  }}
                >
                  <MissionSiteTitleView title={missionTitle(mission)} />
                </button>
                <span className={mission.result === 'Won' ? 'tone-good' : 'tone-bad'}>
                  {combat === undefined ? mission.result : missionResultText(combat)}
                </span>
                {combat === undefined ? null : (
                  <span className="trade-buttons report-mission-buttons">
                    <button
                      type="button"
                      className="btn btn-plain"
                      data-testid={`combat-${mission.mission}`}
                      onClick={() => {
                        props.onCombat(mission.mission);
                      }}
                    >
                      Tactical combat report
                    </button>
                    <FoughtMissionButtons
                      report={combat}
                      title={missionTitle(mission)}
                      testId={mission.mission}
                    />
                  </span>
                )}
              </div>
              {/* The second line: the Agents who fought, those of them Killed, and the Enemies dead or Incapacitated. */}
              <div className="report-mission-facts">
                <span className="figure">{groupDigits(agents.length)} Agents</span>
                <span className={mission.killed.length > 0 ? 'tone-bad' : 'muted'}>
                  {mission.killed.length === 0
                    ? 'none killed'
                    : `${groupDigits(mission.killed.length)} Killed`}
                </span>
                <span className="figure">
                  Enemies dead {groupDigits(dead)} / {groupDigits(enemies.length)}
                </span>
                {incapacitated === 0 ? null : (
                  <span className="figure">Enemies Incapacitated {groupDigits(incapacitated)}</span>
                )}
              </div>
            </div>
          );
        })}
      </Section>

      {/* TRVIEW, New levels: whoever reached a new level, those who reached the same one together; a name opens the
          Agent details as a Follow. */}
      <Section
        title="New levels"
        count={levels.reduce((sum, { agents }) => sum + agents.length, 0)}
        testId="report-new-levels"
      >
        {levels.map(({ text, agents }) => (
          <div key={text} className="report-item report-new-level">
            <span className="tone-good">{text}</span>
            <span>
              {agents.map((id, place) => (
                <span key={id}>
                  {place === 0 ? '' : ', '}
                  <TableLink target={{ kind: 'agent', agent: id }} onShow={onOpen} testId={`new-level-${id}`}>
                    {agentNameOf(names, id)}
                  </TableLink>
                </span>
              ))}
            </span>
          </div>
        ))}
      </Section>

      {/* TRVIEW, Sections: Consequences, Equipment, and Leads discovered name each source Mission as a heading,
          its items indented under it. */}
      <Section
        title="Consequences"
        count={consequences.reduce((sum, item) => sum + item.lines.length, 0)}
        testId="report-consequences"
      >
        {consequences.map(({ mission, lines }) => (
          <SourceBlock key={mission.mission} title={missionTitle(mission)}>
            {gainRows(lines)}
          </SourceBlock>
        ))}
      </Section>

      <Section title="Equipment" count={equipment.length} testId="report-equipment">
        {equipment.map(({ mission, lists }) => (
          <SourceBlock
            key={mission.mission}
            title={missionTitle(mission)}
            testId={`equipment-${mission.mission}`}
          >
            <EquipmentLists lists={lists} />
          </SourceBlock>
        ))}
      </Section>

      <Section title="Leads discovered" count={report.discoveredLeads.length} testId="discovered-leads">
        {credited.map(({ mission, leads }) => (
          <SourceBlock key={mission.mission} title={missionTitle(mission)}>
            {leads.map(leadRow)}
          </SourceBlock>
        ))}
        {creditedToInvestigations.map(({ investigation, name, leads }) => (
          <SourceBlock key={investigation} title={{ name, details: '' }}>
            {leads.map(leadRow)}
          </SourceBlock>
        ))}
        {uncredited.length === 0 ? null : (
          <SourceBlock title={{ name: 'Other', details: '' }}>{uncredited.map(leadRow)}</SourceBlock>
        )}
      </Section>

      <Section
        title="Investigations completed"
        count={report.investigationsCompleted.length}
        testId="report-investigations"
      >
        {report.investigationsCompleted.map((item) => {
          const step = report.investigations.find((one) => one.investigation === item.investigation);
          const lead = step?.lead ?? '';
          return (
            <button
              key={item.investigation}
              type="button"
              className="list-row"
              onClick={() => {
                onOpen({ kind: 'lead', lead });
              }}
            >
              <span className="list-name">{leadName(lead)}</span>
              <span className="list-value figure">
                <span className="tone-good">+{progressGain(item.gain)}</span> →{' '}
                {progressPoints(step?.progressAfter ?? 0)}
              </span>
            </button>
          );
        })}
      </Section>

      {/* TRVIEW, Sections, New acquisitions: what an interrogation unlocked; it opens the Storage View. */}
      <Section title="New acquisitions" count={report.unlockedEquipment.length} testId="new-acquisitions">
        <button
          type="button"
          className="list-row"
          onClick={() => {
            onOpen({ kind: 'storage' });
          }}
        >
          <span className="list-name">{report.unlockedEquipment.map(itemName).join(', ')}</span>
        </button>
      </Section>

      {/* TRVIEW, Sections: Investigations interrupted, left out when there is none. */}
      {report.investigationsInterrupted.length === 0 ? null : (
        <Section
          title="Investigations interrupted"
          count={report.investigationsInterrupted.length}
          testId="interrupted-investigations"
        >
          {report.investigationsInterrupted.map((item) => (
            <button
              key={item.investigation}
              type="button"
              className="list-row"
              onClick={() => {
                onOpen({ kind: 'lead', lead: item.lead });
              }}
            >
              <span className="list-name">{leadName(item.lead)}</span>
              <span className="list-value muted">Abandoned</span>
            </button>
          ))}
        </Section>
      )}
    </>
  );
}
