/**
 * What the curator's *Parts* and *Part of* sections of the curation dialog
 * read (#2118, #2618).
 *
 * GET /api/experiences/:id/parts                         the place's parts and wholes
 * GET /api/experiences/:id/part-candidates?role=&q=      the places a curator may choose
 *
 * A row says whose word makes the pair: UNESCO's list (a record of World
 * Heritage components, with the reference and the name the list gives the
 * line — Thessaloniki's "Rotunda" held by the Arch of Galerius and Rotunda), a
 * Wikidata statement, or a curator (`partRecordController.ts`). A pair a
 * curator keeps out is listed after the standing ones, so it can be put back.
 *
 * A confirmed series (ADR-0250) is also offered the catalogue places Wikidata
 * names as its parts, as the series check read them, by the read its review
 * card offers them with (`wikidataPartsOfferedSql`): the Catacombs of Rome,
 * made a group from its card, its four catacombs (#2126).
 *
 * The search offers, with no name asked, the places within a kilometre of the
 * whole's parts — or of the place itself while it has none, the three works
 * near the Brâncuși ensemble — and the wholes near a place; with a name, the
 * places so named, nearest first. A candidate that cannot be chosen says why
 * (`taken`); one the write would refuse for its depth is refused there, with
 * the chain. The series card's *the same place as …* searches the same way for
 * the place to merge with (`same`), and says which the merge would refuse: a
 * place made of parts, or one in a kind the place stands in already.
 *
 * Every row, of either read, names a place the caller may be shown: one
 * readers are offered, or one in the caller's scope; so does every distance,
 * measured only from parts the caller may be shown. An unread place outside
 * it is left out, as the review queue and the crowding reads leave it out; an
 * offered one outside it is listed as not the caller's to answer (`in_scope`,
 * `taken: 'scope'`), since the write asks the caller's scope over both places.
 */

import type { z } from 'zod/v4';
import type { ListLineDates, PartCandidates, PlaceParts } from '../../api/responses/parts.js';
import { pool } from '../../db/index.js';
import {
  COMPONENT_SOURCE_ID, CURATOR_SOURCE_ID, KINDS, MEMBERSHIPS, componentRecordSql, kindRecordSql, placeHoldsKindSql, placeOfferedSql,
} from '../../db/membership.js';
import { CURATOR_PLACE_SCOPE_EXISTS, CURATOR_SCOPED_REGIONS_CTE, canCurateExperienceSql } from '../../middleware/auth.js';
import { createError, notFound } from '../../middleware/errorHandler.js';
import { confirmedSeriesSql, hasPinSql, placeOrPartOfferedSql, shownByPartsSql } from '../../db/readerPredicates.js';
import type { idParamSchema } from '../../types/index.js';
import type { partCandidatesQuerySchema } from '../../types/partSchemas.js';
import { creditOf } from './experienceAnswerRows.js';
import { resolveExperienceScope } from './experienceScope.js';
import { sharesAWholeSql } from './partWriter.js';
import { listingsOfRecords } from '../../db/listingWriter.js';
import { lineDates, siteJoinedOf } from './partListingDates.js';
import { ownPartSql, shownNameSql, standingMergeOntoSql } from '../../db/placeWholes.js';
import { likeParam } from './reviewQueueKeys.js';
import { placeInSentence } from '@tyr/shared/commemorates';

/** How far, in metres, the search offers a place near a whole's parts with no name asked. */
const NEAR_PARTS_M = 1000;
/** How far, in metres, it offers a whole near a place. */
const NEAR_WHOLES_M = 5000;
const MOST_CANDIDATES = 10;

/**
 * Whether `target` lies in the box, in degrees, that holds every point within
 * `metres` of `point`: the index's filter before `ST_DWithin` decides in
 * metres. A degree of latitude is at least 110 km, and a circle of that radius
 * spans more degrees of longitude the nearer it stands to a pole, so the box
 * widens east and west: at the Solovetsky Islands (65°N) 5 km is 0.106° of longitude,
 * where a fixed 0.1° box would leave out a whole 4.7 km away. A box that
 * reaches past ±180° is asked again shifted by a turn of the globe, so a place
 * just west of the antimeridian is found from one just east of it, as on
 * Taveuni in Fiji. Where the radius reaches a pole, every longitude is within
 * it, so the box spans them all: at the South Pole the ceremonial and the
 * geographic markers stand about 100 m apart and any number of degrees east.
 */
function nearBoxSql(target: string, point: string, metres: string): string {
  const degrees = `(${metres}::float8 / 110000)`;
  const latitude = `ST_Y(${point})`;
  // The widest longitude a circle of that radius spans: asin(sin r / cos φ),
  // which grows faster than r / cos φ as the circle nears a pole.
  const eastWest = `CASE WHEN abs(${latitude}) + ${degrees} >= 90 THEN 180`
    + ` ELSE degrees(asin(LEAST(1, sin(radians(${degrees})) / cos(radians(${latitude}))))) END`;
  const box = `ST_Expand(${point}, ${eastWest}, ${degrees})`;
  return `(${target} && ${box} OR ${target} && ST_Translate(${box}, 360, 0) OR ${target} && ST_Translate(${box}, -360, 0))`;
}

/** Who asks, as a statement binds it: the caller's id, and whether the caller is an admin. */
export interface CallerParams { user: '$1' | '$4'; admin: string }

/**
 * The caller's scope reaches the place `alias`, so a word on it is theirs to
 * give: the scope the write asks of both places (`resolveExperienceScope`),
 * asked of a row (`canCurateExperienceSql`).
 */
function inScopeSql(alias: string, { user, admin }: CallerParams): string {
  return `(${admin} OR ${canCurateExperienceSql(user, alias)})`;
}

/**
 * The places a caller may be shown on these sections, over the experience
 * `alias`: one a reader is offered (`placeOrPartOfferedSql`), or one in the
 * caller's scope, as a place read shows a curator an unread place only in
 * scope (ADR-0025). An unread place outside it is left out. The write's
 * refusals name places by the same rule (`partRecordController.ts`).
 */
export function shownToCallerSql(alias: string, caller: CallerParams): string {
  return `(${placeOrPartOfferedSql(alias)} OR ${inScopeSql(alias, caller)})`;
}

/**
 * The place `o` is offered to the place `e` as a part because Wikidata names
 * it among `e`'s parts, as the series check read them onto its question `q`
 * (`offered_ids`), and the caller may be shown it, and no curator keeps it out
 * of `e`: what the series card offers a group (`seriesQuestions.ts`) and what
 * a confirmed series's *Parts* section offers, one read so the two never
 * disagree. A curator's route reads no workbench table (ADR-0124): the read is
 * the check's, kept on the question.
 */
export function wikidataPartsOfferedSql(q: string, e: string, o: string, caller: CallerParams): string {
  return `${o}.id = ANY(${q}.offered_ids) AND ${o}.merged_into_id IS NULL AND ${shownToCallerSql(o, caller)}
    AND NOT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} kept
                     WHERE kept.source_id = ${CURATOR_SOURCE_ID} AND kept.whole_id = ${e}.id
                       AND kept.experience_id = ${o}.id AND kept.admission = 'refused')`;
}

/**
 * A place as a row shows it, read off `experiences` under `alias`, on the card
 * of the place `onScreen` (an id expression): named as a row of its own names
 * it (`shownNameSql`), so a cast reads "Maman (London)" beside another whole
 * and "London" among its own work's parts.
 */
export function partPlaceSql(alias: string, onScreen: string): string {
  return `json_build_object(
    'id', ${alias}.id, 'name', ${shownNameSql(alias, onScreen)}, 'subtitle', ${alias}.subtitle,
    'kind_name', (SELECT kd.name FROM ${MEMBERSHIPS} own JOIN ${KINDS} kd ON kd.id = own.kind_id
                   WHERE own.experience_id = ${alias}.id ORDER BY kd.display_priority, kd.id LIMIT 1),
    'waiting', ${placeHoldsKindSql(`${alias}.id`)} AND NOT ${placeOfferedSql(alias)},
    'image_url', ${alias}.image_url, 'image_credit', ${alias}.metadata->'imageCredit',
    'longitude', ST_X(${alias}.pin), 'latitude', ST_Y(${alias}.pin))`;
}

export interface PartPlaceRow {
  id: number;
  name: string;
  subtitle: string | null;
  kind_name: string | null;
  waiting: boolean;
  image_url: string | null;
  image_credit: Parameters<typeof creditOf>[0];
  longitude: number | null;
  latitude: number | null;
}

export function placeOf(row: PartPlaceRow): PlaceParts['parts'][number]['place'] {
  return { ...row, image_credit: creditOf(row.image_credit) };
}

async function requirePlaceScope(id: number, caller: Express.User): Promise<string> {
  const found = await pool.query<{ name: string }>('SELECT name FROM experiences WHERE id = $1', [id]);
  if (found.rowCount === 0) throw notFound('Experience not found');
  const { permitted } = await resolveExperienceScope(caller.id, caller.role, id, 'place');
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);
  return found.rows[0].name;
}

/** What stood before or after a place is said on both cards, so nothing is offered to pick for one no reader is shown (#3022). */
async function requireOffered(id: number, name: string): Promise<void> {
  const offered = await pool.query(`SELECT 1 FROM experiences e WHERE e.id = $1 AND ${placeOrPartOfferedSql('e')}`, [id]);
  if (offered.rowCount === 0) throw createError(`${placeInSentence(name, 'start')} is not shown to readers yet. Publish it first.`, 409);
}

interface PairRow {
  side: 'part' | 'whole';
  place: PartPlaceRow;
  in_scope: boolean;
  standing: boolean;
  list: { recordId: number; reference: string; name: string | null } | null;
  statement: boolean;
  admission: 'admitted' | 'refused' | null;
  answered_at: Date | null;
  last_curator: number | null;
  note: string | null;
}

export async function listPlaceParts(
  { params: { id }, caller }: { params: z.output<typeof idParamSchema>; caller: Express.User },
): Promise<PlaceParts> {
  const name = await requirePlaceScope(id, caller);
  const facts = await pool.query<{
    in_kind: boolean; merged_onto: boolean; series: boolean; eligible: number[] | null;
    certified: boolean; proposed: number | null; omitted: string[];
  }>(
    `SELECT ${shownByPartsSql('e')}
              AND EXISTS (SELECT 1 FROM ${MEMBERSHIPS} own WHERE own.experience_id = $1 AND ${kindRecordSql('own')}) AS in_kind,
            ${shownByPartsSql('e')} AND ${standingMergeOntoSql('$1')} AS merged_onto,
            ${confirmedSeriesSql('e')} AS series,
            certifiable_members(e.id) AS eligible,
            EXISTS (SELECT 1 FROM group_certifications c WHERE c.whole_id = e.id) AS certified,
            (SELECT q.parts FROM experience_series_proposals q WHERE q.experience_id = e.id) AS proposed,
            ARRAY(SELECT COALESCE(a.label, a.item)
                    FROM experience_series_proposals q
                    CROSS JOIN LATERAL jsonb_to_recordset(q.named_parts) a(item text, label text, aliases text[])
                   WHERE q.experience_id = e.id AND a.item IS NOT NULL AND NOT EXISTS (
                     SELECT 1 FROM place_identifiers pi JOIN experience_parts p ON p.part_id = pi.experience_id
                      WHERE p.whole_id = e.id AND pi.identifies AND pi.scheme = 'wikidata'
                        AND pi.value = ANY(array_prepend(a.item, a.aliases)))
                   ORDER BY a.item) AS omitted
       FROM experiences e WHERE e.id = $1`,
    [id],
  );
  // Every pair a record names, from either end, a place's record of itself
  // aside; a pair stands when the relation does, and is kept out otherwise.
  // $1 is the caller, as the scope's prelude and the per-row forms read it.
  const asked: CallerParams = { user: '$1', admin: '$3::boolean' };
  const pairs = await pool.query<PairRow>(
    `${CURATOR_SCOPED_REGIONS_CTE}, pairs AS (
       SELECT DISTINCT 'part' AS side, rec.whole_id, rec.experience_id AS part_id FROM ${MEMBERSHIPS} rec
        WHERE rec.whole_id = $2 AND rec.experience_id <> $2
       UNION
       SELECT DISTINCT 'whole', rec.whole_id, rec.experience_id FROM ${MEMBERSHIPS} rec
        WHERE rec.experience_id = $2 AND rec.whole_id IS NOT NULL AND rec.whole_id <> $2
     )
     SELECT p.side, ${partPlaceSql('other', '$2')} AS place, ${inScopeSql('other', asked)} AS in_scope,
            EXISTS (SELECT 1 FROM experience_parts prt WHERE prt.whole_id = p.whole_id AND prt.part_id = p.part_id) AS standing,
            (SELECT json_build_object('recordId', line.id, 'reference', line.external_id,
                      'name', CASE WHEN line.reported_name IS DISTINCT FROM
                                      (SELECT part_name.name FROM experiences part_name WHERE part_name.id = p.part_id)
                                    THEN line.reported_name END)
               FROM ${MEMBERSHIPS} line
              WHERE line.source_id = ${COMPONENT_SOURCE_ID} AND line.whole_id = p.whole_id AND line.experience_id = p.part_id
              LIMIT 1) AS list,
            EXISTS (SELECT 1 FROM ${MEMBERSHIPS} said JOIN experience_sources s ON s.id = said.source_id
                     WHERE said.whole_id = p.whole_id AND said.experience_id = p.part_id
                       AND s.id_scheme = 'wikidata-statement') AS statement,
            word.admission, said_last.at AS answered_at,
            -- The note as the place's own history shows it to the caller: a row
            -- naming a region outside a region-scoped caller's reads as none.
            CASE WHEN said_last.visible THEN said_last.curator_id END AS last_curator,
            CASE WHEN said_last.visible THEN said_last.note END AS note
       FROM pairs p
       JOIN experiences other ON other.id = CASE p.side WHEN 'part' THEN p.part_id ELSE p.whole_id END
       LEFT JOIN ${MEMBERSHIPS} word
         ON word.source_id = ${CURATOR_SOURCE_ID} AND word.whole_id = p.whole_id AND word.experience_id = p.part_id
       -- The curator's last word on the pair, read off this place's own
       -- history, where it stands as on the other place's, under the curation
       -- log's own rule for a row (curationLogController.ts).
       LEFT JOIN LATERAL (
         SELECT l.created_at AS at, l.curator_id, NULLIF(l.details->>'note', '') AS note,
                ($3::boolean OR ${CURATOR_PLACE_SCOPE_EXISTS} OR l.region_id IS NULL
                 OR l.region_id IN (SELECT id FROM curator_scoped_regions)) AS visible
           FROM experience_curation_log l
          WHERE l.experience_id = $2 AND l.action IN ('part_added', 'part_taken_out', 'part_put_back', 'part_replaced')
            AND l.details->>'wholeId' = p.whole_id::text
            -- A moved list line's word is written on the place the line left (#2527),
            -- and an Undo's restored word on the place the line comes back to.
            AND p.part_id::text IN (l.details->>'partId', l.details->>'fromId',
                                    CASE WHEN l.details->>'undoes' IS NOT NULL THEN l.details->>'toId' END)
          ORDER BY l.id DESC LIMIT 1) said_last ON word.id IS NOT NULL
      WHERE ${shownToCallerSql('other', asked)}
      ORDER BY p.side, standing DESC, other.name, other.id`,
    [caller.id, id, caller.role === 'admin'],
  );
  const dates = await datesOfLines(pairs.rows, id);
  const rowOf = (row: PairRow): PlaceParts['parts'][number] => ({
    place: placeOf(row.place),
    in_scope: row.in_scope,
    standing: row.standing,
    list: row.list && { reference: row.list.reference, name: row.list.name, dates: dates.get(row.list.recordId)! },
    statement: row.statement,
    curator: row.admission === null ? null : {
      admission: row.admission,
      answered_at: row.answered_at?.toISOString() ?? null,
      by_you: row.last_curator === caller.id,
      note: row.note,
    },
  });
  const { series, eligible, certified, proposed, omitted } = facts.rows[0];
  const parts = pairs.rows.filter(row => row.side === 'part').map(rowOf);
  const standing = new Set(parts.filter(row => row.standing).map(row => row.place.id));
  return {
    experienceId: id,
    name,
    in_kind: facts.rows[0].in_kind,
    merged_onto: facts.rows[0].merged_onto,
    parts,
    ...(eligible && eligible.length === standing.size && eligible.every(member => standing.has(member))
      ? { certification: { certified, proposed, omitted } } : {}),
    wholes: pairs.rows.filter(row => row.side === 'whole').map(rowOf),
    series,
    offered: series ? await offeredParts(id, caller) : [],
  };
}

/** When each row's list line was on the World Heritage List, by the line's record (#2662): the place's own parts share one site. */
async function datesOfLines(rows: readonly PairRow[], id: number): Promise<Map<number, ListLineDates>> {
  const lines = rows.flatMap((row) => (row.list ? [{ recordId: row.list.recordId, siteId: row.side === 'part' ? id : row.place.id }] : []));
  if (lines.length === 0) return new Map();
  const listings = await listingsOfRecords(pool, lines.map((line) => line.recordId));
  const sites = [...new Set(lines.map((line) => line.siteId))];
  const joined = new Map(await Promise.all(sites.map(async (site) => [site, await siteJoinedOf(pool, site)] as const)));
  return new Map(lines.map(({ recordId, siteId }) => [recordId, lineDates(listings.get(recordId) ?? [], joined.get(siteId) ?? null)]));
}

/**
 * The places a confirmed series is offered as its parts (above), asked only of
 * one: those no record makes a part of it or keeps out of it yet, by name. One the chain rule refuses as a
 * loop says so; one too deep is refused by the add, with its chain.
 */
async function offeredParts(id: number, caller: Express.User): Promise<PartCandidates['candidates']> {
  const asked: CallerParams = { user: '$1', admin: '$3::boolean' };
  const read = await pool.query<CandidateRow>(
    `${CURATOR_SCOPED_REGIONS_CTE}
     SELECT ${partPlaceSql('o', '$2::int')} AS place, NULL::int AS distance_m, NULL::text AS near_name,
            CASE WHEN (SELECT walk.refusal FROM part_chain_refusal($2::int, o.id) AS walk) = 'loop' THEN 'loop'
                 WHEN NOT ${inScopeSql('o', asked)} THEN 'scope' END AS taken,
            false AS kept_out, ${alsoPartOfSql('o', '$2::int', asked)} AS also_part_of, true AS named_part
       FROM experience_series_proposals q
       JOIN experiences e ON e.id = q.experience_id
       JOIN experiences o ON ${wikidataPartsOfferedSql('q', 'e', 'o', asked)}
      WHERE q.experience_id = $2::int
        AND NOT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} pair WHERE pair.whole_id = $2::int AND pair.experience_id = o.id)
      ORDER BY o.name, o.id`,
    [caller.id, id, caller.role === 'admin'],
  );
  return read.rows.map(candidateOf);
}

/** Why the candidate `c` of a search for the place `$1` cannot be chosen, as SQL: null where it can. */
function takenSql(role: z.output<typeof partCandidatesQuerySchema>['role'], already: string, asked: CallerParams): string {
  // Offered to readers but outside the caller's scope: the write asks the
  // caller's scope over both places, so it cannot be chosen.
  const outside = `WHEN NOT ${inScopeSql('c', asked)} THEN 'scope'`;
  if (role === 'stead') {
    // The place in this one's stead (#3022): both cards name the other, so each is a place readers are shown.
    return `CASE WHEN c.id = $1 THEN 'self' WHEN ${already} THEN 'already' ${outside}
                 WHEN NOT ${placeOrPartOfferedSql('c')} THEN 'waiting' END`;
  }
  if (role === 'same') {
    // The place the series answer merges with (#2126): what the merge refuses is
    // said before it is chosen (`mergePlaces`, `partsBarMerge`): a serial object
    // (`place_is_whole()`), a whole or a part of the place at some level, a part
    // of a whole the place is a part of too, and one in a kind the place stands
    // in, which one place cannot hold twice.
    return `CASE WHEN c.id = $1 THEN 'self'
                 WHEN place_is_whole(c.id) THEN 'whole'
                 WHEN ${ownPartSql('$1', 'c.id')} THEN 'loop'
                 WHEN ${sharesAWholeSql('$1', 'c.id')} THEN 'one-whole'
                 WHEN EXISTS (SELECT 1 FROM ${MEMBERSHIPS} theirs JOIN ${MEMBERSHIPS} own ON own.kind_id = theirs.kind_id
                               WHERE theirs.experience_id = c.id AND own.experience_id = $1) THEN 'kind'
                 ${outside} END`;
  }
  return `CASE WHEN c.id = $1 THEN 'self'
               WHEN ${already} THEN 'already'
               WHEN c.id IN (SELECT id FROM related) THEN 'loop'
               ${outside} END`;
}

/** Another whole the candidate `c` is a part of, besides the place `self`, that the caller may be shown. */
function alsoPartOfSql(c: string, self: string, asked: CallerParams): string {
  return `(SELECT other.name FROM experience_parts prt JOIN experiences other ON other.id = prt.whole_id
            WHERE prt.part_id = ${c}.id AND prt.whole_id <> ${self} AND ${shownToCallerSql('other', asked)}
            ORDER BY other.name LIMIT 1)`;
}

function candidateOf(row: CandidateRow): PartCandidates['candidates'][number] {
  return {
    place: placeOf(row.place),
    distance_m: row.distance_m,
    near_name: row.near_name,
    taken: row.taken,
    kept_out: row.kept_out,
    also_part_of: row.also_part_of,
    named_part: row.named_part,
  };
}

interface CandidateRow {
  place: PartPlaceRow;
  distance_m: number | null;
  near_name: string | null;
  taken: PartCandidates['candidates'][number]['taken'];
  kept_out: boolean;
  also_part_of: string | null;
  named_part: boolean;
}

export async function findPartCandidates(
  { params: { id }, query: { role, q }, caller }: {
    params: z.output<typeof idParamSchema>;
    query: z.output<typeof partCandidatesQuerySchema>;
    caller: Express.User;
  },
): Promise<PartCandidates> {
  const name = await requirePlaceScope(id, caller);
  if (role === 'stead') await requireOffered(id, name);
  const asPart = role !== 'whole';
  // The two searches for a place that becomes no part: nothing is said of parts there.
  const besidesParts = role === 'same' || role === 'stead';
  // The whole and the part of each candidate pair, as SQL over the place ($1)
  // and the candidate (c.id).
  const [whole, part] = asPart ? ['$1::int', 'c.id'] : ['c.id', '$1::int'];
  // What makes a candidate taken already: the pair stands; for a list line's
  // new place (#2527), the candidate holds a line of the list, since a part
  // that holds none (a part by a statement or a curator's word) may take one.
  // A place is never a part of the place it is the same place as: nothing is taken already.
  let already = `EXISTS (SELECT 1 FROM experience_parts prt WHERE prt.whole_id = ${whole} AND prt.part_id = ${part})`;
  if (role === 'line') {
    already = `EXISTS (SELECT 1 FROM ${MEMBERSHIPS} ln WHERE ln.whole_id = $1 AND ln.experience_id = c.id AND ${componentRecordSql('ln')})`;
  } else if (role === 'same') {
    already = 'FALSE';
  } else if (role === 'stead') {
    already = `EXISTS (SELECT 1 FROM experience_relations rel WHERE rel.relation = 'replaced_by' AND rel.state = 'standing'
                         AND (rel.from_id, rel.to_id) IN (($1::int, c.id), (c.id, $1::int)))`;
  }
  // $4 is the caller, $6 whether the caller is an admin.
  const asked: CallerParams = { user: '$4', admin: '$6::boolean' };
  const taken = takenSql(role, already, asked);
  const result = await pool.query<CandidateRow>(
    `WITH RECURSIVE anchors AS (
       -- What a distance is measured from: the whole's parts the caller may be
       -- shown, or the place itself where there is none. A part the caller may
       -- not see is neither named nor measured from, since a distance to it
       -- would place it. A dispersed whole holds no point (ADR-0210): looking
       -- for a whole of its own, it is measured from its parts too, as the
       -- place itself, which no row names.
       SELECT a.pin AS location, CASE WHEN $2::boolean THEN a.name END AS name
         FROM experience_parts prt JOIN experiences a ON a.id = prt.part_id
        WHERE prt.whole_id = $1 AND ${hasPinSql('a')} AND ${shownToCallerSql('a', asked)}
          AND ($2::boolean OR EXISTS (SELECT 1 FROM experiences self WHERE self.id = $1 AND NOT ${hasPinSql('self')}))
       UNION ALL
       SELECT self.pin, NULL FROM experiences self
        WHERE self.id = $1 AND ${hasPinSql('self')}
          -- A part with no point (a dispersed whole) measures nothing, so a
          -- whole whose shown parts are all such stands at its own point.
          AND NOT ($2::boolean AND EXISTS (SELECT 1 FROM experience_parts prt JOIN experiences shown ON shown.id = prt.part_id
                                            WHERE prt.whole_id = $1 AND ${hasPinSql('shown')}
                                              AND ${shownToCallerSql('shown', asked)}))
     ), related AS (
       -- The place's wholes, at every level, for a part's search; its parts,
       -- at every level, for a whole's: choosing one would close a loop.
       SELECT $1::int AS id, 0 AS depth
       UNION
       SELECT CASE WHEN $2::boolean THEN prt.whole_id ELSE prt.part_id END, r.depth + 1
         FROM experience_parts prt JOIN related r
           ON r.id = CASE WHEN $2::boolean THEN prt.part_id ELSE prt.whole_id END
        WHERE r.depth < 8
     ), found AS (
       SELECT c.id, near.distance_m, near.name AS near_name
         FROM experiences c
         -- The part nearest in metres: an order in degrees would name another
         -- at a high latitude, where a degree east is shorter than one north.
         -- A dispersed whole holds no point (ADR-0210), and is where its parts
         -- the caller may be shown are. A place asked for by name is offered
         -- with no distance where nothing gives one: a dispersed whole none of
         -- whose parts the caller may see stands at no point.
         LEFT JOIN LATERAL (
           SELECT ST_Distance(at.pin::geography, a.location::geography) AS distance_m, a.name
             FROM anchors a
             CROSS JOIN (SELECT c.pin WHERE ${hasPinSql('c')}
                         UNION ALL
                         SELECT cp_part.pin FROM experience_parts cp JOIN experiences cp_part ON cp_part.id = cp.part_id
                          WHERE NOT ${hasPinSql('c')} AND cp.whole_id = c.id AND ${hasPinSql('cp_part')}
                            AND ${shownToCallerSql('cp_part', asked)}) at
            ORDER BY 1 LIMIT 1) near ON true
        WHERE c.merged_into_id IS NULL AND (${hasPinSql('c')} OR ${shownByPartsSql('c')})
          AND EXISTS (SELECT 1 FROM ${MEMBERSHIPS} held WHERE held.experience_id = c.id)
          AND CASE WHEN $3::text IS NOT NULL THEN c.name ILIKE $3
                   ELSE c.id <> $1
                        AND NOT ${already}
                        -- Driven from the anchors through the location index: a whole of 420
                        -- parts would otherwise test every place against every part.
                        AND c.id IN (SELECT near_c.id FROM anchors a JOIN experiences near_c
                                       ON ${nearBoxSql('near_c.pin', 'a.location', '$5')}
                                      AND ST_DWithin(near_c.pin::geography, a.location::geography, $5)
                                     UNION
                                     -- A dispersed whole near by its parts, in either search (a serial
                                     -- site nests under another whole, #2126): by the parts its distance
                                     -- is measured from, the ones the caller may be shown. A container
                                     -- is measured from its own point.
                                     SELECT near_w.whole_id FROM anchors a JOIN experiences near_p
                                       ON ${nearBoxSql('near_p.pin', 'a.location', '$5')}
                                      AND ST_DWithin(near_p.pin::geography, a.location::geography, $5)
                                     JOIN experience_parts near_w ON near_w.part_id = near_p.id
                                     JOIN experiences near_whole ON near_whole.id = near_w.whole_id AND NOT ${hasPinSql('near_whole')}
                                     WHERE ${shownToCallerSql('near_p', asked)})
                        AND ($2::boolean OR EXISTS (SELECT 1 FROM experience_parts prt WHERE prt.whole_id = c.id)) END
          -- A place no reader is offered is a candidate only in the caller's
          -- scope, before the limit, so a left-out one takes no slot.
          AND ${shownToCallerSql('c', asked)}
        ORDER BY near.distance_m NULLS LAST, c.name, c.id
        LIMIT ${MOST_CANDIDATES}
     )
     SELECT ${partPlaceSql('c', '$1')} AS place,
            round(f.distance_m)::int AS distance_m, f.near_name, ${taken} AS taken,
            ${besidesParts ? 'false' : `EXISTS (SELECT 1 FROM ${MEMBERSHIPS} word
                     WHERE word.source_id = ${CURATOR_SOURCE_ID} AND word.admission = 'refused'
                       AND word.whole_id = ${whole} AND word.experience_id = ${part})`} AS kept_out,
            CASE WHEN $2::boolean AND $7::boolean THEN ${alsoPartOfSql('c', '$1', asked)} END AS also_part_of,
            -- Wikidata names it among the place's parts, as the series check read them.
            $2::boolean AND EXISTS (SELECT 1 FROM experience_series_proposals sq
                                     WHERE sq.experience_id = $1 AND c.id = ANY(sq.offered_ids)) AS named_part
       FROM found f JOIN experiences c ON c.id = f.id
      ORDER BY f.distance_m NULLS LAST, c.name, c.id`,
    [id, asPart, q ? likeParam(q) : null, caller.id, asPart ? NEAR_PARTS_M : NEAR_WHOLES_M, caller.role === 'admin', !besidesParts],
  );
  return { experienceId: id, role, near: !q, candidates: result.rows.map(candidateOf) };
}
