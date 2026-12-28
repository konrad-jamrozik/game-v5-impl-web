/**
 * CSCR, Missions dialog: while the Turn ends, the Player decides of each Deployed Mission whether they play it or
 * auto-resolve it. The dialog shows the Tactical combat of one Mission at a time from above, before it is fought, while it
 * is, and once it was. The Turn goes on once every Mission is fought.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { SIDES, type Side } from '../../engine/index.ts';
import { combatMapCalled } from '../combat-maps.ts';
import type { EnemyLook } from '../combat-replay.ts';
import { groupDigits } from '../format.ts';
import { MissionSiteTitleView } from '../mission-site-title.tsx';
import { isOut, type CombatantLook } from '../missions/fight-look.ts';
import { beginFight, stopFight, useMissionFights, type MissionFight } from '../missions/mission-fights.ts';
import {
  outcomeText,
  sidesText,
  standingText,
  timeTexts,
  type MissionAhead,
} from '../missions/missions-ahead.ts';
import { isPlayed, type PlayedFight } from '../missions/played-missions.ts';
import { Button } from '../ui.tsx';
import { FightFromAbove } from './FightFromAbove.tsx';
import { mapSizeText } from './MapFromAbove.tsx';

const SIDE_NAMES: Readonly<Record<Side, string>> = { agents: 'Agents', enemies: 'Enemies' };

/** The buttons that a key presses, by their test ids: the first of them that is shown and enabled. */
const KEYS: Readonly<Record<string, readonly string[]>> = {
  n: ['mission-auto-all', 'mission-auto', 'mission-again', 'missions-continue'],
  p: ['mission-play'],
  escape: ['missions-not-yet'],
};

/** Why nothing can be decided any more once the Turn goes on. */
const TURN_GOES_ON = 'The Turn goes on.';

/** How far a Mission is: nothing is decided, its Tactical combat is being fought, could not be fought, or is fought. */
type Stage = 'ask' | 'run' | 'failed' | 'done';

function stageOf(decided: PlayedFight | undefined, fight: MissionFight | undefined): Stage {
  if (decided === undefined) {
    return 'ask';
  }
  if (fight !== undefined && fight.failure !== null) {
    return 'failed';
  }
  return fight === undefined || fight.result === null ? 'run' : 'done';
}

const outClass = (body: CombatantLook | undefined): string | undefined =>
  body === undefined || !isOut(body) ? undefined : body.condition === 'dead' ? 'out dead' : 'out';

/** "Auto-resolve both Missions", or "Auto-resolve the other 2 Missions" where something is decided already. */
function autoResolveAllLabel(undecided: number, all: number): string {
  if (undecided < all) {
    return `Auto-resolve the other ${groupDigits(undecided)} Missions`;
  }
  return all === 2 ? 'Auto-resolve both Missions' : `Auto-resolve all ${groupDigits(all)} Missions`;
}

export function MissionsDialog(props: {
  missions: readonly MissionAhead[];
  /** How each decided Mission is fought, by what it is auto-resolved from. */
  decided: ReadonlyMap<string, PlayedFight>;
  onDecide: (decided: ReadonlyMap<string, PlayedFight>) => void;
  /** How the figure of an Enemy looks, by their name. */
  enemyLook: (name: string) => EnemyLook;
  /** The current armor that gets the thickest rim of a figure. */
  armorScale: number;
  /** Whether another screen covers the dialog, so that it takes no key. */
  covered: boolean;
  /** Whether the Turn goes on now, so that nothing can be decided any more. */
  ending: boolean;
  onPlay: (mission: MissionAhead) => void;
  onWatch: (mission: MissionAhead) => void;
  onNotYet: () => void;
  onContinue: () => void;
}) {
  const { missions, decided, onDecide, enemyLook, covered } = props;
  const { fights } = useMissionFights();
  const fightOf = ({ setupSeed }: MissionAhead): MissionFight | undefined =>
    fights.get(decided.get(setupSeed)?.setupSeed ?? '');
  const stages = missions.map((mission) => stageOf(decided.get(mission.setupSeed), fightOf(mission)));
  const [at, setAt] = useState(() => Math.max(0, stages.indexOf('ask')));
  const mission = missions[at];
  const stage = stages[at] ?? 'ask';

  // Whatever is decided is fought; after a reload of the page also what the Player had played.
  useEffect(() => {
    for (const { setupSeed } of decided.values()) {
      if (!fights.has(setupSeed)) {
        beginFight(setupSeed);
      }
    }
  }, [decided, fights]);

  // The button that was pressed may be gone: then the dialog itself has the focus, and never what lies beneath it.
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!covered && dialog.current?.contains(document.activeElement) !== true) {
      dialog.current?.focus();
    }
  }, [covered, stage, at]);

  // A key presses a button, so that it sounds and is refused as a click on the button is.
  const onKeyRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  useEffect(() => {
    onKeyRef.current = (event) => {
      if (covered || event.ctrlKey || event.metaKey || event.altKey || event.repeat) {
        return;
      }
      const button = (KEYS[event.key.toLowerCase()] ?? [])
        .map((id) => dialog.current?.querySelector<HTMLButtonElement>(`[data-testid="${id}"]:enabled`))
        .find((found) => found !== null && found !== undefined);
      if (button !== null && button !== undefined) {
        event.preventDefault();
        button.click();
      }
    };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      onKeyRef.current(event);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const enemies = useMemo(() => (mission?.names.enemies ?? []).map(enemyLook), [mission, enemyLook]);
  if (mission === undefined) {
    return null;
  }
  const how = decided.get(mission.setupSeed);
  const fight = fightOf(mission);
  const look = fight?.look ?? null;
  const shown = combatMapCalled(mission.map);
  const time = timeTexts(fight?.result?.time ?? look?.time ?? 0);
  const byPlayer = how !== undefined && isPlayed(mission.setupSeed, how);
  const outOfEnemies = look?.sides.enemies.filter(isOut).length ?? 0;
  const undecided = missions.filter((_, place) => stages[place] === 'ask');
  const locked = props.ending ? TURN_GOES_ON : null;

  const autoResolve = (each: readonly MissionAhead[]) => {
    onDecide(
      new Map([
        ...decided,
        ...each.map(({ setupSeed }): [string, PlayedFight] => [setupSeed, { setupSeed, redoable: true }]),
      ]),
    );
  };
  const decideAgain = () => {
    onDecide(new Map([...decided].filter(([setupSeed]) => setupSeed !== mission.setupSeed)));
    stopFight(mission.setupSeed);
  };
  // Continue shows the next Mission that is not fought, the ones that wait for the Player first; the Turn goes on once
  // all are.
  const order = missions.map((_, step) => (at + 1 + step) % missions.length);
  const next =
    order.find((place) => stages[place] === 'ask' || stages[place] === 'failed') ??
    order.find((place) => stages[place] === 'run');
  const stateText = (place: number): string => {
    const each = missions[place];
    const known = each === undefined ? undefined : fightOf(each);
    switch (stages[place]) {
      case 'run':
        return known === undefined || known.look === null ? 'Waiting' : timeTexts(known.look.time).units;
      case 'failed':
        return 'Failed';
      case 'done':
        return known?.result?.outcome ?? '';
      default:
        return 'Undecided';
    }
  };
  /** The colour of what a tab tells. */
  const tabTone = (place: number): string => {
    const each = missions[place];
    const outcome = each === undefined ? undefined : fightOf(each)?.result?.outcome;
    const stands = stages[place] ?? 'ask';
    return stands !== 'done' ? stands : outcome === 'Won' ? 'won' : 'lost';
  };
  const isWon = fight?.result?.outcome === 'Won';
  const heading = {
    ask: 'Tactical combat ahead',
    run: byPlayer ? 'Working out how you played' : 'Auto-resolving',
    failed: 'Not fought',
    done: fight?.result?.outcome ?? '',
  }[stage];
  const note = {
    ask: `${sidesText(mission.names)}${shown === null ? '' : `, on a Combat map of ${mapSizeText(shown.map)}`}.`,
    run: byPlayer ? 'Your orders are played again.' : 'The Tactical AI leads both sides.',
    failed: fight?.failure ?? '',
    done: `${outcomeText(fight?.result?.outcome ?? 'Won')} ${byPlayer ? 'You led your Agents.' : 'The Tactical AI led both sides.'}`,
  }[stage];

  return (
    <div className="scrim">
      <div
        ref={dialog}
        tabIndex={-1}
        className="dialog missions-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="missions-title"
        data-testid="missions-dialog"
        data-stage={stage}
      >
        {missions.length === 1 ? null : (
          <div className="missions-tabs" role="tablist" aria-label="Missions" data-testid="missions-tabs">
            {missions.map((each, place) => (
              <button
                key={each.mission}
                type="button"
                role="tab"
                aria-selected={place === at}
                className={`missions-tab${place === at ? ' missions-tab-on' : ''}`}
                data-testid={`missions-tab-${each.mission}`}
                data-sound="select"
                title={`${each.title.name} · ${each.title.details}`}
                onClick={() => {
                  setAt(place);
                }}
              >
                <span className="missions-tab-name">{each.title.name}</span>
                <span className={`missions-tab-state missions-tab-${tabTone(place)}`}>
                  {stateText(place)}
                </span>
              </button>
            ))}
          </div>
        )}
        <header className="missions-head">
          <h2 id="missions-title">
            <span className={stage === 'done' ? (isWon ? 'tone-good' : 'tone-bad') : undefined}>
              {heading}:
            </span>{' '}
            <MissionSiteTitleView title={mission.title} />
          </h2>
          <p className={stage === 'failed' ? 'tone-bad' : 'muted'} data-testid="missions-note">
            {note}
          </p>
        </header>
        <div className="missions-body">
          <div
            className="missions-map"
            style={
              shown === null
                ? undefined
                : ({ '--map-shape': shown.map.width / shown.map.height } as CSSProperties)
            }
          >
            {shown === null ? null : (
              <FightFromAbove
                key={mission.mission}
                shown={shown}
                label={`The Tactical combat of ${mission.title.name} from above`}
                look={stage === 'ask' ? null : look}
                enemies={enemies}
                armorScale={props.armorScale}
                testId="missions-map"
              />
            )}
          </div>
          <div className="missions-standing">
            <p className="missions-time">
              <span className="missions-units" data-testid="missions-time">
                {time.units}
              </span>
              <span className="muted">{time.seconds}</span>
            </p>
            <div
              className="missions-bar"
              role="img"
              aria-label={`${groupDigits(outOfEnemies)} of ${groupDigits(mission.names.enemies.length)} Enemies out of the fight`}
            >
              <span
                style={{ width: `${(100 * outOfEnemies) / Math.max(1, mission.names.enemies.length)}%` }}
              />
            </div>
            <p className="muted" data-testid="missions-standing">
              {standingText(mission.names, look)}
            </p>
            <div className="missions-names">
              {SIDES.map((side) => (
                <div key={side}>
                  <h3 className="label">{SIDE_NAMES[side]}</h3>
                  <ul data-testid={`missions-${side}`}>
                    {mission.names[side].map((name, place) => (
                      <li
                        // Two Agents may have the same name, and nobody of a side changes their place.
                        key={place}
                        className={outClass(look?.sides[side][place])}
                        style={
                          side === 'agents'
                            ? undefined
                            : ({
                                '--mark': `var(--enemy-${enemies[place]?.colour ?? 'amber'})`,
                              } as CSSProperties)
                        }
                      >
                        {name}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="dialog-actions" key={`${mission.mission}-${stage}`}>
          {/* As long as no Mission is decided, the Player can go back to the Campaign. */}
          {decided.size > 0 ? null : (
            <Button sound="back" keyHint="Esc" testId="missions-not-yet" onClick={props.onNotYet}>
              Not yet
            </Button>
          )}
          {stage === 'ask' && undecided.length > 1 ? (
            <Button
              shortcut="N"
              testId="mission-auto-all"
              onClick={() => {
                autoResolve(undecided);
              }}
            >
              {autoResolveAllLabel(undecided.length, missions.length)}
            </Button>
          ) : null}
          {stage === 'ask' ? (
            <Button
              {...(undecided.length > 1 ? {} : { shortcut: 'N' })}
              testId="mission-auto"
              onClick={() => {
                autoResolve([mission]);
              }}
            >
              Auto-resolve
            </Button>
          ) : null}
          {stage === 'run' && !byPlayer ? (
            <Button
              sound="back"
              tooltip="Stop this Tactical combat and decide again"
              testId="mission-stop"
              onClick={decideAgain}
            >
              Stop
            </Button>
          ) : null}
          {stage === 'failed' && how !== undefined ? (
            <Button
              shortcut="N"
              testId="mission-again"
              onClick={() => {
                beginFight(how.setupSeed);
              }}
            >
              Try again
            </Button>
          ) : null}
          {stage === 'done' && how?.redoable === true ? (
            <Button
              testId="mission-redo"
              tooltip="The same Tactical combat from its start, on the same seed"
              disabledReason={locked}
              onClick={() => {
                props.onPlay(mission);
              }}
            >
              Redo it and lead my Agents
            </Button>
          ) : null}
          {stage === 'done' ? (
            <>
              <Button
                testId="mission-watch"
                disabledReason={locked}
                onClick={() => {
                  props.onWatch(mission);
                }}
              >
                Watch the fight
              </Button>
              <Button
                kind="primary"
                main
                shortcut="N"
                sound={next === undefined ? 'none' : 'main'}
                testId="missions-continue"
                disabledReason={locked}
                onClick={() => {
                  if (next === undefined) {
                    props.onContinue();
                  } else {
                    setAt(next);
                  }
                }}
              >
                Continue
              </Button>
            </>
          ) : null}
          {stage === 'ask' || stage === 'failed' ? (
            <Button
              kind="primary"
              main
              shortcut="P"
              testId="mission-play"
              onClick={() => {
                props.onPlay(mission);
              }}
            >
              Play it myself
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
