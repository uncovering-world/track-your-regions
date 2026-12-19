import { describe, expect, it } from 'vitest';
import { computeChangeSet, passingColumns, type ExperienceSnapshot } from './changeSet.js';

/**
 * A name where the place holds its own Wikidata item as its name passes the
 * gate (#3164): the memorial to the children of Krasny Bereg (Q96781729) was
 * shown to readers as "Q96781729", which a run wrote when it found no label,
 * and its Belarusian article names it. The Warsaw skyscraper called "Q22",
 * whose item is Q15661493, is the name that only looks like an id.
 */

const HELD = true;
const MEMORIAL = 'Q96781729';
const NAME = 'Помнік дзецям — ахвярам Вялікай Айчыннай вайны';

function snapshot(overrides: Partial<ExperienceSnapshot> = {}): ExperienceSnapshot {
  return {
    name: MEMORIAL,
    nameLocal: {},
    subtitle: null,
    description: null,
    type: null,
    tags: [],
    lon: 29.7761,
    lat: 52.9631,
    imageUrl: null,
    metadata: { wikidataQid: MEMORIAL },
    ...overrides,
  };
}

describe('a name where the place holds its own item as its name (#3164)', () => {
  it('is written past the gate on a held row, and says why', () => {
    const result = computeChangeSet(snapshot(), snapshot({ name: NAME }), [], HELD);
    expect(result.heldFields).toEqual([]);
    expect(result.changedFields.map(f => [f.field, f.held, f.passedTheGate])).toEqual([['name', false, 'first-name']]);
    expect(passingColumns(snapshot(), snapshot({ name: NAME }), [])).toEqual(['name']);
  });

  it('holds a name that only looks like an id: "Q22" is a skyscraper\'s name, its item Q15661493', () => {
    const skyscraper = snapshot({ name: 'Q22', metadata: { wikidataQid: 'Q15661493' } });
    const result = computeChangeSet(skyscraper, { ...skyscraper, name: 'Q22 Tower' }, [], HELD);
    expect(result.heldFields.map(f => [f.field, f.passedTheGate])).toEqual([['name', undefined]]);
  });

  it('holds a real name rewritten', () => {
    const named = snapshot({ name: 'Children\'s memorial' });
    const result = computeChangeSet(named, snapshot({ name: NAME }), [], HELD);
    expect(result.heldFields.map(f => [f.field, f.passedTheGate])).toEqual([['name', undefined]]);
  });

  it("keeps a curator's claim on the name", () => {
    const result = computeChangeSet(snapshot(), snapshot({ name: NAME }), ['name'], HELD);
    expect(result.changedFields).toEqual([]);
    expect(passingColumns(snapshot(), snapshot({ name: NAME }), ['name'])).toEqual([]);
  });
});
