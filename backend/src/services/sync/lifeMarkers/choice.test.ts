import { describe, expect, it } from 'vitest';
import type { ListedPerson } from '../../famousPeople/people.js';
import type { LifeMarker } from './candidates.js';
import { chooseMarkers, compareRefs, type Held } from './choice.js';
import { pairKey } from './pairs.js';
import type { PhotoWord } from './photoLives.js';
import type { PairReading } from './reading.js';

/**
 * Which markers become places. Kafka's fixture stands in Prague: about 71 m
 * to a thousandth of a degree of longitude at that latitude.
 */

const KAFKA: ListedPerson = { wikidata: 'Q905', name: 'Franz Kafka', list: 'world' };
const SUTTNER: ListedPerson = { wikidata: 'Q18456', name: 'Bertha von Suttner', list: 'local' };

const marker = (id: number, over: Partial<LifeMarker> = {}): LifeMarker => ({
  ref: `node/${id}`, lon: 14.42, lat: 50.087, inscription: `inscription ${id}`, people: [KAFKA],
  wikimediaCommons: null, image: null, ...over,
});

const LIFE: PairReading = { reading: 'life', confidence: 0.9 };

/** Every person of every marker read as given: one reading for all, or by person and marker. */
function readingsOf(markers: LifeMarker[], of: (marker: LifeMarker, person: ListedPerson) => PairReading | undefined = () => LIFE) {
  return new Map(markers.flatMap(each => each.people.flatMap((person) => {
    const reading = of(each, person);
    return reading ? [[pairKey(person.wikidata, each.inscription ?? ''), reading] as const] : [];
  })));
}

const refs = (choice: ReturnType<typeof chooseMarkers>) => choice.chosen.map(each => each.marker.ref);
const none = new Map<string, Held>();

describe('which markers become places (ADR-0277)', () => {
  it('takes a life read surely enough, and neither a visit, an honour nor an unsure life', () => {
    const at = (id: number) => marker(id, { lon: id });
    const markers = [at(1), at(2), at(3), at(4), at(5)];
    const readings: PairReading[] = [
      { reading: 'life', confidence: 0.6 }, { reading: 'life', confidence: 0.59 },
      { reading: 'passed', confidence: 1 }, { reading: 'honour', confidence: 1 }, LIFE,
    ];
    expect(refs(chooseMarkers(markers, readingsOf(markers, each => readings[markers.indexOf(each)]), none)).sort()).toEqual(['node/1', 'node/5']);
    const { left } = chooseMarkers(markers, readingsOf(markers, each => readings[markers.indexOf(each)]), none);
    expect([...left].map(([ref, { why }]) => [ref, why])).toEqual([['node/2', 'no-life'], ['node/3', 'no-life'], ['node/4', 'no-life']]);
  });

  it('leaves a marker without an inscription no photo speaks for, held or not, and counts it', () => {
    const silent = marker(1, { inscription: null });
    expect(chooseMarkers([silent], new Map(), new Map([['node/1', 'admitted']]), { photos: new Map([['node/1', null]]) }))
      .toEqual({ chosen: [], left: new Map([['node/1', { why: 'no-words' }]]), standing: [], waiting: 0, photosWaiting: 0, silent: 1 });
  });

  it('leaves a held marker it could not read standing, and a new one waiting', () => {
    const markers = [marker(1), marker(2, { lon: 15 })];
    const choice = chooseMarkers(markers, new Map(), new Map([['node/1', 'admitted']]));
    expect(choice.standing.map(each => each.ref)).toEqual(['node/1']);
    expect(choice).toMatchObject({ chosen: [], waiting: 1 });
  });

  it('knows nothing of a marker one of whose people is unread', () => {
    const both = marker(1, { people: [KAFKA, SUTTNER] });
    const readings = readingsOf([both], (_, person) => (person === KAFKA ? LIFE : undefined));
    expect(chooseMarkers([both], readings, none)).toMatchObject({ chosen: [], waiting: 1 });
    expect(chooseMarkers([both], readings, new Map([['node/1', 'admitted']])).standing).toEqual([both]);
  });

  it('keeps one of a person\'s markers within 150 m, and both beyond it', () => {
    const near = [marker(1), marker(2, { lon: 14.4215 })];
    expect(refs(chooseMarkers(near, readingsOf(near), none))).toEqual(['node/1']);
    const apart = [marker(1), marker(2, { lon: 14.4225 })];
    expect(refs(chooseMarkers(apart, readingsOf(apart), none))).toEqual(['node/1', 'node/2']);
  });

  it('keeps two people\'s markers side by side', () => {
    const markers = [marker(1), marker(2, { people: [SUTTNER] })];
    expect(refs(chooseMarkers(markers, readingsOf(markers), none))).toHaveLength(2);
  });

  it('keeps the one held, then a refused one, then one with a picture, then the surer, then the lower id', () => {
    const plain = marker(1);
    const sure = marker(2);
    const pictured = marker(3, { wikimediaCommons: 'File:Kafka.jpg' });
    const refused = marker(4);
    const held = marker(5);
    const readings = (markers: LifeMarker[]) => readingsOf(markers, each => (each === sure ? { reading: 'life', confidence: 1 } : LIFE));
    const holds = new Map<string, Held>([['node/5', 'admitted'], ['node/4', 'refused-by-curator']]);
    const first = (...markers: LifeMarker[]) => refs(chooseMarkers(markers, readings(markers), holds));
    expect(first(plain, sure, pictured, refused, held)).toEqual(['node/5']);
    expect(first(plain, sure, pictured, refused)).toEqual(['node/4']);
    expect(first(plain, sure, pictured)).toEqual(['node/3']);
    expect(first(plain, sure)).toEqual(['node/2']);
    expect(first(marker(10), marker(9))).toEqual(['node/9']);
  });

  it('puts no new marker beside a held one it could not read', () => {
    const [unread, fresh] = [marker(1), marker(2)];
    const readings = readingsOf([fresh]);
    const choice = chooseMarkers([unread, fresh], readings, new Map([['node/1', 'admitted']]));
    expect(choice.standing).toEqual([unread]);
    expect(choice.chosen).toEqual([]);
  });

  it('makes one place of a marker of several people, naming those whose life it marks', () => {
    const both = marker(1, { people: [KAFKA, SUTTNER] });
    const choice = chooseMarkers([both], readingsOf([both]), none);
    expect(choice.chosen).toHaveLength(1);
    expect(choice.chosen[0].lives.map(life => life.person)).toEqual([KAFKA, SUTTNER]);
    const one = chooseMarkers([both], readingsOf([both], (_, person) => (person === KAFKA ? LIFE : { reading: 'honour', confidence: 1 })), none);
    expect(one.chosen[0].lives.map(life => life.person)).toEqual([KAFKA]);
  });

  it('keeps a shared marker for the person it is the first of, beside another\'s own', () => {
    const own = marker(1);
    const shared = marker(2, { people: [KAFKA, SUTTNER] });
    expect(refs(chooseMarkers([own, shared], readingsOf([own, shared]), none))).toEqual(['node/1', 'node/2']);
  });

  it('takes no marker beside the person\'s house, and keeps one of somebody else besides (ADR-0293)', () => {
    const [plaque, shared] = [marker(1), marker(2, { people: [KAFKA, SUTTNER] })];
    const house = { placeId: 7, externalId: 'Q990001', lon: 14.4205, lat: 50.087, people: ['Q905'], admitted: true };
    const choice = chooseMarkers([plaque, shared], readingsOf([plaque, shared]), new Map([['node/1', 'admitted']]), { houses: [house] });
    expect(refs(choice)).toEqual(['node/2']);
    // And says which place it is beside, by its record (#3887).
    expect(choice.left.get('node/1')).toMatchObject({ why: 'beside', place: { ref: 'Q990001' } });
    expect(refs(chooseMarkers([plaque], readingsOf([plaque]), none, { houses: [{ ...house, lon: 14.43 }] }))).toEqual(['node/1']);
  });

  it('keeps a marker beside the person\'s house where a curator said the two are two places, and beside no other', () => {
    const one = marker(1);
    const house = { placeId: 7, externalId: 'Q990001', lon: 14.4205, lat: 50.087, people: ['Q905'], admitted: true };
    const chosen = (houses: Array<typeof house>) =>
      refs(chooseMarkers([one], readingsOf([one]), new Map([['node/1', 'admitted']]), { houses, apart: new Map([['node/1', [7]]]) }));
    expect(chosen([house])).toEqual(['node/1']);
    expect(chosen([house, { ...house, placeId: 8 }])).toEqual([]);
  });

  it('puts no new marker beside a house a curator refused, and keeps one already offered', () => {
    const refused = { placeId: 7, externalId: 'Q990001', lon: 14.42, lat: 50.087, people: ['Q905'], admitted: false };
    const one = marker(1);
    expect(refs(chooseMarkers([one], readingsOf([one]), none, { houses: [refused] }))).toEqual([]);
    expect(refs(chooseMarkers([one], readingsOf([one]), new Map([['node/1', 'admitted']]), { houses: [refused] }))).toEqual(['node/1']);
  });

  it('orders objects as numbers, nodes before ways before relations', () => {
    expect(['relation/1', 'way/2', 'node/10', 'node/9'].sort(compareRefs)).toEqual(['node/9', 'node/10', 'way/2', 'relation/1']);
  });
});

describe('markers a photo speaks for (ADR-0294)', () => {
  const silent = (id: number, over: Partial<LifeMarker> = {}) => marker(id, { inscription: null, ...over });
  const word = (over: Partial<PhotoWord> = {}): PhotoWord => ({ lives: [{ person: KAFKA, acts: ['lived'] }], file: 'Kafka.jpg', imageUrl: 'http://commons/Kafka.jpg', ...over });

  it('takes one with what the photo says of each person, and the photo where the map names no picture', () => {
    const { chosen } = chooseMarkers([silent(1)], new Map(), none, { photos: new Map([['node/1', word()]]) });
    expect(chosen).toEqual([{
      marker: silent(1), lives: [{ person: KAFKA, confidence: 1, filedAs: ['lived'] }], imageUrl: 'http://commons/Kafka.jpg', photo: 'Kafka.jpg',
    }]);
    const pictured = silent(1, { wikimediaCommons: 'File:Haus.jpg' });
    expect(chooseMarkers([pictured], new Map(), none, { photos: new Map([['node/1', word()]]) }).chosen[0].imageUrl).toContain('Haus.jpg');
  });

  it('leaves a held one whose photos were not read standing, and a new one out', () => {
    const choice = chooseMarkers([silent(1), silent(2)], new Map(), new Map([['node/1', 'admitted']]), { photos: new Map() });
    expect(choice).toMatchObject({ chosen: [], standing: [silent(1)], photosWaiting: 1, silent: 0, waiting: 0 });
  });

  it('makes one place of two within 150 m, the one with words of its own first', () => {
    const both = [silent(1), marker(2, { lon: 14.4205 })];
    expect(refs(chooseMarkers(both, readingsOf([both[1]]), none, { photos: new Map([['node/1', word()]]) }))).toEqual(['node/2']);
    // Kafka's two boards in Grunewaldstraße in Berlin, neither with words.
    const boards = [silent(1), silent(2, { lon: 14.4205 })];
    expect(refs(chooseMarkers(boards, new Map(), none, { photos: new Map([['node/1', word()], ['node/2', word()]]) }))).toEqual(['node/1']);
  });

  it('takes none beside the person\'s house, as with one of its own words (ADR-0293)', () => {
    const house = { placeId: 7, externalId: 'Q990001', lon: 14.4205, lat: 50.087, people: ['Q905'], admitted: true };
    expect(refs(chooseMarkers([silent(1)], new Map(), none, { photos: new Map([['node/1', word()]]), houses: [house] }))).toEqual([]);
  });

  it('keeps the place the source holds before one with words beside it', () => {
    const both = [silent(1), marker(2, { lon: 14.4205 })];
    expect(refs(chooseMarkers(both, readingsOf([both[1]]), new Map([['node/1', 'admitted']]), { photos: new Map([['node/1', word()]]) }))).toEqual(['node/1']);
  });
});
