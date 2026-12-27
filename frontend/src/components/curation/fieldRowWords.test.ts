import { describe, expect, it } from 'vitest';
import type { FieldEvidence, ProposedField } from '../../api/reviewQueue';
import {
  answerWords, directionWord, distanceWords, evidenceSource, fieldName, footLine, metresBetween, moveNote, proposedOf,
  readFromOf, rowsByField, standsNote,
} from './fieldRowWords';
import type { FactRow } from './factRows';

/** Aqua Virgo as Wikidata proposes it: the stored point by the Trevi Fountain, the proposed one at Salone. */
const TREVI = { lat: 41.9004, lon: 12.4841 };
const SALONE = { lat: 41.91022, lon: 12.62689 };
const READ: FieldEvidence = { door: 'wikidata', of: 'Q600139', statement: 'P625', readAt: '2026-11-30' };

const field = (over: Partial<ProposedField>): ProposedField => ({ field: 'location', old: TREVI, new: SALONE, ...over } as ProposedField);

describe('the note under a moved point', () => {
  const lazio = { name: 'Lazio', what: 'region' as const };

  it('says a point that stays in its region is still in it, never near it (Aqua Virgo, #2696)', () => {
    expect(moveNote(field({ proposedNear: lazio, regionCrossings: [] }))).toBe('about 12 km east, still in Lazio');
  });

  it('names the region a point moves into', () => {
    const crossing = { worldView: 'Administrative', from: 'Lazio', to: 'Umbria' };
    expect(moveNote(field({ proposedNear: { name: 'Umbria', what: 'region' }, regionCrossings: [crossing] })))
      .toBe('about 12 km east, into Umbria');
  });

  it('says near a place of the catalogue within 500 m alone', () => {
    expect(moveNote(field({ proposedNear: { name: 'Salone', what: 'place' } }))).toBe('about 12 km east, near Salone');
  });

  it('says only the move where nothing names what holds the point', () => {
    expect(moveNote(field({ proposedNear: null }))).toBe('about 12 km east');
    expect(moveNote(field({ new: 'not a point' }))).toBeNull();
    // The Genbaku Dome's held point, 5 cm from the one it named (#1846).
    expect(moveNote(field({ new: { lat: TREVI.lat + 0.0000005, lon: TREVI.lon } }))).toBe('not a move: the same place, within 10 m');
  });
});

describe('the note under a moved point\'s current value (#2703)', () => {
  it('names where the point stands now as the proposed side names where it goes', () => {
    expect(standsNote(field({ currentNear: { name: 'Lazio', what: 'region' } }))).toBe('in Lazio');
    expect(standsNote(field({ currentNear: { name: 'Trevi Fountain', what: 'place' } }))).toBe('near Trevi Fountain');
  });

  it('says nothing where nothing names it, or where the two points are one', () => {
    expect(standsNote(field({ currentNear: null }))).toBeNull();
    expect(standsNote(field({ currentNear: { name: 'Lazio', what: 'region' }, new: { lat: TREVI.lat + 0.0000005, lon: TREVI.lon } })))
      .toBeNull();
  });
});

describe('the field and its answers', () => {
  it('names the field in sentence case, a point its location and an article a Wikipedia article', () => {
    expect(fieldName('subjects.commemorates', 'commemorates')).toBe('Commemorates');
    expect(fieldName('location', 'coordinates')).toBe('Location');
    expect(fieldName('metadata.wikipediaUrl', 'Wikipedia')).toBe('Wikipedia article');
  });

  it('answers each kind of change in its own words, current first', () => {
    expect(answerWords('subjects.depicts', 'new')).toEqual({ keep: 'Keep nothing', take: 'Add' });
    expect(answerWords('location', 'changed')).toEqual({ keep: 'Keep', take: 'Move' });
    expect(answerWords('description', 'changed')).toEqual({ keep: 'Keep', take: 'Use new text' });
    expect(answerWords('imageUrl', 'changed')).toEqual({ keep: 'Keep', take: 'Use new picture' });
    expect(answerWords('metadata.website', 'removed')).toEqual({ keep: 'Keep', take: 'Remove' });
    expect(answerWords('makers', 'changed')).toEqual({ keep: 'Keep', take: 'Replace' });
    expect(answerWords('name', 'changed')).toEqual({ keep: 'Keep', take: 'Use new name' });
  });
});

describe('distance and direction', () => {
  it('measures Trevi to Salone on the ground', () => {
    expect(Math.round(metresBetween(TREVI, SALONE) / 100) / 10).toBeCloseTo(11.9, 3);
  });

  it('says a distance as a person would', () => {
    expect(distanceWords(4)).toBe('about 10 m');
    expect(distanceWords(437)).toBe('about 440 m');
    expect(distanceWords(1_480)).toBe('about 1.5 km');
    expect(distanceWords(11_930)).toBe('about 12 km');
  });

  it('names one of the eight compass words', () => {
    expect(directionWord(TREVI, SALONE)).toBe('east');
    expect(directionWord(SALONE, TREVI)).toBe('west');
    expect(directionWord(TREVI, { lat: 42, lon: 12.4841 })).toBe('north');
    expect(directionWord(TREVI, { lat: 41.8, lon: 12.38 })).toBe('south-west');
  });
});

describe('where it was read', () => {
  const place = { wikidataItem: 'Q9202', wikipediaUrl: 'https://en.wikipedia.org/wiki/Statue_of_Liberty' };

  it('links a Wikidata item at its property, the property in words', () => {
    expect(evidenceSource(READ)).toEqual({
      label: 'Wikidata Q600139', href: 'https://www.wikidata.org/wiki/Q600139#P625', detail: 'coordinates (P625)',
    });
  });

  it('names both statements a place\'s makers are read from, and links the first (#2651)', () => {
    // The Lincoln Memorial's sculptor is its creator (P170), Henry Bacon its architect (P84).
    expect(evidenceSource({ door: 'wikidata', of: 'Q213559', statement: 'P170 and P84', readAt: '2026-12-01' })).toEqual({
      label: 'Wikidata Q213559', href: 'https://www.wikidata.org/wiki/Q213559#P170', detail: 'creator (P170) and architect (P84)',
    });
  });

  it('links the item alone where the statement is a label or a description', () => {
    expect(evidenceSource({ ...READ, statement: 'description' }))
      .toEqual({ label: 'Wikidata Q600139', href: 'https://www.wikidata.org/wiki/Q600139', detail: 'its description' });
  });

  it('names a record\'s own item, and the ends a use is read from (#2695)', () => {
    // Piazza del Duomo's Places of worship record is Q1754247; Malpasset Dam's use ends where its item states an end.
    expect(evidenceSource({ door: 'wikidata', of: 'Q1754247', statement: 'item', readAt: '2026-12-06' })?.detail)
      .toBe('the item itself');
    expect(evidenceSource({ door: 'wikidata', of: 'Q808809', statement: 'P576 and P3999 and P582', readAt: '2026-12-06' })?.detail)
      .toBe('dissolved, abolished or demolished (P576) and date of official closure (P3999) and end time (P582)');
  });

  it('links the World Heritage list page with the text’s credit, and an OpenStreetMap object with its own', () => {
    expect(evidenceSource({ door: 'unesco', of: '15', statement: 'short_description_en', readAt: '2026-11-30' })).toEqual({
      label: 'UNESCO, site 15', href: 'https://whc.unesco.org/en/list/15', detail: 'UNESCO World Heritage Centre, CC BY-SA 4.0',
    });
    expect(evidenceSource({ door: 'openstreetmap', of: 'way/123', statement: 'outline', readAt: '2026-11-30' })).toEqual({
      label: 'OpenStreetMap way/123', href: 'https://www.openstreetmap.org/way/123', detail: '© OpenStreetMap contributors',
    });
  });

  it('builds no link from an id it cannot vouch for', () => {
    expect(evidenceSource({ ...READ, of: 'javascript:alert(1)' })).toBeNull();
    expect(evidenceSource({ door: 'unesco', of: '15/../x', statement: 'x', readAt: '2026-11-30' })).toBeNull();
    expect(evidenceSource({ door: 'openstreetmap', of: 'area/1', statement: 'x', readAt: '2026-11-30' })).toBeNull();
  });

  // The Statue of Liberty on dev, 1 December 2026: the line's evidence says P547,
  // but its one subject was read from the lead of the English article.
  const P547: FieldEvidence = { door: 'wikidata', of: 'Q9202', statement: 'P547', readAt: '2026-10-26' };
  const centennial = {
    via: 'lead',
    subjects: [{ item: 'Q984109', label: 'Centennial Exposition', articleUrl: 'https://en.wikipedia.org/wiki/U.S._Centennial', readFrom: 'lead-reading' }],
  };

  it('names a subject read from an article’s lead as that article, never as the line’s statement', () => {
    expect(readFromOf({ field: 'subjects.commemorates', new: centennial, evidence: P547 }, place)).toEqual([{
      label: 'Wikipedia (English)', href: 'https://en.wikipedia.org/wiki/Statue_of_Liberty', detail: 'opening paragraph, two readers agreed',
    }]);
  });

  it('names a subject read from a statement as the item’s property of the step that read it', () => {
    const depicts = {
      via: 'depicts',
      subjects: [
        { item: 'Q833490', label: 'Liberty', articleUrl: null, readFrom: 'statement', statement: 'Q9202$1c76' },
        { item: 'Q1129855', label: 'Libertas', articleUrl: null, readFrom: 'statement', statement: 'Q9202$e15a' },
      ],
    };
    expect(readFromOf({ field: 'subjects.depicts', new: depicts, evidence: { ...P547, statement: 'P180' } }, place)).toEqual([{
      label: 'Wikidata Q9202', href: 'https://www.wikidata.org/wiki/Q9202#P180', detail: 'depicts (P180)',
    }]);
  });

  it('names the map and Commons where a photo says what someone did at a marker without words (ADR-0294)', () => {
    const einstein = { via: 'map-subject', subjects: [{ item: 'Q937', label: 'Albert Einstein', articleUrl: null, readFrom: 'photo', acts: ['lived'] }] };
    expect(readFromOf({ field: 'subjects.commemorates', new: einstein }, place)).toEqual([{
      label: 'OpenStreetMap and Wikimedia Commons', href: null, detail: 'how a photo taken there is filed. © OpenStreetMap contributors',
    }]);
  });

  it('names each kind of source once where a line’s subjects were read in different places', () => {
    const mixed = {
      via: 'memorials-category',
      subjects: [
        { item: 'Q1', label: 'A', articleUrl: null, readFrom: 'category' },
        { item: 'Q2', label: 'B', articleUrl: null, readFrom: 'category' },
        { item: 'Q3', label: 'C', articleUrl: null, readFrom: 'lead-reading' },
      ],
    };
    expect(readFromOf({ field: 'subjects.commemorates', new: mixed, evidence: P547 }, place).map(s => s.detail))
      .toEqual(['a category of its article', 'opening paragraph']);
  });

  it('names a famous person\'s house by its article, by the person\'s own statement and by their biography (ADR-0293, ADR-0336)', () => {
    const house = {
      via: 'life-house',
      subjects: [
        { item: 'Q5588', label: 'Frida Kahlo', articleUrl: null, readFrom: 'article' },
        { item: 'Q7327', label: 'Yuri Gagarin', articleUrl: null, readFrom: 'statement', statement: 'Q7327$1c76' },
        { item: 'Q45661', label: 'Coco Chanel', articleUrl: null, readFrom: 'biography' },
      ],
    };
    expect(readFromOf({ field: 'subjects.commemorates', new: house, evidence: P547 }, place)).toEqual([
      { label: 'Wikipedia', href: place.wikipediaUrl, detail: 'the place’s article' },
      { label: 'Wikidata Q7327', href: 'https://www.wikidata.org/wiki/Q7327', detail: 'a statement about Yuri Gagarin' },
      { label: 'Wikipedia', href: null, detail: 'an article about Coco Chanel' },
    ]);
  });

  it('falls back to the evidence for any other field, and to nothing where none says', () => {
    expect(readFromOf({ field: 'location', new: SALONE, evidence: READ }, place).map(s => s.label)).toEqual(['Wikidata Q600139']);
    expect(readFromOf({ field: 'location', new: SALONE }, place)).toEqual([]);
  });
});

describe('the line under the rows', () => {
  it('says the latest day read and what readers see, with no run', () => {
    const line = footLine([{ evidence: READ }, { evidence: { ...READ, readAt: '2026-10-26' } }], {
      readers: 'Readers see none of this until you publish.',
    });
    // The day is in the reader's locale: "30 Nov 2026", "Nov 30, 2026" or "30. Nov. 2026".
    expect(line).toMatch(/^Read .*30.*2026\. Readers see none of this until you publish\.$/);
  });

  it('says the day a question was first asked, where a later run asked it again', () => {
    expect(footLine([{ evidence: READ }], { firstAsked: '2026-10-01T09:00:00Z', readers: 'R.' })).toMatch(/^Read .*2026\. First asked .*\b1\b.*2026\. R\.$/);
    expect(footLine([{}], { readers: 'R.' })).toBe('R.');
  });
});

describe('the card’s fields', () => {
  it('groups rows by the field each answers, in order', () => {
    const row = (f: string, label: string) => ({ field: f, meaning: { label } }) as unknown as FactRow;
    const rows = [row('metadata', 'Website'), row('location', 'Location'), row('metadata', 'Year')];
    expect(rowsByField(rows).map(([f, of]) => [f, of.length])).toEqual([['metadata', 2], ['location', 1]]);
  });

  it('finds the queue’s field, and a bare one where it sent none under that name', () => {
    const subtitle = field({ field: 'subtitle' });
    expect(proposedOf([subtitle], 'subtitle')).toBe(subtitle);
    expect(proposedOf([subtitle], 'name')).toEqual({ field: 'name', old: undefined, new: undefined });
  });
});
