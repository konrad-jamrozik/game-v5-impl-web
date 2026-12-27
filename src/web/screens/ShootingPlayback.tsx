/**
 * SSIM, Firing cone and Hit chance, Volley playback: its controls in the Shot tab: "Play Volley", which reads "Pause" while
 * it plays, the Speed select, and the Time bar of the Volley's time in parts for its Raise, its Aim, its Fires, and its
 * Recover, each with its length in Time Units, and a mark at the time shown, which a drag along the bar moves.
 */
import { useRef } from 'react';
import { PLAYBACK_SPEEDS, type PlaybackSpeed } from '../shooting/options.ts';
import {
  VOLLEY_PARTS,
  partLength,
  timeUnitsText,
  volleyPartName,
  type VolleyPlay,
} from '../shooting/playback.ts';
import { Button } from '../ui.tsx';

/** How many Ticks an arrow key moves the mark of the Time bar. */
const KEY_STEP = 1;

export function VolleyPlayback(props: {
  /** The Volley played, or null where the engine gives none, with its message. */
  play: VolleyPlay | null;
  failure: string | null;
  /** The time shown, in Ticks from the start of the Raise. */
  time: number;
  playing: boolean;
  speed: PlaybackSpeed;
  /** Why the Volley cannot be played now, or null. */
  busy: string | null;
  onPlay: () => void;
  onSpeed: (speed: PlaybackSpeed) => void;
  /** Shows the Volley at a time, paused. */
  onSeek: (time: number) => void;
}) {
  const { play, time } = props;
  const bar = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  /** The time under the pointer, by where it stands along the bar. */
  const timeAt = (clientX: number): number => {
    const element = bar.current;
    if (element === null || play === null) {
      return 0;
    }
    const box = element.getBoundingClientRect();
    const share = box.width <= 0 ? 0 : (clientX - box.left) / box.width;
    return Math.min(play.end, Math.max(0, share * play.end));
  };
  const end = play?.end ?? 0;
  return (
    <div className="ssim-part ssim-playback" data-testid="ssim-playback">
      <div className="ssim-playback-row">
        <Button
          testId="ssim-play-volley"
          sound="select"
          disabledReason={play === null ? (props.failure ?? 'There is no Volley to play') : props.busy}
          onClick={props.onPlay}
        >
          {props.playing ? 'Pause' : 'Play Volley'}
        </Button>
        <label className="ssim-field">
          <span className="label">Speed</span>
          <select
            data-testid="ssim-playback-speed"
            value={props.speed}
            onChange={(event) => {
              props.onSpeed(Number(event.target.value) as PlaybackSpeed);
              event.currentTarget.blur();
            }}
          >
            {PLAYBACK_SPEEDS.map((speed) => (
              <option key={speed} value={speed}>
                {`${speed}×`}
              </option>
            ))}
          </select>
        </label>
        <span className="ssim-playback-time">
          <span className="figure" data-testid="ssim-playback-time">
            {timeUnitsText(time)}
          </span>
          {` / ${timeUnitsText(end)} Time Units · Tick `}
          <span className="figure" data-testid="ssim-playback-tick">
            {Math.floor(time)}
          </span>
        </span>
      </div>
      {play === null ? null : (
        <>
          <div
            ref={bar}
            className="ssim-time-bar"
            role="slider"
            tabIndex={0}
            aria-label="Time of the Volley, in Ticks"
            aria-valuemin={0}
            aria-valuemax={end}
            aria-valuenow={Math.round(time)}
            data-testid="ssim-time-bar"
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              dragging.current = true;
              props.onSeek(timeAt(event.clientX));
            }}
            onPointerMove={(event) => {
              if (dragging.current) {
                props.onSeek(timeAt(event.clientX));
              }
            }}
            onPointerUp={(event) => {
              dragging.current = false;
              if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId);
              }
            }}
            onPointerCancel={() => {
              dragging.current = false;
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault();
                const step = event.key === 'ArrowLeft' ? -KEY_STEP : KEY_STEP;
                props.onSeek(Math.min(end, Math.max(0, Math.round(time) + step)));
              }
            }}
          >
            {VOLLEY_PARTS.map((part) => (
              <span
                key={part}
                className={`ssim-time-part ssim-time-${part}`}
                style={{ flexGrow: partLength(play, part) }}
              />
            ))}
            {play.fires.map((fire) => (
              <span
                key={fire.time}
                className="ssim-time-fire"
                style={{ left: `${end <= 0 ? 0 : (fire.time / end) * 100}%` }}
              />
            ))}
            <span
              className="ssim-time-mark"
              style={{ left: `${end <= 0 ? 0 : (Math.min(end, time) / end) * 100}%` }}
            />
          </div>
          <div className="ssim-time-legends">
            <div className="ssim-time-legend">
              {VOLLEY_PARTS.map((part) => (
                <span key={part} className="ssim-time-legend-item">
                  <span className={`ssim-time-swatch ssim-time-${part}`} aria-hidden="true" />
                  {volleyPartName(play, part)}{' '}
                  <span className="figure" data-testid={`ssim-time-${part}`}>
                    {timeUnitsText(partLength(play, part))}
                  </span>
                </span>
              ))}
            </div>
            {/* SSIM, Volley playback, Time bar: the Tick of each Fire, those made by the time shown in Accent text. */}
            <div className="ssim-time-legend" data-testid="ssim-fire-ticks">
              <span>{play.fires.length === 1 ? 'Fire in Tick' : 'Fires in Ticks'}</span>
              {play.fires.map((fire) => (
                <span
                  key={fire.time}
                  className={`figure${Math.floor(time) >= fire.time ? ' ssim-fire-made' : ''}`}
                >
                  {fire.time}
                </span>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
