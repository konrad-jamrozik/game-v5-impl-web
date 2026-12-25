/**
 * AVIEW, Agent grid: every Agent the row filters show as an Agent badge in its Assignment group, In base on the left and
 * Away on the right, so that the Player sees a hundred Agents at once and moves them by dragging. A line under the
 * title row names what the pointer rests on, or, during a drag, what a drop would do; the drop makes one Player
 * action, which Undo Action takes back.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { AgentView, CurrentLiveWorldStateView, PlayerActionRequest } from '../../engine/index.ts';
import {
  AWAY_GROUPS,
  DEFAULT_SORT,
  FULL_TINT_SKILL,
  GROUP_NAMES,
  IN_BASE_GROUPS,
  LAYOUTS,
  LAYOUT_SETTING,
  SORT_LABELS,
  SORT_TOOLTIPS,
  byInstanceId,
  clickSelection,
  clusterOf,
  exhaustionBar,
  freeSlots,
  groupCap,
  groupOf,
  judgeTarget,
  pressHold,
  pressSort,
  recoveryDots,
  rectangleOf,
  sortBadges,
  sortKeys,
  targetKey,
  targetOfKey,
  tintPercent,
  touches,
  type AgentsViewLayout,
  type BadgeSort,
  type Box,
  type DropTarget,
  type GroupId,
} from '../agent-grid.ts';
import { assignmentText } from '../assignment.ts';
import { dangerScaleColor, exhaustionTone, type ExhaustionLevels } from '../condition-scale.ts';
import { groupDigits, wholeText } from '../format.ts';
import { missionSiteTitle, missionSiteTitleText } from '../mission-gains.ts';
import { rankOf, type RankInsignia, type RankThreshold } from '../rank.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { act, setSetting, theEngine, type Snapshot } from '../store.ts';
import type { ReportTarget } from './TurnReportView.tsx';
import type { HelpPart, HelpSymbol } from './HelpNote.tsx';

/** AVIEW, Assignment groups: each keeps its order for the Session, whichever view is shown meanwhile. */
const sessionSorts = new Map<GroupId, BadgeSort>();

/** How far the pointer moves before a press becomes a drag or a rectangle, in px. */
const DRAG_THRESHOLD = 5;

/** VIS, Agent condition: the colour of an exhaustion value, as the class of its tone names it. */
const TONE_COLOURS: Readonly<Record<string, string>> = {
  'tone-bad': 'var(--danger)',
  'tone-accent': 'var(--accent-text)',
  'tone-warning': 'var(--warning)',
  '': 'var(--text)',
};

export function exhaustionColour(exhaustion: number, levels: ExhaustionLevels): string {
  return TONE_COLOURS[exhaustionTone(exhaustion, levels).tone] ?? 'var(--text)';
}

/** AVIEW, Agent badges: what one Agent badge needs, so that the Help note can draw samples of made-up Agents. */
export interface BadgeLook {
  readonly effectiveSkill: number;
  readonly exhaustion: number;
  readonly insignia: RankInsignia | null;
  readonly inTransit: boolean;
  /** Present for an Agent on Recovery: the share of its effective max health it has, and its turns remaining. */
  readonly recovery: { readonly healthShare: number; readonly turns: number | null } | null;
}

export function badgeLook(agent: AgentView, ranks: readonly RankThreshold[]): BadgeLook {
  return {
    effectiveSkill: agent.effectiveSkill,
    exhaustion: agent.exhaustion,
    insignia: rankOf(agent.skillHundredths, ranks)?.insignia ?? null,
    inTransit: agent.agentStatus === 'InTransit',
    recovery:
      agent.assignment?.kind === 'Recovery'
        ? {
            healthShare:
              agent.effectiveMaxHealth <= 0
                ? 1
                : agent.currentHealthHundredths / 100 / agent.effectiveMaxHealth,
            turns: agent.recoveryTurnsRemaining,
          }
        : null,
  };
}

/** AVIEW, Agent badges: the light ink and the dark outline of what a badge draws, so that it reads on every tint. */
export const INK = '#f4f1e8';
export const OUTLINE = '#0d0d0b';

/**
 * AVIEW, Agent badges, Rank insignia: centred near the top, in light ink with a dark outline, on a 24-unit square; AVIEW,
 * Equip grid: an Equip badge draws the same, in its lower left.
 */
export function insigniaShapes(insignia: RankInsignia): ReactNode {
  const { kind, count } = insignia;
  const indices = Array.from({ length: count }, (_, k) => k);
  if (kind === 'chevron') {
    return indices.map((k) => {
      const d = `M7 ${13.5 - k * 3.4}l5-4 5 4`;
      return (
        <g key={k}>
          <path d={d} fill="none" stroke={OUTLINE} strokeWidth="3.6" strokeLinejoin="round" />
          <path d={d} fill="none" stroke={INK} strokeWidth="1.8" strokeLinejoin="round" />
        </g>
      );
    });
  }
  if (kind === 'bar') {
    return indices.map((k) => (
      <rect
        key={k}
        x={12 - count * 2 + k * 4 + 0.4}
        y={4}
        width={2.4}
        height={10}
        fill={INK}
        stroke={OUTLINE}
        strokeWidth={1}
        paintOrder="stroke"
      />
    ));
  }
  return indices.map((k) => (
    <path
      key={k}
      // The stars stand centred on the badge, 6.5 units apart, so that three, the most a Rank insignia has, stay clear
      // of its sides.
      transform={`translate(${12 + (k - (count - 1) / 2) * 6.5} 9.5) scale(.5)`}
      d="M0-7l2 4.6 5 .5-3.8 3.3 1.2 5L0 3.8-4.4 6.4l1.2-5L-7-1.9l5-.5z"
      fill={INK}
      stroke={OUTLINE}
      strokeWidth={2}
      paintOrder="stroke"
    />
  ));
}

/** AVIEW, Agent badges: the 36 px square of one Agent, without text. */
export function AgentBadge(props: {
  look: BadgeLook;
  levels: ExhaustionLevels;
  agent?: string;
  label?: string;
  className?: string;
  testId?: string;
}) {
  const { look, levels } = props;
  const fill =
    look.recovery === null
      ? `color-mix(in srgb, var(--positive) ${tintPercent(look.effectiveSkill)}%, var(--raised))`
      : `color-mix(in srgb, ${dangerScaleColor(100 - Math.max(0, Math.min(1, look.recovery.healthShare)) * 100)} 30%, var(--raised))`;
  const dots = look.recovery === null ? 0 : recoveryDots(look.recovery.turns);
  return (
    <div
      className={`agent-badge${look.inTransit ? ' agent-badge-transit' : ''}${props.className === undefined ? '' : ` ${props.className}`}`}
      style={{ '--badge-fill': fill } as CSSProperties}
      data-agent={props.agent}
      data-testid={props.testId}
      aria-label={props.label}
      role={props.label === undefined ? undefined : 'img'}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {look.insignia === null ? null : insigniaShapes(look.insignia)}
        {Array.from({ length: dots }, (_, k) => (
          <circle
            key={k}
            cx={12 - (dots - 1) * 2.6 + k * 5.2}
            cy={16.5}
            r={1.7}
            fill="var(--accent-text)"
            stroke={OUTLINE}
            strokeWidth={0.8}
          />
        ))}
      </svg>
      <ExhaustionBar exhaustion={look.exhaustion} levels={levels} />
    </div>
  );
}

/**
 * AVIEW, Assignment groups: the arrow after the label of a sort control's order, ▼, or ▲ when reversed. It always takes
 * its place, hidden on the other orders, so that the buttons keep one width.
 */
export function SortMark(props: { on: boolean; reversed: boolean }) {
  return (
    <span className={props.on ? 'sort-arrow' : 'sort-arrow sort-arrow-off'} aria-hidden="true">
      {props.on && props.reversed ? '▲' : '▼'}
    </span>
  );
}

/**
 * AVIEW, Assignment groups: the Hold button, the last of a sort control, marked by the no-sort icon of three level bars:
 * pressed, it holds the order the Player last chose, so that no badge moves; pressed again, it orders again.
 */
export function HoldButton(props: { held: boolean; testId: string; onPress: () => void }) {
  return (
    <button
      type="button"
      className={props.held ? 'chip chip-on sort-hold' : 'chip sort-hold'}
      aria-pressed={props.held}
      aria-label="Hold the order"
      title={
        props.held
          ? 'The order is held; press to order again'
          : 'Hold the order, so that no badge moves when Agents change'
      }
      data-testid={props.testId}
      data-sound="select"
      onClick={props.onPress}
    >
      <svg viewBox="0 0 10 10" aria-hidden="true">
        <path d="M1 2.5h8M1 5h8M1 7.5h8" stroke="currentColor" strokeWidth={1.4} />
      </svg>
    </button>
  );
}

/**
 * AVIEW, Agent badges, and AVIEW, Equip grid: the exhaustion bar along the bottom edge of a badge, its length the
 * exhaustion as a share of 100 in the colour of its Agent condition, and a second layer above 100.
 */
export function ExhaustionBar(props: { exhaustion: number; levels: ExhaustionLevels }) {
  const bar = exhaustionBar(props.exhaustion);
  return (
    <>
      <span className="agent-badge-track" />
      <span
        className="agent-badge-bar"
        style={{ width: `${bar.first}%`, background: exhaustionColour(props.exhaustion, props.levels) }}
      />
      {bar.second > 0 ? (
        <span className="agent-badge-bar agent-badge-bar-over" style={{ width: `${bar.second}%` }} />
      ) : null}
    </>
  );
}

/**
 * AVIEW, Agent grid: the Table and Grid switch, which sets the Global configuration setting Agents View layout; the
 * Agents View, the Equip table and grid, and the Deploy table and grid show it in their title rows.
 */
export function LayoutSwitch(props: {
  layout: AgentsViewLayout;
  /** The tooltip of Grid, naming what the grid shows. */
  gridTooltip: string;
  /** Two small chips one above the other, for a crowded title row. */
  stacked?: boolean;
  onChange?: (layout: AgentsViewLayout) => void;
}) {
  return (
    <div
      className={`chips agents-row-filters agents-layout-switch control-backdrop${props.stacked === true ? ' layout-switch-stacked' : ''}`}
      role="group"
      aria-label="Layout"
    >
      {LAYOUTS.map((which) => (
        <button
          key={which}
          type="button"
          className={props.layout === which ? 'chip chip-on' : 'chip'}
          aria-pressed={props.layout === which}
          data-testid={`layout-${which.toLowerCase()}`}
          data-sound="select"
          title={which === 'Grid' ? props.gridTooltip : 'Show the Agents in a table'}
          onClick={() => {
            props.onChange?.(which);
            void setSetting(LAYOUT_SETTING, which);
          }}
        >
          {which}
        </button>
      ))}
    </div>
  );
}

/** AVIEW, Agent badges: what the pointer and the keys do in the Agent grid, the first column of its Help note. */
export const GRID_HELP_PARTS: readonly HelpPart[] = [
  {
    heading: 'Drag',
    text: 'an Agent badge onto Standby, Training, Contracting, an Investigation, a New target, or a Free slot of Deployed to give that work; a selected badge drags the whole selection.',
  },
  {
    heading: 'Click',
    text: 'adds the Agent to the selection; a click on a selected Agent removes them.',
  },
  { heading: 'Ctrl-click', text: 'opens the Agent details.' },
  {
    heading: 'Drag from the empty grid',
    text: 'draws a rectangle that adds every Agent badge it touches.',
  },
  { heading: 'Group name', text: 'selects every Agent of that Assignment group who can take orders.' },
  {
    heading: 'Order',
    text: 'Skill, Exh., and in Recovery Turns order the badges; pressed again, the order reverses. The button of three level bars holds the order, so that no badge moves until it or an order is pressed again.',
  },
  { heading: 'Escape', text: 'or a click on the empty Agent grid clears the selection.' },
  { heading: 'Pointer', text: 'resting on an Agent badge names its Agent in the line under the title row.' },
];

/** A row of made-up Agent badges, each over the value at which it looks so. */
function BadgeSteps(props: {
  levels: ExhaustionLevels;
  steps: readonly { readonly label: string; readonly look: Partial<BadgeLook> }[];
}) {
  return (
    <span className="help-note-steps">
      {props.steps.map((step) => (
        <span key={step.label} className="help-note-step">
          <AgentBadge levels={props.levels} look={{ ...SAMPLE_LOOK, ...step.look }} />
          {step.label}
        </span>
      ))}
    </span>
  );
}

const SAMPLE_LOOK: BadgeLook = {
  effectiveSkill: 250,
  exhaustion: 0,
  insignia: null,
  inTransit: false,
  recovery: null,
};

/** AVIEW, Agent badges: each look of an Agent badge beside what it stands for, the second column of the Help note. */
export function gridHelpSymbols(levels: ExhaustionLevels, ranks: readonly RankThreshold[]): HelpSymbol[] {
  const tintSteps = [0, 0.25, 0.5, 0.75, 1].map((share) => Math.round(share * FULL_TINT_SKILL));
  const exhaustionSteps = [0, levels.warning + 1, levels.high, levels.danger, 100, 150, 200];
  const insignias = ranks
    .filter((rank) => rank.mark !== null && rank.count !== null)
    .sort((a, b) => a.minBaseSkill - b.minBaseSkill);
  const line = (heading: string, text: string, figure: ReactNode): HelpSymbol => ({
    symbol: null,
    accent: false,
    heading,
    text,
    figure,
  });
  return [
    line(
      'Tint',
      'effective skill: the stronger the Agent, the brighter the badge.',
      <BadgeSteps
        levels={levels}
        steps={tintSteps.map((skill) => ({ label: groupDigits(skill), look: { effectiveSkill: skill } }))}
      />,
    ),
    line(
      'Bottom bar',
      'exhaustion, its length a share of 100 in the colour of its condition; above 100 a deeper red fills it again, wholly at 200.',
      <BadgeSteps
        levels={levels}
        steps={exhaustionSteps.map((exhaustion) => ({
          label: groupDigits(exhaustion),
          look: { exhaustion },
        }))}
      />,
    ),
    line(
      'Mark',
      'the Rank insignia; a Rank without one shows none.',
      <BadgeSteps
        levels={levels}
        steps={insignias.map((rank) => ({
          label: rank.abbreviation,
          look: {
            insignia:
              rank.mark === null || rank.count === null ? null : { kind: rank.mark, count: rank.count },
          },
        }))}
      />,
    ),
    line(
      'Hatching',
      'In transit; the Agent cannot take orders until they arrive.',
      <BadgeSteps levels={levels} steps={[{ label: 'In transit', look: { inTransit: true } }]} />,
    ),
    line(
      'Recovery',
      'tinted by current health; the dots tell the Recovery turns remaining.',
      <BadgeSteps
        levels={levels}
        steps={[
          { label: '≤ 3', look: { recovery: { healthShare: 0.9, turns: 3 } } },
          { label: '≤ 10', look: { recovery: { healthShare: 0.6, turns: 10 } } },
          { label: '≤ 25', look: { recovery: { healthShare: 0.3, turns: 25 } } },
          { label: '> 25', look: { recovery: { healthShare: 0.1, turns: 26 } } },
        ]}
      />,
    ),
    line(
      'Free slot',
      'a place still free under the cap of its Assignment group; one per free Agent spot in Standby.',
      <span className="help-note-steps">
        <span className="help-note-step">
          <span className="agent-grid-slot" />
          Free slot
        </span>
      </span>,
    ),
  ];
}

/** AVIEW, Selecting and dragging: why the badge of an Agent that cannot take orders can be neither selected nor dragged. */
function notOrderable(agent: AgentView): string {
  if (agent.assignment?.kind === 'Deployed') {
    return 'Deployed';
  }
  if (agent.assignment?.kind === 'Recovery') {
    return 'Recovering';
  }
  if (agent.agentStatus === 'InTransit') {
    return 'In transit';
  }
  return 'Cannot take orders';
}

interface Verdict {
  readonly reason: string | null;
  readonly choices: readonly string[];
}

interface Drag {
  readonly ids: readonly string[];
  readonly x: number;
  readonly y: number;
  readonly verdicts: Readonly<Record<string, Verdict>>;
  readonly over: string | null;
}

interface Band {
  readonly box: Box;
  readonly base: readonly string[];
  readonly hits: readonly string[];
}

interface Picker {
  readonly target: DropTarget;
  readonly ids: readonly string[];
  readonly choices: readonly string[];
  readonly left: number;
  readonly top: number;
}

/** A press not yet a drag or a rectangle. */
interface Press {
  readonly agent: AgentView | null;
  readonly x: number;
  readonly y: number;
  /**
   * Pressed on the empty Agent grid: moving draws the rectangle, and releasing without moving clears the selection.
   */
  readonly empty: boolean;
  /** Pressed with Ctrl, or Command on a Mac: releasing without moving opens the Agent details. */
  readonly ctrl: boolean;
}

export function AgentGrid(props: {
  snapshot: Snapshot;
  state: CurrentLiveWorldStateView;
  /** The Agents the row filters and checkboxes show. */
  agents: readonly AgentView[];
  ranks: readonly RankThreshold[];
  levels: ExhaustionLevels;
  selected: readonly string[];
  locked: string | null;
  onSelect: (ids: readonly string[]) => void;
  /** CSCR, View trail, Follow: opens another Detail view, e.g. the Deploy table of the chosen Mission site. */
  onShow: (target: ReportTarget) => void;
}) {
  const { player } = theEngine();
  const { snapshot, state, agents, ranks, levels, selected, locked, onSelect } = props;
  const [sorts, setSorts] = useState<ReadonlyMap<GroupId, BadgeSort>>(() => new Map(sessionSorts));
  const [hovered, setHovered] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [band, setBand] = useState<Band | null>(null);
  const [picker, setPicker] = useState<Picker | null>(null);
  const root = useRef<HTMLDivElement | null>(null);
  const press = useRef<Press | null>(null);
  const live = useRef({ drag, band, selected, agents, onSelect });
  live.current = { drag, band, selected, agents, onSelect };

  const byId = useMemo(() => new Map(state.agents.map((agent) => [agent.id, agent])), [state.agents]);
  const contractingShown = state.agency.contractingCap >= 1;
  const groups = (column: readonly GroupId[]) =>
    column.filter((group) => group !== 'contracting' || contractingShown);

  const leadName = (lead: string) => snapshot.retired?.leads.find((item) => item.id === lead)?.name ?? lead;
  const siteName = (site: string) =>
    missionSiteTitleText(
      missionSiteTitle(
        site,
        state.missionSites.find((item) => item.id === site),
        { name: site, kind: '' },
        (faction) => state.factions.find((item) => item.id === faction)?.name ?? faction,
      ),
    );

  const reasonOf = (request: PlayerActionRequest): string | null => {
    const preview = player.queries.previewAction(request);
    return !preview.ok
      ? preview.error.message
      : preview.value.available
        ? null
        : (preview.value.message ?? 'Unavailable.');
  };

  /** AVIEW, Selecting and dragging: every drop target, judged by Action preview for the dragged Agents. */
  const judgeAll = (ids: readonly string[]): Record<string, Verdict> => {
    const targets: DropTarget[] = [
      { kind: 'assign', assignment: 'Standby' },
      { kind: 'assign', assignment: 'Training' },
      ...(contractingShown ? [{ kind: 'assign', assignment: 'Contracting' } as const] : []),
      ...state.investigations.map(
        (investigation) => ({ kind: 'investigation', investigation: investigation.id }) as const,
      ),
      { kind: 'newInvestigation' },
      { kind: 'newMission' },
    ];
    const verdicts: Record<string, Verdict> = {};
    for (const target of targets) {
      const candidates =
        target.kind === 'newInvestigation'
          ? (snapshot.actions?.startInvestigation ?? [])
          : target.kind === 'newMission'
            ? (snapshot.actions?.deployAgents.missionSites ?? [])
            : [];
      verdicts[targetKey(target)] =
        locked === null ? judgeTarget(target, ids, candidates, reasonOf) : { reason: locked, choices: [] };
    }
    return verdicts;
  };

  const targetName = (target: DropTarget): string => {
    switch (target.kind) {
      case 'assign':
        return target.assignment;
      case 'investigation':
        return 'this Investigation';
      case 'newInvestigation':
        return 'a new Investigation';
      case 'newMission':
        return 'a new Mission';
    }
  };

  /** Makes the Player action of a drop, or of a choice in the picker, at once and without a confirmation. */
  const commit = (target: DropTarget, ids: readonly string[], choice: string | null) => {
    onSelect([]);
    setPicker(null);
    setMessage(null);
    if (target.kind === 'assign') {
      act(() => player.actions.assignAgents(ids, target.assignment));
    } else if (target.kind === 'investigation') {
      act(() => player.actions.assignAgentsToInvestigation(target.investigation, ids));
    } else if (target.kind === 'newInvestigation' && choice !== null) {
      act(() => player.actions.startInvestigation(choice, ids));
    } else if (target.kind === 'newMission' && choice !== null) {
      // AVIEW, Selecting and dragging: a deployment opens the Deploy table of the chosen Mission site with the dropped
      // Agents checked, as the Deploy button of the Missions View does, so that the Player equips them first; its
      // Deploy button deploys them.
      props.onShow({ kind: 'deploy', missionSite: choice, agents: ids });
    }
  };

  const drop = (current: Drag) => {
    const target = current.over === null ? null : targetOfKey(current.over);
    if (target === null || current.over === null) {
      return;
    }
    const verdict = current.verdicts[current.over];
    if (verdict === undefined || verdict.reason !== null) {
      setMessage(
        verdict?.reason === undefined || verdict.reason === null ? null : `Cannot move: ${verdict.reason}`,
      );
      return;
    }
    if (target.kind === 'newInvestigation' || target.kind === 'newMission') {
      const element = root.current?.querySelector(`[data-drop="${current.over}"]`);
      const box = element?.getBoundingClientRect();
      setPicker({
        target,
        ids: current.ids,
        choices: verdict.choices,
        left: Math.max(8, (box?.right ?? current.x) - 260),
        top: (box?.bottom ?? current.y) + 6,
      });
      return;
    }
    playSound(SOUND.select);
    commit(target, current.ids, null);
  };

  // The gesture listens on the window, so that it follows the pointer outside the Agent grid and ends wherever it is
  // released.
  useEffect(() => {
    const move = (event: PointerEvent) => {
      const started = press.current;
      const { drag: current, band: rectangle } = live.current;
      if (current !== null) {
        const under = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-drop]');
        setDrag({
          ...current,
          x: event.clientX,
          y: event.clientY,
          over: under?.getAttribute('data-drop') ?? null,
        });
        return;
      }
      if (rectangle !== null && started !== null) {
        const box = rectangleOf(started.x, started.y, event.clientX, event.clientY);
        const hits: string[] = [];
        for (const element of root.current?.querySelectorAll<HTMLElement>('[data-agent]') ?? []) {
          const id = element.dataset['agent'] ?? '';
          if (byId.get(id)?.canTakeOrders === true && touches(box, element.getBoundingClientRect())) {
            hits.push(id);
          }
        }
        setBand({ ...rectangle, box, hits });
        return;
      }
      if (
        started === null ||
        Math.hypot(event.clientX - started.x, event.clientY - started.y) < DRAG_THRESHOLD
      ) {
        return;
      }
      if (started.empty) {
        setBand({
          box: rectangleOf(started.x, started.y, event.clientX, event.clientY),
          base: live.current.selected,
          hits: [],
        });
        return;
      }
      const agent = started.agent;
      if (agent === null) {
        return;
      }
      if (!agent.canTakeOrders) {
        press.current = null;
        setMessage(`${agent.name} cannot be moved: ${notOrderable(agent)}.`);
        return;
      }
      const chosen = live.current.selected;
      const ids = chosen.includes(agent.id) ? chosen : [agent.id];
      setHovered(null);
      setDrag({ ids, x: event.clientX, y: event.clientY, verdicts: judgeAll(ids), over: null });
    };
    const up = () => {
      const started = press.current;
      press.current = null;
      const { drag: current, band: rectangle, selected: chosen } = live.current;
      if (current !== null) {
        setDrag(null);
        drop(current);
        return;
      }
      if (rectangle !== null) {
        setBand(null);
        live.current.onSelect([...new Set([...rectangle.base, ...rectangle.hits])]);
        return;
      }
      if (started === null) {
        return;
      }
      if (started.agent !== null && started.ctrl) {
        // AVIEW, Selecting and dragging: a Ctrl-click opens the Agent details, whether or not the Agent can take orders.
        playSound(SOUND.select);
        props.onShow({ kind: 'agent', agent: started.agent.id });
        return;
      }
      if (started.agent !== null) {
        if (!started.agent.canTakeOrders) {
          setMessage(`${started.agent.name} cannot be selected: ${notOrderable(started.agent)}.`);
          return;
        }
        playSound(SOUND.select);
        setMessage(null);
        live.current.onSelect(clickSelection(chosen, started.agent.id));
        return;
      }
      if (started.empty && chosen.length > 0) {
        live.current.onSelect([]);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  });

  // AVIEW, Selecting and dragging: Escape clears the selection, before the Campaign screen sees it; the picker, while
  // open, closes first.
  useEffect(() => {
    if (selected.length === 0 && picker === null) {
      return undefined;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('.scrim') !== null) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      playSound(SOUND.back);
      if (picker !== null) {
        setPicker(null);
        return;
      }
      onSelect([]);
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, [selected.length, picker, onSelect]);

  // The picker closes on a press anywhere else.
  useEffect(() => {
    if (picker === null) {
      return undefined;
    }
    const outside = (event: PointerEvent) => {
      if ((event.target as Element | null)?.closest('.agent-grid-picker') === null) {
        setPicker(null);
      }
    };
    document.addEventListener('pointerdown', outside, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
    };
  }, [picker]);

  const shown = useMemo(() => {
    const result = new Map<GroupId, AgentView[]>();
    for (const agent of agents) {
      const group = groupOf(agent);
      if (group !== null) {
        result.set(group, [...(result.get(group) ?? []), agent]);
      }
    }
    return result;
  }, [agents]);

  const shownSelection = band === null ? selected : [...new Set([...band.base, ...band.hits])];
  const dragging = drag?.ids ?? [];

  const badge = (agent: AgentView) => (
    <AgentBadge
      key={agent.id}
      agent={agent.id}
      testId={`badge-${agent.id}`}
      label={agent.name}
      look={badgeLook(agent, ranks)}
      levels={levels}
      className={[
        shownSelection.includes(agent.id) ? 'agent-badge-selected' : '',
        dragging.includes(agent.id) ? 'agent-badge-dragged' : '',
        agent.canTakeOrders ? '' : 'agent-badge-busy',
      ]
        .filter((name) => name !== '')
        .join(' ')}
    />
  );

  /** The data attributes of a drop target, and how a drag marks it: accepted, or faded with its reason. */
  const dropProps = (target: DropTarget) => {
    const key = targetKey(target);
    const verdict = drag?.verdicts[key];
    const mark = verdict === undefined ? '' : verdict.reason === null ? ' drop-ok' : ' drop-refused';
    return {
      'data-drop': key,
      className: `${mark}${drag?.over === key ? ' drop-over' : ''}`,
      title: verdict?.reason ?? undefined,
    };
  };

  const sortOf = (group: GroupId) => sorts.get(group) ?? DEFAULT_SORT;
  const setSort = (group: GroupId, sort: BadgeSort) => {
    sessionSorts.set(group, sort);
    setSorts(new Map(sessionSorts));
  };

  const groupTarget = (group: GroupId): DropTarget | null =>
    group === 'standby'
      ? { kind: 'assign', assignment: 'Standby' }
      : group === 'training'
        ? { kind: 'assign', assignment: 'Training' }
        : group === 'contracting'
          ? { kind: 'assign', assignment: 'Contracting' }
          : null;

  const newTarget = (target: DropTarget, testId: string, tooltip: string) => {
    const props = dropProps(target);
    return (
      <span
        data-drop={props['data-drop']}
        className={`agent-grid-new${props.className}`}
        title={props.title ?? tooltip}
        data-testid={testId}
      >
        New
      </span>
    );
  };

  // AVIEW, Assignment groups: with no Active Mission site, Deployed shows no Free slots and names why in place of New,
  // because no drop could deploy anyone.
  const anySite = state.missionSites.some((site) => site.lifecycle === 'Active');

  const renderGroup = (group: GroupId) => {
    const members = sortBadges(shown.get(group) ?? [], sortOf(group));
    const all = state.agents.filter((agent) => groupOf(agent) === group);
    const cap = groupCap(group, state.agency);
    const target = groupTarget(group);
    const groupDrop = target === null ? null : dropProps(target);
    const slots = freeSlots(group, state.agency);
    const emptySlots = (count: number, drop?: string) =>
      Array.from({ length: count }, (_, k) => (
        <span key={`slot-${k}`} className="agent-grid-slot" data-drop={drop} data-testid={`slot-${group}`} />
      ));
    let body: ReactNode;
    if (group === 'investigating' || group === 'deployed') {
      // AVIEW, Assignment groups: one bordered cluster per Active Investigation or Deployed Mission, by Instance ID,
      // without the name of its Lead or Mission site.
      const clusters =
        group === 'investigating'
          ? state.investigations.map((investigation) => investigation.id)
          : state.missions.map((mission) => mission.id);
      body = (
        <div className="agent-grid-clusters">
          {[...clusters].sort(byInstanceId).map((cluster) => {
            const inCluster = members.filter((agent) => clusterOf(agent) === cluster);
            if (group === 'deployed' && inCluster.length === 0) {
              return null;
            }
            const clusterDrop =
              group === 'investigating' ? dropProps({ kind: 'investigation', investigation: cluster }) : null;
            return (
              <div
                key={cluster}
                className={`agent-grid-cluster${clusterDrop?.className ?? ''}`}
                data-drop={clusterDrop?.['data-drop']}
                title={clusterDrop?.title}
                data-testid={`cluster-${cluster}`}
              >
                {inCluster.map(badge)}
              </div>
            );
          })}
          {group === 'deployed' && anySite ? (
            <div className={`agent-grid-tiles${dropProps({ kind: 'newMission' }).className}`}>
              {emptySlots(slots, 'newMission')}
            </div>
          ) : null}
        </div>
      );
    } else {
      body = (
        <div className="agent-grid-tiles">
          {members.map(badge)}
          {emptySlots(slots)}
        </div>
      );
    }
    return (
      <section
        key={group}
        className={`assignment-group${groupDrop?.className ?? ''}`}
        data-drop={groupDrop?.['data-drop']}
        data-testid={`group-${group}`}
      >
        <div className="assignment-group-head">
          <button
            type="button"
            className="assignment-group-name"
            data-testid={`pick-${group}`}
            title="Select every Agent here who can take orders"
            onClick={() => {
              playSound(SOUND.select);
              const pickable = members.filter((agent) => agent.canTakeOrders).map((agent) => agent.id);
              onSelect([...new Set([...selected, ...pickable])]);
            }}
          >
            {GROUP_NAMES[group]}
          </button>
          <span className="figure muted assignment-group-count">
            {cap === null ? groupDigits(all.length) : `${groupDigits(cap.taken)} / ${groupDigits(cap.cap)}`}
          </span>
          <span className="assignment-group-sorts" role="group" aria-label={`Order ${GROUP_NAMES[group]}`}>
            {sortKeys(group).map((key) => {
              const current = sortOf(group);
              const on = current.key === key;
              return (
                <button
                  key={key}
                  type="button"
                  className={on ? 'chip chip-on' : 'chip'}
                  aria-pressed={on}
                  title={SORT_TOOLTIPS[key]}
                  data-testid={`sort-${group}-${key}`}
                  data-sound="select"
                  onClick={() => {
                    setSort(group, pressSort(current, key));
                  }}
                >
                  {SORT_LABELS[key]}
                  <SortMark on={on} reversed={current.reversed} />
                </button>
              );
            })}
            <HoldButton
              held={sortOf(group).held !== null}
              testId={`hold-${group}`}
              onPress={() => {
                setSort(
                  group,
                  pressHold(
                    sortOf(group),
                    members.map((agent) => agent.id),
                  ),
                );
              }}
            />
          </span>
          {group === 'investigating'
            ? newTarget(
                { kind: 'newInvestigation' },
                'new-investigation',
                'Drop Agents to start an Investigation of a Lead',
              )
            : null}
          {group !== 'deployed' ? null : anySite ? (
            newTarget(
              { kind: 'newMission' },
              'new-mission',
              'Drop Agents to deploy them to an Active Mission site',
            )
          ) : (
            <span className="agent-grid-new agent-grid-no-target" data-testid="no-mission-sites">
              No Mission sites
            </span>
          )}
        </div>
        {body}
      </section>
    );
  };

  const hoveredAgent = hovered === null ? undefined : byId.get(hovered);
  const line = (): ReactNode => {
    if (drag !== null) {
      const target = drag.over === null ? null : targetOfKey(drag.over);
      const verdict = drag.over === null ? undefined : drag.verdicts[drag.over];
      const count =
        drag.ids.length === 1
          ? (byId.get(drag.ids[0] ?? '')?.name ?? '1 Agent')
          : `${groupDigits(drag.ids.length)} Agents`;
      if (target === null || verdict === undefined) {
        return <span>Moving {count}</span>;
      }
      return verdict.reason === null ? (
        <span>
          {count} → <strong>{targetName(target)}</strong>
        </span>
      ) : (
        <span className="tone-bad">
          {targetName(target)}: {verdict.reason}
        </span>
      );
    }
    if (hoveredAgent !== undefined) {
      const rank = rankOf(hoveredAgent.skillHundredths, ranks);
      return (
        <>
          <strong>{hoveredAgent.name}</strong>
          {rank === null ? null : <span>{rank.name}</span>}
          <span>
            Effective skill <span className="figure">{groupDigits(hoveredAgent.effectiveSkill)}</span>
          </span>
          <span>
            Base skill <span className="figure">{wholeText(hoveredAgent.skillHundredths)}</span>
          </span>
          <span>
            Exh.{' '}
            <span className="figure" style={{ color: exhaustionColour(hoveredAgent.exhaustion, levels) }}>
              {groupDigits(hoveredAgent.exhaustion)}
            </span>
          </span>
          {hoveredAgent.assignment?.kind === 'Recovery' ? (
            <span>
              Health{' '}
              <span className="figure">
                {wholeText(hoveredAgent.currentHealthHundredths)}/
                {groupDigits(hoveredAgent.effectiveMaxHealth)}
              </span>
            </span>
          ) : null}
          <span>{assignmentText(hoveredAgent, state, snapshot.retired)}</span>
        </>
      );
    }
    if (message !== null) {
      return <span className="tone-bad">{message}</span>;
    }
    return <span className="muted">{groupDigits(selected.length)} selected</span>;
  };

  return (
    <div
      ref={root}
      className={`agent-grid${drag === null ? '' : ' agent-grid-dragging'}`}
      data-testid="agent-grid"
      onPointerDown={(event) => {
        if (event.button !== 0) {
          return;
        }
        const element = event.target as Element;
        if (element.closest('button') !== null || element.closest('.agent-grid-picker') !== null) {
          return;
        }
        const id = element.closest<HTMLElement>('[data-agent]')?.dataset['agent'];
        const agent = id === undefined ? null : (byId.get(id) ?? null);
        // No text is selected while a rectangle is drawn or an Agent badge is dragged.
        event.preventDefault();
        press.current = {
          agent,
          x: event.clientX,
          y: event.clientY,
          empty: agent === null,
          ctrl: event.ctrlKey || event.metaKey,
        };
      }}
      onPointerOver={(event) => {
        if (drag !== null) {
          return;
        }
        const id = (event.target as Element).closest<HTMLElement>('[data-agent]')?.dataset['agent'];
        setHovered(id ?? null);
      }}
      onPointerLeave={() => {
        setHovered(null);
      }}
    >
      <div className="agent-grid-line" data-testid="agent-grid-line">
        {line()}
      </div>
      <div className="agent-grid-columns">
        <div className="agent-grid-column">
          <div className="agent-grid-column-name">In base</div>
          {groups(IN_BASE_GROUPS).map(renderGroup)}
        </div>
        <div className="agent-grid-column">
          <div className="agent-grid-column-name">Away</div>
          {groups(AWAY_GROUPS).map(renderGroup)}
        </div>
      </div>
      {/* The rectangle, the dragged Agent badges, and the picker stand over the screen, wherever the pointer is. */}
      {band === null
        ? null
        : createPortal(
            <div
              className="agent-grid-band"
              style={{
                left: band.box.left,
                top: band.box.top,
                width: band.box.right - band.box.left,
                height: band.box.bottom - band.box.top,
              }}
            />,
            document.body,
          )}
      {drag === null
        ? null
        : createPortal(
            <div className="agent-grid-ghost" style={{ left: drag.x + 10, top: drag.y + 10 }}>
              {drag.ids.slice(0, 6).map((id) => {
                const agent = byId.get(id);
                return agent === undefined ? null : (
                  <AgentBadge key={id} look={badgeLook(agent, ranks)} levels={levels} />
                );
              })}
              {drag.ids.length > 1 ? (
                <span className="agent-grid-ghost-count">{groupDigits(drag.ids.length)}</span>
              ) : null}
            </div>,
            document.body,
          )}
      {picker === null
        ? null
        : createPortal(
            <div
              className="agent-grid-picker"
              role="dialog"
              aria-label={
                picker.target.kind === 'newInvestigation' ? 'Investigate Lead' : 'Deploy to Mission site'
              }
              data-testid="agent-grid-picker"
              style={{ left: picker.left, top: picker.top }}
            >
              <span className="label">
                {picker.target.kind === 'newInvestigation' ? 'Investigate Lead' : 'Deploy to Mission site'} ·{' '}
                {groupDigits(picker.ids.length)} {picker.ids.length === 1 ? 'Agent' : 'Agents'}
              </span>
              {picker.choices.map((choice) => (
                <button
                  key={choice}
                  type="button"
                  className="agent-grid-choice"
                  data-testid={`pick-choice-${choice}`}
                  onClick={() => {
                    playSound(SOUND.select);
                    commit(picker.target, picker.ids, choice);
                  }}
                >
                  {picker.target.kind === 'newInvestigation' ? leadName(choice) : siteName(choice)}
                </button>
              ))}
              <button
                type="button"
                className="agent-grid-choice agent-grid-cancel"
                data-testid="pick-cancel"
                onClick={() => {
                  setPicker(null);
                }}
              >
                Cancel
              </button>
            </div>,
            document.body,
          )}
    </div>
  );
}
