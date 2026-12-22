import { describe, expect, it } from 'vitest';
import type { ImageCredit, StoredCredit } from '../imageCredit.js';
import type { ListedPerson } from '../../famousPeople/people.js';
import type { ChosenMarker } from './choice.js';
import { admittedFor, creditedPicture } from './service.js';

const LEIBNIZ: ListedPerson = { wikidata: 'Q9047', name: 'Gottfried Wilhelm Leibniz', list: 'world' };
const SUTTNER: ListedPerson = { wikidata: 'Q18456', name: 'Bertha von Suttner', list: 'local' };
const URL = 'http://commons.wikimedia.org/wiki/Special:FilePath/Leibniz.jpg';
const CREDIT = { author: 'A photographer' } as ImageCredit;

const chosen = (over: Partial<ChosenMarker> = {}): ChosenMarker => ({
  marker: { ref: 'node/1', kind: 'plaque', lon: 11.58, lat: 50.92, inscription: 'Leibniz\n1663', people: [SUTTNER, LEIBNIZ], wikimediaCommons: null, image: null },
  lives: [{ person: SUTTNER, confidence: 0.7 }, { person: LEIBNIZ, confidence: 0.9 }], imageUrl: URL, ...over,
});

describe('what a run writes of a marker of a famous life (ADR-0277)', () => {
  it('is in for the people whose life it marks, on the world list where any of them is on it', () => {
    expect(admittedFor(chosen())).toEqual({ code: 'famous-life', evidence: { list: 'world', people: ['Q18456', 'Q9047'] } });
    expect(admittedFor(chosen({ lives: [{ person: SUTTNER, confidence: 0.7 }] })).evidence.list).toBe('local');
  });

  it('shows a picture with its credit, and none without', () => {
    expect(creditedPicture(chosen(), new Map([[URL, CREDIT]]), undefined)).toEqual({ imageUrl: URL, credit: { imageCredit: CREDIT } });
    expect(creditedPicture(chosen(), new Map(), undefined).imageUrl).toBeNull();
  });

  it('keeps the credit the place holds for the same file where Commons did not answer', () => {
    const stored = { imageUrl: URL, credit: CREDIT, imageClaimed: false } as unknown as StoredCredit;
    expect(creditedPicture(chosen(), new Map(), stored).imageUrl).toBe(URL);
  });
});
