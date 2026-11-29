import { describe, expect, it } from 'vitest';
import { buildStateText, selectTextBlocks, type StepHistoryEntry } from './decide.js';

const history: StepHistoryEntry[] = [
  { step: 0, kind: 'click', description: 'e0: button "Go"', result: 'changed' },
];

describe('decision state page text', () => {
  it('AC11 blocks lists quoted blocks between title and history', () => {
    const state = buildStateText({
      claim: 'the report is visible',
      path: '/report',
      title: 'Report',
      text: ['Report ready.'],
      history: [],
    });

    expect(state.split('\n')).toEqual([
      'claim: the report is visible',
      'page: /report',
      'title: Report',
      'text:',
      '- "Report ready."',
      'history:',
    ]);
  });

  it('AC11 empty follows the text heading directly with history', () => {
    const state = buildStateText({
      claim: 'the report is visible',
      path: '/report',
      title: 'Report',
      text: [],
      history,
    });
    const lines = state.split('\n');
    const textAt = lines.indexOf('text:');
    expect(textAt).toBeGreaterThanOrEqual(0);
    expect(lines[textAt + 1]).toBe('history:');
  });

  it('AC6 cuts one block to 200 characters ending with an ellipsis', () => {
    const selected = selectTextBlocks({
      blocks: ['a'.repeat(500)],
      changeTerms: new Set(),
      fixtureValues: [],
    });
    expect(selected).toEqual([`${'a'.repeat(199)}…`]);
    expect(selected[0]).toHaveLength(200);
  });
});
