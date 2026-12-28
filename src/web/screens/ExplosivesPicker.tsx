/**
 * AVIEW, Explosives picker: a dropdown in which the Player gives an Agent one more or one fewer of each Explosive that
 * they carry or that Storage holds. Each press is one Player action without confirmation, and the picker stays open, so
 * that everything an Agent is to carry is put together in it. MVIEW, Deploy table: what an Agent carries whom the Deploy
 * table does not show counts as available too.
 */
import { createPortal } from 'react-dom';
import type { AgentView, CurrentLiveWorldStateView } from '../../engine/index.ts';
import { loadText, overloaded, weightText } from '../agent-figures.ts';
import { armoryOf, donorOrder, planExplosives } from '../equip-grid.ts';
import { carriedKinds, explosiveEffects, explosivesCarried } from '../explosives.ts';
import { groupDigits } from '../format.ts';
import { itemNamesIn } from '../item-names.ts';
import { act, notify, theEngine } from '../store.ts';
import { SwordIcon } from './equipment-icons.tsx';
import { useDropdown } from './use-dropdown.ts';

type Explosives = AgentView['explosives'];

/** AVIEW, Explosives: each kind that an Agent carries, e.g. "2F" under the tooltip "2 Frag grenades", or "–" for none. */
export function ExplosivesText(props: {
  agent: Pick<AgentView, 'explosives'>;
  nameOf: (id: string) => string;
  /** Whether each kind is told by its whole name. */
  long?: boolean;
}) {
  const kinds = carriedKinds(props.agent, props.nameOf);
  return kinds.length === 0 ? (
    <span className="muted">–</span>
  ) : (
    <span className={props.long === true ? undefined : 'figure explosive-kinds'}>
      {props.long === true
        ? kinds.map((kind) => kind.long).join(', ')
        : kinds.map((kind) => (
            <span key={kind.id} title={kind.long}>
              {kind.short}
            </span>
          ))}
    </span>
  );
}

/**
 * AVIEW, Explosives picker: what an Agent was last given in an Explosives picker in the Session, which a right-click on
 * an Explosives cell gives another Agent; null before anybody was given any.
 */
const last: { given: Explosives | null } = { given: null };

export function ExplosivesPicker(props: {
  agent: AgentView;
  state: CurrentLiveWorldStateView;
  locked: string | null;
  /** MVIEW, Deploy table: the Agents it shows; what all others carry counts as available. */
  shown?: readonly string[] | undefined;
  /** Whether the cell tells each kind by its whole name. */
  long?: boolean;
  testId?: string;
}) {
  const { agent, state, shown } = props;
  const { player } = theEngine();
  const { open, root, list, placement, toggle, close } = useDropdown();
  const view = state.agency.equipment;
  const nameOf = itemNamesIn(view);
  const donors = shown === undefined ? [] : donorOrder(state.agents, shown, []);
  const carriedBy = (id: string) => state.agents.find((other) => other.id === id)?.explosives ?? {};
  const rows = view.items
    .filter((item) => item.kind === 'explosive')
    .map((item) => ({
      item,
      count: agent.explosives[item.id] ?? 0,
      onOthers: donors.reduce((sum, donor) => sum + (carriedBy(donor)[item.id] ?? 0), 0),
    }))
    .filter(({ item, count, onOthers }) => count + item.available + onOthers > 0);
  const carried = explosivesCarried(agent);
  const most = view.explosivesPerAgent;

  /** One Player action after which the Agent carries these Explosives, as far as they are to be had. */
  const give = (wanted: Explosives) => {
    const { changes, short } = planExplosives(armoryOf(view, state.agents), agent.id, wanted, donors);
    const [only] = changes;
    if (short) {
      notify('info', `${agent.name} cannot have all of them: too few are left.`);
    }
    if (only !== undefined) {
      act(() =>
        changes.length === 1
          ? player.actions.equipAgent(only.agent, only.equipment, only.count)
          : player.actions.equipAgents(changes),
      );
    }
  };
  /** A press in the picker, which a right-click on another cell repeats. */
  const press = (wanted: Explosives) => {
    last.given = wanted;
    give(wanted);
  };
  const again =
    last.given === null
      ? null
      : `Right-click: ${
          carriedKinds({ explosives: last.given }, nameOf)
            .map(({ long }) => long)
            .join(', ') || 'no Explosives'
        }`;
  return (
    <span className="equipment-picker" ref={root}>
      <button
        type="button"
        className="equipment-cell"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Explosives of ${agent.name}`}
        disabled={props.locked !== null}
        title={props.locked ?? again ?? undefined}
        data-testid={props.testId}
        onClick={(event) => {
          event.stopPropagation();
          toggle(event.currentTarget);
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          close();
          if (last.given === null) {
            notify('info', 'Give Explosives in the picker first; a right-click then gives the same again.');
            return;
          }
          give(last.given);
        }}
      >
        <ExplosivesText agent={agent} nameOf={nameOf} long={props.long === true} />
        <span className="caret" aria-hidden="true">
          ▾
        </span>
      </button>
      {open
        ? createPortal(
            <span
              ref={list}
              className="equipment-options explosives-options"
              style={placement}
              role="dialog"
              aria-label={`Explosives for ${agent.name}`}
              data-testid="explosives-picker"
            >
              <span className="explosives-head">
                <strong>{agent.name}</strong>
                <span>
                  Explosives{' '}
                  <span className="figure" data-testid="explosives-carried">
                    {groupDigits(carried)}/{groupDigits(most)}
                  </span>
                </span>
                <span>
                  Load, kg{' '}
                  <span className={`figure${overloaded(agent) ? ' tone-warning' : ''}`}>
                    {loadText(agent)}
                  </span>
                </span>
              </span>
              {rows.length === 0 ? (
                <span className="explosives-row muted">Storage holds no Explosives</span>
              ) : null}
              {rows.map(({ item, count, onOthers }) => {
                const none = item.available + onOthers === 0;
                return (
                  <span key={item.id} className="explosives-row" data-testid={`explosives-row-${item.id}`}>
                    <span>{item.name}</span>
                    <span className="figure">
                      {(item.stat ?? 0) > 0 ? (
                        <>
                          {groupDigits(item.stat ?? 0)}
                          <SwordIcon />
                        </>
                      ) : null}
                    </span>
                    <span className="secondary">
                      {item.effects === null ? '' : explosiveEffects(item.effects)}
                    </span>
                    <span className="figure secondary">{weightText(item.weightHundredths)} kg</span>
                    <span className="explosives-steps">
                      <button
                        type="button"
                        className="btn trade-step"
                        disabled={count === 0}
                        aria-label={`One ${item.name} fewer`}
                        data-testid={`explosives-fewer-${item.id}`}
                        data-sound="select"
                        onClick={() => {
                          press({ ...agent.explosives, [item.id]: count - 1 });
                        }}
                      >
                        −
                      </button>
                      <span className="figure" data-testid={`explosives-count-${item.id}`}>
                        {groupDigits(count)}
                      </span>
                      <button
                        type="button"
                        className="btn trade-step"
                        disabled={none || carried >= most}
                        title={
                          carried >= most
                            ? `An Agent carries at most ${groupDigits(most)} Explosives`
                            : none
                              ? 'None is left'
                              : undefined
                        }
                        aria-label={`One ${item.name} more`}
                        data-testid={`explosives-more-${item.id}`}
                        data-sound="select"
                        onClick={() => {
                          press({ ...agent.explosives, [item.id]: count + 1 });
                        }}
                      >
                        +
                      </button>
                    </span>
                    <span className="muted small">
                      {groupDigits(item.available)} in store
                      {shown === undefined ? '' : ` · ${groupDigits(onOthers)} on others`}
                    </span>
                  </span>
                );
              })}
              {carried === 0 ? null : (
                <button
                  type="button"
                  data-testid="explosives-none"
                  data-sound="select"
                  onClick={() => {
                    press({});
                  }}
                >
                  No Explosives
                </button>
              )}
            </span>,
            document.body,
          )
        : null}
    </span>
  );
}
