/**
 * SSIM, Hit counts and Fire mode: the end of the Shot tab of the Shooting simulator. The Hit counts of a Volley that
 * makes more than one shot, from `getHitCounts`, for the first Volley from a lowered weapon and for one that aims again
 * at once; then Fire mode, which fires Volleys, and what was observed of them against what their Hit chances promised.
 */
import type { HitCounts } from '../../engine/index.ts';
import type { Observed, VolleyHitCounts } from '../shooting/measure.ts';
import { Button } from '../ui.tsx';

/** A share from 0 to 1 as a percentage with one decimal, e.g. "41.7%". */
const shareText = (share: number): string => `${(share * 100).toFixed(1)}%`;

/** A share as a percentage beside a bar of it. */
function ShareBar(props: { share: number; tone: string; testId?: string }) {
  return (
    <span className="ssim-count">
      <span className="ssim-count-bar" aria-hidden="true">
        <span
          className={`ssim-share-fill ${props.tone}`}
          style={{ width: `${Math.min(100, Math.max(0, props.share * 100))}%` }}
        />
      </span>
      <span className="figure" data-testid={props.testId}>
        {shareText(props.share)}
      </span>
    </span>
  );
}

/** The Probability of `counts` in thousandths at `hits`, as a share from 0 to 1. */
const shareOf = (counts: readonly number[] | undefined, hits: number): number => (counts?.[hits] ?? 0) / 1000;

/**
 * SSIM, Hit counts: one row for each number of hits from 0 to the number of shots, and two pairs of columns, the
 * Probability that exactly that many hit and that at least that many hit, for the first Volley from a lowered weapon and
 * for a Volley that aims again at once after another.
 */
export function HitCountsTable(props: { counts: VolleyHitCounts }) {
  const { counts } = props;
  const pair = (of: HitCounts | null, hits: number) =>
    of === null ? (
      <>
        <td className="num">–</td>
        <td className="num">–</td>
      </>
    ) : (
      <>
        <td>
          <ShareBar share={shareOf(of.exactly, hits)} tone="ssim-fill-positive" />
        </td>
        <td>
          <ShareBar share={shareOf(of.atLeast, hits)} tone="ssim-fill-positive" />
        </td>
      </>
    );
  return (
    <div className="ssim-part ssim-hit-counts" data-testid="ssim-hit-counts">
      <h4 className="ssim-values-heading">Hit counts</h4>
      <table className="ssim-table ssim-counts-table">
        <thead>
          <tr>
            <th rowSpan={2}>Hits</th>
            <th colSpan={2}>First Volley</th>
            <th colSpan={2}>Aim again</th>
          </tr>
          <tr>
            <th>Exactly</th>
            <th>At least</th>
            <th>Exactly</th>
            <th>At least</th>
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: counts.shots + 1 }, (_, hits) => (
            <tr key={hits}>
              <td className="num">{hits}</td>
              {pair(counts.first, hits)}
              {pair(counts.again, hits)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * SSIM, Fire mode, Observed: of the Volleys fired, the share that had each Hit count and at least each, against the
 * share expected from the Hit chances that the Tactical log holds for those very Fires; for a Volley of one shot, the
 * share of the Volleys that hit against the Hit chance expected.
 */
function ObservedCounts(props: { observed: Observed }) {
  const { observed } = props;
  if (observed.shots <= 1) {
    return (
      <div className="ssim-observed" data-testid="ssim-observed">
        <span>
          Hit chance observed{' '}
          <span className="figure" data-testid="ssim-observed-hit">
            {shareText(observed.exactly[1] ?? 0)}
          </span>
        </span>
        <span>
          expected <span className="figure">{shareText(observed.expectedExactly[1] ?? 0)}</span>
        </span>
        <span className="secondary" data-testid="ssim-observed-volleys">
          {observed.volleys} {observed.volleys === 1 ? 'Volley' : 'Volleys'}
        </span>
      </div>
    );
  }
  return (
    <div className="ssim-observed" data-testid="ssim-observed">
      <h4 className="ssim-values-heading">
        Observed{' '}
        <span className="secondary" data-testid="ssim-observed-volleys">
          {observed.volleys} {observed.volleys === 1 ? 'Volley' : 'Volleys'}
        </span>
      </h4>
      <table className="ssim-table ssim-counts-table">
        <thead>
          <tr>
            <th rowSpan={2}>Hits</th>
            <th colSpan={2}>Exactly</th>
            <th colSpan={2}>At least</th>
          </tr>
          <tr>
            <th>Observed</th>
            <th>Expected</th>
            <th>Observed</th>
            <th>Expected</th>
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: observed.shots + 1 }, (_, hits) => (
            <tr key={hits}>
              <td className="num">{hits}</td>
              <td>
                <ShareBar
                  share={observed.exactly[hits] ?? 0}
                  tone="ssim-fill-accent"
                  testId={`ssim-observed-exactly-${hits}`}
                />
              </td>
              <td>
                <ShareBar share={observed.expectedExactly[hits] ?? 0} tone="ssim-fill-positive" />
              </td>
              <td>
                <ShareBar share={observed.atLeast[hits] ?? 0} tone="ssim-fill-accent" />
              </td>
              <td>
                <ShareBar share={observed.expectedAtLeast[hits] ?? 0} tone="ssim-fill-positive" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** SSIM, Fire mode: the Fire buttons fire that many Volleys of the Shot type. */
export const FIRE_COUNTS = [1, 10, 100] as const;

/**
 * SSIM, Fire mode: "Fire ×1", "Fire ×10", and "Fire ×100", and the "Aim again" checkbox, which stand in the row that
 * opens the Shot tab.
 */
export function FireButtons(props: {
  aimAgain: boolean;
  onAimAgain: (on: boolean) => void;
  onFire: (volleys: number) => void;
  /** Why no Volley can be fired now, e.g. while Volleys are fired; null while they can. */
  busy: string | null;
}) {
  return (
    <>
      {FIRE_COUNTS.map((count) => (
        <Button
          key={count}
          testId={`ssim-fire-${count}`}
          disabledReason={props.busy}
          onClick={() => {
            props.onFire(count);
          }}
        >
          Fire ×{count}
        </Button>
      ))}
      <label className="inline">
        <input
          type="checkbox"
          data-testid="ssim-aim-again"
          checked={props.aimAgain}
          onChange={(event) => {
            props.onAimAgain(event.target.checked);
            event.currentTarget.blur();
          }}
        />
        <span>Aim again</span>
      </label>
    </>
  );
}

/**
 * SSIM, Fire mode: the Seed field and "New seed", "Clear marks", and what was observed of the Volleys fired, which
 * stand in the second column of the Shot tab.
 */
export function FireResults(props: {
  seed: string;
  onSeed: (seed: string) => void;
  onNewSeed: () => void;
  onClear: () => void;
  /** Whether any mark stands. */
  marked: boolean;
  /** The seed of the last press, e.g. "sim-3f9k2a#2"; null before the first. */
  lastPress: string | null;
  failure: string | null;
  observed: Observed | null;
}) {
  return (
    <div className="ssim-part ssim-fire" data-testid="ssim-fire">
      <h4 className="ssim-values-heading">Fire mode</h4>
      <div className="ssim-row ssim-fire-row">
        <label className="ssim-field">
          <span className="label">Seed</span>
          <input
            type="text"
            className="ssim-seed"
            data-testid="ssim-seed"
            aria-label="Seed"
            value={props.seed}
            onChange={(event) => {
              props.onSeed(event.target.value);
            }}
          />
        </label>
        <Button testId="ssim-new-seed" sound="select" onClick={props.onNewSeed}>
          New seed
        </Button>
        <Button
          testId="ssim-clear-marks"
          sound="select"
          disabledReason={props.marked ? null : 'No shot has been fired'}
          onClick={props.onClear}
        >
          Clear marks
        </Button>
      </div>
      {props.lastPress === null ? null : (
        <p className="secondary small" data-testid="ssim-last-press">
          Last press: {props.lastPress}
        </p>
      )}
      {props.failure === null ? null : (
        <p className="warning-text" data-testid="ssim-fire-failure">
          {props.failure}
        </p>
      )}
      {props.observed === null ? null : <ObservedCounts observed={props.observed} />}
    </div>
  );
}
