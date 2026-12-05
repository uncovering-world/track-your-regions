import { describe, expect, it } from 'vitest';
import type { AdmissionFigures } from '../../../api/admissionFigures';
import { nearbyOutcome, worldOutcome } from './decisionWords';

const nearby: NonNullable<AdmissionFigures['nearby']> = {
  read: 'read', radiusKm: 150, best: 10, neighbours: 412, tooFew: null, along: false, minimums: [], tests: [],
};
const figures = (reason: AdmissionFigures['decision']['reason']): AdmissionFigures => ({
  decision: { reason, admitted: true, tier: 'world' }, world: null, nearby, languages: [],
});

describe('the saved route through the rule', () => {
  it('names the step actually reached, without claiming the world line was crossed', () => {
    expect(worldOutcome(figures('admitted-surroundings'))).toBe('Continued to nearby');
    expect(nearbyOutcome(figures('admitted-surroundings'))).toBe('Passed');
  });
  it('keeps retention and missing data distinct from passing an entry line', () => {
    expect(nearbyOutcome(figures('stays-surroundings'))).toBe('Passed the retention rule');
    expect(nearbyOutcome(figures('kept-surroundings-unread'))).toBe('Kept pending new data');
    expect(worldOutcome({ ...figures('kept-as-last-read'), nearby: null })).toBe('Kept as last read');
  });
  it('never promotes a curator or another admission reason to a passed world step', () => {
    expect(worldOutcome({ ...figures('curator'), nearby: null })).toBe('Not the deciding step');
    expect(worldOutcome({ ...figures('held-work'), nearby: null })).toBe('Not the deciding step');
    expect(worldOutcome({ ...figures(null), nearby: null })).toBe('Saved world admission');
  });
  it('keeps a skipped and an unrecorded nearby step distinct', () => {
    expect(nearbyOutcome({ ...figures(null), nearby: { ...nearby, read: 'notNeeded' } })).toBe('Not needed');
    expect(nearbyOutcome({ ...figures(null), nearby: { ...nearby, read: 'unread' } })).toBe('Not recorded');
  });
});
