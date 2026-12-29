/**
 * MENU, Simulators, and TREC, Coming back to a fight: the Tactical recordings in the Simulators dialog, the newest
 * first: what was fought, how it ended, the Nonsense that the game found in it, and its Flags with their notes, so that
 * the list tells which are worth a look. From here each is watched, fought again, or deleted, and a Flag is opened as a
 * Drill or handed on as a link.
 */
import { useState } from 'react';
import { fightContentOf } from '../tactical-combat/fight-content.ts';
import { setupContentOf } from '../tactical-combat/team-rows.ts';
import { askToConfirm } from '../confirm.ts';
import { watchedFrom, type OpenedRecording } from '../recordings/opening.ts';
import {
  recordingAddress,
  type Flag,
  type TacticalRecording,
} from '../../simulators/recordings/recording.ts';
import { fileNameOf } from '../../simulators/recordings/recording-name.ts';
import {
  endText,
  foughtText,
  nonsenseText,
  sidesText,
  sidesTooltip,
  whenText,
} from '../recordings/recording-lines.ts';
import { deleteRecording, fileOfRecording, useRecordings } from '../recordings/recordings.ts';
import { momentOf } from '../recordings/watching.ts';
import { notify } from '../store.ts';
import { cutOutOf, lookedAt } from '../tactics/cut-out.ts';
import { Button } from '../ui.tsx';
import { triedNow } from '../variants/tried.ts';
import { CopyLink } from './FightTimeline.tsx';
import { FlagRows, RecordingsFolder } from './RecordingParts.tsx';

/** TREC, Cut-outs: the moment of a Flag as a Cut-out, of those who were selected or of what the camera looked at. */
async function drillOfFlag(recording: TacticalRecording, flag: Flag): Promise<OpenedRecording | null> {
  // It is fought with the Variant that is tried, as every Drill is.
  const content = setupContentOf(fightContentOf(triedNow().rules).tools);
  const moment = await momentOf(recording, flag.time);
  if (!moment.ok || content === null) {
    notify('error', moment.ok ? 'The Game build has no Combatant archetypes.' : moment.error.message);
    return null;
  }
  const about = { combatants: flag.selected, near: lookedAt(flag.camera) };
  const { pieces } = fightContentOf(moment.value.variant ?? null);
  const made = cutOutOf(moment.value, about, { content, pieces });
  if (!made.ok) {
    notify('error', made.error.message);
    return null;
  }
  return { kind: 'drill', cutOut: made.value, mode: moment.value.mode };
}

/** Gives the browser the file of a Tactical recording to be kept where it keeps what it downloads. */
async function download(recording: TacticalRecording): Promise<void> {
  const address = URL.createObjectURL(
    new Blob([await fileOfRecording(recording)], { type: 'application/json' }),
  );
  const link = document.createElement('a');
  link.href = address;
  link.download = fileNameOf(recording.id);
  link.click();
  // Not at once, since a browser may read it only after the press is handled.
  window.setTimeout(() => {
    URL.revokeObjectURL(address);
  }, 60_000);
}

function deleteAsked(recording: TacticalRecording): void {
  const { flags } = recording;
  if (flags.length === 0) {
    deleteRecording(recording.id);
    return;
  }
  void askToConfirm({
    title: 'Delete this Tactical recording?',
    body: `${foughtText(recording)}, ${whenText(recording.begun)}. Its ${flags.length === 1 ? 'Flag is' : `${flags.length} Flags are`} deleted too.`,
    confirm: 'Delete recording',
    irreversible: true,
  }).then((confirmed) => {
    if (confirmed) {
      deleteRecording(recording.id);
    }
  });
}

export function RecordingsList(props: { onOpen: (opened: OpenedRecording) => void }) {
  const { list, folder } = useRecordings();
  /** The Flag whose moment is being worked out for a Drill, by when it was set; null while none is. */
  const [opening, setOpening] = useState<string | null>(null);
  const linkOf = (recording: TacticalRecording, time: number): string =>
    `${window.location.origin}${window.location.pathname}${recordingAddress(recording, time)}`;
  return (
    <section className="recordings" aria-label="Tactical recordings" data-testid="recordings">
      <div className="recordings-head">
        <h3 className="label">Tactical recordings</h3>
        <RecordingsFolder />
      </div>
      {list.length === 0 ? <p className="muted">None yet</p> : null}
      {list.map((recording) => (
        <article key={recording.id} className="recording" data-testid="recording">
          <div className="recording-head">
            <strong data-testid="recording-fought">{foughtText(recording)}</strong>
            <span className="secondary num">{whenText(recording.begun)}</span>
          </div>
          <div className="recording-line">
            <span title={sidesTooltip(recording)}>{sidesText(recording)}</span>
            <span data-testid="recording-end">{endText(recording)}</span>
          </div>
          {recording.findings === null || recording.findings.nonsense.length === 0 ? null : (
            <div className="recording-line tone-warning" data-testid="recording-nonsense">
              {nonsenseText(recording.findings)}
            </div>
          )}
          {recording.flags.length === 0 ? null : (
            <FlagRows
              recording={recording}
              showTooltip="Watch it from 30 Time Units before this moment"
              onShow={(flag) => {
                props.onOpen(watchedFrom(recording, flag));
              }}
              beside={(flag) => (
                <>
                  <Button
                    testId="flag-drill"
                    tooltip="This moment as a Cut-out on the Tactics simulator: the ground round whoever was selected, with everybody on it as they stood"
                    disabledReason={
                      opening === null
                        ? null
                        : opening === flag.set
                          ? 'The moment is being worked out'
                          : 'Another moment is being worked out'
                    }
                    onClick={() => {
                      setOpening(flag.set);
                      void drillOfFlag(recording, flag).then((opened) => {
                        setOpening(null);
                        if (opened !== null) {
                          props.onOpen(opened);
                        }
                      });
                    }}
                  >
                    Open as Drill
                  </Button>
                  <CopyLink testId="flag-copy-link" link={() => linkOf(recording, flag.time)} />
                </>
              )}
            />
          )}
          <div className="recording-buttons">
            <Button
              testId="recording-watch"
              onClick={() => {
                props.onOpen(watchedFrom(recording, null));
              }}
            >
              Watch
            </Button>
            <Button
              testId="recording-fight-again"
              tooltip="The same Combatants on the same Tiles, to be fought once more by the rules of the present Game build"
              onClick={() => {
                props.onOpen({ kind: 'again', recording });
              }}
            >
              Fight again
            </Button>
            {folder.state === 'notOffered' ? (
              <Button
                testId="recording-download"
                tooltip="The file of this Tactical recording, which npm run ai:flag reads"
                onClick={() => {
                  void download(recording);
                }}
              >
                Download
              </Button>
            ) : null}
            <Button
              kind="danger"
              testId="recording-delete"
              onClick={() => {
                deleteAsked(recording);
              }}
            >
              Delete
            </Button>
          </div>
        </article>
      ))}
    </section>
  );
}
