/**
 * The museum a cast stands at, added by a curator from the cast in one go
 * (ADR-0355 decision 5): The Burghers of Calais in Pasadena stand in the garden
 * of the Norton Simon Museum, which the catalogue lacks, so the cast has a pin
 * of its own. The read answers the museum Wikidata places the cast at, for the
 * form; the save, inside the new museum's own transaction, hangs the work there
 * and ends the cast's listing, so the cast becomes the museum's work at once and
 * no run is waited for. The museum is filed under its item, by which the next
 * run of Public art knows it for the cast's holder and leaves the pin closed.
 */

import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { CastMuseum } from '../../api/responses/castMuseum.js';
import { endCast } from '../../db/castWriter.js';
import { holdPairingShared, lockExperience, lockPartsAndRegionKeys, type LockedExperience } from '../../db/experienceWriter.js';
import { pool } from '../../db/index.js';
import { kindRecordSql, MEMBERSHIPS } from '../../db/membership.js';
import { badRequest, createError, failure, notFound } from '../../middleware/errorHandler.js';
import { PUBLIC_ART_SOURCES } from '../../services/sync/passes.js';
import { CONTAINMENT_HOPS } from '../../services/sync/places/containment.js';
import { extractQid, isQid, parseWktPoint, sparqlQuery, WaitBudget, type SparqlBinding } from '../../services/sync/wikidataUtils.js';
import type { idParamSchema } from '../../types/index.js';
import type { castMuseumQuerySchema } from '../../types/workSchemas.js';
import { resolveExperienceScope } from './experienceScope.js';
import { describedWork, heldWork } from './workAddition.js';
import { hangWork } from './workPlacement.js';
import type { WorkToPlace } from './workWriter.js';

/** How long a curator waits for the query service, the queries of a run ahead of theirs included. */
const PATIENCE_MS = 20_000;

/** A work the cast is listed in, and its Wikidata item, which the museum's work is known by. */
interface CastsWork {
  workId: number;
  workItem: string;
}

/** A cast on its works' cards, as its records in them name both. */
interface HeldCast {
  /** One as a rule; two for a cast of *The Thinker* also stated part of *The Gates of Hell*. */
  works: CastsWork[];
  /** The cast's own item, or a work's where its statement is one of that work's own coordinates. */
  castItem: string;
  /** The curator's region the word comes from; null where it reaches every one. */
  regionId: number | null;
}

/** The cast `id`, still listed in a work, for a curator whose word reaches it. */
async function castOf(id: number, caller: Express.User): Promise<HeldCast> {
  const { rows } = await pool.query<{ work_id: number; key: string; work_item: string }>(
    `SELECT DISTINCT ON (rec.whole_id) rec.whole_id AS work_id, rec.external_id AS key, kind_rec.external_id AS work_item
       FROM ${MEMBERSHIPS} rec
       JOIN ${MEMBERSHIPS} kind_rec ON kind_rec.experience_id = rec.whole_id AND ${kindRecordSql('kind_rec')}
        AND kind_rec.external_id ~ '^Q[0-9]+$'
      WHERE rec.experience_id = $1 AND rec.part_role = 'copy' AND rec.missing_since IS NULL
      ORDER BY rec.whole_id, rec.id, kind_rec.id`, [id]);
  if (rows.length === 0) throw notFound('Cast not found');
  const { permitted, logRegionId } = await resolveExperienceScope(caller.id, caller.role, id, 'place');
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);
  return {
    works: rows.map(row => ({ workId: row.work_id, workItem: row.work_item })),
    castItem: rows[0].key.split('$')[0].toUpperCase(), regionId: logRegionId,
  };
}

/** The kinds a cast's museum can be filed under, in the order they are shown: Art Museums first. */
async function museumKinds(): Promise<number[]> {
  // Filed under Public art or Monuments & memorials, the museum would not be known for the cast's holder and the next
  // run would open the pin again (`placesOtherSourcesOffer`); a source with ids of its own takes no Wikidata item.
  const { rows } = await pool.query<{ kind_id: number }>(
    `SELECT kind_id FROM (
       SELECT DISTINCT ON (kind_id) kind_id, id, id_scheme, display_priority FROM experience_sources
        WHERE kind_id IS NOT NULL ORDER BY kind_id, display_priority, id) first_source
      WHERE id_scheme = 'wikidata' AND id <> ALL($1::int[]) ORDER BY display_priority, id`, [PUBLIC_ART_SOURCES]);
  return rows.map(row => row.kind_id);
}

/** Whether the catalogue holds the museum already, whichever source brought it: a record filed under the item, or a place the item is the identity of, as a World Heritage site's is. */
async function isKnown(db: Pick<PoolClient, 'query'>, item: string): Promise<boolean> {
  const { rowCount } = await db.query(
    `SELECT 1 FROM ${MEMBERSHIPS} WHERE external_id = $1
      UNION ALL SELECT 1 FROM place_identifiers WHERE scheme = 'wikidata' AND value = $1 AND claims_identity LIMIT 1`, [item]);
  return (rowCount ?? 0) > 0;
}

/** One link further up, or none: a run follows a cast's containers this many times, so a museum beyond is not found again. */
const FURTHER_UP = '/(wdt:P276|wdt:P361)?'.repeat(CONTAINMENT_HOPS - 1);

/**
 * Every museum around the cast's placement as far up as a run looks, each with
 * what it is in or part of in turn: the sculpture garden, and the Norton Simon
 * Museum it is part of.
 */
const museumsAroundQuery = (cast: string): string => `SELECT DISTINCT ?m ?mLabel ?coord ?outer WHERE {
  wd:${cast} wdt:P276${FURTHER_UP} ?m .
  ?m wdt:P31/wdt:P279* wd:Q33506 .
  OPTIONAL { ?m wdt:P625 ?coord }
  OPTIONAL { ?m (wdt:P276|wdt:P361)+ ?outer . ?outer wdt:P31/wdt:P279* wd:Q33506 }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul" }
}`;

/** The outermost museum among the rows: the one a visitor buys a ticket to, not its garden. One no row reaches holds nothing here. */
function outermostMuseum(rows: readonly SparqlBinding[]): { item: string; name: string; latitude: number | null; longitude: number | null } | null {
  const itemOf = (row: SparqlBinding) => extractQid(row.m?.value ?? '');
  const reached = new Set(rows.map(itemOf));
  const within = new Set(rows.filter(row => {
    const outer = extractQid(row.outer?.value ?? '');
    return outer !== itemOf(row) && reached.has(outer);
  }).map(itemOf));
  for (const row of rows) {
    const item = itemOf(row);
    const name = row.mLabel?.value;
    if (!isQid(item) || !name || isQid(name) || within.has(item)) continue;
    const at = row.coord?.value ? parseWktPoint(row.coord.value) : null;
    return { item, name, latitude: at?.lat ?? null, longitude: at?.lon ?? null };
  }
  return null;
}

/** GET /api/experiences/:id/cast-museum */
export async function getCastMuseum({ params: { id }, query: { worldViewId }, caller }: {
  params: z.output<typeof idParamSchema>; query: z.output<typeof castMuseumQuerySchema>; caller: Express.User;
}): Promise<CastMuseum> {
  const cast = await castOf(id, caller);
  const { rows: [region] } = await pool.query<{ id: number; name: string }>(
    `WITH RECURSIVE stood AS (
       SELECT r.id, r.name, r.parent_region_id FROM experience_regions er JOIN regions r ON r.id = er.region_id
        WHERE er.experience_id = $1 AND r.world_view_id = $2 AND NOT r.ended AND region_placeable(r.id)),
     above AS (
       SELECT parent_region_id AS id FROM stood WHERE parent_region_id IS NOT NULL
       UNION SELECT r.parent_region_id FROM above JOIN regions r ON r.id = above.id WHERE r.parent_region_id IS NOT NULL)
     SELECT id, name FROM stood WHERE id NOT IN (SELECT id FROM above) ORDER BY id LIMIT 1`, [id, worldViewId]);
  const rest = { region: region ?? null, kinds: await museumKinds() };
  // A cast keyed by a coordinate of the work's own item names no place of its own: Maman's item names every museum at once.
  if (!isQid(cast.castItem) || cast.works.some(work => work.workItem === cast.castItem)) return { museum: null, ...rest };
  const until = Date.now() + PATIENCE_MS;
  const rows = await sparqlQuery(museumsAroundQuery(cast.castItem), '[Cast museum]', {
    retries: 0, budget: new WaitBudget(PATIENCE_MS), isCancelled: () => Date.now() > until,
  }).catch((error: unknown) => {
    console.error('Cast museum error:', error);
    throw failure('Wikidata did not answer. Try again in a minute.', 503);
  });
  const museum = outermostMuseum(rows);
  return { museum: museum && { ...museum, known: await isKnown(pool, museum.item) }, ...rest };
}

/** A cast about to become a new museum's work: the museum's item, and each of its works as it is written where the catalogue lacks it. */
export interface CastToHang extends HeldCast {
  castId: number;
  museumItem: string;
  works: (CastsWork & { described: WorkToPlace | null })[];
}

/** What the save needs of the cast, read before its transaction: no lock waits on somebody else's server. */
export async function readCastToHang(
  { castId, item }: { castId: number; item: string }, kindId: number, caller: Express.User,
): Promise<CastToHang> {
  const cast = await castOf(castId, caller);
  if (!(await museumKinds()).includes(kindId)) {
    throw badRequest('A museum that takes a cast cannot be of this kind. Choose Art Museums.');
  }
  const held = await pool.query<{ external_id: string }>(
    'SELECT external_id FROM treasures WHERE external_id = ANY($1::text[])', [cast.works.map(work => work.workItem)]);
  const stored = new Set(held.rows.map(row => row.external_id));
  const works: CastToHang['works'] = [];
  for (const work of cast.works) {
    works.push({
      ...work, described: stored.has(work.workItem) ? null : await describedWork({ item: work.workItem, imageUrl: undefined }, caller.id),
    });
  }
  return { ...cast, castId, museumItem: item, works };
}

/** The works' locks, their casts' and their region keys, in the order the run takes them (`writeCasts`), before the museum is written. */
export async function lockCastsWorks(client: PoolClient, cast: CastToHang): Promise<LockedExperience[]> {
  await holdPairingShared(client);
  const locks: LockedExperience[] = [];
  // In id order, as `castOf` reads them: no work is a part of another.
  for (const { workId } of cast.works) {
    const work = await lockExperience(client, workId);
    if (!work) throw notFound('Cast not found');
    locks.push(work.lock);
  }
  await lockPartsAndRegionKeys(client, locks);
  // Two curators may add one museum from casts of two works: the second waits here, then finds the first's.
  await client.query("SELECT lock_place_identifiers('wikidata', ARRAY[$1]::text[])", [cast.museumItem]);
  if (await isKnown(client, cast.museumItem)) throw museumHeld();
  return locks;
}

/** The refusal of a museum the catalogue holds already, whichever source brought it. */
export const museumHeld = () => failure('The catalogue already holds this museum. Find it in the search.', 409);

/** The new museum takes the cast as its work, one for each work the cast is listed in, and the cast gives up its pin. Answers each work's item with the cast's keys in it, by which its visits move. */
export async function hangCast(
  client: PoolClient, cast: CastToHang, locks: readonly LockedExperience[],
  museum: { lock: LockedExperience; membership: { id: number; kindId: number }; sourceId: number }, curatorId: number,
): Promise<{ workItem: string; keys: string[] }[]> {
  const hung: { workItem: string; keys: string[] }[] = [];
  for (const [index, work] of cast.works.entries()) {
    const keys = await endCast(client, locks[index], cast.castId);
    if (keys.length === 0) throw failure('This cast is no longer on the map. Close the form and look again.', 409);
    const { rows: [stored] } = await client.query<{ id: number }>('SELECT id FROM treasures WHERE external_id = $1', [work.workItem]);
    const toPlace = stored ? await heldWork(client, stored.id) : work.described;
    if (!toPlace) throw failure('The work has just changed. Try again.', 409);
    await hangWork(client, toPlace, {
      lock: museum.lock, membership: museum.membership, curatorId, regionId: cast.regionId,
      source: { id: museum.sourceId, syncLogId: null },
    });
    hung.push({ workItem: work.workItem, keys });
  }
  // A run listed it in one more work since it was read, and there it would keep its pin.
  const { rowCount } = await client.query(
    `SELECT 1 FROM ${MEMBERSHIPS} WHERE experience_id = $1 AND part_role = 'copy' AND missing_since IS NULL LIMIT 1`, [cast.castId]);
  if ((rowCount ?? 0) > 0) throw failure('This cast has just changed. Try again.', 409);
  return hung;
}
