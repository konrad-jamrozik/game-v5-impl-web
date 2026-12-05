/** AVIEW, Assignment picker: an Agent that cannot take orders has every row say why, for this Agent alone. */
import { describe, expect, it } from 'vite-plus/test';
import { cannotBeOrdered } from '../../src/web/agent-selection.ts';

describe('cannotBeOrdered', () => {
  it('names what keeps the one Agent from taking orders', () => {
    expect(cannotBeOrdered({ agentStatus: 'InTransit', assignment: { kind: 'Recovery' } })).toBe(
      'In transit Agent cannot be ordered.',
    );
    expect(cannotBeOrdered({ agentStatus: 'Recovering', assignment: { kind: 'Recovery' } })).toBe(
      'Recovering Agent cannot be ordered.',
    );
    expect(
      cannotBeOrdered({
        agentStatus: 'AtAssignment',
        assignment: { kind: 'Deployed', mission: 'mission-1' },
      }),
    ).toBe('Deployed Agent cannot be ordered.');
  });
});
