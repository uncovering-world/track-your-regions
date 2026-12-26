import { describe, expect, it } from 'vitest';
import type { IndexedFile } from './fileLine.js';
import { keeperOfFiles } from './keeping.js';

/** Why the copy keeps a picture of Wikimedia Commons (ADR-0332 decision 3). */

const HABERLAND = { ref: 'node/671785382', lat: 52.49, lon: 13.34 };
const reasonsOf = keeperOfFiles({ categories: ['Finca Vigía'], items: ['Q5449801'], points: [HABERLAND, { ref: 'place/1', lat: -16.8, lon: 179.9999 }] });
const file = (over: Partial<IndexedFile>): IndexedFile => ({
  title: 'IMG 1.jpg', categories: [], point: null, depicts: [], mime: 'image/jpeg', width: 1, height: 1, bytes: 1, licences: [], copyrightStatus: null, ...over,
});
const PARIS = { lat: 48.84, lon: 2.34 };
const titled = (title: string, ...categories: string[]) => reasonsOf(file({ title, categories, point: PARIS }));

describe('why a picture is kept', () => {
  it('is that a place\'s category holds it or it depicts the place, and both are said', () => {
    expect(reasonsOf(file({ categories: ['Havana', 'Finca Vigía'] }))).toEqual(['category']);
    expect(reasonsOf(file({ categories: ['Finca Vigía'], depicts: ['Q1', 'Q5449801'] }))).toEqual(['category', 'depicts']);
    // The category is the place's own and no other that names it.
    expect(reasonsOf(file({ categories: ['Views from Finca Vigía'] }))).toEqual([]);
  });

  it('is that it was taken within 60 m of a point, across the 180th meridian too', () => {
    // 0.0005 degrees of latitude are 56 m, and 0.0006 are 67.
    expect(reasonsOf(file({ point: { lat: 52.4905, lon: 13.34 } }))).toEqual(['near']);
    expect(reasonsOf(file({ point: { lat: 52.4906, lon: 13.34 } }))).toEqual([]);
    expect(reasonsOf(file({ point: { lat: -16.8, lon: -179.9998 } }))).toEqual(['near']);
  });

  it('is that it is a plaque with a point, by its title or a category, in one of several languages', () => {
    expect(titled('IMG 2.jpg', 'Here-lived plaques in Berlin')).toEqual(['plaque']);
    for (const title of ['Berliner Gedenktafel.jpg', 'Émléktábla.jpg', 'Pamětní deska.jpg', 'Мемориальная доска.jpg', 'Placa a Pau Casals.jpg', 'Plaque Rue Claude Bernard.jpg']) {
      expect(titled(title), title).toEqual(['plaque']);
    }
    expect(reasonsOf(file({ title: 'Plaque.jpg' }))).toEqual([]);
  });

  it('is none for a word that only looks like a plaque', () => {
    for (const title of ['Plaça de Sant Jaume.jpg', 'Placa de Catalunya.jpg'.replace('c', 'c\u0327'), 'Stargard.jpg', 'Caloplaca saxicola.jpg', 'Мемориальный музей.jpg', 'Havana.jpg']) {
      expect(titled(title), title).toEqual([]);
    }
  });
});
