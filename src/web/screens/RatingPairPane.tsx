/**
 * CRVIEW, A Rating pair and its fights: the two side by side with everything in which they differ, who won how often in each
 * Rating duel, and every single fight as a small square in the colour of whoever won it, which is watched by a press.
 */
import { useMemo, useState, type MouseEvent } from 'react';
import type { JudgedBy } from '../../simulators/rating-duels/comparing.ts';
import {
  seenFrom,
  shareOf,
  type OneOfTwo,
  type SeenFight,
  type Share,
  type WhoseWins,
} from '../../simulators/rating-duels/counting.ts';
import { dimensionsOf, groupsOf } from '../../simulators/rating-duels/dimensions.ts';
import type { Both } from '../../simulators/rating-duels/fighting.ts';
import { nameOfPair, type PairFight, type RatingPair } from '../../simulators/rating-duels/rating-pairs.ts';
import { several } from '../autopilot-runs/run-lines.ts';
import {
  besideOf,
  bothText,
  callsOf,
  courseText,
  duelPage,
  headsOf,
  placeText,
  wonText,
} from '../rating-duels/lines.ts';
import { lineColor, wonStyle } from './RatingDuelPlots.tsx';

/** VIS, Colours, Shares of wins: the one whose wins are counted has the first of these colours, and the other the second. */
const colorOf = (isTheOne: boolean): string => lineColor(isTheOne ? 0 : 1);

/** The one whose wins are counted stands at the left. */
const inOrder = <T,>([first, second]: Both<T>, one: OneOfTwo): Both<T> =>
  one === 0 ? [first, second] : [second, first];

const Key = ({ isTheOne }: { isTheOne: boolean }) => (
  <span className="chart-key crv-key" style={{ background: colorOf(isTheOne) }} />
);

/** The more fights there are, the smaller is the square of each, so that those of a Rating duel stay together. */
const squareSize = (fights: number): number => (fights <= 24 ? 14 : fights <= 120 ? 10 : 7);

/** All fights of a Rating duel. Only the whole of them listens, since there can be thousands. */
function Squares({
  fights,
  one,
  watched,
  onPointed,
  onWatch,
}: {
  fights: readonly SeenFight[];
  one: OneOfTwo;
  /** The number of the fight that is being fought again. */
  watched: number | null;
  onPointed: (fight: PairFight | null) => void;
  onWatch: (fight: PairFight) => void;
}) {
  const fightAt = ({ target }: MouseEvent): PairFight | null => {
    const n = target instanceof HTMLElement ? Number(target.dataset['fight'] ?? 0) : 0;
    return fights.find(({ fight }) => fight.n === n)?.fight ?? null;
  };
  const size = squareSize(fights.length);
  return (
    <div
      className="crv-squares"
      style={{ gridTemplateColumns: `repeat(auto-fill, ${size}px)`, gridAutoRows: size }}
      onPointerOver={(event) => {
        onPointed(fightAt(event));
      }}
      onPointerLeave={() => {
        onPointed(null);
      }}
      onClick={(event) => {
        const fight = fightAt(event);
        if (fight !== null) {
          onWatch(fight);
        }
      }}
    >
      {fights.map(({ fight: { n, ended } }) => (
        <i
          key={n}
          data-fight={n}
          data-testid={`crv-fight-${n}`}
          className={n === watched ? 'crv-square crv-square-watched' : 'crv-square'}
          style={{
            background: ended.won === 0.5 ? 'var(--border)' : colorOf((ended.won === 1) === (one === 0)),
          }}
        />
      ))}
    </div>
  );
}

/** What both have, each of the two in a column, with how much more one of them has. */
function Beside({ rows, heads }: { rows: ReturnType<typeof besideOf>; heads: Both<string> }) {
  return (
    <table className="crv-beside" data-testid="crv-beside">
      <thead>
        <tr>
          <th />
          {heads.map((head, at) => (
            <th key={head} scope="col">
              <Key isTheOne={at === 0} />
              {head}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(({ key, name, help, texts, more, by }) => (
          <tr key={key}>
            <th scope="row" title={help}>
              {name}
            </th>
            {texts.map((text, at) => (
              <td key={at} className={more === at ? 'crv-more' : undefined}>
                {text}
                {more === at && by !== '' ? <small>{by}</small> : null}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function RatingPairPane({
  run,
  pair,
  judged,
  whose,
  watched,
  onWatch,
}: {
  /** The identifier of the run. */
  run: string;
  /** The Rating pair with those of its fights that count. */
  pair: RatingPair;
  judged: JudgedBy;
  /** Whose wins are counted elsewhere on the screen: this one stands at the left. */
  whose: WhoseWins | 'each';
  watched: number | null;
  onWatch: (fight: PairFight) => void;
}) {
  const { gdrs } = judged;
  const [pointed, setPointed] = useState<PairFight | null>(null);
  const [meeting] = pair.meetings;
  const ratings = useMemo(
    (): Both => (meeting === undefined ? [1, 1] : judged.ratingsOf(meeting)),
    [meeting, judged],
  );
  const one: OneOfTwo = whose === 'each' || meeting === undefined ? 0 : (whose(meeting, ratings) ?? 0);
  const fights = useMemo(() => seenFrom([pair], judged.ratingsOf, () => one), [pair, judged, one]);
  const byDuel = useMemo(() => {
    const duel = dimensionsOf('attributes', gdrs).find(({ id }) => id === 'duel');
    return duel === undefined ? [] : groupsOf(fights, duel);
  }, [fights, gdrs]);
  const share = shareOf(fights);
  const calls = callsOf(pair, ratings, gdrs);
  const both = bothText(pair, gdrs);
  const rows = besideOf(pair, ratings, gdrs).map((row): ReturnType<typeof besideOf>[number] => ({
    ...row,
    texts: inOrder(row.texts, one),
    more: row.more === null ? null : row.more === one ? 0 : 1,
  }));
  const shown = pointed !== null && pair.fights.includes(pointed) ? pointed : null;
  const wins = (of: Share): string => `${wonText(of)} of ${several(of.fought, 'fight')}`;
  return (
    <section className="pane crv-pair" aria-label="Rating pair" data-testid="crv-pair">
      <header className="auto-run-head">
        <h2>Rating pair</h2>
        <span className="crv-name" data-testid="crv-pair-name">
          {nameOfPair(run, pair.n)}
        </span>
      </header>
      <Beside rows={rows} heads={inOrder(headsOf(pair, ratings, gdrs), one)} />
      {both === '' ? null : <p className="secondary">Both: {both}</p>}
      {share === null ? (
        <p className="tone-warning">None of its fights counts any more.</p>
      ) : (
        <>
          <p data-testid="crv-pair-wins">
            <Key isTheOne /> wins <strong style={wonStyle(share.won)}>{wins(share)}</strong>
          </p>
          <div className="crv-pair-duels">
            {byDuel.map(({ value: { id, name }, fights: own }) => {
              const here = shareOf(own);
              return here === null ? null : (
                <div key={id} className="crv-pair-duel" data-testid={`crv-duel-${id}`}>
                  <a
                    href={duelPage(id)}
                    target="_blank"
                    rel="noreferrer"
                    title="Its map, and what each of the two does"
                  >
                    {name}
                  </a>
                  <span className="figure" style={wonStyle(here.won)}>
                    {wonText(here)}
                  </span>
                  <Squares
                    fights={own}
                    one={one}
                    watched={watched}
                    onPointed={setPointed}
                    onWatch={onWatch}
                  />
                </div>
              );
            })}
          </div>
          <p className="crv-course secondary" data-testid="crv-course">
            {watched !== null
              ? 'The fight is fought again.'
              : shown === null
                ? null
                : `${nameOfPair(run, pair.n, shown.n)} · ${placeText(shown)}. ${courseText(shown, calls)}.`}
          </p>
        </>
      )}
    </section>
  );
}
