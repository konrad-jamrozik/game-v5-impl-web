/**
 * AVIEW, Equip grid: while the Agents View layout is Grid, the Equip table stands as the Equip grid: each Agent an Equip
 * badge in its group, the Item racks at their right, so that the Player equips the whole roster by dragging Items. A
 * drag of an Item rack onto an Equip badge, or a press of an Item rack with Equip badges selected, makes one
 * `equipAgents` Player action, which Undo Action takes back. MVIEW, Deploy grid: the same, with the Equip badges in a
 * Team and a Deployable group, between which a drag checks and unchecks their Agents.
 */
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type {
  AgentView,
  CurrentLiveWorldStateView,
  CurrentRetiredWorldStateView,
  GameDataView,
} from '../../engine/index.ts';
import { clickSelection, rectangleOf, touches, type AgentsViewLayout, type Box } from '../agent-grid.ts';
import { assignmentText } from '../assignment.ts';
import type { ExhaustionLevels } from '../condition-scale.ts';
import {
  EQUIP_ORDERS,
  EQUIP_ORDER_LABELS,
  EQUIP_ORDER_TOOLTIPS,
  FULL_TINT_COMBAT_RATING,
  combatRatingTint,
  equipOutcomeText,
  rackEmpty,
  shieldFill,
  signedText,
  weaponGlyph,
  type EquipColumn,
  type EquipGroup,
  type EquipOrder,
  type EquipPlan,
  type ItemRack,
  type WeaponGlyph,
} from '../equip-grid.ts';
import { groupDigits } from '../format.ts';
import { rankOf, type RankInsignia, type RankThreshold } from '../rank.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { act, theEngine } from '../store.ts';
import { ExhaustionBar, INK, LayoutSwitch, OUTLINE, exhaustionColour, insigniaShapes } from './AgentGrid.tsx';
import { ArmorIcon, SwordIcon } from './equipment-icons.tsx';
import type { HelpPart, HelpSymbol } from './HelpNote.tsx';

/** How far the pointer moves before a press becomes a drag or a rectangle, in px, as in the Agent grid. */
const DRAG_THRESHOLD = 5;

/** AVIEW, Equip grid, Weapon glyph: the silhouette of each kind on the 40-unit square of an Equip badge. */
const SHAPES: Readonly<Record<WeaponGlyph['shape'], string>> = {
  knife: 'M8 22L28 10l3 1-17 12zM4 24l5-3 2 3-5 3z',
  pistol: 'M9 9h21v5H18l-2 9H9l2-9H9z',
  rifle: 'M3 11h33v4H18l-1 6h-5l1-6H9l-3 5H2l1-5z',
  machineGun: 'M2 10h36v5H22v7h-7v-7H9l-3 5H2z',
};
/** A laser Weapon's barrel is shorter, so that the ring at its muzzle stays on the square. */
const LASER_SHAPES: Readonly<Partial<Record<WeaponGlyph['shape'], string>>> = {
  pistol: 'M9 9h19v5H18l-2 9H9l2-9H9z',
  rifle: 'M3 11h30v4H18l-1 6h-5l1-6H9l-3 5H2l1-5z',
};
/** Where the ring at the muzzle of a laser Weapon stands. */
const MUZZLES: Readonly<Partial<Record<WeaponGlyph['shape'], { readonly x: number; readonly y: number }>>> = {
  pistol: { x: 30, y: 11.5 },
  rifle: { x: 35, y: 13 },
};
/** AVIEW, Equip grid, Armor shield: its outline, in the lower right of the square. */
const SHIELD = 'M31 24l6 2v5c0 4-3 6-6 7-3-1-6-3-6-7v-5z';

/** AVIEW, Equip grid, Weapon glyph: the silhouette in light ink with a dark outline, a laser's ring, a sight in Accent. */
export function WeaponGlyphShapes(props: { glyph: WeaponGlyph }) {
  const { shape, laser, augmented } = props.glyph;
  const ink = {
    fill: INK,
    stroke: OUTLINE,
    strokeWidth: 1.3,
    paintOrder: 'stroke',
    strokeLinejoin: 'round',
  } as const;
  const muzzle = laser ? MUZZLES[shape] : undefined;
  return (
    <g>
      <path d={(laser ? LASER_SHAPES[shape] : undefined) ?? SHAPES[shape]} {...ink} />
      {muzzle === undefined ? null : <circle cx={muzzle.x} cy={muzzle.y} r={3} {...ink} />}
      {augmented ? (
        <rect
          x={17}
          y={7}
          width={7}
          height={3}
          fill="var(--accent)"
          stroke={OUTLINE}
          strokeWidth={1}
          paintOrder="stroke"
        />
      ) : null}
    </g>
  );
}

/**
 * AVIEW, Equip grid, Armor shield: an outline filled from the bottom by its Armor's `base_armor` as a share of 50; the
 * Fallback Armor's is dashed and empty.
 */
export function ShieldShapes(props: { share: number | null; clip: string }) {
  if (props.share === null) {
    return (
      <path
        d={SHIELD}
        fill="none"
        stroke={INK}
        strokeOpacity={0.55}
        strokeWidth={1.2}
        strokeDasharray="2 1.5"
      />
    );
  }
  const height = 14 * props.share;
  return (
    <g>
      <clipPath id={props.clip}>
        <path d={SHIELD} />
      </clipPath>
      <path d={SHIELD} fill="rgb(13 13 11 / 53%)" />
      <rect x={24} y={38 - height} width={14} height={height} fill={INK} clipPath={`url(#${props.clip})`} />
      <path d={SHIELD} fill="none" stroke={OUTLINE} strokeWidth={1.2} />
    </g>
  );
}

/** AVIEW, Equip grid, Ammo short: a corner triangle in Warning at the top right. */
const AMMO_CORNER = 'M33 2l5 8h-10z';

/** AVIEW, Equip grid: what one Equip badge needs, so that the Help note can draw samples of made-up Agents. */
export interface EquipBadgeLook {
  readonly combatRating: number;
  readonly glyph: WeaponGlyph;
  /** The share of the shield its Armor fills, or null for the Fallback Armor. */
  readonly armor: number | null;
  readonly insignia: RankInsignia | null;
  readonly exhaustion: number;
  readonly ammoShort: boolean;
}

/** The `shot` of every Weapon, by Weapon, which its glyph is drawn from. */
export type WeaponShots = ReadonlyMap<string, GameDataView['weapons'][number]['shot']>;

export function weaponShots(gameData: GameDataView | null): WeaponShots {
  return new Map((gameData?.weapons ?? []).map((weapon) => [weapon.id, weapon.shot]));
}

const UNKNOWN_GLYPH: WeaponGlyph = { shape: 'pistol', laser: false, augmented: false };

function glyphOf(weapon: string, shots: WeaponShots): WeaponGlyph {
  const shot = shots.get(weapon);
  return shot === undefined ? UNKNOWN_GLYPH : weaponGlyph(shot);
}

export function equipBadgeLook(
  agent: AgentView,
  ranks: readonly RankThreshold[],
  shots: WeaponShots,
  fallbackArmor: string,
): EquipBadgeLook {
  return {
    combatRating: agent.combatRating ?? 0,
    glyph: glyphOf(agent.weapon, shots),
    armor: agent.armor === fallbackArmor ? null : shieldFill(agent.baseArmor),
    insignia: rankOf(agent.skillHundredths, ranks)?.insignia ?? null,
    exhaustion: agent.exhaustion,
    ammoShort: agent.ammoShort,
  };
}

/** AVIEW, Equip grid: the 40 px square of one Agent, without text; while an Item is dragged, the change of its CR. */
export function EquipBadge(props: {
  look: EquipBadgeLook;
  levels: ExhaustionLevels;
  agent?: string;
  label?: string;
  className?: string;
  testId?: string;
  /** The change of CR the dragged Item would make, or null when none is shown. */
  delta?: number | null;
}) {
  const { look } = props;
  const clip = useId();
  const delta = props.delta ?? null;
  return (
    <div
      className={`agent-badge equip-badge${props.className === undefined ? '' : ` ${props.className}`}`}
      style={
        {
          '--badge-fill': `color-mix(in srgb, var(--positive) ${combatRatingTint(look.combatRating)}%, var(--raised))`,
        } as CSSProperties
      }
      data-agent={props.agent}
      data-testid={props.testId}
      aria-label={props.label}
      role={props.label === undefined ? undefined : 'img'}
    >
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <WeaponGlyphShapes glyph={look.glyph} />
        {look.insignia === null ? null : (
          <g transform="translate(-3 22) scale(.9)">{insigniaShapes(look.insignia)}</g>
        )}
        <g transform="translate(0 -3)">
          <ShieldShapes share={look.armor} clip={clip} />
        </g>
        {look.ammoShort ? (
          <path d={AMMO_CORNER} fill="var(--warning)" stroke={OUTLINE} strokeWidth={1} />
        ) : null}
      </svg>
      <ExhaustionBar exhaustion={look.exhaustion} levels={props.levels} />
      {delta === null ? null : (
        <span
          className={`equip-badge-delta figure ${delta > 0 ? 'tone-good' : delta < 0 ? 'tone-bad' : 'muted'}`}
          data-testid={props.agent === undefined ? undefined : `equip-delta-${props.agent}`}
        >
          {signedText(delta)}
        </span>
      )}
    </div>
  );
}

/** AVIEW, Equip grid: the glyph of an Item rack, its Weapon's silhouette or its Armor's shield. */
function RackGlyph(props: { rack: ItemRack; shots: WeaponShots }) {
  const clip = useId();
  const { rack } = props;
  return rack.kind === 'weapon' ? (
    <svg className="item-rack-glyph" viewBox="0 5 40 20" aria-hidden="true">
      <WeaponGlyphShapes glyph={glyphOf(rack.id, props.shots)} />
    </svg>
  ) : (
    <svg className="item-rack-glyph" viewBox="0 20 40 20" aria-hidden="true">
      <ShieldShapes share={rack.fallback ? null : shieldFill(rack.stat)} clip={clip} />
    </svg>
  );
}

/** AVIEW, Equip grid: the order control of the title row, in place of the column headers. */
export function EquipOrderControl(props: { order: EquipOrder; onChange: (order: EquipOrder) => void }) {
  return (
    <div className="chips control-backdrop equip-order" role="group" aria-label="Order the Equip badges">
      {EQUIP_ORDERS.map((key) => (
        <button
          key={key}
          type="button"
          className={props.order === key ? 'chip chip-on' : 'chip'}
          aria-pressed={props.order === key}
          title={EQUIP_ORDER_TOOLTIPS[key]}
          data-testid={`equip-order-${key}`}
          data-sound="select"
          onClick={() => {
            props.onChange(key);
          }}
        >
          {EQUIP_ORDER_LABELS[key]}
        </button>
      ))}
    </div>
  );
}

/**
 * AVIEW, Equip grid, and MVIEW, Deploy grid: the Table and Grid switch of the Agents View, which sets the same setting,
 * in the title rows of the Equip table, the Equip grid, the Deploy table, and the Deploy grid, so that the Player
 * switches either way from each; in a grid, the order control beside it on the same Control backdrop.
 */
export function EquipViewControls(props: {
  layout: AgentsViewLayout;
  /** The order of the Equip badges, or null in a table, which its column headers order. */
  order: EquipOrder | null;
  onOrder: (order: EquipOrder) => void;
}) {
  return (
    <div className="control-backdrop equip-view-controls">
      <LayoutSwitch
        layout={props.layout}
        stacked
        gridTooltip="Show the Agents as Equip badges to drag Items onto"
      />
      {props.order === null ? null : <EquipOrderControl order={props.order} onChange={props.onOrder} />}
    </div>
  );
}

/** AVIEW, Equip grid: how to select, equip one Agent, and equip many at once, the first column of its Help note. */
export const EQUIP_HELP_PARTS: readonly HelpPart[] = [
  {
    heading: 'Select',
    text: 'a click on an Equip badge selects its Agent alone; Shift-click or Ctrl-click adds it to the selection or removes it; Shift-drag draws a rectangle that adds every Equip badge it touches; a group name adds every Agent of its group. Escape, or a click on the empty Equip grid, clears the selection.',
  },
  { heading: 'Equip one Agent', text: 'drag an Item rack onto its Equip badge.' },
  {
    heading: 'Equip many at once',
    text: 'select their Equip badges, then press an Item rack, or drag it onto any selected Equip badge. Each selected Agent gets one, as far as the count lasts, skipping those that already wear it; the line under the title row then says how many got one and how many went without.',
  },
  {
    heading: 'While dragging',
    text: 'each Equip badge shows the change of CR the Item would make, and the line under the title row sums it over the Agents the drop would equip.',
  },
  {
    heading: 'Pointer on an Item rack',
    text: 'outlines the Equip badge of every Agent that wears its Item.',
  },
  { heading: 'Order', text: 'CR, Equip., Weapon, and Armor order the Equip badges, highest first.' },
  { heading: 'Undo Action', text: 'takes back each equipping.' },
];

/** MVIEW, Deploy grid: the Help note of the Equip grid, with how the team is picked and what Best kit does. */
export const DEPLOY_HELP_PARTS: readonly HelpPart[] = [
  ...EQUIP_HELP_PARTS.slice(0, -1),
  {
    heading: 'Team',
    text: 'drag Equip badges into Team to check their Agents, and back into Deployable to uncheck them. An Item that an Agent outside the team wears counts as available to the team, so each Item rack shows store + others.',
  },
  {
    heading: 'Best kit',
    text: 'gives each team member, from the highest effective skill down, the best Weapon and Armor available to the team, where it beats what it wears.',
  },
  ...EQUIP_HELP_PARTS.slice(-1),
];

const SAMPLE_LOOK: EquipBadgeLook = {
  combatRating: 500,
  glyph: UNKNOWN_GLYPH,
  armor: 0.4,
  insignia: null,
  exhaustion: 0,
  ammoShort: false,
};

/** A row of made-up Equip badges, each over the value at which it looks so. */
function EquipBadgeSteps(props: {
  levels: ExhaustionLevels;
  wide?: boolean;
  steps: readonly {
    readonly label: string;
    readonly look: Partial<EquipBadgeLook>;
    readonly delta?: number;
  }[];
}) {
  return (
    <span className={props.wide === true ? 'help-note-steps help-note-steps-wide' : 'help-note-steps'}>
      {props.steps.map((step) => (
        <span key={step.label} className="help-note-step">
          <EquipBadge
            levels={props.levels}
            look={{ ...SAMPLE_LOOK, ...step.look }}
            delta={step.delta ?? null}
          />
          {step.label}
        </span>
      ))}
    </span>
  );
}

/** AVIEW, Equip grid: each look of an Equip badge beside what it stands for, the second column of the Help note. */
export function equipHelpSymbols(
  levels: ExhaustionLevels,
  ranks: readonly RankThreshold[],
  gameData: GameDataView | null,
  fallbackArmor: string,
): HelpSymbol[] {
  const line = (heading: string, text: string, figure: ReactNode): HelpSymbol => ({
    symbol: null,
    accent: false,
    heading,
    text,
    figure,
  });
  const tintSteps = [0, 0.25, 0.5, 0.75, 1].map((share) => Math.round(share * FULL_TINT_COMBAT_RATING));
  const exhaustionSteps = [0, levels.warning + 1, levels.high, levels.danger, 100, 150, 200];
  const insignias = ranks
    .filter((rank) => rank.mark !== null && rank.count !== null)
    .sort((a, b) => a.minBaseSkill - b.minBaseSkill);
  const weapons = [...(gameData?.weapons ?? [])].sort((a, b) => a.damage - b.damage);
  const armors = [...(gameData?.armors ?? [])]
    .filter((armor) => armor.price !== null || armor.id === fallbackArmor)
    .sort((a, b) => a.armor - b.armor);
  return [
    line(
      'Tint',
      'CR: the stronger the Agent, the brighter the Equip badge, fully at 1,000.',
      <EquipBadgeSteps
        levels={levels}
        steps={tintSteps.map((cr) => ({ label: groupDigits(cr), look: { combatRating: cr } }))}
      />,
    ),
    line(
      'Weapon',
      'the silhouette of its kind, i.e. knife, pistol, rifle, or machine gun; a laser Weapon adds a ring at the muzzle, and an augmented one a sight in Accent.',
      <EquipBadgeSteps
        levels={levels}
        wide
        steps={weapons.map((weapon) => ({ label: weapon.name, look: { glyph: weaponGlyph(weapon.shot) } }))}
      />,
    ),
    line(
      'Armor',
      "a shield filled from the bottom by its Armor's base_armor as a share of 50; the Fallback Armor's is dashed and empty.",
      <EquipBadgeSteps
        levels={levels}
        steps={armors.map((armor) => ({
          label: groupDigits(armor.armor),
          look: { armor: armor.id === fallbackArmor ? null : shieldFill(armor.armor) },
        }))}
      />,
    ),
    line(
      'Mark',
      'the Rank insignia, in the lower left; a Rank without one shows none.',
      <EquipBadgeSteps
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
      'Bottom bar',
      'exhaustion, its length a share of 100 in the colour of its condition; above 100 a deeper red fills it again, wholly at 200.',
      <EquipBadgeSteps
        levels={levels}
        steps={exhaustionSteps.map((exhaustion) => ({
          label: groupDigits(exhaustion),
          look: { exhaustion },
        }))}
      />,
    ),
    line(
      'Corner',
      'Ammo short: Storage holds too few rounds for its Weapon.',
      <EquipBadgeSteps levels={levels} steps={[{ label: 'Ammo short', look: { ammoShort: true } }]} />,
    ),
    line(
      'Change',
      'while an Item rack is dragged, the change of CR its Item would make.',
      <EquipBadgeSteps
        levels={levels}
        steps={[
          { label: 'Gain', look: {}, delta: 42 },
          { label: 'Loss', look: {}, delta: -18 },
        ]}
      />,
    ),
  ];
}

type BadgeGroup = EquipGroup<AgentView>;
type BadgeColumn = EquipColumn<AgentView>;

type Drag =
  | {
      readonly kind: 'item';
      readonly rack: ItemRack;
      readonly x: number;
      readonly y: number;
      /** The change of CR the Item would make to each Agent shown, as the engine previews it. */
      readonly deltas: Readonly<Record<string, number>>;
      readonly over: string | null;
    }
  | {
      readonly kind: 'agents';
      readonly ids: readonly string[];
      readonly from: string | null;
      readonly x: number;
      readonly y: number;
      readonly over: string | null;
    };

interface Band {
  readonly box: Box;
  readonly base: readonly string[];
  readonly hits: readonly string[];
}

/** A press not yet a drag or a rectangle. */
interface Press {
  readonly rack: ItemRack | null;
  readonly agent: string | null;
  readonly x: number;
  readonly y: number;
  readonly shift: boolean;
  readonly additive: boolean;
}

export function EquipGrid(props: {
  state: CurrentLiveWorldStateView;
  retired: CurrentRetiredWorldStateView | null;
  gameData: GameDataView | null;
  ranks: readonly RankThreshold[];
  levels: ExhaustionLevels;
  locked: string | null;
  columns: readonly BadgeColumn[];
  racks: { readonly weapons: readonly ItemRack[]; readonly armors: readonly ItemRack[] };
  selected: readonly string[];
  onSelect: (ids: readonly string[]) => void;
  /** The `equipAgents` changes that put the Item on these Agents, as far as the count lasts. */
  plan: (agents: readonly string[], item: string) => EquipPlan;
  /** MVIEW, Deploy grid: moves dragged Equip badges into the group of that key, checking or unchecking them. */
  onMove?: (ids: readonly string[], group: string) => void;
}) {
  const { player } = theEngine();
  const { state, ranks, levels, selected, onSelect, locked } = props;
  const [hovered, setHovered] = useState<string | null>(null);
  const [hoveredRack, setHoveredRack] = useState<ItemRack | null>(null);
  const [message, setMessage] = useState<{ readonly text: string; readonly bad: boolean } | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [band, setBand] = useState<Band | null>(null);
  const root = useRef<HTMLDivElement | null>(null);
  const press = useRef<Press | null>(null);
  const live = useRef({ drag, band, selected, onSelect });
  live.current = { drag, band, selected, onSelect };

  const equipment = state.agency.equipment;
  const shots = useMemo(() => weaponShots(props.gameData), [props.gameData]);
  const byId = useMemo(() => new Map(state.agents.map((agent) => [agent.id, agent])), [state.agents]);
  const shown = props.columns.flatMap((column) =>
    column.groups.flatMap((group) => group.clusters.flatMap((cluster) => cluster.map((agent) => agent.id))),
  );
  const groupOfAgent = (id: string): string | null =>
    props.columns
      .flatMap((column) => column.groups)
      .find((group) => group.clusters.some((cluster) => cluster.some((agent) => agent.id === id)))?.key ??
    null;

  /** The Agents a drop on this Equip badge equips: the whole selection when it is selected, else its Agent alone. */
  const targetsOf = (agent: string): readonly string[] =>
    live.current.selected.includes(agent) ? live.current.selected : [agent];

  /** AVIEW, Equip grid: one `equipAgents` Player action, at once and without a confirmation. */
  const equip = (rack: ItemRack, agents: readonly string[]) => {
    if (locked !== null) {
      setMessage({ text: `Cannot equip: ${locked}`, bad: true });
      return;
    }
    const plan = props.plan(agents, rack.id);
    setMessage({ text: equipOutcomeText(rack.name, plan), bad: plan.without.length > 0 });
    if (plan.changes.length > 0) {
      playSound(SOUND.select);
      act(() => player.actions.equipAgents(plan.changes));
    }
  };

  // The gesture listens on the window, so that it follows the pointer outside the Equip grid and ends wherever it is
  // released, as in the Agent grid.
  useEffect(() => {
    const move = (event: PointerEvent) => {
      const started = press.current;
      const { drag: current, band: rectangle } = live.current;
      if (current !== null) {
        const under = document.elementFromPoint(event.clientX, event.clientY);
        const over =
          current.kind === 'item'
            ? (under?.closest<HTMLElement>('[data-agent]')?.dataset['agent'] ?? null)
            : (under?.closest('[data-drop]')?.getAttribute('data-drop') ?? null);
        setDrag({ ...current, x: event.clientX, y: event.clientY, over });
        return;
      }
      if (rectangle !== null && started !== null) {
        const box = rectangleOf(started.x, started.y, event.clientX, event.clientY);
        const hits: string[] = [];
        for (const element of root.current?.querySelectorAll<HTMLElement>('[data-agent]') ?? []) {
          const id = element.dataset['agent'] ?? '';
          if (touches(box, element.getBoundingClientRect())) {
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
      if (started.rack !== null) {
        // AVIEW, Equip grid: while an Item rack is dragged, each Equip badge shows the change of CR its Item would
        // make, as the engine previews it.
        const preview = player.queries.previewEquipment(started.rack.id, shown);
        const deltas: Record<string, number> = {};
        if (preview.ok) {
          for (const id of shown) {
            const rating = preview.value[id];
            const agent = byId.get(id);
            if (rating !== undefined && agent !== undefined) {
              deltas[id] = rating - (agent.combatRating ?? 0);
            }
          }
        }
        setHovered(null);
        setHoveredRack(null);
        setDrag({ kind: 'item', rack: started.rack, x: event.clientX, y: event.clientY, deltas, over: null });
        return;
      }
      if (started.shift) {
        setBand({
          box: rectangleOf(started.x, started.y, event.clientX, event.clientY),
          base: live.current.selected,
          hits: [],
        });
        return;
      }
      if (started.agent !== null && props.onMove !== undefined) {
        const ids = targetsOf(started.agent);
        setHovered(null);
        setDrag({
          kind: 'agents',
          ids,
          from: groupOfAgent(started.agent),
          x: event.clientX,
          y: event.clientY,
          over: null,
        });
        return;
      }
      // An Equip badge of the Equip grid is not dragged, because the Equip grid moves no Agent.
      press.current = null;
    };
    const up = (event: PointerEvent) => {
      const started = press.current;
      press.current = null;
      const { drag: current, band: rectangle, selected: chosen } = live.current;
      if (current !== null) {
        setDrag(null);
        if (current.kind === 'item') {
          if (current.over !== null) {
            equip(current.rack, targetsOf(current.over));
          }
        } else if (current.over !== null && current.over !== current.from) {
          playSound(SOUND.select);
          props.onMove?.(current.ids, current.over);
          live.current.onSelect([]);
        }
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
      if (started.rack !== null) {
        // AVIEW, Equip grid: pressing an Item rack equips every selected Agent.
        if (chosen.length === 0) {
          setMessage({ text: 'No Equip badge is selected.', bad: true });
          return;
        }
        equip(started.rack, chosen);
        return;
      }
      if (started.agent !== null) {
        playSound(SOUND.select);
        setMessage(null);
        live.current.onSelect(clickSelection(chosen, started.agent, started.additive || event.shiftKey));
        return;
      }
      if (!started.shift && chosen.length > 0) {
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

  // AVIEW, Equip grid: Escape clears the selection, before the Campaign screen sees it.
  useEffect(() => {
    if (selected.length === 0) {
      return undefined;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('.scrim') !== null) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      playSound(SOUND.back);
      onSelect([]);
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, [selected.length, onSelect]);

  const shownSelection = band === null ? selected : [...new Set([...band.base, ...band.hits])];
  const dragged = drag?.kind === 'agents' ? drag.ids : [];
  const wearers =
    hoveredRack === null
      ? null
      : new Set(
          state.agents.filter((agent) => agent[hoveredRack.kind] === hoveredRack.id).map((agent) => agent.id),
        );

  const badge = (agent: AgentView) => {
    const wearsDragged = drag?.kind === 'item' && agent[drag.rack.kind] === drag.rack.id;
    return (
      <EquipBadge
        key={agent.id}
        agent={agent.id}
        testId={`equip-badge-${agent.id}`}
        label={agent.name}
        look={equipBadgeLook(agent, ranks, shots, equipment.fallbackArmor)}
        levels={levels}
        delta={drag?.kind === 'item' && !wearsDragged ? (drag.deltas[agent.id] ?? null) : null}
        className={[
          shownSelection.includes(agent.id) ? 'agent-badge-selected' : '',
          dragged.includes(agent.id) ? 'agent-badge-dragged' : '',
          wearers?.has(agent.id) === true ? 'equip-badge-wearer' : '',
          drag?.kind === 'item' && drag.over !== null && targetsOf(drag.over).includes(agent.id)
            ? 'equip-badge-target'
            : '',
        ]
          .filter((name) => name !== '')
          .join(' ')}
      />
    );
  };

  const renderGroup = (group: BadgeGroup) => {
    const members = group.clusters.flat();
    const accepts = drag?.kind === 'agents' && group.drop && drag.from !== group.key;
    const mark = drag?.kind !== 'agents' || !group.drop ? '' : accepts ? ' drop-ok' : ' drop-refused';
    return (
      <section
        key={group.key}
        className={`assignment-group${mark}${drag?.kind === 'agents' && drag.over === group.key ? ' drop-over' : ''}`}
        data-drop={group.drop ? group.key : undefined}
        data-testid={`equip-group-${group.key}`}
      >
        <div className="assignment-group-head">
          <button
            type="button"
            className="assignment-group-name"
            data-testid={`equip-pick-${group.key}`}
            title="Select every Agent here"
            onClick={() => {
              playSound(SOUND.select);
              onSelect([...new Set([...selected, ...members.map((agent) => agent.id)])]);
            }}
          >
            {group.name}
          </button>
          <span className="figure muted assignment-group-count">{group.count}</span>
        </div>
        {group.clustered ? (
          <div className="agent-grid-clusters">
            {group.clusters.map((cluster) =>
              cluster.length === 0 ? null : (
                <div key={cluster[0]?.id} className="agent-grid-cluster equip-grid-cluster">
                  {cluster.map(badge)}
                </div>
              ),
            )}
          </div>
        ) : (
          <div className="agent-grid-tiles">
            {members.map(badge)}
            {Array.from({ length: group.slots }, (_, k) => (
              <span
                key={`slot-${k}`}
                className="agent-grid-slot equip-grid-slot"
                data-testid={`equip-slot-${group.key}`}
              />
            ))}
          </div>
        )}
      </section>
    );
  };

  const ammoOf = (id: string | null) =>
    id === null ? null : (equipment.items.find((item) => item.id === id) ?? null);

  const rackRow = (rack: ItemRack) => {
    const ammo = ammoOf(rack.ammoType);
    const plural = selected.length === 1 ? 'Agent' : 'Agents';
    return (
      <div
        key={rack.id}
        className={`item-rack${rackEmpty(rack) ? ' item-rack-empty' : ''}${drag?.kind === 'item' && drag.rack.id === rack.id ? ' item-rack-dragged' : ''}`}
        data-rack={rack.id}
        data-testid={`rack-${rack.id}`}
        title={
          selected.length === 0
            ? 'Drag onto an Equip badge to equip its Agent'
            : `Press to equip the ${groupDigits(selected.length)} selected ${plural}; drag onto an Equip badge to equip its Agent, or onto a selected one to equip them all`
        }
        onPointerEnter={() => {
          if (drag === null) {
            setMessage(null);
            setHoveredRack(rack);
          }
        }}
        onPointerLeave={() => {
          setHoveredRack(null);
        }}
      >
        <RackGlyph rack={rack} shots={shots} />
        <span className="item-rack-name">
          <span className="item-rack-title">
            {rack.name}{' '}
            <span className="figure secondary">
              {groupDigits(rack.stat)}
              {rack.kind === 'weapon' ? <SwordIcon /> : <ArmorIcon />}
            </span>
          </span>
          {rack.kind === 'weapon' ? (
            <small className={ammo?.ammoShort === true ? 'tone-bad' : 'muted'}>
              {ammo === null ? 'no ammo' : `${ammo.name} ${groupDigits(ammo.available)}`}
            </small>
          ) : null}
        </span>
        <span className="item-rack-count" data-testid={`rack-count-${rack.id}`}>
          {rack.fallback ? (
            <span className="figure">∞</span>
          ) : rack.others === null ? (
            <span className="figure">{groupDigits(rack.store ?? 0)}</span>
          ) : (
            <>
              <span className="figure">
                {groupDigits(rack.store ?? 0)} + {groupDigits(rack.others)}
              </span>
              <small className="muted">store + others</small>
            </>
          )}
        </span>
      </div>
    );
  };

  const hoveredAgent = hovered === null ? undefined : byId.get(hovered);
  const line = (): ReactNode => {
    if (drag?.kind === 'item') {
      if (drag.over === null) {
        return (
          <span>
            <strong>{drag.rack.name}</strong>
          </span>
        );
      }
      const targets = targetsOf(drag.over);
      const plan = props.plan(targets, drag.rack.id);
      const sum = plan.equipped.reduce((total, id) => total + (drag.deltas[id] ?? 0), 0);
      const one = targets.length === 1 ? byId.get(targets[0] ?? '') : undefined;
      return (
        <>
          <span>
            <strong>{drag.rack.name}</strong> →{' '}
            {one === undefined ? `${groupDigits(targets.length)} Agents` : one.name}
          </span>
          <span>
            CR{' '}
            <span className={`figure ${sum > 0 ? 'tone-good' : sum < 0 ? 'tone-bad' : 'muted'}`}>
              {signedText(sum)}
            </span>
          </span>
          {plan.without.length === 0 ? null : (
            <span className="tone-bad">{groupDigits(plan.without.length)} without one</span>
          )}
        </>
      );
    }
    if (drag?.kind === 'agents') {
      const count =
        drag.ids.length === 1
          ? (byId.get(drag.ids[0] ?? '')?.name ?? '1 Agent')
          : `${groupDigits(drag.ids.length)} Agents`;
      const target = props.columns
        .flatMap((column) => column.groups)
        .find((group) => group.key === drag.over);
      return target === undefined || target.key === drag.from ? (
        <span>Moving {count}</span>
      ) : (
        <span>
          {count} → <strong>{target.name}</strong>
        </span>
      );
    }
    if (message !== null) {
      return <span className={message.bad ? 'tone-bad' : undefined}>{message.text}</span>;
    }
    if (hoveredAgent !== undefined) {
      const rank = rankOf(hoveredAgent.skillHundredths, ranks);
      const gain = hoveredAgent.equipmentCombatRating ?? 0;
      return (
        <>
          <strong>{hoveredAgent.name}</strong>
          {rank === null ? null : <span>{rank.name}</span>}
          <span>
            CR <span className="figure">{groupDigits(hoveredAgent.combatRating ?? 0)}</span>{' '}
            <span className={`figure ${gain > 0 ? 'tone-good' : gain < 0 ? 'tone-bad' : 'muted'}`}>
              {signedText(gain)}
            </span>
          </span>
          <span>
            Skill <span className="figure">{groupDigits(hoveredAgent.effectiveSkill)}</span>
          </span>
          <span>
            Exh.{' '}
            <span className="figure" style={{ color: exhaustionColour(hoveredAgent.exhaustion, levels) }}>
              {groupDigits(hoveredAgent.exhaustion)}
            </span>
          </span>
          <span>
            {hoveredAgent.weaponName}{' '}
            <span className="figure">{groupDigits(hoveredAgent.baseWeaponDamage)}</span>
            {hoveredAgent.ammoShort ? <span className="tone-warning"> · Ammo short</span> : null}
          </span>
          <span>
            {hoveredAgent.armorName} <span className="figure">{groupDigits(hoveredAgent.baseArmor)}</span>
          </span>
          <span>{assignmentText(hoveredAgent, state, props.retired)}</span>
        </>
      );
    }
    if (hoveredRack !== null) {
      return (
        <>
          <strong>{hoveredRack.name}</strong>
          <span>Worn by {groupDigits(wearers?.size ?? 0)}</span>
        </>
      );
    }
    return <span className="muted">{groupDigits(selected.length)} selected</span>;
  };

  return (
    <div
      ref={root}
      className={`equip-board${drag === null ? '' : ' agent-grid-dragging'}`}
      data-testid="equip-badge-grid"
      onPointerDown={(event) => {
        if (event.button !== 0) {
          return;
        }
        const element = event.target as Element;
        if (element.closest('button') !== null) {
          return;
        }
        const rackId = element.closest<HTMLElement>('[data-rack]')?.dataset['rack'];
        const rack =
          rackId === undefined
            ? null
            : ([...props.racks.weapons, ...props.racks.armors].find((item) => item.id === rackId) ?? null);
        const agent = element.closest<HTMLElement>('[data-agent]')?.dataset['agent'] ?? null;
        if (event.shiftKey || agent !== null || rack !== null) {
          // No text is selected while a rectangle is drawn or an Item rack or Equip badge is dragged.
          event.preventDefault();
        }
        press.current = {
          rack,
          agent,
          x: event.clientX,
          y: event.clientY,
          shift: event.shiftKey && rack === null,
          additive: event.shiftKey || event.ctrlKey || event.metaKey,
        };
      }}
      onPointerOver={(event) => {
        if (drag !== null) {
          return;
        }
        const id = (event.target as Element).closest<HTMLElement>('[data-agent]')?.dataset['agent'] ?? null;
        if (id !== null && id !== hovered) {
          // What a drop or a press did stays in the line until the pointer rests on another Equip badge.
          setMessage(null);
        }
        setHovered(id);
      }}
      onPointerLeave={() => {
        setHovered(null);
      }}
    >
      <div className="agent-grid-line" data-testid="equip-grid-line">
        {line()}
      </div>
      <div className="equip-board-body">
        <div
          className="agent-grid-columns equip-grid-columns"
          style={{ gridTemplateColumns: `repeat(${props.columns.length}, minmax(0, 1fr))` }}
        >
          {props.columns.map((column, at) => (
            <div key={column.name ?? at} className="agent-grid-column">
              {column.name === null ? null : <div className="agent-grid-column-name">{column.name}</div>}
              {column.groups.map(renderGroup)}
            </div>
          ))}
        </div>
        <aside className="item-racks" data-testid="item-racks">
          <div className="agent-grid-column-name">Weapons</div>
          {props.racks.weapons.map(rackRow)}
          <div className="agent-grid-column-name item-racks-armor">Armors</div>
          {props.racks.armors.map(rackRow)}
        </aside>
      </div>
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
            drag.kind === 'item' ? (
              <div className="item-rack-ghost" style={{ left: drag.x + 12, top: drag.y + 12 }}>
                <RackGlyph rack={drag.rack} shots={shots} />
                {drag.rack.name}
              </div>
            ) : (
              <div className="agent-grid-ghost" style={{ left: drag.x + 10, top: drag.y + 10 }}>
                {drag.ids.slice(0, 6).map((id) => {
                  const agent = byId.get(id);
                  return agent === undefined ? null : (
                    <EquipBadge
                      key={id}
                      look={equipBadgeLook(agent, ranks, shots, equipment.fallbackArmor)}
                      levels={levels}
                    />
                  );
                })}
                {drag.ids.length > 1 ? (
                  <span className="agent-grid-ghost-count">{groupDigits(drag.ids.length)}</span>
                ) : null}
              </div>
            ),
            document.body,
          )}
    </div>
  );
}
