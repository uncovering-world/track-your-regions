/**
 * One closed vocabulary of types per kind, and none for a museum.
 *
 * What is pinned (#814): a kind offers its own list, never cultural / natural /
 * mixed / art to every object whatever its kind; a museum offers none; and a
 * value says which vocabulary it is from, so a monument's type is never
 * explained with UNESCO's sentence.
 */

import { describe, it, expect } from 'vitest';
import { hasExtent, kindWithType, typeNoun, typeOptionsFor, typeVocabularyOf } from './experienceTypes';

const WORLD_HERITAGE = 1;
const ART_MUSEUMS = 2;
const PUBLIC_ART = 3;
const PLACES_OF_WORSHIP = 4;
const ARCHAEOLOGY = 5;
const MONUMENTS = 6;

describe('typeOptionsFor', () => {
  it('offers a World Heritage site, public art and a monument the types of their own kind', () => {
    expect(typeOptionsFor(WORLD_HERITAGE).map(o => o.value)).toEqual(['cultural', 'natural', 'mixed']);
    expect(typeOptionsFor(PUBLIC_ART).map(o => o.value)).toEqual([
      'sculpture', 'religious-statue', 'equestrian-statue', 'fountain', 'street-art', 'clock', 'installation', 'roadside-giant',
    ]);
    expect(typeOptionsFor(MONUMENTS).map(o => o.value)).toEqual(['memorial', 'arch', 'column', 'obelisk', 'monument']);
  });

  it('offers a place of worship its building types, then its holy mountains and holy sites', () => {
    expect(typeOptionsFor(PLACES_OF_WORSHIP).map(o => o.value)).toEqual(
      ['cathedral', 'church', 'chapel', 'baptistery', 'monastery', 'mosque', 'temple', 'shrine', 'synagogue',
        'sacred mountain', 'holy site'],
    );
  });

  it('offers an art museum nothing: it is a kind, not a type', () => {
    expect(typeOptionsFor(ART_MUSEUMS)).toEqual([]);
    expect(typeOptionsFor(null)).toEqual([]);
    expect(typeOptionsFor(99)).toEqual([]);
  });

  it('offers archaeology the dig and the museum that shows what came out of it', () => {
    // The one kind whose list holds both: a traveller planning Egypt wants
    // Saqqara and the Egyptian Museum on one list, so they are two types of one
    // kind rather than two kinds (ADR-0058) — which is not a contradiction of
    // the line above, since it is *archaeology* the museum is a type of.
    expect(typeOptionsFor(ARCHAEOLOGY).map(o => o.value)).toEqual(['site', 'museum']);
  });
});

describe('typeVocabularyOf', () => {
  it('explains a sculpture in public art\'s words, an obelisk in a monument\'s and a natural site in World Heritage\'s', () => {
    expect(typeVocabularyOf('sculpture')?.what).toMatch(/a fountain, a religious statue/);
    expect(typeNoun(PUBLIC_ART, 'installation', 2)).toBe('installations and works of land art');
    expect(typeNoun(PUBLIC_ART, 'religious-statue', 2)).toBe('religious statues');
    expect(typeVocabularyOf('obelisk')?.what).toMatch(/an arch, a column, an obelisk/);
    expect(typeVocabularyOf('natural')?.what).toMatch(/World Heritage/);
    expect(typeVocabularyOf('natural')?.what).not.toMatch(/monument/);
  });

  it('explains a skyscraper with a deck as one a visitor goes up, and counts the buildings, never their decks', () => {
    expect(typeVocabularyOf('observation-deck')?.what).toMatch(/observation deck open to visitors/);
    expect(typeVocabularyOf('observation-deck')).toBe(typeVocabularyOf('skyscraper'));
    expect(typeNoun(10, 'observation-deck', 1)).toBe('skyscraper with an observation deck');
    expect(typeNoun(10, 'observation-deck', 12)).toBe('skyscrapers with an observation deck');
    expect(kindWithType(10, 'Skyscrapers', 'observation-deck')).toBe('Skyscrapers · Skyscraper with an observation deck');
  });

  it("explains a residence as what happened there, and counts places of death by their places (ADR-0281)", () => {
    expect(typeVocabularyOf('residence')?.what).toMatch(/in a famous person’s life/);
    expect([1, 3].map(count => typeNoun(11, 'place-of-death', count))).toEqual(['place of death', 'places of death']);
    expect(typeNoun(11, 'place-of-study', 2)).toBe('places of study');
  });

  it('explains a mosque as a place of worship', () => {
    expect(typeVocabularyOf('mosque')?.what).toMatch(/place of worship/i);
  });

  it('explains a site and a museum in archaeology\'s words, the same words for both', () => {
    // Both values are one vocabulary's, so the review card says the same thing
    // about a dig and about the museum beside it — which is the claim ADR-0058
    // makes: one kind, told apart by a chip.
    expect(typeVocabularyOf('site')?.what).toMatch(/excavation/i);
    expect(typeVocabularyOf('museum')).toBe(typeVocabularyOf('site'));
    // And not the museums' or public art's: the vocabularies stay disjoint.
    expect(typeVocabularyOf('site')?.what).not.toMatch(/monument or sculpture/);
  });

  it('answers nothing for a value no kind declares', () => {
    // `art` was never a type: the literal every museum row carried is gone.
    expect(typeVocabularyOf('art')).toBeNull();
    expect(typeVocabularyOf(null)).toBeNull();
    expect(typeVocabularyOf(7)).toBeNull();
  });
});

describe('hasExtent', () => {
  it('is the dig alone: a site has an outline, the museum beside it has an address', () => {
    expect(hasExtent(ARCHAEOLOGY, 'site')).toBe(true);
    expect(hasExtent(ARCHAEOLOGY, 'museum')).toBe(false);
  });

  it('is false for every other kind, whatever it is typed', () => {
    // The map asks this *before* reading a place, so a yes here is a request
    // issued. A kind that never has an extent must never cost one.
    expect(hasExtent(ART_MUSEUMS, null)).toBe(false);
    expect(hasExtent(PUBLIC_ART, 'monument')).toBe(false);
    expect(hasExtent(PLACES_OF_WORSHIP, 'cathedral')).toBe(false);
    expect(hasExtent(WORLD_HERITAGE, 'cultural')).toBe(false);
    expect(hasExtent(null, 'site')).toBe(false);
    expect(hasExtent(undefined, undefined)).toBe(false);
  });
});

describe('kindWithType (#2217)', () => {
  it('names a membership\'s kind with its type, in the vocabulary\'s words', () => {
    expect(kindWithType(6, 'Monuments & memorials', 'arch')).toBe('Monuments & memorials · Arch');
    expect(kindWithType(7, 'Towers', 'minaret')).toBe('Towers · Minaret');
  });

  it('says a type is not set where the kind has types, and names a kind with none alone', () => {
    expect(kindWithType(6, 'Monuments & memorials', null)).toBe('Monuments & memorials · type not set');
    expect(kindWithType(2, 'Art Museums', null)).toBe('Art Museums');
  });
});
