import { describe, expect, it } from 'vitest';
import type { CompactStatement } from '../../dumps/wikidata/compactEntity.js';
import { foldName } from './statedLine.js';
import { localName, namesToday, wikidataAddress, type AddressFacts, type StreetFacts } from './wikidataAddress.js';

const stated = (id: string, text: string, language: string, rank?: CompactStatement['rank']): CompactStatement =>
  ({ id, value: { text, language }, ...(rank ? { rank } : {}) });
const on = (id: string, street: string, number?: string, rank?: CompactStatement['rank']): CompactStatement =>
  ({ id, value: street, ...(number ? { qualifiers: { P670: [number] } } : {}), ...(rank ? { rank } : {}) });
const street = (labels: Record<string, string>, more: Partial<StreetFacts> = {}): StreetFacts => ({ labels, articles: {}, ownNames: [], ...more });
const facts = (more: Partial<AddressFacts>): AddressFacts => ({
  names: new Set(), towns: new Set(), postcodes: new Set(), stated: [], onStreet: [], streets: new Map(), spokenAs: new Set(), townNames: [], country: null, ...more,
});

describe('which of the stated addresses is the place\'s (#1193)', () => {
  it('never a deprecated one, and a preferred one before the others', () => {
    expect(wikidataAddress(facts({ stated: [stated('Q1$1', 'Marktgasse 4', 'de', 'deprecated')] }))).toMatchObject({ line: null, refused: ['deprecated'] });
    expect(wikidataAddress(facts({ stated: [stated('Q1$1', 'Hauptstraße 1', 'de'), stated('Q1$2', 'Kramgasse 49', 'de', 'preferred')] })).line)
      .toEqual({ text: 'Kramgasse 49', textEn: null });
  });

  it('then one in the language the town is named in there, then the lowest statement, and the next where one names no street', () => {
    const three = [stated('Q1$1', '16 Grand-Place', 'fr'), stated('Q1$2', '16 Big Market Street', 'en'), stated('Q1$3', 'Grote Markt 16', 'nl')];
    expect(wikidataAddress(facts({ stated: three, spokenAs: new Set(['nl']) })).line?.text).toBe('Grote Markt 16');
    expect(wikidataAddress(facts({ stated: three })).line?.text).toBe('16 Grand-Place');
    expect(wikidataAddress(facts({ stated: [stated('Q1$2', 'Kramgasse 49', 'de'), stated('Q1$1', 'Le Bourg', 'de')] })))
      .toMatchObject({ line: { text: 'Kramgasse 49' }, refused: ['no-street'] });
  });

  it('never one in letters the town does not write its own name in, save an English one', () => {
    const inBaghdati = (text: string, language: string, townNames = ['ბაღდათი']) => wikidataAddress(facts({ stated: [stated('Q1$1', text, language)], townNames }));
    expect(inBaghdati('ул. Багдатская, 51', 'ru')).toMatchObject({ line: null, refused: ['foreign-letters'] });
    expect(inBaghdati('ул. Багдатская, 51', 'ru', []).line?.text).toBe('ул. Багдатская, 51');
    expect(inBaghdati('51 Baghdati Street', 'en').line?.text).toBe('51 Baghdati Street');
  });

  it('knows the town by the names it goes by today, so an Italian address in Kyiv is none', () => {
    const lost = { ...stated('Q1899$2', 'Киев', 'ru'), qualifiers: { P582: [{}] } } as unknown as CompactStatement;
    const latin = stated('Q1899$3', 'Kyiv', 'uk');
    const names = (of: CompactStatement[]) => namesToday(of).map(({ value }) => (value as { text: string }).text);
    expect(names([lost, latin, stated('Q1899$1', 'Київ', 'uk', 'preferred')])).toEqual(['Київ']);
    expect(names([lost, latin, stated('Q1899$4', 'Кіёў', 'be', 'deprecated')])).toEqual(['Kyiv']);
    expect(wikidataAddress(facts({ stated: [stated('Q1$1', "Discesa di Sant'Andrea 13", 'it')], townNames: ['Київ'] })))
      .toMatchObject({ line: null, refused: ['foreign-letters'] });
  });

  it('says in English only what Wikidata says in English, of the same door', () => {
    const armenian = stated('Q1$1', 'Մաշտոցի պող. 39/12', 'hy');
    const english = (text: string) => wikidataAddress(facts({ stated: [armenian, stated('Q1$2', text, 'en')], spokenAs: new Set(['hy']), townNames: ['Երևան'] })).line;
    expect(english('Mesrop Mashtots Avenue 39/12, Yerevan')).toEqual({ text: 'Մաշտոցի պող. 39/12', textEn: 'Mesrop Mashtots Avenue 39/12' });
    expect(english('Mesrop Mashtots Avenue 40')?.textEn).toBeNull();
    const lettered = (local: string, text: string) => wikidataAddress(facts({ stated: [stated('Q1$1', local, 'de'), stated('Q1$2', text, 'en')], spokenAs: new Set(['de']) })).line?.textEn;
    expect(lettered('Berggasse 19a', '19 A Berggasse Street')).toBe('19 A Berggasse Street');
    expect(lettered('Berggasse 19a', '19b Berggasse Street')).toBeNull();
    const labelled = facts({ stated: [stated('Q1$1', 'ul. Koszykowa 35', 'pl')], onStreet: [on('Q1$2', 'Q9', '35')], streets: new Map([['Q9', street({ mul: 'Ulica Koszykowa', en: 'Koszykowa Street in Warsaw' })]]) });
    expect(wikidataAddress(labelled).line).toEqual({ text: 'ul. Koszykowa 35', textEn: 'Koszykowa Street 35' });
  });
});

describe('the street a place is on, with its number', () => {
  const berggasse = new Map([['Q9', street({ mul: 'Berggasse' })]]);

  it('is asked where no stated address makes a line, in the order of the country', () => {
    expect(wikidataAddress(facts({ stated: [stated('Q1$1', 'Wien', 'de')], onStreet: [on('Q1$2', 'Q9', '19')], streets: berggasse, country: 'AT' })))
      .toMatchObject({ line: { text: 'Berggasse 19', textEn: null }, from: 'P669' });
    expect(wikidataAddress(facts({ onStreet: [on('Q1$2', 'Q9', '19')], streets: new Map([['Q9', street({ mul: 'rue Cortot' })]]), country: 'FR' })).line?.text).toBe('19 rue Cortot');
  });

  it('is none without its number, by a deprecated statement, or where it is the place\'s name', () => {
    expect(wikidataAddress(facts({ onStreet: [on('Q1$2', 'Q9')], streets: berggasse })).refused).toEqual(['no-number']);
    expect(wikidataAddress(facts({ onStreet: [on('Q1$2', 'Q9', '19', 'deprecated')], streets: berggasse })).refused).toEqual(['deprecated']);
    expect(wikidataAddress(facts({ onStreet: [on('Q1$2', 'Q9', '19')], streets: berggasse, country: 'AT', names: new Set([foldName('Berggasse 19')]) })).refused).toEqual(['own-name']);
  });

  it('is called what it is called there, and by no translation', () => {
    expect(localName(street({ en: 'Nekrasov Street' }, { ownNames: [stated('Q9$1', 'улица Некрасова', 'ru')] }))).toBe('улица Некрасова');
    expect(localName(street({ fr: 'Rue Esseghem', nl: 'Esseghemstraat', en: 'Rue Esseghem - Esseghemstraat' }))).toBe('Rue Esseghem - Esseghemstraat');
    expect(localName(street({ en: 'Moyka embankment', fr: 'quai de la Moïka' }))).toBeNull();
    const translated = (labels: Record<string, string>, more: Partial<AddressFacts>) =>
      wikidataAddress(facts({ onStreet: [on('Q1$2', 'Q9', '3')], streets: new Map([['Q9', street(labels)]]), ...more })).refused;
    expect(translated({ en: 'Pamėnkalnio Street', nl: 'Pamėnkalnio Street' }, { spokenAs: new Set(['lt']) })).toEqual(['street-name-unsure']);
    expect(translated({ en: 'Doroga k Shalashu', de: 'Doroga k Shalashu' }, { spokenAs: new Set(['ru']), townNames: ['Сестрорецк'] })).toEqual(['street-name-unsure']);
  });
});
