/**
 * ASIM, Launch and Keeping: the left column of the Autopilot simulator: what the next runs are launched with, and what is
 * kept: the launches with their runs, and the What-ifs, those of this Session among them.
 */
import { useMemo } from 'react';
import { shortNameOf } from '../../simulators/runs/addresses.ts';
import {
  MOST_AT_ONCE,
  MOST_RUNS,
  resolvedWith,
  turnLimit,
  within,
  type Choices,
} from '../autopilot-runs/choices.ts';
import { askForRunsFolder, useKept, type KeptLaunch } from '../autopilot-runs/kept-runs.ts';
import type { Launch } from '../autopilot-runs/launching.ts';
import { playedWithFacts, several, sizeText, speedUpText } from '../autopilot-runs/run-lines.ts';
import {
  DECIDED_BY_NAMES,
  RESOLVED_BY,
  decidedBy,
  gainOf,
  shortRunId,
  type LaunchHead,
} from '../../simulators/runs/run.ts';
import { RUNS_FOLDER } from '../../simulators/runs/run-files.ts';
import type { WhatIfHead } from '../../simulators/runs/what-if.ts';
import { diceOf } from '../../simulators/variants/variant.ts';
import { passText, stepText } from '../autopilot-runs/recorded-runs.ts';
import type { ShownWhatIf } from '../autopilot-runs/what-ifs.ts';
import { groupDigits } from '../format.ts';
import { whenText } from '../recordings/recording-lines.ts';
import { useRecordings } from '../recordings/recordings.ts';
import { Button, NumberField } from '../ui.tsx';
import { useTried } from '../variants/tried.ts';
import { FolderLine } from './FolderLine.tsx';

const QUICK_COUNTS = [1, 10, 50, 200, MOST_RUNS] as const;
/** After how many Turns runs are often stopped; null for the Campaign ending. */
const QUICK_TURNS = [100, 200, null] as const;

/** ASIM, Launch: how many runs, for how many Turns, whether their Missions are fought, and from which seed. */
export function LaunchForm(props: {
  choices: Choices;
  onChoices: (choices: Choices) => void;
  seed: string;
  onSeed: (seed: string) => void;
  onNewSeed: () => void;
  /** The launch whose runs go on now, or null. */
  goesOn: Launch | null;
  onLaunch: (seed: string) => void;
  onStop: () => void;
}) {
  const { choices, onChoices, seed, goesOn } = props;
  const { chosen } = useTried();
  const assumed = diceOf(chosen ?? undefined);
  /** Whether the Modeled odds hold with the Variant that is tried. */
  const canSettle = useMemo(() => resolvedWith({ combats: 'settled' }, chosen) === 'settled', [chosen]);
  const typed = seed.trim();
  return (
    <section className="pane auto-launch" aria-label="Launch">
      <h2>Launch</h2>
      <div className="field">
        <span
          title={`How many Campaigns Autopilot plays, at most ${MOST_RUNS}. At most ${MOST_AT_ONCE} of them go on at once, and the next one begins as soon as one is over`}
        >
          Runs
        </span>
        <div className="auto-field-row">
          <NumberField
            label="Runs"
            testId="auto-runs-count"
            stored={String(choices.runs)}
            onCommit={(text) => {
              onChoices({ ...choices, runs: within(text, 1, MOST_RUNS, choices.runs) });
            }}
          />
          {QUICK_COUNTS.map((runs) => (
            <Button
              key={runs}
              testId={`auto-runs-${runs}`}
              sound="select"
              pressed={choices.runs === runs}
              onClick={() => {
                onChoices({ ...choices, runs });
              }}
            >
              {runs}
            </Button>
          ))}
        </div>
      </div>
      <div className="field">
        <span title="After how many Turns a run is stopped. Without a number each goes on until its Campaign ending">
          Turns
        </span>
        <div className="auto-field-row">
          <NumberField
            label="Turns"
            testId="auto-turns"
            stored={choices.turns === null ? '' : String(choices.turns)}
            placeholder="all"
            onCommit={(text) => {
              onChoices({ ...choices, turns: turnLimit(text) });
            }}
          />
          {QUICK_TURNS.map((turns) => (
            <Button
              key={turns}
              testId={`auto-turns-${turns ?? 'all'}`}
              sound="select"
              pressed={choices.turns === turns}
              onClick={() => {
                onChoices({ ...choices, turns });
              }}
            >
              {turns ?? 'To the end'}
            </Button>
          ))}
        </div>
      </div>
      <div className="field">
        <span title="What decides each Mission: its Tactical combat, so that a run takes minutes, or one draw against its Modeled odds, i.e. against its Odds of a Mission, so that nobody fights and a run takes seconds">
          Missions
        </span>
        <div className="auto-field-row">
          {RESOLVED_BY.map((combats) => (
            <Button
              key={combats}
              testId={`auto-combats-${combats}`}
              sound="select"
              pressed={assumed === undefined && (canSettle ? choices.combats : 'tactical') === combats}
              disabledReason={
                assumed !== undefined
                  ? 'Assumed odds decide the Missions of this Variant'
                  : combats === 'settled' && !canSettle
                    ? 'The odds know nothing of what this Variant changes in a fight'
                    : null
              }
              onClick={() => {
                onChoices({ ...choices, combats });
              }}
            >
              {DECIDED_BY_NAMES[combats]}
            </Button>
          ))}
        </div>
      </div>
      <label className="field">
        <span title="The same Campaign seed gives the same run again. Of several runs, each has this seed with its own number after it, e.g. 4711-3. For a single run, a Campaign setup seed does as well">
          Campaign seed
        </span>
        <span className="auto-field-row">
          <input
            data-testid="auto-seed"
            value={seed}
            onChange={(event) => {
              props.onSeed(event.target.value);
            }}
          />
          <Button testId="auto-new-seed" tooltip="Another seed, chosen at random" onClick={props.onNewSeed}>
            New seed
          </Button>
        </span>
      </label>
      <div className="auto-field-row">
        <Button
          kind="primary"
          main
          testId="auto-launch"
          tooltip={
            choices.turns === null
              ? 'Autopilot plays each Campaign from its start to its Campaign ending'
              : `Autopilot plays each Campaign for ${several(choices.turns, 'Turn')}, or to its Campaign ending before`
          }
          disabledReason={
            goesOn !== null
              ? 'The runs of the last launch still go on'
              : typed === ''
                ? 'The runs need a seed'
                : null
          }
          onClick={() => {
            props.onLaunch(typed);
          }}
        >
          Launch {several(choices.runs, 'run')}
        </Button>
        {goesOn === null || goesOn.state === 'measuring' ? null : (
          <Button
            main
            testId="auto-stop-all"
            tooltip="Stop every run; what they have played so far is kept"
            onClick={props.onStop}
          >
            Stop all
          </Button>
        )}
      </div>
    </section>
  );
}

const gainText = ({ times, runs }: LaunchHead): string | null => {
  const gain = times === null ? null : gainOf(times, runs);
  return gain === null || runs === 1 ? null : speedUpText(gain.speedUp);
};

/** ASIM, Launched by a command: who made a launch, beside its name; nobody is named for one that was made here. */
export const LaunchedBy = ({ head }: { head: LaunchHead | null }) =>
  head?.by === undefined ? null : (
    <span className="auto-by" title="Launched by a command">
      {head.by}
    </span>
  );

/** ASIM, Launched by a command: the Balance pass to which a launch belongs, beside its name. */
export const PassOf = ({ head }: { head: LaunchHead | null }) =>
  head?.pass === undefined ? null : (
    <span
      className="auto-by"
      title={[passText(head.pass), head.pass.name, stepText(head.pass), head.pass.part]
        .filter((part) => part !== '')
        .join(' · ')}
    >
      Balance pass {head.pass.number}
    </span>
  );

/** What a line of the list says of a launch below its name. */
const launchFacts = (head: LaunchHead, kept: KeptLaunch | null, replays: boolean): string =>
  [
    replays ? 'Replay' : null,
    several(kept?.runs.length ?? head.runs, 'run'),
    DECIDED_BY_NAMES[decidedBy(head)],
    ...playedWithFacts(head).map(({ text }) => text),
    gainText(head),
    kept === null ? null : sizeText(kept.bytes),
  ]
    .filter((fact) => fact !== null)
    .join(' · ');

const whatIfFacts = ({ setup }: WhatIfHead): string => several(setup.count, 'Tactical combat');

export function KeptList(props: {
  /** The launch of this Session, which stands first while it is not kept yet. */
  now: Launch | null;
  shownLaunch: string | null;
  shownWhatIf: string | null;
  whatIfs: readonly ShownWhatIf[];
  onLaunch: (launch: KeptLaunch) => void;
  onNow: () => void;
  onWhatIf: (id: string) => void;
  onDeleteLaunch: (launch: KeptLaunch) => void;
  onDeleteWhatIf: (id: string, kept: boolean) => void;
}) {
  const { now, shownLaunch, shownWhatIf } = props;
  const kept = useKept();
  const onDisk = useRecordings().folder.state === 'open';
  const nowKept = now !== null && kept.launches.some(({ id }) => id === now.head.id);
  const own = new Set(props.whatIfs.map(({ head }) => head.id));
  const whatIfs = [
    ...props.whatIfs.map(({ head, kept: isKept, goesOn }) => ({ head, isKept, goesOn })),
    ...kept.whatIfs
      .filter(({ head }) => !own.has(head.id))
      .map(({ head }) => ({ head, isKept: true, goesOn: false })),
  ].sort((a, b) => b.head.id.localeCompare(a.head.id));
  return (
    <section className="pane auto-kept" aria-label="Kept runs">
      <h2>Kept runs</h2>
      <FolderLine
        part={RUNS_FOLDER}
        tooltip={`Each run and each What-if that is kept is written as a file into the folder ${RUNS_FOLDER} within the one chosen, where npm run autopilot:read finds it`}
        failure={kept.failure}
        testId="auto-folder"
        onAsk={askForRunsFolder}
      />
      <div className="auto-kept-list" data-testid="auto-launches">
        {now === null || nowKept ? null : (
          <div className={`auto-kept-row${shownLaunch === now.head.id ? ' auto-kept-shown' : ''}`}>
            <button type="button" data-testid={`auto-launch-${now.head.id}`} onClick={props.onNow}>
              <strong>{shortRunId(now.head.id)}</strong>
              <span className="num secondary">{whenText(now.head.begun)}</span>
              <span className="muted">{launchFacts(now.head, null, now.replays)}</span>
            </button>
          </div>
        )}
        {kept.launches.map((launch) => {
          const head = now?.head.id === launch.id ? now.head : launch.head;
          const [first] = launch.runs;
          return first === undefined ? null : (
            <div
              key={launch.id}
              className={`auto-kept-row${shownLaunch === launch.id ? ' auto-kept-shown' : ''}`}
            >
              <button
                type="button"
                data-testid={`auto-launch-${launch.id}`}
                onClick={() => {
                  props.onLaunch(launch);
                }}
              >
                <strong>
                  {shortRunId(launch.id)} <LaunchedBy head={head} />
                  <PassOf head={head} />
                </strong>
                <span className="num secondary">{whenText(head?.begun ?? first.ended)}</span>
                {head?.why === undefined ? null : (
                  <span className="auto-why" title={head.why}>
                    {head.why}
                  </span>
                )}
                <span className="muted">
                  {head === null
                    ? `${several(launch.runs.length, 'run')} · ${sizeText(launch.bytes)}`
                    : launchFacts(head, launch, first.replayOf !== null)}
                </span>
              </button>
              <Button
                className="auto-kept-delete"
                testId={`auto-delete-${launch.id}`}
                tooltip="Delete the launch with all of its runs"
                disabledReason={
                  now?.head.id === launch.id && now.state !== 'over' ? 'Its runs still go on' : null
                }
                onClick={() => {
                  props.onDeleteLaunch(launch);
                }}
              >
                ✕
              </Button>
            </div>
          );
        })}
        {kept.read && kept.launches.length === 0 && now === null ? <p className="muted">None yet.</p> : null}
      </div>
      <h2>What-ifs</h2>
      <div className="auto-kept-list" data-testid="auto-what-ifs">
        {whatIfs.map(({ head, isKept, goesOn }) => (
          <div key={head.id} className={`auto-kept-row${shownWhatIf === head.id ? ' auto-kept-shown' : ''}`}>
            <button
              type="button"
              data-testid={`auto-what-if-row-${head.id}`}
              onClick={() => {
                props.onWhatIf(head.id);
              }}
            >
              <strong>{shortRunId(head.id)}</strong>
              <span className={goesOn || isKept ? 'secondary' : 'tone-warning'}>
                {goesOn ? 'goes on' : isKept ? (onDisk ? 'on disk' : 'in this browser') : 'not on disk'}
              </span>
              <span className="muted">
                {shortNameOf({ id: head.asked.run, combat: String(head.asked.n) })} {head.asked.name}, T
                {groupDigits(head.asked.turn)} · {whatIfFacts(head)}
              </span>
            </button>
            <Button
              className="auto-kept-delete"
              testId={`auto-delete-${head.id}`}
              tooltip={isKept ? 'Delete the What-if' : 'Let go of the What-if'}
              onClick={() => {
                props.onDeleteWhatIf(head.id, isKept);
              }}
            >
              ✕
            </Button>
          </div>
        ))}
        {whatIfs.length === 0 ? <p className="muted">None yet.</p> : null}
      </div>
    </section>
  );
}
