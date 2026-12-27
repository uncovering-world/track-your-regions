import { describe, expect, it } from 'vitest';
import type { AddressSaid } from '../../../db/recordAddressWriter.js';
import type { LifeMarker } from '../lifeMarkers/candidates.js';
import { pairKey } from '../lifeMarkers/pairs.js';
import { addressAt, addressTally, livesMarked, markersAtHouses } from './houseAddresses.js';

const KAFKA = 'Q905';
const BROD = 'Q84211';
const house = (externalId: string, lon: number, people = [KAFKA]) => ({ externalId, lon, lat: 50, people });
const marker = (ref: string, lon: number, people = [KAFKA], inscription: string | null = 'Here he lived') =>
  ({ ref, lon, lat: 50, inscription, people: people.map(wikidata => ({ wikidata })) }) as unknown as LifeMarker;
const life = { reading: 'life', confidence: 0.99 } as const;
const readings = new Map([KAFKA, BROD].map(person => [pairKey(person, 'Here he lived'), life]));
const never = () => false;
const at = (houses: ReturnType<typeof house>[], markers: LifeMarker[], holds: (h: string, m: string) => boolean = never, apart = never as (h: string, m: string) => boolean) =>
  Object.fromEntries([...markersAtHouses(houses, livesMarked(markers, readings), holds, apart)]
    .map(([item, found]) => [item, [...found.markers.map(({ ref }) => ref), ...(found.unsure ? ['?'] : [])]]));
const said = (text: string): AddressSaid => ({ text, textEn: null, readFrom: 'way/1', readAt: '2026-12-21' });

describe('the marker at a house, whose address the map gives (#1193)', () => {
  it('is one of the house\'s own people within 150 m, at the nearest house alone', () => {
    // A thousandth of a degree there is about 72 m.
    expect(at([house('Q1', 14), house('Q2', 14.001)], [marker('node/1', 14.0009), marker('node/2', 14.01)])).toEqual({ Q1: [], Q2: ['node/1'] });
    expect(at([house('Q1', 14)], [marker('node/1', 14, [KAFKA, BROD])])).toEqual({ Q1: [] });
  });

  it('is first the one whose address the house holds, though another house is nearer', () => {
    const holds = (h: string, m: string) => h === 'Q1' && m === 'node/1';
    expect(at([house('Q1', 14), house('Q2', 14.001)], [marker('node/1', 14.0009), marker('node/2', 14)], holds)).toEqual({ Q1: ['node/1', 'node/2'], Q2: [] });
  });

  it('is not one a curator set apart, nor one whose words were read as no part of a life', () => {
    expect(at([house('Q1', 14)], [marker('node/1', 14)], never, () => true)).toEqual({ Q1: [] });
    const other = new Map([[pairKey(KAFKA, 'Here he lived'), { reading: 'other', confidence: 0.99 } as never]]);
    expect(markersAtHouses([house('Q1', 14)], livesMarked([marker('node/1', 14)], other), never, never).get('Q1')).toEqual({ markers: [], unsure: false });
  });

  it('is not known where the map gives it no words, unless the house holds its address', () => {
    const silent = marker('node/1', 14, [KAFKA], null);
    expect(at([house('Q1', 14)], [silent])).toEqual({ Q1: ['?'] });
    expect(at([house('Q1', 14)], [silent], () => true)).toEqual({ Q1: ['node/1'] });
  });
});

describe('what the markers at a house say of its address', () => {
  const markers = [{ ref: 'node/1', away: 0 }, { ref: 'node/2', away: 9 }];

  it('is the first they give, none where the map gives none, and nothing said where one was not looked at', () => {
    expect(addressAt({ markers, unsure: true }, new Map([['node/1', null], ['node/2', said('Celetná 3')]]))?.text).toBe('Celetná 3');
    expect(addressAt({ markers, unsure: false }, new Map([['node/1', null], ['node/2', null]]))).toBeNull();
    expect(addressAt({ markers, unsure: false }, new Map([['node/1', null]]))).toBeUndefined();
    expect(addressAt({ markers: [], unsure: true }, new Map())).toBeUndefined();
    expect(addressAt({ markers: [], unsure: false }, new Map())).toBeNull();
  });

  it('is counted by what it changes', () => {
    const now = new Map([['Q1', said('A 1')], ['Q2', said('B 2')], ['Q3', null], ['Q4', said('D 4')], ['Q5', null]]);
    const held = new Map([['Q2', said('B 1')], ['Q3', said('C 3')], ['Q4', said('D 4')]]);
    expect(addressTally(now, item => held.get(item))).toEqual({ gained: 1, changed: 1, lost: 1 });
  });
});
