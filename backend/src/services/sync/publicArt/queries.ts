/**
 * Every Wikidata query the public-art import sends, and the parsing of what
 * comes back. Three questions, each a cached kind (ADR-0030): a pool of
 * entities by class, the facts about each of them, and what their containers
 * are.
 *
 * The pool is asked the way the museum pool is (`museum/queries.ts` carries
 * the measurements): the four broad roots sitelinks-first in fame bands, the
 * narrow classes of the closure in batches, taken whole. The five OPTIONALs
 * the old landmark queries carried are gone from the pool — a monument with
 * seven makers arrived seven times and spent a cap that counted rows (#720) —
 * and the multi-valued facts are one UNION question per batch of entities
 * instead, grouped by entity.
 */

import {
  applyPreferred, extractQid, foldPreferred, isQid, parseWktPoint, preferredCoordinate, statementIdOf, withCoordinate, LABEL_LANGS,
  type PreferredValues, type SparqlBinding,
} from '../wikidataUtils.js';
import { ROLE_QUALIFIER_PROPERTIES, type Maker } from '@tyr/shared/makers';
import {
  ENTITY_PREFIX,
  HINT_PREFIX,
  bandFilter,
  bandLabel,
  chunk,
  doorOf,
  failIfTruncated,
  inWikipediaEditions,
  type Door,
  values,
  type Band,
  type QueryRunner,
  type SparqlFn,
  standing,
} from '../wikidataQueries.js';
import { readsSubset } from '../subset/reader.js';
import {
  subsetContainerFacts, subsetEntityFacts, subsetIdsOfClasses, subsetPlacedPoolOfIds, subsetPoolOfClasses, subsetPoolOfIds,
} from '../subset/publicArt.js';
import { subsetCastGroupIds } from '../subset/castGroups.js';
import {
  countryOfPlace, openCountries, standingCountries, type CountryOptions, type PlaceCountry,
} from './countryOfPlace.js';
import { settleCountriesByPoint } from './countryByPoint.js';
import { castKey, namingPart } from './castNaming.js';
import { castPattern } from './castGroups.js';
import { creatorRoleOf, makersOfStatements, type MakerStatement } from '../places/makers.js';

/**
 * The floor of the shared pool, in Wikipedia editions, that every kind of the
 * place pass is asked at. The kinds that admit by the world bars of ADR-0175
 * ask their own classes again much lower (`fetchAdmissionPool`); Archaeology
 * reads its own entrances under it.
 */
export const POOL_MIN_SITELINKS = 15;

/** No pool query has ever returned this many rows; one that does stops the run. */
export const POOL_LIMIT = 3000;
/** Wikidata's "group of casts" (Q28890616): an edition kept as one item over cast items (#880, ADR-0145). */
export const CAST_GROUP = 'Q28890616';

/**
 * Fame bands for the four broad roots, cut finer at the bottom where more
 * entities live per sitelink. Measured with the admitting classes on
 * 2026-09-04: 600 entities carry coordinates at 15 sitelinks or more, 447 at
 * 18, 300 at 22 — small, but the *scan* a band costs is over every instance of
 * the class, and `monument` alone has tens of thousands.
 */
export const POOL_BANDS: Band[] = [
  { min: 100, max: null },
  { min: 50, max: 100 },
  { min: 30, max: 50 },
  { min: 22, max: 30 },
  { min: 18, max: 22 },
  { min: POOL_MIN_SITELINKS, max: 18 },
];

/** One cast of an edition: where it stands, what that place is called, and its country (#880). */
export interface PoolCast {
  /** The id of the coordinate statement the cast is read from (`castKey`, ADR-0232 decision 4). */
  key: string;
  lat: number;
  lon: number;
  /** The place the coordinate applies to (`pq:P518`), and its label. */
  placeQid: string | null;
  placeLabel: string | null;
  countryLabel: string | null;
  /**
   * Where a cast item of a group of casts stands (its `P276` that holds), which
   * the rule judges the cast by (#2036). Absent for a cast read off an item's
   * own qualified coordinates, which has no item of its own to place.
   */
  placements?: string[];
  /**
   * What such a cast item is (its `P31`), which decides whether it stands
   * outdoors by what it is when it is on a venue's grounds (#2036).
   */
  classes?: string[];
}

/** Everything single-valued about a candidate, from the pool row that named it. */
export interface PoolEntity {
  qid: string;
  label: string;
  description: string | null;
  /**
   * The casts of an edition, where the item carries two or more best-rank
   * coordinates each qualified by the place it applies to (`pq:P518`) —
   * *Maman* in Bilbao, Ottawa, London and Minato (#880). Absent for an item
   * with one point, or with several that no part tells apart (the same place
   * written twice, which the fold settles). `lat`/`lon` stay the kept point.
   */
  casts?: PoolCast[];
  /**
   * Null only for an admitted row asked for by id whose coordinate Wikidata
   * has removed: the pool questions require one, and the by-id question does
   * not, so that such a row reaches the rule and is refused by name.
   */
  lat: number | null;
  lon: number | null;
  /**
   * Whether the coordinate is on this planet. Wikidata writes a point on
   * another globe with the globe's IRI in front of it, and Fallen Astronaut's
   * is on the Moon.
   */
  onEarth: boolean;
  imageUrl: string | null;
  /** Every picture the item carries at its best rank, `imageUrl` among them (#1778). */
  itemPictures: readonly string[];
  sitelinks: number;
  countryLabel: string | null;
  /** What the place's statements left open, for its point to settle (`settleCountriesByPoint`, #1564). */
  countryOptions?: CountryOptions | null;
  articleUrl: string | null;
  website: string | null;
}

/** What the pool asks about each entity besides why it was collected. */
const POOL_DETAILS = `
      OPTIONAL { ?e wdt:P18 ?img }
      OPTIONAL { ?e p:P17 ?countryStatement . ?countryStatement a wikibase:BestRank ; ps:P17 ?country .
                 OPTIONAL { ?countryStatement pq:P582 ?countryEnded }
                 OPTIONAL { ?country wdt:P576 ?countryDissolved } }
      OPTIONAL { ?e p:P625 ?coordStatement . ?coordStatement a wikibase:BestRank ; ps:P625 ?coord ; pq:P518 ?part .
                 OPTIONAL { ?part wdt:P17 ?partCountry } }
      # An official website that is not the World Heritage Centre's page (#1851).
      OPTIONAL { ?e wdt:P856 ?site FILTER(!REGEX(STR(?site), "^https?://whc\\\\.unesco\\\\.org([/:?#]|$)", "i")) }
      OPTIONAL { ?article schema:about ?e ; schema:isPartOf <https://en.wikipedia.org/> }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "${LABEL_LANGS}" }`;

const POOL_COLUMNS = '?e ?eLabel ?eDescription ?coord ?sl ?img ?country ?countryLabel ?countryEnded ?countryDissolved ?coordStatement ?part ?partLabel ?partCountryLabel ?article ?site';

function bandedPoolQuery(rootQid: string, band: Band, limit: number): string {
  return `${HINT_PREFIX}
    SELECT ${POOL_COLUMNS} WHERE {
      hint:Query hint:optimizer "None" .
      ?e wikibase:sitelinks ?sl .
      hint:Prior hint:rangeSafe true .
      ${bandFilter(band)}
      ?e wdt:P31 wd:${rootQid} .
      ?e wdt:P625 ?coord .${POOL_DETAILS}
    }
    LIMIT ${limit}`;
}

function classPoolQuery(classQids: string[], limit: number, floor: number): string {
  return `
    SELECT ${POOL_COLUMNS} WHERE {
      VALUES ?cls { ${values(classQids)} }
      ?e wdt:P31 ?cls ; wdt:P625 ?coord ; wikibase:sitelinks ?sl .
      FILTER(?sl >= ${floor})${POOL_DETAILS}
    }
    LIMIT ${limit}`;
}

/** Every country an entity's rows name, and per point the countries of the parts it applies to. */
interface CountryReading {
  countries: PlaceCountry[];
  parts: Map<string, Set<string>>;
  /**
   * Per part a point applies to, the point kept for it and the part's label:
   * what a cast is called and where it stands (#880). Two points qualified with
   * one part are the same cast written twice, folded as any item's point is
   * (`preferredCoordinate`, ADR-0085).
   */
  places: Map<string, { wkt: string; coordinates: string[]; label: string | null }>;
  /** Per point, the qualified coordinate statements that state it: what its cast is keyed by (`castKey`). */
  statements: Map<string, Set<string>>;
}

/** One more row of an entity folded into what its rows say about its country. */
function readCountry(reading: CountryReading | undefined, row: SparqlBinding, wkt: string | null): CountryReading {
  const next: CountryReading = reading ?? { countries: [], parts: new Map(), places: new Map(), statements: new Map() };
  if (row.countryLabel?.value) {
    next.countries.push({
      country: row.countryLabel.value, qid: extractQid(row.country?.value ?? ''), stands: !row.countryEnded && !row.countryDissolved,
    });
  }
  if (wkt && row.part?.value) {
    const named = next.parts.get(wkt) ?? new Set<string>();
    if (row.partCountryLabel?.value) named.add(row.partCountryLabel.value);
    next.parts.set(wkt, named);
    if (row.coordStatement?.value) {
      next.statements.set(wkt, (next.statements.get(wkt) ?? new Set()).add(statementIdOf(row.coordStatement.value)));
    }
    const part = extractQid(row.part.value);
    const place = next.places.get(part);
    const coordinates = withCoordinate(place?.coordinates ?? [], wkt);
    next.places.set(part, {
      wkt: preferredCoordinate(coordinates) ?? wkt,
      coordinates,
      label: place?.label ?? row.partLabel?.value ?? null,
    });
  }
  return next;
}

/**
 * The casts of an edition, read off the points its rows qualify with a part:
 * two or more distinct points, each named for the place it applies to and set
 * in that place's country (#880). One qualified point is a place given
 * precisely, not an edition, and answers nothing here.
 */
function castsOf(reading: CountryReading | undefined): PoolCast[] | undefined {
  if (!reading || reading.places.size < 2) return undefined;
  // One cast per point: two parts named on one point — a city and the park in
  // it — are one cast, called by the lowest-numbered (`namingPart`), an order
  // the data carries rather than the rows; the edition is two or more points.
  const byPoint = new Map<string, Map<string, string | null>>();
  for (const [part, place] of reading.places) {
    const named = byPoint.get(place.wkt) ?? new Map<string, string | null>();
    named.set(part, place.label);
    byPoint.set(place.wkt, named);
  }
  const casts: PoolCast[] = [];
  for (const [wkt, named] of byPoint) {
    const at = parseWktPoint(wkt);
    const key = castKey([...(reading.statements.get(wkt) ?? [])]);
    if (!at || !key) continue;
    const part = namingPart([...named.keys()]);
    casts.push({
      key,
      lat: at.lat,
      lon: at.lon,
      placeQid: isQid(part) ? part : null,
      placeLabel: named.get(part) ?? null,
      // The parts' own countries, empty where they name none: a cast in a place
      // the data puts in no country is in none, not in the work's first.
      countryLabel: countryOfPlace(standingCountries(reading.countries), reading.parts.get(wkt) ?? new Set()),
    });
  }
  return casts.length >= 2 ? casts : undefined;
}

/** The country of an entity drawn at `point`: of the countries that stand today, `countryOfPlace`'s. */
function countryAt(reading: CountryReading | undefined, point: string | null): string | null {
  return countryOfPlace(standingCountries(reading?.countries ?? []), (point && reading?.parts.get(point)) || null);
}

/** What the statements leave for the point to settle, each candidate with its item. */
function countryOptionsAt(reading: CountryReading | undefined, point: string | null): CountryOptions | null {
  const open = openCountries(reading?.countries ?? [], (point && reading?.parts.get(point)) || null);
  if (!open) return null;
  const qidOf = new Map((reading?.countries ?? []).map(c => [c.country, c.qid && isQid(c.qid) ? c.qid : null]));
  return { candidates: open.keys.map(label => ({ label, qid: qidOf.get(label) ?? null })), noneStands: open.noneStands };
}

/**
 * The entities one answer names, one entry each.
 *
 * The OPTIONALs cross-multiply when an entity carries two images, two
 * coordinates or two countries. The picture and the coordinate are folded over
 * every row by the one rule every Wikidata reader keeps (`preferredPicture`,
 * `preferredCoordinate`, #1246), so a place two sources read is one picture and
 * one point whichever query asked. The country is `countryOfPlace`'s, from
 * the countries the rows name that stand today (a best `P17` statement with
 * no `?countryEnded`, of a state with no `?countryDissolved`, folded by
 * `standingCountries`) and the parts the kept point applies to, so a work in
 * several places is named in the country of the cast it is drawn at and a
 * camp in the state it is in now.
 * The rest is the first row's, since any row answers it. A row whose
 * coordinate does not parse is dropped where the query asked for `P625` — that is a malformed literal, not
 * a missing fact — and kept placeless where it did not (`placeless`), so an
 * admitted row Wikidata still answers for but no longer places is refused by
 * name rather than left to the sweep.
 */
function parsePool(rows: SparqlBinding[], options: { placeless?: boolean } = {}): PoolEntity[] {
  const out = new Map<string, PoolEntity>();
  const kept = new Map<string, PreferredValues>();
  const countries = new Map<string, CountryReading>();
  for (const row of rows) {
    const qid = extractQid(row.e?.value ?? '');
    if (!isQid(qid)) continue;
    const wkt = row.coord?.value ?? '';
    const coord = parseWktPoint(wkt);
    if (!coord && !options.placeless) continue;
    kept.set(qid, foldPreferred(kept.get(qid), row.img?.value || null, coord ? wkt : null));
    countries.set(qid, readCountry(countries.get(qid), row, coord ? wkt : null));
    if (out.has(qid)) continue;
    out.set(qid, {
      qid,
      label: row.eLabel?.value || qid,
      description: row.eDescription?.value || null,
      // The picture and the point are the item's kept ones, and the country
      // the one the point agrees with, all written below.
      lat: null,
      lon: null,
      onEarth: true,
      imageUrl: null,
      itemPictures: [],
      sitelinks: parseInt(row.sl?.value || '0', 10),
      countryLabel: null,
      articleUrl: row.article?.value || null,
      website: row.site?.value || null,
    });
  }
  applyPreferred(out, kept);
  for (const [qid, entity] of out) settleCountry(entity, countries.get(qid), kept.get(qid)?.wkt ?? null);
  return [...out.values()];
}

/** What the rows said about where an entity is, written onto it once the point is kept. */
function settleCountry(entity: PoolEntity, reading: CountryReading | undefined, point: string | null): void {
  entity.countryLabel = countryAt(reading, point);
  entity.countryOptions = countryOptionsAt(reading, point);
  const casts = castsOf(reading);
  if (casts) entity.casts = casts;
}

/**
 * Entities of one broad class, band by band, merged into one pool.
 *
 * The runner rather than the bare door, because a band is a unit of work a
 * person can be told about and can interrupt. A band that fails after its
 * retries fails the run: the pool decides which rows the source admits
 * (ADR-0024), so a quietly short pool would refuse real monuments and report
 * success. What the bands buy is that each question is small enough to
 * answer, and that a retry starts from the cached bands rather than nothing.
 */
export async function fetchBroadPool(
  run: QueryRunner,
  root: { qid: string; label: string },
  limit = POOL_LIMIT,
): Promise<PoolEntity[]> {
  if (readsSubset(run.sparql)) {
    run.phase(`Reading ${root.label}s from the local Wikidata subset...`);
    await run.step();
    const pooled = await subsetPoolOfClasses([root.qid], POOL_MIN_SITELINKS);
    run.phase(`Counting the Wikipedia editions of ${pooled.length} ${root.label}s...`);
    return settleCountriesByPoint(await inWikipediaEditions(run.sparql, pooled, { floor: POOL_MIN_SITELINKS, before: run.step }));
  }
  const entities = new Map<string, PoolEntity>();
  for (let i = 0; i < POOL_BANDS.length; i++) {
    const band = POOL_BANDS[i];
    run.phase(`Fetching ${root.label}s, ${bandLabel(band)} (band ${i + 1}/${POOL_BANDS.length})...`);
    await run.step();
    const rows = await run.sparql(
      bandedPoolQuery(root.qid, band, limit),
      { kind: 'pool', label: `pool: ${root.label}, ${bandLabel(band)}` },
    );
    failIfTruncated(rows, limit, `pool: ${root.label} (${bandLabel(band)})`);
    for (const entity of parsePool(rows)) entities.set(entity.qid, entity);
  }
  run.phase(`Counting the Wikipedia editions of ${entities.size} ${root.label}s...`);
  return settleCountriesByPoint(await inWikipediaEditions(run.sparql, [...entities.values()], { floor: POOL_MIN_SITELINKS, before: run.step }));
}

/**
 * The groups of casts at the pool floor with no point of their own and at
 * least one cast with one — *The Thinker*'s shape — which enter the pool
 * through their casts (#880, ADR-0145 decision 2b). Placeless until
 * `attachCasts` gives them their first cast's point. A group with its own
 * point is named by the class question like any item.
 */
export async function fetchCastGroupPool(run: QueryRunner): Promise<PoolEntity[]> {
  if (readsSubset(run.sparql)) {
    run.phase('Reading the groups of casts that enter through their casts from the local Wikidata subset...');
    await run.step();
    const pooled = await subsetPoolOfIds(await subsetCastGroupIds(CAST_GROUP, POOL_MIN_SITELINKS));
    return settleCountriesByPoint(await inWikipediaEditions(run.sparql, pooled, { floor: POOL_MIN_SITELINKS, before: run.step }));
  }
  run.phase('Fetching the groups of casts that enter through their casts...');
  await run.step();
  const rows = await run.sparql(`
    SELECT ${POOL_COLUMNS} WHERE {
      ?e wdt:P31 wd:${CAST_GROUP} ; wikibase:sitelinks ?sl .
      FILTER(?sl >= ${POOL_MIN_SITELINKS})
      FILTER NOT EXISTS { ?e wdt:P625 ?own }
      ${castPattern('?e')}
      ?cast wdt:P625 ?castCoord .${POOL_DETAILS}
    }
    LIMIT ${POOL_LIMIT}`, { kind: 'pool', label: 'pool: groups of casts with no point of their own' });
  failIfTruncated(rows, POOL_LIMIT, 'pool: groups of casts');
  return settleCountriesByPoint(await inWikipediaEditions(run.sparql, parsePool(rows, { placeless: true }), { floor: POOL_MIN_SITELINKS, before: run.step }));
}

/**
 * The same facts the pool carries, for entities asked for by id: the rows the
 * source admits that no class question named this run, so the rule can
 * refuse them with a reason of their own — "14 Wikipedia editions: below the line",
 * "no public-art class", "no coordinates of its own" — rather than leave
 * them to the sweep. No sitelink floor, no class and no coordinate required,
 * since the whole point is that one of them no longer holds.
 *
 * The ids come from the catalogue rather than from code, so they are checked
 * for shape before they are spliced into the query, as the constants are.
 *
 * `about` names whose ids these are, for the one line a person reads in the
 * panel. The admitted rows are what the question was written for and stay its
 * default; the Archaeology kind asks it about the museums English Wikipedia's
 * categories named, and an admin watching that phase should not be told it is
 * looking after admitted rows.
 */
export async function fetchEntitiesByIds(
  door: Door,
  qids: string[],
  about = 'admitted rows the pool did not name',
): Promise<PoolEntity[]> {
  const asked = qids.filter(isQid);
  if (!asked.length) return [];
  const { sparql, step } = doorOf(door);
  if (readsSubset(sparql)) return settleCountriesByPoint(await inWikipediaEditions(sparql, await subsetPoolOfIds(asked), { before: step }));
  const rows = await sparql(`
    SELECT ${POOL_COLUMNS} WHERE {
      VALUES ?e { ${values(asked)} }
      ?e wikibase:sitelinks ?sl .
      OPTIONAL { ?e wdt:P625 ?coord }${POOL_DETAILS}
    }`, { kind: 'pool', label: `${about}: ${asked.length}` });
  // No floor: these rows are asked about because the line may refuse them.
  return settleCountriesByPoint(await inWikipediaEditions(sparql, parsePool(rows, { placeless: true }), { before: step }));
}

/** Entities of a batch of narrow classes, taken whole, at the pool floor or at a lower `floor`. */
export async function fetchClassPool(
  door: Door,
  classQids: string[],
  limit = POOL_LIMIT,
  floor = POOL_MIN_SITELINKS,
): Promise<PoolEntity[]> {
  if (!classQids.length) return [];
  const { sparql, step } = doorOf(door);
  if (readsSubset(sparql)) {
    return settleCountriesByPoint(await inWikipediaEditions(sparql, await subsetPoolOfClasses(classQids, floor), { floor, before: step }));
  }
  const at = floor === POOL_MIN_SITELINKS ? '' : `, ${floor} editions or more`;
  const rows = await sparql(
    classPoolQuery(classQids, limit, floor),
    { kind: 'pool', label: `pool: ${classQids.length} narrow classes${at}` },
  );
  failIfTruncated(rows, limit, `pool: ${classQids.length} narrow classes${at}`);
  return settleCountriesByPoint(await inWikipediaEditions(sparql, parsePool(rows), { floor, before: step }));
}

/** How many entities of an admission pool are read at once: the subset reads each one's whole statement set. */
const ADMISSION_BATCH = 2_000;

/**
 * A kind's admission pool (ADR-0175): the entities of `classQids` with a point
 * and at least `minSitelinks` sitelinks of any site, whatever their Wikipedia
 * editions, but the ones `skip` already holds. The local subset's alone: the
 * live service is never asked a question this wide.
 */
export async function fetchAdmissionPool(
  run: QueryRunner, classQids: string[], minSitelinks: number, skip: ReadonlyMap<string, unknown>,
): Promise<PoolEntity[]> {
  if (!readsSubset(run.sparql)) throw new Error('An admission pool is read from the local subset alone');
  const ids = (await subsetIdsOfClasses(classQids, minSitelinks)).filter((qid) => !skip.has(qid));
  const out: PoolEntity[] = [];
  const batches = chunk(ids, ADMISSION_BATCH);
  for (let i = 0; i < batches.length; i++) {
    run.phase(`Reading the admission pool (batch ${i + 1}/${batches.length})...`);
    await run.step();
    out.push(...await settleCountriesByPoint(await inWikipediaEditions(run.sparql, await subsetPlacedPoolOfIds(batches[i]), { before: run.step })));
  }
  return out;
}

// =============================================================================
// Facts
// =============================================================================

/**
 * The multi-valued facts about an entity, fetched by UNION so they do not
 * cross-multiply.
 *
 * Whose collection holds it (`P195`) is among them, but ownership is not a
 * place, and the rule reads it only when nothing says where the work stands
 * (`publicArtTest.ts`). HAM Helsinki Art Museum owns the city's outdoor
 * sculpture, the Sibelius Monument included, and the first dry run refused
 * it as a work inside the museum: where a work stands is `P276` — a room of
 * the Louvre, walked up to the Louvre — and a park outweighs any owner. The
 * Shigir Idol carries no location at all, and its collection is the one
 * signal there is (#804).
 */
export interface EntityFacts {
  /** Every `P31`. */
  classes: string[];
  /**
   * The `P31`s a preferred class outranks, which `classes` does not hold:
   * read only to tell a column that is also a statue (`NOT_SCULPTURE_BY_ITSELF`).
   */
  outrankedClasses: string[];
  /** `P276`, a statement carrying an end time dropped: where it stands today. */
  locations: string[];
  /** `P361`, a statement carrying an end time dropped: what it is part of today. */
  parents: string[];
  /** `P195`, a statement carrying an end time dropped: whose collection it is in today. */
  collections: string[];
  /**
   * Who made it and in what role: its creators (`P170`) and its architects
   * (`P84`), deduped per role, in the order they worked (`places/makers.ts`, #2651).
   */
  makers: Maker[];
  /** `P547`: whom or what it commemorates, which admits it to Monuments & memorials (#1807). */
  commemorates: string[];
  /** `P180`: what it depicts — a figure on a square makes the square a monument's site. */
  depicts: string[];
  /**
   * `P136`: the genre Wikidata files the work under. A commemorative form is
   * stated here as often as in `P31` — the Bronze Horseman is typed a
   * monumental sculpture and filed as an equestrian statue (#1832).
   */
  genres: string[];
  /** `P140`: the faiths it is holy to, which tells a holy mountain people worship at from a peak (#1978). */
  religions?: string[];
  /**
   * The makers each work a sculpture garden holds names, one list per work
   * (`readGardenMakers`): whether it is one artist's work (#2037). Read for
   * a garden only, and absent on everything else.
   */
  heldMakers?: string[][];
  /**
   * The makers (`P170`, items only) a sculpture garden names of itself, or its
   * founders (`P112`) where neither it nor any work it holds names a maker
   * and it stands in no other place
   * (`readGardenMakers`): the Tarot Garden names Niki de Saint Phalle, and the
   * Rock Garden of Chandigarh was founded by Nek Chand. Read for a garden
   * only, as `heldMakers` is.
   */
  ownMakers?: string[];
}

export const emptyFacts = (): EntityFacts => ({
  classes: [], outrankedClasses: [], locations: [], parents: [], collections: [], makers: [], commemorates: [], depicts: [],
  genres: [],
});

/** Add the entity a binding names, when the binding is present and names one. */
function pushEntity(into: string[], binding: SparqlBinding[string]): void {
  if (!binding) return;
  const qid = extractQid(binding.value);
  if (isQid(qid)) into.push(qid);
}

/**
 * A creator or architect statement of one entity as the answer's rows name it:
 * the maker, its start time, and every role a creator's qualifiers state.
 */
interface MakerRowStatement {
  qid: string;
  item: string;
  label: string | undefined;
  architect: boolean;
  start: string | undefined;
  roles: string[];
}

/** The makers one answer names, by statement, gathered across the rows that repeat one. */
type MakerRows = Map<string, MakerRowStatement>;

/** Add one row's creator or architect statement, its role qualifiers and its start gathered across the rows that repeat it. */
function addMakerRow(into: MakerRows, qid: string, row: SparqlBinding): void {
  const architect = row.architectStatement !== undefined;
  const key = (architect ? row.architectStatement : row.creatorStatement)?.value;
  const item = extractQid((architect ? row.architect : row.creator)?.value ?? '');
  if (!key || !isQid(item)) return;
  const label = (architect ? row.architectLabel : row.creatorLabel)?.value;
  const statement = into.get(key) ?? { qid, item, label, architect, start: undefined, roles: [] };
  into.set(key, statement);
  statement.start ??= (architect ? row.architectStart : row.creatorStart)?.value;
  const role = row.creatorRole ? extractQid(row.creatorRole.value) : '';
  if (isQid(role) && !statement.roles.includes(role)) statement.roles.push(role);
}

/** File each entity's makers in the order they worked (`makersOfStatements`), each under the role its statement states. */
function fileMakers(out: Map<string, EntityFacts>, rows: MakerRows): void {
  const byEntity = new Map<string, MakerStatement[]>();
  for (const statement of rows.values()) {
    const role = statement.architect ? 'architect' : creatorRoleOf(statement.roles);
    const read = byEntity.get(statement.qid) ?? [];
    read.push({ item: statement.item, label: statement.label, role, start: statement.start });
    byEntity.set(statement.qid, read);
  }
  for (const [qid, read] of byEntity) {
    const facts = out.get(qid);
    if (facts) facts.makers = makersOfStatements(read);
  }
}

export async function fetchEntityFacts(
  sparql: SparqlFn,
  qids: string[],
): Promise<Map<string, EntityFacts>> {
  if (readsSubset(sparql)) return subsetEntityFacts(qids);
  const out = new Map<string, EntityFacts>();
  if (!qids.length) return out;
  for (const qid of qids) out.set(qid, emptyFacts());
  const makers: MakerRows = new Map();

  // Where it stands, what it is part of and whose it is are read as what
  // still holds (`standing`): a location, a whole or a collection the entity
  // has left says nothing about where it is today — the Horses of Saint Mark
  // carry nine ended locations and one collection that stands.
  const rows = await sparql(`
    SELECT ?e ?cls ?normalCls ?loc ?parent ?coll ?creatorStatement ?creator ?creatorLabel ?creatorRole ?creatorStart
           ?architectStatement ?architect ?architectLabel ?architectStart
           ?commemorates ?depicts ?genre ?religion WHERE {
      VALUES ?e { ${values(qids)} }
      { ?e wdt:P31 ?cls } UNION {
        ?e p:P31 [ ps:P31 ?normalCls ; wikibase:rank wikibase:NormalRank ]
      } UNION {
        ${standing('?e', 'P276', '?loc')}
      } UNION {
        ${standing('?e', 'P361', '?parent')}
      } UNION {
        ${standing('?e', 'P195', '?coll')}
      } UNION {
        ?e p:P170 ?creatorStatement . ?creatorStatement ps:P170 ?creator ; a wikibase:BestRank .
        FILTER(STRSTARTS(STR(?creator), "${ENTITY_PREFIX}Q"))
        OPTIONAL { ?creatorStatement pq:${ROLE_QUALIFIER_PROPERTIES[0]}|pq:${ROLE_QUALIFIER_PROPERTIES[1]} ?creatorRole }
        OPTIONAL { ?creatorStatement pq:P580 ?creatorStart }
      } UNION {
        ?e p:P84 ?architectStatement . ?architectStatement ps:P84 ?architect ; a wikibase:BestRank .
        FILTER(STRSTARTS(STR(?architect), "${ENTITY_PREFIX}Q"))
        OPTIONAL { ?architectStatement pq:P580 ?architectStart }
      } UNION {
        ?e wdt:P547 ?commemorates
      } UNION {
        ?e wdt:P180 ?depicts
      } UNION {
        ?e wdt:P136 ?genre
      } UNION {
        ?e wdt:P140 ?religion
      }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "${LABEL_LANGS}" }
    }`, { kind: 'edges', label: `classes, containers, owners, makers, architects, subjects, genres and faiths of ${qids.length} entities` });

  for (const row of rows) {
    const qid = extractQid(row.e?.value ?? '');
    const facts = out.get(qid);
    if (!facts) continue;
    pushEntity(facts.classes, row.cls);
    pushEntity(facts.outrankedClasses, row.normalCls);
    pushEntity(facts.locations, row.loc);
    pushEntity(facts.parents, row.parent);
    pushEntity(facts.collections, row.coll);
    pushEntity(facts.commemorates, row.commemorates);
    pushEntity(facts.depicts, row.depicts);
    pushEntity(facts.genres, row.genre);
    if (row.religion) {
      facts.religions ??= [];
      pushEntity(facts.religions, row.religion);
    }
    addMakerRow(makers, qid, row);
  }
  fileMakers(out, makers);
  // A normal-rank class is outranked only where it is not one `wdt:` reads.
  for (const facts of out.values()) {
    facts.outrankedClasses = facts.outrankedClasses.filter((cls) => !facts.classes.includes(cls));
  }
  return out;
}

/**
 * What a container is called, what it is, and what it is in turn inside or
 * part of — the next step of the walk from a room to its museum: Room 325 of
 * the Louvre is a room in the Sully Wing, and the wing is part of the Louvre.
 */
export interface ContainerFacts {
  label: string;
  classes: string[];
  /** `P276` and `P361` of the container itself. */
  parents: string[];
}

export async function fetchContainerFacts(
  sparql: SparqlFn,
  qids: string[],
): Promise<Map<string, ContainerFacts>> {
  if (readsSubset(sparql)) return subsetContainerFacts(qids);
  const out = new Map<string, ContainerFacts>();
  if (!qids.length) return out;

  // A location or a whole the container has left is dropped, by the rule the
  // entity facts read a work's own under (`standing`): a museum a chapel was
  // once inside must not make the chapel's work the museum's. Every item that
  // exists answers, by its revision, so that no answer means nobody could read
  // it, as on the subset (`places/containment.ts`).
  const rows = await sparql(`
    SELECT ?c ?cLabel ?cls ?up WHERE {
      VALUES ?c { ${values(qids)} }
      { ?c schema:version ?revision } UNION { ?c wdt:P31 ?cls } UNION {
        ${standing('?c', 'P276', '?up')}
      } UNION {
        ${standing('?c', 'P361', '?up')}
      }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "${LABEL_LANGS}" }
    }`, { kind: 'entities', label: `what ${qids.length} containers are, and are in` });

  for (const row of rows) {
    const qid = extractQid(row.c?.value ?? '');
    if (!isQid(qid)) continue;
    let container = out.get(qid);
    if (!container) {
      container = { label: row.cLabel?.value || qid, classes: [], parents: [] };
      out.set(qid, container);
    }
    pushEntity(container.classes, row.cls);
    pushEntity(container.parents, row.up);
  }
  return out;
}
