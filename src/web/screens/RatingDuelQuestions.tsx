/**
 * CRVIEW, Groups: what is asked of the fights: one of the usual questions, or whose wins are counted, by what the fights
 * are grouped, by what the lines of a chart are told apart, and what is left out. The charts and the table both follow it.
 */
import { useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { deepEqual, type GdrCatalog } from '../../engine/index.ts';
import { fightsIn, type SeenFight } from '../../simulators/rating-duels/counting.ts';
import { HEADINGS, groupsOf, winsOf, type Dimension } from '../../simulators/rating-duels/dimensions.ts';
import { several } from '../autopilot-runs/run-lines.ts';
import { groupDigits } from '../format.ts';
import {
  MOST_GROUPS,
  ONLY_PAIRS,
  linesOffered,
  notLeftOut,
  usualQuestions,
  type Asked,
  type AskedOf,
} from '../rating-duels/options.ts';
import { letGo } from '../ui.tsx';
import { useDropdown } from './use-dropdown.ts';

const NOTHING = '';

const DimensionOptions = ({
  dimensions,
  but = [],
}: {
  dimensions: readonly Dimension[];
  /** Those that are not offered, since they are chosen elsewhere. */
  but?: readonly string[];
}) =>
  (Object.keys(HEADINGS) as (keyof typeof HEADINGS)[]).map((heading) => {
    const own = dimensions.filter((each) => each.heading === heading && !but.includes(each.id));
    return own.length === 0 ? null : (
      <optgroup key={heading} label={HEADINGS[heading]}>
        {own.map(({ id, name, note }) => (
          <option key={id} value={id} title={note}>
            {name}
          </option>
        ))}
      </optgroup>
    );
  });

/** Something that is narrowed down, with the list of its values, which stays open so that several can be chosen. */
function Narrowed({
  dimension,
  values,
  fights,
  opensAtOnce,
  onValues,
}: {
  dimension: Dimension;
  values: readonly string[];
  /** Those that nothing else leaves out. */
  fights: readonly SeenFight[];
  /** Whether it was just added, so that nothing of it is chosen yet. */
  opensAtOnce: boolean;
  /** Hears the values that stay, or null once it is no longer narrowed down. */
  onValues: (values: readonly string[] | null) => void;
}) {
  const { open, root, list, placement, toggle } = useDropdown();
  const button = useRef<HTMLButtonElement>(null);
  const opens = useRef(opensAtOnce);
  useEffect(() => {
    if (opens.current && button.current !== null) {
      opens.current = false;
      toggle(button.current);
    }
  }, [toggle]);
  const counts = useMemo(
    () =>
      new Map(
        open ? groupsOf(fights, dimension).map(({ value, fights: own }) => [value.id, fightsIn(own)]) : [],
      ),
    [open, fights, dimension],
  );
  const { id, name, note } = dimension;
  const text = dimension.values
    .flatMap((value) => (values.includes(value.id) ? [value.name] : []))
    .join(', ');
  return (
    <span ref={root} className="crv-narrowed">
      <button
        ref={button}
        type="button"
        className="crv-narrowed-values"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={note}
        data-testid={`crv-only-${id}`}
        data-sound="select"
        onClick={({ currentTarget }) => {
          toggle(currentTarget);
        }}
      >
        {name}: {text === '' ? 'all' : text}
      </button>
      <button
        type="button"
        className="crv-narrowed-end"
        aria-label={`No longer narrow down by ${name}`}
        title={`No longer narrow down by ${name}`}
        data-testid={`crv-only-${id}-end`}
        data-sound="back"
        onClick={() => {
          onValues(null);
        }}
      >
        ✕
      </button>
      {open
        ? createPortal(
            <span
              ref={list}
              className="auto-filter-list"
              style={placement}
              role="dialog"
              aria-label={name}
              data-testid="crv-values"
            >
              <label className="auto-filter-all">
                <input
                  type="checkbox"
                  checked={values.length === 0}
                  onChange={() => {
                    onValues([]);
                  }}
                />
                All
              </label>
              {dimension.values
                .filter((value) => counts.has(value.id) || values.includes(value.id))
                .map((value) => (
                  <label key={value.id}>
                    <input
                      type="checkbox"
                      checked={values.includes(value.id)}
                      data-testid={`crv-value-${value.id}`}
                      onChange={({ target }) => {
                        onValues(
                          target.checked ? [...values, value.id] : values.filter((each) => each !== value.id),
                        );
                      }}
                    />
                    <span>{value.name}</span>
                    <span className="figure secondary">{groupDigits(counts.get(value.id) ?? 0)}</span>
                  </label>
                ))}
            </span>,
            document.body,
          )
        : null}
    </span>
  );
}

export function RatingDuelQuestions({
  asked,
  all,
  shown,
  gdrs,
  onAsked,
}: {
  asked: AskedOf;
  /** The fights of the kind, also those that are left out. */
  all: readonly SeenFight[];
  /** How many of them are not left out. */
  shown: number;
  gdrs: GdrCatalog;
  onAsked: (asked: Asked) => void;
}) {
  const { kind, dimensions, wins, groups, lines, only, pairs } = asked;
  const now = asked.asked;
  const most = useMemo(() => fightsIn(all), [all]);
  const set = (change: Partial<Asked>) => {
    onAsked({ ...now, ...change });
  };
  /** What is narrowed down was there when the screen was drawn before, unless it was just added. */
  const before = useRef(new Set(only.map(({ dimension }) => dimension.id)));
  useEffect(() => {
    before.current = new Set(only.map(({ dimension }) => dimension.id));
  }, [only]);
  const narrow = (id: string, values: readonly string[] | null) => {
    const { [id]: _, ...others } = now.only;
    set({ only: values === null ? others : { ...now.only, [id]: values } });
  };
  const groupIds = groups.map(({ id }) => id);
  return (
    <section className="crv-questions" aria-label="What is asked">
      <div className="crv-usual" data-testid="crv-usual">
        {usualQuestions(kind).map(({ lead, questions }) => (
          <span key={lead ?? ''} className="crv-usual-part">
            {lead === undefined ? null : <span className="secondary">{lead}</span>}
            {questions.map(({ name, label, asked: of }) => (
              <button
                key={name}
                type="button"
                className="crv-question"
                aria-label={name}
                aria-pressed={deepEqual(of, now)}
                data-sound="select"
                onClick={() => {
                  onAsked(of);
                }}
              >
                {label}
              </button>
            ))}
          </span>
        ))}
      </div>
      <div className="crv-asked">
        <label className="values-option">
          <span>Wins of</span>
          <select
            data-testid="crv-wins"
            value={wins.id}
            onChange={(event) => {
              set({ wins: event.target.value });
              letGo(event);
            }}
          >
            {winsOf(kind, gdrs).map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {[...groups, null].slice(0, MOST_GROUPS).map((group, step) => (
          <label key={step} className="values-option">
            <span>{step === 0 ? 'Grouped by' : 'then by'}</span>
            <select
              data-testid={`crv-group-${step + 1}`}
              value={group?.id ?? NOTHING}
              onChange={(event) => {
                const { value } = event.target;
                // Without one of the steps, those below it move up.
                set({
                  groups: [...groupIds.slice(0, step), value, ...groupIds.slice(step + 1)].filter(
                    (id) => id !== NOTHING,
                  ),
                });
                letGo(event);
              }}
            >
              <option value={NOTHING}>{step === 0 ? 'Rating pairs alone' : 'Nothing more'}</option>
              <DimensionOptions dimensions={dimensions} but={groupIds.filter((id) => id !== group?.id)} />
            </select>
          </label>
        ))}
        {kind === 'attributes' ? null : (
          <label className="values-option">
            <span>A line for each</span>
            <select
              data-testid="crv-lines"
              value={lines?.id ?? NOTHING}
              onChange={(event) => {
                set({ lines: event.target.value });
                letGo(event);
              }}
            >
              <option value={NOTHING}>One line for all</option>
              <DimensionOptions dimensions={linesOffered(dimensions)} />
            </select>
          </label>
        )}
        <label className="values-option">
          <span>Narrow down by</span>
          <select
            data-testid="crv-narrow"
            value={NOTHING}
            onChange={(event) => {
              narrow(event.target.value, []);
              letGo(event);
            }}
          >
            <option value={NOTHING}>…</option>
            <DimensionOptions dimensions={dimensions} but={only.map(({ dimension }) => dimension.id)} />
          </select>
        </label>
        {only.map(({ dimension, values }) => (
          <Narrowed
            key={dimension.id}
            dimension={dimension}
            values={values}
            fights={notLeftOut(all, asked, dimension.id)}
            opensAtOnce={values.length === 0 && !before.current.has(dimension.id)}
            onValues={(next) => {
              narrow(dimension.id, next);
            }}
          />
        ))}
        {pairs === null ? null : (
          <span className="crv-narrowed">
            <span className="crv-narrowed-values">
              {pairs.length === 1 ? 'One Rating pair' : several(pairs.length, 'Rating pair')}
            </span>
            <button
              type="button"
              className="crv-narrowed-end"
              aria-label="Show all Rating pairs"
              title="Show all Rating pairs"
              data-testid="crv-only-pairs-end"
              data-sound="back"
              onClick={() => {
                narrow(ONLY_PAIRS, null);
              }}
            >
              ✕
            </button>
          </span>
        )}
        <span className="secondary crv-shown" data-testid="crv-shown">
          {shown === most ? several(shown, 'fight') : `${groupDigits(shown)} of ${several(most, 'fight')}`}
        </span>
      </div>
    </section>
  );
}
