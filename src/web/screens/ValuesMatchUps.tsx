/**
 * VALUES, How well the winner is foretold: the tab with all that the Tactical combats of a Match-up run tell of the Combat
 * ratings, with the Match-ups themselves and what their teams have, so that the Game designer can judge whether a player
 * might really send such teams. The most of it also stands beside the formula of the Combat rating.
 */
import { useState } from 'react';
import type { GdrCatalog } from '../../engine/index.ts';
import type { Comparison } from '../../simulators/match-ups/comparing.ts';
import { MATCH_UPS, matchUpRunName } from '../../simulators/match-ups/match-up-files.ts';
import type { ChangedKind, MatchUpRun } from '../../simulators/match-ups/match-up.ts';
import { ratingAnswer, valuesAnswer } from '../../simulators/result-basis.ts';
import { several } from '../autopilot-runs/run-lines.ts';
import { askForMatchUpsFolder } from '../match-ups/kept-match-ups.ts';
import {
  FOLLOWS,
  MOMENT_NAMES,
  comparisonFacts,
  enemiesText,
  followsCell,
  leftOutLines,
  matchUpText,
  matchUpsTable,
  meansLines,
  placeTables,
  runFacts,
  shareTable,
  teamLines,
  teamTable,
  thingTable,
  wayTable,
  type Cell,
  type MatchUpTable,
} from '../match-ups/lines.ts';
import { useMatchUps, type MatchUpsShown } from '../match-ups/use-match-ups.ts';
import { letGo } from '../ui.tsx';
import { useTried } from '../variants/tried.ts';
import { FolderLine } from './FolderLine.tsx';
import { ResultBasisTable } from './ResultBasis.tsx';
import { PropertyName, type MadeColumn, type ValueRow } from './ValueFields.tsx';
import { Answers, ValuesPane, type ValuesTabProps } from './ValuesParts.tsx';

/* Tables */

const OFF = 'Off by more than chance explains';

/** A number, in a colour of its own where it is off. */
const Figure = ({ text, isOff = false }: Cell) => (
  <span className={isOff ? 'tone-warning' : undefined} title={isOff ? OFF : undefined}>
    {text}
  </span>
);

function Table({
  table: { id, heads, rows },
  chosen = null,
  onChoose,
}: {
  table: MatchUpTable;
  /** Which row is chosen, where one can be. */
  chosen?: number | null;
  onChoose?: (row: number) => void;
}) {
  return (
    <table className="values-table values-made-table" data-testid={`match-ups-${id}`}>
      <tbody>
        <tr>
          {heads.map(({ name, help, isText }) => (
            <th
              key={name}
              scope="col"
              className={isText === true ? 'value-made-name values-text' : 'value-made-name'}
              title={help}
            >
              <PropertyName name={name} />
            </th>
          ))}
        </tr>
        {rows.map(([name, ...cells], row) => (
          <tr
            key={name?.text}
            {...(onChoose === undefined
              ? {}
              : {
                  className: row === chosen ? 'auto-row auto-row-selected' : 'auto-row',
                  'aria-selected': row === chosen,
                  'data-testid': `match-up-${row + 1}`,
                  onClick: () => {
                    onChoose(row);
                  },
                })}
          >
            <th scope="row">{name?.text}</th>
            {cells.map((cell, at) => (
              <td key={at} className={heads[at + 1]?.isText === true ? 'values-text' : 'value-made'}>
                <Figure {...cell} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const TablePane = ({ table }: { table: MatchUpTable }) => (
  <ValuesPane title={table.title} {...(table.help === undefined ? {} : { help: table.help })}>
    <Table table={table} />
  </ValuesPane>
);

/* Beside the formula of the Combat rating */

/** A row that is about one thing, e.g. a Weapon. */
export interface ThingRow extends ValueRow {
  readonly id: string;
}

/** The column with the Combat rating that follows for each thing of a kind; none where the run has changed no such things. */
export function followingColumn(
  { comparison }: Pick<MatchUpsShown, 'comparison'>,
  kind: ChangedKind,
): readonly (Omit<MadeColumn, 'of'> & { readonly of: (row: Pick<ThingRow, 'id'>) => React.ReactNode })[] {
  const things = comparison?.things.find((each) => each.kind === kind && each.by === 'all')?.things ?? [];
  return things.length === 0
    ? []
    : [
        {
          key: 'follows',
          head: FOLLOWS.name,
          note: FOLLOWS.help,
          of: ({ id }) => {
            const thing = things.find(({ what }) => what === id);
            return thing === undefined ? '–' : <Figure {...followsCell(thing)} />;
          },
        },
      ];
}

/** What of the run no longer counts. */
const GoneLines = ({ gone }: Pick<MatchUpsShown, 'gone'>) =>
  gone.length === 0 ? null : (
    <p className="tone-warning values-gone" data-testid="match-ups-gone">
      {gone.join(' ')}
    </p>
  );

const NO_RUN = 'No Match-up run is kept';
const MADE_BY = `${MATCH_UPS.madeBy} has one fought and writes it into the folder`;

const FORETOLD = 'How well the winner is foretold';

function Foretold({
  comparison,
  run: { head },
  gdrs,
}: {
  comparison: Comparison;
  run: MatchUpRun;
  gdrs: GdrCatalog;
}) {
  const { chosen } = useTried();
  return (
    <>
      <Table table={shareTable(comparison)} />
      <Answers testId="match-ups-facts" lines={comparisonFacts(comparison, gdrs)} />
      <ResultBasisTable
        testId="match-ups-basis"
        bases={[
          {
            part: matchUpRunName(head.id),
            combatMode: ['Tactical – Simultaneous', several(comparison.all.fought, 'Combat')],
            rating: ratingAnswer(chosen),
            values: valuesAnswer(head.variant, head.gameBuild),
          },
        ]}
      />
    </>
  );
}

/** What a Match-up run tells of the formula, beside it. */
export const WinnerForetold = ({
  shown: { kept, run, comparison, gone },
  gdrs,
}: {
  shown: MatchUpsShown;
  gdrs: GdrCatalog;
}) => (
  <ValuesPane
    title={FORETOLD}
    help="By the Tactical combats of the Match-up run that is chosen on the tab of the Match-ups"
    aside={
      <span className="secondary" title={run === null ? MADE_BY : run.head.why} data-testid="match-ups-name">
        {run === null ? (kept.read ? NO_RUN : '') : matchUpRunName(run.head.id)}
      </span>
    }
  >
    <GoneLines gone={gone} />
    {comparison === null || run === null ? null : <Foretold comparison={comparison} run={run} gdrs={gdrs} />}
  </ValuesPane>
);

/* The tab */

function RunPane({
  shown: { kept, run, gone },
  onChoose,
}: {
  shown: MatchUpsShown;
  onChoose: (id: string) => void;
}) {
  return (
    <ValuesPane
      title="Match-up run"
      aside={
        run === null ? (
          <span className="secondary" title={MADE_BY} data-testid="match-ups-none">
            {kept.read ? NO_RUN : ''}
          </span>
        ) : (
          <label className="values-option">
            <select
              aria-label="Match-up run"
              data-testid="match-ups-run"
              value={run.head.id}
              onChange={(event) => {
                onChoose(event.target.value);
                letGo(event);
              }}
            >
              {kept.runs.map(({ head: { id, why } }) => (
                <option key={id} value={id}>
                  {matchUpRunName(id)} · {why}
                </option>
              ))}
            </select>
          </label>
        )
      }
    >
      <GoneLines gone={gone} />
      {run === null ? null : <Answers testId="match-ups-run-facts" lines={runFacts(run)} />}
      <FolderLine
        part={MATCH_UPS.folder}
        alone={NO_RUN}
        tooltip={`${MADE_BY}: into ${MATCH_UPS.folder} within the one chosen, where the game finds it`}
        failure={kept.failure}
        testId="match-ups-folder"
        onAsk={askForMatchUpsFolder}
      />
    </ValuesPane>
  );
}

/** What is assumed of a Player, by which the teams are put together. */
const MeansPane = ({ gdrs }: { gdrs: GdrCatalog }) => (
  <ValuesPane
    title="What a player could have"
    help="It is assumed for each moment of a Campaign, and the Match-ups are built from it"
  >
    <table className="values-table values-means" data-testid="match-ups-means">
      <tbody>
        <tr>
          <th />
          {MOMENT_NAMES.map((name) => (
            <th key={name} scope="col">
              {name}
            </th>
          ))}
        </tr>
        {meansLines(gdrs).map(({ name, help, cells }) => (
          <tr key={name}>
            <th scope="row" title={help}>
              {name}
            </th>
            {cells.map((cell, at) => (
              <td key={MOMENT_NAMES[at]}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </ValuesPane>
);

/** The Match-ups of the run, and the teams of the one that is chosen. */
function MatchUpsPanes({ shown: { run, teams }, gdrs }: { shown: MatchUpsShown; gdrs: GdrCatalog }) {
  const [chosen, setChosen] = useState(0);
  if (run === null || run.matchUps.length === 0) {
    return null;
  }
  const place = Math.min(chosen, run.matchUps.length - 1);
  const matchUp = run.matchUps[place];
  return (
    <>
      <div className="values-stack">
        <ValuesPane title="The Match-ups">
          <Table table={matchUpsTable(run, teams, gdrs)} chosen={place} onChoose={setChosen} />
          {leftOutLines(run).map((line) => (
            <p key={line} className="secondary values-line">
              {line}
            </p>
          ))}
        </ValuesPane>
      </div>
      {matchUp === undefined ? null : (
        <div className="values-stack values-beside">
          <ValuesPane title={matchUpText(matchUp, gdrs)}>
            <dl className="values-sides" data-testid="match-up-sides">
              <dt>The usual team</dt>
              {teamLines(matchUp.usual, gdrs).map((line) => (
                <dd key={line}>{line}</dd>
              ))}
              <dt>Enemies</dt>
              <dd>{enemiesText(matchUp.site, gdrs)}</dd>
            </dl>
            <Table
              table={teamTable(
                teams.filter((team) => team.matchUp === matchUp),
                gdrs,
              )}
            />
          </ValuesPane>
        </div>
      )}
    </>
  );
}

export function ValuesMatchUps({ gdrs, options, onOptions }: ValuesTabProps) {
  const shown = useMatchUps(options.matchUps, gdrs);
  const { comparison, run } = shown;
  const [moments, ways, sites] = comparison === null ? [] : placeTables(comparison);
  return (
    <div className="values-stack values-tab-match-ups">
      <div className="values-row values-results">
        <div className="values-stack">
          <RunPane
            shown={shown}
            onChoose={(matchUps) => {
              onOptions({ matchUps });
            }}
          />
          {comparison === null || run === null ? null : (
            <ValuesPane title={FORETOLD}>
              <Foretold comparison={comparison} run={run} gdrs={gdrs} />
            </ValuesPane>
          )}
        </div>
        {comparison === null ? null : (
          <>
            {[...new Set(comparison.things.map(({ kind }) => kind))].map((kind) => (
              <div key={kind} className="values-stack">
                {comparison.things
                  .filter((things) => things.kind === kind)
                  .map((things) => (
                    <TablePane key={things.by} table={thingTable(things, gdrs)} />
                  ))}
              </div>
            ))}
            <div className="values-stack">
              {[moments, ways].map((table) =>
                table === undefined ? null : <TablePane key={table.id} table={table} />,
              )}
            </div>
            {sites === undefined ? null : <TablePane table={sites} />}
          </>
        )}
      </div>
      <div className="values-row">
        <div className="values-stack">
          <MeansPane gdrs={gdrs} />
          <TablePane table={wayTable()} />
        </div>
        <MatchUpsPanes shown={shown} gdrs={gdrs} />
      </div>
    </div>
  );
}
