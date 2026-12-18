import { describe, expect, it } from 'vitest';
import { admissionReference } from './admissionReference.js';
import { SURROUNDINGS_REGISTER, WORLD_REGISTER } from '../../services/sync/places/admissionRegister.js';

describe('current rule documentation, separate from saved thresholds', () => {
  it('takes its evidence and dates from the rule register', () => {
    const reference = admissionReference(true, true, false);
    expect(reference.find(row => row.key === 'world.editions')).toMatchObject({
      value: `${WORLD_REGISTER.editionsQuantile.value * 100}%`,
      derivation: WORLD_REGISTER.editionsQuantile.derivation,
      date: WORLD_REGISTER.editionsQuantile.date,
    });
    expect(reference.find(row => row.key === 'nearby.readersMinimum')).toMatchObject({
      value: SURROUNDINGS_REGISTER.minReaders.value.rank.toLocaleString('en-US'),
      evidence: SURROUNDINGS_REGISTER.minReaders.evidence,
    });
  });
  it('documents type-specific conditions only for the kind that reads them', () => {
    const archaeology = admissionReference(true, true, false, { archaeology: true });
    expect(archaeology.some(row => row.key === 'kind.namedRuin')).toBe(true);
    expect(archaeology.some(row => row.key === 'kind.guideTypes')).toBe(false);
    const bridges = admissionReference(true, true, false, { bridges: true });
    expect(bridges.some(row => row.key === 'kind.guideTypes')).toBe(true);
    expect(bridges.some(row => row.key === 'kind.namedRuin')).toBe(false);
  });
  it('explains the rise of the language and readership lines among fewer neighbours, and only with those comparisons', () => {
    const nearby = admissionReference(false, true, false);
    expect(nearby.find(row => row.key === 'nearby.smallGroup')).toMatchObject({ value: '5', evidence: SURROUNDINGS_REGISTER.thinGroupMinimum.evidence });
    expect(nearby.find(row => row.key === 'nearby.smallGroupRise')).toMatchObject({ value: '0.5', date: '2026-12-18' });
    expect(admissionReference(true, false, false).some(row => row.key.startsWith('nearby.smallGroup'))).toBe(false);
  });
  it('does not attach the street venue parameters to a rule without that test', () => {
    expect(admissionReference(false, true, false).some(row => row.key.startsWith('nearby.venues'))).toBe(false);
    expect(admissionReference(false, true, true).some(row => row.key === 'nearby.venuesLine')).toBe(true);
    expect(admissionReference(false, false, false)).toEqual([]);
  });
  it('names no issue or ADR on screen, and keeps every figure of a derivation', () => {
    const every = admissionReference(true, true, true, { archaeology: true, bridges: true });
    expect(every.filter(row => /#\d|ADR-\d/.test(row.derivation)).map(row => row.key)).toEqual([]);
    // Bridges' guide types: the cited studies go, their figures stay.
    expect(every.find(row => row.key === 'kind.guideTypes')?.derivation)
      .toMatch(/^A tunnel, a dam, a lock \(370 places out, noise 9\.1 % to 6\.5 %\) and a bridge enter /);
    expect(every.find(row => row.key === 'nearby.stayEditions')?.derivation)
      .toContain('(Wat Wang Wiwekaram dropped out, 5 editions against 5.5,');
  });
});
