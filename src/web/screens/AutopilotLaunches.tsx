/**
 * ASIM, Launch and Keeping: the left column of the Autopilot simulator: what the next runs are launched with, and what is
 * kept: the launches with their runs, and the What-ifs, those of this Session among them.
 */
import { useState } from 'react';
import { shortNameOf } from '../../simulators/runs/addresses.ts';
import { MOST_RUNS, within, type Choices } from '../autopilot-runs/choices.ts';
import { askForRunsFolder, useKept, type KeptLaunch } from '../autopilot-runs/kept-runs.ts';
import type { Launch } from '../autopilot-runs/launching.ts';
import { several, sizeText, speedUpText } from '../autopilot-runs/run-lines.ts';
import {
  COMBAT_KINDS,
  COMBAT_KIND_NAMES,
  gainOf,
  shortRunId,
  type LaunchHead,
} from '../../simulators/runs/run.ts';
import { RUNS_FOLDER } from '../../simulators/runs/run-files.ts';
import type { WhatIfHead } from '../../simulators/runs/what-if.ts';
import type { ShownWhatIf } from '../autopilot-runs/what-ifs.ts';
import { newSeed } from '../tactical-combat/combat-model.ts';
import { groupDigits } from '../format.ts';
import { whenText } from '../recordings/recording-lines.ts';
import { useRecordings } from '../recordings/recordings.ts';
import { Button, NumberField } from '../ui.tsx';

const QUICK_COUNTS = [1, 10, 25, MOST_RUNS] as const;

/** ASIM, Launch: how many runs, with which kind of Combat, from which seed. */
export function LaunchForm(props: {
  choices: Choices;
  onChoices: (choices: Choices) => void;
  /** The launch whose runs go on now, or null. */
  goesOn: Launch | null;
  onLaunch: (seed: string) => void;
  onStop: () => void;
}) {
  const { choices, onChoices, goesOn } = props;
  const [seed, setSeed] = useState(() => newSeed(Math.random(), ''));
  const again = () => {
    setSeed((was) => newSeed(Math.random(), was));
  };
  const typed = seed.trim();
  return (
    <section className="pane auto-launch" aria-label="Launch">
      <h2>Launch</h2>
      <div className="field">
        <span title={`How many Campaigns Autopilot plays at once, at most ${MOST_RUNS}`}>Runs at once</span>
        <div className="auto-field-row">
          <NumberField
            label="Runs at once"
            testId="auto-runs-at-once"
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
        <span title="How each Mission is fought: as a full Tactical combat, so that a run takes minutes, or as a Quick combat, so that it takes seconds">
          Missions fought as
        </span>
        <div className="auto-field-row">
          {COMBAT_KINDS.map((combats) => (
            <Button
              key={combats}
              testId={`auto-combats-${combats}`}
              sound="select"
              pressed={choices.combats === combats}
              onClick={() => {
                onChoices({ ...choices, combats });
              }}
            >
              {COMBAT_KIND_NAMES[combats]}
            </Button>
          ))}
        </div>
      </div>
      <label className="field">
        <span title="The Campaign seed. The same seed gives the same run again. Of several runs, each has this seed with its own number after it, e.g. 4711-3">
          Seed
        </span>
        <span className="auto-field-row">
          <input
            data-testid="auto-seed"
            value={seed}
            onChange={(event) => {
              setSeed(event.target.value);
            }}
          />
          <Button testId="auto-new-seed" tooltip="Another seed, chosen at random" onClick={again}>
            New seed
          </Button>
        </span>
      </label>
      <div className="auto-field-row">
        <Button
          kind="primary"
          main
          testId="auto-launch"
          tooltip="Autopilot plays each Campaign from its start to its Campaign ending"
          disabledReason={
            goesOn !== null
              ? 'The runs of the last launch still go on'
              : typed === ''
                ? 'The runs need a seed'
                : null
          }
          onClick={() => {
            props.onLaunch(typed);
            again();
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

/** What a line of the list says of a launch below its name. */
const launchFacts = (head: LaunchHead, kept: KeptLaunch | null, replays: boolean): string =>
  [
    replays ? 'Replay' : null,
    several(kept?.runs.length ?? head.runs, 'run'),
    `${COMBAT_KIND_NAMES[head.combats]}s`,
    gainText(head),
    kept === null ? null : sizeText(kept.bytes),
  ]
    .filter((fact) => fact !== null)
    .join(' · ');

/** ASIM, Keeping: where the runs are kept, and the button with which a folder is chosen or allowed again. */
function RunsFolderLine() {
  const { state, name } = useRecordings().folder;
  const { failure } = useKept();
  const help = `Each run and each What-if that is kept is written as a file into the folder ${RUNS_FOLDER} within the one chosen, where npm run autopilot:read finds it`;
  return (
    <div className="auto-folder" data-testid="auto-folder" data-state={state}>
      <span className={state === 'open' ? 'secondary' : 'tone-warning'} title={help}>
        {state === 'open'
          ? `Folder: ${name}/${RUNS_FOLDER}`
          : state === 'notOffered'
            ? 'Kept in this browser alone'
            : 'Kept in this browser alone until a folder is open'}
      </span>
      {state === 'open' || state === 'notOffered' ? null : (
        <Button
          testId="auto-folder-ask"
          tooltip={help}
          onClick={() => {
            void askForRunsFolder(state === 'notChosen');
          }}
        >
          {state === 'notChosen' ? 'Choose folder' : `Open ${name}`}
        </Button>
      )}
      {failure === null ? null : <span className="tone-bad">{failure}</span>}
    </div>
  );
}

const whatIfFacts = ({ setup }: WhatIfHead): string =>
  COMBAT_KINDS.filter((kind) => setup.counts[kind] > 0)
    .map((kind) => several(setup.counts[kind], COMBAT_KIND_NAMES[kind]))
    .join(' · ');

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
      <RunsFolderLine />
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
