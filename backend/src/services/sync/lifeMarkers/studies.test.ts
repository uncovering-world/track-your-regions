import { describe, expect, it } from 'vitest';
import type { LifeMarker } from './candidates.js';
import type { Choice, ChosenMarker } from './choice.js';
import { chooseWithoutStudies, studiedOnly } from './studies.js';

describe('a place where the person only studied (ADR-0294 decision 6)', () => {
  it('is one where everybody only studied', () => {
    expect(studiedOnly([{ acts: ['studied'] }])).toBe(true);
    expect(studiedOnly([{ acts: ['studied'] }, { acts: ['studied'] }])).toBe(true);
  });

  it('is none where anybody did more, or where somebody was born, lived, worked or died', () => {
    expect(studiedOnly([{ acts: ['studied', 'worked'] }])).toBe(false);
    expect(studiedOnly([{ acts: ['studied'] }, { acts: ['born'] }])).toBe(false);
  });

  it('is none where what anybody did there is not known, or nobody is named', () => {
    expect(studiedOnly([{}])).toBe(false);
    expect(studiedOnly([{ acts: [] }])).toBe(false);
    expect(studiedOnly([{ acts: ['studied'] }, {}])).toBe(false);
    expect(studiedOnly([])).toBe(false);
  });
});

describe('the choice without them', () => {
  const marker = (id: number) => ({ ref: `node/${id}` }) as LifeMarker;
  /** One place of all the markers left: the first. */
  const first = (left: readonly LifeMarker[]): Choice =>
    ({ left: new Map(), chosen: left.slice(0, 1).map(each => ({ marker: each }) as ChosenMarker), standing: [], waiting: 0, photosWaiting: 0, silent: 0 });
  const studies = (...refs: string[]) => async (chosen: readonly ChosenMarker[]) =>
    new Map(chosen.map(each => each.marker.ref).filter(ref => refs.includes(ref)).map(ref => [ref, ['Franz Kafka']]));

  it('chooses the house beside the school, and counts the schools it left out', async () => {
    const choice = await chooseWithoutStudies([marker(1), marker(2), marker(3)], first, studies('node/1', 'node/2'));
    expect(choice.chosen.map(each => each.marker.ref)).toEqual(['node/3']);
    expect([...choice.studied.keys()]).toEqual(['node/1', 'node/2']);
  });

  it('chooses nothing where nothing but schools is left', async () => {
    expect(await chooseWithoutStudies([marker(1)], first, studies('node/1'))).toMatchObject({ chosen: [], studied: new Map([['node/1', ['Franz Kafka']]]) });
  });
});
