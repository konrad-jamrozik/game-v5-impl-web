/**
 * ASIM, An Autopilot run while it goes on, and Speed-up: the runs of a launch, one line for each, with their Combats
 * along their Turns, and above them what the runs gained by going on at once.
 */
import { memo, useEffect, useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { deadOf } from '../../simulators/runs/comparing.ts';
import { isRead } from '../autopilot-runs/kept-launch.ts';
import type { Launch, PlayedRun } from '../autopilot-runs/launching.ts';
import {
  durationText,
  eliminatedOf,
  missionCounts,
  several,
  shareText,
  speedUpText,
  standingOf,
  standingText,
  type Part,
  type Standing,
} from '../autopilot-runs/run-lines.ts';
import {
  STRIP_HEIGHT,
  STRIP_LINE,
  combatsNear,
  stripPaths,
  stripTurns,
} from '../autopilot-runs/run-strip.ts';
import {
  DECIDED_BY_NAMES,
  decidedBy,
  gainOf,
  playedWith,
  setupOf,
  shortRunId,
  type RunCombat,
} from '../../simulators/runs/run.ts';
import { combatMapCalled } from '../combat-maps.ts';
import { groupDigits, panicText } from '../format.ts';
import { theEngine } from '../store.ts';

/** A text of pieces, each in its tone. */
export function Parts({ parts }: { parts: readonly Part[] }) {
  return parts.map(({ text, tone }, place) =>
    tone === undefined ? (
      text
    ) : (
      <span key={place} className={`tone-${tone}`}>
        {text}
      </span>
    ),
  );
}

/** The time by `performance.now`, read anew a few times a second while `active`. */
function useClock(active: boolean): number {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (!active) {
      return undefined;
    }
    const timer = setInterval(() => {
      setNow(performance.now());
    }, 250);
    return () => {
      clearInterval(timer);
    };
  }, [active]);
  return now;
}

/** The length of a Combat round, in Ticks. */
export function useRoundTime(): number {
  const tools = theEngine().session.combatSimulator;
  return useMemo(() => {
    const rules = tools.getTacticalCombatParameters();
    return rules.ok ? rules.value.phaseTime : 1;
  }, [tools]);
}

/* What the runs gained */

function Tile(props: {
  label: string;
  tooltip: string;
  value: ReactNode;
  note?: ReactNode;
  testId: string;
  main?: boolean;
}) {
  return (
    <div className={`auto-tile${props.main === true ? ' auto-tile-main' : ''}`} title={props.tooltip}>
      <span className="label">{props.label}</span>
      <span className="auto-tile-value figure" data-testid={props.testId}>
        {props.value}
      </span>
      <span className="auto-tile-note muted">{props.note}</span>
    </div>
  );
}

const NOT_YET = <span className="muted">–</span>;

/** ASIM, Speed-up: how much time was saved as the runs went on at once, and how well that used the computer. */
export function GainTiles({ launch }: { launch: Launch }) {
  const { head, runs, state } = launch;
  const now = useClock(state === 'playing');
  const over = runs.filter((run) => run.head !== null).length;
  // One that was stopped before it began took no part.
  const played = runs.filter(({ ms }) => ms.turns > 0).length;
  const { times } = head;
  const gain = times === null ? null : gainOf(times, played);
  const elapsed = times?.elapsed ?? (state === 'playing' ? now - launch.begunAt : null);
  const measured =
    decidedBy(head) === 'tactical'
      ? 'Some of their Tactical combats were fought again once the last run had ended, with nothing else going on, to measure how much faster the computer is then'
      : 'One of the runs was played again once the last had ended, with nothing else going on, to measure how much faster the computer is then';
  // What hangs on how long the runs take alone, which is known a little later than their end.
  const unmeasured = state === 'measuring' ? 'measuring' : null;
  return (
    <section className="auto-tiles" aria-label="Speed-up">
      <Tile
        label="Runs over"
        tooltip="How many of the runs have ended"
        testId="auto-runs-over"
        value={
          <>
            {groupDigits(over)}
            <span className="muted"> / {groupDigits(runs.length)}</span>
          </>
        }
        note={state === 'starting' ? 'starting' : DECIDED_BY_NAMES[decidedBy(head)]}
      />
      <Tile
        label="Elapsed"
        tooltip="From the start of the runs to the end of the last one"
        testId="auto-elapsed"
        value={elapsed === null ? NOT_YET : durationText(elapsed)}
        note={times === null || times.threads === 0 ? null : several(times.threads, 'thread')}
      />
      <Tile
        label="One by one"
        tooltip={`How long all of the runs take one after the other, each alone on the computer. ${measured}`}
        testId="auto-alone"
        value={times === null || times.alone === null ? NOT_YET : durationText(times.alone)}
        note={
          times === null || times.alone === null
            ? unmeasured
            : played < 2
              ? null
              : `${groupDigits(played)} × ${durationText(times.alone / played)}`
        }
      />
      <Tile
        label="Time saved"
        tooltip="How much sooner the runs were over than one after the other"
        testId="auto-saved"
        value={gain === null ? NOT_YET : durationText(Math.max(0, gain.saved))}
        note={
          gain === null || times === null || times.alone === null
            ? unmeasured
            : `${shareText(Math.max(0, gain.saved) / times.alone)} less`
        }
      />
      <Tile
        main
        label="Speed-up"
        tooltip="How many times faster the runs were at once than one after the other"
        testId="auto-speed-up"
        value={gain === null ? NOT_YET : speedUpText(gain.speedUp)}
        note={gain === null ? unmeasured : `of ${groupDigits(gain.atOnce)}× at best`}
      />
      <Tile
        main
        label="Efficiency"
        tooltip="The Speed-up divided by how many runs went on at once: the share of a computer of its own that each run had"
        testId="auto-efficiency"
        value={gain === null ? NOT_YET : shareText(gain.efficiency, 1)}
        note={
          gain === null
            ? unmeasured
            : gain.perThread === null
              ? 'for each run'
              : `${shareText(gain.perThread, 1)} for each thread`
        }
      />
    </section>
  );
}

/* The runs */

const tooltipOf = (combats: readonly RunCombat[]): string =>
  combats
    .map(
      ({ n, turn, name, end }) =>
        `${n}. T${groupDigits(turn)} ${name}: ${end.outcome}, ${deadOf(end.agents)} of ${end.agents.length} Agents dead`,
    )
    .join('\n');

/** How near to a Combat the pointer has to be, in pixels. */
const POINTER_REACH = 8;

function Strip(props: {
  combats: readonly RunCombat[];
  turn: number;
  turns: number;
  selected: number | null;
  onCombat: (n: number) => void;
}) {
  const { combats, turn, turns, selected } = props;
  const paths = useMemo(() => stripPaths(combats), [combats]);
  const [pointed, setPointed] = useState<readonly RunCombat[]>([]);
  const chosen = combats.find(({ n }) => n === selected);
  const near = (event: MouseEvent<SVGSVGElement>): readonly RunCombat[] => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = Math.floor(((event.clientX - box.left) / box.width) * turns) + 1;
    return combatsNear(combats, at, (POINTER_REACH / box.width) * turns);
  };
  return (
    <span className="auto-strip" title={pointed.length === 0 ? undefined : tooltipOf(pointed)}>
      <svg
        viewBox={`0 0 ${turns} ${STRIP_HEIGHT}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={several(combats.length, 'Combat')}
        onMouseMove={(event) => {
          setPointed(near(event));
        }}
        onMouseLeave={() => {
          setPointed([]);
        }}
        onClick={(event) => {
          const [first] = near(event);
          if (first !== undefined) {
            event.stopPropagation();
            props.onCombat(first.n);
          }
        }}
      >
        <rect className="auto-strip-line" x={0} y={STRIP_LINE - 0.5} width={turn} height={1} />
        <path className="auto-won" d={paths.Won} />
        <path className="auto-retreated" d={paths.Retreated} />
        <path className="auto-wiped" d={paths.Wiped} />
      </svg>
      {chosen === undefined ? null : (
        <span className="auto-strip-chosen" style={{ left: `${((chosen.turn - 0.5) / turns) * 100}%` }} />
      )}
    </span>
  );
}

/** The Tactical combat that a run waits for, e.g. "Forest outpost 12 v 9, round 7". */
const UnderWay = memo(function UnderWay({
  underWay,
  roundTime,
}: {
  underWay: NonNullable<PlayedRun['underWay']>;
  roundTime: number;
}) {
  const { setupSeed, standing } = underWay;
  const { map, agents, enemies } = useMemo(() => {
    const setup = setupOf(setupSeed);
    const id = typeof setup?.map === 'string' ? setup.map : (setup?.map.name ?? '');
    return {
      map: combatMapCalled(id)?.map.name ?? id,
      agents: setup?.agents.length ?? 0,
      enemies: setup?.enemies.length ?? 0,
    };
  }, [setupSeed]);
  return standing === null ? (
    <span className="muted">
      {map} {agents} v {enemies}, waiting
    </span>
  ) : (
    <>
      {map}{' '}
      <span className="figure">
        {standing.agents} v {standing.enemies}
      </span>
      <span className="muted">, round {Math.floor(standing.time / roundTime) + 1}</span>
    </>
  );
});

/** Which of the columns that the stats of a run fill give way in a narrower table. */
const statColumns = (fighting: boolean): readonly string[] => [
  '',
  'auto-wide',
  '',
  '',
  'auto-roomy',
  'auto-wide',
  'auto-wide',
  fighting ? 'auto-wide' : 'auto-roomy',
  'auto-roomy',
];

const RunRow = memo(function RunRow(props: {
  run: PlayedRun;
  turns: number;
  roundTime: number;
  fighting: boolean;
  selected: boolean;
  selectedCombat: number | null;
  onSelect: (run: string, combat: number | null) => void;
}) {
  const { run, onSelect } = props;
  const { stats, combats } = run.body;
  // The Advance turn that ends a Campaign begins one more Turn, in which nobody plays.
  const turn = run.head?.ending?.turn ?? stats?.turn ?? run.head?.turn ?? 0;
  const stands: Standing = {
    ...playedWith(run.setup),
    state: run.state,
    ending: run.head?.ending ?? null,
    turn,
  };
  const standing = standingOf(stands);
  const replayed = run.replay !== null || run.head?.replayOf != null;
  const otherwise = run.replay?.otherwise?.turn ?? run.head?.replayOf?.otherwiseFrom ?? null;
  return (
    <tr
      className={props.selected ? 'auto-row auto-row-selected' : 'auto-row'}
      data-testid={`auto-run-${run.place}`}
      data-state={run.state}
      aria-selected={props.selected}
      onClick={() => {
        onSelect(run.id, null);
      }}
    >
      <th scope="row" className="num" title={`${shortRunId(run.id)}, seed ${run.setup.seed}`}>
        {run.place}
      </th>
      <td title={run.failure ?? standingText(stands)}>
        <span className={standing.tone === undefined ? undefined : `tone-${standing.tone}`}>
          {standing.text}
        </span>
        {replayed ? (
          <span
            className={otherwise === null ? 'tone-good' : 'tone-warning'}
            title={
              otherwise === null
                ? 'A Replay that goes the same as its run'
                : `A Replay that goes otherwise than its run from Turn ${groupDigits(otherwise)} on`
            }
          >
            {otherwise === null ? ' =' : ' ≠'}
          </span>
        ) : null}
      </td>
      <td className="auto-strip-cell">
        <Strip
          combats={combats}
          turn={turn}
          turns={props.turns}
          selected={props.selectedCombat}
          onCombat={(n) => {
            onSelect(run.id, n);
          }}
        />
      </td>
      <td className="num">{groupDigits(turn)}</td>
      {stats === null ? (
        // A cell for each, since one across all of them would count those that gave way as well.
        statColumns(props.fighting).map((column, place) => (
          <td key={place} className={`muted ${column}`}>
            {place === 0 && !isRead(run) ? 'Reading' : null}
          </td>
        ))
      ) : (
        <>
          <td className="num">{panicText(stats.panicHundredths)}</td>
          <td className={`num auto-wide${stats.money < 0 ? ' tone-bad' : ''}`}>{groupDigits(stats.money)}</td>
          <td className="num">
            {groupDigits(stats.agents)}
            <span className="muted">/{groupDigits(stats.agentCap)}</span>
          </td>
          <td className={`num${stats.killed > 0 ? ' tone-bad' : ' muted'}`}>{groupDigits(stats.killed)}</td>
          <td className="num auto-roomy">{groupDigits(stats.ratingFresh)}</td>
          <td className="num auto-wide">
            <Parts parts={missionCounts(stats.missions.Response)} />
          </td>
          <td className="num auto-wide">
            <Parts parts={missionCounts(stats.missions.Initiative)} />
          </td>
          <td className={`num ${props.fighting ? 'auto-wide' : 'auto-roomy'}`}>
            {groupDigits(eliminatedOf(stats))}
            <span className="muted">/{groupDigits(stats.factions.length)}</span>
          </td>
          <td className="num auto-roomy">{groupDigits(combats.length)}</td>
        </>
      )}
      {props.fighting ? (
        <td className="auto-under-way">
          {run.underWay === null ? null : <UnderWay underWay={run.underWay} roundTime={props.roundTime} />}
        </td>
      ) : null}
    </tr>
  );
});

const OUTCOME_KEY = [
  ['auto-key-won', 'Won'],
  ['auto-key-retreated', 'Retreated'],
  ['auto-key-wiped', 'Wiped'],
] as const;

/** What the three colours of Combat outcomes mean. */
export function OutcomeKey() {
  return (
    <span className="auto-key">
      {OUTCOME_KEY.map(([className, name]) => (
        <span key={name}>
          <i className={className} />
          {name}
        </span>
      ))}
    </span>
  );
}

/** More runs than these stand closer together, so that 50 of them show at once on a tall screen. */
const ROOMY_RUNS = 30;

export function RunsTable(props: {
  launch: Launch;
  selected: string | null;
  selectedCombat: number | null;
  /** With the number of a Combat where one was pressed. */
  onSelect: (run: string, combat: number | null) => void;
}) {
  const { launch, selected } = props;
  const roundTime = useRoundTime();
  const turns = stripTurns(launch.runs.map(({ body, head }) => body.stats?.turn ?? head?.turn ?? 0));
  const fighting = launch.runs.some(({ head, setup }) => head === null && decidedBy(setup) === 'tactical');
  const ticks = Array.from({ length: Math.floor(turns / 50) }, (_, place) => (place + 1) * 50).filter(
    (tick) => tick < turns,
  );
  return (
    <div className="auto-runs-scroll">
      <table
        className={`auto-runs${launch.runs.length > ROOMY_RUNS ? ' auto-runs-dense' : ''}`}
        data-testid="auto-runs"
      >
        <colgroup>
          <col className="auto-col-place" />
          <col className="auto-col-state" />
          <col />
          <col className="auto-col-turn" />
          <col className="auto-col-panic" />
          <col className="auto-col-money auto-wide" />
          <col className="auto-col-agents" />
          <col className="auto-col-killed" />
          <col className="auto-col-rating auto-roomy" />
          <col className="auto-col-missions auto-wide" />
          <col className="auto-col-missions auto-wide" />
          <col className={`auto-col-factions ${fighting ? 'auto-wide' : 'auto-roomy'}`} />
          <col className="auto-col-combats auto-roomy" />
          {fighting ? <col className="auto-col-under-way" /> : null}
        </colgroup>
        <thead>
          <tr>
            <th className="num" title="The number of the run in its launch">
              #
            </th>
            <th>Run</th>
            <th className="auto-strip-head">
              <span className="auto-strip-legend">Combats by Turn</span>
              {ticks.map((tick) => (
                <span key={tick} className="auto-strip-tick" style={{ left: `${(tick / turns) * 100}%` }}>
                  T{groupDigits(tick)}
                </span>
              ))}
            </th>
            <th className="num">Turn</th>
            <th className="num">Panic</th>
            <th className="num auto-wide">Money</th>
            <th className="num" title="Serving Agents of the Agent cap">
              Agents
            </th>
            <th className="num" title="Agents Killed">
              Killed
            </th>
            <th
              className="num auto-roomy"
              title="The Combat rating of all Serving Agents together, if they were Rested and unhurt"
            >
              Rating
            </th>
            <th className="num auto-wide" title="Response Mission sites: Won / Lost / Expired">
              Response
            </th>
            <th className="num auto-wide" title="Initiative Mission sites: Won / Lost / Expired">
              Initiative
            </th>
            <th className={`num ${fighting ? 'auto-wide' : 'auto-roomy'}`} title="Eliminated Factions">
              Factions
            </th>
            <th className="num auto-roomy" title="How many Combats were fought">
              Combats
            </th>
            {fighting ? <th title="The Tactical combat that is fought for the run now">Under way</th> : null}
          </tr>
        </thead>
        <tbody>
          {launch.runs.map((run) => (
            <RunRow
              key={run.id}
              run={run}
              turns={turns}
              roundTime={roundTime}
              fighting={fighting}
              selected={run.id === selected}
              selectedCombat={run.id === selected ? props.selectedCombat : null}
              onSelect={props.onSelect}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}
