/** LVIEW, Lead list, Archived: the latest completed Lead first. */
import { describe, expect, it } from 'vite-plus/test';
import { latestCompletedFirst } from '../../src/web/archived-leads.ts';

const leads = [{ id: 'lead-a' }, { id: 'lead-b' }, { id: 'lead-c' }, { id: 'lead-d' }];
const investigations = [
  { id: 'investigation-1', lead: 'lead-a' },
  { id: 'investigation-2', lead: 'lead-b' },
  { id: 'investigation-3', lead: 'lead-c' },
  { id: 'investigation-4', lead: 'lead-a' },
];
const completed = (turn: number, ...ids: string[]) => ({
  turn,
  report: { investigationsCompleted: ids.map((investigation) => ({ investigation })) },
});

describe('latestCompletedFirst', () => {
  it('orders by the Turn of the last Completed Investigation, latest first, and a Lead never completed last', () => {
    const entries = [
      completed(3, 'investigation-1'),
      completed(5, 'investigation-2'),
      completed(7, 'investigation-3'),
      completed(9, 'investigation-4'),
    ];
    // lead-a completed again in Turn 9, after lead-c in Turn 7; lead-d never completed.
    expect(latestCompletedFirst(leads, investigations, entries).map((lead) => lead.id)).toEqual([
      'lead-a',
      'lead-c',
      'lead-b',
      'lead-d',
    ]);
  });

  it('keeps the order Leads came in among those completed in one Turn', () => {
    const entries = [completed(4, 'investigation-3', 'investigation-2')];
    expect(latestCompletedFirst(leads, investigations, entries).map((lead) => lead.id)).toEqual([
      'lead-b',
      'lead-c',
      'lead-a',
      'lead-d',
    ]);
  });
});
