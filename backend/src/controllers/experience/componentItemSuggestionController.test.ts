import { describe, expect, it, vi } from 'vitest';

vi.mock('../../db/index.js', () => ({ pool: { query: vi.fn(), connect: vi.fn() }, rollbackQuietly: vi.fn() }));

import { questionFor } from './componentItemSuggestionController.js';

/**
 * The question Jev is asked about a component's candidate item (#1272), with
 * what the item states of itself (#1944): a watchtower of the Upper
 * Germanic-Rhaetian Limes offered for the fort beside it, which its
 * description and classes tell apart from the fort.
 */
const CANDIDATE = {
  recordId: 1, pointName: 'Kastell Zugmantel', pointRef: '430ter-034', lat: 50.1952, lon: 8.1531,
  item: 'Q98450', label: 'Watchtower Wp 3/12', distanceM: 640, similarity: 0.3, basis: 'part_of' as const,
  itemLat: 50.199, itemLon: 8.1601, stored: null, asked: {}, carriers: [] as { item: string; label: string }[],
  evidence: {
    description: 'Roman watchtower in Germany',
    names: [['de', 'Wachtturm Wp 3/12']] as [string, string][],
    kinds: ['watchtower', 'archaeological site'],
    partOf: ['Upper Germanic-Rhaetian Limes'],
    designations: ['cultural heritage monument in Hesse'],
    locatedIn: ['Taunusstein'],
    references: ['430ter-035'],
  },
};

describe('the question about a candidate item of a component', () => {
  it('tells Jev what the item states of itself', () => {
    const { instructions } = questionFor(CANDIDATE);
    expect(instructions).toContain('What Wikidata states of the item: it is described as "Roman watchtower in Germany"');
    expect(instructions).toContain('it is also named "Wachtturm Wp 3/12" (de)');
    expect(instructions).toContain('it is an instance of "watchtower", "archaeological site"');
    expect(instructions).toContain('it says it is part of "Upper Germanic-Rhaetian Limes"');
    expect(instructions).toContain('its heritage designations are "cultural heritage monument in Hesse"');
    expect(instructions).toContain('it is in "Taunusstein"');
    expect(instructions).toContain('it carries the World Heritage references 430ter-035');
  });

  it('says only what the item states, and nothing of a proposal no pass has read it for', () => {
    const bare = questionFor({ ...CANDIDATE, evidence: { ...CANDIDATE.evidence, description: null, names: [], designations: [], locatedIn: [], references: [] } });
    expect(bare.instructions).toContain('What Wikidata states of the item: it is an instance of "watchtower", "archaeological site"; it says it is part of');
    expect(bare.instructions).not.toContain('described as');
    expect(questionFor({ ...CANDIDATE, evidence: null }).instructions).not.toContain('What Wikidata states');
  });

  // Mérida's 664-005: the register entry offered, while the amphitheatre's own item carries the number.
  const MERIDA = { ...CANDIDATE, pointName: 'Anfiteatro', pointRef: '664-005', item: 'Q64850369' };
  const AMPHITHEATRE = [{ item: 'Q2360379', label: 'Roman amphitheatre of Mérida' }];

  it('names the other items Wikidata gives the reference to where the candidate carries it too, and none where no other carries it', () => {
    const { instructions } = questionFor({
      ...MERIDA, evidence: { ...CANDIDATE.evidence, carriesReference: true, carriersFor: '664-005' }, carriers: AMPHITHEATRE,
    });
    expect(instructions).toContain(
      'Wikidata also gives this component\'s reference 664-005 to "Roman amphitheatre of Mérida" (Q2360379), '
      + 'so the reference alone does not make the item this component.',
    );
    expect(questionFor(CANDIDATE).instructions).not.toContain('gives this component');
  });

  it('says the reference is not on the item where the finder found it does not carry it, and names a carrier with no label by its id', () => {
    // A padded list reference, keyed by the finder without its zero.
    const { instructions } = questionFor({
      ...CANDIDATE, pointRef: '0664-005', basis: 'near' as const,
      evidence: { ...CANDIDATE.evidence, references: [], carriesReference: false, carriersFor: '664-005' },
      carriers: [{ item: 'Q2360379', label: 'Q2360379' }],
    });
    expect(instructions).toContain('Wikidata gives this component\'s reference 0664-005 to Q2360379, and not to this item.');
  });

  it('says nothing of carriers read for another reference, or kept before the finder recorded which one', () => {
    // The list renumbered the component since the pass read its carriers.
    const renumbered = questionFor({
      ...MERIDA, pointRef: '664rev-005',
      evidence: { ...CANDIDATE.evidence, carriesReference: true, carriersFor: '664-005' }, carriers: AMPHITHEATRE,
    });
    expect(renumbered.instructions).not.toContain('gives this component');
    // Evidence from before the pass recorded it, whatever its capped list of references holds.
    const kept = questionFor({ ...MERIDA, evidence: { ...CANDIDATE.evidence, references: ['664-099'] }, carriers: AMPHITHEATRE });
    expect(kept.instructions).not.toContain('gives this component');
  });
});
