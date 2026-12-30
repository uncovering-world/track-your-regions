import { describe, expect, it } from 'vitest';
import { outlineObjectOf } from './outlineObject.js';

describe('the object a curator names an outline by', () => {
  it.each([
    ['way/1155256213', 'way/1155256213'],
    [' Relation/0015540548 ', 'relation/15540548'],
    ['way 12', 'way/12'],
    ['https://www.openstreetmap.org/relation/15540548', 'relation/15540548'],
    ['https://www.openstreetmap.org/way/12#map=16/31.9/44.4', 'way/12'],
    ['http://openstreetmap.org/way/12/history', 'way/12'],
    ['Data:Ayutthaya.map', 'Data:Ayutthaya.map'],
    ['data:ayutthaya_old  town.MAP', 'Data:Ayutthaya old town.map'],
    ['https://commons.wikimedia.org/wiki/Data:Ayutthaya_old_town.map', 'Data:Ayutthaya old town.map'],
    ['https://commons.wikimedia.org/wiki/Data:%C3%89vora.map?uselang=pt', 'Data:Évora.map'],
  ])('reads %s as %s', (typed, ref) => {
    expect(outlineObjectOf(typed)).toMatchObject({ ref });
  });

  it.each([
    ['node/1', /single point/],
    ['https://www.openstreetmap.org/node/1', /single point/],
    ['way/0', /not an object/],
    ['Data:Ayutthaya.tab', /ends in \.map/],
    ['Data:.map', /ends in \.map/],
    ['Data:A|Data:B.map', /no file of that name/],
    ['Data:A\u0000.map', /no file of that name/],
    [`Data:${'é'.repeat(130)}.map`, /no file of that name/],
    ['https://commons.wikimedia.org/wiki/Data:%E0%A4%A.map', /names no outline/],
    // Hosts that only look like the two services.
    ['https://www.openstreetmap.org.example.com/way/12', /names no outline/],
    ['https://example.com/www.openstreetmap.org/way/12', /names no outline/],
    ['https://commons.wikimedia.org@example.com/wiki/Data:A.map', /names no outline/],
    ['file:///way/12', /names no outline/],
    ['way/12) UNION SELECT', /names no outline/],
    ['way/-1', /names no outline/],
    ['1155256213', /names no outline/],
    ['', /names no outline/],
  ])('refuses %j', (typed, why) => {
    expect(outlineObjectOf(typed)).toMatch(why);
  });
});
