import { describe, expect, it } from 'vitest';
import { searchOrder } from './searchOrder';

const regionsOf = (names: string[]) => names.map(name => ({ name }));
/** Places as the server answers; the first bears the typed name where `isNamed`. */
const placesOf = (names: string[], isNamed: boolean) => names.map((name, at) => ({ name, also_called: null, bears_name: isNamed && at === 0 }));
/** What the reader sees, from the top down: each group with the regions it holds. */
function shown(query: string, regions: string[], places: string[], isNamed = true) {
  const order = searchOrder(query, regionsOf(regions), placesOf(places, isNamed));
  return order.groups.map(group => (group === 'places' ? places : order[group].map(region => region.name)));
}

describe('searchOrder', () => {
  it('puts a place that bears the typed name above regions only spelt like it', () => {
    expect(shown('Al-Hirah', ['Al Qahirah', 'Hirat'], ['Al-Hirah'])).toEqual([['Al-Hirah'], [], ['Al Qahirah', 'Hirat']]);
    expect(shown('Virunga National Park', ['Mosman Park'], ['Virunga National Park', 'Salonga National Park']))
      .toEqual([['Virunga National Park', 'Salonga National Park'], [], ['Mosman Park']]);
  });

  it('puts it above a region whose longer name contains the words too', () => {
    expect(shown('Toledo', ['Toledo Province'], ['Toledo'])).toEqual([['Toledo'], ['Toledo Province'], []]);
  });

  it('keeps the region first where both bear the name', () => {
    expect(shown('Luxembourg', ['Luxembourg', 'Luxemburg'], ['Luxembourg'])).toEqual([['Luxembourg'], ['Luxembourg'], ['Luxemburg']]);
    expect(searchOrder('Luxembourg', regionsOf(['Luxembourg']), placesOf(['Luxembourg'], true)).groups).toEqual(['regions', 'places', 'similar']);
  });

  it.each([
    ['cordoba', 'Córdoba'], ['LODZKIE', 'Łódzkie'], ['More og Romsdal', 'Møre og Romsdal'],
    ['al hirah', 'Al-Hirah'], ['Wadi ash Shati', "Wadi ash Shati'"], ['Weissenburg', 'Weißenburg'], ['киев', 'Киев'],
  ])('reads %s as a region\'s name %s', (typed, name) => {
    expect(shown(typed, [name, 'Else'], ['A place'])).toEqual([[name], ['A place'], ['Else']]);
    expect(searchOrder(typed, regionsOf([name]), placesOf([name], true)).groups[0]).toBe('regions');
  });

  it('takes the server\'s word for a place the title of whose article was typed, above a region that contains it', () => {
    // The shown name contains the word, so the answer names no second one.
    expect(shown('Palmyra', ['Palmyra District', 'Pará'], ['Site of Palmyra'])).toEqual([['Site of Palmyra'], ['Palmyra District'], ['Pará']]);
    expect(shown('Palmyra', ['Palmyra District', 'Pará'], ['Site of Palmyra'], false)).toEqual([['Palmyra District'], ['Site of Palmyra'], ['Pará']]);
  });

  it('keeps regions only spelt alike under a place found by another name', () => {
    const order = searchOrder('Sagrada', regionsOf(['Sahara']), [{ name: 'Basilica of the Holy Family', also_called: 'Sagrada Família', bears_name: false }]);
    expect(order.similar).toEqual([{ name: 'Sahara' }]);
  });

  it('with no name typed in full, puts regions that contain the words first and those spelt like them last', () => {
    expect(shown('nether', ['Netherlands', 'Hether'], ['Netherby Hall'], false)).toEqual([['Netherlands'], ['Netherby Hall'], ['Hether']]);
  });

  it('leaves regions first where no place contains the words either', () => {
    expect(shown('Barcelna', ['Barcelona'], ['La Rambla'], false)).toEqual([['Barcelona'], ['La Rambla']]);
    expect(shown('--', ['Bar'], ['La Rambla'], false)).toEqual([['Bar'], ['La Rambla']]);
  });
});
