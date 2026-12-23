import { describe, expect, it } from 'vitest';
import { computeChangeSet, keptByTheGate, type ExperienceSnapshot } from './changeSet.js';

/**
 * A field no reader is shown, and a text rewritten only in its typesetting,
 * pass the gate (#1834, ADR-0139), on the held cards of the development
 * catalogue on 2026-10-22.
 */

const HELD = true;
const GONDWANA = 'situated predominantly along the Great Escarpment on Australia’s east coast.';

function snapshot(overrides: Partial<ExperienceSnapshot> = {}): ExperienceSnapshot {
  return {
    name: 'Gondwana Rainforests of Australia',
    nameLocal: { fr: 'Forêts humides Gondwana de l’Australie' },
    subtitle: null,
    description: GONDWANA,
    type: null,
    tags: [],
    lon: 153.1,
    lat: -28.2,
    imageUrl: null,
    metadata: {},
    ...overrides,
  };
}

const filed = (result: ReturnType<typeof computeChangeSet>) => ({
  written: result.changedFields.map(f => [f.field, f.passedTheGate]),
  held: result.heldFields.map(f => f.field),
});

describe('a text rewritten only in its typesetting', () => {
  it('is written past the gate on a held row, and says why', () => {
    const result = computeChangeSet(snapshot(), snapshot({ description: GONDWANA.replace('’', "'") }), [], HELD);
    expect(filed(result)).toEqual({ written: [['description', 'typography']], held: [] });
  });

  it('passes a name too, and holds a space put inside a word', () => {
    const renamed = computeChangeSet(snapshot(), snapshot({ name: 'Gondwana  Rainforests of Australia ' }), [], HELD);
    expect(filed(renamed)).toEqual({ written: [['name', 'typography']], held: [] });
    // Old Village of Hollókő's held description turns *Hollokö* into *Hollok ö*.
    const corrupted = computeChangeSet(
      snapshot({ description: 'Hollokö is an outstanding example' }),
      snapshot({ description: 'Hollok ö is an outstanding example' }), [], HELD,
    );
    expect(filed(corrupted)).toEqual({ written: [], held: ['description'] });
  });

  it('passes a name given its first capital, and holds a capital taken away (#2137, ADR-0160)', () => {
    // Paris's Place de la Concorde, which Wikidata's English label writes in French style.
    const capitalized = computeChangeSet(snapshot({ name: 'place de la Concorde' }), snapshot({ name: 'Place de la Concorde' }), [], HELD);
    expect(filed(capitalized)).toEqual({ written: [['name', 'typography']], held: [] });
    const lowered = computeChangeSet(snapshot({ name: 'Place de la Concorde' }), snapshot({ name: 'place de la Concorde' }), [], HELD);
    expect(filed(lowered)).toEqual({ written: [], held: ['name'] });
  });

  it('is filed as any change on a row the gate does not hold', () => {
    const result = computeChangeSet(snapshot(), snapshot({ description: GONDWANA.replace('’', "'") }), [], false);
    expect(filed(result)).toEqual({ written: [['description', undefined]], held: [] });
  });
});

describe('a field no reader is shown', () => {
  it('passes a local name on a held row', () => {
    // Mount Pelée's stored Arabic name is Ha Long Bay's; the held proposal is the correction.
    const result = computeChangeSet(
      snapshot({ nameLocal: { ar: 'خليج ها لونغ' } }),
      snapshot({ nameLocal: { ar: 'جبل بيليه' } }),
      [], HELD,
    );
    expect(filed(result)).toEqual({
      written: [['nameLocal.ar', 'unseen']],
      held: [],
    });
  });

  it('is still a curator\'s claim where one holds it', () => {
    const result = computeChangeSet(
      snapshot({ nameLocal: { ar: 'خليج ها لونغ' } }), snapshot({ nameLocal: { ar: 'جبل بيليه' } }), ['name_local'], HELD,
    );
    expect(result.curatedConflicts.map(f => f.field)).toEqual(['nameLocal.ar']);
    expect(filed(result)).toEqual({ written: [], held: [] });
  });
});

describe('what a held place keeps of its own', () => {
  const kept = (after: Partial<ExperienceSnapshot>, claims: string[] = [], before: Partial<ExperienceSnapshot> = {}) =>
    keptByTheGate(computeChangeSet(snapshot(before), snapshot(after), claims, HELD), claims, null, {}).columns;

  it('is no column whose every rewrite passes', () => {
    expect(kept(
      { nameLocal: { ar: 'c', ru: 'd' }, description: GONDWANA.replace('’', "'"), subtitle: 'A line' }, [], { nameLocal: { ar: 'a', ru: 'b' } },
    )).toEqual([]);
  });

  it('is a column with any change held or claimed, the local names whole', () => {
    expect(kept({ description: 'Another paragraph.' })).toEqual(['description']);
    expect(kept({ name: 'Gondwana Rainforests of Australia ' }, ['name'])).toEqual(['name']);
    expect(kept({ nameLocal: { ar: 'c', ru: 'd' } }, ['name_local'], { nameLocal: { ar: 'a', ru: 'b' } })).toEqual(['name_local']);
    expect(kept({ lon: 150 })).toEqual(['location']);
  });

  it('is a run\'s own measurement only where the run sent none', () => {
    const measured = (after: Record<string, unknown>) =>
      keptByTheGate(computeChangeSet(snapshot({ metadata: { sitelinksCount: 40 } }), snapshot({ metadata: after }), [], HELD), [], null, after).metadataKeys;
    expect(measured({ sitelinksCount: 41 })).not.toContain('sitelinksCount');
    expect(measured({})).toContain('sitelinksCount');
  });
});
