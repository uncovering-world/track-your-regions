import { describe, expect, it } from 'vitest';
import type { ImageCredit, StoredCredit } from '../imageCredit.js';
import type { ListedPerson } from '../../famousPeople/people.js';
import type { ChosenMarker } from './choice.js';
import { pairKey } from './pairs.js';
import { creditedPicture, NO_PLACE_PHOTOS } from './placePhotos.js';
import { admittedFor, pictureFor, subjectsOf } from './service.js';

const LEIBNIZ: ListedPerson = { wikidata: 'Q9047', name: 'Gottfried Wilhelm Leibniz', list: 'world' };
const SUTTNER: ListedPerson = { wikidata: 'Q18456', name: 'Bertha von Suttner', list: 'local' };
const URL = 'http://commons.wikimedia.org/wiki/Special:FilePath/Leibniz.jpg';
const CREDIT = { author: 'A photographer' } as ImageCredit;

const chosen = (over: Partial<ChosenMarker> = {}): ChosenMarker => ({
  marker: { ref: 'node/1', lon: 11.58, lat: 50.92, inscription: 'Leibniz\n1663', people: [SUTTNER, LEIBNIZ], wikimediaCommons: null, image: null },
  lives: [{ person: SUTTNER, confidence: 0.7 }, { person: LEIBNIZ, confidence: 0.9 }], imageUrl: URL, ...over,
});

describe('what a run writes of a marker of a famous life (ADR-0277)', () => {
  it('is in for the people whose life it marks, on the world list where any of them is on it', () => {
    expect(admittedFor(chosen())).toEqual({ code: 'famous-life', evidence: { list: 'world', people: ['Q18456', 'Q9047'] } });
    expect(admittedFor(chosen({ lives: [{ person: SUTTNER, confidence: 0.7 }] })).evidence.list).toBe('local');
  });

  it('says of each person what the inscription says they did, near it or there, and nothing where that is unread', () => {
    const read = (acts: ('lived' | 'studied')[], near: boolean) =>
      new Map([[pairKey('Q9047', 'Leibniz\n1663'), { acts, near, fromYear: 1663, untilYear: null }]]);
    const [suttner, leibniz] = subjectsOf(chosen(), { acts: read(['studied'], true), who: new Map() });
    expect(leibniz).toEqual({ item: 'Q9047', label: 'Gottfried Wilhelm Leibniz', articleUrl: null, readFrom: 'map-tag', acts: ['studied'], near: true, fromYear: 1663 });
    expect(suttner).not.toHaveProperty('acts');
    // Near nothing: Karl Marx in Hamburg, whose inscription names no act of the five.
    expect(subjectsOf(chosen(), { acts: read([], true), who: new Map() })[1]).toMatchObject({ acts: [], near: false });
  });

  it('says what a photo of a marker without words is filed by, and that it was the photo (ADR-0294)', () => {
    const silent = chosen({
      marker: { ...chosen().marker, inscription: null }, lives: [{ person: LEIBNIZ, confidence: 1, filedAs: ['lived', 'died'] }], photo: 'Leibniz.jpg',
    });
    expect(subjectsOf(silent, { acts: new Map(), who: new Map() })).toEqual([{
      item: 'Q9047', label: 'Gottfried Wilhelm Leibniz', articleUrl: null, readFrom: 'photo', acts: ['lived', 'died'], near: false,
    }]);
  });

  it('shows the picture the marker names, then the photo that says what happened there, then one that names the person (#3463)', () => {
    const { marker } = chosen();
    const given = { file: 'Leibniz plaque.jpg', imageUrl: 'http://commons.wikimedia.org/wiki/Special:FilePath/Leibniz%20plaque.jpg' };
    const photos = { ...NO_PLACE_PHOTOS, byRef: new Map([[marker.ref, given]]) };
    const named = { ...marker, wikimediaCommons: 'File:Leibniz in Jena.jpg' };
    expect(pictureFor(chosen({ marker: named, photo: 'Leibniz.jpg' }), { photos })).toEqual({ imageUrl: URL, photo: null });
    expect(pictureFor(chosen({ photo: 'Leibniz.jpg' }), { photos })).toEqual({ imageUrl: URL, photo: 'Leibniz.jpg' });
    expect(pictureFor(chosen({ imageUrl: null }), { photos })).toEqual({ imageUrl: given.imageUrl, photo: given.file });
    expect(pictureFor(chosen({ imageUrl: null }), { photos: NO_PLACE_PHOTOS })).toEqual({ imageUrl: null, photo: null });
  });

  it('says who each person was and links their article, where the kept copies say (#3363)', () => {
    const articleUrl = 'https://en.wikipedia.org/wiki/Gottfried_Wilhelm_Leibniz';
    const who = new Map([['Q9047', { articleUrl, description: 'German mathematician (1646–1716)' }], ['Q18456', { articleUrl: null, description: null }]]);
    const [suttner, leibniz] = subjectsOf(chosen(), { acts: new Map(), who });
    expect(leibniz).toMatchObject({ articleUrl, description: 'German mathematician (1646–1716)' });
    expect(suttner).toEqual({ item: 'Q18456', label: 'Bertha von Suttner', articleUrl: null, readFrom: 'map-tag' });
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
