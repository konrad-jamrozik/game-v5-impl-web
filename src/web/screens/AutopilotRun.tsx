/**
 * ASIM, An Autopilot run while it goes on: one Autopilot run in full: how its Campaign stands, the Combats it fought in
 * their order, each to be watched or asked a What-if about, and the charts of its Turns.
 */
import { memo, useEffect, useMemo, useRef } from 'react';
import { GAME_BUILD } from '../../engine/index.ts';
import { agencyCharts, capUpgradeIds } from '../agency-charts.ts';
import { basisOfRuns } from '../../simulators/result-basis.ts';
import { addressOf, shortNameOf } from '../../simulators/runs/addresses.ts';
import { ableOf, deadOf, healthLostOf, incapacitatedOf, roundsOf } from '../../simulators/runs/comparing.ts';
import { isRead } from '../autopilot-runs/kept-launch.ts';
import type { PlayedRun } from '../autopilot-runs/launching.ts';
import {
  CHECK_NAMES,
  OUTCOME_TONES,
  durationText,
  factionCardsOf,
  missionDetails,
  playedWithFacts,
  several,
  shareText,
  standingOf,
  standingText,
  statGroupsOf,
  textOf,
  workText,
  type Standing,
} from '../autopilot-runs/run-lines.ts';
import {
  DECIDED_BY_NAMES,
  decidedBy,
  goesOnAfter,
  isFought,
  playedWith,
  setupOf,
  shortRunId,
  type RunBody,
  type RunCombat,
  type RunNote,
} from '../../simulators/runs/run.ts';
import { combatMapCalled } from '../combat-maps.ts';
import { decimalText, groupDigits } from '../format.ts';
import { ratingsRatioText } from '../quick-combat/replay.ts';
import { useCalm } from '../calm.ts';
import { Button } from '../ui.tsx';
import { ChartGrid } from './AutopilotCharts.tsx';
import { Notes, PlayAgain } from './AutopilotRecordings.tsx';
import { Parts, useRoundTime } from './AutopilotRuns.tsx';
import { TurnsTold } from './AutopilotTurns.tsx';
import { CopyLink } from './FightTimeline.tsx';
import { LineChart } from './LineChart.tsx';
import { SeriesChart } from './SeriesChart.tsx';

/** What the game's address is before its question mark. */
export const wholeAddress = (end: string): string =>
  `${window.location.origin}${window.location.pathname}${end}`;

/* The stats */

const Stats = memo(function Stats({ body }: { body: RunBody }) {
  const { stats, game } = body;
  if (stats === null) {
    return null;
  }
  return (
    <div className="auto-stats" data-testid="auto-stats">
      {statGroupsOf(stats, body).map(({ name, lines }) => (
        <section key={name} aria-label={name}>
          <h3 className="label">{name}</h3>
          <dl>
            {lines.map(({ label, tooltip, parts, rows }) =>
              rows === undefined ? (
                <div key={label} title={tooltip}>
                  <dt>{label}</dt>
                  <dd>
                    <Parts parts={parts} />
                  </dd>
                </div>
              ) : (
                <div key={label} className="auto-stat-list" title={`${tooltip}:\n${textOf(parts)}`}>
                  <dt>{label}</dt>
                  <dd style={{ WebkitLineClamp: rows }}>
                    <Parts parts={parts} />
                  </dd>
                </div>
              ),
            )}
          </dl>
        </section>
      ))}
      <table className="auto-factions" data-testid="auto-factions">
        <thead>
          <tr>
            <th>Faction</th>
            <th title="The Initiative Mission site to be Won next against the Faction, and its Initiative operation level">
              Next Mission site
            </th>
            {CHECK_NAMES.map((name) => (
              <th key={name}>{name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {factionCardsOf(stats, game).map(({ id, name, next, level, checks }) => (
            <tr key={id}>
              <th scope="row">{name}</th>
              <td colSpan={checks.length === 0 ? CHECK_NAMES.length + 1 : 1}>
                <Parts parts={[next]} />
                {level === null ? null : <span className="muted"> level {level}</span>}
              </td>
              {checks.map(({ label, tooltip, parts, holds }) => (
                <td key={label} title={tooltip}>
                  <span className={holds ? 'tone-good' : 'tone-bad'}>{holds ? '✓' : '✕'}</span>{' '}
                  <Parts parts={parts} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
});

/* The Combats */

/** The Combat map and the sizes of the two sides of a Combat. */
export function placeOf({ setupSeed }: Pick<RunCombat, 'setupSeed'>): {
  readonly map: string;
  readonly name: string;
} {
  const map = setupOf(setupSeed)?.map ?? '';
  const id = typeof map === 'string' ? map : map.id;
  return { map: id, name: typeof map === 'string' ? (combatMapCalled(map)?.map.name ?? map) : map.name };
}

const CombatRow = memo(function CombatRow(props: {
  /** The identifier of its run. */
  run: string;
  combat: RunCombat;
  roundTime: number;
  selected: boolean;
  parted: boolean;
  /** Whether the computer's work on it is told, which only a run with Tactical combats measures. */
  timed: boolean;
  /** Whether it was fought at all. */
  fought: boolean;
  onSelect: (n: number) => void;
  onWatch: (combat: RunCombat) => void;
  onWhatIf: (combat: RunCombat) => void;
}) {
  const { run, combat, selected } = props;
  const { n, turn, name, faction, kind, end, ratings, ms } = combat;
  const place = useMemo(() => placeOf(combat), [combat]);
  const row = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    if (selected) {
      row.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [selected]);
  const [dead, incapacitated] = [deadOf(end.agents), incapacitatedOf(end.agents)];
  const left = ableOf(end.enemies);
  return (
    <tr
      ref={row}
      className={selected ? 'auto-row auto-row-selected' : 'auto-row'}
      data-testid={`auto-combat-${n}`}
      aria-selected={selected}
      onClick={() => {
        props.onSelect(n);
      }}
    >
      <th scope="row" className="num" title={shortNameOf({ id: run, combat: String(n) })}>
        {n}
      </th>
      <td className="num">{groupDigits(turn)}</td>
      <td title={`${name} · ${missionDetails(combat)} · ${place.name}`}>{name}</td>
      <td className="auto-wide" title={faction}>
        {faction}
      </td>
      <td className="auto-wide">{kind}</td>
      <td className="auto-widest" title={place.name}>
        {place.name}
      </td>
      <td className="num">
        {end.agents.length}
        <span className="muted"> v </span>
        {end.enemies.length}
      </td>
      <td
        className="num"
        title={`Combat rating of the Agents ${groupDigits(ratings.start.agents)}, of the Enemies ${groupDigits(ratings.start.enemies)}`}
      >
        {ratingsRatioText(ratings.start)}
      </td>
      <td className={`tone-${OUTCOME_TONES[end.outcome]}`}>
        {end.outcome}
        {props.parted ? (
          <span className="tone-warning" title="The Replay goes otherwise than its run from this Combat on">
            {' '}
            ≠
          </span>
        ) : null}
      </td>
      <td className="num">{groupDigits(roundsOf(end, props.roundTime))}</td>
      <td className={`num ${dead === 0 ? 'muted' : 'tone-bad'}`}>{dead}</td>
      <td className={`num ${incapacitated === 0 ? 'muted' : 'tone-warning'}`}>{incapacitated}</td>
      <td className="num">{shareText(healthLostOf(end.agents))}</td>
      <td className={`num ${left === 0 ? 'muted' : ''}`}>{left}</td>
      {props.timed ? <td className="num auto-wide muted">{ms === null ? '–' : workText(ms)}</td> : null}
      <td className="auto-actions">
        <Button
          testId={`auto-watch-${n}`}
          tooltip="Watch the Combat just as it was fought"
          disabledReason={props.fought ? null : 'Nobody fought it, so there is nothing to watch'}
          onClick={() => {
            props.onWatch(combat);
          }}
        >
          Watch
        </Button>
        <Button
          testId={`auto-what-if-${n}`}
          tooltip={`${props.fought ? 'Fight the Combat again' : 'Have the two teams fight each other'} as many Tactical combats, each with another seed`}
          onClick={() => {
            props.onWhatIf(combat);
          }}
        >
          What if
        </Button>
      </td>
    </tr>
  );
});

function Combats(props: {
  run: PlayedRun;
  selected: number | null;
  onSelect: (n: number) => void;
  onWatch: (combat: RunCombat) => void;
  onWhatIf: (combat: RunCombat) => void;
}) {
  const { run } = props;
  const roundTime = useRoundTime();
  const parted = run.replay?.otherwise?.combat ?? null;
  const decided = decidedBy(run.setup);
  const timed = decided === 'tactical';
  const { combats } = run.body;
  return (
    <div className="auto-combats">
      <table data-testid="auto-combats">
        <colgroup>
          <col className="auto-col-place" />
          <col className="auto-col-turn" />
          <col />
          <col className="auto-col-faction auto-wide" />
          <col className="auto-col-kind auto-wide" />
          <col className="auto-col-map auto-widest" />
          <col className="auto-col-sides" />
          <col className="auto-col-ratio" />
          <col className="auto-col-outcome" />
          <col className="auto-col-count" />
          <col className="auto-col-count" />
          <col className="auto-col-count" />
          <col className="auto-col-count" />
          <col className="auto-col-count" />
          {timed ? <col className="auto-col-work auto-wide" /> : null}
          <col className="auto-col-actions" />
        </colgroup>
        <thead>
          <tr>
            <th className="num">#</th>
            <th className="num">Turn</th>
            <th>Mission site</th>
            <th className="auto-wide">Faction</th>
            <th className="auto-wide">Kind</th>
            <th className="auto-widest">Combat map</th>
            <th className="num" title="Agents against Enemies">
              Sides
            </th>
            <th
              className="num"
              title="The Combat rating of the Agents as a percentage of that of the Enemies, at the start"
            >
              Rating
            </th>
            <th>Outcome</th>
            <th className="num" title="Combat rounds">
              Rnd
            </th>
            <th className="num" title="Agents dead at the end">
              Dead
            </th>
            <th className="num" title="Agents Incapacitated at the end">
              Inc
            </th>
            <th className="num" title="The share of the Health with which the Agents started that they lost">
              Hurt
            </th>
            <th className="num" title="Enemies still Able to fight at the end">
              Left
            </th>
            {timed ? (
              <th className="num auto-wide" title="How long the computer worked on it">
                Work
              </th>
            ) : null}
            <th />
          </tr>
        </thead>
        <tbody>
          {combats.map((combat) => (
            <CombatRow
              key={combat.n}
              run={run.id}
              combat={combat}
              roundTime={roundTime}
              selected={combat.n === props.selected}
              parted={combat.n === parted}
              timed={timed}
              fought={isFought(decided)}
              onSelect={props.onSelect}
              onWatch={props.onWatch}
              onWhatIf={props.onWhatIf}
            />
          ))}
        </tbody>
      </table>
      {combats.length === 0 ? (
        <p className="muted">{isRead(run) ? 'No Combat was fought yet.' : 'Reading the run.'}</p>
      ) : null}
    </div>
  );
}

/* The charts */

const Charts = memo(function Charts({
  id,
  setup,
  gameBuild,
  body,
}: Pick<PlayedRun, 'id' | 'setup' | 'body'> & { gameBuild: string }) {
  const { turns, now, game, combats } = body;
  const charts = useMemo(() => {
    const last = turns.at(-1)?.entry.turn ?? 0;
    const open = now !== null && now.open.turn > last ? now : null;
    return agencyCharts({
      entries: turns.map(({ entry }) => entry),
      open: open?.open ?? null,
      moneyAtStartOfTurn: [
        ...turns.flatMap(({ entry: { turn }, moneyAtStart }) =>
          moneyAtStart === null ? [] : [{ turn, value: moneyAtStart }],
        ),
        ...(open === null || open.moneyAtStart === null
          ? []
          : [{ turn: open.open.turn, value: open.moneyAtStart }]),
      ],
      capUpgrades: capUpgradeIds(game?.upgrades ?? []),
      sites: now?.sites ?? [],
      ranks: game?.ranks ?? [],
      agentParameters: game?.agentParameters ?? {},
    });
  }, [turns, now, game]);
  return (
    <ChartGrid
      testId="auto-charts"
      bases={[
        basisOfRuns({
          id,
          played: playedWith(setup),
          gameBuild,
          combats: several(combats.length, 'Combat'),
          leastOddsPct: game?.leastOddsPct,
        }),
      ]}
    >
      <LineChart
        fitted
        title="Panic"
        unit="%"
        points={turns.map(({ entry, panicAfterHundredths }) => ({
          turn: entry.turn,
          value: panicAfterHundredths / 100,
        }))}
        valueText={(value) => decimalText(Math.round(value * 100))}
        testId="auto-panic"
        {...(game === null ? {} : { limit: game.panicLimit })}
      />
      {charts.map((chart) => (
        <SeriesChart key={chart.key} chart={chart} fitted />
      ))}
    </ChartGrid>
  );
});

/* The run */

/** What the left half of a run shows: what the Autopilot AI did in each Turn, or the Combats. */
export type RunPart = 'turns' | 'combats';

/** What a Replay came to against the run that it plays again; null for a run that is none. */
function ReplayLine({ run }: { run: PlayedRun }) {
  const of = run.replay?.of.head ?? null;
  const id = of?.id ?? run.head?.replayOf?.run ?? null;
  if (id === null) {
    return null;
  }
  const otherwise = run.replay?.otherwise ?? null;
  const from = otherwise?.turn ?? run.head?.replayOf?.otherwiseFrom ?? null;
  const builds =
    of !== null && of.gameBuild !== GAME_BUILD
      ? ` That one was played by the Game build ${of.gameBuild}, this one by ${GAME_BUILD}.`
      : '';
  // A run that was stopped says nothing of the Turns after its last one.
  const goesOn = run.replay !== null && goesOnAfter(run.replay.of, run.body);
  const last = groupDigits(run.replay?.of.body.turns.length ?? 0);
  const went =
    from !== null
      ? `goes otherwise from Turn ${groupDigits(from)}${otherwise === null || otherwise.combat === null ? '' : `, Combat ${otherwise.combat},`} on`
      : goesOn
        ? `${run.head === null ? 'goes' : 'went'} exactly the same to Turn ${last}, after which that one was stopped, and on from there`
        : run.head === null
          ? 'goes the same so far'
          : run.replay === null
            ? 'went the same as far as that one'
            : 'went exactly the same, so it is not kept again';
  return (
    <p className={from === null ? 'tone-good' : 'tone-warning'} data-testid="auto-replay-line">
      A Replay of run {shortRunId(id)}: it {went}.{builds}
    </p>
  );
}

export function RunPane(props: {
  run: PlayedRun;
  selectedCombat: number | null;
  notes: readonly RunNote[];
  part: RunPart;
  onPart: (part: RunPart) => void;
  /** Whether it is kept, so that it has an address and can be deleted. */
  kept: boolean;
  /** Why a Replay cannot begin now; null where it can. */
  replayRefused: string | null;
  onCombat: (n: number) => void;
  onWatch: (combat: RunCombat) => void;
  onWhatIf: (combat: RunCombat) => void;
  onStop: () => void;
  onReplay: () => void;
  onAnotherSeed: () => void;
  onCopy: () => void;
  onDownload: (() => void) | null;
  onDelete: () => void;
}) {
  const { run, kept } = props;
  const body = useCalm(run.body, run.id);
  const { head, state, setup } = run;
  const turn = run.body.stats?.turn ?? head?.turn ?? 0;
  const stands: Standing = { ...playedWith(setup), state, ending: head?.ending ?? null, turn };
  const standing = standingOf(stands);
  const otherBuild = head !== null && head.gameBuild !== GAME_BUILD;
  return (
    <section className="pane auto-run" aria-label={`Run ${shortRunId(run.id)}`} data-testid="auto-run">
      <header className="auto-run-head">
        <h2>
          Run <span className="auto-id">{shortRunId(run.id)}</span>
        </h2>
        <span
          className={standing.tone === undefined ? undefined : `tone-${standing.tone}`}
          data-testid="auto-run-standing"
        >
          {standingText(stands)}
        </span>
        <span className="auto-run-buttons">
          {head === null ? (
            <Button
              testId="auto-stop"
              tooltip="Stop this run; what it has played so far is kept"
              onClick={props.onStop}
            >
              Stop
            </Button>
          ) : (
            <PlayAgain
              testId="auto"
              refused={props.replayRefused}
              onReplay={props.onReplay}
              onAnotherSeed={props.onAnotherSeed}
            />
          )}
          <Button
            testId="auto-copy-run"
            tooltip="Put its seed and all with which it was played into the Launch form, e.g. to play it with another value"
            onClick={props.onCopy}
          >
            Copy to Launch
          </Button>
          <CopyLink
            testId="auto-run-link"
            tooltip="The address at which the game shows this run"
            link={() =>
              wholeAddress(
                addressOf({
                  kind: 'run',
                  id: run.id,
                  combat: props.selectedCombat === null ? null : String(props.selectedCombat),
                }),
              )
            }
            disabledReason={kept ? null : 'A run has an address once it is kept'}
          />
          {props.onDownload === null ? null : (
            <Button
              testId="auto-download"
              tooltip="The file of the run"
              disabledReason={kept ? null : 'The run is not kept'}
              onClick={props.onDownload}
            >
              Download
            </Button>
          )}
          <Button
            testId="auto-delete"
            kind="danger"
            disabledReason={kept ? null : 'The run is not kept'}
            onClick={props.onDelete}
          >
            Delete
          </Button>
        </span>
      </header>
      <p className="auto-run-facts secondary">
        <span>
          Seed <code data-testid="auto-run-seed">{setup.seed}</code>
        </span>
        <span>{DECIDED_BY_NAMES[decidedBy(setup)]}</span>
        {playedWithFacts(setup).map(({ text, help }) => (
          <span key={text} title={help}>
            {text}
          </span>
        ))}
        <span title="How long the computer worked on the run: on its Turns, and on its Tactical combats">
          Work {durationText(run.ms.turns)}
          {decidedBy(setup) === 'tactical' ? ` + ${durationText(run.ms.combats)} on Tactical combats` : ''}
        </span>
        {otherBuild ? (
          <span
            title={`The present Game build is ${GAME_BUILD}. Each Combat still shows as it went. Where the present one plays by other rules, a Replay goes otherwise`}
          >
            Played by the Game build {head.gameBuild}
          </span>
        ) : null}
      </p>
      <ReplayLine run={run} />
      <Notes
        notes={props.notes}
        onCombat={(n) => {
          props.onPart('combats');
          props.onCombat(n);
        }}
      />
      {run.failure === null ? null : <p className="tone-bad">{run.failure}</p>}
      <Stats body={body} />
      <div className="auto-run-body">
        <div className="auto-run-part">
          <div className="auto-field-row">
            <Button
              testId="auto-part-turns"
              sound="select"
              tooltip="What the Autopilot AI did in each Turn, and what came of it"
              pressed={props.part === 'turns'}
              onClick={() => {
                props.onPart('turns');
              }}
            >
              Turn by Turn
            </Button>
            <Button
              testId="auto-part-combats"
              sound="select"
              tooltip="Each Combat of the run, to be watched or fought again"
              pressed={props.part === 'combats'}
              onClick={() => {
                props.onPart('combats');
              }}
            >
              Combats
            </Button>
          </div>
          {props.part === 'turns' ? (
            <TurnsTold body={body} />
          ) : (
            <Combats
              run={run}
              selected={props.selectedCombat}
              onSelect={props.onCombat}
              onWatch={props.onWatch}
              onWhatIf={props.onWhatIf}
            />
          )}
        </div>
        <Charts id={run.id} setup={setup} gameBuild={head?.gameBuild ?? GAME_BUILD} body={body} />
      </div>
    </section>
  );
}
