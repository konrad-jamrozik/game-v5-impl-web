/**
 * AVIEW, Equipment picker: a dropdown of what an Agent can wear in place of its Weapon or Armor: the one it wears,
 * then every Item of that kind with at least one in Storage, from the highest number down, and last the Fallback
 * Weapon or Fallback Armor. Choosing another row equips the Agent with it in one Player action, without confirmation.
 */
import { createPortal } from 'react-dom';
import type { AgentView, CurrentLiveWorldStateView, EquipmentItemView } from '../../engine/index.ts';
import { groupDigits } from '../format.ts';
import { actAfterPaint, notify, theEngine } from '../store.ts';
import { AmmoWarning, ArmorIcon, SwordIcon } from './equipment-icons.tsx';
import { useDropdown } from './use-dropdown.ts';

interface Option {
  readonly id: string;
  readonly name: string;
  readonly stat: number;
  readonly worn: boolean;
  readonly available: number | null;
  readonly ammo: EquipmentItemView | null;
}

function optionsOf(agent: AgentView, kind: 'weapon' | 'armor', state: CurrentLiveWorldStateView): Option[] {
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
    ammo: kind === 'weapon' ? ammoOf(agent.weaponAmmoType) : null,
  };
  const stored = view.items
    .filter((item) => item.kind === kind && item.available > 0 && item.id !== wornId)
    .sort((x, y) => (y.stat ?? 0) - (x.stat ?? 0))
    .map((item) => ({
      id: item.id,
      name: item.name,
      stat: item.stat ?? 0,
      worn: false,
      available: item.available,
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
  testId?: string;
}) {
  const { player } = theEngine();
  const { open, root, list, placement, toggle, close } = useDropdown();
  const options = open ? optionsOf(props.agent, props.kind, props.state) : [];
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
          actAfterPaint(() => player.actions.equipAgent(props.agent.id, choice.id));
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
                      actAfterPaint(() => player.actions.equipAgent(props.agent.id, option.id));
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
                        : `${groupDigits(option.available)} in store`}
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
