import { describe, expect, it } from 'vitest';
import type { ListedPerson } from '../../famousPeople/people.js';
import { listedSubjects, markersOf, type MarkerRow } from './candidates.js';

const MARX: ListedPerson = { wikidata: 'Q9061', name: 'Karl Marx', list: 'world' };
const ENGELS: ListedPerson = { wikidata: 'Q34787', name: 'Friedrich Engels', list: 'world' };
const PEOPLE = new Map([MARX, ENGELS].map(person => [person.wikidata, person]));

const row = (over: Partial<MarkerRow>): MarkerRow => ({
  osm_type: 'N', osm_id: '1', kind: 'plaque', subjects: 'Q9061', inscription: null, wikimedia_commons: null, image: null, lon: 0, lat: 51, ...over,
});

describe('the markers that name a listed person (ADR-0277)', () => {
  it('parts the items a tag names, each once, and leaves out who is not listed', () => {
    expect(listedSubjects('Q9061; Q34787;Q9061;Q1', PEOPLE)).toEqual([MARX, ENGELS]);
    expect(listedSubjects('Karl Marx', PEOPLE)).toEqual([]);
  });

  it('knows a marker by its object, and leaves out one that names nobody listed', () => {
    const read = markersOf([row({ osm_type: 'W', osm_id: '163561448' }), row({ subjects: 'Q1' }), row({ osm_type: 'R', osm_id: '7' })], PEOPLE);
    expect(read.map(marker => marker.ref)).toEqual(['way/163561448', 'relation/7']);
  });

  it('reads an inscription of spaces as none', () => {
    expect(markersOf([row({ inscription: ' \n' }), row({ inscription: ' Hier wohnte ' })], PEOPLE).map(marker => marker.inscription))
      .toEqual([null, 'Hier wohnte']);
  });
});
