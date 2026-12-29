/**
 * TSUITE: what the Test suite screen puts in the Combat panel: the Tests tab, with every fight of the Tactical AI test
 * suite and how the chosen test stands, and at the top of the Fight tab what came of the fight that is watched. They draw
 * what the screen hands them and report what the Game designer asks for; what they say is decided in
 * `tactics/suite-lines.ts`.
 */
import { memo, useCallback, useRef, useSyncExternalStore, type RefObject } from 'react';
import { COMBAT_MODES, COMBAT_MODE_NAMES, type CombatMode, type NonsenseKind } from '../../engine/index.ts';
import { SUITE_STEPS, TEST_SEEDS, type SuiteTest } from '../../simulators/tactics/tactical-ai-tests.ts';
import {
  suiteTestOf,
  verdictOf,
  type ConditionVerdict,
  type TestFight,
  type TestResult,
} from '../../simulators/tactics/test-fights.ts';
import { TEST_RUNS } from '../../simulators/tactics/test-run-files.ts';
import type { TestRun } from '../../simulators/tactics/test-run.ts';
import { variantLines } from '../../simulators/variants/variant.ts';
import type { KeptShown } from '../recordings/kept-in-folder.ts';
import { timeUnitsText } from '../tactical-combat/combat-model.ts';
import { MAP_PALETTE } from '../tactical-combat/palette.ts';
import { askForTestRunsFolder, testJudges } from '../tactics/kept-test-runs.ts';
import { fightsOf, resultIn, resultsIn, type RunShown, type SuiteKnown } from '../tactics/suite-known.ts';
import {
  EVENT_SYMBOLS,
  MARK_SYMBOLS,
  STANDING_SYMBOLS,
  changedText,
  expectationsIn,
  fightTooltip,
  keptRunName,
  keptRunText,
  markOf,
  outcomeText,
  runEndText,
  runLine,
  standingOf,
  type FightEvent,
  type FightMark,
} from '../tactics/suite-lines.ts';
import { Button, letGo } from '../ui.tsx';
import { FolderLine } from './FolderLine.tsx';

/** VARIANT: says that a result is not one of the game as it is; pointing at it tells what is otherwise, where that is given. */
const WithVariant = ({ name, lines }: { name: string | null; lines?: readonly string[] | undefined }) =>
  name === null ? null : (
    <p className="combat-panel-line variant-named" data-testid="suite-variant" title={lines?.join('\n')}>
      With the Variant {name}
    </p>
  );

/** One test of the suite: its name, which chooses it, and its fights by their seeds, each of which is pressed to play it. */
const TestRow = memo(function TestRow(props: {
  test: SuiteTest;
  known: SuiteKnown;
  /** The fight that is watched. */
  watched: TestFight;
  onChoose: (id: string) => void;
  onWatch: (fight: TestFight) => void;
}) {
  const { test, known, watched } = props;
  const standing = standingOf(known, test, watched.mode);
  const chosen = watched.id === test.id;
  return (
    <div className={`suite-row${chosen ? ' suite-chosen' : ''}`}>
      <button
        type="button"
        className="suite-name"
        data-testid={`suite-test-${test.id}`}
        data-sound="select"
        data-standing={standing}
        aria-pressed={chosen}
        title={`What ${test.name} asks for, and how its fights did in it`}
        onClick={(event) => {
          props.onChoose(test.id);
          letGo(event);
        }}
      >
        <span className={`suite-mark suite-${standing}`}>{STANDING_SYMBOLS[standing]}</span>
        <span>{test.name}</span>
      </button>
      <div className="suite-cells">
        {fightsOf(test, watched.mode).map((fight) => {
          const result = resultIn(known, fight);
          const mark = markOf(result);
          const shows = chosen && fight.seed === watched.seed;
          const tooltip = fightTooltip(fight, result);
          return (
            <button
              key={fight.seed}
              type="button"
              className={`suite-cell suite-${mark}${shows ? ' suite-watched' : ''}`}
              data-testid={`suite-fight-${test.id}-${fight.seed}`}
              data-sound="select"
              data-mark={mark}
              aria-label={tooltip}
              aria-pressed={shows}
              title={tooltip}
              onClick={(event) => {
                props.onWatch(fight);
                letGo(event);
              }}
            >
              {MARK_SYMBOLS[mark]}
            </button>
          );
        })}
      </div>
    </div>
  );
});

/** The lines of a pass condition: what is asked for, how all fights did in it, and how the one that is watched did. */
function Condition(props: {
  heading: string;
  testId: string;
  seed: string;
  /** Whether every fight of the test is judged, so that it can be said whether a line passes. */
  judged: boolean;
  /** `hereMark` colours what is said of the fight that is watched. */
  lines: readonly (ConditionVerdict & { readonly here: string; readonly hereMark?: FightMark | undefined })[];
}) {
  const { judged } = props;
  return (
    <table className="suite-condition" data-testid={props.testId}>
      <colgroup>
        <col className="suite-condition-mark" />
        <col />
        <col className="suite-condition-all" />
        <col className="suite-condition-here" />
      </colgroup>
      <thead>
        <tr>
          <th colSpan={2}>{props.heading}</th>
          <th>All fights</th>
          <th>Seed {props.seed}</th>
        </tr>
      </thead>
      <tbody>
        {props.lines.map((line) => {
          const mark = !judged ? 'unjudged' : line.passes ? 'passed' : 'failed';
          return (
            <tr key={line.text} data-line={mark}>
              <td className={`suite-mark suite-${mark}`}>{STANDING_SYMBOLS[mark]}</td>
              <td>{line.condition}</td>
              <td title={line.seeds.length === 0 ? undefined : `Seed ${line.seeds.join(', ')}`}>
                {judged ? line.found : ''}
              </td>
              <td className={line.hereMark === undefined ? undefined : `suite-${line.hereMark}`}>
                {line.here}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** How much Nonsense of one kind a fight has, by its times or by the stops at which it was done. */
function nonsenseHere(result: TestResult | null, kind: NonsenseKind): string {
  if (result === null) {
    return '';
  }
  const stops = result.atStops[kind];
  if (stops !== undefined) {
    return stops === 0 ? '–' : `at ${stops} of ${result.stops} stops`;
  }
  const times = result.nonsense.filter((one) => one.kind === kind).length;
  return times === 0 ? '–' : times === 1 ? 'once' : `${times} times`;
}

/** The chosen test: what it shows, and its pass condition with how its fights did in each line of it. */
function ChosenTest(props: {
  known: SuiteKnown;
  watched: TestFight;
  about: string;
  part: RefObject<HTMLElement | null>;
}) {
  const { known, watched } = props;
  const test = suiteTestOf(watched.id);
  const results = resultsIn(known, test, watched.mode);
  const standing = standingOf(known, test, watched.mode);
  const { expectations, nonsense } = verdictOf(test, watched.mode, results);
  const here = resultIn(known, watched);
  const held = new Map(here === null ? [] : expectationsIn(here).map((each) => [each.text, each.held]));
  const heldHere = (text: string): { here: string; hereMark?: FightMark } => {
    const did = held.get(text);
    if (did === undefined) return { here: '' };
    return did ? { here: '✓ held', hereMark: 'held' } : { here: '✗ not held', hereMark: 'failed' };
  };
  return (
    <section
      ref={props.part}
      className="combat-panel-part suite-asks"
      aria-label={test.name}
      data-testid="suite-chosen"
    >
      <h2 className="label">
        {test.name} ·{' '}
        <span className={`suite-${standing}`} data-testid="suite-standing">
          {standing === 'passed'
            ? 'passed'
            : standing === 'failed'
              ? 'not passed'
              : `${results.length} of ${TEST_SEEDS.length} fights judged`}
        </span>
      </h2>
      <p className="combat-panel-line secondary" data-testid="suite-about">
        {props.about}
      </p>
      <Condition
        heading="Passes when all of these hold"
        testId="suite-expectations"
        seed={watched.seed}
        judged={standing !== 'unjudged'}
        lines={expectations.map((line) => ({ ...line, ...heldHere(line.text) }))}
      />
      <Condition
        heading="and when its fights have no more Nonsense than this"
        testId="suite-nonsense"
        seed={watched.seed}
        judged={standing !== 'unjudged'}
        lines={nonsense.map((line) => ({
          ...line,
          condition: `${line.condition}: ${line.text}`,
          here: nonsenseHere(here, line.kind),
        }))}
      />
    </section>
  );
}

const NONE_KEPT = 'No Test run is kept';
const KEPT_BY = `${TEST_RUNS.madeBy} and the button here write each Test run that went to its end into the folder`;

/** The kept Test runs, one of which can be shown in place of what the screen judges by itself. */
const KeptRuns = (props: {
  runs: readonly TestRun[];
  shown: RunShown | null;
  playing: boolean;
  onRun: (name: string | null) => void;
}) =>
  props.runs.length === 0 ? null : (
    <select
      data-testid="suite-kept"
      aria-label="Test run"
      title={props.playing ? 'A Test run is under way' : 'What is judged here, or a Test run that is kept'}
      value={props.shown?.run.head.id ?? ''}
      disabled={props.playing}
      onChange={(event) => {
        props.onRun(event.target.value === '' ? null : event.target.value);
        letGo(event);
      }}
    >
      <option value="">Judged here</option>
      {props.runs.map((run) => (
        <option key={run.head.id} value={run.head.id}>
          {keptRunName(run)}
        </option>
      ))}
    </select>
  );

/**
 * TSUITE, The tests and their fights: the Combat mode and the Test run; every test, by its Test tier, with its fights
 * by their seeds; and the chosen test.
 */
export const TestsTab = memo(function TestsTab(props: {
  /** The fight that is watched, whose test is the chosen one, and what that test shows. */
  watched: TestFight;
  about: string;
  /** TSUITE, Kept Test runs: those of the folder, and the one that shows; null where the screen judges by itself. */
  kept: KeptShown<TestRun>;
  shown: RunShown | null;
  /** The name of a Test run that was asked for and that the folder does not hold; null where there is none. */
  missing: string | null;
  onRun: (name: string | null) => void;
  onMakeRun: () => void;
  onMode: (mode: CombatMode) => void;
  onChoose: (id: string) => void;
  onWatch: (fight: TestFight) => void;
}) {
  const { watched, kept, shown, onChoose } = props;
  const { mode } = watched;
  const judged = useSyncExternalStore(testJudges.subscribe, testJudges.now);
  const known = shown?.known ?? judged;
  const chosenPart = useRef<HTMLElement>(null);
  const choose = useCallback(
    (id: string) => {
      onChoose(id);
      // In a low window its pass condition lies below the table.
      requestAnimationFrame(() => chosenPart.current?.scrollIntoView({ block: 'nearest' }));
    },
    [onChoose],
  );
  const playing = judged.run?.state === 'plays';
  const run =
    shown === null
      ? judged.run?.mode === mode
        ? judged.run.state
        : null
      : shown.run.passed
        ? 'passed'
        : 'failed';
  return (
    <div className="tsim-tab" data-testid="suite-tests">
      <section className="combat-panel-part suite-run" aria-label="Test run">
        <div className="combat-panel-buttons">
          <KeptRuns runs={kept.runs} shown={shown} playing={playing} onRun={props.onRun} />
          <select
            data-testid="suite-mode"
            aria-label="Combat mode"
            title={
              playing
                ? 'A Test run is under way in this Combat mode'
                : shown === null
                  ? 'Combat mode'
                  : `${shown.name} was made in this Combat mode`
            }
            value={mode}
            disabled={playing || shown !== null}
            onChange={(event) => {
              props.onMode(event.target.value as CombatMode);
              letGo(event);
            }}
          >
            {COMBAT_MODES.map((each) => (
              <option key={each} value={each}>
                {COMBAT_MODE_NAMES[each]}
              </option>
            ))}
          </select>
          <Button
            testId="suite-run"
            tooltip={
              playing
                ? 'What has been judged so far stays'
                : 'Plays every fight anew, one Test tier after the other, up to the first that is not passed'
            }
            onClick={() => {
              if (playing) {
                testJudges.stopRun();
              } else {
                props.onMakeRun();
              }
            }}
          >
            {playing ? 'Stop the Test run' : 'Make a Test run'}
          </Button>
        </div>
        <p
          className={`combat-panel-line${run === 'passed' || run === 'failed' ? ` suite-${run}` : ''}`}
          data-testid="suite-run-line"
          data-state={run ?? 'none'}
        >
          {shown === null ? runLine(judged, mode) : runEndText(shown.run)}
        </p>
        {shown === null ? null : (
          <p className="combat-panel-line secondary" data-testid="suite-kept-made">
            {keptRunText(shown.run)}
          </p>
        )}
        <WithVariant
          name={known.variant?.name ?? null}
          lines={shown?.run.head.variant === undefined ? undefined : variantLines(shown.run.head.variant)}
        />
        {shown === null || shown.changed.length === 0 ? null : (
          <p className="combat-panel-line tone-warning" data-testid="suite-kept-changed">
            {changedText(shown.changed)}
          </p>
        )}
        {props.missing === null ? null : (
          <p className="combat-panel-line tone-warning" data-testid="suite-kept-missing">
            The folder holds no Test run {props.missing}
          </p>
        )}
        {judged.failure === null ? null : (
          <p className="combat-panel-line tone-warning" data-testid="suite-failure">
            {judged.failure}
          </p>
        )}
        <FolderLine
          part={TEST_RUNS.folder}
          alone={NONE_KEPT}
          tooltip={`${KEPT_BY}: into ${TEST_RUNS.folder} within the one chosen`}
          failure={kept.failure}
          testId="suite-folder"
          onAsk={askForTestRunsFolder}
        />
      </section>
      <section className="combat-panel-part suite-table" aria-label="Tests">
        <div className="suite-row suite-head" aria-hidden="true">
          <span className="suite-name">Seed</span>
          <div className="suite-cells">
            {TEST_SEEDS.map((seed) => (
              <span key={seed} className="suite-cell">
                {seed}
              </span>
            ))}
          </div>
        </div>
        {SUITE_STEPS.map(({ heading, tests }) => (
          <div key={heading} className="suite-step">
            <h3 className="label">{heading}</h3>
            {tests.map((test) => (
              <TestRow
                key={test.id}
                test={test}
                known={known}
                watched={watched}
                onChoose={choose}
                onWatch={props.onWatch}
              />
            ))}
          </div>
        ))}
      </section>
      <ChosenTest known={known} watched={watched} about={props.about} part={chosenPart} />
    </div>
  );
});

/**
 * TSUITE, The fight that is watched: what happened in the fight that is watched; pressing one of these takes its replay
 * there.
 */
export function FightEvents(props: { events: readonly FightEvent[]; onEvent: (event: FightEvent) => void }) {
  return props.events.length === 0 ? null : (
    <div className="suite-events" data-testid="suite-events">
      {props.events.map((event, place) => (
        <button
          key={place}
          type="button"
          className={`combat-log-line suite-event${event.kind === 'stop' ? ' secondary' : ''}`}
          data-sound="select"
          data-kind={event.kind}
          title={`Show this moment, at ${timeUnitsText(event.time)} TU`}
          onClick={(pressed) => {
            props.onEvent(event);
            letGo(pressed);
          }}
        >
          <span>Round {event.round}</span>
          <span style={{ color: MAP_PALETTE.areas[event.side] }}>{EVENT_SYMBOLS[event.kind]}</span>
          <span>{event.text}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * TSUITE, The fight that is watched: what came of the fight that is watched, and what happened in it, each of which its
 * replay goes to.
 */
export const FightOutcome = memo(function FightOutcome(props: {
  /** What came of the fight; null while it is still played out. */
  result: TestResult | null;
  /** What is said where it went otherwise in the kept Test run that shows; null where it did not, or where none shows. */
  otherwise: string | null;
  /** VARIANT: the name of the one with which it was fought; null for the game as it is. */
  variant: string | null;
  /** What is said in place of the result while there is none. */
  unwatchable: string | null;
  /** The shots and the hits of the sides, in one line. */
  shots: string;
  events: readonly FightEvent[];
  onEvent: (event: FightEvent) => void;
}) {
  const { result } = props;
  if (result === null) {
    return (
      <section className="combat-panel-part" aria-label="Combat outcome" data-testid="suite-outcome">
        <p className="combat-panel-line muted">{props.unwatchable}</p>
      </section>
    );
  }
  return (
    <section className="combat-panel-part" aria-label="Combat outcome" data-testid="suite-outcome">
      <p className="combat-panel-phase">{outcomeText(result)}</p>
      {props.otherwise === null ? null : (
        <p className="combat-panel-line tone-warning" data-testid="suite-otherwise">
          {props.otherwise}
        </p>
      )}
      <WithVariant name={props.variant} />
      <div>
        {expectationsIn(result).map(({ text, held }) => (
          <p key={text} className="combat-panel-line" data-held={held}>
            <span className={`suite-mark suite-${held ? 'held' : 'failed'}`}>{held ? '✓' : '✗'}</span> {text}
          </p>
        ))}
      </div>
      <p className="combat-panel-line secondary">{props.shots}</p>
      <FightEvents events={props.events} onEvent={props.onEvent} />
    </section>
  );
});
