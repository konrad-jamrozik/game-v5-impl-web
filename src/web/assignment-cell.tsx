/** AVIEW, Agent table: the Assignment cell, shared by the Agents View, its Equip table, and its Agent details. */
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { AgentView, CurrentLiveWorldStateView, CurrentRetiredWorldStateView } from '../engine/index.ts';
import { ASSIGNMENTS, cannotBeOrdered, type OrderAssignment } from './agent-selection.ts';
import { assignmentParts, assignmentTone, IN_TRANSIT_NAME, type AssignmentTarget } from './assignment.ts';
import { useDropdown } from './screens/use-dropdown.ts';
import { actAfterPaint, theEngine } from './store.ts';

/**
 * VIS, Icons: the In transit icon, a flying airplane in the colour of the text it follows; the pointer resting on it
 * shows its name.
 */
export function InTransitIcon() {
  return (
    <span className="in-transit-icon" title={IN_TRANSIT_NAME} data-testid="in-transit-icon">
      <svg width="13" height="13" viewBox="0 0 24 24" role="img" aria-label={IN_TRANSIT_NAME}>
        <path
          d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z"
          fill="currentColor"
          transform="rotate(45 12 12)"
        />
      </svg>
    </span>
  );
}

/**
 * AVIEW, Assignment picker: each button of Assign to that is shown, with null when assigning the Agent alone to it
 * would succeed, as Action preview reports it, and the reason otherwise.
 */
function pickerRows(
  agent: AgentView,
  state: CurrentLiveWorldStateView,
): { readonly assignment: OrderAssignment; readonly reason: string | null }[] {
  const { player } = theEngine();
  // AVIEW, Assignment picker: an Agent that cannot take orders has every row say why, for this Agent alone.
  const noOrders = agent.canTakeOrders ? null : cannotBeOrdered(agent);
  return ASSIGNMENTS.filter(
    (assignment) => assignment !== 'Contracting' || state.agency.contractingCap >= 1,
  ).map((assignment) => {
    const preview = player.queries.previewAction({
      name: 'assignAgents',
      args: { agents: [agent.id], assignment },
    });
    const reason = noOrders
      ? noOrders
      : !preview.ok
        ? preview.error.message
        : preview.value.available
          ? null
          : (preview.value.message ?? 'Unavailable.');
    // The reason names the Agents it is about after a colon; with one Agent, the row already says which.
    const named = reason === null ? -1 : reason.lastIndexOf(`: ${agent.name}`);
    return { assignment, reason: reason === null || named < 0 ? reason : `${reason.slice(0, named)}.` };
  });
}

/**
 * AVIEW, Agent table: the Assignment cell, in its colour: "Investigating" or "Deployed" opens the Lead or Mission site
 * it is on, as a Follow, and the pointer resting on it shows that item's `name`; an Agent In transit is marked by the In
 * transit icon, never by words. AVIEW, Assignment picker: with `picker`, pressing the Assignment, or the caret after
 * "Investigating" or "Deployed", opens the Assignment picker.
 */
export function AssignmentCell(props: {
  agent: AgentView;
  state: CurrentLiveWorldStateView;
  retired?: CurrentRetiredWorldStateView | null;
  onShow: (target: AssignmentTarget) => void;
  picker?: { readonly locked: string | null } | undefined;
  testId?: string;
}) {
  const { player } = theEngine();
  const { open, root, list, placement, toggle, close } = useDropdown();
  const parts = assignmentParts(props.agent, props.state, props.retired);
  const target = parts.target;
  const picker = props.picker;
  const rows = open ? pickerRows(props.agent, props.state) : [];
  const opener = (content: ReactNode) => (
    <button
      type="button"
      className="equipment-cell assignment-picker-opener"
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-label={target === null ? undefined : `Assign ${props.agent.name}`}
      disabled={picker?.locked != null}
      title={picker?.locked ?? undefined}
      data-testid={`assignment-picker-${props.agent.id}`}
      onClick={(event) => {
        event.stopPropagation();
        toggle(event.currentTarget);
      }}
    >
      {content}
      <span className="caret" aria-hidden="true">
        ▾
      </span>
    </button>
  );
  const text =
    target === null ? (
      parts.text
    ) : (
      <button
        type="button"
        className="assignment-link"
        title={parts.targetName ?? undefined}
        data-testid={`assignment-link-${props.agent.id}`}
        onClick={(event) => {
          event.stopPropagation();
          props.onShow(target);
        }}
      >
        {parts.text}
      </button>
    );
  return (
    <span className={`assignment-cell ${assignmentTone(props.agent)}`} data-testid={props.testId} ref={root}>
      {picker === undefined ? (
        text
      ) : target === null ? (
        opener(
          <>
            {parts.text}
            {parts.inTransit ? <InTransitIcon /> : null}
          </>,
        )
      ) : (
        <>
          {text}
          {parts.inTransit ? <InTransitIcon /> : null}
          {opener(null)}
        </>
      )}
      {picker === undefined && parts.inTransit ? <InTransitIcon /> : null}
      {open
        ? createPortal(
            <span
              ref={list}
              className="equipment-options assignment-options"
              style={placement}
              role="listbox"
              aria-label={`Assignment for ${props.agent.name}`}
            >
              {rows.map(({ assignment, reason }) => {
                const current = props.agent.assignment?.kind === assignment;
                return (
                  <button
                    key={assignment}
                    type="button"
                    role="option"
                    aria-selected={current}
                    aria-disabled={reason !== null}
                    className={current ? 'worn' : reason === null ? undefined : 'unavailable'}
                    title={reason ?? undefined}
                    data-testid={`assign-${props.agent.id}-${assignment.toLowerCase()}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      if (reason !== null) {
                        return;
                      }
                      // The picker closes in a frame of its own; the Player action starts once that frame is painted.
                      close();
                      actAfterPaint(() => player.actions.assignAgents([props.agent.id], assignment));
                    }}
                  >
                    <span>{assignment}</span>
                    <span className="muted small">{current ? 'current' : (reason ?? '')}</span>
                  </button>
                );
              })}
            </span>,
            document.body,
          )
        : null}
    </span>
  );
}
