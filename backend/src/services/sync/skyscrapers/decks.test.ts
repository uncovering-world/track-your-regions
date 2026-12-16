/**
 * #3075: which skyscrapers are filed with an observation deck, asked on real
 * items with the statements of the dev subset and the objects the
 * OpenStreetMap layer mapped beside them on 2026-12-16.
 */

import { why } from '@tyr/shared/admission';
import { describe, expect, it, vi } from 'vitest';
import type { WikidataLandmark } from '../types.js';
import type { SparqlBinding } from '../wikidataUtils.js';
import type { DeckObject, ReadDeckLayer } from './deckLayer.js';
import { DECK_CLASS, fileDecks, mapsADeck, type ReadStoredTypes } from './decks.js';
import { skyscraperVerdict, type SkyscraperTrees } from './kind.js';

const EMPIRE_STATE = 'Q9188';
const SHARD = 'Q18536';
const ICC = 'Q317034';
const SKY100 = 'Q7537147';
const CHRYSLER = 'Q11274';
const KINGKEY_100 = 'Q1470046';
const MARINA_BAY_SANDS = 'Q548679';
const SKYPARK = 'Q136099151';

const object = (ref: string, metres: number, tags: Partial<Omit<DeckObject, 'ref' | 'metres'>>): DeckObject => ({
  ref, metres, tourism: null, viewpoint: null, access: null, name: null, ...tags,
});

// The objects the layer mapped within 60 m of each, as it held them on 2026-12-16.
const VIEW_FROM_THE_SHARD = object('node/3060887211', 5, { tourism: 'viewpoint', name: 'View from the Shard' });
const BESIDE_EMPIRE_STATE = object('node/13306330095', 35, { tourism: 'viewpoint' });
const SKY100_MAPPED = object('node/2106910301', 17, { tourism: 'viewpoint', viewpoint: 'yes', name: 'Sky100' });
const BESIDE_KINGKEY = object('node/1756948985', 22, { tourism: 'viewpoint' });

describe('mapsADeck', () => {
  it.each([
    ['the View from the Shard, a named viewpoint', VIEW_FROM_THE_SHARD],
    ['Lotte World Tower\'s own object, an attraction marked viewpoint=yes', object('node/12520558001', 0, { tourism: 'attraction', viewpoint: 'yes', name: 'Lotte World Tower' })],
    ['the Smith Tower Observatory, an attraction whose name names a deck', object('node/4802016942', 12, { tourism: 'attraction', name: 'Smith Tower Observatory' })],
    ['the Foshay Museum and Observation Deck, a museum', object('node/1781956452', 18, { tourism: 'museum', name: 'Foshay Museum and Observation Deck' })],
    ['Taipei 101\'s outdoor deck, an object named in Chinese and nothing else', object('way/615183621', 0, { name: '臺北101戶外觀景臺' })],
    ['a made-up deck open to its customers (access=customers), as a ticketed deck is', object('node/0', 10, { tourism: 'viewpoint', access: 'customers', name: 'Sky Deck' })],
    ['a made-up "Gastronomie" whose name names a deck, which names no observatory', object('node/0', 10, { name: 'Gastronomie Aussichtsplattform' })],
  ])('reads %s as a deck', (_name, mapped) => {
    expect(mapsADeck(mapped)).toBe(true);
  });

  it.each([
    ['the unnamed viewpoint beside the Empire State Building', BESIDE_EMPIRE_STATE],
    ['the unnamed viewpoint beside Kingkey 100, which has no known deck', BESIDE_KINGKEY],
    ['the Skyview Bar of the Burj Al Arab', object('way/1173799867', 39, { name: 'Skyview Bar' })],
    ['Top of the Hyatt, a bar', object('node/6654478985', 49, { name: 'Top of the Hyatt' })],
    ['the Panorama Sky Bar beside Centrum LIM, a bar a "panorama" names', object('node/8567986993', 46, { name: 'Panorama Sky Bar' })],
    ['the Panorama Webcam on the Unité d\'Habitation of Berlin', object('node/11076829587', 17, { name: 'Panorama Webcam Corbusierhaus' })],
    // Made-up objects, each one a named viewpoint but for the one thing it is read by.
    ['a Central Astronomical Observatory, whose name reads "observ" too', object('node/0', 30, { tourism: 'viewpoint', name: 'Central Astronomical Observatory' })],
    ['an astronomical observatory named 天文台', object('node/0', 30, { tourism: 'viewpoint', name: '天文台' })],
    ['a viewpoint closed to the public (access=private), as the layer maps Aussichtsturm node/1845394373', object('node/0', 10, { tourism: 'viewpoint', access: 'private', name: 'Aussichtsturm' })],
    ['a deck marked viewpoint=yes with no access (access=no)', object('node/0', 10, { viewpoint: 'yes', access: 'no', name: 'Observation Deck' })],
  ])('reads %s as no deck', (_name, mapped) => {
    expect(mapsADeck(mapped)).toBe(false);
  });
});

const landmark = (qid: string, label: string): WikidataLandmark => ({
  qid, label, description: null, lat: 40.75, lon: -73.98, imageUrl: null, itemPictures: [], sitelinks: 60, type: 'skyscraper',
  classes: ['Q11303'], artwork: false, articleUrl: null, website: null,
});

const entity = (id: string) => ({ value: `http://www.wikidata.org/entity/${id}` });

/** The live service: the deck tree, then the decks the subset states. */
const answering = (decks: Record<string, string>) => vi.fn(async (query: string): Promise<SparqlBinding[]> => (query.includes('wdt:P279*')
  ? [{ c: entity(DECK_CLASS) }]
  : Object.entries(decks).filter(([building]) => query.includes(`wd:${building}`)).map(([building, deck]) => ({ b: entity(building), d: entity(deck) }))));

/** The types the kind's records hold; a place with none is no record yet. */
const storedOf = (types: Record<string, string>) => vi.fn<ReadStoredTypes>(async (qids) => new Map(
  qids.filter((qid) => qid in types).map((qid) => [qid, types[qid]]),
));
const noRecords = () => storedOf({});

const layerOf = (mapped: Record<string, DeckObject[]>) => vi.fn<ReadDeckLayer>(async (places) => ({
  byItem: new Map(places.map((place) => [place.qid, mapped[place.qid] ?? []])),
}));

describe('fileDecks', () => {
  const sparql = answering({ [ICC]: SKY100, [MARINA_BAY_SANDS]: SKYPARK });
  const layer = layerOf({ [SHARD]: [VIEW_FROM_THE_SHARD], [EMPIRE_STATE]: [BESIDE_EMPIRE_STATE], [ICC]: [SKY100_MAPPED], [KINGKEY_100]: [BESIDE_KINGKEY] });
  const admitted = () => [
    landmark(EMPIRE_STATE, 'Empire State Building'), landmark(SHARD, 'The Shard'), landmark(ICC, 'International Commerce Centre'),
    landmark(CHRYSLER, 'Chrysler Building'), landmark(KINGKEY_100, 'Kingkey 100'),
  ];

  it('files the Empire State Building by the federation, the Shard by the map, the ICC by Wikidata too, and the Chrysler Building by none', async () => {
    const items = admitted();
    const { byItem } = await fileDecks(items, sparql, '[Skyscrapers]', noRecords(), layer);
    expect(items.map((item) => [item.qid, item.type])).toEqual([
      [EMPIRE_STATE, 'observation-deck'], [SHARD, 'observation-deck'], [ICC, 'observation-deck'],
      [CHRYSLER, 'skyscraper'], [KINGKEY_100, 'skyscraper'],
    ]);
    expect(byItem.get(EMPIRE_STATE)).toEqual([{ witness: 'great-towers', member: 'Empire State Building' }]);
    expect(byItem.get(SHARD)).toEqual([{ witness: 'openstreetmap', objects: [VIEW_FROM_THE_SHARD] }]);
    expect(byItem.get(ICC)).toEqual([
      { witness: 'great-towers', member: 'Sky100 Hong Kong' }, { witness: 'wikidata', decks: [SKY100] },
      { witness: 'openstreetmap', objects: [SKY100_MAPPED] },
    ]);
    expect(byItem.has(CHRYSLER)).toBe(false);
  });

  it('reads the ICC\'s deck from Wikidata, sky100 a part of it, where the map maps nothing', async () => {
    const items = [landmark(ICC, 'International Commerce Centre')];
    const { byItem } = await fileDecks(items, sparql, '[Skyscrapers]', noRecords(), layerOf({}));
    expect(items[0].type).toBe('observation-deck');
    expect(byItem.get(ICC)?.find((evidence) => evidence.witness === 'wikidata')).toEqual({ witness: 'wikidata', decks: [SKY100] });
  });

  describe('where the map is unread', () => {
    const unread: ReadDeckLayer = async () => ({ unread: 'The OpenStreetMap layer in place was cut without its viewpoints' });

    it('keeps the Shard, filed by the map before, with its deck, and files the rest by the list and Wikidata', async () => {
      const items = admitted();
      const stored = storedOf({ [SHARD]: 'observation-deck', [CHRYSLER]: 'skyscraper' });
      const witnesses = await fileDecks(items, sparql, '[Skyscrapers]', stored, unread);
      expect(witnesses.mapUnread).toMatch(/without its viewpoints/);
      expect(witnesses.byItem.has(SHARD)).toBe(false);
      expect(items.map((item) => [item.qid, item.type])).toEqual([
        [EMPIRE_STATE, 'observation-deck'], [SHARD, 'observation-deck'], [ICC, 'observation-deck'],
        [CHRYSLER, 'skyscraper'], [KINGKEY_100, 'skyscraper'],
      ]);
      // Only the places no other witness files are asked after their record.
      expect(stored.mock.calls).toEqual([[[SHARD, CHRYSLER, KINGKEY_100]]]);
    });

    it('files a new arrival no other witness names as a skyscraper', async () => {
      const items = [landmark(SHARD, 'The Shard')];
      await fileDecks(items, sparql, '[Skyscrapers]', noRecords(), unread);
      expect(items[0].type).toBe('skyscraper');
    });
  });

  it('reads no record where the map is read', async () => {
    const stored = noRecords();
    await fileDecks(admitted(), sparql, '[Skyscrapers]', stored, layer);
    expect(stored).not.toHaveBeenCalled();
  });

  it('admits nothing: Marina Bay Sands, a casino hotel with its SkyPark, stays refused and is never asked about', async () => {
    const CASINO = 'Q133215';
    const CASINO_HOTEL = 'Q6043159';
    const none = new Set<string>();
    const trees: SkyscraperTrees = {
      place: new Set(['Q11303', 'Q18142']), types: {},
      kills: { proposed: none, underConstruction: none },
      others: { observationTower: none, televisionTower: none, worship: none, casino: new Set([CASINO, CASINO_HOTEL]) },
      noClass: {}, shared: {}, named: {},
    };
    expect(skyscraperVerdict({ classes: ['Q27686', CASINO_HOTEL, 'Q18142'], onEarth: true, lat: 1.28, lon: 103.86 }, trees))
      .toEqual({ pass: false, why: why('not-this-kind', { class: CASINO, label: 'casino' }) });
    const items = admitted();
    const mapped = layerOf({ [MARINA_BAY_SANDS]: [object('node/1', 10, { tourism: 'viewpoint', name: 'SkyPark Observation Deck' })] });
    await fileDecks(items, sparql, '[Skyscrapers]', noRecords(), mapped);
    expect(items.map((item) => item.qid)).not.toContain(MARINA_BAY_SANDS);
    expect(mapped.mock.calls[0][0].map((place) => place.qid)).not.toContain(MARINA_BAY_SANDS);
  });

  it('asks nothing where no skyscraper was admitted', async () => {
    const quiet = answering({});
    const read = layerOf({});
    expect((await fileDecks([], quiet, '[Skyscrapers]', noRecords(), read)).byItem.size).toBe(0);
    expect(quiet).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });
});
