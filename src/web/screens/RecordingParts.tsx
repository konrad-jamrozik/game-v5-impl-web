/**
 * TREC: the parts of a screen that show a Tactical recording: its Flags with their notes, the line about the folder, and,
 * while one is watched, its timeline and what came of it.
 */
import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import { GAME_BUILD, SIDES, TICK, type TacticalCombatState } from '../../engine/index.ts';
import { sideShotsLine } from '../tactical-combat/combat-model.ts';
import { askToConfirm } from '../confirm.ts';
import {
  askForFolder,
  deleteFlag,
  useRecordings,
  writeNote,
  type FolderShown,
} from '../recordings/recordings.ts';
import { endText, foughtText, momentText, sidesTooltip, whenText } from '../recordings/recording-lines.ts';
import { inOrder, type Flag, type TacticalRecording } from '../../simulators/recordings/recording.ts';
import type { Watching } from '../recordings/watching.ts';
import type { FightCourse, FightEvent } from '../tactics/suite-lines.ts';
import { Button, letGo } from '../ui.tsx';
import { CopyLink, FightTrack, type ShotMark } from './FightTimeline.tsx';
import { FightEvents } from './TestSuitePanel.tsx';

/** How long after the last key a note is written down that is still typed, in milliseconds. */
const NOTE_KEPT_AFTER = 700;
/** How long a note may be: with its Flags a Tactical recording still fits into a link. */
const NOTE_LENGTH = 400;

/** TREC, Flags: the note of a Flag in a field, which is written down once it is left, and also while it is typed. */
function FlagNote({ id, flag: { set, note, time } }: { id: string; flag: Flag }) {
  const [typed, setTyped] = useState<string | null>(null);
  const latest = useRef<() => void>(() => undefined);
  latest.current = () => {
    if (typed !== null && typed !== note) {
      writeNote(id, set, typed);
    }
  };
  useEffect(() => {
    if (typed === null) {
      return undefined;
    }
    const timer = setTimeout(() => {
      latest.current();
    }, NOTE_KEPT_AFTER);
    return () => {
      clearTimeout(timer);
    };
  }, [typed]);
  useEffect(
    () => () => {
      latest.current();
    },
    [],
  );
  return (
    <input
      type="text"
      className="flag-note"
      data-testid="flag-note"
      aria-label={`Note of the Flag at ${momentText(time)}`}
      placeholder="Note"
      title={note === '' ? undefined : note}
      maxLength={NOTE_LENGTH}
      value={typed ?? note}
      onChange={(event) => {
        setTyped(event.target.value);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          letGo(event);
        }
      }}
      onBlur={() => {
        latest.current();
        setTyped(null);
      }}
    />
  );
}

/** TREC, Flags: a line for each Flag: its moment, which a press goes to, its note, and what deletes it. */
export function FlagRows(props: {
  recording: TacticalRecording;
  /** What pressing the moment of a Flag does. */
  onShow: (flag: Flag) => void;
  showTooltip: string;
  /** The buttons between the note and what deletes the Flag. */
  beside?: (flag: Flag) => ReactNode;
}) {
  const { id, flags } = props.recording;
  return (
    <div className="flags" data-testid="flags">
      {inOrder(flags).map((flag) => (
        <div key={flag.set} className="flag-row" data-testid="flag">
          <Button
            testId="flag-time"
            className="flag-time"
            sound="select"
            tooltip={props.showTooltip}
            onClick={() => {
              props.onShow(flag);
            }}
          >
            ⚑ {momentText(flag.time)}
          </Button>
          <FlagNote id={id} flag={flag} />
          {props.beside?.(flag)}
          <Button
            testId="flag-delete"
            className="flag-delete"
            tooltip="Delete this Flag"
            onClick={() => {
              if (flag.note === '') {
                deleteFlag(id, flag.set);
                return;
              }
              void askToConfirm({
                title: `Delete the Flag at ${momentText(flag.time)}?`,
                body: `Its note is deleted too: ${flag.note}`,
                confirm: 'Delete Flag',
                irreversible: true,
              }).then((confirmed) => {
                if (confirmed) {
                  deleteFlag(id, flag.set);
                }
              });
            }}
          >
            ✕
          </Button>
        </div>
      ))}
    </div>
  );
}

const FOLDER_HELP =
  'The game writes each recorded fight with its Flags into this folder as a file, where npm run ai:flag finds it';

/** What stands of the folder, in a line. */
function folderText({ state, name, missing }: FolderShown): string {
  switch (state) {
    case 'open':
      return missing === 0 ? `Folder: ${name}` : `Folder: ${name}, ${missing} still to be written`;
    case 'notAllowed':
      return missing === 0 ? `Folder: ${name}` : `${missing} not in the folder ${name} yet`;
    case 'notChosen':
      return 'No folder chosen';
    case 'notOffered':
      return '';
  }
}

/**
 * TREC, Folder: how the folder stands, and the buttons with which the game is let write into it and another is chosen.
 * `missingOnly` leaves out what the folder does not need now.
 */
export function RecordingsFolder({ missingOnly = false }: { missingOnly?: boolean }) {
  const { folder, failure } = useRecordings();
  const { state, missing, found } = folder;
  const needed = state === 'notChosen' || state === 'notAllowed';
  if (state === 'notOffered' || (missingOnly && !needed && failure === null)) {
    return failure === null ? null : <p className="combat-panel-line tone-warning">{failure}</p>;
  }
  return (
    <div className="recordings-folder" data-testid="recordings-folder" data-state={state}>
      <span className={state === 'notAllowed' && missing > 0 ? 'tone-warning' : 'secondary'}>
        {folderText(folder)}
      </span>
      {state === 'notAllowed' ? (
        <Button
          testId="recordings-folder-allow"
          tooltip="The browser asks once more whether the game may write into this folder"
          onClick={() => {
            void askForFolder(false);
          }}
        >
          Write into folder
        </Button>
      ) : null}
      {found || (missingOnly && state === 'notAllowed') ? null : (
        <Button
          testId="recordings-folder-choose"
          tooltip={FOLDER_HELP}
          onClick={() => {
            void askForFolder(true);
          }}
        >
          {state === 'notChosen' ? 'Choose folder' : 'Change folder'}
        </Button>
      )}
      {failure === null ? null : (
        <span className="tone-warning recordings-failure" data-testid="recordings-failure">
          {failure}
        </span>
      )}
    </div>
  );
}

/** TREC, Flags: the part of the Combat panel with the Flags of the fight that shows. */
export function FlagsPart(props: {
  /** The Tactical recording of the fight; null while it has none. */
  recording: TacticalRecording | null;
  onShow: (flag: Flag) => void;
  /** The address of the moment that shows; null where another part of the screen offers it. */
  link: (() => string) | null;
}) {
  const { recording, link } = props;
  const flagged = recording !== null && recording.flags.length > 0;
  return (
    <section className="combat-panel-part" aria-label="Flags" data-testid="flags-part">
      <div className="flags-head">
        <h2 className="label">Flags</h2>
        {link === null ? null : (
          <CopyLink
            testId="fight-copy-link"
            link={link}
            disabledReason={recording === null ? 'The fight has not begun' : null}
          />
        )}
      </div>
      {flagged ? (
        <>
          <FlagRows recording={recording} onShow={props.onShow} showTooltip="Show this moment" />
          <RecordingsFolder missingOnly />
        </>
      ) : null}
    </section>
  );
}

/** What is said of how the present Game build fights a Tactical recording; null while that is as it was recorded. */
function comparedText({ gameBuild }: TacticalRecording, watching: Watching): string | null {
  const { shows, otherwise, refused } = watching;
  const recorded = `Recorded with the Game build ${gameBuild}.`;
  if (refused !== null) {
    return shows === 'nothing' ? null : `${recorded} The present one cannot fight it again: ${refused}`;
  }
  if (otherwise === null) {
    return null;
  }
  const from = `${otherwise.exactly ? 'from' : 'by'} ${momentText(otherwise.time)}${otherwise.exactly ? ' on' : ' at the latest'}`;
  return shows === 'seen'
    ? `${recorded} The present one, ${GAME_BUILD}, fights it otherwise ${from}. It shows as it was recorded.`
    : `${recorded} The present one, ${GAME_BUILD}, fights it otherwise ${from}, and that is what shows.`;
}

/** TREC, Coming back to a fight: what the progress bar tells. */
const PLAYED_ON_TOOLTIP =
  'Only the start of this fight and the orders given in it are kept, so the rules play it out again now. What is played out can be watched meanwhile.';

/**
 * TREC, Coming back to a fight: the whole of a Tactical recording under the Map view, with what can be done with it.
 */
export function RecordedTimeline(props: {
  recording: TacticalRecording;
  watching: Watching;
  /** Why nothing of it shows; null once something does. */
  unwatchable: string | null;
  course: FightCourse;
  shots: readonly ShotMark[];
  events: readonly FightEvent[];
  time: number;
  end: number;
  onSeek: (time: number) => void;
  onEvent: (event: FightEvent) => void;
  onFlag: (flag: Flag) => void;
  /** What its buttons do; null where the screen does not offer one. */
  link: (() => string) | null;
  onFightAgain: (() => void) | null;
  onDrill: (() => void) | null;
  /** Whether it is one that was recorded, so that it tells when and in which Combat mode; that of a Mission is not. */
  dated: boolean;
}) {
  const { recording, watching, unwatchable, link, onFightAgain, onDrill } = props;
  const compared = comparedText(recording, watching);
  const { playedTo } = watching;
  const share = playedTo === null ? 1 : Math.min(1, playedTo / Math.max(TICK, recording.time));
  return (
    <section className="fight-timeline" aria-label="Fight" data-testid="recorded-timeline">
      <div className="fight-timeline-head">
        <strong data-testid="recorded-fight" title={sidesTooltip(recording)}>
          {props.dated ? foughtText(recording) : recording.ground}
        </strong>
        {props.dated ? <span className="secondary num">{whenText(recording.begun)}</span> : null}
        <span className="secondary" data-testid="recorded-end">
          {unwatchable ?? endText(recording)}
        </span>
        {playedTo === null ? null : (
          <span className="fight-played secondary num" title={PLAYED_ON_TOOLTIP}>
            <span
              className="fight-played-bar"
              role="progressbar"
              aria-label="Played out"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.floor(100 * share)}
              data-testid="recorded-played"
            >
              <span style={{ width: `${100 * share}%` }} />
            </span>
            {`Played out: ${Math.floor(100 * share)}%`}
          </span>
        )}
        <span className="fight-timeline-buttons">
          {link === null ? null : <CopyLink testId="recorded-copy-link" link={link} />}
          {onFightAgain === null ? null : (
            <Button
              testId="recorded-fight-again"
              tooltip="The same Combatants on the same Tiles, to be fought once more by the rules of the present Game build"
              disabledReason={watching.refused}
              onClick={onFightAgain}
            >
              Fight again
            </Button>
          )}
          {onDrill === null ? null : (
            <Button
              testId="recorded-drill"
              tooltip="This moment as a Cut-out on the Tactics simulator: the ground round whoever is selected, with everybody on it as they stand now"
              disabledReason={unwatchable ?? watching.refused}
              onClick={onDrill}
            >
              Open as Drill
            </Button>
          )}
        </span>
        {compared === null ? null : (
          <span className="fight-timeline-line tone-warning" data-testid="recorded-otherwise">
            {compared}
          </span>
        )}
      </div>
      <FightTrack
        course={props.course}
        shots={props.shots}
        events={props.events}
        flags={recording.flags}
        time={props.time}
        end={props.end}
        disabled={unwatchable !== null}
        testId="recorded-slider"
        onSeek={props.onSeek}
        onEvent={props.onEvent}
        onFlag={props.onFlag}
      />
    </section>
  );
}

/** TREC, Coming back to a fight: what came of a Tactical recording, in the Combat panel. */
export const RecordedOutcome = memo(function RecordedOutcome(props: {
  recording: TacticalRecording;
  unwatchable: string | null;
  /** Whether `end` is only as far as the fight is played out. */
  playedOn: boolean;
  end: TacticalCombatState;
  events: readonly FightEvent[];
  onEvent: (event: FightEvent) => void;
}) {
  const { recording, unwatchable, end } = props;
  return (
    <section className="combat-panel-part" aria-label="Combat outcome" data-testid="recorded-outcome">
      {unwatchable === null ? (
        <>
          <p className="combat-panel-phase">{endText(recording)}</p>
          {/* The present Game build may not read the Tactical log of another, and then there is none. */}
          {end.log.length === 0 || props.playedOn ? null : (
            <p className="combat-panel-line secondary">
              {SIDES.map((side) => sideShotsLine(end, side)).join(' · ')}
            </p>
          )}
          <FightEvents events={props.events} onEvent={props.onEvent} />
        </>
      ) : (
        <p className="combat-panel-line muted">{unwatchable}</p>
      )}
    </section>
  );
});
