import { describe, expect, it } from 'vitest';
import { buildStateText } from './decide.js';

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
});
