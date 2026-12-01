import { describe, expect, it } from 'vitest';
import type { FieldEvidence, ProposedField } from '../../api/reviewQueue';
import {
  claimLine, directionWord, distanceWords, evidenceLink, fieldQuestion, metresBetween, proposedOf,
  proposerName, readOnLine, rowsByField,
} from './fieldQuestionWords';
import type { FactRow } from './factRows';

/** Aqua Virgo as Wikidata proposes it: the stored point by the Trevi Fountain, the proposed one at Salone. */
const TREVI = { lat: 41.9004, lon: 12.4841 };
const SALONE = { lat: 41.91022, lon: 12.62689 };
const READ: FieldEvidence = { door: 'wikidata', of: 'Q600139', statement: 'P625', readAt: '2026-11-30' };

const field = (over: Partial<ProposedField>): ProposedField => ({ field: 'location', old: TREVI, new: SALONE, ...over } as ProposedField);

describe('the claim line', () => {
  it('says who moves the point, how far, which way and to near what', () => {
    const line = claimLine(field({ evidence: READ, proposedNear: { name: 'Salone', what: 'place' } }), 'coordinates', 'changed');
    expect(line).toBe('Wikidata proposes moving it about 12 km east, to near Salone.');
  });

  it('leaves the "near" out where nothing on the catalogue or no region holds the point', () => {
    expect(claimLine(field({ evidence: READ, proposedNear: null }), 'coordinates', 'changed'))
      .toBe('Wikidata proposes moving it about 12 km east.');
  });

  it('names the source where the field row names no statement', () => {
    expect(claimLine(field({}), 'coordinates', 'changed')).toBe('The source proposes moving it about 12 km east.');
  });

  it('says a new, an added or a removed fact for every other field', () => {
    const subtitle = field({ field: 'subtitle', old: 'Aqueduct', new: 'Roman aqueduct', evidence: READ });
    expect(claimLine(subtitle, 'subtitle', 'changed')).toBe('Wikidata proposes a new subtitle.');
    expect(claimLine(subtitle, 'subtitle', 'new')).toBe('Wikidata proposes adding its subtitle.');
    expect(claimLine(subtitle, 'subtitle', 'removed')).toBe('Wikidata proposes removing its subtitle.');
  });
});

describe('the question', () => {
  it('asks whether the place should change, take or lose the fact', () => {
    expect(fieldQuestion('Aksum', 'description', 'description', 'new')).toBe('Should Aksum get this description?');
    expect(fieldQuestion('Manneken Pis', 'type', 'type', 'removed')).toBe('Should Manneken Pis’s type be removed?');
  });

  it('names a point its location and an article a Wikipedia article, every other field by its label', () => {
    expect(fieldQuestion('Aqua Virgo', 'location', 'coordinates', 'changed')).toBe('Should Aqua Virgo’s location change?');
    expect(fieldQuestion('Aksum', 'metadata.wikipediaUrl', 'Wikipedia', 'changed')).toBe('Should Aksum’s Wikipedia article change?');
    expect(claimLine(field({ field: 'metadata.wikipediaUrl', old: 'a', new: 'b', evidence: READ }), 'Wikipedia', 'changed'))
      .toBe('Wikidata proposes a new Wikipedia article.');
    expect(fieldQuestion('Aksum', 'metadata.website', 'official website', 'new')).toBe('Should Aksum get this official website?');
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
  it('links a Wikidata item at its property', () => {
    expect(evidenceLink(READ)).toEqual({ href: 'https://www.wikidata.org/wiki/Q600139#P625', label: 'Wikidata Q600139, P625' });
  });

  it('links the item alone where the statement is a label or a description', () => {
    expect(evidenceLink({ ...READ, statement: 'description' }))
      .toEqual({ href: 'https://www.wikidata.org/wiki/Q600139', label: 'Wikidata Q600139, description' });
  });

  it('links the World Heritage list page and an OpenStreetMap object', () => {
    expect(evidenceLink({ door: 'unesco', of: '15', statement: 'short_description_en', readAt: '2026-11-30' }))
      .toEqual({ href: 'https://whc.unesco.org/en/list/15', label: 'UNESCO, site 15' });
    expect(evidenceLink({ door: 'openstreetmap', of: 'way/123', statement: 'outline', readAt: '2026-11-30' }))
      .toEqual({ href: 'https://www.openstreetmap.org/way/123', label: 'OpenStreetMap way/123' });
  });

  it('builds no link from an id it cannot vouch for', () => {
    expect(evidenceLink({ ...READ, of: 'javascript:alert(1)' })).toBeNull();
    expect(evidenceLink({ door: 'unesco', of: '15/../x', statement: 'x', readAt: '2026-11-30' })).toBeNull();
    expect(evidenceLink({ door: 'openstreetmap', of: 'area/1', statement: 'x', readAt: '2026-11-30' })).toBeNull();
  });

  it('says the day it was read, and nothing for a day it cannot read', () => {
    expect(readOnLine(READ)).toMatch(/^Read on .*2026\.$/);
    expect(readOnLine(READ)).toContain('30');
    expect(readOnLine({ ...READ, readAt: 'not a day' })).toBe('');
  });

  it('names the door, or the source where there is none', () => {
    expect(proposerName({ ...READ, door: 'unesco' })).toBe('UNESCO');
    expect(proposerName(undefined)).toBe('The source');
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
