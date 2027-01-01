/**
 * CRVIEW, Finding a run: every Rating duel run of the folder in one table, the newest first, and what is known of the one
 * that is loaded.
 */
import { RATING_DUEL_RUNS, ratingDuelRunName } from '../../simulators/rating-duels/rating-duel-files.ts';
import { JUDGED_KINDS, type RatingDuelRun } from '../../simulators/rating-duels/rating-duel-run.ts';
import { passText } from '../autopilot-runs/recorded-runs.ts';
import { groupDigits } from '../format.ts';
import { askForRatingDuelsFolder } from '../rating-duels/kept-rating-duels.ts';
import { JUDGED_NAMES } from '../rating-duels/lines.ts';
import type { RatingDuelsShown } from '../rating-duels/use-rating-duels.ts';
import { whenText } from '../recordings/recording-lines.ts';
import { FolderLine } from './FolderLine.tsx';

export const NO_DUELS = 'No Rating duel run is kept';
export const DUELS_MADE_BY = `${RATING_DUEL_RUNS.madeBy} has Rating duels fought and writes them into the folder`;

/** Where the runs lie, with the button that opens the folder. */
export const RatingDuelsFolder = ({ failure, testId }: { failure: string | null; testId: string }) => (
  <FolderLine
    part={RATING_DUEL_RUNS.folder}
    alone={NO_DUELS}
    tooltip={`${DUELS_MADE_BY}: into ${RATING_DUEL_RUNS.folder} within the one chosen, where the game finds it`}
    failure={failure}
    testId={testId}
    onAsk={askForRatingDuelsFolder}
  />
);

/** How many Rating duels of a run were fought, each run counted once. */
const fought = new WeakMap<RatingDuelRun, number>();
function foughtIn(run: RatingDuelRun): number {
  const count =
    fought.get(run) ??
    run.meetings.reduce((sum, { ended }) => sum + ended.filter((each) => each !== null).length, 0);
  fought.set(run, count);
  return count;
}

const judgedText = ({ head: { judges } }: RatingDuelRun): string =>
  judges.length === JUDGED_KINDS.length ? 'Everything' : judges.map((kind) => JUDGED_NAMES[kind]).join(', ');

export function RatingDuelRuns({
  shown: { kept, run, gone },
  asReported,
  onRun,
  onAsReported,
}: {
  shown: RatingDuelsShown;
  asReported: boolean;
  onRun: (id: string) => void;
  onAsReported: (asReported: boolean) => void;
}) {
  return (
    <section className="pane crv-runs" aria-label="Rating duel runs" data-testid="crv-runs">
      <h2 title={DUELS_MADE_BY}>Rating duel runs</h2>
      <div className="crv-runs-list">
        {kept.runs.map((each) => {
          const { id, begun, why, pass } = each.head;
          const isLoaded = each === run;
          return (
            <button
              key={id}
              type="button"
              className={isLoaded ? 'crv-run auto-row-selected' : 'crv-run'}
              aria-pressed={isLoaded}
              data-testid={`crv-run-${ratingDuelRunName(id)}`}
              data-sound="select"
              onClick={() => {
                onRun(id);
              }}
            >
              <span className="crv-run-line">
                <span className="crv-name">{ratingDuelRunName(id)}</span>
                <span className="secondary">{whenText(begun)}</span>
                <span className="figure">{groupDigits(foughtIn(each))}</span>
              </span>
              <span>{why}</span>
              <span className="muted">
                {[judgedText(each), ...(pass === undefined ? [] : [`Balance pass ${passText(pass)}`])].join(
                  ' · ',
                )}
              </span>
            </button>
          );
        })}
      </div>
      {run === null && kept.read ? <p className="muted">{NO_DUELS}</p> : null}
      {run === null ? null : (
        <>
          <label
            className="values-option"
            title="With all of its fights, and with the Combat ratings of the day on which it was fought"
          >
            <input
              type="checkbox"
              checked={asReported}
              data-testid="crv-as-reported"
              onChange={({ target }) => {
                onAsReported(target.checked);
              }}
            />
            <span>As it was reported</span>
          </label>
          {gone === null ? null : (
            <p className="tone-warning" data-testid="crv-gone">
              {gone}
            </p>
          )}
        </>
      )}
      <RatingDuelsFolder failure={kept.failure} testId="crv-folder" />
    </section>
  );
}
