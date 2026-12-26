import { describe, expect, it } from 'vitest';
import { FILE_SHAPE, fileOfLine } from './fileLine.js';

/** A line of the search index of Wikimedia Commons' files (ADR-0332), read as the copy keeps it. */

/** A real page of the run of 2026-12-20, without its text, its templates and the statements nothing reads. */
const MAASTRICHT = {
  page_id: 165489452, namespace: 6, title: 'Maastricht-Bouillonstraat 11 (2).jpg',
  category: ['Files with coordinates missing SDC location of creation (50° N, 5° E)', 'CC-Zero', 'Self-published work', 'Bouillonstraat 11, Maastricht'],
  coordinates: [{ coord: { lon: 5.6875277777778, lat: 50.846641666667 }, country: null, dim: 78, globe: 'earth', name: null, primary: true, region: null, type: 'camera' }],
  file_media_type: 'BITMAP', file_mime: 'image/jpeg', file_height: 4032, file_width: 3024, file_size: 4317042,
  statement_keywords: ['P180=Q17418578', 'P275=Q6938433', 'P6216=Q88088423', 'P1163=image/jpeg', 'P31=Q125191', 'P170'], statement_count: 18,
};
const read = (over: Record<string, unknown> = {}) => fileOfLine(JSON.stringify({ ...MAASTRICHT, ...over }));

describe('fileOfLine', () => {
  it('reads a picture as Commons files it', () => {
    expect(read()).toEqual({
      title: 'Maastricht-Bouillonstraat 11 (2).jpg', categories: MAASTRICHT.category, point: { lat: 50.846641666667, lon: 5.6875277777778 },
      depicts: ['Q17418578'], mime: 'image/jpeg', width: 3024, height: 4032, bytes: 4317042, licences: ['Q6938433'], copyrightStatus: 'Q88088423',
    });
  });

  it('takes a depicted item once, with its qualifiers or without, and no other value', () => {
    expect(read({ statement_keywords: ['P180=Q42', 'P180=Q42[P518=Q1]', 'P180=Q5[P518=Q1]', 'P1800=Q7', 'P180'] })?.depicts).toEqual(['Q42', 'Q5']);
    expect(read({ statement_keywords: undefined })).toMatchObject({ depicts: [], licences: [], copyrightStatus: null });
  });

  it('takes the page\'s own point before another, and none off the Earth', () => {
    const at = (lat: number, lon: number, over = {}) => ({ coord: { lat, lon }, globe: 'earth', primary: false, ...over });
    expect(read({ coordinates: [at(1, 2), at(3, 4, { primary: true })] })?.point).toEqual({ lat: 3, lon: 4 });
    expect(read({ coordinates: [at(1, 2)] })?.point).toEqual({ lat: 1, lon: 2 });
    for (const coordinates of [[], [at(0.67, 23.47, { globe: 'moon', primary: true })], [at(95, 2)]]) expect(read({ coordinates })?.point).toBeNull();
  });

  it('is nothing for the line before a page, a redirect, or a file that is no picture', () => {
    expect(fileOfLine('{"index":{"_id":"165489452"}}')).toBeNull();
    expect(read({ redirect_target: { title: 'Other.jpg' }, file_mime: undefined })).toBeNull();
    expect(read({ title: 'NC Lemon Gap 162845 1940 24000 geo.pdf', file_mime: 'application/pdf' })).toBeNull();
  });
});

describe('the shape the build leans on', () => {
  const holds = (over: Record<string, unknown> = {}) => FILE_SHAPE.rules.map(rule => rule.holds(JSON.stringify({ ...MAASTRICHT, ...over })));

  it('holds on a real page, and on one that states nothing', () => {
    expect(holds()).toEqual([true, true]);
    expect(holds({ statement_keywords: undefined, statement_count: undefined })).toEqual([true, true]);
  });

  it('fails where a field the build reads has moved', () => {
    expect(holds({ file_mime: undefined })).toEqual([false, true]);
    expect(holds({ file_size: '4317042' })).toEqual([false, true]);
    expect(holds({ category: undefined })).toEqual([true, false]);
    expect(holds({ statement_keywords: undefined })).toEqual([true, false]);
  });
});
