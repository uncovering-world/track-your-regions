/**
 * Famous people's places by the person (#3462), on real people and places of
 * Vienna and Saint Petersburg.
 */

import { describe, expect, it } from 'vitest';
import type { Experience } from '../api/experiences';
import { groupByPerson, peopleOfKind, peopleOfSeveralPlaces, type PlacesByPerson } from './personRows';

type Life = NonNullable<Experience['marked_lives']>[number];
const FAMOUS = 11;

const life = (qid: string, label: string, acts: Life['acts'], from?: number, until?: number, who?: string): Life =>
  ({ qid, label, acts, near: false, ...(from ? { from_year: from } : {}), ...(until ? { until_year: until } : {}), ...(who ? { who } : {}) });
const place = (id: number, name: string, lives: Life[] | undefined, over: Partial<Experience> = {}) =>
  ({ id, name, kind_id: FAMOUS, marked_lives: lives, ...over }) as Experience;

const COMPOSER = 'Austrian composer';
const schubert = (acts: Life['acts'], from?: number, until?: number) => life('Q7312', 'Franz Schubert', acts, from, until, COMPOSER);
const KETTENBRUECKENGASSE = place(1, 'Franz Schubert: died here', [schubert(['died'], undefined, 1828)]);
const SAEULENGASSE = place(2, 'Franz Schubert: lived here', [schubert(['lived'], 1801)]);
const GRUENENTORGASSE = place(3, 'Franz Schubert: worked here', [schubert(['worked'], 1818, 1825)]);
const LICHTENTAL = place(4, 'Lichtental Church', [schubert([])]);
// Franz Grillparzer and Joseph von Eichendorff lived in one house of Herrengasse, one after the other.
const grillparzer = life('Q154438', 'Franz Grillparzer', ['lived'], 1812, 1813, 'Austrian dramatist and poet');
const eichendorff = life('Q77204', 'Joseph Freiherr von Eichendorff', ['lived'], 1810, 1812);
const HERRENGASSE = place(5, 'Franz Grillparzer and Joseph Freiherr von Eichendorff: lived here', [grillparzer, eichendorff]);
const GRUENANGERGASSE = place(6, 'Franz Grillparzer: worked here', [life('Q154438', 'Franz Grillparzer', ['worked'], 1844, 1849)]);

const shape = ({ people }: PlacesByPerson) => people.map(({ name, places }) => [name, ...places.map(({ id }) => id)]);

describe('Famous people\'s places by the person', () => {
  it('names a person once, with their places by the first year there and those with no year last', () => {
    const { people, unnamed } = groupByPerson([KETTENBRUECKENGASSE, SAEULENGASSE, GRUENENTORGASSE, LICHTENTAL]);
    expect(people).toHaveLength(1);
    expect(people[0]).toMatchObject({ qid: 'Q7312', name: 'Franz Schubert', who: COMPOSER });
    expect(people[0].places.map(({ id }) => id)).toEqual([2, 3, 1, 4]);
    expect(unnamed).toEqual([]);
  });

  it('orders the places of one year, and those of none, by name', () => {
    const goedel = (id: number, act: Life['acts'][number], year?: number) => place(id, `Kurt Gödel: ${act} here`, [life('Q41390', 'Kurt Gödel', [act], year)]);
    expect(shape(groupByPerson([goedel(1, 'worked'), goedel(2, 'worked', 1928), goedel(3, 'lived'), goedel(4, 'lived', 1928)])))
      .toEqual([['Kurt Gödel', 4, 2, 3, 1]]);
  });

  it('gives a person of one place a group of their own, in the order of names', () => {
    const kustodiev = place(20, 'Boris Kustodiev: lived and worked here', [life('Q313275', 'Boris Kustodiev', ['lived', 'worked'], 1915, 1927)]);
    expect(shape(groupByPerson([SAEULENGASSE, kustodiev]))).toEqual([['Boris Kustodiev', 20], ['Franz Schubert', 2]]);
  });

  it('puts a place of two people under each, by the year each was there', () => {
    const { people } = groupByPerson([GRUENANGERGASSE, HERRENGASSE]);
    expect(shape({ people, unnamed: [] })).toEqual([['Franz Grillparzer', 5, 6], ['Joseph Freiherr von Eichendorff', 5]]);
    // A row of its own under each, which says under whom it stands.
    expect(people[0].places[0]).not.toBe(people[1].places[0]);
    expect(people.map(({ places }) => places[0].under_person)).toEqual(['Q154438', 'Q77204']);
    // Who somebody was may be said at one of their places only.
    expect(people.map(({ who }) => who)).toEqual(['Austrian dramatist and poet', null]);
  });

  it('keeps two people of one name apart by their item', () => {
    // The poet, who lived in Vienna until 1813, and the president of Austria.
    const poet = place(30, 'Theodor Körner: lived here', [life('Q62344', 'Theodor Körner', ['lived'], 1811, 1813, 'German poet')]);
    const president = place(31, 'Theodor Körner: lived here', [life('Q84204', 'Theodor Körner', ['lived'], undefined, undefined, 'Soldier, mayor of Vienna')]);
    expect(groupByPerson([poet, president]).people.map(({ qid, who, places }) => [qid, who, places.length]))
      .toEqual([['Q62344', 'German poet', 1], ['Q84204', 'Soldier, mayor of Vienna', 1]]);
  });

  it('holds only the people of the places it is given: a narrowed list has no head with nothing under it', () => {
    const all = [HERRENGASSE, GRUENANGERGASSE, SAEULENGASSE, GRUENENTORGASSE];
    expect(shape(groupByPerson(all.filter(({ id }) => id !== 5)))).toEqual([['Franz Grillparzer', 6], ['Franz Schubert', 2, 3]]);
  });

  it('leaves a place that names nobody by itself, in the order it came', () => {
    const [unread, none] = [place(40, 'Zentralfriedhof', undefined), place(41, 'Alte Schmiede', [])];
    const { people, unnamed } = groupByPerson([unread, SAEULENGASSE, none]);
    expect(people).toHaveLength(1);
    expect(unnamed).toEqual([unread, none]);
    expect(unnamed[0]).toBe(unread);
  });

  it('puts the best known first where the kind measures fame, as a list of places does', () => {
    const famed = (from: Experience, fame: number | null) =>
      ({ ...from, kinds: [{ kind_id: FAMOUS, kind_name: "Famous people's places", kind_priority: 14, type: null, fame }] }) as Experience;
    expect(shape(groupByPerson([famed(GRUENANGERGASSE, null), famed(SAEULENGASSE, 0.4), famed(KETTENBRUECKENGASSE, 0.9), famed(HERRENGASSE, 0.6)])))
      .toEqual([['Franz Schubert', 2, 1], ['Franz Grillparzer', 5, 6], ['Joseph Freiherr von Eichendorff', 5]]);
  });

  it('calls a person known worldwide by a place that names them alone', () => {
    const lenin = life('Q1394', 'Vladimir Lenin', ['lived'], 1893, 1894);
    const krupskaya = life('Q215637', 'Nadezhda Krupskaya', ['lived'], 1917);
    const shared = place(50, 'Vladimir Lenin and Nadezhda Krupskaya: lived here', [lenin, krupskaya], { person_known_worldwide: true });
    const alone = place(51, 'Vladimir Lenin: lived here', [lenin], { person_known_worldwide: true });
    const worldwide = (rows: Experience[]) => groupByPerson(rows).people.filter(person => person.worldwide).map(({ name }) => name);
    expect(worldwide([shared, alone])).toEqual(['Vladimir Lenin']);
    // The place says it of one of the two and not of which, so neither is called so.
    expect(worldwide([shared])).toEqual([]);
  });

  it('keeps every row the same object across rebuilds, since a drawn row is memoised on it', () => {
    const rows = () => groupByPerson([HERRENGASSE, SAEULENGASSE]).people.flatMap(({ places }) => places);
    const [first, again] = [rows(), rows()];
    expect(first).toHaveLength(3);
    first.forEach((row, index) => expect(again[index]).toBe(row));
  });

  it('is asked of Famous people\'s places alone', () => {
    expect(peopleOfKind([SAEULENGASSE])?.people).toHaveLength(1);
    expect(peopleOfKind([{ ...SAEULENGASSE, kind_id: 6 }])).toBeNull();
    expect(peopleOfKind([])).toBeNull();
  });
});

describe('whose places the map can show together', () => {
  const [mary, james] = [life('Q131412', 'Mary, Queen of Scots', ['lived']), life('Q79972', 'James VI and I', ['born'])];

  it('is everybody with more than one, a shared place being each of theirs', () => {
    const people = peopleOfSeveralPlaces([
      place(1, 'Edinburgh Castle', [james, mary]), place(2, 'Stirling Castle', [mary]), place(3, 'A museum', undefined),
    ]);
    expect([...people]).toEqual([['Q131412', { name: 'Mary, Queen of Scots', placeIds: new Set([1, 2]) }]]);
  });

  it('counts a place once, though two of its records are of the same person', () => {
    expect(peopleOfSeveralPlaces([place(1, 'Edinburgh Castle', [mary, mary])]).size).toBe(0);
  });
});
