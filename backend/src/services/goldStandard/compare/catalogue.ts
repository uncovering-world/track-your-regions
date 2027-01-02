/**
 * The comparison's first step (#3249, ADR-0270 decision 5): the live catalogue's
 * places and works brought into the gold's statement form, through the field
 * table's `live` lines. It reads what a traveller may be shown, a place offered in
 * a kind or as a part (`placeOrPartOfferedSql`) and a work published at such a
 * place, and the places a kind admitted that wait for a curator, marked so.
 *
 * Every read is a SELECT, and the caller runs them in a `BEGIN READ ONLY`
 * transaction: the comparison reads a database every run changes, never writes it
 * (ADR-0270 decision 3).
 */
import type { MadeDate } from '@tyr/shared/lifetime';
import type { PoolClient } from 'pg';
import { MEMBERSHIPS, membershipAdmittedSql, membershipOfferedSql, placeAdmittedSql } from '../../../db/membership.js';
import { linkedForReaderSql, placeOrPartOfferedSql, publishedContentSql, wholePlaceSql } from '../../../db/readerPredicates.js';
import { madeJsonSql } from '../../../db/workColumns.js';
import { catalogueKey, type CatalogueStatement, type CatalogueSubject } from './types.js';

/** What to read: the places standing in the city's box, and every place or work a gold identifier names. */
export interface CatalogueScope {
  box: [west: number, south: number, east: number, north: number];
  wikidata: string[];
  whc: string[];
  osm: string[];
}

/** One end of a period as its table holds it. */
export interface PeriodEnd { year: number | null; month?: number | null; day?: number | null; span: string | null; circa: boolean | null }

/**
 * One end as an EDTF date of the model's subset: signed years with no year zero, as the tables hold them; a decade or
 * a century is held as a year inside it, as Wikidata holds it. A millennium has no form in the subset.
 */
export function edtfEnd(end: PeriodEnd): string | undefined {
  if (end.year === null) return undefined;
  const sign = end.year < 0 ? '-' : '';
  const years = Math.abs(end.year);
  const circa = end.circa ? '~' : '';
  if (end.span === 'decade') return `${sign}${String(years).padStart(4, '0').slice(0, 3)}X${circa}`;
  if (end.span === 'century') return `${sign}${String(Math.floor((years - 1) / 100)).padStart(2, '0')}XX${circa}`;
  if (end.span === 'millennium') return `(the millennium of ${end.year})`;
  const month = end.month ? `-${String(end.month).padStart(2, '0')}` : '';
  const day = end.month && end.day ? `-${String(end.day).padStart(2, '0')}` : '';
  return `${sign}${String(years).padStart(4, '0')}${month}${day}${circa}`;
}

interface PeriodRow {
  from_year: number | null; from_month?: number | null; from_day?: number | null; from_span: string | null; from_circa: boolean | null;
  ended: boolean; until_year: number | null; until_month?: number | null; until_day?: number | null; until_span: string | null; until_circa: boolean | null;
}

/** A period row's ends in the gold's form: an open period has no `until`, one ended at a day not known has `''`. */
export function periodOf(row: PeriodRow): Pick<CatalogueStatement, 'from' | 'until'> {
  const from = edtfEnd({ year: row.from_year, month: row.from_month, day: row.from_day, span: row.from_span, circa: row.from_circa });
  if (!row.ended) return { from };
  const until = edtfEnd({ year: row.until_year, month: row.until_month, day: row.until_day, span: row.until_span, circa: row.until_circa }) ?? '';
  return { from, until };
}

/** A Commons file's name from a picture's URL, its underscores as spaces, as a gold file writes it. */
export function commonsFile(url: string | null): string | undefined {
  if (!url) return undefined;
  const match = /(?:Special:FilePath\/|\/wiki\/File:|\/[0-9a-f]\/[0-9a-f]{2}\/)([^?#/]+)/.exec(url);
  const name = match?.[1] ?? url.split('/').pop()?.split('?')[0];
  return name ? decodeURIComponent(name).replace(/_/g, ' ') : undefined;
}

function add(target: Record<string, CatalogueStatement[]>, field: string, statement: CatalogueStatement): void {
  const held = target[field] ?? [];
  held.push(statement);
  target[field] = held;
}

/** A place's statements in one kind, made on first use. */
function inKind(place: CatalogueSubject, kind: string): Record<string, CatalogueStatement[]> {
  const held = place.kinds[kind] ?? {};
  place.kinds[kind] = held;
  return held;
}

type At = (id: number) => CatalogueSubject;

/** No curator has said of this item that it only refers to the place, or that the place does not carry it. */
export const notDeniedSql = (place: string, item: string): string => `NOT EXISTS (SELECT 1 FROM place_identifier_verdicts v
  WHERE v.experience_id = ${place} AND v.scheme = 'wikidata' AND v.value = ${item} AND v.verdict IN ('refers', 'removed'))`;

/**
 * Whether an identifier says which place this is. A whole with no ground of its own, as Moscow's Seven Sisters, claims
 * none: what a run looks up by an item must not reach it. It is still the place its own record in a kind is of, and the
 * comparison only reads, so that record's item names it here, unless a curator has said that it does not.
 */
function namesPlaceSql(identifier: string): string {
  const place = `${identifier}.experience_id`;
  const item = `${identifier}.value`;
  return `(${identifier}.identifies OR ${identifier}.claims_identity OR (${identifier}.scheme = 'wikidata'
  AND EXISTS (SELECT 1 FROM ${MEMBERSHIPS} own WHERE own.experience_id = ${place} AND own.kind_id IS NOT NULL AND own.external_id = ${item})
  AND ${notDeniedSql(place, item)}))`;
}

interface PlaceRow {
  id: number; name: string; shape: string | null; lat: number | null; lon: number | null; image_url: string | null;
  wikipedia_url: string | null; website: string | null; description: string | null; subtitle: string | null; waiting: boolean;
}

/** A place's own columns as statements. */
function placeOf(place: PlaceRow): CatalogueSubject {
  const point = place.lat !== null && place.lon !== null ? { lat: place.lat, lon: place.lon } : null;
  const statements: Record<string, CatalogueStatement[]> = {};
  const columns: [string, unknown][] = [
    ['name', place.name], ['shape', place.shape], ['location', point], ['picture', commonsFile(place.image_url)],
    ['wikipedia_url', place.wikipedia_url], ['website', place.website], ['description', place.description], ['subtitle', place.subtitle],
  ];
  for (const [field, value] of columns) if (value !== null && value !== undefined) add(statements, field, { value });
  return {
    sort: 'place', id: place.id, name: place.name, names: [place.name], ...(place.waiting ? { waiting: true as const } : {}),
    ids: { wikidata: [], whc: [], osm: [] }, point, statements, kinds: {},
  };
}

const PERIOD_COLUMNS = `from_year, from_span, from_circa, ended, until_year, until_span, until_circa`;
const DAY_COLUMNS = `from_month, from_day, until_month, until_day`;

/** The place periods a field reads, by what each says. */
const PERIOD_FIELDS: Record<string, string> = { stood: 'stood', closed: 'closure', held: 'occurrence', used: 'use', founded: 'founded', ruined: 'ruined', secular: 'not_in_worship' };

async function rows<T>(client: PoolClient, sql: string, params: unknown[]): Promise<T[]> {
  return (await client.query(sql, params)).rows as T[];
}

/** The places in scope, each brought into the statement form. */
async function readPlaces(client: PoolClient, scope: CatalogueScope, kindSlugs: Map<number, string>): Promise<CatalogueSubject[]> {
  const places = await rows<PlaceRow>(client, `
    SELECT e.id, e.name, e.shape, ST_Y(e.location) AS lat, ST_X(e.location) AS lon, e.image_url,
           e.metadata->>'wikipediaUrl' AS wikipedia_url, e.metadata->>'website' AS website, e.description, e.subtitle,
           NOT ${placeOrPartOfferedSql('e')} AS waiting
      FROM experiences e
     WHERE e.merged_into_id IS NULL AND (${placeOrPartOfferedSql('e')} OR ${placeAdmittedSql('e')})
       AND (e.location && ST_MakeEnvelope($1, $2, $3, $4, 4326)
            OR EXISTS (SELECT 1 FROM place_identifiers pi
                        WHERE pi.experience_id = e.id AND ${namesPlaceSql('pi')}
                          AND ((pi.scheme = 'wikidata' AND pi.value = ANY($5::text[]))
                            OR (pi.scheme = 'whc' AND pi.value = ANY($6::text[]))
                            OR (pi.scheme = 'osm' AND pi.value = ANY($7::text[])))))
     ORDER BY e.id`, [...scope.box, scope.wikidata, scope.whc, scope.osm]);
  if (places.length === 0) return [];
  const byId = new Map(places.map((place) => [place.id, placeOf(place)]));
  const ids = [...byId.keys()];
  const at: At = (id) => byId.get(id)!;
  await readIdentifiers(client, ids, at);
  await readPeriods(client, ids, at, kindSlugs);
  await readRelations(client, ids, at);
  await readGeometries(client, ids, at, kindSlugs);
  await readMemberships(client, ids, at, kindSlugs);
  return [...byId.values()];
}

async function readIdentifiers(client: PoolClient, ids: number[], at: At): Promise<void> {
  for (const row of await rows<{ experience_id: number; scheme: 'wikidata' | 'whc' | 'osm'; value: string }>(client,
    `SELECT experience_id, scheme, value FROM place_identifiers pi
      WHERE experience_id = ANY($1::int[]) AND ${namesPlaceSql('pi')} AND scheme IN ('wikidata', 'whc', 'osm') ORDER BY experience_id, scheme, value`, [ids])) {
    at(row.experience_id).ids[row.scheme].push(row.value);
  }
}

/** The place's periods, its own or a kind's, and its seasons; a closure or a season of a named part of it (#3378) is not the place's. */
async function readPeriods(client: PoolClient, ids: number[], at: At, kindSlugs: Map<number, string>): Promise<void> {
  for (const row of await rows<PeriodRow & { experience_id: number; kind_id: number | null; says: string; what: string | null }>(client,
    `SELECT experience_id, kind_id, says, what, ${PERIOD_COLUMNS}, ${DAY_COLUMNS} FROM place_periods p
      WHERE experience_id = ANY($1::int[]) AND ${wholePlaceSql('p')} AND says IN ('stood', 'closed', 'held', 'used', 'founded', 'ruined', 'secular') ORDER BY experience_id, says, ordinal`, [ids])) {
    const statement: CatalogueStatement = { ...periodOf(row), ...(row.says === 'used' && row.what ? { value: row.what } : {}) };
    const field = PERIOD_FIELDS[row.says]!;
    const place = at(row.experience_id);
    const kind = row.kind_id === null ? undefined : kindSlugs.get(row.kind_id);
    if (row.kind_id === null) add(place.statements, field, statement);
    else if (kind) add(inKind(place, kind), field, statement);
  }
  const month = (value: number): string => String(value).padStart(2, '0');
  for (const row of await rows<{ experience_id: number; from_month: number; until_month: number; shifts: boolean }>(client,
    `SELECT experience_id, from_month, until_month, shifts FROM place_seasons s WHERE experience_id = ANY($1::int[]) AND ${wholePlaceSql('s')} ORDER BY experience_id, from_month`, [ids])) {
    add(at(row.experience_id).statements, 'season', { value: `open:${month(row.from_month)}/${month(row.until_month)}${row.shifts ? '~' : ''}` });
  }
}

/** A part's role as the live model holds it: a section by its record, a component or a copy by the pair's reason. */
function partRole(reason: string, partRoleOfRecord: string | null): string | undefined {
  if (partRoleOfRecord === 'section') return 'section';
  return reason === 'component' || reason === 'copy' ? reason : undefined;
}

interface MakerRow { maker_label: string; role: string | null; attributed: boolean }

/** A maker in the gold's form: the name, its role where the table holds one, and the mark where it is held by attribution. */
export const makerStatement = (maker: MakerRow): CatalogueStatement =>
  ({ value: maker.maker_label, role: maker.role ?? undefined, ...(maker.attributed ? { attributed: true } : {}) });

/** The place's wholes, the places it lies within, what it commemorates or depicts, and its makers. */
async function readRelations(client: PoolClient, ids: number[], at: At): Promise<void> {
  for (const row of await rows<{ part_id: number; whole_id: number; reason: string; part_role: string | null }>(client,
    `SELECT p.part_id, p.whole_id, p.reason,
            (SELECT rec.part_role FROM ${MEMBERSHIPS} rec WHERE rec.experience_id = p.part_id AND rec.whole_id = p.whole_id LIMIT 1) AS part_role
       FROM experience_parts p WHERE p.part_id = ANY($1::int[]) ORDER BY p.part_id, p.whole_id`, [ids])) {
    add(at(row.part_id).statements, 'part_of', { value: catalogueKey('place', row.whole_id), role: partRole(row.reason, row.part_role) });
  }
  // the containment a visit reaches (visits.ts): the places it lies within, their wholes and its own wholes above
  // the direct ones, which part_of states
  for (const row of await rows<{ inner_id: number; outer_id: number }>(client,
    `SELECT a.id AS inner_id, r.outer_id
       FROM unnest($1::int[]) a(id)
      CROSS JOIN LATERAL (
            SELECT lw.outer_id FROM experience_lies_within lw WHERE lw.inner_id = a.id
            UNION
            SELECT up.place_id FROM experience_lies_within lw CROSS JOIN LATERAL place_ancestors(ARRAY[lw.outer_id]) up(place_id)
             WHERE lw.inner_id = a.id
            UNION
            SELECT up.place_id FROM place_ancestors(ARRAY[a.id]) up(place_id)) r(outer_id)
       JOIN experiences o ON o.id = r.outer_id
      WHERE r.outer_id <> a.id AND ${placeOrPartOfferedSql('o')}
        AND NOT EXISTS (SELECT 1 FROM experience_parts p WHERE p.part_id = a.id AND p.whole_id = r.outer_id)
      ORDER BY 1, 2`, [ids])) {
    add(at(row.inner_id).statements, 'within', { value: catalogueKey('place', row.outer_id) });
  }
  for (const row of await rows<{ experience_id: number; line: string; item: string; role: string | null }>(client,
    `SELECT experience_id, line, item, role FROM experience_subjects
      WHERE experience_id = ANY($1::int[]) AND line IN ('commemorates', 'depicts') AND item IS NOT NULL ORDER BY experience_id, line, ordinal`, [ids])) {
    add(at(row.experience_id).statements, row.line, { value: row.item, role: row.role ?? undefined });
  }
  for (const row of await rows<MakerRow & { experience_id: number }>(client,
    `SELECT experience_id, maker_label, role, attributed FROM experience_makers
      WHERE experience_id = ANY($1::int[]) AND maker_label IS NOT NULL ORDER BY experience_id, ordinal`, [ids])) {
    add(at(row.experience_id).statements, 'maker', makerStatement(row));
  }
}

/** The OpenStreetMap objects a place's shown outline and line (`shown_view`), and its World Heritage buffers, were read from. */
async function readGeometries(client: PoolClient, ids: number[], at: At, kindSlugs: Map<number, string>): Promise<void> {
  for (const row of await rows<{ experience_id: number; role: string; object_refs: string[]; kind_id: number | null }>(client,
    `SELECT g.experience_id, g.role, g.object_refs, m.kind_id FROM record_geometries g LEFT JOIN ${MEMBERSHIPS} m ON m.id = g.record_id
      WHERE g.experience_id = ANY($1::int[]) AND g.origin = 'osm'
        AND CASE WHEN g.role = 'buffer' THEN g.missing_since IS NULL ELSE g.id = shown_view(g.experience_id, g.role) END
      ORDER BY g.experience_id, g.id`, [ids])) {
    const statement = { value: { osm: row.object_refs } };
    const place = at(row.experience_id);
    const kind = row.kind_id === null ? undefined : kindSlugs.get(row.kind_id);
    if (row.role !== 'buffer') add(place.statements, row.role, statement);
    else if (kind) add(inKind(place, kind), 'buffer_outline', statement);
  }
}

/** Each place's offered memberships, by kind, with the membership's own statements; a waiting place's admitted ones. */
async function readMemberships(
  client: PoolClient, ids: number[], at: At, kindSlugs: Map<number, string>,
): Promise<void> {
  const memberships = await rows<{ id: number; experience_id: number; kind_id: number; type: string | null }>(client,
    `SELECT m.id, m.experience_id, m.kind_id, m.type FROM ${MEMBERSHIPS} m
      WHERE m.experience_id = ANY($1::int[]) AND m.kind_id IS NOT NULL AND (${membershipOfferedSql('m')}
            OR (${membershipAdmittedSql('m')} AND m.experience_id = ANY($2::int[]))) ORDER BY m.experience_id, m.kind_id`,
    [ids, ids.filter((id) => at(id).waiting)]);
  const byRecord = new Map<number, Record<string, CatalogueStatement[]>>();
  for (const membership of memberships) {
    const slug = kindSlugs.get(membership.kind_id);
    if (!slug) continue;
    const held = inKind(at(membership.experience_id), slug);
    byRecord.set(membership.id, held);
    if (membership.type) add(held, 'type', { value: membership.type });
  }
  const records = [...byRecord.keys()];
  if (records.length === 0) return;
  for (const row of await rows<PeriodRow & { record_id: number }>(client,
    `SELECT record_id, ${PERIOD_COLUMNS}, ${DAY_COLUMNS} FROM record_listings WHERE record_id = ANY($1::int[]) ORDER BY record_id, ordinal`, [records])) {
    add(byRecord.get(row.record_id)!, 'listed', periodOf(row));
  }
  for (const row of await rows<PeriodRow & { record_id: number }>(client,
    `SELECT record_id, ${PERIOD_COLUMNS} FROM record_danger_periods WHERE record_id = ANY($1::int[]) ORDER BY record_id, ordinal`, [records])) {
    add(byRecord.get(row.record_id)!, 'danger', periodOf(row));
  }
  for (const row of await rows<{ record_id: number; criteria: string[] | null; area_ha: string | null }>(client,
    `SELECT record_id, criteria, area_ha FROM record_heritage_inscriptions WHERE record_id = ANY($1::int[])`, [records])) {
    const held = byRecord.get(row.record_id)!;
    for (const criterion of row.criteria ?? []) add(held, 'criterion', { value: criterion.replace(/[()]/g, '') });
    if (row.area_ha !== null) add(held, 'area_ha', { value: Number(row.area_ha) });
  }
}

interface WorkRow {
  id: number; name: string; external_id: string | null; image_url: string | null; wikipedia_url: string | null;
  artists: string[] | null; attributed_artists: string[]; treasure_type: string | null; is_iconic: boolean; found_at_item: string | null; made: MadeDate | null;
}

/** When a work was made in the gold's form: one date as its `from` alone, a range as both its ends. */
export const madeStatement = (made: MadeDate): CatalogueStatement =>
  ({ from: edtfEnd(made), ...(made.until ? { until: edtfEnd(made.until) } : {}) });

/** A work's own columns as statements: its makers are names with no role, some held by attribution. */
export function workOf(work: WorkRow): CatalogueSubject {
  const statements: Record<string, CatalogueStatement[]> = {};
  const columns: [string, unknown][] = [
    ['name', work.name], ['picture', commonsFile(work.image_url)], ['wikipedia_url', work.wikipedia_url],
    ['work_type', work.treasure_type], ['found_at_item', work.found_at_item],
  ];
  for (const [field, value] of columns) if (value !== null && value !== undefined) add(statements, field, { value });
  for (const artist of work.artists ?? []) {
    add(statements, 'maker', makerStatement({ maker_label: artist, role: null, attributed: work.attributed_artists.includes(artist) }));
  }
  if (work.is_iconic) add(statements, 'iconic', {});
  if (work.made) add(statements, 'made', madeStatement(work.made));
  return {
    sort: 'work', id: work.id, name: work.name, names: [work.name],
    ids: { wikidata: work.external_id ? [work.external_id] : [], whc: [], osm: [] }, point: null, statements, kinds: {},
  };
}

/** The works in scope: those a gold item names, and those published at a place read. */
async function readWorks(client: PoolClient, scope: CatalogueScope, placeIds: number[]): Promise<CatalogueSubject[]> {
  const works = await rows<WorkRow>(client, `
    SELECT t.id, t.name, t.external_id, t.image_url, t.wikipedia_url, t.artists, t.attributed_artists, t.treasure_type, t.is_iconic, t.found_at_item, ${madeJsonSql('t')} AS made
      FROM treasures t
     WHERE ${publishedContentSql('t')}
       AND (t.external_id = ANY($1::text[])
            OR EXISTS (SELECT 1 FROM experience_treasures et JOIN experiences e ON e.id = et.experience_id
                        WHERE et.treasure_id = t.id AND e.id = ANY($2::int[]) AND ${linkedForReaderSql('e', 'et')}))
     ORDER BY t.id`, [scope.wikidata, placeIds]);
  if (works.length === 0) return [];
  const byId = new Map(works.map((work) => [work.id, workOf(work)]));
  const ids = [...byId.keys()];
  const links = await rows<{ id: number; treasure_id: number; experience_id: number }>(client,
    `SELECT et.id, et.treasure_id, et.experience_id FROM experience_treasures et JOIN experiences e ON e.id = et.experience_id
      WHERE et.treasure_id = ANY($1::int[]) AND ${linkedForReaderSql('e', 'et')} ORDER BY et.treasure_id, et.id`, [ids]);
  const periods = await rows<PeriodRow & { link_id: number }>(client,
    `SELECT link_id, ${PERIOD_COLUMNS} FROM experience_treasure_periods WHERE link_id = ANY($1::int[]) ORDER BY link_id, ordinal`,
    [links.map((link) => link.id)]);
  for (const link of links) {
    const held = periods.filter((period) => period.link_id === link.id);
    const value = catalogueKey('place', link.experience_id);
    const statements = byId.get(link.treasure_id)!.statements;
    if (held.length === 0) add(statements, 'held_at', { value });
    for (const period of held) add(statements, 'held_at', { value, ...periodOf(period) });
  }
  for (const row of await rows<{ treasure_id: number; site_id: number }>(client,
    `SELECT treasure_id, site_id FROM find_site_links WHERE treasure_id = ANY($1::int[]) AND state = 'confirmed' ORDER BY treasure_id, site_id`, [ids])) {
    add(byId.get(row.treasure_id)!.statements, 'found_at', { value: catalogueKey('place', row.site_id) });
  }
  return works.map((work) => byId.get(work.id)!);
}

/** The names of the places a relation names, for a report to show a target the gold has no subject for. */
export async function placeNames(client: PoolClient, ids: number[]): Promise<Map<number, string>> {
  const found = await rows<{ id: number; name: string }>(client, 'SELECT id, name FROM experiences WHERE id = ANY($1::int[])', [ids]);
  return new Map(found.map((row) => [row.id, row.name]));
}

/** Every catalogue subject in scope. `kindSlugs` maps a live kind's id to its slug in the coverage register. */
export async function readCatalogue(client: PoolClient, scope: CatalogueScope, kindSlugs: Map<number, string>): Promise<CatalogueSubject[]> {
  const places = await readPlaces(client, scope, kindSlugs);
  const works = await readWorks(client, scope, places.map((place) => place.id));
  return [...places, ...works];
}
