import { describe, expect, it } from 'vitest';
import { isBlankObservation, type Observation, type ObservedElement } from './observe.js';

const element: ObservedElement = {
  ref: 'e1',
  role: 'button',
  name: 'Go',
  locator: 'css=#e1',
  visible: true,
  enabled: true,
  fixtureKeys: [],
};

function observation(overrides: Partial<Observation> = {}): Observation {
  return {
    step: 0,
    url: 'http://localhost/',
    title: '',
    domDigest: 'd',
    elements: [],
    navigation: [],
    screenshot: 's.png',
    ...overrides,
  };
}

describe('isBlankObservation', () => {
  it('is true for 0 elements and no textBlocks', () => {
    expect(isBlankObservation(observation())).toBe(true);
  });

  it('is true for 0 elements and whitespace-only textBlocks', () => {
    expect(isBlankObservation(observation({ textBlocks: ['  '] }))).toBe(true);
  });

  it('is false for 0 elements and a non-blank text block', () => {
    expect(isBlankObservation(observation({ textBlocks: ['Hello'] }))).toBe(false);
  });

  it('is false for one element and no text', () => {
    expect(isBlankObservation(observation({ elements: [element] }))).toBe(false);
  });
});
