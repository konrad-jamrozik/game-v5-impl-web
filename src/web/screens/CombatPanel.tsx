/**
 * CSIM, Combat panel: the panel at the right side of the Map view on which a Tactical combat is set up, placed,
 * followed and steered as it runs, and watched again. It shows one of four parts, after how far the Tactical combat
 * has come: the setup, which the simulator hands it whole, e.g. that of `CombatSetup.tsx`, Placement, the fight, or
 * its replay, which shows at its end and whenever an earlier moment of the fight does. It draws what the Combat simulator hands it and reports what the Game designer asks for; what it reads
 * is decided in `tactical-combat/combat-model.ts`, and the rules are those of `session.combatSimulator`.
 */
import { memo, useCallback, useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import {
  FACING_NAMES,
  SIDES,
  SIDE_NAMES,
  TICK,
  mayShoot,
  type ShotType,
  type Side,
  type Stance,
  type StepType,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalInput,
  type TacticalOutlook,
  type TacticalStrain,
} from '../../engine/index.ts';
import {
  BLAST_HELP,
  OUTLOOK_HELP,
  AIM_LINES_KEY,
  SIGHT_LINES_KEY,
  POV_KEY,
  SPREAD_CONE_KEY,
  STANCE_BUTTONS,
  STEP_TYPE_BUTTONS,
  LINE_OF_SIGHT_KEY,
  ableToFight,
  armorLine,
  bodyButtons,
  bodyLines,
  shotTypeButtons,
  steadinessLine,
  taskTag,
  combatantsBySide,
  conditionLine,
  doingLine,
  explosiveButtons,
  healthLine,
  knownHeading,
  magazineLine,
  markedLine,
  orderLine,
  outcomeLine,
  reloadButton,
  sideShotsLine,
  sightChoicesOf,
  explosiveTokensLine,
  sideStanceButtonMarked,
  moreSelectedLine,
  selectionCombatants,
  stanceButtonMarked,
  stanceInput,
  stanceLine,
  stanceMarkButtons,
  strikeTooltip,
  timeLeftLine,
  timeLeftOfWholeLine,
  weaponStateLine,
  type BlastReadout,
  type LogLine,
  type RotateSide,
  type Selection,
  type SightChoice,
  type StanceButton,
  EXPOSURE_SYMBOLS_KEY,
  FIRE_TEAMS_KEY,
  HEALTH_BARS_KEY,
  GO_TO_MARKS_KEY,
  JOBS_KEY,
  NAMES_KEY,
  OUTLINES_KEY,
  TACTICIAN_MARKS_KEY,
  TASK_SYMBOLS_KEY,
  sideHeading,
} from '../tactical-combat/combat-model.ts';
import { jobLine } from '../tactical-combat/commands.ts';
import { STRAIN_BARS_KEY, heldBackTag } from '../tactical-combat/held-back.ts';
import {
  CONTACTS_KEY,
  KNOWLEDGE_CHOICES,
  KNOWLEDGE_KEY,
  type KnowledgeChoice,
} from '../tactical-combat/known-view.ts';
import {
  attributeValues,
  knownLine,
  strainBars,
  strainValues,
  type StrainValue,
} from '../tactical-combat/strain-lines.ts';
import { sliderFill } from '../slider.ts';
import { Button, letGo } from '../ui.tsx';

/** CSIM, Fight: the parts of the Combat panel, other than the rows of a side, that their heading folds away. */
type FoldedPart = 'sides' | 'selected' | 'strain';

/** MSCR: what the Combat panel goes by where the Player leads the Agents' side alone. */
interface MissionPanel {
  /** The side whose knowledge alone the panel tells, until the Tactical combat has ended; null once it tells everything. */
  readonly knows: Side | null;
  /** How many opponents that side had at Begin. */
  readonly opponents: number;
  /** Leaves the Tactical combat, or, once it has ended, goes on with the Campaign. */
  readonly onLeave: () => void;
}

/** Whether the panel tells of a Combatant only what the side that the Player leads knows of them. */
const isOpponentTo = (knows: Side | null, side: Side): boolean => knows !== null && side !== knows;

/** CSIM, Fight: the heading of a part, a button with an arrow that folds the part away and shows it again. */
function PartHeading(props: {
  part: FoldedPart;
  name: string;
  /** What the heading reads after the name while the part is folded away. */
  note?: string | null;
  sight: Pick<SightControls, 'partsFolded' | 'onPartFold'>;
}) {
  const folded = props.sight.partsFolded[props.part];
  const note = folded && props.note != null ? ` · ${props.note}` : '';
  return (
    <h2 className="label">
      <button
        type="button"
        className="combat-side-fold"
        data-testid={`combat-fold-${props.part}`}
        data-sound="select"
        aria-expanded={!folded}
        onClick={(event) => {
          props.sight.onPartFold(props.part, !folded);
          event.currentTarget.blur();
        }}
      >
        {`${folded ? '▸' : '▾'} ${props.name}${note}`}
      </button>
    </h2>
  );
}

/**
 * CSIM, Fight, Combatants: every Combatant, the Agents' side first, with their current Health over the most,
 * its current armor while it has any, and, in the fight, what it does, its Stance, and its Task or what holds
 * it back, or what it is when it is not Able to fight.
 */
function Combatants(props: {
  state: TacticalCombatState;
  selected: string | null;
  /** Whether a row reads what its Combatant does and its Stance, as it does from the fight on. */
  doing: boolean;
  /** CSIM, Fight, Panel width: in a narrow Combat panel a row holds only the name, the health, and the Task. */
  narrow?: boolean;
  mission: MissionPanel | undefined;
  /** Which sides have their rows folded away, and what a press of the heading of a side asks for. */
  folded: Readonly<Record<Side, boolean>>;
  onFold: (side: Side, folded: boolean) => void;
  /** The Combatants of the Selection, whose rows are marked. */
  inSelection: readonly string[];
  /** Pressing a row selects its Combatant; with the Shift key held it adds it to the Selection or takes it out. */
  onSelect: (id: string, shift: boolean) => void;
  /** CSIM, Combatant menu: a click of the secondary mouse button on a row opens it; left out where it opens none. */
  onMenu?: (id: string, at: { readonly x: number; readonly y: number }) => void;
}) {
  const { state, mission } = props;
  const knows = mission?.knows ?? null;
  // MSCR: before Begin nothing is known of the opponents, so nothing stands of them.
  const sides = combatantsBySide(state).filter(
    ({ side }) => state.stage !== 'placement' || !isOpponentTo(knows, side),
  );
  return (
    <section className="combat-panel-part" aria-label="Combatants">
      {sides.map(({ side, combatants }) => (
        <div key={side} className="combat-side" data-testid={`combat-side-${side}`}>
          <h2 className="label">
            <button
              type="button"
              className="combat-side-fold"
              data-testid={`combat-fold-${side}`}
              data-sound="select"
              aria-expanded={!props.folded[side]}
              onClick={(event) => {
                props.onFold(side, !props.folded[side]);
                event.currentTarget.blur();
              }}
            >
              {isOpponentTo(knows, side)
                ? knownHeading(state, side, mission?.opponents ?? 0, props.folded[side])
                : sideHeading(state, side, props.folded[side])}
            </button>
          </h2>
          {(props.folded[side] ? [] : combatants).map((combatant) => {
            const chosen = props.selected === combatant.id;
            const joined = !chosen && props.inSelection.includes(combatant.id);
            const armor = armorLine(combatant);
            const condition = conditionLine(combatant);
            const opponent = isOpponentTo(knows, side);
            const timeLeft = props.doing && !opponent ? timeLeftLine(state, combatant) : null;
            const tag = taskTag(combatant);
            const held = heldBackTag(combatant);
            return (
              <button
                key={combatant.id}
                type="button"
                className={`combat-row combat-row-${side}${chosen ? ' selected' : ''}${joined ? ' in-selection' : ''}${condition === null ? '' : ' fallen'}`}
                data-testid={`combat-row-${combatant.id}`}
                data-sound="select"
                aria-pressed={chosen}
                onClick={(event) => {
                  props.onSelect(combatant.id, event.shiftKey);
                }}
                onContextMenu={(event) => {
                  if (props.onMenu !== undefined) {
                    event.preventDefault();
                    props.onMenu(combatant.id, { x: event.clientX, y: event.clientY });
                  }
                }}
              >
                <span className="combat-row-name" title={combatant.name}>
                  {combatant.name}
                </span>
                <span className="combat-row-health num" data-testid={`combat-health-${combatant.id}`}>
                  {healthLine(combatant)}
                  {armor === null || props.narrow === true ? null : (
                    <span className="combat-row-armor"> {armor}</span>
                  )}
                  {/* CSIM, Fight, Combatants: its Time left, in a Turn-based Tactical combat. */}
                  {timeLeft === null ? null : (
                    <span
                      className="combat-row-time"
                      title="Time left"
                      data-testid={`combat-time-left-${combatant.id}`}
                    >
                      {timeLeft}
                    </span>
                  )}
                </span>
                {condition !== null ? (
                  <span className="combat-row-doing" data-testid={`combat-doing-${combatant.id}`}>
                    {condition}
                  </span>
                ) : opponent ? (
                  <span className="combat-row-doing" data-testid={`combat-doing-${combatant.id}`}>
                    {combatant.contact === null ? 'Spotted' : 'Contact'}
                  </span>
                ) : props.doing ? (
                  <>
                    {props.narrow === true ? null : (
                      <>
                        <span className="combat-row-doing" data-testid={`combat-doing-${combatant.id}`}>
                          {doingLine(state, combatant)}
                        </span>
                        <span className="combat-row-stance" data-testid={`combat-stance-${combatant.id}`}>
                          {stanceLine(combatant)}
                        </span>
                      </>
                    )}
                    {/* Its Task follows, or in its place what holds the Combatant back, e.g. "Ducking". "Winded" marks one
                        that is. */}
                    <span
                      className="combat-row-tactician"
                      title={jobLine(state, combatant) ?? undefined}
                      data-testid={`combat-tactician-${combatant.id}`}
                    >
                      {held !== null ? <span className={`tone-${held.tone}`}>{held.text}</span> : tag}
                      {combatant.winded ? `${held === null && tag === null ? '' : ' · '}Winded` : null}
                    </span>
                  </>
                ) : null}
              </button>
            );
          })}
        </div>
      ))}
    </section>
  );
}

/** CSIM, Fight, Strain and Attributes: values in columns, each with its tooltip. */
function ValueGrid(props: { testId: string; values: readonly StrainValue[] }) {
  return (
    <dl className="combat-values" data-testid={props.testId}>
      {props.values.map((item) => (
        <div key={item.key} title={item.explain}>
          <dt>{item.name}</dt>
          <dd className="num" data-testid={`${props.testId}-${item.key}`}>
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * CSIM, Fight, Strain and Attributes: what the fight has done to the selected Combatant besides wounding it, its
 * twelve Attributes, and what the other side knows of it. MSCR: a side knows of its opponents only what
 * their kind is like and what it has noticed, and does not know what they know of its own.
 */
function StrainAndAttributes(props: {
  state: TacticalCombatState;
  combatant: TacticalCombatant | null;
  sight: SightControls;
  knows: Side | null;
}) {
  const { state, combatant, sight, knows } = props;
  const opponent = combatant !== null && isOpponentTo(knows, combatant.side);
  const strain = opponent ? null : (sight.strain?.find((item) => item.combatant === combatant?.id) ?? null);
  const known = combatant === null || (knows !== null && !opponent) ? null : knownLine(state, combatant);
  return (
    <section className="combat-panel-part" aria-label="Strain and Attributes" data-testid="combat-strain">
      <PartHeading part="strain" name="Strain and Attributes" note={combatant?.name ?? null} sight={sight} />
      {sight.partsFolded.strain ? null : combatant === null ? (
        <p className="combat-panel-line muted">No Combatant is selected.</p>
      ) : (
        <>
          {strain === null ? null : (
            <>
              <div className="score-bars combat-strain-bars" data-testid="combat-strain-rows">
                {strainBars(combatant, strain).map((bar) => (
                  <div key={bar.key} className="score-bar-row" data-testid={`combat-strain-${bar.key}`}>
                    <span className="score-bar-name" title={bar.explain}>
                      {bar.name}
                    </span>
                    <span className="score-bar-value num" title={bar.explain}>
                      {bar.value}
                    </span>
                    <span className="score-bar">
                      <span
                        className="score-bar-fill"
                        style={{ left: 0, width: `${bar.width}%`, background: bar.colour }}
                      />
                    </span>
                  </div>
                ))}
              </div>
              <ValueGrid testId="combat-strain-values" values={strainValues(combatant, strain)} />
            </>
          )}
          <ValueGrid testId="combat-attributes" values={attributeValues(combatant)} />
          {known === null ? null : (
            <p className="combat-panel-line secondary" data-testid="combat-known">
              {known}
            </p>
          )}
        </>
      )}
    </section>
  );
}

/** CSIM, Fight: the buttons of a Stance, for the Selection or for a side. */
function StanceButtons(props: {
  testId: string;
  buttons: readonly StanceButton[];
  disabledReason: string | null;
  marked: (button: StanceButton) => boolean;
  onStance: (button: StanceButton) => void;
}) {
  return (
    <>
      {props.buttons.map((button) => (
        <Button
          key={button.key}
          testId={`${props.testId}-${button.key}`}
          sound="select"
          className={props.marked(button) ? 'combat-marked' : ''}
          tooltip={button.tooltip}
          disabledReason={props.disabledReason}
          onClick={() => {
            props.onStance(button);
          }}
        >
          {button.label}
        </Button>
      ))}
    </>
  );
}

/**
 * CSIM, Log lines: the lines of the Tactical log, the latest first, each in the colour of what it tells. In the
 * fight the latest is kept in view; in the replay the last line at or before the time of the slider has an Accent bar
 * and is kept in view, and the lines after that time are faded. Pressing a line marks the Combatants it names, and
 * in the replay moves the slider to its time too. The button in the head gives the part the whole Combat panel.
 */
const TacticalLog = memo(function TacticalLog(props: {
  lines: readonly LogLine[];
  /** The place of the marked line, at the end; null in the fight, and where no line is marked. */
  marked: number | null;
  /** The time of the slider, at the end, after which a line is faded; null in the fight. */
  shownTime: number | null;
  /** The place of the pressed line, whose Combatants are marked on the Map view; null where none is pressed. */
  pressed: number | null;
  onPress: (line: LogLine) => void;
  expanded: boolean;
  onExpand: (expanded: boolean) => void;
}) {
  const { lines, marked, shownTime, pressed, onPress, expanded, onExpand } = props;
  const latestFirst = useMemo(() => [...lines].reverse(), [lines]);
  const list = useRef<HTMLOListElement>(null);
  const inView = marked ?? lines.at(-1)?.index ?? null;
  const kept = useRef(inView);
  kept.current = inView;
  /** Scrolls the list, and nothing else, so far that the line to keep in view is in it. */
  const keepInView = useRef((): void => {
    const element = list.current;
    if (element === null || kept.current === null) {
      return;
    }
    const line = element.querySelector<HTMLElement>(`[data-index="${kept.current}"]`);
    if (line === null) {
      return;
    }
    // Only the list scrolls, so that the panel stays where it is. The list is the offset parent of its lines.
    const top = line.offsetTop;
    const bottom = top + line.offsetHeight;
    if (bottom > element.scrollTop + element.clientHeight) {
      element.scrollTop = bottom - element.clientHeight;
    } else if (top < element.scrollTop) {
      element.scrollTop = top;
    }
  });
  useEffect(() => {
    keepInView.current();
  }, [inView, lines.length]);
  // The list takes the height the other parts leave, which changes as their lines come and go, e.g. a readout.
  useEffect(() => {
    const element = list.current;
    if (element === null || typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const observer = new ResizeObserver(() => {
      keepInView.current();
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  return (
    <section className="combat-panel-part combat-log-part" aria-label="Tactical log">
      <div className="combat-log-head">
        <h2 className="label">Tactical log</h2>
        <Button
          testId="combat-log-expand"
          sound="select"
          onClick={() => {
            onExpand(!expanded);
          }}
        >
          {expanded ? 'Collapse' : 'Expand'}
        </Button>
      </div>
      <ol className="combat-log" ref={list} data-testid="combat-log">
        {latestFirst.map((line) => (
          <TacticalLogLine
            key={line.index}
            line={line}
            shown={marked === line.index}
            future={shownTime !== null && line.time > shownTime}
            pressed={pressed === line.index}
            onPress={onPress}
          />
        ))}
      </ol>
    </section>
  );
});

/**
 * One line of the Tactical log part. It is drawn anew only where what it shows changes, so that a line added to a
 * long Tactical log draws that line alone.
 */
const TacticalLogLine = memo(function TacticalLogLine(props: {
  line: LogLine;
  /** Whether it is the marked line, at the end. */
  shown: boolean;
  /** Whether it comes after the time of the slider, at the end. */
  future: boolean;
  pressed: boolean;
  onPress: (line: LogLine) => void;
}) {
  const { line, shown, future, pressed, onPress } = props;
  return (
    <li
      data-index={line.index}
      className={`log-${line.tone}${shown ? ' marked' : ''}${future ? ' future' : ''}${pressed ? ' pressed' : ''}`}
    >
      <button
        type="button"
        className="combat-log-line"
        data-testid={`combat-log-line-${line.index}`}
        data-sound="select"
        aria-current={shown}
        aria-pressed={pressed}
        onClick={() => {
          onPress(line);
        }}
      >
        {line.text}
      </button>
    </li>
  );
});

/** What the Sight part holds, and what their fields ask for. */
interface SightControls {
  readonly sightOf: SightChoice;
  readonly sightLinesOn: boolean;
  readonly aimLinesOn: boolean;
  readonly spreadConeOn: boolean;
  /** CSIM, PoV view: the checkbox. */
  readonly povOn: boolean;
  readonly onPov: (on: boolean) => void;
  /** CSIM, Orders by pointer: the checkbox. */
  readonly ordersByPointerOn: boolean;
  readonly onOrdersByPointer: (on: boolean) => void;
  /** CSIM, Fight, Selected Combatant: the Step type that a Go to by pointer names, and what its buttons ask for. */
  readonly stepType: StepType;
  readonly onStepType: (stepType: StepType) => void;
  /** CSIM, Fight, Selected Combatant: the Shot type that a Shoot by pointer names, and what its buttons ask for. */
  readonly shotType: ShotType;
  readonly onShotType: (shotType: ShotType) => void;
  /**
   * CSIM, Fight, Selected Combatant: whether Strike is marked in place of a Shot type, and what its button asks for.
   */
  readonly strikeMarked: boolean;
  readonly onStrikeMark: () => void;
  /**
   * CSIM, Fight, Selected Combatant: the Explosive marked for a Use explosive by pointer, or null, and what the button of an
   * Explosive that is not set asks for: the mark, or to take it away.
   */
  readonly explosiveMarked: string | null;
  readonly onExplosiveMark: (explosive: string) => void;
  /**
   * CSIM, Fight, Selected Combatant: the Stance marked for the pointer, or null, and what its button asks for: the
   * mark, or to take it away.
   */
  readonly stanceMarked: Stance | null;
  readonly onStanceMark: (stance: Stance) => void;
  /** CSIM, Fight, Selected Combatant: the Unsteadiness of the selected Combatant; null where it is not known. */
  readonly unsteadiness: number | null;
  /**
   * CSIM, Fight, Selected Combatant: the outlook of the selected Combatant on its own Tile, by which a Lean button
   * is disabled; null where it is not known.
   */
  readonly ownOutlook: TacticalOutlook | null;
  /** CSIM, Fight, Combatants: which sides have their rows folded away. */
  readonly folded: Readonly<Record<Side, boolean>>;
  readonly onFold: (side: Side, folded: boolean) => void;
  /** CSIM, Fight: which of the parts with a heading of their own are folded away. */
  readonly partsFolded: Readonly<Record<FoldedPart, boolean>>;
  readonly onPartFold: (part: FoldedPart, folded: boolean) => void;
  /**
   * CSIM, Fight, Strain and Attributes: what `getTacticalStrain` gives for the state shown; null where it is not
   * asked.
   */
  readonly strain: readonly TacticalStrain[] | null;
  /** CSIM, What each side knows: the Show select and the Contacts checkbox. */
  readonly knowledge: KnowledgeChoice;
  readonly onKnowledge: (choice: KnowledgeChoice) => void;
  readonly contactsOn: boolean;
  readonly onContacts: (on: boolean) => void;
  /** CSIM, Symbols: the checkboxes. */
  readonly strainBarsOn: boolean;
  readonly onStrainBars: (on: boolean) => void;
  readonly taskSymbolsOn: boolean;
  readonly exposureSymbolsOn: boolean;
  readonly goToMarksOn: boolean;
  readonly jobsOn: boolean;
  readonly onJobs: (on: boolean) => void;
  readonly fireTeamsOn: boolean;
  readonly onFireTeams: (on: boolean) => void;
  readonly tacticianMarksOn: boolean;
  readonly onTacticianMarks: (on: boolean) => void;
  readonly outlinesOn: boolean;
  readonly onTaskSymbols: (on: boolean) => void;
  readonly onExposureSymbols: (on: boolean) => void;
  readonly healthBarsOn: boolean;
  readonly onHealthBars: (on: boolean) => void;
  readonly namesOn: boolean;
  readonly onNames: (on: boolean) => void;
  /** CSIM, Log lines: whether the Tactical log part is expanded. */
  readonly logExpanded: boolean;
  readonly onLogExpanded: (expanded: boolean) => void;
  readonly onGoToMarks: (on: boolean) => void;
  readonly onOutlines: (on: boolean) => void;
  readonly onSightOf: (choice: SightChoice) => void;
  readonly onSightLines: (on: boolean) => void;
  readonly onAimLines: (on: boolean) => void;
  readonly onSpreadCone: (on: boolean) => void;
}

/**
 * TSIM, Tactics panel, and TSUITE: what the Tactics simulator or the Test suite screen puts in the Combat panel: the tabs
 * that stand at its top in the fight and at the end, and what a tab other than Fight shows in place of the parts of the
 * fight or the end, or null while the Fight tab shows.
 */
export interface TacticsParts {
  readonly tabs: ReactNode;
  readonly tab: ReactNode | null;
  /**
   * TSUITE, The fight that is watched: what came of a fight that is only watched. It stands in place of the Combat
   * outcome and of the slider, and nothing in the panel steers the fight, also where the fight was stopped before its
   * end.
   */
  readonly watched?: ReactNode;
}

/** CSIM, Sight: the part, which the fight and the end both hold; without the Show select where only what a side knows shows. */
function SightPart({ sight, knows }: { sight: SightControls; knows: Side | null }) {
  const sightChoices = sightChoicesOf(knows);
  return (
    <>
      <section className="combat-panel-part" aria-label="Sight">
        <div className="combat-panel-fields">
          {knows !== null ? null : (
            <label
              className="inline"
              title={`What the Map view shows: everything, or only what one side knows of the other (${KNOWLEDGE_KEY})`}
            >
              <span>Show</span>
              <kbd>{KNOWLEDGE_KEY}</kbd>
              <select
                data-testid="combat-knowledge"
                value={sight.knowledge}
                onChange={(event) => {
                  sight.onKnowledge(event.target.value as KnowledgeChoice);
                  letGo(event);
                }}
              >
                {KNOWLEDGE_CHOICES.map(({ choice, label }) => (
                  <option key={choice} value={choice}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label
            className="inline"
            title={`Mark the Tile of each Contact, and show how far each Combatant is from being Spotted (${CONTACTS_KEY})`}
          >
            <input
              type="checkbox"
              data-testid="combat-contacts"
              checked={sight.contactsOn}
              onChange={(event) => {
                sight.onContacts(event.target.checked);
                letGo(event);
              }}
            />
            <span>Contacts</span>
            <kbd>{CONTACTS_KEY}</kbd>
          </label>
          <label
            className="inline"
            title={`Whose Line of sight is shaded: the Tiles they have in sight (${LINE_OF_SIGHT_KEY})`}
          >
            <span>Line of sight</span>
            <kbd>{LINE_OF_SIGHT_KEY}</kbd>
            <select
              data-testid="combat-sight-of"
              value={sightChoices.some(({ choice }) => choice === sight.sightOf) ? sight.sightOf : 'off'}
              onChange={(event) => {
                sight.onSightOf(event.target.value as SightChoice);
                letGo(event);
              }}
            >
              {sightChoices.map(({ choice, label }) => (
                <option key={choice} value={choice}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label
            className="inline"
            title={`Draw the Sight lines of the selected Combatant (${SIGHT_LINES_KEY})`}
          >
            <input
              type="checkbox"
              data-testid="combat-sight-lines"
              checked={sight.sightLinesOn}
              onChange={(event) => {
                sight.onSightLines(event.target.checked);
                letGo(event);
              }}
            />
            <span>Sight lines</span>
            <kbd>{SIGHT_LINES_KEY}</kbd>
          </label>
          <label
            className="inline"
            title={`Draw the line of each Aim to its Aim point, and the two lines beside it, between which the shot falls (${AIM_LINES_KEY})`}
          >
            <input
              type="checkbox"
              data-testid="combat-aim-lines"
              checked={sight.aimLinesOn}
              onChange={(event) => {
                sight.onAimLines(event.target.checked);
                letGo(event);
              }}
            />
            <span>Aim lines</span>
            <kbd>{AIM_LINES_KEY}</kbd>
          </label>
          <label
            className="inline"
            title={`Draw the Firing cone of the selected Combatant, with its angle and the Hit chance of their shot (${SPREAD_CONE_KEY})`}
          >
            <input
              type="checkbox"
              data-testid="combat-spread-cone"
              checked={sight.spreadConeOn}
              onChange={(event) => {
                sight.onSpreadCone(event.target.checked);
                letGo(event);
              }}
            />
            <span>Firing cone</span>
            <kbd>{SPREAD_CONE_KEY}</kbd>
          </label>
          <label
            className="inline"
            title={`Show the fight over the weapon of the selected Combatant, with the Firing cone of their shot as they aim (${POV_KEY})`}
          >
            <input
              type="checkbox"
              data-testid="combat-pov"
              checked={sight.povOn}
              onChange={(event) => {
                sight.onPov(event.target.checked);
                letGo(event);
              }}
            />
            <span>PoV</span>
            <kbd>{POV_KEY}</kbd>
          </label>
        </div>
      </section>
      <section className="combat-panel-part" aria-label="Symbols">
        <div className="combat-panel-fields">
          <label
            className="inline"
            title={`Show over each Combatant the symbol of their Task, or of what holds them back (${TASK_SYMBOLS_KEY})`}
          >
            <input
              type="checkbox"
              data-testid="combat-task-symbols"
              checked={sight.taskSymbolsOn}
              onChange={(event) => {
                sight.onTaskSymbols(event.target.checked);
                letGo(event);
              }}
            />
            <span>Task symbols</span>
            <kbd>{TASK_SYMBOLS_KEY}</kbd>
          </label>
          <label
            className="inline"
            title={`Show a triangle for the Exposure of each Combatant (${EXPOSURE_SYMBOLS_KEY})`}
          >
            <input
              type="checkbox"
              data-testid="combat-exposure-symbols"
              checked={sight.exposureSymbolsOn}
              onChange={(event) => {
                sight.onExposureSymbols(event.target.checked);
                letGo(event);
              }}
            />
            <span>Exposure symbols</span>
            <kbd>{EXPOSURE_SYMBOLS_KEY}</kbd>
          </label>
          <label
            className="inline"
            title={`Show a bar for the Health and the armor of each Combatant (${HEALTH_BARS_KEY})`}
          >
            <input
              type="checkbox"
              data-testid="combat-health-bars"
              checked={sight.healthBarsOn}
              onChange={(event) => {
                sight.onHealthBars(event.target.checked);
                letGo(event);
              }}
            />
            <span>Health bars</span>
            <kbd>{HEALTH_BARS_KEY}</kbd>
          </label>
          <label
            className="inline"
            title={`Show under each Combatant a bar for their Energy, their Morale damage, their Composure damage, and their Stun, each while it tells something (${STRAIN_BARS_KEY})`}
          >
            <input
              type="checkbox"
              data-testid="combat-strain-bars"
              checked={sight.strainBarsOn}
              onChange={(event) => {
                sight.onStrainBars(event.target.checked);
                letGo(event);
              }}
            />
            <span>Strain bars</span>
            <kbd>{STRAIN_BARS_KEY}</kbd>
          </label>
          <label className="inline" title={`Show the name of every Combatant under them (${NAMES_KEY})`}>
            <input
              type="checkbox"
              data-testid="combat-names"
              checked={sight.namesOn}
              onChange={(event) => {
                sight.onNames(event.target.checked);
                letGo(event);
              }}
            />
            <span>Names</span>
            <kbd>{NAMES_KEY}</kbd>
          </label>
          <label
            className="inline"
            title={`Mark the Tile that every Combatant goes to, and draw their Path to it (${GO_TO_MARKS_KEY})`}
          >
            <input
              type="checkbox"
              data-testid="combat-go-to-marks"
              checked={sight.goToMarksOn}
              onChange={(event) => {
                sight.onGoToMarks(event.target.checked);
                letGo(event);
              }}
            />
            <span>Go to marks</span>
            <kbd>{GO_TO_MARKS_KEY}</kbd>
          </label>
          <label
            className="inline"
            title={`Show under each Combatant their Job, and under each Team leader the Plan of their Fire team (${JOBS_KEY})`}
          >
            <input
              type="checkbox"
              data-testid="combat-jobs"
              checked={sight.jobsOn}
              onChange={(event) => {
                sight.onJobs(event.target.checked);
                letGo(event);
              }}
            />
            <span>Jobs</span>
            <kbd>{JOBS_KEY}</kbd>
          </label>
          <label
            className="inline"
            title={`Draw a line from each Combatant to the Team leader of their Fire team (${FIRE_TEAMS_KEY})`}
          >
            <input
              type="checkbox"
              data-testid="combat-fire-teams"
              checked={sight.fireTeamsOn}
              onChange={(event) => {
                sight.onFireTeams(event.target.checked);
                letGo(event);
              }}
            />
            <span>Fire teams</span>
            <kbd>{FIRE_TEAMS_KEY}</kbd>
          </label>
          <label
            className="inline"
            title={`Mark the Goal Tile of each Fire team and the Search Tile of each side (${TACTICIAN_MARKS_KEY})`}
          >
            <input
              type="checkbox"
              data-testid="combat-tactician-marks"
              checked={sight.tacticianMarksOn}
              onChange={(event) => {
                sight.onTacticianMarks(event.target.checked);
                letGo(event);
              }}
            />
            <span>Tactician marks</span>
            <kbd>{TACTICIAN_MARKS_KEY}</kbd>
          </label>
          <label
            className="inline"
            title={`Outline every Combatant in a colour of their side, seen through walls and trees (${OUTLINES_KEY})`}
          >
            <input
              type="checkbox"
              data-testid="combat-outlines"
              checked={sight.outlinesOn}
              onChange={(event) => {
                sight.onOutlines(event.target.checked);
                letGo(event);
              }}
            />
            <span>Combatant outlines</span>
            <kbd>{OUTLINES_KEY}</kbd>
          </label>
        </div>
      </section>
    </>
  );
}

/** CSIM, Orders by pointer: the lines of the outlook, and above them the line of the Path and that of a rejection. */
function Readouts(props: {
  combatant: TacticalCombatant | null;
  goTo: string | null;
  blast: BlastReadout | null;
  outlook: readonly string[] | null;
  outlookHeading: string | null;
  rejection: string | null;
}) {
  const { combatant } = props;
  return (
    <section className="combat-panel-part" aria-label="Readouts" data-testid="combat-readouts">
      {combatant === null ? null : (
        <>
          {props.goTo === null ? null : (
            <p className="combat-panel-line" data-testid="combat-go-to-readout">
              {props.goTo}
            </p>
          )}
          {/* Blast: what the Blast of the marked Explosive would do, or, in Warning, why it cannot be sent there. */}
          {props.blast === null ? null : (
            <p
              className={`combat-panel-line${props.blast.refused ? ' tone-warning' : ''}`}
              title={BLAST_HELP}
              data-testid="combat-blast-readout"
            >
              {props.blast.text}
            </p>
          )}
          {/* Outlook: shown while the selected Combatant is Able to fight, under a heading that names the side and
              the Tile. */}
          {props.outlook === null || props.outlookHeading === null ? null : (
            <>
              <p
                className="combat-panel-line combat-outlook-heading"
                title={OUTLOOK_HELP}
                data-testid="combat-outlook-heading"
              >
                {props.outlookHeading}
              </p>
              <ul className="combat-outlook" data-testid="combat-outlook-readout">
                {props.outlook.length === 0 ? (
                  <li className="muted">None</li>
                ) : (
                  // Two Combatants may bear one name, so a line is told from the next by its place.
                  props.outlook.map((line, index) => <li key={`${index} ${line}`}>{line}</li>)
                )}
              </ul>
            </>
          )}
        </>
      )}
      {/* The message of a rejection stands whoever the Tactical input was for, e.g. a side. */}
      {props.rejection === null ? null : (
        <p className="combat-panel-line tone-warning" data-testid="combat-rejection">
          {props.rejection}
        </p>
      )}
    </section>
  );
}

/** MSCR: the side whose Combatants the Player leads. */
const LED: readonly Side[] = ['agents'];

/** MSCR: leaves the Tactical combat of a Mission before it has ended. */
function LeaveButton({ mission }: { mission: MissionPanel }) {
  return (
    <Button testId="mission-leave" sound="back" onClick={mission.onLeave}>
      Leave
    </Button>
  );
}

/** CSIM: what is done with a Tactical combat that was set up on a simulator, and not with one of a Mission. */
interface TrialPanel {
  /** Placement, Randomize: starts a Tactical combat of the same rows with the next seed. */
  readonly onRandomize: () => void;
  /** Back to setup, and New combat: drops it at once. End combat asks first. */
  readonly onDrop: () => void;
  readonly onEnd: () => void;
}

/** CSIM: ends the Tactical combat of a simulator, so that the setup shows again. */
function EndButton({ trial }: { trial: TrialPanel }) {
  return (
    <Button testId="combat-end" onClick={trial.onEnd}>
      End combat
    </Button>
  );
}

export function CombatPanel(props: {
  /** CSIM, Setup, or TSIM, Tactics panel, Setup: what shows while no Tactical combat is under way. */
  setup?: ReactNode;
  /** Whether it shows a table of the Combatants or of their kinds, of which a row is to stay one line. */
  wide?: boolean;
  /** The Tactical combat under way or ended, as it stands, or null while the setup shows. */
  state: TacticalCombatState | null;
  /** The state shown: that one, or the one it had at the time of the slider. */
  shown: TacticalCombatState | null;
  /** The lines of the Tactical log of `state`. */
  logLines: readonly LogLine[];
  /** CSIM, Log lines: the place of the pressed line, and what pressing a line does. */
  pressedLine: number | null;
  onPressLine: (line: LogLine) => void;
  selected: string | null;
  /** The name of a Weapon, by its identifier. */
  weaponName: (weapon: string) => string;
  /** CSIM, Orders by pointer: the message of the rejection of a Tactical input, which stands among the readouts. */
  rejection: string | null;
  /** CSIM, Orders by pointer: the Selection, of which `selected` is the selected Combatant. */
  selection: Selection;
  /** CSIM, Orders by pointer, Set: the Use explosive a set by pointer waits to give the selected Combatant, e.g. "then C4 charge". */
  waitingUseExplosiveLine: string | null;
  goToReadout: string | null;
  /** CSIM, Orders by pointer, Blast: the readout of the Blast of the marked Explosive; null while none is marked. */
  blastReadout: BlastReadout | null;
  outlookReadout: readonly string[] | null;
  outlookHeading: string | null;
  narrow: boolean;
  sight: SightControls;
  onSelect: (id: string, shift: boolean) => void;
  /** CSIM, Combatant menu: opens the menu of a Combatant where the pointer is in the window. */
  onMenu: (id: string, at: { readonly x: number; readonly y: number }) => void;
  onRotate: (side: RotateSide) => void;
  onBegin: () => void;
  /** Makes a Tactical input of the fight: Set Tactical AI, Set Stance, Start retreat, Cancel retreat, or Order. */
  onInput: (input: TacticalInput) => void;
  /** Makes a Tactical input for each Combatant of the Selection, e.g. Set Stance or the Order input of Cancel order. */
  onInputs: (inputs: readonly TacticalInput[]) => void;
  /** CSIM, End and replay: moves the slider to a time, in hundredths of a Time Unit. */
  onSeek: (time: number) => void;
  /** Given where the Tactical combat was set up on the screen itself, i.e. on the two simulators that have a setup. */
  trial?: TrialPanel | undefined;
  /** What the Tactics simulator or the Test suite screen puts in it; none in the Combat simulator. */
  tactics?: TacticsParts | undefined;
  /** MSCR: given while the Player plays a Mission. */
  mission?: MissionPanel | undefined;
  /** TREC, Flags: the part with the Flags of the Tactical combat, under what came of it. */
  flags?: ReactNode;
}) {
  const { state, trial, mission } = props;
  const knows = mission?.knows ?? null;
  const shown = props.shown ?? state;
  const combatant = shown?.combatants.find((item) => item.id === props.selected) ?? null;
  // CSIM, Fight, Selected Combatant: the Stance buttons and Cancel order act for each Combatant of the Selection.
  const group = shown === null ? [] : selectionCombatants(shown, props.selection);
  const ordered = group.filter((item) => item.order !== null);
  const reload = shown === null || combatant === null ? null : reloadButton(shown, combatant);
  // MSCR: the selected Combatant where they are an opponent, to whom the Player gives no order.
  const opponent = combatant !== null && isOpponentTo(knows, combatant.side) ? combatant : null;
  // CSIM, Log lines: whether the Tactical log part takes the whole height of the Combat panel.
  const { logExpanded, onLogExpanded: setLogExpanded } = props.sight;
  // The Tactical log is drawn anew only when what it shows changes, so what pressing a line does stays one function.
  const pressNow = useRef(props.onPressLine);
  pressNow.current = props.onPressLine;
  const pressLine = useCallback((line: LogLine) => {
    pressNow.current(line);
  }, []);
  const expandedClass = logExpanded ? ' combat-log-expanded' : '';
  const watched = props.tactics?.watched;
  // CSIM, End and replay: the fight is steered only where its latest moment shows; else the panel shows the replay.
  const live = state !== null && state.stage === 'fight' && shown === state && watched === undefined;
  return (
    <aside
      className={`combat-panel${state === null ? ' combat-panel-setup' : ''}${
        props.wide === true ? ' combat-panel-wide' : ''
      }${props.narrow && state !== null && state.stage !== 'placement' ? ' combat-panel-narrow' : ''}`}
      data-testid="combat-panel"
      aria-label="Combat panel"
    >
      {props.tactics !== undefined && state !== null && state.stage !== 'placement'
        ? props.tactics.tabs
        : null}
      {props.tactics !== undefined &&
      state !== null &&
      state.stage !== 'placement' &&
      props.tactics.tab !== null ? (
        props.tactics.tab
      ) : state === null || shown === null ? (
        <div data-testid="combat-setup">{props.setup}</div>
      ) : state.stage === 'placement' ? (
        <div data-testid="combat-placement">
          <section className="combat-panel-part" aria-label="Placement">
            <p className="combat-panel-phase" data-testid="combat-phase">
              Placement
            </p>
          </section>
          <Combatants
            state={state}
            mission={mission}
            selected={props.selected}
            doing={false}
            folded={props.sight.folded}
            onFold={props.sight.onFold}
            inSelection={props.selection.combatants}
            onSelect={props.onSelect}
          />
          <section
            className="combat-panel-part"
            aria-label="Selected Combatant"
            data-testid="combat-selected"
          >
            {combatant === null ? (
              <p className="combat-panel-line muted">No Combatant is selected.</p>
            ) : (
              <p className="combat-panel-line">
                <strong data-testid="combat-selected-name">{combatant.name}</strong>
                <span data-testid="combat-selected-facing"> · Facing {FACING_NAMES[combatant.facing]}</span>
                <span data-testid="combat-selected-weapon"> · {props.weaponName(combatant.weapon)}</span>
              </p>
            )}
            <div className="combat-panel-buttons">
              {(['left', 'right'] as const).map((side) => (
                <Button
                  key={side}
                  testId={`combat-rotate-${side}`}
                  sound="select"
                  keyHint={side === 'left' ? 'Left arrow' : 'Right arrow'}
                  disabledReason={combatant === null ? 'No Combatant is selected' : null}
                  onClick={() => {
                    props.onRotate(side);
                  }}
                >
                  Rotate {side}
                </Button>
              ))}
            </div>
            {/* Placement: its Attributes tell where it would serve best. */}
            {combatant === null ? null : (
              <ValueGrid testId="combat-attributes" values={attributeValues(combatant)} />
            )}
          </section>
          <section className="combat-panel-part" aria-label="Begin">
            <div className="combat-panel-buttons">
              <Button kind="primary" testId="combat-begin" onClick={props.onBegin}>
                Begin
              </Button>
              {mission === undefined ? null : <LeaveButton mission={mission} />}
              {trial === undefined ? null : (
                <>
                  <Button testId="combat-randomize" sound="select" onClick={trial.onRandomize}>
                    Randomize
                  </Button>
                  <Button testId="combat-back-to-setup" sound="back" onClick={trial.onDrop}>
                    Back to setup
                  </Button>
                </>
              )}
            </div>
          </section>
        </div>
      ) : (
        <div
          className={`${live ? 'combat-fight' : 'combat-ended'}${expandedClass}`}
          data-testid={live ? 'combat-fight' : state.stage === 'fight' ? 'combat-rewound' : 'combat-ended'}
        >
          {watched !== undefined ? (
            watched
          ) : state.stage !== 'ended' ? null : (
            <section className="combat-panel-part" aria-label="Combat outcome">
              <p className="combat-panel-phase" data-testid="combat-outcome">
                {outcomeLine(state)}
              </p>
              {SIDES.map((side) => (
                <p key={side} className="combat-panel-line" data-testid={`combat-shots-of-${side}`}>
                  {sideShotsLine(state, side)}
                </p>
              ))}
            </section>
          )}
          {/* End and replay: one slider for the fight and its replay, so that a drag of it goes on as the parts under it
              change. */}
          {watched !== undefined ? null : (
            <section className="combat-panel-part" aria-label="Replay" data-testid="combat-replay">
              <span
                className="slider combat-replay-slider"
                style={{ '--fill': sliderFill(shown.time, 0, Math.max(state.time, TICK)) } as CSSProperties}
              >
                <input
                  type="range"
                  aria-label="Time of the replay"
                  data-testid="combat-replay-slider"
                  min={0}
                  max={state.time}
                  step={TICK}
                  value={shown.time}
                  onChange={(event) => {
                    props.onSeek(Number(event.currentTarget.value));
                  }}
                />
              </span>
            </section>
          )}
          {props.flags}
          {live ? (
            <>
              <section className="combat-panel-part" aria-label="Sides">
                <PartHeading part="sides" name="Sides" sight={props.sight} />
                {(props.sight.partsFolded.sides ? [] : mission === undefined ? SIDES : LED).map((side) => (
                  <div key={side} className="combat-side-line" data-testid={`combat-side-line-${side}`}>
                    <div className="combat-side-head">
                      <h2 className="label">{SIDE_NAMES[side]}</h2>
                      <label className="inline">
                        <input
                          type="checkbox"
                          data-testid={`combat-ai-${side}`}
                          checked={state.aiOn[side]}
                          onChange={(event) => {
                            props.onInput({ kind: 'setTacticalAi', side, on: event.target.checked });
                            letGo(event);
                          }}
                        />
                        <span>AI plays this side</span>
                      </label>
                    </div>
                    <div className="combat-panel-buttons">
                      <StanceButtons
                        testId={`combat-side-stance-${side}`}
                        buttons={STANCE_BUTTONS}
                        disabledReason={null}
                        marked={(button) => sideStanceButtonMarked(state, side, button)}
                        onStance={({ stance, flank }) => {
                          props.onInput({
                            kind: 'setStance',
                            side,
                            stance,
                            ...(flank === null ? {} : { flank }),
                          });
                        }}
                      />
                      {/* The Player of a Mission has no use for them: they tell how the Tactical AI spreads Explosives. */}
                      {mission !== undefined || explosiveTokensLine(state, side) === null ? null : (
                        <span
                          className="combat-beside-buttons"
                          data-testid={`combat-explosive-tokens-${side}`}
                        >
                          {explosiveTokensLine(state, side)}
                        </span>
                      )}
                      {side !== 'agents' ? null : (
                        <Button
                          testId="combat-retreat"
                          onClick={() => {
                            props.onInput({ kind: state.retreating ? 'cancelRetreat' : 'startRetreat' });
                          }}
                        >
                          {state.retreating ? 'Cancel retreat' : 'Retreat'}
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </section>
              <Combatants
                state={state}
                mission={mission}
                selected={props.selected}
                doing
                narrow={props.narrow}
                folded={props.sight.folded}
                onFold={props.sight.onFold}
                inSelection={props.selection.combatants}
                onSelect={props.onSelect}
                onMenu={props.onMenu}
              />
              <section
                className="combat-panel-part"
                aria-label="Selected Combatant"
                data-testid="combat-selected"
              >
                <PartHeading
                  part="selected"
                  name="Selected Combatant"
                  note={combatant === null ? null : combatant.name}
                  sight={props.sight}
                />
                {props.sight.partsFolded.selected ? null : (
                  <>
                    {/* Orders by pointer: while the checkbox is off, a click on the Map view only selects. */}
                    <label
                      className="inline"
                      title="Whether a click on the Map view gives the selected Combatant a Tactical order"
                    >
                      <input
                        type="checkbox"
                        data-testid="combat-orders-by-pointer"
                        checked={props.sight.ordersByPointerOn}
                        onChange={(event) => {
                          props.sight.onOrdersByPointer(event.target.checked);
                          letGo(event);
                        }}
                      />
                      <span>Orders by pointer</span>
                    </label>
                    {opponent !== null ? (
                      <p className="combat-panel-line">
                        <strong data-testid="combat-selected-name">{opponent.name}</strong>
                        <span data-testid="combat-selected-weapon">
                          {' '}
                          · {props.weaponName(opponent.weapon)}
                        </span>
                      </p>
                    ) : (
                      <>
                        {combatant === null ? (
                          <p className="combat-panel-line muted">No Combatant is selected.</p>
                        ) : (
                          <>
                            <p className="combat-panel-line">
                              <strong data-testid="combat-selected-name">{combatant.name}</strong>
                              <span data-testid="combat-selected-weapon">
                                {' '}
                                · {props.weaponName(combatant.weapon)}
                              </span>
                              <span data-testid="combat-selected-raised">
                                {' '}
                                · {weaponStateLine(combatant)}
                              </span>
                              {/* "Kneeling" while it is, and its Lean, e.g. "Lean east". */}
                              {bodyLines(combatant).length === 0 ? null : (
                                <span data-testid="combat-selected-body">
                                  {' '}
                                  · {bodyLines(combatant).join(' · ')}
                                </span>
                              )}
                            </p>
                            {/* What the Magazine of its weapon still holds, and the Reload, which is given at once. */}
                            <div className="combat-panel-buttons">
                              <Button
                                testId="combat-reload"
                                tooltip={reload?.tooltip}
                                disabledReason={reload?.disabledReason ?? null}
                                onClick={() => {
                                  props.onInput({
                                    kind: 'order',
                                    combatant: combatant.id,
                                    order: { kind: 'reload' },
                                  });
                                }}
                              >
                                {reload?.label}
                              </Button>
                              {magazineLine(combatant) === null ? null : (
                                <span
                                  className="combat-beside-buttons"
                                  data-testid="combat-selected-magazine"
                                >
                                  {magazineLine(combatant)}
                                </span>
                              )}
                            </div>
                            {/* The Spread of its weapon while that is settled on a target, and its Unsteadiness above 1. */}
                            {steadinessLine(combatant, props.sight.unsteadiness) === null ? null : (
                              <p className="combat-panel-line" data-testid="combat-selected-steadiness">
                                {steadinessLine(combatant, props.sight.unsteadiness)}
                              </p>
                            )}
                            <p className="combat-panel-line" data-testid="combat-selected-order">
                              {orderLine(state, combatant)}
                              {props.waitingUseExplosiveLine === null
                                ? null
                                : ` ${props.waitingUseExplosiveLine}`}
                            </p>
                            {/* Its Job, with the Plan of its Fire team. */}
                            {jobLine(state, combatant) === null ? null : (
                              <p className="combat-panel-line" data-testid="combat-selected-job">
                                {jobLine(state, combatant)}
                              </p>
                            )}
                            {/* Its Time left, in a Turn-based Tactical combat. */}
                            {timeLeftOfWholeLine(state, combatant) === null ? null : (
                              <p className="combat-panel-line num" data-testid="combat-selected-time-left">
                                {timeLeftOfWholeLine(state, combatant)}
                              </p>
                            )}
                            {/* While the Selection holds more Combatants, a line says how many. */}
                            {moreSelectedLine(group.length - 1) === null ? null : (
                              <p className="combat-panel-line" data-testid="combat-selected-more">
                                {moreSelectedLine(group.length - 1)}
                              </p>
                            )}
                          </>
                        )}
                        <div className="combat-panel-buttons">
                          <StanceButtons
                            testId="combat-stance"
                            buttons={STANCE_BUTTONS}
                            disabledReason={
                              combatant === null
                                ? 'No Combatant is selected'
                                : ableToFight(combatant)
                                  ? null
                                  : `${combatant.name} is not Able to fight`
                            }
                            // The Stance in force is marked where every Combatant of the Selection has it.
                            marked={(button) =>
                              group.length > 0 && group.every((item) => stanceButtonMarked(item, button))
                            }
                            onStance={({ stance, flank }) => {
                              const input = stanceInput(group, stance, flank === null ? {} : { flank });
                              if (input !== null) {
                                props.onInput(input);
                              }
                            }}
                          />
                          <Button
                            testId="combat-cancel-order"
                            sound="select"
                            disabledReason={
                              combatant === null
                                ? 'No Combatant is selected'
                                : ordered.length > 0
                                  ? null
                                  : group.length > 1
                                    ? 'No Combatant of the Selection has a Tactical order'
                                    : `${combatant.name} has no Tactical order`
                            }
                            onClick={() => {
                              props.onInputs(
                                ordered.map((item) => ({ kind: 'order', combatant: item.id, order: null })),
                              );
                            }}
                          >
                            Cancel order
                          </Button>
                        </div>
                        {/* The Stances that name a Tile, each marked for the pointer. */}
                        {combatant === null ? null : (
                          <div className="combat-panel-buttons" data-testid="combat-stance-marks">
                            {stanceMarkButtons(combatant, props.sight.stanceMarked).map((button) => (
                              <Button
                                key={button.stance}
                                testId={`combat-stance-mark-${button.stance}`}
                                // SOUNDS: a mark only selects.
                                sound="select"
                                className={button.marked ? 'combat-marked' : ''}
                                tooltip={button.tooltip}
                                disabledReason={button.disabledReason}
                                onClick={() => {
                                  props.sight.onStanceMark(button.stance);
                                }}
                              >
                                {button.label}
                              </Button>
                            ))}
                          </div>
                        )}
                        {/* The Step type that a Go to by pointer names: the button of the one in force is marked. */}
                        <div className="combat-panel-buttons">
                          {STEP_TYPE_BUTTONS.map(({ stepType, label }) => (
                            <Button
                              key={stepType}
                              testId={`combat-step-type-${stepType}`}
                              sound="select"
                              className={props.sight.stepType === stepType ? 'combat-marked' : ''}
                              tooltip={`A Go to given by pointer names the ${label}`}
                              onClick={() => {
                                props.sight.onStepType(stepType);
                              }}
                            >
                              {label}
                            </Button>
                          ))}
                        </div>
                        {combatant === null ? null : (
                          <>
                            {/* The Shot type that a Shoot by pointer names, of those the Weapon handling offers, or a Strike. */}
                            <div className="combat-panel-buttons" data-testid="combat-shot-types">
                              {shotTypeButtons(combatant).map(({ shotType, label, tooltip }) => (
                                <Button
                                  key={shotType}
                                  testId={`combat-shot-type-${shotType}`}
                                  sound="select"
                                  className={
                                    props.sight.shotType === shotType && !props.sight.strikeMarked
                                      ? 'combat-marked'
                                      : ''
                                  }
                                  tooltip={tooltip}
                                  onClick={() => {
                                    props.sight.onShotType(shotType);
                                  }}
                                >
                                  {label}
                                </Button>
                              ))}
                              <Button
                                testId="combat-strike"
                                sound="select"
                                className={
                                  props.sight.strikeMarked || !mayShoot(combatant) ? 'combat-marked' : ''
                                }
                                tooltip={strikeTooltip(state)}
                                onClick={props.sight.onStrikeMark}
                              >
                                Strike
                              </Button>
                            </div>
                            {/* The body of the Combatant: each button gives it the Face with the rest as it is. */}
                            <div className="combat-panel-buttons" data-testid="combat-body">
                              {bodyButtons(
                                combatant,
                                props.sight.ownOutlook,
                                state.turn === null ? null : state.rules,
                              ).map((button) => (
                                <Button
                                  key={button.key}
                                  testId={`combat-body-${button.key}`}
                                  className={button.marked ? 'combat-marked' : ''}
                                  tooltip={button.tooltip}
                                  disabledReason={button.disabledReason}
                                  onClick={() => {
                                    props.onInput(button.input);
                                  }}
                                >
                                  {button.label}
                                </Button>
                              ))}
                            </div>
                            {/* The Explosives the Combatant carries, each marked for a Use explosive by pointer. */}
                            {explosiveButtons(state, combatant, props.sight.explosiveMarked).length ===
                            0 ? null : (
                              <div className="combat-panel-buttons" data-testid="combat-explosive-buttons">
                                {explosiveButtons(state, combatant, props.sight.explosiveMarked).map(
                                  (button) => (
                                    <Button
                                      key={button.explosive}
                                      testId={`combat-explosive-button-${button.explosive}`}
                                      // SOUNDS: a mark only selects.
                                      sound="select"
                                      className={button.marked ? 'combat-marked' : ''}
                                      tooltip={button.tooltip}
                                      disabledReason={button.disabledReason}
                                      onClick={() => {
                                        props.sight.onExplosiveMark(button.explosive);
                                      }}
                                    >
                                      {button.label}
                                    </Button>
                                  ),
                                )}
                              </div>
                            )}
                          </>
                        )}
                      </>
                    )}
                  </>
                )}
              </section>
              <StrainAndAttributes state={state} combatant={combatant} sight={props.sight} knows={knows} />
              <SightPart sight={props.sight} knows={knows} />
              <Readouts
                combatant={combatant}
                goTo={props.goToReadout}
                blast={props.blastReadout}
                outlook={props.outlookReadout}
                outlookHeading={props.outlookHeading}
                rejection={props.rejection}
              />
              <TacticalLog
                lines={props.logLines}
                marked={null}
                shownTime={null}
                pressed={props.pressedLine}
                onPress={pressLine}
                expanded={logExpanded}
                onExpand={setLogExpanded}
              />
              <section className="combat-panel-part combat-panel-end" aria-label="End">
                <div className="combat-panel-buttons">
                  {mission === undefined ? null : <LeaveButton mission={mission} />}
                  {trial === undefined ? null : <EndButton trial={trial} />}
                </div>
              </section>
            </>
          ) : (
            <>
              <Combatants
                state={shown}
                mission={mission}
                selected={props.selected}
                doing
                narrow={props.narrow}
                folded={props.sight.folded}
                onFold={props.sight.onFold}
                inSelection={props.selection.combatants}
                onSelect={props.onSelect}
                onMenu={props.onMenu}
              />
              <StrainAndAttributes state={shown} combatant={combatant} sight={props.sight} knows={knows} />
              <SightPart sight={props.sight} knows={knows} />
              <Readouts
                combatant={combatant}
                goTo={null}
                blast={null}
                outlook={props.outlookReadout}
                outlookHeading={props.outlookHeading}
                rejection={null}
              />
              <TacticalLog
                lines={props.logLines}
                marked={markedLine(props.logLines, shown.time)}
                shownTime={shown.time}
                pressed={props.pressedLine}
                onPress={pressLine}
                expanded={logExpanded}
                onExpand={setLogExpanded}
              />
              {watched !== undefined ? null : (
                <section className="combat-panel-part combat-panel-end" aria-label="End">
                  <div className="combat-panel-buttons">
                    {mission !== undefined ? (
                      state.stage === 'ended' ? (
                        <Button kind="primary" testId="mission-continue" onClick={mission.onLeave}>
                          Continue
                        </Button>
                      ) : (
                        <LeaveButton mission={mission} />
                      )
                    ) : trial === undefined ? null : state.stage === 'ended' ? (
                      <Button kind="primary" testId="combat-new" onClick={trial.onDrop}>
                        New combat
                      </Button>
                    ) : (
                      <EndButton trial={trial} />
                    )}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}
    </aside>
  );
}
