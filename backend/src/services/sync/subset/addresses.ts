/**
 * The street addresses of places, as the local Wikidata subset holds them
 * (#1193): what each item states of its address, the streets it names, and the
 * towns it lies in, by which its line is told from them (`streetAddress/`).
 * The subset keeps an item whole, so nothing is asked of Wikidata.
 */

import { pool } from '../../../db/index.js';
import { countriesOfPoints } from '../../../db/countriesOfPoints.js';
import type { CompactEntity } from '../../dumps/wikidata/compactEntity.js';
import { foldName, plainName } from '../streetAddress/statedLine.js';
import { namesToday, wikidataAddress, type ReadAddress, type StreetFacts } from '../streetAddress/wikidataAddress.js';
import { chunk } from '../wikidataQueries.js';
import { entitiesOf } from './entities.js';
import { NOT_WIKIPEDIA } from './kit.js';

const ITEMS_AN_ASK = 500;
/** How far up the places a place lies in are read: its quarter, its town, its district or region. */
const PLACES_UP = 3;

/** An item and the point it stands at. */
export interface PlacedItem {
  item: string;
  lon: number;
  lat: number;
}

const OWN_NAMES = ['P1705', 'P1448'];

const articlesOf = ({ sitelinks }: CompactEntity): Record<string, string> =>
  Object.fromEntries(Object.entries(sitelinks ?? {}).filter(([site]) => site.endsWith('wiki') && !NOT_WIKIPEDIA.includes(site)));

const ownNamesOf = ({ claims }: CompactEntity) => OWN_NAMES.flatMap(property => claims?.[property] ?? []);

const textOf = (value: unknown): { text: string; language: string } | null =>
  (typeof value === 'object' && value !== null && 'text' in value && 'language' in value ? value as { text: string; language: string } : null);

/** Every name an item has, folded; one with a bracket or after a comma ("Tulln, Austria") by its first words too. */
function namesOf(entity: CompactEntity): Set<string> {
  const names = [...Object.values(entity.labels ?? {}), ...Object.values(articlesOf(entity)), ...ownNamesOf(entity).flatMap(({ value }) => textOf(value)?.text ?? [])];
  return new Set(names.flatMap(name => [name, plainName(name)]).map(foldName).filter(name => name !== ''));
}

/** What the place itself is called: its names, and an address given for a name only where it is the one shown, "42 Hoża Street". */
function placeNames(entity: CompactEntity): Set<string> {
  const { en, mul, ...others } = entity.labels ?? {};
  const shown = foldName(en ?? mul ?? Object.values(others)[0] ?? '');
  return new Set([...namesOf(entity)].filter(name => !/\d/.test(name) || shown.startsWith(name)));
}

/** A building called by its address, folded, in which a museum lies: "Berggasse 19". It is no town that the address would name again. */
const NAMED_BY_ITS_DOOR = /\p{L}{3} \d{1,4}\p{L}?$/u;

/**
 * The classes of streets and squares: a place states the one it is on as where
 * it is, too. Those the places of the kinds with an address are in, by the
 * subset of 2026-12-21.
 */
const STREETS: ReadonlySet<unknown> = new Set([
  'Q79007', // street
  'Q34442', // road
  'Q83620', // thoroughfare
  'Q7543083', // avenue
  'Q54114', // boulevard
  'Q1251403', // alley
  'Q787113', // promenade
  'Q88372', // esplanade
  'Q174782', // square
  'Q13033698', // market square
  'Q131542697', // Cathedral Square
  'Q2026833', // garden square
]);

const isStreet = ({ claims }: CompactEntity): boolean => (claims?.P31 ?? []).some(({ value }) => STREETS.has(value));

/** The places each item lies in, nearest first. */
async function placesAbove(items: readonly string[]): Promise<Map<string, string[]>> {
  const { rows } = await pool.query<{ item: string; above: string[] }>(
    `WITH RECURSIVE up(item, id, depth) AS (
       SELECT id, id, 0 FROM unnest($1::text[]) AS asked(id)
       UNION
       SELECT up.item, c.value_item, up.depth + 1
         FROM up JOIN wikidata_claims c ON c.subject = up.id AND c.property = ANY('{P131,P276}'::text[]) AND c.rank >= 0
        WHERE up.depth < $2 AND c.value_item IS NOT NULL
     ), nearest AS (
       SELECT item, id, min(depth) AS depth FROM up WHERE depth > 0 GROUP BY item, id
     )
     SELECT item, array_agg(id ORDER BY depth, id) AS above FROM nearest GROUP BY item`,
    [items, PLACES_UP],
  );
  return new Map(rows.map(({ item, above }) => [item, above]));
}

const partition = <T>(all: readonly T[], first: (one: T) => boolean): [T[], T[]] => [all.filter(first), all.filter(one => !first(one))];

const streetsNamed = ({ claims }: CompactEntity): string[] =>
  (claims?.P669 ?? []).flatMap(({ value }) => (typeof value === 'string' ? [value] : []));

async function addressesOfBatch(placed: readonly PlacedItem[], countries: ReadonlyMap<string, string | null>, streetAlone: ReadonlySet<string>, held: ReadonlyMap<string, string>): Promise<Array<[string, ReadAddress]>> {
  const items = await entitiesOf(placed.map(({ item }) => item));
  const stating = [...items].filter(([, { entity }]) => entity.claims?.P6375 || entity.claims?.P669);
  const above = await placesAbove(stating.map(([item]) => item));
  const others = await entitiesOf([...new Set([...[...above.values()].flat(), ...stating.flatMap(([, { entity }]) => streetsNamed(entity))])]);
  const named = new Map([...others].map(([id, { entity }]) => [id, namesOf(entity)]));
  return [...items].map(([item, { entity }]) => {
    const onStreets = streetsNamed(entity);
    const [streetsAbove, lies] = partition((above.get(item) ?? []).filter(id => !onStreets.includes(id)), id => others.has(id) && isStreet(others.get(id)!.entity));
    const streets = new Map([...onStreets, ...streetsAbove].flatMap((id): Array<[string, StreetFacts]> => {
      const street = others.get(id)?.entity;
      return street ? [[id, { labels: street.labels ?? {}, articles: articlesOf(street), ownNames: ownNamesOf(street) }]] : [];
    }));
    // The nearest of them that says what it is called there: the town, before its region.
    const ownTown = lies.map(id => others.get(id)?.entity).map(place => OWN_NAMES.flatMap(property => namesToday(place?.claims?.[property] ?? [])).flatMap(({ value }) => textOf(value) ?? []))
      .find(names => names.length > 0) ?? [];
    return [item, wikidataAddress({
      names: placeNames(entity),
      towns: new Set(lies.flatMap(id => [...named.get(id) ?? []]).filter(name => !NAMED_BY_ITS_DOOR.test(name))),
      streetNames: new Set([...onStreets, ...streetsAbove].flatMap(id => [...named.get(id) ?? []])),
      postcodes: new Set((entity.claims?.P281 ?? []).flatMap(({ value }) => (typeof value === 'string' ? [value] : []))),
      stated: entity.claims?.P6375 ?? [],
      onStreet: entity.claims?.P669 ?? [],
      streets,
      spokenAs: new Set(ownTown.map(({ language }) => language.split('-')[0])),
      townNames: ownTown.map(({ text }) => text),
      country: countries.get(item) ?? null,
      streetAlone: streetAlone.has(item),
    }, held.get(item))];
  });
}

/**
 * What Wikidata says of the address of each of `placed`; an empty line where it
 * states none, and no entry for an item the subset does not hold. Of those in
 * `streetAlone` a street with no number is an answer too. `held` is the line
 * each item gave before, which stands among equally good ones.
 */
export async function subsetAddresses(placed: readonly PlacedItem[], streetAlone: ReadonlySet<string>, held: ReadonlyMap<string, string> = new Map()): Promise<Map<string, ReadAddress>> {
  const codes = await countriesOfPoints(placed);
  const countries = new Map(placed.map(({ item }, n) => [item, codes[n]]));
  const read = new Map<string, ReadAddress>();
  for (const batch of chunk([...placed], ITEMS_AN_ASK)) {
    for (const [item, address] of await addressesOfBatch(batch, countries, streetAlone, held)) read.set(item, address);
  }
  return read;
}
