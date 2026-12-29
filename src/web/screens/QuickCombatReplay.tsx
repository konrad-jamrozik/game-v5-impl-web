/**
 * CRPLAY: the Quick combat replay. It plays one Quick combat back from its report on the Battlefield, a canvas drawn
 * with the Canvas 2D API, with the attack being played, the transport buttons, the Options, and the Attack list beside
 * it.
 */
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react';
import type { QuickCombatReport } from '../../engine/index.ts';
import { levelText } from '../attributes.ts';
import { readPalette, type FigurePalette } from '../figure-body.ts';
import { groupDigits, wholeText } from '../format.ts';
import {
  attackFateText,
  attackOddsText,
  attackResultText,
  attackRow,
  outcomeOf,
} from '../quick-combat/attack-list.ts';
import { CopySetupSeedButton } from '../quick-combat/copy-setup-seed.tsx';
import { drawReplay, figureAt, type DrawInput } from '../quick-combat/replay-draw.ts';
import { replayAttackerMark, replayOptionsShown } from '../quick-combat/replay-options.ts';
import { attackLead, heardBetween } from '../quick-combat/replay-shots.ts';
import {
  BATTLEFIELD_COLUMNS,
  BATTLEFIELD_ROWS,
  DELAYS_MS,
  PACES,
  SPEEDS_MS,
  advance,
  distanceShown,
  jumpTo,
  newPlayback,
  paceSettings,
  phaseEnd,
  playAttack,
  playTo,
  ratingsAt,
  ratingsRatioText,
  roundEnd,
  roundShown,
  settledIndex,
  shownRange,
  ratingShareText,
  type Pace,
  type Playback,
  type PlaybackSettings,
  type Replay,
} from '../quick-combat/replay.ts';
import { shownReplay } from '../quick-combat/shown-replay.ts';
import { sliderFill } from '../slider.ts';
import { playReplaySound, playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { Button, CloseControl, typingIn } from '../ui.tsx';

/**
 * CRPLAY, Rewind, Repeat, and Options buttons: the steps Repeat plays again: the four step buttons, and an attack
 * picked with the slider, a row of the Attack list, or Back one; and, after a pace button, the last step it started.
 */
type StepKind = 'attack' | 'phase' | 'round' | 'combat' | 'pick' | 'pace';

/** CRPLAY, Repeat: a step the Player took: the attacks it played, and the Quick combat it was taken in. */
interface TakenStep {
  kind: StepKind;
  from: number;
  to: number;
  combatKey: string | number | undefined;
  /** The pace whose last step this is, which Repeat plays it at in place of the Options. */
  pace?: Pace;
}

/** CRPLAY, Options, Attacker mark: how far into each attack of a replay its first shot shows, worked out once. */
const LEADS = new WeakMap<Replay, readonly number[]>();
function leadsOf(replay: Replay): readonly number[] {
  let leads = LEADS.get(replay);
  if (leads === undefined) {
    leads = replay.attacks.map(attackLead);
    LEADS.set(replay, leads);
  }
  return leads;
}

const STEP_NAMES: Record<Exclude<StepKind, 'pace'>, string> = {
  attack: 'One attack',
  phase: 'Phase',
  round: 'Combat round',
  combat: 'Combat',
  pick: 'Picked attack',
};

/** CRPLAY, Repeat: the name its tooltip gives the last step, e.g. "Phase" or, after a pace, "Medium". */
const stepName = (step: TakenStep) =>
  step.kind === 'pace' ? (step.pace?.name ?? '') : STEP_NAMES[step.kind];

/** CRPLAY, Options: a Speed or a Delay as the Player reads it, e.g. "1.5 s". */
const seconds = (ms: number) => `${ms / 1000} s`;

/** The longest one drawing step may take, so that a tab that slept does not skip a whole Quick combat. */
const MAX_STEP_MS = 100;

/** CRPLAY, Options: the Quick combat replay opens with the values of the Medium pace. */
const OPENING_PACE = PACES.find((pace) => pace.id === 'medium') ?? PACES[0];

/** CRPLAY, Transport buttons: right-pointing arrows, like the keys of a tape player. */
function Arrows({ count }: { count: number }) {
  const width = 6 + count * 7;
  return (
    <svg width={width} height="12" viewBox={`0 0 ${width} 12`} aria-hidden="true">
      {Array.from({ length: count }, (_, k) => (
        <path key={k} d={`M${k * 7} 0 L${k * 7 + 9} 6 L${k * 7} 12 Z`} fill="currentColor" />
      ))}
    </svg>
  );
}

/** CRPLAY, Transport buttons: two upright bars. */
function PauseSymbol() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <rect x="1" y="0" width="3.5" height="12" fill="currentColor" />
      <rect x="7.5" y="0" width="3.5" height="12" fill="currentColor" />
    </svg>
  );
}

/** CRPLAY, Rewind: the rewind symbol of a tape player, a bar before two left-pointing arrows. */
function RewindSymbol() {
  return (
    <svg width="18" height="12" viewBox="0 0 18 12" aria-hidden="true">
      <rect x="0" y="0" width="2.5" height="12" fill="currentColor" />
      <path d="M11 0 L2.5 6 L11 12 Z M18 0 L9.5 6 L18 12 Z" fill="currentColor" />
    </svg>
  );
}

/** CRPLAY, Back one: a left-pointing arrow before the digit 1, the mirror of the button for one attack. */
function BackOneSymbol() {
  return (
    <span className="replay-back-one">
      <svg width="8" height="12" viewBox="0 0 8 12" aria-hidden="true">
        <path d="M8 0 L0 6 L8 12 Z" fill="currentColor" />
      </svg>
      <span className="replay-digit">1</span>
    </span>
  );
}

/** CRPLAY, Attack being played: the Agents' share of the two Combat ratings in Positive, the rest in Danger. */
function RatingsPie({ share }: { share: number }) {
  const angle = share * 2 * Math.PI;
  const x = 50 + 50 * Math.sin(angle);
  const y = 50 - 50 * Math.cos(angle);
  return (
    <svg
      className="replay-pie"
      viewBox="0 0 100 100"
      role="img"
      aria-label={`Agents' share of the Combat ratings: ${Math.round(share * 100)}%`}
    >
      <circle cx="50" cy="50" r="50" className={share >= 1 ? 'pie-agents' : 'pie-enemies'} />
      {share <= 0 || share >= 1 ? null : (
        <path
          className="pie-agents"
          d={`M50 50 L50 0 A50 50 0 ${share > 0.5 ? 1 : 0} 1 ${x.toFixed(3)} ${y.toFixed(3)} Z`}
        />
      )}
    </svg>
  );
}

/** CRPLAY: a button that shows a symbol and no label; its name is its tooltip and its accessible name. */
function SymbolButton(props: {
  name: string;
  testId: string;
  disabledReason?: string | null;
  pressed?: boolean;
  shortcut?: string;
  /** A note the tooltip gives after the name, e.g. what the button does with Ctrl held. */
  hint?: string;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  children: ReactNode;
}) {
  const disabled = props.disabledReason !== undefined && props.disabledReason !== null;
  const named = props.hint === undefined ? props.name : `${props.name} · ${props.hint}`;
  const title = props.shortcut === undefined ? named : `${named} · Shortcut: ${props.shortcut}`;
  return (
    <button
      type="button"
      className={`btn btn-plain replay-symbol${props.pressed === true ? ' pressed' : ''}`}
      aria-label={props.name}
      aria-pressed={props.pressed}
      title={
        disabled
          ? `${props.name}: ${props.disabledReason ?? ''}${props.shortcut === undefined ? '' : ` · Shortcut: ${props.shortcut}`}`
          : title
      }
      disabled={disabled}
      data-testid={props.testId}
      data-sound="select"
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

/** CRPLAY, Figures, Name: the words a figure's tooltip ends with: what has happened to them, and how they stand. */
function stateWords(replay: Replay, round: number, settled: number, index: number): readonly string[] {
  const state = replay.frames[settled]?.[index];
  const now = replay.rounds[round - 1];
  if (state === undefined) {
    return [];
  }
  if (state.condition !== 'ableToFight') {
    return [state.condition === 'dead' ? 'dead' : state.unconscious ? 'Unconscious' : 'Incapacitated'];
  }
  return [
    ...(state.ducking ? ['Ducking'] : []),
    ...(state.unnerved ? ['Unnerved'] : []),
    ...(now?.covered[index] === true ? ['in cover'] : []),
    ...(now?.placeless[index] === true ? ['no place to attack from'] : []),
  ];
}

/** CRPLAY, Figures, Name: what the tooltip of a figure tells, one line each. */
function figureLines(replay: Replay, round: number, settled: number, index: number): readonly string[] {
  const figure = replay.figures[index];
  const state = replay.frames[settled]?.[index];
  if (figure === undefined || state === undefined) {
    return [];
  }
  const words = stateWords(replay, round, settled, index);
  return [
    `level ${levelText(figure.averageLevel)} · ${figure.weapon} · ${figure.armor}`,
    `Health ${wholeText(state.healthHundredths)}/${wholeText(figure.mostHealthHundredths)} · armor ${groupDigits(state.armorPoints)}/${groupDigits(figure.startArmor)}`,
    `exhaustion ${wholeText(state.exhaustionHundredths)} · CR ${ratingShareText(state.rating, figure.startRating)}`,
    ...(words.length === 0 ? [] : [words.join(' · ')]),
  ];
}

function QuickCombatReplay(props: {
  report: QuickCombatReport;
  replay: Replay;
  /** The largest armor of any Armor of the Game build, which gets the thickest rim. */
  armorScale: number;
  /** A value that changes when another Quick combat is shown, which returns the playback to Combat start. */
  combatKey?: string | number;
}) {
  const { report, replay } = props;
  const { outcome } = report.result;
  const total = replay.attacks.length;
  const [speedMs, setSpeedMs] = useState<number>(OPENING_PACE?.speedMs ?? 1000);
  const [delayMs, setDelayMs] = useState<number>(OPENING_PACE?.delayMs ?? 1000);
  const [overlap, setOverlap] = useState(OPENING_PACE?.overlap ?? false);
  const [instant, setInstant] = useState(OPENING_PACE?.instant ?? false);
  const [aimLines, setAimLines] = useState(OPENING_PACE?.aimLines ?? true);
  // CRPLAY, Options: hidden when a Session starts, and as the Player last left them for the rest of it.
  const optionsShown = replayOptionsShown.use();
  const [takenStep, setTakenStep] = useState<TakenStep | null>(null);
  const [size, setSize] = useState(0);
  const [hovered, setHovered] = useState<{ index: number; x: number; y: number } | null>(null);
  const [, setVersion] = useState(0);

  const playbackRef = useRef<Playback | null>(null);
  playbackRef.current ??= newPlayback();
  const playback = playbackRef.current;
  const shownCombatKey = useRef(props.combatKey);
  if (shownCombatKey.current !== props.combatKey) {
    shownCombatKey.current = props.combatKey;
    jumpTo(playback, replay, 0);
  }
  // CRPLAY, Transport buttons: the pace being played, or null while the Options govern the playing. A pace never
  // reads or changes the Options.
  const [activePace, setActivePace] = useState<Pace | null>(null);
  const options: PlaybackSettings = { speedMs, delayMs, overlap, instant };
  const settings: PlaybackSettings = activePace === null ? options : paceSettings(activePace);
  const shownAimLines = activePace === null ? aimLines : activePace.aimLines;
  // What the drawing loop reads: it outlives the render that started it, so it reads the newest values from here.
  // CRPLAY, Options, Attacker mark: kept in Global configuration, and read by the pace buttons too.
  const attackerMark = replayAttackerMark.use();
  const live = useRef({
    replay,
    settings,
    size,
    aimLines: shownAimLines,
    attackerMark,
    armorScale: props.armorScale,
  });
  live.current = {
    replay,
    settings,
    size,
    aimLines: shownAimLines,
    attackerMark,
    armorScale: props.armorScale,
  };
  /** CRPLAY, Options: every button but a pace plays with the Options; the drawing loop reads them from here at once. */
  const withOptions = () => {
    setActivePace(null);
    live.current = { ...live.current, settings: options, aimLines };
  };
  /** CRPLAY, Transport buttons: plays with the values of a pace; the drawing loop reads them from here at once. */
  const withPace = (pace: Pace) => {
    setActivePace(pace);
    live.current = { ...live.current, settings: paceSettings(pace), aimLines: pace.aimLines };
  };

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const paletteRef = useRef<FigurePalette | null>(null);
  // What the Battlefield was last drawn from, by which the pointer finds the figure under it.
  const drawn = useRef<DrawInput | null>(null);
  const frame = useRef(0);
  const lastTime = useRef(0);
  const shownKey = useRef('');

  /** Draws the Battlefield, and renders the panel again when what it names has changed. */
  const paint = () => {
    const canvas = canvasRef.current;
    const now = live.current;
    if (canvas !== null && now.size > 0) {
      const ratio = window.devicePixelRatio || 1;
      const pixels = Math.round(now.size * ratio);
      if (canvas.width !== pixels) {
        canvas.width = pixels;
        canvas.height = Math.round((now.size * BATTLEFIELD_ROWS * ratio) / BATTLEFIELD_COLUMNS);
      }
      const ctx = canvas.getContext('2d');
      paletteRef.current ??= readPalette(canvas);
      if (ctx !== null) {
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        drawn.current = {
          replay: now.replay,
          playback,
          size: now.size,
          palette: paletteRef.current,
          instant: now.settings.instant,
          aimLines: now.aimLines,
          attackerMark: now.attackerMark,
          armorScale: now.armorScale,
          reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        };
        drawReplay(ctx, drawn.current);
      }
    }
    const [from, to] = shownRange(playback, now.replay, now.settings.instant);
    const key = `${from}|${to}|${playback.index}|${playback.playing}|${playback.target}|${settledIndex(playback)}|${playback.active.length > 0}`;
    if (key !== shownKey.current) {
      shownKey.current = key;
      setVersion((version) => version + 1);
    }
  };

  const loop = (time: number) => {
    // SOUNDS, Quick combat replay Sounds: each moment of an attack is heard as the playing passes it.
    const before = playback.active.map((step) => ({ step, from: step.t }));
    advance(
      playback,
      live.current.replay,
      Math.min(MAX_STEP_MS, time - lastTime.current),
      live.current.settings,
      live.current.attackerMark ? null : leadsOf(live.current.replay),
    );
    for (const heard of heardBetween(
      live.current.replay,
      before.map(({ step, from }) => ({ a: step.a, b: step.b, from, to: step.t })),
    )) {
      playReplaySound(heard.sound, heard.attack);
    }
    lastTime.current = time;
    paint();
    frame.current = playback.playing ? requestAnimationFrame(loop) : 0;
  };
  /** Starts the drawing loop when the playback plays and no loop runs yet, and draws at once either way. */
  const refresh = () => {
    if (playback.playing && frame.current === 0) {
      lastTime.current = performance.now();
      frame.current = requestAnimationFrame(loop);
    }
    paint();
  };

  useEffect(() => {
    const wrap = wrapRef.current;
    if (wrap === null) {
      return undefined;
    }
    const observer = new ResizeObserver(() => {
      setSize(Math.floor(wrap.clientWidth));
    });
    observer.observe(wrap);
    setSize(Math.floor(wrap.clientWidth));
    // The names on the Battlefield are drawn in the figure font, which may arrive after the first drawing.
    void document.fonts.ready.then(() => {
      setVersion((version) => version + 1);
    });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, []);
  // Every render draws: the size, a setting, or the Quick combat shown may have changed.
  useEffect(paint);

  const [from, to] = shownRange(playback, replay, settings.instant);
  const settled = settledIndex(playback);
  const resting = playback.active.length === 0;
  const ended = playback.index >= total && resting;
  const atStart = playback.index === 0 && resting;
  const nameOf = (index: number) => replay.figures[index]?.name ?? '';

  // CRPLAY, Slider and Attack list: the Attack list follows the attack being played.
  useEffect(() => {
    const list = listRef.current;
    const row = list?.children[to - 1];
    if (list === null || list === undefined) {
      return;
    }
    list.scrollTop = row instanceof HTMLElement ? row.offsetTop - list.clientHeight / 2 + 12 : 0;
  }, [to]);
  const rows = useMemo(() => replay.attacks.map((_, index) => attackRow(replay, index)), [replay]);

  const finished = 'Every attack has been played.';
  const step = (kind: StepKind) => {
    // CRPLAY, Slider and Attack list: a step goes on from the attack the slider or the Attack list picked, also when it
    // is taken before the picked attack has started to play.
    // CRPLAY, Options, Steps: the Combat button plays the whole Combat, from Combat start wherever the replay stands.
    const start = kind === 'combat' ? 0 : playback.picked ? playback.target : playback.index;
    const target =
      kind === 'attack'
        ? start + 1
        : kind === 'phase'
          ? phaseEnd(replay, start)
          : kind === 'round'
            ? roundEnd(replay, start)
            : total;
    withOptions();
    if (kind === 'combat') {
      jumpTo(playback, replay, 0);
    }
    setTakenStep({
      kind,
      from: start,
      to: Math.min(total, target),
      combatKey: props.combatKey,
    });
    playTo(playback, replay, target, true);
    refresh();
  };
  // CRPLAY, Repeat: the last step taken in the Quick combat shown, which Repeat plays again from where it began. After
  // a pace button, it is the last step that pace started, i.e. one attack or, with Instant on, a Phase.
  const taken = takenStep !== null && takenStep.combatKey === props.combatKey ? takenStep : null;
  const lastStep: TakenStep | null =
    taken?.kind !== 'pace'
      ? taken
      : playback.last === null
        ? null
        : { ...taken, from: playback.last[0], to: playback.last[1] };
  const repeat = () => {
    if (lastStep !== null) {
      if (lastStep.pace === undefined) {
        withOptions();
      } else {
        withPace(lastStep.pace);
      }
      if (lastStep.kind === 'pick') {
        // A picked attack plays again as it was picked, with its aim line.
        playAttack(playback, replay, lastStep.to);
      } else {
        jumpTo(playback, replay, lastStep.from);
        playTo(playback, replay, lastStep.to, true);
      }
      refresh();
    }
  };
  // The R key presses Repeat, and while the Quick combat replay is shown no other listener hears the key, e.g. not the
  // Redo button of the Campaign screen.
  const onRepeatKey = useRef<() => void>(() => undefined);
  onRepeatKey.current = () => {
    if (lastStep !== null) {
      playSound(SOUND.select);
      repeat();
    }
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.key.toLowerCase() !== 'r' ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        typingIn(event.target)
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      onRepeatKey.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);

  /**
   * CRPLAY, Transport buttons: a pace button plays to the end of the Quick combat with the values of its pace, from
   * Combat start when the replay is at the end of it, and leaves the Options as they are.
   */
  const playAt = (next: Pace) => {
    withPace(next);
    // CRPLAY, Repeat: the last step a pace started is the step Repeat plays again, at that pace.
    setTakenStep({ kind: 'pace', from: 0, to: 0, combatKey: props.combatKey, pace: next });
    if (ended) {
      jumpTo(playback, replay, 0);
    }
    playTo(playback, replay, total, false);
    refresh();
  };
  /** CRPLAY, Transport buttons: a pace button pressed with Ctrl held only sets the Options to the values of its pace. */
  const setOptionsTo = (next: Pace) => {
    setSpeedMs(next.speedMs);
    if (next.delayMs !== null) {
      setDelayMs(next.delayMs);
    }
    setOverlap(next.overlap);
    setInstant(next.instant);
    setAimLines(next.aimLines);
  };
  /** CRPLAY, Slider and Attack list, and Back one: plays one picked attack with the Options. */
  const pick = (attack: number) => {
    withOptions();
    // CRPLAY, Repeat: a picked attack is a step Repeat plays again; Combat start is none.
    const picked = Math.min(total, attack);
    if (picked > 0) {
      setTakenStep({ kind: 'pick', from: picked - 1, to: picked, combatKey: props.combatKey });
    }
    playAttack(playback, replay, attack);
    refresh();
  };
  // CRPLAY, Slider and Attack list: the attack picked, also in the moment before its step starts, so that the slider
  // does not jump back while it is dragged.
  const sliderAt = playback.picked ? playback.target : playback.index;

  const shownAttack = to > from ? replay.attacks[to - 1] : undefined;
  const isAgents = shownAttack?.side === 'agents';
  const several = outcomeOf(replay, from, to);
  const ratings = ratingsAt(replay, settled);
  const share =
    ratings.agents + ratings.enemies === 0 ? 0.5 : ratings.agents / (ratings.agents + ratings.enemies);
  const cell = size / BATTLEFIELD_COLUMNS;
  const height = cell * BATTLEFIELD_ROWS;
  const round = roundShown(replay, playback);
  const hoveredFigure = hovered === null ? undefined : replay.figures[hovered.index];
  const shownRow = shownAttack === undefined ? undefined : rows[to - 1];
  const fate = shownAttack === undefined ? null : attackFateText(replay, to - 1);

  const select = (
    id: string,
    label: string,
    value: number,
    values: readonly number[],
    onPick: (ms: number) => void,
    disabled = false,
  ) => (
    <label className="replay-option">
      <span className="label">{label}</span>
      <select
        id={id}
        data-testid={id}
        value={value}
        disabled={disabled}
        onChange={(event) => {
          playSound(SOUND.select);
          onPick(Number(event.currentTarget.value));
        }}
      >
        {values.map((ms) => (
          <option key={ms} value={ms}>
            {seconds(ms)}
          </option>
        ))}
      </select>
    </label>
  );
  const check = (testId: string, label: string, on: boolean, onToggle: () => void) => (
    <label className="check-label">
      <input
        type="checkbox"
        data-testid={testId}
        checked={on}
        onChange={() => {
          playSound(SOUND.select);
          onToggle();
        }}
      />
      {label}
    </label>
  );

  return (
    <div className="replay" data-testid="combat-replay">
      <section className="pane replay-field">
        <div className="replay-canvas" ref={wrapRef}>
          <canvas
            ref={canvasRef}
            data-testid="replay-battlefield"
            aria-label="Battlefield: the Agents on the left and the Enemies on the right"
            style={{ width: size, height }}
            onMouseMove={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              const x = event.clientX - box.left;
              const y = event.clientY - box.top;
              const index = drawn.current === null ? null : figureAt(drawn.current, x, y);
              setHovered(index === null ? null : { index, x, y });
            }}
            onMouseLeave={() => {
              setHovered(null);
            }}
          />
          {hovered === null || hoveredFigure === undefined ? null : (
            <div
              className="replay-tip small"
              data-testid="replay-tip"
              style={
                hovered.x > size / 2
                  ? { right: size - hovered.x + 14, top: hovered.y + 14 }
                  : { left: hovered.x + 14, top: hovered.y + 14 }
              }
            >
              <div>{hoveredFigure.fullName}</div>
              {figureLines(replay, round, settled, hovered.index).map((line) => (
                <div key={line} className="figure secondary">
                  {line}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="pane replay-side">
        <div className="replay-head">
          {/* CRPLAY, Attack being played: the Combat ratings of the two sides as of the last Combat round completed, as a
            pie chart with their values and ratio under it, before the attack being played. */}
          <div className="replay-ratings" data-testid="replay-ratings">
            <RatingsPie share={share} />
            <div className="figure">
              <span className="tone-good">{groupDigits(ratings.agents)}</span> :{' '}
              <span className="tone-bad">{groupDigits(ratings.enemies)}</span>
            </div>
            <div className="figure">{ratingsRatioText(ratings)}</div>
          </div>
          {/* CRPLAY, Attack being played: the attack being played, and at the end the Combat outcome. */}
          <div className="replay-readout" data-testid="replay-readout">
            <span className="label">
              {ended ? (
                <>
                  Combat outcome:{' '}
                  <span className={outcome === 'Won' ? 'tone-good' : 'tone-bad'}>{outcome}</span> after{' '}
                  {roundsText(replay.rounds.length)}
                </>
              ) : shownAttack === undefined ? (
                `Combat start · ${groupDigits(Math.round(distanceShown(replay, playback)))} Tiles apart`
              ) : (
                `Combat round ${groupDigits(shownAttack.round)} · ${isAgents ? "Agents' phase" : "Enemies' phase"}`
              )}
            </span>
            {shownAttack === undefined || shownRow === undefined ? (
              <span className="muted">No attack yet</span>
            ) : to - from > 1 ? (
              <>
                <span>
                  <span className={isAgents ? 'tone-good' : 'tone-bad'}>
                    {isAgents ? 'Agents' : 'Enemies'}
                  </span>{' '}
                  attack together
                </span>
                <span className="figure secondary">
                  {groupDigits(to - from)} attacks: {groupDigits(several.hitting)} hit,{' '}
                  {groupDigits(to - from - several.hitting)} miss
                </span>
                <span className={`figure ${isAgents ? 'tone-good' : 'tone-bad'}`}>
                  {[
                    `${groupDigits(several.damage)} damage`,
                    ...(several.stun === 0 ? [] : [`stun ${groupDigits(several.stun)}`]),
                    ...(several.dead === 0 ? [] : [`${groupDigits(several.dead)} dead`]),
                    ...(several.incapacitated === 0
                      ? []
                      : [`${groupDigits(several.incapacitated)} Incapacitated`]),
                  ].join(' · ')}
                </span>
              </>
            ) : (
              <>
                <span>
                  <span className={isAgents ? 'tone-good' : 'tone-bad'}>{nameOf(shownAttack.by)}</span> →{' '}
                  <span className={isAgents ? 'tone-bad' : 'tone-good'}>{nameOf(shownAttack.target)}</span>
                </span>
                <span className="figure secondary">{attackOddsText(replay, to - 1)}</span>
                <span
                  className={`figure ${shownRow.tone === 'muted' ? 'muted' : `tone-${shownRow.tone}`}`}
                  data-testid="replay-result"
                >
                  {attackResultText(replay, to - 1)}
                  {fate === null ? null : (
                    <>
                      , <strong>{fate}</strong>
                    </>
                  )}
                </span>
              </>
            )}
          </div>
        </div>

        {/* CRPLAY, Transport buttons: symbols like the keys of a tape player, in one row. */}
        <div className="replay-transport">
          <SymbolButton
            name="Pause"
            testId="replay-pause"
            disabledReason={playback.playing ? null : 'Nothing is playing.'}
            onClick={() => {
              playback.playing = false;
              refresh();
            }}
          >
            <PauseSymbol />
          </SymbolButton>
          <SymbolButton
            name="Play the next attack"
            testId="replay-attack"
            disabledReason={playback.index >= total ? finished : null}
            onClick={() => {
              step('attack');
            }}
          >
            <span className="replay-digit">1</span>
          </SymbolButton>
          {PACES.map((pace) => (
            <SymbolButton
              key={pace.id}
              name={pace.name}
              testId={`replay-${pace.id}`}
              pressed={playback.playing && !playback.picked && activePace?.id === pace.id}
              disabledReason={total === 0 ? 'This Quick combat had no attack.' : null}
              hint="Ctrl+click sets the Options to this pace without playing"
              onClick={(event) => {
                // GUI, Glossary, Ctrl: on a Mac the Command key works in its place. With it held, a pace button only
                // sets the Options and leaves the playing as it is.
                if (event.ctrlKey || event.metaKey) {
                  setOptionsTo(pace);
                } else {
                  playAt(pace);
                }
              }}
            >
              <Arrows count={pace.arrows} />
            </SymbolButton>
          ))}
        </div>

        {/* CRPLAY, Rewind, Repeat, and Options buttons. */}
        <div className="replay-transport">
          <SymbolButton
            name="Rewind to Combat start"
            testId="replay-rewind"
            disabledReason={atStart ? 'This is Combat start.' : null}
            onClick={() => {
              withOptions();
              jumpTo(playback, replay, 0);
              refresh();
            }}
          >
            <RewindSymbol />
          </SymbolButton>
          <SymbolButton
            name="Back one attack"
            testId="replay-back-one"
            disabledReason={sliderAt === 0 ? 'This is Combat start.' : null}
            onClick={() => {
              // CRPLAY, Back one: as the slider does, it plays the previous attack again from right before it.
              pick(sliderAt - 1);
            }}
          >
            <BackOneSymbol />
          </SymbolButton>
          <SymbolButton
            name={
              lastStep === null
                ? 'Repeat'
                : `Repeat: ${stepName(lastStep)}, attacks ${groupDigits(lastStep.from + 1)} to ${groupDigits(lastStep.to)}`
            }
            testId="replay-repeat"
            shortcut="R"
            disabledReason={lastStep === null ? 'No step has been taken yet.' : null}
            onClick={repeat}
          >
            <span className="replay-repeat-symbol">↻</span>
          </SymbolButton>
          <button
            type="button"
            className="btn btn-plain replay-options-toggle"
            aria-expanded={optionsShown}
            data-testid="replay-options"
            data-sound="select"
            onClick={() => {
              replayOptionsShown.set(!optionsShown);
            }}
          >
            Options {optionsShown ? '▾' : '▸'}
          </button>
        </div>

        {/* CRPLAY, Options: named by one or two words each, in few rows. */}
        <div className="replay-settings" hidden={!optionsShown}>
          <div className="replay-settings-row">
            {select('replay-speed', 'Speed', speedMs, SPEEDS_MS, setSpeedMs)}
            {select('replay-delay', 'Delay', delayMs, DELAYS_MS, setDelayMs, !overlap)}
          </div>
          <div className="replay-settings-row">
            {check('replay-aim-lines', 'Aim lines', aimLines, () => {
              setAimLines(!aimLines);
            })}
            {check('replay-instant', 'Instant', instant, () => {
              setInstant(!instant);
            })}
            {check('replay-overlap', 'Overlap', overlap, () => {
              setOverlap(!overlap);
            })}
            {check('replay-attacker-mark', 'Attacker mark', attackerMark, () => {
              replayAttackerMark.set(!attackerMark);
            })}
          </div>
          <div className="replay-settings-row">
            <Button
              testId="replay-options-attack"
              sound="select"
              disabledReason={playback.index >= total ? finished : null}
              onClick={() => {
                step('attack');
              }}
            >
              Attack <Arrows count={1} />
            </Button>
            <Button
              testId="replay-phase"
              sound="select"
              disabledReason={playback.index >= total ? finished : null}
              onClick={() => {
                step('phase');
              }}
            >
              Phase <Arrows count={1} />
            </Button>
            <Button
              testId="replay-round"
              sound="select"
              disabledReason={playback.index >= total ? finished : null}
              onClick={() => {
                step('round');
              }}
            >
              Round <Arrows count={1} />
            </Button>
            <Button
              testId="replay-combat"
              sound="select"
              disabledReason={total === 0 ? 'This Quick combat had no attack.' : null}
              onClick={() => {
                step('combat');
              }}
            >
              Combat <Arrows count={1} />
            </Button>
          </div>
        </div>

        {/* CRPLAY, Slider and Attack list. */}
        <div className="replay-slider">
          <label className="label" htmlFor="replay-slider">
            Attack{' '}
            <span className="figure">
              {groupDigits(sliderAt)} / {groupDigits(total)}
            </span>
          </label>
          <span className="slider" style={{ '--fill': sliderFill(sliderAt, 0, total) } as CSSProperties}>
            <input
              id="replay-slider"
              data-testid="replay-slider"
              type="range"
              min={0}
              max={total}
              step={1}
              value={sliderAt}
              onChange={(event) => {
                pick(Number(event.currentTarget.value));
              }}
            />
          </span>
        </div>

        <div className="replay-list" ref={listRef} data-testid="replay-list">
          {replay.attacks.map((attack, index) => {
            const row = rows[index];
            return row === undefined ? null : (
              <button
                key={index}
                type="button"
                data-sound="select"
                className={`replay-list-row by-${row.tint}${index >= from && index < to ? ' current' : ''}${index >= to ? ' ahead' : ''}`}
                onClick={() => {
                  pick(index + 1);
                }}
              >
                <span className="figure muted">{groupDigits(attack.round)}</span>
                <span className="figure">
                  {nameOf(attack.by)} → {nameOf(attack.target)}
                </span>
                <span className={`figure ${row.tone === 'muted' ? 'muted' : `tone-${row.tone}`}`}>
                  {row.outcome}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

const roundsText = (rounds: number): string =>
  `${groupDigits(rounds)} ${rounds === 1 ? 'Combat round' : 'Combat rounds'}`;

/**
 * CRPLAY, Whole screen: a Quick combat on the whole screen: a title row with who fought where and how it ended, Copy
 * setup seed, and the close control, and the Quick combat replay under it.
 */
export function QuickCombatOnScreen(props: {
  report: QuickCombatReport;
  /** What the Quick combat was fought for, e.g. the Mission site of a Mission; none in the Quick combat simulator. */
  title?: string;
  /** What the user calls it by, where it has such a name. */
  shortName?: string | undefined;
  /** What is said of how the present Game build fights it, where that is otherwise. */
  compared?: string | undefined;
  combatKey?: string | number;
  /** What the tooltip of the close control says. */
  closeTitle: string;
  onClose: () => void;
}) {
  const { report, compared } = props;
  const shown = useMemo(() => shownReplay(report), [report]);
  const { outcome } = report.result;
  const count = (side: 'agents' | 'enemies') =>
    groupDigits(report.combatants.filter((combatant) => combatant.side === side).length);
  return (
    <div className="replay-whole-screen">
      <section className="detail-view" data-testid="sim-replay-view" aria-label="Quick combat replay">
        <header className="detail-head">
          <div className="detail-title">
            <h2>
              {props.title ?? 'Quick combat replay'}
              {props.shortName === undefined ? null : <span className="watched-name">{props.shortName}</span>}
              <span className="detail-aside">
                {props.title === undefined ? '' : 'Quick combat · '}
                {count('agents')} Agents vs {count('enemies')} Enemies
                {shown === null ? '' : ` · ${shown.map}`} ·{' '}
                <span
                  className={outcome === 'Won' ? 'tone-good' : 'tone-bad'}
                  data-testid="sim-replay-outcome"
                >
                  {outcome}
                </span>{' '}
                after {roundsText(report.record.rounds.length)}
                {shown === null || shown.variant === null ? null : (
                  <>
                    {' · '}
                    <span className="variant-named" data-testid="sim-replay-variant">
                      With the Variant {shown.variant}
                    </span>
                  </>
                )}
              </span>
            </h2>
            {compared === undefined ? null : (
              <p className="replay-compared tone-warning" data-testid="sim-replay-otherwise" title={compared}>
                {compared}
              </p>
            )}
          </div>
          <CopySetupSeedButton seed={report.setupSeed} />
          <CloseControl testId="sim-replay-close" title={props.closeTitle} onClose={props.onClose} />
        </header>
        <div className="detail-body">
          {shown === null ? (
            <p className="warning-text">The Quick combat replay could not read the Game build.</p>
          ) : (
            <QuickCombatReplay
              report={report}
              replay={shown.replay}
              armorScale={shown.armorScale}
              {...(props.combatKey === undefined ? {} : { combatKey: props.combatKey })}
            />
          )}
        </div>
      </section>
    </div>
  );
}
