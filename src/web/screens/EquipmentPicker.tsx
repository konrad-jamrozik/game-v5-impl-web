/**
 * AVIEW, Equipment picker: a dropdown of what an Agent can wear in place of its Weapon or Armor: the one it wears,
 * then every Item of that kind with at least one in Storage, from the highest number down, and last the Fallback
 * Weapon or Fallback Armor. Choosing another row equips the Agent with it in one Player action, without confirmation.
 * MVIEW, Equipping the team: with a team, an Item that an Agent outside the team wears counts as available too.
 */
import { createPortal } from 'react-dom';
import type { AgentView, CurrentLiveWorldStateView, EquipmentItemView } from '../../engine/index.ts';
import { groupDigits } from '../format.ts';
import { compareValues } from '../table-sort.ts';
import { actAfterPaint, notify, theEngine } from '../store.ts';
import { AmmoWarning, ArmorIcon, SwordIcon } from './equipment-icons.tsx';
import { useDropdown } from './use-dropdown.ts';

interface Option {
  readonly id: string;
  readonly name: string;
  readonly stat: number;
  readonly worn: boolean;
  readonly available: number | null;
  /** MVIEW, Equipping the team: how many Agents outside the team wear it; null without a team. */
  readonly onOthers: number | null;
  readonly ammo: EquipmentItemView | null;
}

/** The Weapon or Armor an Agent wears, by kind. */
const wornOf = (agent: AgentView, kind: 'weapon' | 'armor') =>
  kind === 'weapon' ? agent.weapon : agent.armor;

/**
 * MVIEW, Equipping the team: the Serving Agents outside the team that wear the Item, In base before Away and then by
 * Instance ID; none without a team.
 */
function donorsOf(
  id: string,
  kind: 'weapon' | 'armor',
  state: CurrentLiveWorldStateView,
  team: readonly string[] | undefined,
): AgentView[] {
  if (team === undefined) {
    return [];
  }
  return state.agents
    .filter((agent) => !team.includes(agent.id) && wornOf(agent, kind) === id)
    .sort((x, y) => Number(y.inBase) - Number(x.inBase) || compareValues(x.id, y.id));
}

/**
 * AVIEW, Equipment picker: the Player action that equips the Agent with the Item. MVIEW, Equipping the team: when
 * Storage holds none, it takes the Item off the first Agent outside the team that wears it, in one equipAgents, and
 * that Agent wears the Item the team member took off, or the Fallback Weapon or Fallback Armor.
 */
function equipWith(
  agent: AgentView,
  kind: 'weapon' | 'armor',
  id: string,
  state: CurrentLiveWorldStateView,
  team: readonly string[] | undefined,
) {
  const { player } = theEngine();
  const view = state.agency.equipment;
  const fallback = kind === 'weapon' ? view.fallbackWeapon : view.fallbackArmor;
  const stored = view.items.find((item) => item.id === id)?.available ?? 0;
  const donor = donorsOf(id, kind, state, team)[0];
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
  team: readonly string[] | undefined,
): Option[] {
  const view = state.agency.equipment;
  const ammoOf = (id: string | null) =>
    id === null ? null : (view.items.find((item) => item.id === id) ?? null);
  const wornId = kind === 'weapon' ? agent.weapon : agent.armor;
  const worn: Option = {
    id: wornId,
    name: kind === 'weapon' ? agent.weaponName : agent.armorName,
    stat: kind === 'weapon' ? agent.baseWeaponDamage : agent.baseArmor,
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
        (item.available > 0 || donorsOf(item.id, kind, state, team).length > 0),
    )
    .sort((x, y) => (y.stat ?? 0) - (x.stat ?? 0))
    .map((item) => ({
      id: item.id,
      name: item.name,
      stat: item.stat ?? 0,
      worn: false,
      available: item.available,
      onOthers: team === undefined ? null : donorsOf(item.id, kind, state, team).length,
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
            worn: false,
            available: null,
            onOthers: null,
            ammo: null,
          },
        ];
  return [worn, ...stored, ...fallback];
}

/** AVIEW, Weapon and Armor cells: the name, the number, and its icon, with the Ammo short warning on a Weapon. */
export function EquipmentText(props: { agent: AgentView; kind: 'weapon' | 'armor' }) {
  const { agent, kind } = props;
  return (
    <>
      {kind === 'weapon' ? agent.weaponName : agent.armorName}{' '}
      <span className="figure">
        {groupDigits(kind === 'weapon' ? agent.baseWeaponDamage : agent.baseArmor)}
      </span>
      {kind === 'weapon' ? <SwordIcon /> : <ArmorIcon />}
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
  /** MVIEW, Equipping the team: the Agents of the team being equipped, whose picker counts others' Items as available. */
  team?: readonly string[] | undefined;
  testId?: string;
}) {
  const { open, root, list, placement, toggle, close } = useDropdown();
  const options = open ? optionsOf(props.agent, props.kind, props.state, props.team) : [];
  const repeat = lastChosen[props.kind];
  return (
    <span className="equipment-picker" ref={root}>
      <button
        type="button"
        className="equipment-cell"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={props.locked !== null}
        title={props.locked ?? (repeat === null ? undefined : `Right-click: equip ${repeat.name}`)}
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
          actAfterPaint(equipWith(props.agent, props.kind, choice.id, props.state, props.team));
        }}
      >
        <EquipmentText agent={props.agent} kind={props.kind} />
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
                      actAfterPaint(equipWith(props.agent, props.kind, option.id, props.state, props.team));
                    }
                  }}
                >
                  <span>{option.name}</span>
                  <span className="figure">
                    {groupDigits(option.stat)}
                    {props.kind === 'weapon' ? <SwordIcon /> : <ArmorIcon />}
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
