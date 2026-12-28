/**
 * AVIEW, Equip grid: while the Agents View layout is Grid, the Equip table stands as the Equip grid: each Agent an Equip
 * badge in its group, the Item racks at their right, so that the Player equips the whole roster by dragging Items. A
 * drag of an Item rack onto an Equip badge, or a press of an Item rack with Equip badges selected, makes one
 * `equipAgents` Player action, which Undo Action takes back; a drag of Equip badges moves their Agents as in the Agent
 * grid. MVIEW, Deploy grid: the same, with the Equip badges in a Team and a Deployable group, between which a drag
 * checks and unchecks their Agents.
 */
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  ATTRIBUTES,
  ATTRIBUTE_ABBREVIATIONS,
  type AgentView,
  type Attribute,
  type CurrentLiveWorldStateView,
  type CurrentRetiredWorldStateView,
  type EquipmentView,
  type GameDataView,
} from '../../engine/index.ts';
import { loadText, overloaded, weightText } from '../agent-figures.ts';
import {
  clickSelection,
  judgeTarget,
  pressHeldSort,
  pressHold,
  rectangleOf,
  targetOfKey,
  touches,
  type Box,
} from '../agent-grid.ts';
import { AttributeSymbol, INK, OUTLINE } from '../attribute-icon.tsx';
import { standoutAttribute } from '../attributes.ts';
import {
  ORDER_VALUES,
  SHADE_VALUES,
  badgeValueOf,
  rangeOf,
  tintPercent,
  type BadgeValue,
  type ValueRange,
} from '../badge-value.ts';
import {
  darkShade,
  exhaustionLevels,
  scaleGradient,
  type ColourScale,
  type ExhaustionLevels,
} from '../condition-scale.ts';
import {
  DEFAULT_DEPLOY_SORT,
  DEFAULT_EQUIP_SORT,
  EQUIP_ORDERS,
  NO_EXPLOSIVES,
  armoryOf,
  calledFor,
  countOn,
  equipOrderLabel,
  equipOrderTooltip,
  equipOutcomeText,
  fullText,
  loadPercent,
  loadWith,
  orderDeployBadges,
  orderEquipBadges,
  orderShare,
  rackEmpty,
  shieldFill,
  signedText,
  weaponGlyph,
  type DeploySort,
  type EquipColumn,
  type EquipGroup,
  type EquipPlan,
  type EquipSort,
  type ItemRack,
  type ItemRacks,
  type WeaponGlyph,
} from '../equip-grid.ts';
import { explosiveEffects, explosivesCarried } from '../explosives.ts';
import { groupDigits } from '../format.ts';
import { useSessionValue } from '../session-value.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { act, theEngine } from '../store.ts';
import { TINT_STEPS } from './AgentGrid.tsx';
import {
  AgentLines,
  BottomBar,
  ExhaustionBar,
  GridLine,
  HoldButton,
  OrderArrow,
  ValueSelect,
} from './badge-parts.tsx';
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
  // A short body with a stub of a barrel and a long magazine ahead of its grip.
  submachineGun: 'M6 10h24v2h4v2h-4v1h-5v8h-4v-8h-4l-1 6h-5l1-6H6z',
  // A long barrel over the fore-end that its user pumps.
  shotgun: 'M3 10h34v3h-6v4H21v-2h-3l-1 6h-5l1-6H9l-3 5H2l1-5z',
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

/** AVIEW, Equip grid, Explosives: a dot in Accent for each that the Agent carries, in rows of two from the bottom. */
function ExplosiveDots(props: { count: number }) {
  return (
    <g>
      {Array.from({ length: props.count }, (_, at) => (
        <circle
          key={at}
          cx={18.8 + (at % 2) * 4.1}
          cy={33 - Math.floor(at / 2) * 4.3}
          r={1.7}
          fill="var(--accent)"
          stroke={OUTLINE}
          strokeWidth={0.8}
        />
      ))}
    </g>
  );
}

/** AVIEW, Equip grid, Ammo short: a corner triangle in Warning at the top right. */
const AMMO_CORNER = 'M33 2l5 8h-10z';

/** AVIEW, Equip grid: what one Equip badge needs, so that the Help note can draw samples of made-up Agents. */
export interface EquipBadgeLook {
  /** The strength of its tint in percent; see `tintPercent`. */
  readonly tint: number;
  readonly glyph: WeaponGlyph;
  /** The share of the shield its Armor fills, or null for the Fallback Armor. */
  readonly armor: number | null;
  /** How many Explosives the Agent carries, each a dot. */
  readonly explosives: number;
  /** GUI, Attributes, Standout Attribute: drawn as a symbol, or null for an Agent without one. */
  readonly symbol: Attribute | null;
  /** The bar along its bottom edge: AVIEW, Equip grid, the Load; MVIEW, Deploy grid, exhaustion. */
  readonly bar:
    | { readonly kind: 'load'; readonly percent: number; readonly over: boolean }
    | { readonly kind: 'exhaustion'; readonly exhaustion: number };
  readonly ammoShort: boolean;
  readonly inTransit: boolean;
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
  options: {
    readonly shade: BadgeValue;
    readonly range: ValueRange;
    readonly shots: WeaponShots;
    readonly fallbackArmor: string;
    readonly deploy: boolean;
  },
): EquipBadgeLook {
  return {
    tint: tintPercent(badgeValueOf(agent, options.shade), options.range),
    glyph: glyphOf(agent.weapon, options.shots),
    armor: agent.armor === options.fallbackArmor ? null : shieldFill(agent.armorPoints),
    explosives: explosivesCarried(agent),
    symbol: standoutAttribute(agent),
    bar: options.deploy
      ? { kind: 'exhaustion', exhaustion: agent.exhaustion }
      : { kind: 'load', percent: loadPercent(agent), over: overloaded(agent) },
    ammoShort: agent.ammoShort,
    inTransit: agent.agentStatus === 'InTransit',
  };
}

/**
 * AVIEW, Equip grid: the square of one Agent, without text; while an Item is dragged, the change of their Combat rating.
 */
export function EquipBadge(props: {
  look: EquipBadgeLook;
  levels: ExhaustionLevels;
  agent?: string;
  label?: string;
  className?: string;
  testId?: string;
  /** The change of CR the dragged Item would make, or null when none is shown. */
  delta?: number | null;
  /** MVIEW, Deploy grid: the share of the left edge its bar fills, or null when it has none. */
  share?: number | null;
  /** MVIEW, Deploy grid: the colour scale of its bar, the Danger scale for exhaustion and the Merit scale otherwise. */
  scale?: ColourScale;
}) {
  const { look } = props;
  const clip = useId();
  const delta = props.delta ?? null;
  const share = props.share ?? null;
  return (
    <div
      className={`agent-badge equip-badge${look.inTransit ? ' agent-badge-transit' : ''}${props.className === undefined ? '' : ` ${props.className}`}`}
      style={
        {
          '--badge-fill': `color-mix(in srgb, var(--positive) ${look.tint}%, var(--raised))`,
        } as CSSProperties
      }
      data-agent={props.agent}
      data-testid={props.testId}
      aria-label={props.label}
      role={props.label === undefined ? undefined : 'img'}
    >
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <WeaponGlyphShapes glyph={look.glyph} />
        {look.symbol === null ? null : (
          <AttributeSymbol attribute={look.symbol} transform="translate(1.5 20) scale(.62)" />
        )}
        <g transform="translate(0 -3)">
          <ShieldShapes share={look.armor} clip={clip} />
        </g>
        <ExplosiveDots count={look.explosives} />
        {look.ammoShort ? (
          <path d={AMMO_CORNER} fill="var(--warning)" stroke={OUTLINE} strokeWidth={1} />
        ) : null}
      </svg>
      {look.bar.kind === 'load' ? (
        <BottomBar percent={look.bar.percent} colour={look.bar.over ? 'var(--warning)' : 'var(--text)'} />
      ) : (
        <ExhaustionBar exhaustion={look.bar.exhaustion} levels={props.levels} />
      )}
      {share === null ? null : (
        <span className="equip-badge-share-track" aria-hidden="true">
          <span
            className="equip-badge-share"
            style={{
              height: `${Math.round(share * 1000) / 10}%`,
              // The gradient spans the whole edge, so the bar shows the scale up to its value.
              backgroundImage: scaleGradient(props.scale ?? 'merit', darkShade(props.scale ?? 'merit')),
              backgroundSize: `100% ${share > 0 ? Math.round(10000 / share) / 100 : 100}%`,
            }}
            data-scale={props.scale ?? 'merit'}
            data-testid={props.agent === undefined ? undefined : `equip-share-${props.agent}`}
          />
        </span>
      )}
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

/**
 * AVIEW, Equip grid: the glyph of an Item rack: its Weapon's silhouette, its Armor's shield, or a dot with the letter by
 * which the tables name its Explosive, an empty one for No Explosives.
 */
function RackGlyph(props: { rack: ItemRack; shots: WeaponShots }) {
  const clip = useId();
  const { rack } = props;
  switch (rack.kind) {
    case 'weapon':
      return (
        <svg className="item-rack-glyph" viewBox="0 5 40 20" aria-hidden="true">
          <WeaponGlyphShapes glyph={glyphOf(rack.id, props.shots)} />
        </svg>
      );
    case 'armor':
      return (
        <svg className="item-rack-glyph" viewBox="0 20 40 20" aria-hidden="true">
          <ShieldShapes share={rack.fallback ? null : shieldFill(rack.stat)} clip={clip} />
        </svg>
      );
    case 'explosive':
      return (
        <svg className="item-rack-glyph" viewBox="0 0 40 20" aria-hidden="true">
          {rack.fallback ? (
            <circle
              cx={20}
              cy={10}
              r={7.5}
              fill="none"
              stroke={INK}
              strokeOpacity={0.55}
              strokeWidth={1.2}
              strokeDasharray="2 1.5"
            />
          ) : (
            <>
              <circle cx={20} cy={10} r={8} fill="var(--accent)" stroke={OUTLINE} strokeWidth={1.2} />
              <text className="item-rack-letter" x={20} y={10}>
                {rack.name.slice(0, 1).toUpperCase()}
              </text>
            </>
          )}
        </svg>
      );
  }
}

/** AVIEW, Equip grid: the sort control in the header of one group, as an Assignment group's in the Agent grid. */
function EquipSortControl(props: {
  group: string;
  name: string;
  sort: EquipSort;
  shade: BadgeValue;
  /** The Equip badges of the group in the order they stand in now, which the Hold button holds. */
  shown: readonly string[];
  onChange: (sort: EquipSort) => void;
}) {
  return (
    <span className="assignment-group-sorts" role="group" aria-label={`Order ${props.name}`}>
      {EQUIP_ORDERS.map((key) => {
        const on = props.sort.key === key;
        return (
          <button
            key={key}
            type="button"
            className={on ? 'chip chip-on' : 'chip'}
            aria-pressed={on}
            title={equipOrderTooltip(key, props.shade)}
            data-testid={`equip-sort-${props.group}-${key}`}
            data-sound="select"
            onClick={() => {
              props.onChange(pressHeldSort(props.sort, key));
            }}
          >
            {equipOrderLabel(key, props.shade)}
            <OrderArrow on={on} reversed={props.sort.reversed} />
          </button>
        );
      })}
      <HoldButton
        held={props.sort.held !== null}
        testId={`equip-hold-${props.group}`}
        onPress={() => {
          props.onChange(pressHold(props.sort, props.shown));
        }}
      />
    </span>
  );
}

/**
 * MVIEW, Deploy grid, Order by: the value that orders both groups and that the bar at the left edge of each Equip badge
 * tells, with the arrow that reverses the order and the Hold button.
 */
function DeployOrder(props: {
  sort: DeploySort;
  /** The Equip badges of both groups in the order they stand in now, which the Hold button holds. */
  shown: readonly string[];
  onChange: (sort: DeploySort) => void;
}) {
  const { sort } = props;
  return (
    <span className="deploy-order">
      <ValueSelect
        label="Order by"
        tooltip="The value that orders the Equip badges and that the bar at their left edge tells"
        value={sort.key}
        options={ORDER_VALUES}
        testId="order-by"
        onChange={(key) => {
          props.onChange({ key, reversed: false, held: null });
        }}
      />
      <button
        type="button"
        className="chip"
        aria-label="Reverse the order"
        aria-pressed={sort.reversed}
        title="Reverse the order"
        data-testid="order-reverse"
        data-sound="select"
        onClick={() => {
          props.onChange(pressHeldSort(sort, sort.key));
        }}
      >
        <OrderArrow on reversed={sort.reversed} />
      </button>
      <HoldButton
        held={sort.held !== null}
        testId="order-hold"
        onPress={() => {
          props.onChange(pressHold(sort, props.shown));
        }}
      />
    </span>
  );
}

/** AVIEW, Equip grid, and MVIEW, Deploy grid: how to select and equip, which both Help notes share. */
const SHARED_HELP_PARTS: readonly HelpPart[] = [
  {
    heading: 'Select',
    text: 'a click on an Equip badge adds its Agent to the selection, or removes them when they are selected; a Ctrl-click opens its Agent details; a drag from the empty Equip grid draws a rectangle that adds every Equip badge it touches; a group name adds every Agent of its group. Escape, or a click on the empty Equip grid, clears the selection.',
  },
  { heading: 'Equip one Agent', text: 'drag an Item rack onto its Equip badge.' },
  {
    heading: 'Equip many at once',
    text: 'select their Equip badges, then press an Item rack, or drag it onto any selected Equip badge. Each selected Agent gets one, as far as the count lasts, skipping those who already wear it; the line above the grid then says how many got one and how many went without.',
  },
  {
    heading: 'Explosives',
    text: 'each press or drag gives one more of the Explosive to every Agent who can still carry more. No Explosives takes all of them off.',
  },
  {
    heading: 'While dragging',
    text: 'the Equip badges are coloured by the Attribute that the Item calls for: Shooting accuracy for a Weapon that shoots, Melee skill for a knife, Strength for an Armor, and Throwing accuracy for an Explosive. Each shows the change of CR that a Weapon or an Armor would make, and the line above the grid sums it over the Agents the drop would equip.',
  },
  {
    heading: 'Pointer on an Item rack',
    text: 'outlines the Equip badge of every Agent who has its Item.',
  },
];

/** AVIEW, Equip grid: the first column of its Help note. */
export const EQUIP_HELP_PARTS: readonly HelpPart[] = [
  ...SHARED_HELP_PARTS,
  {
    heading: 'Shade by',
    text: 'names the value that colours the Equip badges: the Average level, the Combat rating, or one Attribute.',
  },
  {
    heading: 'Order',
    text: "the value under Shade by, Equip., Weapon, and Armor in a group's header order its Equip badges, highest first; pressed again, the order reverses. The button of three level bars holds the order, so that no Equip badge moves while it is equipped, until it or an order is pressed again.",
  },
  {
    heading: 'Move Agents',
    text: "drag Equip badges onto Standby, Training, Contracting, or an Investigation's cluster, as in the Agent grid.",
  },
  { heading: 'Undo Action', text: 'takes back each equipping and each move.' },
];

/** MVIEW, Deploy grid: the Help note of the Equip grid, with how the team is picked and what Best kit does. */
export const DEPLOY_HELP_PARTS: readonly HelpPart[] = [
  ...SHARED_HELP_PARTS,
  {
    heading: 'Order by',
    text: 'names the value that orders the Equip badges of both groups: the Combat rating, exhaustion, or one Attribute. The arrow beside it reverses the order. The button of three level bars holds it, so that no Equip badge moves until it is pressed again.',
  },
  {
    heading: 'Team',
    text: 'drag Equip badges into Team to check their Agents, and back into Deployable to uncheck them. An Item that an Agent outside the team has counts as available to the team, so each Item rack shows store + others.',
  },
  {
    heading: 'Best kit',
    text: 'gives each team member, from the highest Average level down, the best Weapon and Armor available to the team that they can carry, where it beats what they wear. Then the team shares out the Explosives, one to each in turn.',
  },
  { heading: 'Undo Action', text: 'takes back each equipping.' },
];

const SAMPLE_LOOK: EquipBadgeLook = {
  tint: tintPercent(0.5, { lowest: 0, highest: 1 }),
  glyph: UNKNOWN_GLYPH,
  armor: 0.4,
  explosives: 0,
  symbol: null,
  bar: { kind: 'load', percent: 0, over: false },
  ammoShort: false,
  inTransit: false,
};

/** A row of made-up Equip badges, each over the value at which it looks so. */
function EquipBadgeSteps(props: {
  levels: ExhaustionLevels;
  wide?: boolean;
  steps: readonly {
    readonly label: string;
    readonly look: Partial<EquipBadgeLook>;
    readonly delta?: number;
    readonly share?: number;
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
            share={step.share ?? null}
          />
          {step.label}
        </span>
      ))}
    </span>
  );
}

/**
 * AVIEW, Equip grid, and MVIEW, Deploy grid with `deploy`: each look of an Equip badge beside what it stands for, the
 * second column of the Help note.
 */
export function equipHelpSymbols(
  gameData: GameDataView | null,
  {
    fallbackWeapon,
    fallbackArmor,
    explosivesPerAgent,
  }: Pick<EquipmentView, 'fallbackWeapon' | 'fallbackArmor' | 'explosivesPerAgent'>,
  deploy = false,
): HelpSymbol[] {
  const levels = exhaustionLevels(gameData);
  const line = (heading: string, text: string, figure: ReactNode): HelpSymbol => ({
    symbol: null,
    accent: false,
    heading,
    text,
    figure,
  });
  const exhaustionSteps = [0, levels.warning + 1, levels.high, levels.danger, 100, 150, 200];
  // EQUIP, Item: a Weapon without a `price` other than the Fallback Weapon is no Item, so no Agent of a Campaign has it.
  const weapons = [...(gameData?.weapons ?? [])]
    .filter((weapon) => weapon.price !== null || weapon.id === fallbackWeapon)
    .sort((a, b) => a.damage - b.damage);
  const armors = [...(gameData?.armors ?? [])]
    .filter((armor) => armor.price !== null || armor.id === fallbackArmor)
    .sort((a, b) => a.armor - b.armor);
  return [
    line(
      'Tint',
      `${deploy ? 'the Combat rating' : 'the value under Shade by'}, from none at the lowest among the Agents that the grid shows to fully at the highest; while an Item is dragged, the Attribute it calls for.`,
      <EquipBadgeSteps
        levels={levels}
        steps={TINT_STEPS.map((step) => ({ label: step.label, look: { tint: step.tint } }))}
      />,
    ),
    line(
      'Weapon',
      'the silhouette of its kind, i.e. knife, pistol, submachine gun, shotgun, rifle, or machine gun; a laser Weapon adds a ring at the muzzle, and an augmented one a sight in Accent.',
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
      'Dots',
      'the Explosives that the Agent carries, a dot for each.',
      <EquipBadgeSteps
        levels={levels}
        steps={Array.from({ length: explosivesPerAgent }, (_, at) => ({
          label: groupDigits(at + 1),
          look: { explosives: at + 1 },
        }))}
      />,
    ),
    line(
      'Symbol',
      'the Attribute in which the Agent stands out, in the lower left: their highest, when it lies at least one level above their Average level.',
      <EquipBadgeSteps
        levels={levels}
        steps={ATTRIBUTES.map((attribute) => ({
          label: ATTRIBUTE_ABBREVIATIONS[attribute],
          look: { symbol: attribute },
        }))}
      />,
    ),
    ...(deploy
      ? [
          line(
            'Left bar',
            'the value under Order by, full at the highest among the Agents that the grid shows.',
            <EquipBadgeSteps
              levels={levels}
              steps={[0.25, 0.5, 0.75, 1].map((share) => ({
                label: `${groupDigits(100 * share)}%`,
                look: {},
                share,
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
                look: { bar: { kind: 'exhaustion', exhaustion } },
              }))}
            />,
          ),
        ]
      : [
          line(
            'Bottom bar',
            'the Load, i.e. the weight the Agent carries, full at their Carrying capacity and yellow above it, because whoever carries more goes slower in a fight.',
            <EquipBadgeSteps
              levels={levels}
              steps={[
                { label: '25%', look: { bar: { kind: 'load', percent: 25, over: false } } },
                { label: '50%', look: { bar: { kind: 'load', percent: 50, over: false } } },
                { label: '100%', look: { bar: { kind: 'load', percent: 100, over: false } } },
                { label: 'Above', look: { bar: { kind: 'load', percent: 100, over: true } } },
              ]}
            />,
          ),
        ]),
    line(
      'Corner',
      'Ammo short: Storage holds too few rounds for its Weapon.',
      <EquipBadgeSteps levels={levels} steps={[{ label: 'Ammo short', look: { ammoShort: true } }]} />,
    ),
    line(
      'Hatching',
      'In transit; the Agent cannot take orders until they arrive.',
      <EquipBadgeSteps levels={levels} steps={[{ label: 'In transit', look: { inTransit: true } }]} />,
    ),
    line(
      'Change',
      'while a Weapon or an Armor is dragged, the change of CR it would make.',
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

/** How dragged Equip badges move their Agents onto a drop target. */
export interface EquipMoves {
  /** The reason the drop target refuses the Agents, or null when it accepts them. */
  readonly judge: (ids: readonly string[], drop: string) => string | null;
  readonly move: (ids: readonly string[], drop: string) => void;
  /** What the line above the grid calls the drop target, e.g. "Training" or "this Investigation". */
  readonly name: (drop: string) => string;
}

/**
 * AVIEW, Equip grid: dragged Equip badges move their Agents as dragged Agent badges do, to an Assignment or an
 * Investigation, each drop judged by Action preview and made as one Player action at once.
 */
export function assignmentMoves(locked: string | null): EquipMoves {
  const { player } = theEngine();
  return {
    judge: (ids, drop) => {
      const target = targetOfKey(drop);
      if (locked !== null || target === null) {
        return locked ?? 'Unavailable.';
      }
      return judgeTarget(target, ids, [], (request) => {
        const preview = player.queries.previewAction(request);
        return !preview.ok
          ? preview.error.message
          : preview.value.available
            ? null
            : (preview.value.message ?? 'Unavailable.');
      }).reason;
    },
    move: (ids, drop) => {
      const target = targetOfKey(drop);
      if (target?.kind === 'assign') {
        act(() => player.actions.assignAgents(ids, target.assignment));
      } else if (target?.kind === 'investigation') {
        act(() => player.actions.assignAgentsToInvestigation(target.investigation, ids));
      }
    },
    name: (drop) => {
      const target = targetOfKey(drop);
      return target?.kind === 'assign' ? target.assignment : 'this Investigation';
    },
  };
}

type BadgeGroup = EquipGroup<AgentView>;
type BadgeColumn = EquipColumn<AgentView>;

type Drag =
  | {
      readonly kind: 'item';
      readonly rack: ItemRack;
      readonly x: number;
      readonly y: number;
      /**
       * The change of CR the Item would make to each Agent shown, as the engine previews it: for an Explosive, that of
       * one more of it. Empty for `NO_EXPLOSIVES`.
       */
      readonly deltas: Readonly<Record<string, number>>;
      readonly over: string | null;
    }
  | {
      readonly kind: 'agents';
      readonly ids: readonly string[];
      /** For each drop target, the reason it refuses the dragged Agents, or null when it accepts them. */
      readonly verdicts: Readonly<Record<string, string | null>>;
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
  /**
   * Pressed on the empty Equip grid, clear of the Item racks: moving draws the rectangle, and releasing without moving
   * clears the selection.
   */
  readonly empty: boolean;
  /** Pressed with Ctrl, or Command on a Mac: releasing without moving opens the Agent details. */
  readonly ctrl: boolean;
}

export function EquipGrid(props: {
  state: CurrentLiveWorldStateView;
  retired: CurrentRetiredWorldStateView | null;
  gameData: GameDataView | null;
  levels: ExhaustionLevels;
  locked: string | null;
  columns: readonly BadgeColumn[];
  racks: ItemRacks;
  selected: readonly string[];
  onSelect: (ids: readonly string[]) => void;
  /** The `equipAgents` changes that put the Item on these Agents, as far as the count lasts. */
  plan: (agents: readonly string[], item: string) => EquipPlan;
  /**
   * How dragged Equip badges move their Agents onto a drop target of the `drop` or `clusterDrops` of a group: AVIEW,
   * Equip grid, to an Assignment or an Investigation, as in the Agent grid; MVIEW, Deploy grid, into Team or Deployable.
   */
  moves: EquipMoves;
  /** AVIEW, Selecting and dragging: a Ctrl-click on an Equip badge opens its Agent's Agent details. */
  onOpenDetails: (agent: string) => void;
  /** MVIEW, Deploy grid: one order for both groups, and larger Equip badges with the bar of its value. */
  deploy?: boolean;
}) {
  const deploy = props.deploy === true;
  const { player } = theEngine();
  const { state, levels, selected, onSelect, locked } = props;
  const [hovered, setHovered] = useState<string | null>(null);
  const [hoveredRack, setHoveredRack] = useState<ItemRack | null>(null);
  const [message, setMessage] = useState<{ readonly text: string; readonly bad: boolean } | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [band, setBand] = useState<Band | null>(null);
  // AVIEW, Equip grid, and MVIEW, Deploy grid: the orders and the value are kept for the Session.
  const [sorts, setSorts] = useSessionValue<Readonly<Record<string, EquipSort>>>('equipGrid.sorts', {});
  const [chosenShade, setShade] = useSessionValue<BadgeValue>('equipGrid.shade', 'combatRating');
  const [deploySort, setDeploySort] = useSessionValue<DeploySort>('deployGrid.sort', DEFAULT_DEPLOY_SORT);
  const root = useRef<HTMLDivElement | null>(null);
  const press = useRef<Press | null>(null);
  const live = useRef({ drag, band, selected, onSelect });
  live.current = { drag, band, selected, onSelect };
  const sortOf = (group: string) => sorts[group] ?? DEFAULT_EQUIP_SORT;
  const drops = props.columns.flatMap((column) =>
    column.groups.flatMap((group) => [group.drop, ...group.clusterDrops]),
  );

  const equipment = state.agency.equipment;
  const weights = useMemo(() => armoryOf(equipment, []).weights, [equipment]);
  const shots = useMemo(() => weaponShots(props.gameData), [props.gameData]);
  const byId = useMemo(() => new Map(state.agents.map((agent) => [agent.id, agent])), [state.agents]);
  const shown = props.columns.flatMap((column) =>
    column.groups.flatMap((group) => group.clusters.flatMap((cluster) => cluster.map((agent) => agent.id))),
  );
  /** The values of the Agents the grid shows. */
  const valuesOf = (value: BadgeValue): number[] =>
    shown.flatMap((id) => {
      const agent = byId.get(id);
      return agent === undefined ? [] : [badgeValueOf(agent, value)];
    });
  // AVIEW, Equip grid, Tint: the chosen value, MVIEW, Deploy grid, the Combat rating; and while an Item is dragged, the
  // Attribute it calls for.
  const shade: BadgeValue =
    drag?.kind === 'item'
      ? calledFor(drag.rack.kind, glyphOf(drag.rack.id, shots))
      : deploy
        ? 'combatRating'
        : chosenShade;
  const look = {
    shade,
    range: rangeOf(valuesOf(shade)),
    shots,
    fallbackArmor: equipment.fallbackArmor,
    deploy,
  };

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
    setMessage({
      text: equipOutcomeText(rack.name, plan, equipment.explosivesPerAgent),
      bad: plan.without.length + plan.full.length > 0,
    });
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
        // AVIEW, Equip grid: while an Item is dragged, each Equip badge shows the change of CR it would make, as the
        // engine previews it.
        const preview =
          started.rack.id === NO_EXPLOSIVES ? null : player.queries.previewEquipment(started.rack.id, shown);
        const deltas: Record<string, number> = {};
        if (preview?.ok === true) {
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
      if (started.empty) {
        setBand({
          box: rectangleOf(started.x, started.y, event.clientX, event.clientY),
          base: live.current.selected,
          hits: [],
        });
        return;
      }
      if (started.agent !== null) {
        // AVIEW, Equip grid: dragged Equip badges move their Agents, each drop target judged before the drop.
        const ids = targetsOf(started.agent);
        const verdicts: Record<string, string | null> = {};
        for (const drop of drops) {
          if (drop !== null) {
            verdicts[drop] = props.moves.judge(ids, drop);
          }
        }
        setHovered(null);
        setMessage(null);
        setDrag({ kind: 'agents', ids, verdicts, x: event.clientX, y: event.clientY, over: null });
        return;
      }
      press.current = null;
    };
    const up = () => {
      const started = press.current;
      press.current = null;
      const { drag: current, band: rectangle, selected: chosen } = live.current;
      if (current !== null) {
        setDrag(null);
        if (current.kind === 'item') {
          if (current.over !== null) {
            equip(current.rack, targetsOf(current.over));
          }
        } else if (current.over !== null) {
          const reason = current.verdicts[current.over];
          if (reason === null) {
            playSound(SOUND.select);
            live.current.onSelect([]);
            props.moves.move(current.ids, current.over);
          } else if (reason !== undefined) {
            setMessage({ text: `Cannot move: ${reason}`, bad: true });
          }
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
      if (started.agent !== null && started.ctrl) {
        // AVIEW, Selecting and dragging: a Ctrl-click opens the Agent details.
        playSound(SOUND.select);
        props.onOpenDetails(started.agent);
        return;
      }
      if (started.agent !== null) {
        playSound(SOUND.select);
        setMessage(null);
        live.current.onSelect(clickSelection(chosen, started.agent));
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
      : new Set(state.agents.filter((agent) => countOn(agent, hoveredRack) > 0).map((agent) => agent.id));

  // MVIEW, Deploy grid: the highest value of its order among the Agents it shows, which fills the bar of an Equip badge.
  const highest = deploy ? rangeOf(valuesOf(deploySort.key)).highest : 0;

  const badge = (agent: AgentView) => {
    const wearsDragged = drag?.kind === 'item' && countOn(agent, drag.rack) > 0;
    return (
      <EquipBadge
        key={agent.id}
        agent={agent.id}
        testId={`equip-badge-${agent.id}`}
        label={agent.name}
        look={equipBadgeLook(agent, look)}
        levels={levels}
        share={deploy ? orderShare(badgeValueOf(agent, deploySort.key), highest) : null}
        scale={deploySort.key === 'exhaustion' ? 'danger' : 'merit'}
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

  /** The data attributes of a drop target, and how a drag of Equip badges marks it: accepted, or faded with its reason. */
  const dropProps = (drop: string | null) => {
    if (drop === null) {
      return { 'data-drop': undefined, className: '', title: undefined };
    }
    const verdict = drag?.kind === 'agents' ? drag.verdicts[drop] : undefined;
    const mark = verdict === undefined ? '' : verdict === null ? ' drop-ok' : ' drop-refused';
    return {
      'data-drop': drop,
      className: `${mark}${drag?.kind === 'agents' && drag.over === drop ? ' drop-over' : ''}`,
      title: verdict ?? undefined,
    };
  };

  /** The Equip badges of a group in their order, by cluster. */
  const orderedClusters = (group: BadgeGroup) =>
    group.clusters.map((cluster) =>
      deploy
        ? orderDeployBadges(cluster, deploySort)
        : orderEquipBadges(cluster, sortOf(group.key), chosenShade),
    );

  const renderGroup = (group: BadgeGroup) => {
    const clusters = orderedClusters(group);
    const members = clusters.flat();
    const groupDrop = dropProps(group.drop);
    return (
      <section
        key={group.key}
        className={`assignment-group${groupDrop.className}`}
        data-drop={groupDrop['data-drop']}
        title={groupDrop.title}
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
          {/* MVIEW, Deploy grid: both groups share the one order in the line above the grid. */}
          {deploy ? null : (
            <EquipSortControl
              group={group.key}
              name={group.name}
              sort={sortOf(group.key)}
              shade={chosenShade}
              shown={members.map((agent) => agent.id)}
              onChange={(next) => {
                setSorts({ ...sorts, [group.key]: next });
              }}
            />
          )}
        </div>
        {group.clustered ? (
          <div className="agent-grid-clusters">
            {clusters.map((cluster, at) => {
              if (cluster.length === 0) {
                return null;
              }
              const clusterDrop = dropProps(group.clusterDrops[at] ?? null);
              return (
                <div
                  key={group.clusterDrops[at] ?? cluster[0]?.id}
                  className={`agent-grid-cluster equip-grid-cluster${clusterDrop.className}`}
                  data-drop={clusterDrop['data-drop']}
                  title={clusterDrop.title}
                  data-testid={
                    clusterDrop['data-drop'] === undefined
                      ? undefined
                      : `equip-cluster-${clusterDrop['data-drop']}`
                  }
                >
                  {cluster.map(badge)}
                </div>
              );
            })}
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
            {rack.kind === 'explosive' && rack.stat === 0 ? null : (
              <span className="figure secondary">
                {groupDigits(rack.stat)}
                {rack.kind === 'armor' ? <ArmorIcon /> : <SwordIcon />}
              </span>
            )}
          </span>
          {rack.kind === 'explosive' && rack.fallback ? null : (
            <small className="muted">
              {weightText(rack.weightHundredths)} kg
              {rack.effects === null ? null : ` · ${explosiveEffects(rack.effects)}`}
              {ammo === null ? null : (
                <span className={ammo.ammoShort ? 'tone-bad' : undefined}>
                  {' '}
                  · {ammo.name} {groupDigits(ammo.available)}
                </span>
              )}
            </small>
          )}
        </span>
        <span className="item-rack-count" data-testid={`rack-count-${rack.id}`}>
          {rack.fallback ? (
            rack.kind === 'explosive' ? null : (
              <span className="figure">∞</span>
            )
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
      const { rack } = drag;
      const targets = targetsOf(drag.over);
      const plan = props.plan(targets, rack.id);
      const sum = plan.equipped.reduce((total, id) => total + (drag.deltas[id] ?? 0), 0);
      const one = targets.length === 1 ? byId.get(targets[0] ?? '') : undefined;
      /** AVIEW, Load: what an Agent would carry after the drop. */
      const loaded = (agent: AgentView) =>
        plan.equipped.includes(agent.id)
          ? { ...agent, loadHundredths: loadWith(agent, rack, weights) }
          : agent;
      const above = plan.equipped.filter((id) => {
        const agent = byId.get(id);
        return agent !== undefined && overloaded(loaded(agent));
      }).length;
      const most = equipment.explosivesPerAgent;
      return (
        <>
          <span>
            <strong>{drag.rack.name}</strong> →{' '}
            {one === undefined ? `${groupDigits(targets.length)} Agents` : one.name}
          </span>
          {rack.id === NO_EXPLOSIVES ? null : (
            <span>
              CR{' '}
              <span className={`figure ${sum > 0 ? 'tone-good' : sum < 0 ? 'tone-bad' : 'muted'}`}>
                {signedText(sum)}
              </span>
            </span>
          )}
          {rack.kind !== 'explosive' || one === undefined ? null : (
            <span>
              Explosives{' '}
              <span className={plan.full.length > 0 ? 'figure tone-bad' : 'figure'}>
                {groupDigits(rack.fallback ? 0 : explosivesCarried(one) + plan.equipped.length)}/
                {groupDigits(most)}
              </span>
            </span>
          )}
          {one === undefined ? (
            above === 0 ? null : (
              <span className="tone-warning">Load above Carrying capacity: {groupDigits(above)}</span>
            )
          ) : (
            <span>
              Load, kg{' '}
              <span className={overloaded(loaded(one)) ? 'figure tone-warning' : 'figure'}>
                {loadText(loaded(one))}
              </span>
            </span>
          )}
          {plan.without.length === 0 ? null : (
            <span className="tone-bad">{groupDigits(plan.without.length)} without one</span>
          )}
          {one !== undefined || plan.full.length === 0 ? null : (
            <span className="tone-bad">{fullText(plan.full.length, most)}</span>
          )}
        </>
      );
    }
    if (drag?.kind === 'agents') {
      const count =
        drag.ids.length === 1
          ? (byId.get(drag.ids[0] ?? '')?.name ?? '1 Agent')
          : `${groupDigits(drag.ids.length)} Agents`;
      const verdict = drag.over === null ? undefined : drag.verdicts[drag.over];
      if (drag.over === null || verdict === undefined) {
        return <span>Moving {count}</span>;
      }
      return verdict === null ? (
        <span>
          {count} → <strong>{props.moves.name(drag.over)}</strong>
        </span>
      ) : (
        <span className="tone-bad">
          {props.moves.name(drag.over)}: {verdict}
        </span>
      );
    }
    if (message !== null) {
      return <span className={message.bad ? 'tone-bad' : undefined}>{message.text}</span>;
    }
    if (hoveredAgent !== undefined) {
      return <AgentLines agent={hoveredAgent} levels={levels} state={state} retired={props.retired} />;
    }
    if (hoveredRack !== null) {
      return (
        <>
          <strong>{hoveredRack.name}</strong>
          <span>
            {hoveredRack.kind !== 'explosive' ? 'Worn by' : hoveredRack.fallback ? 'Agents:' : 'Carried by'}{' '}
            {groupDigits(wearers?.size ?? 0)}
          </span>
        </>
      );
    }
    return <span className="muted">{groupDigits(selected.length)} selected</span>;
  };

  return (
    <div
      ref={root}
      className={`equip-board${deploy ? ' equip-board-deploy' : ''}${drag === null ? '' : ' agent-grid-dragging'}`}
      data-testid="equip-badge-grid"
      onPointerDown={(event) => {
        if (event.button !== 0) {
          return;
        }
        const element = event.target as Element;
        if (element.closest('button, select') !== null) {
          return;
        }
        const rackId = element.closest<HTMLElement>('[data-rack]')?.dataset['rack'];
        const { weapons, armors, explosives } = props.racks;
        const rack = [...weapons, ...armors, ...explosives].find((item) => item.id === rackId) ?? null;
        const agent = element.closest<HTMLElement>('[data-agent]')?.dataset['agent'] ?? null;
        // No text is selected while a rectangle is drawn, or an Item rack or Equip badges are dragged.
        event.preventDefault();
        press.current = {
          rack,
          agent,
          x: event.clientX,
          y: event.clientY,
          empty: agent === null && rack === null && element.closest('.item-racks') === null,
          ctrl: event.ctrlKey || event.metaKey,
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
      <GridLine
        testId="equip-grid-line"
        select={
          deploy ? (
            <DeployOrder
              sort={deploySort}
              shown={props.columns.flatMap((column) =>
                column.groups.flatMap((group) =>
                  orderedClusters(group).flatMap((cluster) => cluster.map((agent) => agent.id)),
                ),
              )}
              onChange={setDeploySort}
            />
          ) : (
            <ValueSelect
              label="Shade by"
              tooltip="The value that colours the Equip badges, from the lowest to the highest among the Agents shown"
              value={chosenShade}
              options={SHADE_VALUES}
              testId="shade-by"
              onChange={setShade}
            />
          )
        }
      >
        {line()}
      </GridLine>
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
          <div className="agent-grid-column-name item-racks-next">Armors</div>
          {props.racks.armors.map(rackRow)}
          {props.racks.explosives.length === 0 ? null : (
            <div className="agent-grid-column-name item-racks-next">Explosives</div>
          )}
          {props.racks.explosives.map(rackRow)}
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
                    <EquipBadge key={id} look={equipBadgeLook(agent, look)} levels={levels} />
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
