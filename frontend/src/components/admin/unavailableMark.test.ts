import { describe, expect, it } from 'vitest';
import { unavailableMark } from './unavailableMark';

const MARK = JSON.stringify({ model: 'gpt-5-mini', reason: '404 The model gpt-5-mini has been deprecated', at: '2026-12-16T22:10:00Z' });

describe('the mark of a model its provider no longer serves (#3086)', () => {
  it('is read for the feature whose model it names', () => {
    expect(unavailableMark({ 'unavailable.lead_dedication': MARK }, 'model.lead_dedication', 'gpt-5-mini')).toEqual({
      model: 'gpt-5-mini', reason: '404 The model gpt-5-mini has been deprecated', at: '2026-12-16T22:10:00Z',
    });
  });

  it('is not shown once the feature runs on another model, on another feature, or where it cannot be read', () => {
    expect(unavailableMark({ 'unavailable.lead_dedication': MARK }, 'model.lead_dedication', 'gpt-5.4-mini')).toBeNull();
    expect(unavailableMark({ 'unavailable.lead_dedication': MARK }, 'model.extraction', 'gpt-5-mini')).toBeNull();
    expect(unavailableMark({ 'unavailable.lead_dedication': '{not json' }, 'model.lead_dedication', 'gpt-5-mini')).toBeNull();
    expect(unavailableMark({}, 'model.lead_dedication', 'gpt-5-mini')).toBeNull();
  });
});
