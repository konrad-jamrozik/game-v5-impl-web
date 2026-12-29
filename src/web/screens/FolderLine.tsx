/**
 * TREC, Folder: the line that says into which part of the folder something is written, e.g. the Autopilot runs, with the
 * button with which the user chooses the folder, or allows the game to write into it again.
 */
import { useRecordings } from '../recordings/recordings.ts';
import { Button } from '../ui.tsx';

export function FolderLine({
  part,
  alone = 'Kept in this browser alone',
  tooltip,
  failure,
  testId,
  onAsk,
}: {
  part: string;
  /** What there is without a folder. */
  alone?: string;
  tooltip: string;
  /** What went wrong as something should have been kept; null where nothing did. */
  failure: string | null;
  testId: string;
  /** Has the user choose the folder, another one where `another` says so; it is only called on a press. */
  onAsk: (another: boolean) => Promise<void>;
}) {
  const { state, name } = useRecordings().folder;
  return (
    <div className="folder-line" data-testid={testId} data-state={state}>
      <span className={state === 'open' ? 'secondary' : 'tone-warning'} title={tooltip}>
        {state === 'open'
          ? `Folder: ${name}/${part}`
          : state === 'notOffered'
            ? alone
            : `${alone} until a folder is open`}
      </span>
      {state === 'open' || state === 'notOffered' ? null : (
        <Button
          testId={`${testId}-ask`}
          tooltip={tooltip}
          onClick={() => {
            void onAsk(state === 'notChosen');
          }}
        >
          {state === 'notChosen' ? 'Choose folder' : `Open ${name}`}
        </Button>
      )}
      {failure === null ? null : <span className="tone-bad">{failure}</span>}
    </div>
  );
}
