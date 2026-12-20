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
  itemLat: 50.199, itemLon: 8.1601, stored: null, unread: true, asked: {}, carriers: [] as { item: string; label: string }[],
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
      ...MERIDA, evidence: { ...CANDIDATE.evidence, carriesReference: true }, carriers: AMPHITHEATRE,
    });
    expect(instructions).toContain(
      'Wikidata also gives this component\'s reference 664-005 to "Roman amphitheatre of Mérida" (Q2360379), '
      + 'so the reference alone does not make the item this component.',
    );
    expect(questionFor(CANDIDATE).instructions).not.toContain('gives this component');
  });

  it('says the reference is not on the item where the finder found it does not carry it, and names a carrier with no label by its id', () => {
    const { instructions } = questionFor({
      ...CANDIDATE, pointRef: '0664-005', basis: 'near' as const,
      evidence: { ...CANDIDATE.evidence, references: [], carriesReference: false },
      carriers: [{ item: 'Q2360379', label: 'Q2360379' }],
    });
    expect(instructions).toContain('Wikidata gives this component\'s reference 0664-005 to Q2360379, and not to this item.');
  });

  // Cro de Granville, listed under 85bis-012, is Rouffignac Cave, which carries 85-012; the beech
  // forest of Lumi i Gashit, listed under 1133quinquies-012, the reserve carrying 1133ter-016 (#3179).
  const ROUFFIGNAC = {
    ...CANDIDATE, pointName: 'Cro de Granville (cro de Rouffignac) (Rouffignac-Saint-Cernin-de-Reilhac)',
    pointRef: '85bis-012', item: 'Q1000000001', label: 'Rouffignac Cave', distanceM: 0,
    evidence: { ...CANDIDATE.evidence, references: ['85-012'] },
  };

  it("says which of the item's World Heritage references are this site's under another of its inscriptions", () => {
    expect(questionFor(ROUFFIGNAC).instructions).toContain(
      'it carries the World Heritage references 85-012 (this component\'s number under another inscription of the site)',
    );
    const { instructions } = questionFor({
      ...ROUFFIGNAC, pointName: 'Lumi i gashit', pointRef: '1133quinquies-012', label: 'Lumi i Gashit',
      evidence: { ...CANDIDATE.evidence, references: ['1133ter-016'] },
    });
    expect(instructions).toContain(
      'it carries the World Heritage references 1133ter-016 (a number of this site under another of its inscriptions, '
      + 'whose parts an extension renumbers)',
    );
  });

  it("leaves bare a reference of the component's own inscription, of another site, of the site as a whole, or where the component has none", () => {
    const carrying = (pointRef: string | null, references: string[]) => questionFor({
      ...ROUFFIGNAC, pointRef, evidence: { ...CANDIDATE.evidence, references },
    }).instructions;
    // Another part under the component's own inscription, as Zugmantel's watchtower carries 430ter-035.
    expect(questionFor(CANDIDATE).instructions).toContain('it carries the World Heritage references 430ter-035. ');
    expect(carrying('85bis-012', ['85bis-012'])).toContain('it carries the World Heritage references 85bis-012. ');
    expect(carrying('85bis-012', ['1608ter-012'])).toContain('it carries the World Heritage references 1608ter-012. ');
    expect(carrying(null, ['85-012'])).toContain('it carries the World Heritage references 85-012. ');
    // The site as a whole under its first inscription, as the town of Christiansfeld carries 1468 beside 1468bis-001.
    expect(carrying('85bis-012', ['85'])).toContain('it carries the World Heritage references 85. ');
    // The list pads some numbers (087-001) that Wikidata does not: the same inscription still.
    expect(carrying('087-001', ['87-001'])).toContain('it carries the World Heritage references 87-001. ');
  });

  it('tells Jev that a later building on or in the component is a part of it or holds it, and not another place', () => {
    const { instructions, criteria } = questionFor({
      ...CANDIDATE, pointName: 'St. Johann im Mauerthale – Wachtturm', label: 'Branch church in Sankt Johann im Mauerthale',
      distanceM: 19, basis: 'near' as const,
    });
    expect(instructions).toContain('A later building can stand on the component\'s ground. A legionary fortress or a '
      + 'town\'s historic centre reaches some 250 m from its point, a fort some 100 m, a small fort or a watchtower some 20 m.');
    expect(instructions).toContain('an item that is the component itself often stands farther');
    expect(criteria.part_of).toContain('a later building standing inside the component\'s ground');
    expect(criteria.contains).toContain('a later building standing on or over the component\'s remains');
    expect(criteria.other).toContain('beside the component and not on or in its ground');
  });

  it("tells Jev what makes a name the component's own", () => {
    const { instructions, criteria } = questionFor(ROUFFIGNAC);
    expect(instructions).toContain('its name may add in brackets or after a bar another name it goes by, its commune, '
      + 'or the place along a longer work it lies at');
    expect(instructions).toContain('the protected area of its name where the component is a reserve or a forest');
    expect(criteria.same).toContain('under any of its names (the list\'s, another name it goes by, or one in another '
      + 'language, spelling or word order)');
  });
});
