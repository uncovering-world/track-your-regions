/**
 * Public Art's questions answered from the local Wikidata subset (#1459):
 * the pool of a class or of ids with the facts each pool row carries, the
 * multi-valued facts about entities, and what their containers are. Each
 * answers what its live twin in `publicArt/queries.ts` answers, read from the
 * kept entities (ADR-0105) by the spellings in `values.ts`.
 *
 * A multi-valued fact the pool row carries one of — the website, the year —
 * is the first best statement's, where the live answer is whichever row came
 * first; the picture and the point are folded over every best statement by
 * the rule every reader keeps (`preferredPicture`, `preferredCoordinate`), as
 * the live parse folds them over its rows; the country is `countryOfPlace`'s,
 * from the best countries that stand today (`standingCountries`: a statement
 * with no end time, `P582`, of a state the claims table shows no dissolution
 * for, `P576`) and the parts (P518) the kept point's statements name, each
 * part's countries read from its own kept entity. A part or a state the
 * subset did not keep has no country, or no dissolution, here, where the live
 * query reads one.
 */

import { ROLE_QUALIFIER_PROPERTIES } from '@tyr/shared/makers';
import { pool } from '../../../db/index.js';
import type { ContainerFacts, EntityFacts, PoolCast, PoolEntity } from '../publicArt/queries.js';
import { castKey, namingPart } from '../publicArt/castNaming.js';
import type { SubjectFacts } from '../publicArt/subjects.js';
import { countryOfPlace, openCountries, standingCountries, type PlaceCountry } from '../publicArt/countryOfPlace.js';
import { parseWktPoint, preferredCoordinate, preferredPicture, withCoordinate } from '../wikidataUtils.js';
import { BEST, entitiesOf, termsOf, type Kept, type Terms } from './entities.js';
import {
  articleUrl, bestStatements, hasEnded, itemOf, itemsOf, outrankedStatements, picturesOf, standingStatements, textOf,
  wktOf,
} from './values.js';
import type { CompactStatement } from '../../dumps/wikidata/compactEntity.js';
import { isWorldHeritageCentreUrl } from '@tyr/shared/links';
import { creatorRoleOf, makersOfStatements, type MakerStatement } from '../places/makers.js';

/**
 * The casts of a work cast more than once: two or more points each qualified
 * with the place it applies to, named for that place and set in its country
 * (#880), each keyed by the statement stating it (`castKey`, ADR-0232
 * decision 4). Two points qualified with one place are the same cast written
 * twice, folded as any item's point is (`preferredCoordinate`, ADR-0085).
 * Every part a statement names, the point kept per part; then one cast per
 * point — two parts named on one point are one cast, called by the
 * lowest-numbered (`namingPart`) — and a work cast more than once is two or
 * more points, as the live reader reads the same rows (`castsOf` in
 * `publicArt/queries.ts`).
 */
function castsOf(
  points: readonly CompactStatement[], terms: Map<string, Terms>, around: Around, countries: readonly PlaceCountry[],
): PoolCast[] | undefined {
  const byPlace = new Map<string, string[]>();
  // The qualified statements stating each point: what its cast is keyed by.
  const statementsAt = new Map<string, string[]>();
  for (const statement of points) {
    const wkt = wktOf(statement.value);
    if (!wkt) continue;
    const places = partsOf(statement);
    for (const place of places) byPlace.set(place, withCoordinate(byPlace.get(place) ?? [], wkt));
    if (places.length) statementsAt.set(wkt, [...(statementsAt.get(wkt) ?? []), statement.id]);
  }
  const byPoint = new Map<string, string[]>();
  for (const [place, placeWkts] of byPlace) {
    const placeWkt = preferredCoordinate(placeWkts)!;
    byPoint.set(placeWkt, [...(byPoint.get(placeWkt) ?? []), place]);
  }
  if (byPoint.size < 2) return undefined;
  return [...byPoint].flatMap(([pointWkt, places]) => {
    const at = parseWktPoint(pointWkt);
    const key = castKey(statementsAt.get(pointWkt) ?? []);
    if (!at || !key) return [];
    // The parts' own countries, empty where they name none.
    const ofPlaces = new Set(places.flatMap(place => around.partCountries.get(place) ?? []));
    const castCountry = countryOfPlace(standingCountries(countries), ofPlaces);
    const part = namingPart(places);
    return [{
      key,
      lat: at.lat,
      lon: at.lon,
      placeQid: part,
      placeLabel: terms.get(part)?.label ?? null,
      countryLabel: castCountry ? terms.get(castCountry)?.label ?? null : null,
    }];
  });
}

/** The pool row's facts about one kept entity; null for one with no point where a point is required. */
function poolEntity(
  id: string, kept: Kept, terms: Map<string, Terms>, around: Around, placeless: boolean,
): PoolEntity | null {
  const { claims } = kept.entity;
  const points = bestStatements(claims.P625).filter(s => parseWktPoint(wktOf(s.value) ?? '') !== null);
  const wkt = preferredCoordinate(points.map(s => wktOf(s.value)));
  if (!wkt && !placeless) return null;
  const itemPictures = picturesOf(claims.P18);
  const picture = itemPictures.reduce<string | null>((kept, url) => preferredPicture(kept, url), null);
  const at = wkt ? parseWktPoint(wkt) : null;
  const parts = points.filter(s => wktOf(s.value) === wkt).flatMap(partsOf);
  const countries = bestStatements(claims.P17).flatMap((statement): PlaceCountry[] => {
    const country = itemOf(statement.value);
    return country ? [{ country, stands: !hasEnded(statement) && !around.dissolved.has(country) }] : [];
  });
  const partCountries = parts.length ? new Set(parts.flatMap(part => around.partCountries.get(part) ?? [])) : null;
  const country = countryOfPlace(standingCountries(countries), partCountries);
  const casts = castsOf(points, terms, around, countries);
  const open = openCountries(countries, partCountries);
  const enwiki = kept.entity.sitelinks.enwiki;
  return {
    qid: id,
    label: terms.get(id)?.label ?? id,
    description: terms.get(id)?.description ?? null,
    lat: at?.lat ?? null,
    lon: at?.lon ?? null,
    onEarth: !wkt?.startsWith('<'),
    imageUrl: picture,
    itemPictures,
    sitelinks: kept.sitelinks,
    countryLabel: country ? terms.get(country)?.label ?? null : null,
    ...(casts ? { casts } : {}),
    countryOptions: open && {
      candidates: open.keys.map(qid => ({ qid, label: terms.get(qid)?.label ?? qid })),
      noneStands: open.noneStands,
    },
    articleUrl: enwiki ? articleUrl(enwiki) : null,
    website: bestStatements(claims.P856).map(s => textOf(s.value)).find(url => url && !isWorldHeritageCentreUrl(url)) ?? null,
  };
}

/** The items a creator statement's role qualifiers name, as the live reader asks them (`ROLE_QUALIFIER_PROPERTIES`). */
function rolesOf(statement: CompactStatement): string[] {
  return ROLE_QUALIFIER_PROPERTIES.flatMap((property) => (statement.qualifiers?.[property] ?? []).map(itemOf))
    .filter((id): id is string => id !== null);
}

/** A maker statement's start time (`pq:P580`) as the dump spells it, where it states one. */
function startOf(statement: CompactStatement): string | undefined {
  const value = statement.qualifiers?.P580?.[0];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const { time } = value as { time?: unknown };
  return typeof time === 'string' ? time : undefined;
}

/** The items a coordinate statement says it applies to (`pq:P518`). */
function partsOf(statement: CompactStatement): string[] {
  return (statement.qualifiers?.P518 ?? []).map(itemOf).filter((id): id is string => id !== null);
}

/** What a place's country is read against: its parts' countries, and the states that are gone. */
interface Around {
  partCountries: Map<string, string[]>;
  /** States with a best dissolution date (`P576`), as `wdt:P576` reads them. */
  dissolved: Set<string>;
}

/**
 * The states among `ids` with a dissolution date, read from the claims table
 * rather than from the states' entities: a pool names the largest items in
 * Wikidata as countries, and only this one statement of each is needed. Best
 * rank, and a no-value statement is none, as `wdt:P576` reads them.
 */
async function dissolvedAmong(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const result = await pool.query<{ subject: string }>(
    `SELECT DISTINCT c.subject FROM wikidata_claims c
      WHERE c.property = 'P576' AND c.subject = ANY($1::text[]) AND c.rank >= 0 AND ${BEST('c')}
        AND c.value IS DISTINCT FROM '{"novalue": true}'::jsonb`,
    [ids],
  );
  return new Set(result.rows.map(row => row.subject));
}

async function poolOf(ids: string[], placeless: boolean): Promise<PoolEntity[]> {
  const kept = await entitiesOf(ids);
  const parts = [...new Set([...kept.values()].flatMap(({ entity }) => bestStatements(entity.claims.P625).flatMap(partsOf)))];
  const countries = [...new Set([...kept.values()].flatMap(({ entity }) => itemsOf(bestStatements(entity.claims.P17))))];
  const [partEntities, dissolved] = await Promise.all([entitiesOf(parts), dissolvedAmong(countries)]);
  const around: Around = {
    partCountries: new Map([...partEntities].map(([id, { entity }]) => [id, itemsOf(bestStatements(entity.claims.P17))])),
    dissolved,
  };
  // The parts' labels name an edition's casts, and their countries set them (#880).
  const terms = await termsOf([...kept.keys(), ...countries, ...parts, ...[...around.partCountries.values()].flat()]);
  return [...kept].map(([id, entity]) => poolEntity(id, entity, terms, around, placeless))
    .filter((e): e is PoolEntity => e !== null);
}

/**
 * The ids of the entities of any of `classes` (best-rank P31) with a point and
 * at least `minSitelinks` sitelinks of any site, as the live class and broad
 * pools collect them before the Wikipedia editions are counted.
 */
export async function subsetIdsOfClasses(classes: string[], minSitelinks: number): Promise<string[]> {
  if (!classes.length) return [];
  const result = await pool.query<{ subject: string }>(
    `SELECT DISTINCT c.subject FROM wikidata_claims c
       JOIN wikidata_entities e ON e.id = c.subject
      WHERE c.property = 'P31' AND c.value_item = ANY($1::text[]) AND c.rank >= 0 AND ${BEST('c')}
        AND e.sitelink_count >= $2
        AND EXISTS (SELECT 1 FROM wikidata_claims p
                     WHERE p.subject = c.subject AND p.property = 'P625' AND p.rank >= 0 AND p.value ? 'latitude' AND ${BEST('p')})`,
    [classes, minSitelinks],
  );
  return result.rows.map(row => row.subject);
}

/** The pool rows of the entities `subsetIdsOfClasses` names. */
export async function subsetPoolOfClasses(classes: string[], minSitelinks: number): Promise<PoolEntity[]> {
  return subsetPlacedPoolOfIds(await subsetIdsOfClasses(classes, minSitelinks));
}

/** The pool row of each entity asked for by id that has a point; one with none is not answered. */
export async function subsetPlacedPoolOfIds(ids: string[]): Promise<PoolEntity[]> {
  return poolOf(ids, false);
}

/**
 * The pool row of each entity asked for by id, with no class, floor or point
 * required. Only an entity the subset kept is answered: an admitted row that
 * lost its point and every place statement is outside the subset's scope and
 * goes to the sweep, where the live question would let the rule refuse it by
 * name.
 */
export async function subsetPoolOfIds(ids: string[]): Promise<PoolEntity[]> {
  return poolOf(ids, true);
}

/** The multi-valued facts about each entity, as `fetchEntityFacts` answers. */
export async function subsetEntityFacts(ids: string[]): Promise<Map<string, EntityFacts>> {
  const kept = await entitiesOf(ids);
  const named = [...kept.values()].flatMap(({ entity }) => [
    ...itemsOf(bestStatements(entity.claims.P170)), ...itemsOf(bestStatements(entity.claims.P84)),
  ]);
  const terms = await termsOf(named);
  const out = new Map<string, EntityFacts>();
  for (const id of ids) {
    const claims = kept.get(id)?.entity.claims ?? {};
    const read = (property: 'P170' | 'P84') => bestStatements(claims[property]).flatMap((statement): MakerStatement[] => {
      const item = itemOf(statement.value);
      const role = property === 'P84' ? 'architect' : creatorRoleOf(rolesOf(statement));
      return item ? [{ item, label: terms.get(item)?.label, role, start: startOf(statement) }] : [];
    });
    const makers = makersOfStatements([...read('P170'), ...read('P84')]);
    const religions = itemsOf(bestStatements(claims.P140));
    out.set(id, {
      classes: itemsOf(bestStatements(claims.P31)),
      outrankedClasses: itemsOf(outrankedStatements(claims.P31)),
      locations: itemsOf(standingStatements(claims.P276)),
      parents: itemsOf(standingStatements(claims.P361)),
      collections: itemsOf(standingStatements(claims.P195)),
      makers,
      commemorates: itemsOf(bestStatements(claims.P547)),
      depicts: itemsOf(bestStatements(claims.P180)),
      genres: itemsOf(bestStatements(claims.P136)),
      // Absent rather than empty, as the live reader leaves it (`fetchEntityFacts`).
      ...(religions.length ? { religions } : {}),
    });
  }
  return out;
}

/** The items each kept entity names under `property`, as `fetchItemStatements` answers: one that names none is absent. */
export async function subsetItemStatements(ids: string[], property: 'P170' | 'P112'): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  for (const [id, { entity }] of await entitiesOf(ids)) {
    const items = [...new Set(itemsOf(bestStatements(entity.claims[property])))];
    if (items.length) out.set(id, items);
  }
  return out;
}

/** What each kept depicted item is, as `fetchSubjectFacts` answers; an item the subset did not keep has no entry. */
export async function subsetSubjectFacts(ids: string[]): Promise<Map<string, SubjectFacts>> {
  const out = new Map<string, SubjectFacts>();
  for (const [id, { entity }] of await entitiesOf(ids)) {
    out.set(id, {
      classes: itemsOf(bestStatements(entity.claims.P31)),
      worshipped: bestStatements(entity.claims.P1049).length > 0,
    });
  }
  return out;
}

/** What each container is called, is, and stands in or is part of, as `fetchContainerFacts` answers. */
export async function subsetContainerFacts(ids: string[]): Promise<Map<string, ContainerFacts>> {
  const kept = await entitiesOf(ids);
  const terms = await termsOf(ids);
  const out = new Map<string, ContainerFacts>();
  for (const [id, { entity }] of kept) {
    const { claims } = entity;
    out.set(id, {
      label: terms.get(id)?.label ?? id,
      classes: itemsOf(bestStatements(claims.P31)),
      parents: [...itemsOf(standingStatements(claims.P276)), ...itemsOf(standingStatements(claims.P361))],
    });
  }
  return out;
}

