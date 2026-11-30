import { why } from '@tyr/shared/admission';
import { describe, it, expect } from 'vitest';
import { artVerdict, isSculptural, ART_CLASSES, EDITORIAL_OUT } from './artTest.js';

const painting = { sculptural: false };
const sculpture = { sculptural: true };

describe('artVerdict', () => {
  it('admits an entity carrying an art class, whatever it holds', () => {
    // the Uffizi is typed palace + art museum; the palace must not disqualify it
    expect(artVerdict(['Q2519', 'Q207694'], []).art).toBe(true);
  });

  it('keeps a museum typed only `museum` when its famous holdings are paintings', () => {
    // the Hermitage: bare `museum`, 34 famous paintings
    const v = artVerdict(['Q33506'], Array(34).fill(painting));
    expect(v.art).toBe(true);
    expect(v).toEqual({ art: true });
  });

  it('drops a museum whose famous holdings are sculpture', () => {
    // Naturhistorisches Museum Vienna: the Venus of Willendorf and nothing painted
    expect(artVerdict(['Q33506'], [sculpture, sculpture]).art).toBe(false);
  });

  it('drops a museum with no famous holding at all', () => {
    expect(artVerdict(['Q33506'], []).art).toBe(false);
  });

  it('drops a military museum, a library or an archive without an art class, whatever paintings it holds', () => {
    // Imperial War Museum London (Q749808): military museum; national museum. Sargent's Gassed is a painting.
    expect(artVerdict(['Q2772772', 'Q17431399'], [painting, painting])).toEqual({ art: false, why: why('another-purpose', { label: 'military museum' }) });
    // Harry Ransom Center (Q5671855): archives; library; museum.
    expect(artVerdict(['Q166118', 'Q7075', 'Q33506'], [painting]).art).toBe(false);
    // An art class still wins: the National Museum in Warsaw is an art museum and a history museum.
    expect(artVerdict(['Q207694', 'Q2772772'], []).art).toBe(true);
  });

  it('drops a natural history museum whose one famous holding is a jewel, and keeps a mixed one typed art museum (#2150)', () => {
    // A jewel is not sculpture, so the painting share alone would read one cut stone as 1 painting vs 0.
    const jewel = { sculptural: false };
    expect(artVerdict(['Q1970365'], [jewel])).toEqual({ art: false, why: why('another-purpose', { label: 'natural history museum' }) });
    // National Museum Cardiff (Q1321874): national museum, art museum, natural history museum.
    expect(artVerdict(['Q24699794', 'Q17431399', 'Q207694', 'Q1970365'], []).art).toBe(true);
    // The Green Vault (Q707407) is typed bare museum, and its brilliant counts toward the share.
    expect(artVerdict(['Q33506'], [jewel]).art).toBe(true);
  });

  it('keeps a palace with a picture gallery, which no purpose class names', () => {
    // Windsor Castle (Q42646): castle; royal palace; historic house museum. Van Dyck's Charles I hangs in its State Apartments.
    expect(artVerdict(['Q23413', 'Q53536964', 'Q2087181'], [painting, painting]).art).toBe(true);
  });

  it('treats an equal split as art, not against it', () => {
    expect(artVerdict(['Q33506'], [painting, sculpture]).art).toBe(true);
  });
});

describe('isSculptural', () => {
  it('matches by shape, not by equality, because the pool carries many class labels', () => {
    for (const t of ['sculpture', 'statue', 'bust', 'group of casts', 'relief']) {
      expect(isSculptural(t)).toBe(true);
    }
    for (const t of ['painting', 'fresco', 'wall painting', 'drawing', 'painting series']) {
      expect(isSculptural(t)).toBe(false);
    }
  });
});

describe('ART_CLASSES', () => {
  it('carries the label named for each of the thirteen measured classes', () => {
    // Q207694 and Q3196771 are two distinct Wikidata entities that share the label "art museum" —
    // a regression here would mean one of them silently dropped out again.
    expect(Object.keys(ART_CLASSES).sort()).toEqual([
      'Q107524840', 'Q107537774', 'Q108860927', 'Q111889841', 'Q126195053', 'Q1475403',
      'Q207694', 'Q3196771', 'Q3844310', 'Q61891263', 'Q740437', 'Q957433', 'Q97662266',
    ].sort());
  });
});

describe('EDITORIAL_OUT', () => {
  it('names all four entities no class rule reaches', () => {
    // Each one carries an ART_CLASSES member and would otherwise be admitted by rule 1 alone —
    // removing any single key silently readmits that one entity.
    expect(Object.keys(EDITORIAL_OUT).sort()).toEqual(
      ['Q313746', 'Q623578', 'Q6373', 'Q699943'].sort(),
    );
  });

  it('gives the British Museum a reason naming the strict-art boundary', () => {
    expect(EDITORIAL_OUT.Q6373).toContain('British Museum');
    expect(EDITORIAL_OUT.Q6373).toContain('strict-art boundary');
  });

  it('gives East Side Gallery a reason naming it is not really a museum', () => {
    expect(EDITORIAL_OUT.Q313746).toContain('East Side Gallery');
  });
});
