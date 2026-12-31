/**
 * VALUES, What follows from the values, Factions: how their activity and their operations are set, and what is to be
 * expected of them over a Campaign, in charts and with the exact numbers under them.
 */
import { useMemo, type ReactNode } from 'react';
import { GAME_BUILD, type GdrCatalog } from '../../engine/index.ts';
import { ratingAnswer, valuesAnswer } from '../../simulators/result-basis.ts';
import { ratingOfTeam } from '../../simulators/teams.ts';
import {
  RATING_SHARES,
  activityFigures,
  factionForecast,
  type FactionAssumptions,
  type TurnsForecast,
} from '../../simulators/values/factions.ts';
import { groupOf, groupsInGame, valueAt } from '../../simulators/variants/values.ts';
import { groupDigits, signedNumber } from '../format.ts';
import { factionLines, rounded, roundedText, shareText } from '../values/answer-lines.ts';
import { factionCharts } from '../values/faction-charts.ts';
import { LIMITS } from '../values/options.ts';
import { useTried } from '../variants/tried.ts';
import { ChartGrid } from './AutopilotCharts.tsx';
import { SeriesChart } from './SeriesChart.tsx';
import {
  PropertyName,
  ValueTable,
  type MadeColumn,
  type ValueColumn,
  type ValueRow,
} from './ValueFields.tsx';
import {
  Answers,
  GroupValues,
  InvestigatorOptions,
  OptionNumber,
  ValuesPane,
  type ValuesTabProps,
} from './ValuesParts.tsx';

/** The two columns of a value that is a list with the least and the most of something. */
const leastAndMost = (name: string, note?: string): readonly ValueColumn[] =>
  (['least', 'most'] as const).map((which, part) => ({
    name,
    part,
    head: `${name} ${which}`,
    ...(note === undefined ? {} : { note }),
  }));

/** One column of a value that is a list of consequences, e.g. the money of `on_win`. */
const consequence = (name: string, part: string): ValueColumn => ({
  name,
  part,
  head: `${name} ${part}`,
  zeroIsNone: true,
});

const rowsOf = (
  kind: string,
  things: Iterable<{ readonly id: string; readonly name: string }>,
): readonly (ValueRow & { readonly id: string })[] =>
  [...things].map(({ id, name }) => ({ id, name, place: { group: groupOf(kind, id), path: [] } }));

type Row = ReturnType<typeof rowsOf>[number];

/** Whether the game has a list at a place, e.g. from how many to how many Turns something lasts. */
const isListInGame = ({ place }: ValueRow, name: string): boolean =>
  Array.isArray(valueAt(groupsInGame(), { ...place, path: [...place.path, name] }));

function Activity({ editing, gdrs }: ValuesTabProps) {
  const figures = new Map(activityFigures(gdrs).map((each) => [each.level.id, each]));
  const made = (
    key: string,
    head: string,
    note: string,
    of: (each: ReturnType<typeof activityFigures>[number]) => string,
  ): MadeColumn<Row> => ({
    key,
    head,
    note,
    of: ({ id }) => {
      const own = figures.get(id);
      return own === undefined ? null : of(own);
    },
  });
  const operation = (of: (each: ReturnType<typeof activityFigures>[number]) => string) =>
    ((each) => (each.operations === 0 ? '' : of(each))) satisfies typeof of;
  return (
    <ValuesPane title="Faction activity levels">
      <ValueTable<Row>
        editing={editing}
        parts={[{ head: '', rows: rowsOf('faction_activity_levels', gdrs.factionActivityLevels.values()) }]}
        columns={[
          ...leastAndMost('lasts_turns'),
          ...leastAndMost('operation_every_turns'),
          ...gdrs.factionOperationLevels.map(({ level, name }) => ({
            name: `operation_level_weights.${level}`,
            head: `operation_level_weights ${level}`,
            path: ['operation_level_weights', String(level)],
            note: `How often an operation of the Faction operation level ${level}, ${name}, comes beside those of the others`,
            zeroIsNone: true,
          })),
        ]}
        has={(row, column) => isListInGame(row, column.includes('.') ? 'operation_every_turns' : column)}
        made={[
          made(
            'operations',
            'Operations in 100 Turns',
            'Of one Faction, on average',
            operation((each) => roundedText(100 * each.operations)),
          ),
          made(
            'panic',
            'Panic of one',
            'By how many percentage points one of them raises Panic when it is ignored or its Mission is Lost, on average',
            operation((each) => roundedText(each.panic, 2)),
          ),
          made(
            'existential',
            'Ends the Campaign',
            'How many of them end the Campaign when they are ignored or their Missions are Lost',
            operation((each) => (each.existential === 0 ? '' : shareText(each.existential, 1))),
          ),
          ...gdrs.factionArchetypes.map(({ id, name }, at) =>
            made(
              `from-${id}`,
              `${name} from Turn`,
              `From which Turn on ${name} is at this Faction activity level, on average`,
              ({ from }) => {
                const turn = from[at] ?? null;
                return turn === null ? '–' : roundedText(turn);
              },
            ),
          ),
        ]}
      />
    </ValuesPane>
  );
}

/** The Initiative Mission sites with what a Won Mission there brings, and what all of them bring up to each. */
function InitiativeRewards({ editing, gdrs }: ValuesTabProps) {
  const sites = gdrs.missionSiteArchetypes.filter(({ kind }) => kind === 'initiative');
  const soFar = (id: string, of: (site: (typeof sites)[number]) => number): number =>
    sites.slice(0, sites.findIndex((site) => site.id === id) + 1).reduce((sum, site) => sum + of(site), 0);
  return (
    <ValuesPane title="Initiative Missions">
      <ValueTable<Row>
        editing={editing}
        parts={[{ head: '', rows: rowsOf('mission_site_archetypes', sites) }]}
        columns={['money', 'funding', 'panic'].map((part) => consequence('on_win', part))}
        made={[
          {
            key: 'money-so-far',
            head: 'Money so far',
            note: 'Of a Won Mission at each of these Mission sites up to this one',
            of: ({ id }) => groupDigits(soFar(id, ({ onWin }) => onWin.money)),
          },
          {
            key: 'funding-so-far',
            head: 'Funding so far',
            note: 'Of a Won Mission at each of these Mission sites up to this one',
            of: ({ id }) => signedNumber(soFar(id, ({ onWin }) => onWin.funding)),
          },
        ]}
      />
    </ValuesPane>
  );
}

function Operations(props: ValuesTabProps) {
  const { editing, gdrs } = props;
  const ending = new Set(
    gdrs.factionOperationLevels.filter(({ onIgnoredOrLost }) => onIgnoredOrLost.defeat).map(({ id }) => id),
  );
  return (
    <>
      <div className="values-row">
        <ValuesPane title="Faction operation levels">
          <ValueTable<Row>
            editing={editing}
            parts={[
              {
                head: '',
                rows: rowsOf('faction_operation_levels', gdrs.factionOperationLevels).map((row, at) => ({
                  ...row,
                  details: `Level ${gdrs.factionOperationLevels[at]?.level ?? ''}${ending.has(row.id) ? ', can end the Campaign' : ''}`,
                })),
              },
            ]}
            columns={[
              consequence('on_win', 'money'),
              consequence('on_win', 'funding'),
              consequence('on_ignored_or_lost', 'panic'),
              consequence('on_ignored_or_lost', 'funding'),
              {
                name: 'min_turns_between',
                note: 'The fewest Turns between two such operations of any Factions',
              },
            ]}
            has={({ id, place }, column) =>
              column === 'on_ignored_or_lost'
                ? !ending.has(id)
                : column !== 'min_turns_between' ||
                  valueAt(groupsInGame(), { group: place.group, path: [column] }) !== undefined
            }
          />
        </ValuesPane>
        <InitiativeRewards {...props} />
      </div>
      <div className="values-row">
        <ValuesPane title="The first Turns of each Faction">
          <ValueTable
            editing={editing}
            parts={[{ head: '', rows: rowsOf('faction_archetypes', gdrs.factionArchetypes) }]}
            columns={leastAndMost(
              'initial_lasts_turns',
              'For how many Turns the Faction is at the first Faction activity level',
            )}
          />
        </ValuesPane>
        <div className="values-stack">
          <ValuesPane title="Panic">
            <GroupValues editing={editing} group="ending_parameters" />
          </ValuesPane>
          <ValuesPane title="The first Mission site">
            <GroupValues editing={editing} group="scheduled_mission_sites" names={['turn']} />
          </ValuesPane>
        </div>
      </div>
    </>
  );
}

/** What stands in each column of the table under the charts. */
const forecastColumns = ({
  missionSiteArchetypes,
}: Pick<GdrCatalog, 'missionSiteArchetypes'>): readonly {
  readonly head: string;
  readonly note?: string;
  readonly of: (each: TurnsForecast) => ReactNode;
}[] => {
  const nameOf = (id: string): ReactNode => (
    <span className="values-site">{missionSiteArchetypes.find((site) => site.id === id)?.name ?? id}</span>
  );
  const whole = (value: number): string => roundedText(value, 0);
  return [
    {
      head: 'Operations',
      of: ({ operations }) =>
        roundedText(
          operations.reduce((sum, n) => sum + n, 0),
          2,
        ),
    },
    { head: 'Panic', note: 'At the end of these Turns', of: ({ panic }) => `${roundedText(panic, 2)}%` },
    { head: 'Money', note: 'Of the Won Response Missions', of: ({ money }) => whole(money) },
    { head: 'so far', of: ({ moneySoFar }) => whole(moneySoFar) },
    {
      head: 'Funding change',
      note: 'By all Response Missions',
      of: ({ fundingChange }) => signedNumber(rounded(fundingChange)),
    },
    { head: 'Funding', note: 'At the end of these Turns', of: ({ funding }) => roundedText(funding) },
    {
      head: 'received so far',
      note: 'All of this Funding that the Agency has received since the first Turn',
      of: ({ fundingReceived }) => whole(fundingReceived),
    },
    ...RATING_SHARES.map((share, at) => ({
      head: `${share}% up to`,
      note: `The Combat rating that the Enemies of ${share}% of the Response Missions do not exceed`,
      of: ({ ratings }: TurnsForecast) => {
        const rating = ratings[at] ?? null;
        return rating === null ? '–' : groupDigits(rating);
      },
    })),
    {
      head: 'Strongest that can come',
      note: 'With the chance that it comes at least once in these Turns',
      of: ({ strongest }) =>
        strongest === null ? (
          '–'
        ) : (
          <>
            {nameOf(strongest.site)} {groupDigits(strongest.rating)} · {shareText(strongest.chance, 1)}
          </>
        ),
    },
    {
      head: 'Money',
      note: 'Of the Initiative Missions',
      of: ({ initiative }) => whole(initiative.money),
    },
    { head: 'so far', of: ({ initiative }) => whole(initiative.moneySoFar) },
    {
      head: 'Funding change',
      note: 'By the Initiative Missions',
      of: ({ initiative }) => signedNumber(initiative.fundingChange),
    },
    {
      head: 'received so far',
      note: 'All of this Funding that the Agency has received since the first Turn',
      of: ({ initiative }) => whole(initiative.fundingReceived),
    },
    {
      head: 'Strongest so far',
      note: 'Of the Initiative Mission sites that are there by then',
      of: ({ initiative: { strongest } }) =>
        strongest === null ? (
          '–'
        ) : (
          <>
            {nameOf(strongest.site)} {groupDigits(strongest.rating)}
          </>
        ),
    },
  ];
};

/** How many of the columns are about the Response Missions; the others are about the Initiative Missions. */
const RESPONSE_COLUMNS = 8 + RATING_SHARES.length;

export function ValuesFactions(props: ValuesTabProps) {
  const { gdrs, options, onOptions } = props;
  const { factions: assumed, turns } = options;
  const { chosen } = useTried();
  const assume = (change: Partial<FactionAssumptions>) => {
    onOptions({ factions: { ...assumed, ...change } });
  };
  const forecast = useMemo(() => factionForecast(gdrs, assumed), [gdrs, assumed]);
  const shown = forecast.turns.filter(({ from }) => from <= turns);
  const last = shown.at(-1);
  const columns = forecastColumns(gdrs);
  return (
    <div className="values-row values-tab-factions">
      <div className="values-stack">
        <Activity {...props} />
        <Operations {...props} />
      </div>
      <div className="values-stack values-made">
        <ValuesPane
          title="What is to be expected"
          help="An estimate: whatever the game draws by chance has its mean, and no Faction is Eliminated"
          aside={
            <>
              <OptionNumber
                label="Response Missions won, %"
                help="The others count as ignored or Lost"
                testId="values-won"
                value={assumed.won}
                limits={LIMITS.won}
                onValue={(won) => {
                  assume({ won });
                }}
              />
              <label className="inline values-seeks" title="Otherwise only what changes the Funding">
                <input
                  type="checkbox"
                  data-testid="values-starting-funding"
                  checked={assumed.withStartingFunding}
                  onChange={(event) => {
                    assume({ withStartingFunding: event.target.checked });
                  }}
                />
                <span>With the starting Funding</span>
              </label>
              <OptionNumber
                label="Teams that investigate"
                help="They go from Lead to Lead of the Factions and Win each Initiative Mission in the last Turn before its Mission site expires"
                testId="values-teams"
                value={assumed.teams}
                limits={LIMITS.teams}
                onValue={(teams) => {
                  assume({ teams });
                }}
              />
              <InvestigatorOptions
                testId="values-way"
                team={assumed.team}
                onTeam={(team) => {
                  assume({ team });
                }}
              />
              <OptionNumber
                label="Turns"
                help="How many Turns show"
                testId="values-turns"
                value={turns}
                limits={LIMITS.turns}
                onValue={(count) => {
                  onOptions({ turns: count });
                }}
              />
            </>
          }
        >
          {last === undefined ? null : (
            <Answers testId="values-factions" lines={factionLines(forecast, last, gdrs.factionArchetypes)} />
          )}
          <ChartGrid
            testId="values-charts"
            className="values-charts"
            bases={[
              {
                part: 'Every chart',
                campaignMode: ['Campaign estimator', 'only what the Factions do'],
                combatMode: ['Averages', `${assumed.won}% of the Response Missions Won`],
                rating: ratingAnswer(chosen),
                values: valuesAnswer(chosen, GAME_BUILD),
              },
            ]}
          >
            {factionCharts(gdrs, forecast, turns, ratingOfTeam([options.team], gdrs)).map((chart) => (
              <SeriesChart key={chart.key} chart={chart} fitted allTurns />
            ))}
          </ChartGrid>
          <table className="values-table values-made-table" data-testid="values-forecast">
            <tbody>
              <tr>
                <th />
                <th scope="colgroup" colSpan={RESPONSE_COLUMNS}>
                  Response Missions
                </th>
                <th scope="colgroup" colSpan={columns.length - RESPONSE_COLUMNS}>
                  Initiative Missions
                </th>
              </tr>
              <tr>
                <th scope="col">Turns</th>
                {columns.map(({ head, note }, at) => (
                  <th key={at} scope="col" className="value-made-name" title={note}>
                    <PropertyName name={head} />
                  </th>
                ))}
              </tr>
              {shown.map((each) => (
                <tr key={each.from}>
                  <th scope="row">
                    {groupDigits(each.from)}–{groupDigits(each.to)}
                  </th>
                  {columns.map(({ of }, at) => (
                    <td key={at} className="value-made">
                      {of(each)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </ValuesPane>
      </div>
    </div>
  );
}
