/** AVIEW, Header: the Dismiss confirmation names each Agent by its Agent name and the number of its Instance ID. */
import { describe, expect, it } from 'vite-plus/test';
import { agentNameWithNumber } from '../../src/web/agent-names.ts';

const names = new Map([
  ['agent-1', 'Roshan Singh'],
  ['agent-12', 'Roshan Singh'],
]);

describe('AVIEW: the Dismiss confirmation', () => {
  it('follows the Agent name with the number of its Instance ID in parentheses', () => {
    expect(agentNameWithNumber(names, 'agent-1')).toBe('Roshan Singh (1)');
    expect(agentNameWithNumber(names, 'agent-12')).toBe('Roshan Singh (12)');
  });

  it('falls back to the Instance ID of an Agent no list holds', () => {
    expect(agentNameWithNumber(names, 'agent-3')).toBe('agent-3');
  });
});
