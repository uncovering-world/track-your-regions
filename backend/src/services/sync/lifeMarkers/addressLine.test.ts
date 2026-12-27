import { describe, expect, it } from 'vitest';
import type { MarkerAddress } from './address.js';
import { addressLine } from './addressLine.js';

const at = (parts: Partial<MarkerAddress>): MarkerAddress => ({
  street: null, streetEn: null, houseNumber: null, houseName: null, houseNameEn: null, readFrom: 'way/1', ...parts,
});

describe('the address of a marker as one line (ADR-0312)', () => {
  it.each([
    ['street and number, in Austria', { street: 'Säulengasse', houseNumber: '3' }, 'AT', 'Säulengasse 3'],
    ['the number first, in the United Kingdom', { street: 'Mortimer Street', houseNumber: '93' }, 'GB', '93 Mortimer Street'],
    ['the number first, in France', { street: 'Rue Saint-Nicolas', houseNumber: '34 bis' }, 'FR', '34 bis Rue Saint-Nicolas'],
    ['the number first, in South Africa', { street: 'Vilakazi Street', houseNumber: '8115' }, 'ZA', '8115 Vilakazi Street'],
    ['the street first in Belgium, though in French', { street: 'Rue Keyenveld', houseNumber: '48' }, 'BE', 'Rue Keyenveld 48'],
    ['the street first where the country is not known', { street: 'Mortimer Street', houseNumber: '93' }, null, 'Mortimer Street 93'],
    ['the house before the street', { street: 'Herrengasse', houseNumber: '5', houseName: 'Palais Wilczek' }, 'AT', 'Palais Wilczek, Herrengasse 5'],
    ['the house before a number that comes first', { street: 'Marine Parade', houseNumber: '100', houseName: 'Royal Crescent Mansions' }, 'GB', 'Royal Crescent Mansions, 100 Marine Parade'],
    ['the house and the street, with no number', { street: 'Kohlmarkt', houseName: 'Großes Michaelerhaus' }, 'AT', 'Großes Michaelerhaus, Kohlmarkt'],
    ['the street alone', { street: 'Piccadilly' }, 'GB', 'Piccadilly'],
    ['two numbers the map lists', { street: 'Ninoofsesteenweg', houseNumber: '231;233' }, 'BE', 'Ninoofsesteenweg 231, 233'],
    ['a number the map leaves a comma after', { street: 'Place Gay-Lussac', houseNumber: '8 bis,' }, 'FR', '8 bis Place Gay-Lussac'],
  ])('writes %s', (_, parts, country, text) => {
    expect(addressLine(at(parts), country)).toEqual({ text, textEn: null });
  });

  it('makes no line of a house\'s name alone, which says no address', () => {
    expect(addressLine(at({ houseName: 'სტალინის სახლი', houseNameEn: 'Stalin\'s birthplace' }), 'GE')).toBeNull();
  });

  it.each([
    ['the street', { street: 'Villa des Arts', houseName: 'Villa des arts' }, 'FR', 'Villa des Arts'],
    ['the street and the number', { street: 'Hlavná', houseNumber: '12', houseName: 'Hlavna 12' }, 'SK', 'Hlavná 12'],
    ['the number', { street: 'Hlavná', houseNumber: '12', houseName: '12' }, 'SK', 'Hlavná 12'],
    ['a part of the number', { street: 'Волоколамское шоссе', houseNumber: '4 к7', houseName: 'корпус №7' }, 'RU', 'Волоколамское шоссе 4 к7'],
  ])('leaves out a house\'s name that only repeats %s', (_, parts, country, text) => {
    expect(addressLine(at(parts), country)?.text).toBe(text);
  });

  it.each([
    ['holds the street\'s', { street: 'Grünentorgasse', houseNumber: '11', houseName: 'Volksschule Grünentorgasse' }, 'Volksschule Grünentorgasse, Grünentorgasse 11'],
    ['ends with the house\'s whole number', { street: 'Old Street', houseNumber: '54', houseName: 'Studio 54' }, 'Studio 54, Old Street 54'],
    ['ends with one of the house\'s two numbers', { street: 'Old Street', houseNumber: '54;56', houseName: 'Studio 54' }, 'Studio 54, Old Street 54, 56'],
    ['has another number', { street: 'Old Street', houseNumber: '12', houseName: 'Studio 54' }, 'Studio 54, Old Street 12'],
  ])('keeps a house\'s name that %s', (_, parts, text) => {
    expect(addressLine(at(parts), 'AT')?.text).toBe(text);
  });

  it.each([
    ['the street\'s', { street: 'ელენე ახვლედიანის ქუჩა', streetEn: 'Elene Akhvlediani Street', houseNumber: '39' }, 'GE', 'Elene Akhvlediani Street 39'],
    ['the house\'s, and a street in Latin letters', { street: 'Karlova', houseName: 'Klementinum', houseNameEn: 'Clementinum' }, 'CZ', 'Clementinum, Karlova'],
    ['the street\'s, and a house\'s in Latin letters', { street: 'Karlovo náměstí', streetEn: 'Charles Square', houseNumber: '6', houseName: 'Bruderhof' }, 'CZ', 'Bruderhof, Charles Square 6'],
    ['the street\'s, without a house\'s nobody can read', { street: 'Кутузовский проспект', streetEn: 'Kutuzov Avenue', houseNumber: '26', houseName: 'Дом Брежнева' }, 'RU', 'Kutuzov Avenue 26'],
    ['the house\'s, without a street nobody can read', { street: 'მე-5 ქუჩა', houseName: 'ტიციან ტაბიძის სახლი', houseNameEn: 'Titsian Tabidze\'s House' }, 'GE', 'Titsian Tabidze\'s House'],
  ])('makes an English line of the English names it has: %s', (_, parts, country, textEn) => {
    expect(addressLine(at(parts), country)?.textEn).toBe(textEn);
  });

  it.each([
    ['no part has an English name', { street: 'Галерная улица', houseNumber: '53' }],
    ['it would lose the number', { street: 'Малая Морская улица', houseNumber: '24', houseName: 'Англетер', houseNameEn: 'Angleterre' }],
    ['it is the same text', { street: 'Sandymount Avenue', streetEn: 'Sandymount Avenue', houseNumber: '13' }],
    ['the one English name is of a house left out', { street: 'Улица', houseNumber: '4 к7', houseName: 'корпус 7', houseNameEn: 'Building 7' }],
  ])('makes none where %s', (_, parts) => {
    expect(addressLine(at(parts), 'RU')?.textEn).toBeNull();
  });

  it('gives nothing where the map gives no address', () => {
    expect(addressLine(at({ readFrom: null }), 'AT')).toBeNull();
  });
});
