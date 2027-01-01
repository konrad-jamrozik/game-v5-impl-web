/**
 * CRVIEW, The whole run: each Balance target that Rating duels measure beside what came out, and what is out of order, each
 * line of which leads to where it is seen. VALUES, Whether the formula is right, shows some of the same.
 */
import { useMemo } from 'react';
import {
  DUEL_TARGETS,
  attributesChecked,
  duelTarget,
  helpNowhere,
  type DuelTargetId,
  type DuelTargetMeasured,
  type JudgedBy,
} from '../../simulators/rating-duels/comparing.ts';
import { outOfOrder } from '../../simulators/rating-duels/out-of-order.ts';
import type { RatingPair } from '../../simulators/rating-duels/rating-pairs.ts';
import { several } from '../autopilot-runs/run-lines.ts';
import { JUDGED_NAMES, attributesText, outOfOrderText } from '../rating-duels/lines.ts';
import { shownOf } from '../rating-duels/options.ts';

const BALANCE_TARGETS =
  'https://konrad-jamrozik.github.io/game-v5/specs/implementation/mandatory/balance-pass.html#balance-targets';

/** BPASS: whether a Balance target is met that allows nothing out of order, as far as chance lets it be told. */
function verdictOf({ judged, sure, may }: DuelTargetMeasured): {
  readonly text: string;
  readonly tone: string;
  readonly help: string;
} {
  if (judged === 0) {
    return { text: 'Not judged', tone: 'tone-muted', help: 'No fights of this run tell of it' };
  }
  if (sure > 0) {
    return { text: 'Missed', tone: 'tone-bad', help: 'Chance does not explain all that is out of order' };
  }
  return may === 0
    ? { text: 'Met', tone: 'tone-good', help: 'Nothing is out of order, and chance does not hide anything' }
    : {
        text: 'Not sure',
        tone: 'tone-warning',
        help: 'Chance alone may put some in order or out of it; more fights would tell',
      };
}

/** The Balance targets, each beside what came out. */
export function DuelTargets({
  pairs,
  judged,
  ids,
  withAttributes = false,
}: {
  pairs: readonly RatingPair[];
  judged: JudgedBy;
  ids: readonly DuelTargetId[];
  /** Whether it also shows what the check of the Attributes says, which is no Balance target. */
  withAttributes?: boolean;
}) {
  const measured = useMemo(() => ids.map((id) => duelTarget(id, pairs, judged)), [ids, pairs, judged]);
  const checked = useMemo(() => (withAttributes ? attributesChecked(pairs) : []), [withAttributes, pairs]);
  return (
    <table className="values-table values-made-table crv-targets" data-testid="crv-targets">
      <thead>
        <tr>
          <th scope="col">
            <a href={BALANCE_TARGETS} target="_blank" rel="noreferrer">
              Balance target
            </a>
            : none of these
          </th>
          <th scope="col" className="value-made-name">
            Out of order
          </th>
          <th scope="col" className="value-made-name" title="So many of them chance does not explain">
            For sure
          </th>
          <th
            scope="col"
            className="value-made-name"
            title="So many of all would be out of order if chance had helped each of them as much as it can"
          >
            At most
          </th>
          <th scope="col" />
        </tr>
      </thead>
      <tbody>
        {measured.map((each) => {
          const { id, kind, what, judged: count, fails, sure, may } = each;
          const { text, tone, help } = verdictOf(each);
          return (
            <tr key={id} data-testid={`crv-target-${id}`}>
              <th scope="row">{what}</th>
              <td className="value-made">
                {count === 0
                  ? '–'
                  : `${fails} of ${several(count, kind === 'combatants' ? 'group' : 'pair')}`}
              </td>
              <td className="value-made">{count === 0 ? '–' : sure}</td>
              <td className="value-made">{count === 0 ? '–' : may}</td>
              <td className={tone} title={help}>
                {text}
              </td>
            </tr>
          );
        })}
        {checked.length === 0 ? null : (
          <tr data-testid="crv-target-attributes">
            <th scope="row">Attributes: two levels more help in no Rating duel</th>
            <td className="value-made">
              {helpNowhere(checked).length} of {checked.length}
            </td>
            <td className="secondary" colSpan={3}>
              {attributesText(checked)}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

export const ALL_TARGETS = Object.keys(DUEL_TARGETS) as DuelTargetId[];

/** What is out of order, the surest first. */
export function OutOfOrderList({
  pairs,
  judged,
  onShow,
}: {
  pairs: readonly RatingPair[];
  judged: JudgedBy;
  onShow: (shown: ReturnType<typeof shownOf>) => void;
}) {
  const all = useMemo(() => outOfOrder(pairs, judged), [pairs, judged]);
  const parts = [
    {
      name: 'Chance does not explain it',
      own: all.filter(({ beyondChance }) => beyondChance >= 1),
    },
    { name: 'Perhaps only by chance', own: all.filter(({ beyondChance }) => beyondChance < 1) },
  ];
  return (
    <section className="pane crv-order" aria-label="What is out of order" data-testid="crv-order">
      <h2>What is out of order</h2>
      {all.length === 0 ? <p className="muted">Nothing is.</p> : null}
      {parts.map(({ name, own }) =>
        own.length === 0 ? null : (
          <div key={name}>
            <h3>{name}</h3>
            <ul>
              {own.map((each) => {
                const text = outOfOrderText(each, judged.gdrs);
                return (
                  <li key={text}>
                    <button
                      type="button"
                      className="crv-order-line"
                      data-sound="select"
                      onClick={() => {
                        onShow(shownOf(each));
                      }}
                    >
                      <span className="muted">{JUDGED_NAMES[each.kind]}</span>
                      <span>{text}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ),
      )}
    </section>
  );
}
