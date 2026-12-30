/**
 * ASIM, What-if and Comparison: one Combat of an Autopilot run, to be watched as either kind with any seed, or fought
 * again many times at once, and what these fights came to: in words, in the plots of a few measures, Agent by Agent, and
 * one by one.
 */
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { GAME_BUILD } from '../../engine/index.ts';
import { addressOf, shortNameOf } from '../../simulators/runs/addresses.ts';
import { countsWith, type Choices } from '../autopilot-runs/choices.ts';
import {
  MEASURES,
  OUTCOMES,
  ableOf,
  deadOf,
  healthLostOf,
  incapacitatedOf,
  roundsOf,
  type AgentFate,
  type Measure,
} from '../../simulators/runs/comparing.ts';
import {
  OUTCOME_TONES,
  durationText,
  endDetails,
  foughtAs,
  several,
  shareText,
  workText,
} from '../autopilot-runs/run-lines.ts';
import {
  COMBAT_KINDS,
  COMBAT_KIND_NAMES,
  isFought,
  setupOf,
  shortRunId,
  withSeed,
  type CombatEnd,
  type CombatKind,
  type DecidedBy,
} from '../../simulators/runs/run.ts';
import {
  countsText,
  namesText,
  referenceText,
  rangeText,
  valueText,
  verdictsOf,
} from '../autopilot-runs/what-if-lines.ts';
import { AXIS_BAND, DOT, agentGrid, measureScene, type AgentGrid } from '../autopilot-runs/what-if-scene.ts';
import {
  MOST_COMBATS,
  combatCalled,
  outcomesOf,
  setupSeedOf,
  type AskedCombat,
  type WhatIfCombat,
  type WhatIfSetup,
} from '../../simulators/runs/what-if.ts';
import type { ShownWhatIf } from '../autopilot-runs/what-ifs.ts';
import { fightToday, type GoesOtherwise, type ToWatch } from '../autopilot-runs/watching.ts';
import { newSeed } from '../tactical-combat/combat-model.ts';
import { groupDigits } from '../format.ts';
import { Button, NumberField } from '../ui.tsx';
import { placeOf, wholeAddress } from './AutopilotRun.tsx';
import { RUNS_FOLDER, fileNameOf } from '../../simulators/runs/run-files.ts';
import { OutcomeKey, useRoundTime } from './AutopilotRuns.tsx';
import { usePlotSize } from './ChartFullScreen.tsx';
import { CopyLink } from './FightTimeline.tsx';

/** What a Combat of a run is asked about: the Combat, and the two sides and the Combat map that it was fought with. */
export interface Asked {
  readonly combat: AskedCombat;
  readonly setupSeed: string;
  /** The Game build that fought it in the run. */
  readonly gameBuild: string;
}

/** A button that copies a text, and says so. */
function CopyText(props: { testId: string; label: string; tooltip: string; text: () => string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      testId={props.testId}
      sound="select"
      tooltip={props.tooltip}
      onClick={() => {
        void navigator.clipboard?.writeText(props.text()).then(() => {
          setCopied(true);
          setTimeout(() => {
            setCopied(false);
          }, 1500);
        });
      }}
    >
      {copied ? 'Copied' : props.label}
    </Button>
  );
}

function KindButtons(props: { kind: CombatKind; testId: string; onKind: (kind: CombatKind) => void }) {
  return COMBAT_KINDS.map((kind) => (
    <Button
      key={kind}
      testId={`${props.testId}-${kind}`}
      sound="select"
      pressed={props.kind === kind}
      onClick={() => {
        props.onKind(kind);
      }}
    >
      {COMBAT_KIND_NAMES[kind]}
    </Button>
  ));
}

/** The seed of a fight in a field, with what puts another one into it. */
function SeedField(props: {
  seed: string;
  onSeed: (seed: string) => void;
  testId: string;
  tooltip: string;
  children?: ReactNode;
}) {
  return (
    <label className="field">
      <span title={props.tooltip}>Seed</span>
      <span className="auto-field-row">
        <input
          data-testid={props.testId}
          value={props.seed}
          onChange={(event) => {
            props.onSeed(event.target.value);
          }}
        />
        {props.children}
        <Button
          testId={`${props.testId}-new`}
          tooltip="Another seed, chosen at random"
          onClick={() => {
            props.onSeed(newSeed(Math.random(), props.seed));
          }}
        >
          New seed
        </Button>
      </span>
    </label>
  );
}

/** What is watched of a Combat; what it is called is known around this pane. */
interface CombatToWatch extends Pick<ToWatch, 'setupSeed' | 'kind' | 'end'> {
  /** Whether it shows as it went, whatever the present Game build makes of it. */
  readonly asItWent: boolean;
}

/** How the present Game build fights the Combat: otherwise, or as a word says. */
type Today =
  | { readonly state: 'notAsked' | 'fought' | 'same' }
  | { readonly state: 'failed'; readonly why: string }
  | ({ readonly state: 'otherwise' } & GoesOtherwise);

/**
 * ASIM, Watching a Combat: has the present Game build fight a Combat that another one fought, to tell whether it goes
 * otherwise now. Where the game is changed as it runs, i.e. by the development server, the name of its Game build says
 * nothing, so every Combat is fought there. Of one that nobody fought there is nothing to compare.
 */
function useToday({ combat: { run, n, kind, end }, setupSeed, gameBuild }: Asked): Today {
  const asks = isFought(kind) && (gameBuild !== GAME_BUILD || import.meta.env.DEV);
  const [today, setToday] = useState<Today>({ state: asks ? 'fought' : 'notAsked' });
  useEffect(() => {
    if (!asks) {
      return undefined;
    }
    let closed = false;
    const tell = (next: Today) => {
      if (!closed) {
        setToday(next);
      }
    };
    const { told, stop } = fightToday({ setupSeed, kind, end, kept: { id: run, combat: String(n) } });
    told.then(
      (otherwise) => {
        tell(otherwise === null ? { state: 'same' } : { state: 'otherwise', ...otherwise });
      },
      (error: unknown) => {
        tell({ state: 'failed', why: error instanceof Error ? error.message : String(error) });
      },
    );
    return () => {
      closed = true;
      stop();
    };
  }, [asks, setupSeed, kind, end, run, n]);
  return today;
}

/** What is said of that. */
function TodayLine({ today, roundTime }: { today: Today; roundTime: number }) {
  switch (today.state) {
    case 'notAsked':
      return null;
    case 'fought':
      return <span className="muted">The present Game build fights it now, to compare.</span>;
    case 'same':
      return <span className="secondary">The present Game build fights it just as it went.</span>;
    case 'failed':
      return <span className="tone-bad">The present Game build cannot fight it: {today.why}</span>;
    case 'otherwise':
      return (
        <span className="tone-warning">
          The present Game build fights it otherwise{today.from === null ? '' : ` ${today.from}`}:{' '}
          {today.end.outcome}, {endDetails(today.end, roundsOf(today.end, roundTime))}
        </span>
      );
  }
}

/** ASIM, Watching a Combat: the Combat once more, as either kind and with any seed. */
function WatchForm(props: { asked: Asked; watching: boolean; onWatch: (what: CombatToWatch) => void }) {
  const { combat, setupSeed } = props.asked;
  const today = useToday(props.asked);
  const roundTime = useRoundTime();
  const own = useMemo(() => setupOf(setupSeed)?.seed ?? '', [setupSeed]);
  const wasFought = isFought(combat.kind);
  const [kind, setKind] = useState<CombatKind>(isFought(combat.kind) ? combat.kind : 'tactical');
  const [seed, setSeed] = useState(own);
  const typed = seed.trim();
  const again = typed === own && kind === combat.kind;
  return (
    <section className="auto-form" aria-label="Watch">
      <h3 className="label">Watch</h3>
      <div className="field">
        <span title="How it is fought this time">Fought as</span>
        <div className="auto-field-row">
          <KindButtons kind={kind} testId="auto-watch-kind" onKind={setKind} />
        </div>
      </div>
      <SeedField
        seed={seed}
        onSeed={setSeed}
        testId="auto-watch-seed"
        tooltip={
          wasFought
            ? 'With the seed that it had in the run, and as the kind of Combat that it was, it goes exactly as it did'
            : 'Another seed gives another fight between the same two teams'
        }
      >
        <Button
          testId="auto-watch-seed-own"
          tooltip="The seed that it had in the run"
          disabledReason={typed === own ? 'It is the seed of the run' : null}
          onClick={() => {
            setSeed(own);
          }}
        >
          Its own
        </Button>
      </SeedField>
      <Button
        kind="primary"
        testId="auto-watch"
        tooltip={
          again
            ? 'It goes exactly as it did in the run'
            : wasFought
              ? 'It goes otherwise than it did in the run'
              : 'The two teams fight each other, which they did not in the run'
        }
        disabledReason={props.watching ? 'It is being fought' : typed === '' ? 'A Combat needs a seed' : null}
        onClick={() => {
          const seeded = typed === own ? setupSeed : withSeed(setupSeed, typed);
          if (seeded !== null) {
            props.onWatch({ setupSeed: seeded, kind, end: again ? combat.end : null, asItWent: again });
          }
        }}
      >
        {props.watching ? 'Fighting' : again ? 'Watch as it was' : 'Watch'}
      </Button>
      <p className="auto-today" data-testid="auto-today" data-state={today.state}>
        <TodayLine today={today} roundTime={roundTime} />
        {today.state === 'otherwise' && wasFought ? (
          <Button
            testId="auto-watch-today"
            tooltip="The same Combat, fought by the rules of the present Game build"
            disabledReason={props.watching ? 'It is being fought' : null}
            onClick={() => {
              props.onWatch({ setupSeed, kind, end: today.end, asItWent: false });
            }}
          >
            Watch as it goes today
          </Button>
        ) : null}
      </p>
    </section>
  );
}

const SPLITS = [
  { tactical: MOST_COMBATS, quick: 0 },
  { tactical: MOST_COMBATS / 2, quick: MOST_COMBATS / 2 },
  { tactical: 0, quick: MOST_COMBATS },
] as const;

/** ASIM, What-if: the Combat many times at once, each with a seed of its own. */
function WhatIfForm(props: {
  asked: Asked;
  counts: Choices['whatIf'];
  onCounts: (counts: Choices['whatIf']) => void;
  onBegin: (setup: WhatIfSetup) => void;
}) {
  const { counts, onCounts } = props;
  const [seed, setSeed] = useState(() => newSeed(Math.random(), ''));
  const count = counts.tactical + counts.quick;
  const typed = seed.trim();
  return (
    <section className="auto-form" aria-label="What-if">
      <h3 className="label">What if</h3>
      <div className="field">
        <span title={`How many of each kind are fought at once, together at most ${MOST_COMBATS}`}>
          Tactical combats and Quick combats
        </span>
        <div className="auto-field-row">
          {COMBAT_KINDS.map((kind) => (
            <span key={kind} className={`auto-count auto-count-${kind}`}>
              <NumberField
                label={`${COMBAT_KIND_NAMES[kind]}s`}
                testId={`auto-count-${kind}`}
                stored={String(counts[kind])}
                onCommit={(text) => {
                  onCounts(countsWith(counts, kind, text === '' ? 0 : Number(text)));
                }}
              />
            </span>
          ))}
          {SPLITS.map((split) => (
            <Button
              key={split.tactical}
              testId={`auto-split-${split.tactical}-${split.quick}`}
              sound="select"
              tooltip={`${split.tactical} Tactical combats and ${split.quick} Quick combats`}
              pressed={counts.tactical === split.tactical && counts.quick === split.quick}
              onClick={() => {
                onCounts(split);
              }}
            >
              {split.tactical} + {split.quick}
            </Button>
          ))}
        </div>
      </div>
      <SeedField
        seed={seed}
        onSeed={setSeed}
        testId="auto-what-if-seed"
        tooltip="Each Combat has this seed with its own number after it. The Tactical combat and the Quick combat with the same number have the same seed"
      />
      <Button
        kind="primary"
        testId="auto-what-if"
        disabledReason={
          count === 0 ? 'A What-if needs a Combat' : typed === '' ? 'The Combats need a seed' : null
        }
        onClick={() => {
          props.onBegin({ setupSeed: props.asked.setupSeed, seed: typed, counts });
          setSeed((was) => newSeed(Math.random(), was));
        }}
      >
        Fight {several(count, 'Combat')}
      </Button>
    </section>
  );
}

/* What it came to */

/** The Combat that the pointer rests on in one of the plots, which every plot then shows. */
interface Pointing {
  readonly pointed: string | null;
  readonly onPoint: (called: string | null) => void;
}

function OutcomeBars({ combats }: { combats: readonly WhatIfCombat[] }) {
  const counts = outcomesOf(combats);
  return (
    <figure className="auto-plot" data-testid="auto-outcomes">
      <figcaption>
        <h4>Combat outcome</h4>
        <OutcomeKey />
      </figcaption>
      {COMBAT_KINDS.map((kind) => {
        const own = counts[kind];
        const n = OUTCOMES.reduce((sum, outcome) => sum + own[outcome], 0);
        return n === 0 ? null : (
          <div
            key={kind}
            className="auto-outcome-line"
            title={`${COMBAT_KIND_NAMES[kind]}s: ${countsText(own)}`}
          >
            <span>
              <i className={`auto-kind auto-kind-${kind}`} /> {COMBAT_KIND_NAMES[kind]}s
            </span>
            <span className="auto-outcome-bar">
              {OUTCOMES.map((outcome) =>
                own[outcome] === 0 ? null : (
                  <span
                    key={outcome}
                    className={`auto-key-${outcome.toLowerCase()}`}
                    style={{ flexGrow: own[outcome] }}
                  >
                    {own[outcome] / n >= 0.08 ? own[outcome] : ''}
                  </span>
                ),
              )}
            </span>
            <span className="num">{shareText(own.Won / n)} Won</span>
          </div>
        );
      })}
    </figure>
  );
}

const MeasurePlot = memo(function MeasurePlot(
  props: {
    measure: Measure;
    combats: readonly WhatIfCombat[];
    asked: AskedCombat;
    roundTime: number;
  } & Pointing,
) {
  const { measure, combats, asked, roundTime, pointed, onPoint } = props;
  const [plot, size] = usePlotSize(true);
  const width = size?.width ?? 0;
  const scene = useMemo(
    () =>
      width === 0 ? null : measureScene({ measure, combats, asked: asked.end, roundTime, width, room: 84 }),
    [measure, combats, asked.end, roundTime, width],
  );
  const values = useMemo(
    () => new Map(combats.map((combat) => [combatCalled(combat), measure.of(combat.end, roundTime)])),
    [combats, measure, roundTime],
  );
  const own = measure.of(asked.end, roundTime);
  // The marker of the Combat of the run stays whole at both ends of the scale.
  const marker = Math.min(width - 7, Math.max(7, scene?.asked ?? 0));
  return (
    <figure className="auto-plot" data-testid={`auto-measure-${measure.id}`}>
      <figcaption title={measure.tooltip}>
        <h4>{measure.name}</h4>
        <span className="auto-plot-note">
          {pointed !== null && values.has(pointed) ? (
            <>
              {pointed} <b>{valueText(measure, values.get(pointed) ?? 0)}</b>
            </>
          ) : (
            <>
              in the run <b>{valueText(measure, own)}</b>
            </>
          )}
        </span>
      </figcaption>
      <div ref={plot} className="auto-measure" style={{ minHeight: scene?.height ?? 60 }}>
        {scene === null ? null : (
          <svg
            width={width}
            height={scene.height}
            role="img"
            aria-label={scene.groups
              .map(
                ({ kind, spread }) =>
                  `${COMBAT_KIND_NAMES[kind]}s: median ${valueText(measure, spread.median)}, from ${valueText(measure, spread.least)} to ${valueText(measure, spread.most)}`,
              )
              .join('. ')}
            onMouseLeave={() => {
              onPoint(null);
            }}
          >
            {scene.groups.map(({ kind, half, median }) => {
              const [top, bottom] =
                kind === 'tactical' ? [0, scene.axis] : [scene.axis + AXIS_BAND, scene.height];
              return (
                <g key={kind} className={`auto-group-${kind}`}>
                  <rect
                    className="auto-half"
                    x={Math.min(...half) - 3}
                    width={Math.abs(half[1] - half[0]) + 6}
                    y={top}
                    height={Math.max(0, bottom - top)}
                  />
                  <line className="auto-median" x1={median} x2={median} y1={top} y2={bottom} />
                </g>
              );
            })}
            <line className="auto-axis" x1={0} x2={width} y1={scene.axis + 1} y2={scene.axis + 1} />
            <line
              className="auto-axis"
              x1={0}
              x2={width}
              y1={scene.axis + AXIS_BAND - 1}
              y2={scene.axis + AXIS_BAND - 1}
            />
            {scene.ticks.map(({ x, value }) =>
              // The marker would cover a figure so near to it.
              Math.abs(x - marker) < (measure.isShare ? 24 : 14) ? null : (
                <text
                  key={value}
                  className="chart-tick"
                  x={Math.min(width - 2, Math.max(2, x))}
                  y={scene.axis + AXIS_BAND / 2 + 4}
                  textAnchor={x < 12 ? 'start' : x > width - 16 ? 'end' : 'middle'}
                >
                  {valueText(measure, value)}
                </text>
              ),
            )}
            <path
              className="auto-asked"
              d={`M${marker} ${scene.axis - 1}l6 6v${AXIS_BAND - 10}l-6 6l-6 -6v${10 - AXIS_BAND}z`}
            >
              <title>{`In the run${foughtAs(asked.kind)}: ${valueText(measure, own)}`}</title>
            </path>
            {scene.groups.map(({ kind, dots }) => (
              <g key={kind} className={`auto-group-${kind}`}>
                {dots.map(({ called, x, y }) => (
                  <circle
                    key={called}
                    className={pointed === called ? 'auto-dot auto-dot-pointed' : 'auto-dot'}
                    cx={x}
                    cy={y}
                    r={DOT / 2}
                    onMouseEnter={() => {
                      onPoint(called);
                    }}
                  >
                    <title>{`${called}: ${valueText(measure, values.get(called) ?? 0)}`}</title>
                  </circle>
                ))}
              </g>
            ))}
          </svg>
        )}
      </div>
      <p className="auto-spreads">
        {scene?.groups.map(({ kind, spread }) => (
          <span
            key={kind}
            title={`The ${COMBAT_KIND_NAMES[kind]}s in the order of this value: the one in the middle, the half of them around it, and all of them`}
          >
            <i className={`auto-kind auto-kind-${kind}`} />
            median <b>{valueText(measure, spread.median)}</b>, middle half{' '}
            {rangeText(measure, spread.lowerQuarter, spread.upperQuarter)}, all{' '}
            {rangeText(measure, spread.least, spread.most)}
          </span>
        ))}
      </p>
    </figure>
  );
});

/* Agent by Agent */

const fateText = (kind: CombatKind, { n, dead, incapacitated, healthLost }: AgentFate): string =>
  `${COMBAT_KIND_NAMES[kind]}s: dead in ${Math.round(dead * n)} and Incapacitated in ${Math.round(incapacitated * n)} of ${n}, on average ${shareText(healthLost)} of their Health lost`;

/** The cells of the grid, which are drawn anew only when a Combat has ended. */
const GridCells = memo(function GridCells(props: {
  grid: AgentGrid;
  gap: number;
  cell: { readonly width: number; readonly height: number };
}) {
  const { grid, gap, cell } = props;
  const firstQuick = grid.columns.findIndex(({ kind }) => kind === 'quick');
  return grid.columns.map((combat, column) => {
    const x = column * cell.width + (firstQuick > 0 && column >= firstQuick ? gap : 0);
    return (
      <g key={combatCalled(combat)} transform={`translate(${x} 0)`}>
        {grid.rows.map(({ agent }, row) => {
          const person = combat.end.agents[agent];
          if (person === undefined) {
            return null;
          }
          const [condition] = person;
          const lost = healthLostOf([person]);
          const [y, width, tall] = [row * cell.height, Math.max(1, cell.width - 1), cell.height - 1];
          // A narrow cell has no room for a sign, so that one who is dead fills it, and one who is Incapacitated half of it.
          const filled = condition === 2 ? tall : condition === 1 ? tall / 2 : 0;
          return (
            <g key={agent}>
              <rect className="auto-cell-ground" x={0.5} y={y + 0.5} width={width} height={tall} />
              <rect
                className="auto-cell"
                x={0.5}
                y={y + 0.5}
                width={width}
                height={tall}
                style={{ fillOpacity: lost }}
              />
              {filled === 0 ? null : (
                <rect
                  className="auto-cell-out"
                  x={0.5}
                  y={y + 0.5 + tall - filled}
                  width={width}
                  height={filled}
                />
              )}
            </g>
          );
        })}
      </g>
    );
  });
});

const NAMES_WIDTH = 140;
/** How far apart the shares of the two kinds stand on the right. */
const FATE_WIDTH = 46;
const KIND_GAP = 10;
/** How tall the line of an Agent is: the fewer they are, the taller. */
const lineHeight = (agents: number): number => (agents > 48 ? 12 : agents > 28 ? 14 : agents > 12 ? 18 : 24);

/** ASIM, Comparison: which Agents each Combat cost, Combat by Combat. */
const AgentsPlot = memo(function AgentsPlot(
  props: { combats: readonly WhatIfCombat[]; names: readonly string[] } & Pointing,
) {
  const { combats, names, pointed, onPoint } = props;
  const [plot, size] = usePlotSize(true);
  const [person, setPerson] = useState<number | null>(null);
  const grid = useMemo(() => agentGrid(combats, names), [combats, names]);
  const { columns, rows } = grid;
  const kinds = COMBAT_KINDS.filter((kind) => columns.some((combat) => combat.kind === kind));
  const gap = kinds.length > 1 ? KIND_GAP : 0;
  const room = Math.max(0, (size?.width ?? 0) - NAMES_WIDTH - kinds.length * FATE_WIDTH - 4 - gap);
  const height = lineHeight(names.length);
  /** Where the letters of a line stand in it. */
  const base = height / 2 + 4;
  const cell = useMemo(
    () => ({ width: Math.min(26, room / Math.max(1, columns.length)), height }),
    [room, columns.length, height],
  );
  const firstQuick = columns.findIndex(({ kind }) => kind === 'quick');
  const leftOf = (column: number): number =>
    column * cell.width + (firstQuick > 0 && column >= firstQuick ? gap : 0);
  const at = columns.findIndex((combat) => combatCalled(combat) === pointed);
  const chosen = person === null ? undefined : rows[person];
  const width = leftOf(columns.length - 1) + cell.width;
  const pointedCombat = columns[at];
  return (
    <figure className="auto-plot auto-agents" data-testid="auto-agents">
      <figcaption title="Each column is a Combat, and each line an Agent. Within a kind the Combats stand from the one that was easiest on the Agents to the hardest">
        <h4>Agent by Agent</h4>
        <span className="auto-key">
          <span>
            <i className="auto-ramp" />
            Health lost
          </span>
          <span>
            <i className="auto-key-incapacitated" />
            Incapacitated
          </span>
          <span>
            <i className="auto-key-dead" />
            dead
          </span>
        </span>
      </figcaption>
      <p className="auto-plot-note" aria-live="off">
        {chosen !== undefined
          ? `${chosen.name}. ${COMBAT_KINDS.flatMap((kind) => {
              const fate = chosen.fates[kind];
              return fate === null ? [] : [fateText(kind, fate)];
            }).join('. ')}`
          : pointedCombat !== undefined
            ? `${combatCalled(pointedCombat)}: ${pointedCombat.end.outcome}, ${deadOf(pointedCombat.end.agents)} dead and ${incapacitatedOf(pointedCombat.end.agents)} Incapacitated of ${pointedCombat.end.agents.length} Agents`
            : ' '}
      </p>
      <div ref={plot} className="auto-agents-plot">
        {room === 0 || columns.length === 0 ? null : (
          <svg width={size?.width ?? 0} height={rows.length * height + 18}>
            <g transform="translate(0 16)">
              {kinds.map((kind, place) => (
                <text
                  key={kind}
                  className="chart-tick"
                  x={NAMES_WIDTH + width + 8 + place * FATE_WIDTH}
                  y={-4}
                >
                  <title>{`In how many of the ${COMBAT_KIND_NAMES[kind]}s the Agent was dead or Incapacitated at the end`}</title>
                  {kind === 'tactical' ? 'T out' : 'Q out'}
                </text>
              ))}
              {rows.map(({ agent, name, fates }, row) => (
                <g key={agent} className={person === row ? 'auto-person-pointed' : undefined}>
                  <text className="auto-person" x={NAMES_WIDTH - 8} y={row * height + base} textAnchor="end">
                    {name.length > 22 ? `${name.slice(0, 21)}…` : name}
                  </text>
                  {kinds.map((kind, place) => {
                    const fate = fates[kind];
                    return fate === null ? null : (
                      <text
                        key={kind}
                        className="auto-person-share"
                        x={NAMES_WIDTH + width + 8 + place * FATE_WIDTH}
                        y={row * height + base}
                      >
                        {shareText(fate.dead + fate.incapacitated)}
                      </text>
                    );
                  })}
                </g>
              ))}
              <g transform={`translate(${NAMES_WIDTH} 0)`}>
                <GridCells grid={grid} gap={gap} cell={cell} />
                {at < 0 ? null : (
                  <rect
                    className="auto-column-pointed"
                    x={leftOf(at)}
                    y={-1}
                    width={cell.width}
                    height={rows.length * height + 2}
                  />
                )}
                <rect
                  className="auto-cells-hit"
                  x={0}
                  y={0}
                  width={Math.max(0, width)}
                  height={rows.length * height}
                  onMouseMove={(event) => {
                    const box = event.currentTarget.getBoundingClientRect();
                    const x = event.clientX - box.left;
                    const column = columns.findIndex(
                      (_, place) => x >= leftOf(place) && x < leftOf(place) + cell.width,
                    );
                    const combat = columns[column];
                    onPoint(combat === undefined ? null : combatCalled(combat));
                    setPerson(Math.min(rows.length - 1, Math.floor((event.clientY - box.top) / height)));
                  }}
                  onMouseLeave={() => {
                    onPoint(null);
                    setPerson(null);
                  }}
                />
              </g>
            </g>
          </svg>
        )}
      </div>
    </figure>
  );
});

/* One by one */

function CombatsTable(
  props: {
    whatIf: ShownWhatIf;
    chosen: string | null;
    roundTime: number;
    onWatch: (combat: WhatIfCombat) => void;
  } & Pointing,
) {
  const { whatIf, chosen, roundTime, pointed, onPoint } = props;
  const { head, body, underWay } = whatIf;
  const row = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    row.current?.scrollIntoView({ block: 'nearest' });
  }, [chosen]);
  return (
    <div className="auto-combats">
      <table data-testid="auto-what-if-combats">
        <colgroup>
          <col className={whatIf.kept ? 'auto-col-name' : 'auto-col-called'} />
          <col className="auto-col-outcome" />
          <col className="auto-col-count" />
          <col className="auto-col-count" />
          <col className="auto-col-count" />
          <col className="auto-col-count" />
          <col className="auto-col-count" />
          <col className="auto-col-work" />
          <col className="auto-col-actions" />
        </colgroup>
        <thead>
          <tr>
            <th title="What the Combat is called: T for a Tactical combat, Q for a Quick combat">ID</th>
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
            <th className="num" title="How long the computer worked on it">
              Work
            </th>
            <th />
          </tr>
        </thead>
        <tbody>
          {body.combats.map((combat) => {
            const called = combatCalled(combat);
            const { end, ms } = combat;
            return (
              <tr
                key={called}
                ref={called === chosen ? row : undefined}
                className={`auto-row${called === chosen ? ' auto-row-selected' : ''}${called === pointed ? ' auto-row-pointed' : ''}`}
                data-testid={`auto-fought-${called}`}
                onMouseEnter={() => {
                  onPoint(called);
                }}
                onMouseLeave={() => {
                  onPoint(null);
                }}
              >
                <th scope="row" title={shortNameOf({ id: head.id, combat: called })}>
                  <i className={`auto-kind auto-kind-${combat.kind}`} />
                  {whatIf.kept ? shortNameOf({ id: head.id, combat: called }) : called}
                </th>
                <td className={`tone-${OUTCOME_TONES[end.outcome]}`}>{end.outcome}</td>
                <td className="num">{roundsOf(end, roundTime)}</td>
                <td className="num">{deadOf(end.agents)}</td>
                <td className="num">{incapacitatedOf(end.agents)}</td>
                <td className="num">{shareText(healthLostOf(end.agents))}</td>
                <td className="num">{ableOf(end.enemies)}</td>
                <td className="num muted">{workText(ms)}</td>
                <td className="auto-actions">
                  <Button
                    testId={`auto-watch-${called}`}
                    tooltip="Watch the Combat just as it was fought"
                    onClick={() => {
                      props.onWatch(combat);
                    }}
                  >
                    Watch
                  </Button>
                  <CopyLink
                    testId={`auto-link-${called}`}
                    tooltip="The address at which the game shows this Combat"
                    link={() => wholeAddress(addressOf({ kind: 'whatIf', id: head.id, combat: called }))}
                    disabledReason={whatIf.kept ? null : 'It has an address once it is on disk'}
                  />
                </td>
              </tr>
            );
          })}
          {[...underWay].map(([called, standing]) => (
            <tr key={called} className="auto-row muted">
              <th scope="row">
                <i className={`auto-kind auto-kind-${called.startsWith('T') ? 'tactical' : 'quick'}`} />
                {called}
              </th>
              <td colSpan={8}>
                {standing === null
                  ? 'waiting'
                  : `${standing.agents} v ${standing.enemies}, round ${Math.floor(standing.time / roundTime) + 1}`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** ASIM, Persist to disk: what the Game designer hands on so that somebody else finds the What-if and its Combats. */
function Reference(props: { whatIf: ShownWhatIf; roundTime: number; folder: string | null }) {
  const { whatIf, roundTime, folder } = props;
  const { id } = whatIf.head;
  const address = wholeAddress(addressOf({ kind: 'whatIf', id, combat: null }));
  return (
    <section className="auto-reference" aria-label="Names and addresses" data-testid="auto-reference">
      <header>
        <h3 className="label">Names and addresses</h3>
        <CopyText
          testId="auto-copy-reference"
          label="Copy all"
          tooltip="Copies all of this, and the name, the address, and the end of each of its Combats"
          text={() => referenceText(whatIf, roundTime, wholeAddress)}
        />
      </header>
      <dl>
        <dt>Name</dt>
        <dd>
          <b>{shortRunId(id)}</b>
        </dd>
        <dt>ID</dt>
        <dd>{id}</dd>
        <dt>Combats</dt>
        <dd>{namesText(whatIf)}</dd>
        <dt>Address</dt>
        <dd data-testid="auto-reference-address">{address}</dd>
        <dt>File</dt>
        <dd className={folder === null ? 'tone-warning' : undefined} data-testid="auto-reference-file">
          {folder === null
            ? 'in this browser alone until a folder is open'
            : `${folder}/${RUNS_FOLDER}/${fileNameOf('whatIf', id)}`}
        </dd>
      </dl>
    </section>
  );
}

function Results(props: {
  whatIf: ShownWhatIf;
  chosen: string | null;
  names: readonly string[];
  /** The name of the folder that the game writes into; null while it writes into none. */
  folder: string | null;
  onStop: () => void;
  onPersist: () => void;
  onDownload: (() => void) | null;
  onWatch: (combat: WhatIfCombat) => void;
}) {
  const { whatIf, names, folder, onDownload } = props;
  const { head, body, goesOn, kept } = whatIf;
  const roundTime = useRoundTime();
  const [pointed, setPointed] = useState<string | null>(null);
  const count = head.setup.counts.tactical + head.setup.counts.quick;
  const verdicts = useMemo(
    () => verdictsOf(head.asked, body.combats, roundTime),
    [head.asked, body.combats, roundTime],
  );
  const pointing: Pointing = { pointed, onPoint: setPointed };
  return (
    <div className="auto-results" data-testid="auto-results" data-state={goesOn ? 'goesOn' : 'over'}>
      <header className="auto-results-head">
        <h2>
          What-if <span className="auto-id">{shortRunId(head.id)}</span>
        </h2>
        <span className="secondary" data-testid="auto-fought">
          {goesOn
            ? `${body.combats.length} of ${count} Combats fought`
            : `${several(body.combats.length, 'Combat')}${body.combats.length < count ? ` of ${count}` : ''}${whatIf.elapsed === null ? '' : ` in ${durationText(whatIf.elapsed)}`}`}
        </span>
        <span className="secondary">
          Seed <code>{head.setup.seed}</code>
        </span>
        {head.gameBuild === GAME_BUILD ? null : (
          <span className="secondary">Fought by the Game build {head.gameBuild}</span>
        )}
        <span className="auto-kinds-key">
          {COMBAT_KINDS.filter((kind) => head.setup.counts[kind] > 0).map((kind) => (
            <span key={kind}>
              <i className={`auto-kind auto-kind-${kind}`} />
              {COMBAT_KIND_NAMES[kind]}
            </span>
          ))}
          <span title="Each plot marks the Combat of the run on its scale">
            <svg width={10} height={14}>
              <path className="auto-asked" d="M5 1l4 4v4l-4 4l-4 -4v-4z" />
            </svg>
            in the run
          </span>
        </span>
        <span className="auto-run-buttons">
          {goesOn ? (
            <Button testId="auto-what-if-stop" tooltip="Those that were fought stay" onClick={props.onStop}>
              Stop
            </Button>
          ) : null}
          {kept ? (
            <>
              <span className={folder === null ? 'tone-warning' : 'tone-good'} data-testid="auto-on-disk">
                {folder === null ? 'In this browser' : 'On disk'}
              </span>
              {onDownload === null ? null : (
                <Button testId="auto-what-if-download" tooltip="The file of the What-if" onClick={onDownload}>
                  Download
                </Button>
              )}
            </>
          ) : (
            <Button
              kind="primary"
              testId="auto-persist"
              tooltip="Keeps the What-if after the Autopilot simulator is closed, and gives the names and the addresses of its Combats"
              disabledReason={
                goesOn
                  ? 'Its Combats are still fought'
                  : body.combats.length === 0
                    ? 'No Combat was fought'
                    : null
              }
              onClick={props.onPersist}
            >
              Persist to disk
            </Button>
          )}
        </span>
      </header>
      {whatIf.failures.map((failure) => (
        <p key={failure} className="tone-bad">
          {failure}
        </p>
      ))}
      {body.combats.length === 0 ? (
        <CombatsTable
          {...pointing}
          whatIf={whatIf}
          chosen={props.chosen}
          roundTime={roundTime}
          onWatch={props.onWatch}
        />
      ) : (
        <div className="auto-results-body">
          <div className="auto-findings">
            <div className="auto-verdicts" data-testid="auto-verdicts">
              {verdicts.map(({ id, title, text, tone }) => (
                <section
                  key={id}
                  className={`auto-verdict auto-verdict-${tone}`}
                  data-testid={`auto-verdict-${id}`}
                >
                  <h3>{title}</h3>
                  <p>{text}</p>
                </section>
              ))}
            </div>
            <div className="auto-plots">
              <OutcomeBars combats={body.combats} />
              {MEASURES.map((measure) => (
                <MeasurePlot
                  key={measure.id}
                  {...pointing}
                  measure={measure}
                  combats={body.combats}
                  asked={head.asked}
                  roundTime={roundTime}
                />
              ))}
            </div>
          </div>
          <AgentsPlot {...pointing} combats={body.combats} names={names} />
          <div className="auto-one-by-one">
            {kept ? <Reference whatIf={whatIf} roundTime={roundTime} folder={folder} /> : null}
            <CombatsTable
              {...pointing}
              whatIf={whatIf}
              chosen={props.chosen}
              roundTime={roundTime}
              onWatch={props.onWatch}
            />
          </div>
        </div>
      )}
    </div>
  );
}

/** How the Combat ended in the run, in a line. */
function AskedEnd({ kind, end }: { kind: DecidedBy; end: CombatEnd }) {
  const roundTime = useRoundTime();
  return (
    <span>
      In the run{foughtAs(kind)}: <span className={`tone-${OUTCOME_TONES[end.outcome]}`}>{end.outcome}</span>{' '}
      {endDetails(end, roundsOf(end, roundTime))}
    </span>
  );
}

export function CombatPane(props: {
  asked: Asked;
  /** The What-if that shows; null while none was begun for the Combat. */
  whatIf: ShownWhatIf | null;
  /** One of its Combats that an address names. */
  chosen: string | null;
  counts: Choices['whatIf'];
  onCounts: (counts: Choices['whatIf']) => void;
  watching: boolean;
  folder: string | null;
  onDownload: (() => void) | null;
  onBack: () => void;
  /** With what the Combat is called in its What-if; null for the one that the What-if is about. */
  onWatch: (what: CombatToWatch, called: string | null) => void;
  onBegin: (setup: WhatIfSetup) => void;
  onStop: () => void;
  onPersist: () => void;
}) {
  const { asked, whatIf } = props;
  const { combat, setupSeed } = asked;
  const setup = useMemo(() => setupOf(setupSeed), [setupSeed]);
  const place = useMemo(() => placeOf({ setupSeed }), [setupSeed]);
  const names = useMemo(() => setup?.agents.map(({ name }) => name) ?? [], [setup]);
  return (
    <section className="pane auto-combat" aria-label={combat.name} data-testid="auto-combat">
      <header className="auto-run-head">
        <Button testId="auto-back" sound="back" keyHint="Esc" onClick={props.onBack}>
          ‹ Runs
        </Button>
        <h2>{combat.name}</h2>
        <span className="secondary">
          {shortNameOf({ id: combat.run, combat: String(combat.n) })} · Turn {groupDigits(combat.turn)} ·{' '}
          {place.name} · {several(names.length, 'Agent')} against{' '}
          {several(setup?.enemies.length ?? 0, 'Enemy', 'Enemies')}
        </span>
        <AskedEnd kind={combat.kind} end={combat.end} />
      </header>
      <div className="auto-forms">
        <WatchForm
          key={`${combat.run}/${combat.n}`}
          asked={asked}
          watching={props.watching}
          onWatch={(what) => {
            props.onWatch(what, null);
          }}
        />
        <WhatIfForm asked={asked} counts={props.counts} onCounts={props.onCounts} onBegin={props.onBegin} />
      </div>
      {whatIf === null ? null : (
        <Results
          key={whatIf.head.id}
          whatIf={whatIf}
          chosen={props.chosen}
          names={names}
          folder={props.folder}
          onStop={props.onStop}
          onPersist={props.onPersist}
          onDownload={props.onDownload}
          onWatch={(fought) => {
            const seeded = setupSeedOf(whatIf.head.setup, fought);
            if (seeded !== null) {
              const what = { setupSeed: seeded, kind: fought.kind, end: fought.end, asItWent: true };
              props.onWatch(what, combatCalled(fought));
            }
          }}
        />
      )}
    </section>
  );
}
