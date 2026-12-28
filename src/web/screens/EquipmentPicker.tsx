/**
 * AVIEW, Equipment picker: a dropdown of what an Agent can wear in place of its Weapon or Armor: the one it wears,
 * then every Item of that kind with at least one in Storage, from the highest number down, and last the Fallback
 * Weapon or Fallback Armor. Choosing another row equips the Agent with it in one Player action, without confirmation.
 * MVIEW, Deploy table: an Item that an Agent the Deploy table does not show wears counts as available too.
 */
import { createPortal } from 'react-dom';
import type { AgentView, CurrentLiveWorldStateView, EquipmentItemView } from '../../engine/index.ts';
import { weightText } from '../agent-figures.ts';
import { groupDigits } from '../format.ts';
import { armoryOf } from '../equip-grid.ts';
import { compareValues } from '../table-sort.ts';
import { actAfterPaint, notify, theEngine } from '../store.ts';
import { AmmoWarning, ArmorIcon, SwordIcon } from './equipment-icons.tsx';
import { useDropdown } from './use-dropdown.ts';

interface Option {
  readonly id: string;
  readonly name: string;
  readonly stat: number;
  readonly weightHundredths: number;
  readonly worn: boolean;
  readonly available: number | null;
  /** MVIEW, Deploy table: how many Agents the Deploy table does not show wear it; null outside it. */
  readonly onOthers: number | null;
  readonly ammo: EquipmentItemView | null;
}

/** The Weapon or Armor an Agent wears, by kind. */
const wornOf = (agent: AgentView, kind: 'weapon' | 'armor') =>
  kind === 'weapon' ? agent.weapon : agent.armor;

/**
 * MVIEW, Deploy table: the Serving Agents the Deploy table does not show that wear the Item, In base before Away and
 * then by Instance ID; none outside the Deploy table. An Agent it shows never gives up its Item unasked.
 */
function donorsOf(
  id: string,
  kind: 'weapon' | 'armor',
  state: CurrentLiveWorldStateView,
  shown: readonly string[] | undefined,
): AgentView[] {
  if (shown === undefined) {
    return [];
  }
  return state.agents
    .filter((agent) => !shown.includes(agent.id) && wornOf(agent, kind) === id)
    .sort((x, y) => Number(y.inBase) - Number(x.inBase) || compareValues(x.id, y.id));
}

/**
 * AVIEW, Equipment picker: the Player action that equips the Agent with the Item. MVIEW, Deploy table: when
 * Storage holds none, it takes the Item off the first Agent the Deploy table does not show that wears it, in one
 * equipAgents, and that Agent wears the Item the shown Agent took off, or the Fallback Weapon or Fallback Armor.
 */
function equipWith(
  agent: AgentView,
  kind: 'weapon' | 'armor',
  id: string,
  state: CurrentLiveWorldStateView,
  shown: readonly string[] | undefined,
) {
  const { player } = theEngine();
  const view = state.agency.equipment;
  const fallback = kind === 'weapon' ? view.fallbackWeapon : view.fallbackArmor;
  const stored = view.items.find((item) => item.id === id)?.available ?? 0;
  const donor = donorsOf(id, kind, state, shown)[0];
  if (id === fallback || stored > 0 || donor === undefined) {
    return () => player.actions.equipAgent(agent.id, id);
  }
  const old = wornOf(agent, kind);
  const changes = [
    { agent: donor.id, equipment: fallback },
    { agent: agent.id, equipment: id },
    ...(old === fallback ? [] : [{ agent: donor.id, equipment: old }]),
  ];
  return () => player.actions.equipAgents(changes);
}

function optionsOf(
  agent: AgentView,
  kind: 'weapon' | 'armor',
  state: CurrentLiveWorldStateView,
  shown: readonly string[] | undefined,
): Option[] {
  const view = state.agency.equipment;
  const ammoOf = (id: string | null) =>
    id === null ? null : (view.items.find((item) => item.id === id) ?? null);
  const wornId = kind === 'weapon' ? agent.weapon : agent.armor;
  const { weights } = armoryOf(view, []);
  const worn: Option = {
    id: wornId,
    name: kind === 'weapon' ? agent.weaponName : agent.armorName,
    stat: kind === 'weapon' ? agent.weaponDamage : agent.armorPoints,
    weightHundredths: weights.get(wornId) ?? 0,
    worn: true,
    available: null,
    onOthers: null,
    ammo: kind === 'weapon' ? ammoOf(agent.weaponAmmoType) : null,
  };
  const stored = view.items
    .filter(
      (item) =>
        item.kind === kind &&
        item.id !== wornId &&
        (item.available > 0 || donorsOf(item.id, kind, state, shown).length > 0),
    )
    .sort((x, y) => (y.stat ?? 0) - (x.stat ?? 0))
    .map((item) => ({
      id: item.id,
      name: item.name,
      stat: item.stat ?? 0,
      weightHundredths: item.weightHundredths,
      worn: false,
      available: item.available,
      onOthers: shown === undefined ? null : donorsOf(item.id, kind, state, shown).length,
      ammo: ammoOf(item.ammoType),
    }));
  const fallbackId = kind === 'weapon' ? view.fallbackWeapon : view.fallbackArmor;
  const fallback: Option[] =
    fallbackId === wornId
      ? []
      : [
          {
            id: fallbackId,
            name: kind === 'weapon' ? view.fallbackWeaponName : view.fallbackArmorName,
            stat: kind === 'weapon' ? view.fallbackWeaponDamage : view.fallbackArmorValue,
            weightHundredths: weights.get(fallbackId) ?? 0,
            worn: false,
            available: null,
            onOthers: null,
            ammo: null,
          },
        ];
  return [worn, ...stored, ...fallback];
}

const nameWorn = (agent: AgentView, kind: 'weapon' | 'armor') =>
  kind === 'weapon' ? agent.weaponName : agent.armorName;

/** AVIEW, Weapon and Armor cells: the name and the number, with the Ammo short warning on a Weapon. */
function EquipmentText(props: {
  agent: AgentView;
  kind: 'weapon' | 'armor';
  /** Whether the icon of the damage or of the armor follows the number, where no header names the kind. */
  long: boolean;
}) {
  const { agent, kind } = props;
  return (
    <>
      <span className="equipment-name">{nameWorn(agent, kind)}</span>
      <span className="figure">
        {groupDigits(kind === 'weapon' ? agent.weaponDamage : agent.armorPoints)}
      </span>
      {props.long ? kind === 'weapon' ? <SwordIcon /> : <ArmorIcon /> : null}
      {kind === 'weapon' && agent.ammoShort ? <AmmoWarning title="Ammo short" /> : null}
    </>
  );
}

/**
 * AVIEW, Equipment picker: the Item last chosen in an Equipment picker of each kind in the Session, which a right-click
 * on a Weapon or Armor cell equips; null before any was chosen.
 */
const lastChosen: Record<'weapon' | 'armor', { readonly id: string; readonly name: string } | null> = {
  weapon: null,
  armor: null,
};

export function EquipmentPicker(props: {
  agent: AgentView;
  kind: 'weapon' | 'armor';
  state: CurrentLiveWorldStateView;
  locked: string | null;
  /** MVIEW, Deploy table: the Agents it shows, whose pickers count the Items of the Agents it does not show as available. */
  shown?: readonly string[] | undefined;
  /** Whether its cell has room for the icon of the damage or of the armor. */
  long?: boolean;
  testId?: string;
}) {
  const { open, root, list, placement, toggle, close } = useDropdown();
  const options = open ? optionsOf(props.agent, props.kind, props.state, props.shown) : [];
  /** AVIEW, Load: what the Agent would carry with an option in place of what they wear. */
  const loadWith = (option: Option): number =>
    props.agent.loadHundredths -
    (options.find(({ worn }) => worn)?.weightHundredths ?? 0) +
    option.weightHundredths;
  const repeat = lastChosen[props.kind];
  return (
    <span className="equipment-picker" ref={root}>
      <button
        type="button"
        className="equipment-cell"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={props.locked !== null}
        title={
          props.locked ??
          [
            nameWorn(props.agent, props.kind),
            ...(repeat === null ? [] : [`Right-click: equip ${repeat.name}`]),
          ].join('\n')
        }
        data-testid={props.testId}
        onClick={(event) => {
          event.stopPropagation();
          toggle(event.currentTarget);
        }}
        onContextMenu={(event) => {
          // AVIEW, Equipment picker: a right-click equips the Agent with the Item last chosen in a picker of this kind;
          // a rejected Player action shows the reason the engine reports.
          event.preventDefault();
          event.stopPropagation();
          close();
          const choice = lastChosen[props.kind];
          if (choice === null) {
            notify(
              'info',
              `Choose ${props.kind === 'weapon' ? 'a Weapon' : 'an Armor'} in the picker first; a right-click then equips it again.`,
            );
            return;
          }
          actAfterPaint(equipWith(props.agent, props.kind, choice.id, props.state, props.shown));
        }}
      >
        <EquipmentText agent={props.agent} kind={props.kind} long={props.long === true} />
        <span className="caret" aria-hidden="true">
          ▾
        </span>
      </button>
      {open
        ? createPortal(
            <span
              ref={list}
              className="equipment-options"
              style={placement}
              role="listbox"
              aria-label={`${props.kind === 'weapon' ? 'Weapon' : 'Armor'} for ${props.agent.name}`}
            >
              {options.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="option"
                  aria-selected={option.worn}
                  className={option.worn ? 'worn' : undefined}
                  data-testid={`equip-${props.agent.id}-${option.id}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    // The picker closes in a frame of its own; the Player action starts once that frame is painted.
                    close();
                    if (!option.worn) {
                      lastChosen[props.kind] = { id: option.id, name: option.name };
                      actAfterPaint(equipWith(props.agent, props.kind, option.id, props.state, props.shown));
                    }
                  }}
                >
                  <span>{option.name}</span>
                  <span className="figure">
                    {groupDigits(option.stat)}
                    {props.kind === 'weapon' ? <SwordIcon /> : <ArmorIcon />}
                  </span>
                  <span
                    className={`figure${
                      loadWith(option) > props.agent.carryingCapacityHundredths
                        ? ' tone-warning'
                        : ' secondary'
                    }`}
                  >
                    {weightText(option.weightHundredths)} kg
                  </span>
                  <span className="secondary">
                    {props.kind === 'weapon'
                      ? option.ammo === null
                        ? 'no ammo'
                        : `${option.ammo.name} ${groupDigits(option.ammo.available)}`
                      : ''}
                    {option.ammo?.ammoShort === true ? (
                      <AmmoWarning title={`${option.ammo.name} short`} />
                    ) : null}
                  </span>
                  <span className="muted small">
                    {option.worn
                      ? 'worn'
                      : option.available === null
                        ? ''
                        : option.onOthers === null
                          ? `${groupDigits(option.available)} in store`
                          : `${groupDigits(option.available)} in store · ${groupDigits(option.onOthers)} on others`}
                  </span>
                </button>
              ))}
            </span>,
            document.body,
          )
        : null}
    </span>
  );
}
