/**
 * TSUITE, Fight: the whole of the fight that is watched, under the Map view: a slider over its time, its Combat rounds
 * and its Phases, and what each side did, the Agents' side above the slider and the Enemies' side below it, i.e. every
 * shot, everybody who fell, and every Nonsense, so that the moment to look at is found at a glance.
 */
import { memo, useState, type CSSProperties } from 'react';
import { SIDES, TICK, type FightRecord } from '../../engine/index.ts';
import { MAP_PALETTE } from '../combat-v2/palette.ts';
import { sliderFill } from '../slider.ts';
import {
  EVENT_SYMBOLS,
  fightName,
  heldText,
  numberedRounds,
  outcomeText,
  type FightCourse,
  type FightEvent,
} from '../tactics/suite-lines.ts';
import type { TestFight, TestResult } from '../tactics/test-fights.ts';
import { Button, letGo } from '../ui.tsx';

/** What stays the same while the replay goes on: the Combat rounds, the Phases, the shots, and what happened. */
const Marks = memo(function Marks(props: {
  course: FightCourse;
  shots: FightRecord['shots'];
  events: readonly FightEvent[];
  end: number;
  onEvent: (event: FightEvent) => void;
}) {
  const { rounds, phases } = props.course;
  const end = Math.max(props.end, TICK);
  const at = (time: number): string => `${(100 * time) / end}%`;
  const numbered = numberedRounds(props.course, end);
  return (
    <div className="fight-marks">
      {rounds.map((start, place) => (
        <span key={start} className="fight-round" style={{ left: at(start) }}>
          {numbered.has(start) ? place + 1 : ''}
        </span>
      ))}
      <svg
        className="fight-shots"
        viewBox={`0 0 ${end} 2`}
        preserveAspectRatio="none"
        aria-label="Shots"
        role="img"
      >
        {phases.map(({ side, from, to }) => (
          <rect
            key={from}
            x={from}
            y={SIDES.indexOf(side)}
            width={to - from}
            height={1}
            fill={MAP_PALETTE.areas[side]}
            opacity={0.1}
          />
        ))}
        {SIDES.map((side, lane) => (
          <path
            key={side}
            d={props.shots
              .flatMap((shot) => (shot.side === side ? [`M${shot.time} ${lane + 0.1}v0.8`] : []))
              .join('')}
            stroke={MAP_PALETTE.areas[side]}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      {props.events.map((event, place) =>
        // Of the stops with Nonsense a share is allowed, and they are many: only the Fight tab lists them.
        event.kind === 'stop' ? null : (
          <button
            key={place}
            type="button"
            className={`fight-event fight-event-${event.side}`}
            data-sound="select"
            data-kind={event.kind}
            aria-label={`Combat round ${event.round}: ${event.text}`}
            title={`Combat round ${event.round}: ${event.text}`}
            style={{ left: at(event.time), color: MAP_PALETTE.areas[event.side] }}
            onClick={(pressed) => {
              props.onEvent(event);
              letGo(pressed);
            }}
          >
            {EVENT_SYMBOLS[event.kind]}
          </button>
        ),
      )}
    </div>
  );
});

export function FightTimeline(props: {
  fight: TestFight;
  /** What came of the fight, its shots, and what happened in it; null and none while it is still played out. */
  result: TestResult | null;
  /** What is said in place of the result while there is none. */
  unwatchable: string | null;
  shots: FightRecord['shots'];
  events: readonly FightEvent[];
  course: FightCourse;
  /** The time that shows, and the time at which the fight was over. */
  time: number;
  end: number;
  onSeek: (time: number) => void;
  onEvent: (event: FightEvent) => void;
  /** The address at which the game shows this fight at the time that shows. */
  link: () => string;
}) {
  const { time, end, result } = props;
  const [copied, setCopied] = useState(false);
  return (
    <section className="fight-timeline" aria-label="Fight" data-testid="suite-timeline">
      <div className="fight-timeline-head">
        <strong data-testid="suite-watched">{fightName(props.fight)}</strong>
        <span className="secondary" data-testid="suite-watched-outcome">
          {result === null ? props.unwatchable : outcomeText(result)}
        </span>
        {result === null ? null : (
          <span
            className={result.held.includes(false) ? 'suite-failed' : 'suite-held'}
            data-testid="suite-watched-held"
          >
            {heldText(result)}
          </span>
        )}
        <Button
          testId="suite-copy-link"
          sound="select"
          tooltip="The address at which the game shows this fight at this moment"
          onClick={() => {
            void navigator.clipboard?.writeText(props.link()).then(() => {
              setCopied(true);
              setTimeout(() => {
                setCopied(false);
              }, 1500);
            });
          }}
        >
          {copied ? 'Copied' : 'Copy link'}
        </Button>
      </div>
      <div className="fight-track">
        <Marks
          course={props.course}
          shots={props.shots}
          events={props.events}
          end={end}
          onEvent={props.onEvent}
        />
        <span
          className="slider"
          style={{ '--fill': sliderFill(time, 0, Math.max(end, TICK)) } as CSSProperties}
        >
          <input
            type="range"
            aria-label="Time of the replay"
            data-testid="suite-slider"
            min={0}
            max={end}
            step={TICK}
            value={time}
            disabled={result === null}
            onChange={(event) => {
              props.onSeek(Number(event.currentTarget.value));
            }}
          />
        </span>
      </div>
    </section>
  );
}
