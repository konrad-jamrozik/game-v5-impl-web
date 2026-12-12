/**
 * CSIM2, Combat panel: the panel at the right side of the Map view on which a Tactical combat is set up, placed,
 * followed and steered as it runs, and watched again. It shows one of four parts, after how far the Tactical combat
 * has come: the setup, Placement, the fight, or its end. It draws what the Combat simulator V2 hands it and reports
 * what the Game designer asks for; what it reads is decided in `combat-v2/combat-model.ts`, and the rules are those of
 * `session.combatSimulator`.
 */
import { memo, useCallback, useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import {
  EXPLOSIVES_CARRIED_MAX,
  FACING_NAMES,
  SIDES,
  SIDE_NAMES,
  TICK,
  type AttributeProfileGdr,
  type CombatSimulatorContent,
  type Explosive,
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
import { agentRowsOfTeam, enemyRowsOfSite } from '../combat-simulator.ts';
import {
  BLAST_HELP,
  INVALID_MAP_LINE,
  OUTLOOK_HELP,
  SCORE_HELP_PARTS,
  SCORE_HELP_TERMS,
  SCORE_HELP_TERMS_TITLE,
  SCORE_HELP_TITLE,
  SCORE_TERMS,
  AIM_LINES_KEY,
  SIGHT_LINES_KEY,
  SPREAD_CONE_KEY,
  STANCE_BUTTONS,
  STEP_TYPE_BUTTONS,
  TILE_SCORES_KEY,
  SIGHT_CHOICES,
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
  explosiveCount,
  explosiveCountOfText,
  healthLine,
  isPathfinder,
  markedLine,
  orderLine,
  outcomeLine,
  sideShotsLine,
  explosiveTokensLine,
  sideStanceButtonMarked,
  moreSelectedLine,
  selectionCombatants,
  stanceButtonMarked,
  stanceLine,
  weaponStateLine,
  withExplosiveCount,
  type BlastReadout,
  type ExplosivesSetup,
  type LogLine,
  type RotateSide,
  type ScoreTerm,
  type Selection,
  type TeamsSetup,
  type SightChoice,
  EXPOSURE_SYMBOLS_KEY,
  HEALTH_BARS_KEY,
  GO_TO_CHOICES,
  GO_TO_MARKS_KEY,
  NAMES_KEY,
  TASK_SYMBOLS_KEY,
  sideHeading,
  type GoToChoice,
  type ScoreBar,
} from '../combat-v2/combat-model.ts';
import { STRAIN_BARS_KEY, heldBackTag } from '../combat-v2/held-back.ts';
import {
  CONTACTS_KEY,
  KNOWLEDGE_CHOICES,
  KNOWLEDGE_KEY,
  type KnowledgeChoice,
} from '../combat-v2/known-view.ts';
import {
  attributeValues,
  knownLine,
  strainBars,
  strainValues,
  type StrainValue,
} from '../combat-v2/strain-lines.ts';
import { sliderFill } from '../slider.ts';
import { Button } from '../ui.tsx';
import { HelpNote, type HelpSymbol } from './HelpNote.tsx';
import { TeamSides } from './TeamSides.tsx';

/** A field that takes the keys of the screen once it is used, so it gives them back when its value is chosen. */
const letGo = (event: { readonly currentTarget: HTMLElement }): void => {
  event.currentTarget.blur();
};

/**
 * CSIM2, Setup, Explosives: the line under the rows of a side: a number field for each Explosive of the Game build, in
 * their order, each named by its `name` and holding a whole number from 0 to 9: how many of it each Combatant of that
 * side carries.
 */
function ExplosiveFields(props: {
  side: Side;
  explosives: readonly Explosive[];
  carried: ExplosivesSetup;
  onCarried: (carried: ExplosivesSetup) => void;
}) {
  const { side } = props;
  return props.explosives.length === 0 ? null : (
    <div className="combat-explosives" data-testid={`combat-explosives-${side}`}>
      {props.explosives.map((explosive) => (
        <label key={explosive.id} className="combat-explosive">
          <span className="label">{explosive.name}</span>
          <input
            className="combat-explosive-count"
            type="number"
            min={0}
            max={EXPLOSIVES_CARRIED_MAX}
            step={1}
            title={`How many of the ${explosive.name} each Combatant of the ${SIDE_NAMES[side]} carries`}
            data-testid={`combat-explosive-${side}-${explosive.id}`}
            value={explosiveCount(props.carried, side, explosive)}
            onChange={(event) => {
              props.onCarried(
                withExplosiveCount(
                  props.carried,
                  side,
                  explosive.id,
                  explosiveCountOfText(event.target.value),
                ),
              );
            }}
          />
        </label>
      ))}
    </div>
  );
}

/** CSIM2, Setup: the Seed field and the Plain view checkbox, which the Drill tab of the Tactics simulator also has. */
export function SeedPart(props: {
  seed: string;
  onSeed: (seed: string) => void;
  plainViewOn: boolean;
  onPlainView: (on: boolean) => void;
}) {
  return (
    <section className="combat-panel-part" aria-label="Seed">
      <label className="combat-seed">
        <span className="label">Seed</span>
        <input
          type="text"
          data-testid="combat-seed"
          value={props.seed}
          onChange={(event) => {
            props.onSeed(event.target.value);
          }}
        />
      </label>
      <label
        className="inline"
        title="Nothing is hidden from either side: each knows throughout where every Combatant of the other is"
      >
        <input
          type="checkbox"
          data-testid="combat-plain-view"
          checked={props.plainViewOn}
          onChange={(event) => {
            props.onPlainView(event.target.checked);
            letGo(event);
          }}
        />
        <span>Plain view</span>
      </label>
    </section>
  );
}

/**
 * CSIM2, Setup: who fights: the two teams as the Teams pane of the Combat simulator holds them, with the Attributes of
 * each Combatant, the seed, and whether the Tactical combat is in Plain view.
 */
function Setup(props: {
  content: CombatSimulatorContent;
  weapons: CombatSimulatorContent['weapons'];
  enemyArchetypes: CombatSimulatorContent['enemyArchetypes'];
  teams: TeamsSetup;
  explosives: readonly Explosive[];
  carried: ExplosivesSetup;
  onCarried: (carried: ExplosivesSetup) => void;
  profiles: readonly AttributeProfileGdr[];
  seed: string;
  plainViewOn: boolean;
  mapValid: boolean;
  message: string | null;
  onTeams: (teams: TeamsSetup) => void;
  onSeed: (seed: string) => void;
  onPlainView: (on: boolean) => void;
  onPlace: () => void;
}) {
  const { content, teams } = props;
  // While the Combat map shown is not valid, its line stands above Place; otherwise the message of a rejection does.
  const line = props.mapValid ? props.message : INVALID_MAP_LINE;
  return (
    <>
      <section className="combat-panel-part combat-setup-teams" aria-label="Teams">
        <TeamSides
          content={content}
          weapons={props.weapons}
          enemyArchetypes={props.enemyArchetypes}
          team={teams.team}
          site={teams.site}
          agents={teams.agents}
          enemies={teams.enemies}
          onTeam={(team) => {
            props.onTeams({ ...teams, team, agents: agentRowsOfTeam(content, team) });
          }}
          onSite={(site) => {
            props.onTeams({ ...teams, site, enemies: enemyRowsOfSite(content, site) });
          }}
          onAgents={(agents) => {
            props.onTeams({ ...teams, agents });
          }}
          onEnemies={(enemies) => {
            props.onTeams({ ...teams, enemies });
          }}
          profiles={props.profiles}
          underAgents={
            <ExplosiveFields
              side="agents"
              explosives={props.explosives}
              carried={props.carried}
              onCarried={props.onCarried}
            />
          }
          underEnemies={
            <ExplosiveFields
              side="enemies"
              explosives={props.explosives}
              carried={props.carried}
              onCarried={props.onCarried}
            />
          }
        />
      </section>
      <SeedPart
        seed={props.seed}
        onSeed={props.onSeed}
        plainViewOn={props.plainViewOn}
        onPlainView={props.onPlainView}
      />
      <section className="combat-panel-part" aria-label="Place">
        {line === null ? null : (
          <p className="combat-panel-line tone-warning" data-testid="combat-setup-message">
            {line}
          </p>
        )}
        <div className="combat-panel-buttons">
          <Button
            kind="primary"
            testId="combat-place"
            disabledReason={props.mapValid ? null : 'This Combat map is not valid'}
            onClick={props.onPlace}
          >
            Place
          </Button>
        </div>
      </section>
    </>
  );
}

/** CSIM2, Tile scores, Help: the terms of the Tile score, which stand in the note without a symbol. */
const SCORE_HELP_SYMBOLS: readonly HelpSymbol[] = SCORE_HELP_TERMS.map((term) => ({
  symbol: null,
  accent: false,
  ...term,
}));

/** CSIM2, Fight: the parts of the Combat panel, other than the rows of a side, that their heading folds away. */
export type FoldedPart = 'sides' | 'selected' | 'strain';

/** CSIM2, Fight: the heading of a part, a button with an arrow that folds the part away and shows it again. */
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
 * CSIM2, Fight, Combatants: every Combatant, the Agents' side first, with its current health over its effective max
 * health, its current armor while it has any, and, in the fight, what it does, its Stance, and its Task or what holds
 * it back, or what it is when it is not Able to fight.
 */
function Combatants(props: {
  state: TacticalCombatState;
  selected: string | null;
  /** Whether a row reads what its Combatant does and its Stance, as it does from the fight on. */
  doing: boolean;
  /** CSIM2, Fight, Panel width: in a narrow Combat panel a row holds only the name, the health, and the Task. */
  narrow?: boolean;
  /** Which sides have their rows folded away, and what a press of the heading of a side asks for. */
  folded: Readonly<Record<Side, boolean>>;
  onFold: (side: Side, folded: boolean) => void;
  /** The Combatants of the Selection, whose rows are marked. */
  inSelection: readonly string[];
  /** Pressing a row selects its Combatant; with the Shift key held it adds it to the Selection or takes it out. */
  onSelect: (id: string, shift: boolean) => void;
}) {
  const { state } = props;
  return (
    <section className="combat-panel-part" aria-label="Combatants">
      {combatantsBySide(state).map(({ side, combatants }) => (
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
              {sideHeading(state, side, props.folded[side])}
            </button>
          </h2>
          {(props.folded[side] ? [] : combatants).map((combatant) => {
            const chosen = props.selected === combatant.id;
            const joined = !chosen && props.inSelection.includes(combatant.id);
            const armor = armorLine(combatant);
            const condition = conditionLine(combatant);
            const tag = taskTag(combatant);
            const held = heldBackTag(combatant);
            const pathfinder = isPathfinder(state, combatant);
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
              >
                <span className="combat-row-name">{combatant.name}</span>
                <span className="combat-row-health num" data-testid={`combat-health-${combatant.id}`}>
                  {healthLine(combatant)}
                  {armor === null ? null : <span className="combat-row-armor"> {armor}</span>}
                </span>
                {condition !== null ? (
                  <span className="combat-row-doing" data-testid={`combat-doing-${combatant.id}`}>
                    {condition}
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
                    {/* Its Task follows, in Accent for a Combatant that has not made its move of the Bound, or in its place
                        what holds the Combatant back, e.g. "Ducking". "Winded" marks one that is, and "Pathfinder" the
                        Pathfinder of its side. */}
                    <span className="combat-row-tactician" data-testid={`combat-tactician-${combatant.id}`}>
                      {held !== null ? (
                        <span className={`tone-${held.tone}`}>{held.text}</span>
                      ) : tag === null ? null : (
                        <span className={tag.moveToMake ? 'combat-move-to-make' : undefined}>{tag.text}</span>
                      )}
                      {combatant.winded ? `${held === null && tag === null ? '' : ' · '}Winded` : null}
                      {(held !== null || tag !== null || combatant.winded) && pathfinder ? ' · ' : null}
                      {pathfinder ? 'Pathfinder' : null}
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

/** CSIM2, Fight, Strain and Attributes: values in columns, each with its tooltip. */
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
 * CSIM2, Fight, Strain and Attributes: what the fight has done to the selected Combatant besides wounding it, its
 * twelve Attributes, and what the other side knows of it.
 */
function StrainAndAttributes(props: {
  state: TacticalCombatState;
  combatant: TacticalCombatant | null;
  sight: SightControls;
}) {
  const { state, combatant, sight } = props;
  const strain = sight.strain?.find((item) => item.combatant === combatant?.id) ?? null;
  const known = combatant === null ? null : knownLine(state, combatant);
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

/** CSIM2, Fight: the five buttons of a Stance, for one Combatant or for a side. */
function StanceButtons(props: {
  testId: string;
  disabledReason: string | null;
  marked: (stance: Stance | null) => boolean;
  onStance: (stance: Stance | null) => void;
}) {
  return (
    <>
      {STANCE_BUTTONS.map(({ stance, label }) => (
        <Button
          key={label}
          testId={`${props.testId}-${stance ?? 'ai'}`}
          sound="select"
          className={props.marked(stance) ? 'combat-marked' : ''}
          disabledReason={props.disabledReason}
          onClick={() => {
            props.onStance(stance);
          }}
        >
          {label}
        </Button>
      ))}
    </>
  );
}

/**
 * CSIM2, Log lines: the lines of the Tactical log, the latest first, each in the colour of what it tells. In the
 * fight the latest is kept in view; at the end the last line at or before the time of the slider has an Accent bar
 * and is kept in view, and the lines after that time are faded. Pressing a line marks the Combatants it names, and
 * at the end moves the slider to its time too. The button in the head gives the part the whole Combat panel.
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

/** What the Tile scores part and the Sight part hold, and what their fields ask for. */
export interface SightControls {
  readonly tileScoresOn: boolean;
  readonly scoreTerm: ScoreTerm;
  /** CSIM2, Tile scores: the "Whole Combat map" checkbox. */
  readonly scoresWhole: boolean;
  readonly onScoresWhole: (on: boolean) => void;
  /** CSIM2, Tile scores, Bounding: why the selected Combatant weighs the Tiles it does; null while none are shown. */
  readonly boundingReadout: string | null;
  /** CSIM2, Tile scores, Readout: the line of the Candidate Tile under the pointer; null where there is none. */
  readonly scoreReadout: string | null;
  readonly sightOf: SightChoice;
  readonly sightLinesOn: boolean;
  readonly aimLinesOn: boolean;
  readonly spreadConeOn: boolean;
  /** CSIM2, Tile scores, Bars: the rows under the readout; null where there is no readout. */
  readonly scoreBars: readonly ScoreBar[] | null;
  /** CSIM2, Orders by pointer: the checkbox. */
  readonly ordersByPointerOn: boolean;
  readonly onOrdersByPointer: (on: boolean) => void;
  /** CSIM2, Fight, Selected Combatant: the Step type that a Go to by pointer names, and what its buttons ask for. */
  readonly stepType: StepType;
  readonly onStepType: (stepType: StepType) => void;
  /** CSIM2, Fight, Selected Combatant: the Shot type that a Shoot by pointer names, and what its buttons ask for. */
  readonly shotType: ShotType;
  readonly onShotType: (shotType: ShotType) => void;
  /**
   * CSIM2, Fight, Selected Combatant: whether Strike is marked in place of a Shot type, and what its button asks for.
   */
  readonly strikeMarked: boolean;
  readonly onStrikeMark: () => void;
  /**
   * CSIM2, Fight, Selected Combatant: the Explosive marked for a Use explosive by pointer, or null, and what the button of an
   * Explosive that is not set asks for: the mark, or to take it away.
   */
  readonly explosiveMarked: string | null;
  readonly onExplosiveMark: (explosive: string) => void;
  /** CSIM2, Fight, Selected Combatant: the Unsteadiness of the selected Combatant; null where it is not known. */
  readonly unsteadiness: number | null;
  /**
   * CSIM2, Fight, Selected Combatant: the outlook of the selected Combatant on its own Tile, by which a Lean button
   * is disabled; null where it is not known.
   */
  readonly ownOutlook: TacticalOutlook | null;
  /** CSIM2, Fight, Combatants: which sides have their rows folded away. */
  readonly folded: Readonly<Record<Side, boolean>>;
  readonly onFold: (side: Side, folded: boolean) => void;
  /** CSIM2, Fight: which of the parts with a heading of their own are folded away. */
  readonly partsFolded: Readonly<Record<FoldedPart, boolean>>;
  readonly onPartFold: (part: FoldedPart, folded: boolean) => void;
  /**
   * CSIM2, Fight, Strain and Attributes: what `getTacticalStrain` gives for the state shown; null where it is not
   * asked.
   */
  readonly strain: readonly TacticalStrain[] | null;
  /** CSIM2, What each side knows: the Show select and the Contacts checkbox. */
  readonly knowledge: KnowledgeChoice;
  readonly onKnowledge: (choice: KnowledgeChoice) => void;
  readonly contactsOn: boolean;
  readonly onContacts: (on: boolean) => void;
  /** CSIM2, Symbols: the checkboxes and the select. */
  readonly strainBarsOn: boolean;
  readonly onStrainBars: (on: boolean) => void;
  readonly taskSymbolsOn: boolean;
  readonly exposureSymbolsOn: boolean;
  readonly goToMarks: GoToChoice;
  readonly onTaskSymbols: (on: boolean) => void;
  readonly onExposureSymbols: (on: boolean) => void;
  readonly healthBarsOn: boolean;
  readonly onHealthBars: (on: boolean) => void;
  readonly namesOn: boolean;
  readonly onNames: (on: boolean) => void;
  /** CSIM2, Log lines: whether the Tactical log part is expanded. */
  readonly logExpanded: boolean;
  readonly onLogExpanded: (expanded: boolean) => void;
  readonly onGoToMarks: (choice: GoToChoice) => void;
  readonly onTileScores: (on: boolean) => void;
  readonly onScoreTerm: (term: ScoreTerm) => void;
  readonly onSightOf: (choice: SightChoice) => void;
  readonly onSightLines: (on: boolean) => void;
  readonly onAimLines: (on: boolean) => void;
  readonly onSpreadCone: (on: boolean) => void;
  /** TSIM, Tactics panel, Fight: what the Sight part of the Tactics simulator also holds; none elsewhere. */
  readonly moreSight?: ReactNode;
}

/**
 * TSIM, Tactics panel: what the Tactics simulator puts in the Combat panel: the setup in place of that of the Combat
 * simulator V2, the tabs that stand at its top in the fight and at the end, and what a tab other than Fight shows in
 * place of the parts of the fight or the end, or null while the Fight tab shows.
 */
export interface TacticsParts {
  readonly setup: ReactNode;
  readonly tabs: ReactNode;
  readonly tab: ReactNode | null;
}

/** CSIM2, Tile scores, and Sight: the two parts, which the fight and the end both hold. */
function TileScoresAndSight(props: { sight: SightControls; combatant: TacticalCombatant | null }) {
  const { sight, combatant } = props;
  return (
    <>
      <section className="combat-panel-part" aria-label="Tile scores">
        <div className="combat-panel-fields">
          <label
            className="inline"
            title={`Show the Tile scores of the selected Combatant (${TILE_SCORES_KEY})`}
          >
            <input
              type="checkbox"
              data-testid="combat-tile-scores"
              checked={sight.tileScoresOn}
              onChange={(event) => {
                sight.onTileScores(event.target.checked);
                letGo(event);
              }}
            />
            <span>Tile scores</span>
            <kbd>{TILE_SCORES_KEY}</kbd>
          </label>
          <select
            aria-label="What of the Tile scores is shown"
            data-testid="combat-score-term"
            value={sight.scoreTerm}
            onChange={(event) => {
              sight.onScoreTerm(event.target.value as ScoreTerm);
              letGo(event);
            }}
          >
            {SCORE_TERMS.map(({ term, label }) => (
              <option key={term} value={term}>
                {label}
              </option>
            ))}
          </select>
          <label
            className="inline"
            title="Show the Tile scores on every Tile the selected Combatant can walk to, not only on those in its reach"
          >
            <input
              type="checkbox"
              data-testid="combat-score-whole"
              checked={sight.scoresWhole}
              onChange={(event) => {
                sight.onScoresWhole(event.target.checked);
                letGo(event);
              }}
            />
            <span>Whole Combat map</span>
          </label>
          {/* Tile scores, Help: in the upper right corner of the part. */}
          <span className="score-help">
            <HelpNote
              title={SCORE_HELP_TITLE}
              parts={SCORE_HELP_PARTS}
              symbolsTitle={SCORE_HELP_TERMS_TITLE}
              symbols={SCORE_HELP_SYMBOLS}
              testId="combat-score-help"
            />
          </span>
        </div>
        {!sight.tileScoresOn || sight.boundingReadout === null ? null : (
          <p className="combat-panel-line secondary" data-testid="combat-score-bounding">
            {sight.boundingReadout}
          </p>
        )}
        {!sight.tileScoresOn ? null : (
          <p className="combat-panel-line secondary" data-testid="combat-score-readout">
            {combatant !== null && !ableToFight(combatant)
              ? `${combatant.name} is not Able to fight, so it has no Tile scores.`
              : sight.scoreReadout}
          </p>
        )}
        {/* Tile scores, Bars: one row each for the Tile score and its terms, with a bar that shows how great it is. */}
        {!sight.tileScoresOn || sight.scoreBars === null ? null : (
          <div className="score-bars" data-testid="combat-score-bars">
            {sight.scoreBars.map((bar) => (
              <div key={bar.key} className="score-bar-row" data-testid={`combat-score-bar-${bar.key}`}>
                <span className="score-bar-name" title={bar.explain}>
                  {bar.name}
                </span>
                <span className="score-bar-value num" title={bar.explain}>
                  {bar.value}
                </span>
                <span className="score-bar score-bar-middle">
                  <span
                    className="score-bar-fill"
                    style={{ left: `${bar.from}%`, width: `${bar.width}%`, background: bar.colour }}
                  />
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="combat-panel-part" aria-label="Sight">
        <div className="combat-panel-fields">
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
            title={`Whose Line of sight is shaded: the Tiles it has in sight (${LINE_OF_SIGHT_KEY})`}
          >
            <span>Line of sight</span>
            <kbd>{LINE_OF_SIGHT_KEY}</kbd>
            <select
              data-testid="combat-sight-of"
              value={sight.sightOf}
              onChange={(event) => {
                sight.onSightOf(event.target.value as SightChoice);
                letGo(event);
              }}
            >
              {SIGHT_CHOICES.map(({ choice, label }) => (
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
            title={`Draw the line of each Aim to its Aim point, and the two lines beside it that open by the Spread (${AIM_LINES_KEY})`}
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
            title={`Draw the Spread cone of the selected Combatant, with the Spread and the Hit chance of its shot (${SPREAD_CONE_KEY})`}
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
            <span>Spread cone</span>
            <kbd>{SPREAD_CONE_KEY}</kbd>
          </label>
          {sight.moreSight ?? null}
        </div>
      </section>
      <section className="combat-panel-part" aria-label="Symbols">
        <div className="combat-panel-fields">
          <label
            className="inline"
            title={`Show over each Combatant the symbol of its Task, or of what holds it back (${TASK_SYMBOLS_KEY})`}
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
            title={`Show a bar for the health and the armor of each Combatant (${HEALTH_BARS_KEY})`}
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
            title={`Show under each Combatant a bar for its Energy, its Morale, its Suppression, and its Stun, each while it tells something (${STRAIN_BARS_KEY})`}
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
          <label className="inline" title={`Show the name of every Combatant under it (${NAMES_KEY})`}>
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
            title={`What of the Go to of every Combatant the floor shows (${GO_TO_MARKS_KEY})`}
          >
            <span>Go to marks</span>
            <kbd>{GO_TO_MARKS_KEY}</kbd>
            <select
              data-testid="combat-go-to-marks"
              value={sight.goToMarks}
              onChange={(event) => {
                sight.onGoToMarks(event.target.value as GoToChoice);
                letGo(event);
              }}
            >
              {GO_TO_CHOICES.map(({ choice, label }) => (
                <option key={choice} value={choice}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>
    </>
  );
}

/** CSIM2, Orders by pointer: the lines of the outlook, and above them the line of the Path and that of a rejection. */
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

export function CombatPanel(props: {
  /** CSIM2, Setup: what the rows are filled from, with the Weapons and the EnemyArchetypes their selects offer. */
  content: CombatSimulatorContent;
  weapons: CombatSimulatorContent['weapons'];
  enemyArchetypes: CombatSimulatorContent['enemyArchetypes'];
  teams: TeamsSetup;
  /** CSIM2, Setup, Explosives: the Explosives of the Game build, what their fields hold, and a change of one. */
  explosives: readonly Explosive[];
  carried: ExplosivesSetup;
  onCarried: (carried: ExplosivesSetup) => void;
  /** CSIM2, Setup, Attributes: the Attribute profiles of the Game build. */
  profiles: readonly AttributeProfileGdr[];
  seed: string;
  /** CSIM2, Setup, Plain view: the checkbox. */
  plainViewOn: boolean;
  onPlainView: (on: boolean) => void;
  /** The Tactical combat under way or ended, as it stands, or null while the setup shows. */
  state: TacticalCombatState | null;
  /** The state shown: that one, or at the end the one it had at the time of the slider. */
  shown: TacticalCombatState | null;
  /** The lines of the Tactical log of `state`. */
  logLines: readonly LogLine[];
  /** CSIM2, Log lines: the place of the pressed line, and what pressing a line does. */
  pressedLine: number | null;
  onPressLine: (line: LogLine) => void;
  selected: string | null;
  /** The name of a Weapon, by its identifier. */
  weaponName: (weapon: string) => string;
  mapValid: boolean;
  message: string | null;
  /** CSIM2, Orders by pointer: the message of the rejection of a Tactical input, which stands among the readouts. */
  rejection: string | null;
  /** CSIM2, Orders by pointer: the Selection, of which `selected` is the selected Combatant. */
  selection: Selection;
  /** CSIM2, Orders by pointer, Set: the Use explosive a set by pointer waits to give the selected Combatant, e.g. "then C4 charge". */
  waitingUseExplosiveLine: string | null;
  goToReadout: string | null;
  /** CSIM2, Orders by pointer, Blast: the readout of the Blast of the marked Explosive; null while none is marked. */
  blastReadout: BlastReadout | null;
  outlookReadout: readonly string[] | null;
  outlookHeading: string | null;
  narrow: boolean;
  sight: SightControls;
  onTeams: (teams: TeamsSetup) => void;
  onSeed: (seed: string) => void;
  onPlace: () => void;
  onSelect: (id: string, shift: boolean) => void;
  onRotate: (side: RotateSide) => void;
  onBegin: () => void;
  /** CSIM2, Placement, Randomize. */
  onRandomize: () => void;
  onBackToSetup: () => void;
  /** Makes a Tactical input of the fight: Set Tactical AI, Set Stance, Start retreat, Cancel retreat, or Order. */
  onInput: (input: TacticalInput) => void;
  /** Makes a Tactical input for each Combatant of the Selection, e.g. Set Stance or the Order input of Cancel order. */
  onInputs: (inputs: readonly TacticalInput[]) => void;
  onEndCombat: () => void;
  /** CSIM2, End and replay: moves the slider to a time, in hundredths of a Time Unit. */
  onSeek: (time: number) => void;
  onNewCombat: () => void;
  /** TSIM, Tactics panel: what the Tactics simulator puts in it; none in the Combat simulator V2. */
  tactics?: TacticsParts | undefined;
}) {
  const { state } = props;
  const shown = props.shown ?? state;
  const combatant = shown?.combatants.find((item) => item.id === props.selected) ?? null;
  // CSIM2, Fight, Selected Combatant: the Stance buttons and Cancel order act for each Combatant of the Selection.
  const group = shown === null ? [] : selectionCombatants(shown, props.selection);
  const ordered = group.filter((item) => item.order !== null);
  // CSIM2, Log lines: whether the Tactical log part takes the whole height of the Combat panel.
  const { logExpanded, onLogExpanded: setLogExpanded } = props.sight;
  // The Tactical log is drawn anew only when what it shows changes, so what pressing a line does stays one function.
  const pressNow = useRef(props.onPressLine);
  pressNow.current = props.onPressLine;
  const pressLine = useCallback((line: LogLine) => {
    pressNow.current(line);
  }, []);
  const expandedClass = logExpanded ? ' combat-log-expanded' : '';
  return (
    <aside
      className={`combat-panel${state === null ? ' combat-panel-setup' : ''}${
        state === null && props.tactics === undefined ? ' combat-panel-teams' : ''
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
        props.tactics !== undefined ? (
          <div data-testid="combat-setup">{props.tactics.setup}</div>
        ) : (
          <div data-testid="combat-setup">
            <Setup
              content={props.content}
              weapons={props.weapons}
              enemyArchetypes={props.enemyArchetypes}
              teams={props.teams}
              explosives={props.explosives}
              carried={props.carried}
              onCarried={props.onCarried}
              profiles={props.profiles}
              seed={props.seed}
              plainViewOn={props.plainViewOn}
              mapValid={props.mapValid}
              message={props.message}
              onTeams={props.onTeams}
              onSeed={props.onSeed}
              onPlainView={props.onPlainView}
              onPlace={props.onPlace}
            />
          </div>
        )
      ) : state.stage === 'placement' ? (
        <div data-testid="combat-placement">
          <section className="combat-panel-part" aria-label="Placement">
            <p className="combat-panel-phase" data-testid="combat-phase">
              Placement
            </p>
          </section>
          <Combatants
            state={state}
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
              {/* Placement, Randomize: starts a Tactical combat of the same rows with the next seed. */}
              <Button testId="combat-randomize" sound="select" onClick={props.onRandomize}>
                Randomize
              </Button>
              <Button testId="combat-back-to-setup" sound="back" onClick={props.onBackToSetup}>
                Back to setup
              </Button>
            </div>
          </section>
        </div>
      ) : state.stage === 'fight' ? (
        <div className={`combat-fight${expandedClass}`} data-testid="combat-fight">
          <section className="combat-panel-part" aria-label="Sides">
            <PartHeading part="sides" name="Sides" sight={props.sight} />
            {(props.sight.partsFolded.sides ? [] : SIDES).map((side) => (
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
                    disabledReason={null}
                    marked={(stance) => sideStanceButtonMarked(state, side, stance)}
                    onStance={(stance) => {
                      props.onInput({ kind: 'setStance', side, stance });
                    }}
                  />
                  <span className="combat-explosive-tokens" data-testid={`combat-explosive-tokens-${side}`}>
                    {explosiveTokensLine(state, side)}
                  </span>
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
            selected={props.selected}
            doing
            narrow={props.narrow}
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
                      <span data-testid="combat-selected-raised"> · {weaponStateLine(combatant)}</span>
                      {/* "Kneeling" while it is, and its Lean, e.g. "Lean east". */}
                      {bodyLines(combatant).length === 0 ? null : (
                        <span data-testid="combat-selected-body"> · {bodyLines(combatant).join(' · ')}</span>
                      )}
                    </p>
                    {/* The Spread of its weapon while that is settled on a target, and its Unsteadiness above 1. */}
                    {steadinessLine(combatant, props.sight.unsteadiness) === null ? null : (
                      <p className="combat-panel-line" data-testid="combat-selected-steadiness">
                        {steadinessLine(combatant, props.sight.unsteadiness)}
                      </p>
                    )}
                    <p className="combat-panel-line" data-testid="combat-selected-order">
                      {orderLine(state, combatant)}
                      {props.waitingUseExplosiveLine === null ? null : ` ${props.waitingUseExplosiveLine}`}
                    </p>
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
                    disabledReason={
                      combatant === null
                        ? 'No Combatant is selected'
                        : ableToFight(combatant)
                          ? null
                          : `${combatant.name} is not Able to fight`
                    }
                    // The Stance in force is marked where every Combatant of the Selection has it.
                    marked={(stance) =>
                      group.length > 0 && group.every((item) => stanceButtonMarked(item, stance))
                    }
                    onStance={(stance) => {
                      props.onInputs(
                        group.map((item) => ({ kind: 'setStance', combatant: item.id, stance })),
                      );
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
                      {shotTypeButtons(combatant).map(({ shotType, label }) => (
                        <Button
                          key={shotType}
                          testId={`combat-shot-type-${shotType}`}
                          sound="select"
                          className={
                            props.sight.shotType === shotType && !props.sight.strikeMarked
                              ? 'combat-marked'
                              : ''
                          }
                          tooltip={`A Shoot given by pointer names the ${label}`}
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
                        className={props.sight.strikeMarked ? 'combat-marked' : ''}
                        tooltip="A click that would give a Shoot gives a Strike, which reaches an opponent beside the Combatant"
                        onClick={props.sight.onStrikeMark}
                      >
                        Strike
                      </Button>
                    </div>
                    {/* The body of the Combatant: each button gives it the Face with the rest as it is. */}
                    <div className="combat-panel-buttons" data-testid="combat-body">
                      {bodyButtons(combatant, props.sight.ownOutlook).map((button) => (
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
                    {explosiveButtons(state, combatant, props.sight.explosiveMarked).length === 0 ? null : (
                      <div className="combat-panel-buttons" data-testid="combat-explosive-buttons">
                        {explosiveButtons(state, combatant, props.sight.explosiveMarked).map((button) => (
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
                        ))}
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </section>
          <StrainAndAttributes state={state} combatant={combatant} sight={props.sight} />
          <TileScoresAndSight sight={props.sight} combatant={combatant} />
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
              <Button testId="combat-end" onClick={props.onEndCombat}>
                End combat
              </Button>
            </div>
          </section>
        </div>
      ) : (
        <div className={`combat-ended${expandedClass}`} data-testid="combat-ended">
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
          <Combatants
            state={shown}
            selected={props.selected}
            doing
            narrow={props.narrow}
            folded={props.sight.folded}
            onFold={props.sight.onFold}
            inSelection={props.selection.combatants}
            onSelect={props.onSelect}
          />
          <StrainAndAttributes state={shown} combatant={combatant} sight={props.sight} />
          <TileScoresAndSight sight={props.sight} combatant={combatant} />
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
          <section className="combat-panel-part" aria-label="New combat">
            <div className="combat-panel-buttons">
              <Button kind="primary" testId="combat-new" onClick={props.onNewCombat}>
                New combat
              </Button>
            </div>
          </section>
        </div>
      )}
    </aside>
  );
}
