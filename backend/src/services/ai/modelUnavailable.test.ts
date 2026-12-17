import { describe, expect, it } from 'vitest';
import { isModelUnavailable } from './modelUnavailable.js';

describe('a model the provider no longer serves (#3086)', () => {
  it('is a 404 from the provider', () => {
    expect(isModelUnavailable(Object.assign(new Error('404 The model gpt-5-mini has been deprecated'), { status: 404 }))).toBe(true);
  });

  it('is not a refused key, a rate limit, a timeout or anything that is not an error', () => {
    expect(isModelUnavailable(Object.assign(new Error('401 invalid x-api-key'), { status: 401 }))).toBe(false);
    expect(isModelUnavailable(Object.assign(new Error('429'), { status: 429 }))).toBe(false);
    expect(isModelUnavailable(new Error('timeout'))).toBe(false);
    expect(isModelUnavailable('404')).toBe(false);
  });
});
