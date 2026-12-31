/**
 * Experience Query Controller
 *
 * Public browsing endpoints: get, search, region counts, kinds.
 */

import type { z } from 'zod/v4';
import type {
  ExperienceDetail, ExperienceKinds, ExperienceSearch, ExperiencesByRegionResponse, NotYetExperience, RegionExperienceCounts,
  PlacedRegion,
} from '../../api/responses/experiences.js';
import { pool } from '../../db/index.js';
import { placeSubjectLines } from '../../db/subjectWriter.js';
import { placeMakers } from '../../db/makerWriter.js';
import { websitesSql } from '../../db/websiteWriter.js';
import type { ExperienceKindsRow } from '../../db/schema.generated.js';
import {
  hasPinSql,
  readableByIdSql,
  lifecycleSelectSql,
  readerRegionMembershipSql,
  yearDaysSql,
} from '../../db/readerPredicates.js';
import { placementsOnDaysSql } from '../../db/pastPositions.js';
import { readerPositionSql } from '../../db/placePins.js';
import {
  descriptionAdaptedSql, descriptionSourceSql, FAME, KINDS, MEMBERSHIPS, noLongerSql, placeKindsSql, placeListedTodaySql,
  placeNoLongerSql, placeOfferedSql, placeShownSql, rowKindJoinSql, rowKindSelectSql,
} from '../../db/membership.js';
import { parseBbox, type Bbox } from '../../db/bboxEnvelopes.js';
import { TODAY } from '../../db/readDays.js';
import { namingLivesSql } from '../../db/lifePlaceNames.js';
import { shownNameSql, wholeOfSql } from '../../db/placeWholes.js';
import { claimedSql } from '../../db/claims.js';
import { shownOutlineSql } from '../../db/shownOutline.js';
import { inscribedYearSql } from '../../db/inscription.js';
import { countedMembershipSql, countedMembershipsSql, kindCountSql } from './experienceCounts.js';
import { buildRegionQueries } from './experienceRegionQuery.js';
import { regionWorksTotal } from './regionWorksController.js';
import { noLongerMarkSql, noLongerQuery } from './noLongerSection.js';
import { marksOf, marksOfPlace, partTimesOfPlace, withMarks } from './closureMarks.js';
import { placeTimeSql } from './placeTime.js';
import { shownAddressSql } from './shownAddress.js';
import { regionTailCountsQuery } from './experienceTailQuery.js';
import { maySeeUnreadExperience, seesRejectedIn } from './experienceScope.js';
import { placementNotRejectedSql, readerRegionsJsonSql } from './readerRegions.js';
import { withDangerFields } from './experienceDanger.js';
import {
  experienceDetailOf, experienceOf, noLongerOf, notYetOf, searchResultOf, withoutCard,
  type ExperienceDetailRow, type ExperienceListRow, type NoLongerRow, type NotYetRow, type SearchRow,
} from './experienceAnswerRows.js';
import { notFound } from '../../middleware/errorHandler.js';
import type {
  experienceRegionCountsQuerySchema, experienceSearchQuerySchema, experiencesByRegionQuerySchema,
  idParamSchema, regionIdParamSchema,
} from '../../types/index.js';
import { castMuseumsJsonSql } from './castLinks.js';
import { castGroupSql, countedWholeSql, leafCountSql } from '../../db/visits.js';
import { holdsWithinJsonSql, liesWithinJsonSql, squareSql } from './liesWithinRead.js';
import { listedPortraits, withPortraits } from './personPortraits.js';
import { notWithinScope } from './liesWithinController.js';
import { replacedByJsonSql, replacesJsonSql } from './successorRead.js';
import { joinedListsOf } from './partListingDates.js';
import { placeLeafRegionNamesSql } from '../../db/placeRegionNames.js';

/**
 * Get single experience by ID
 * GET /api/experiences/:id
 *
 * optionalAuth: a place no membership offers answers 404 — refused (ADR-0024)
 * or unread (ADR-0025) — unless the caller's scope reaches it
 * (`maySeeUnreadExperience` below), which serves a curator either (ADR-0222). Before this
 * row/no-row question is even reached, its region/world-view assignments are
 * filtered by visibility separately — admins see every assignment, everyone
 * else only assignments whose world view is both active and public. The
 * predicate matches `getWorldViews` (worldViewCrud.ts) exactly so the two
 * cannot drift apart.
 */
export async function getExperience(
  { params: { id }, caller }: { params: z.output<typeof idParamSchema>; caller: Express.User | undefined },
): Promise<ExperienceDetail> {
  const detail = await readExperience(id, caller);
  if (detail) return detail;
  // The address of a place a merge folded into another answers with the
  // surviving place's card (ADR-0046 decision 5, ADR-0086): the folded row
  // keeps no membership, so it is never a row of its own here, and the
  // answer's id tells the client which place it now is. Asked only on a miss,
  // so a place nobody merged costs nothing more.
  const survivor = await survivorOf(id);
  const merged = survivor === null ? null : await readExperience(survivor, caller);
  if (merged) return merged;
  throw notFound('Experience not found');
}

/**
 * The place a merge folded `id` into, followed down a chain of merges to the
 * one that stands; null for a place no merge folded. A merge refuses a place
 * already folded (`lockTwoExperiences`), so the chain has no cycle; the depth
 * bound is there so a row written by hand cannot make one spin.
 */
async function survivorOf(id: number): Promise<number | null> {
  const result = await pool.query<{ id: number }>(`
    WITH RECURSIVE chain AS (
      SELECT id, merged_into_id, 0 AS depth FROM experiences WHERE id = $1
      UNION ALL
      SELECT e.id, e.merged_into_id, chain.depth + 1
      FROM experiences e JOIN chain ON e.id = chain.merged_into_id
      WHERE chain.depth < 16
    )
    SELECT id FROM chain WHERE merged_into_id IS NULL AND depth > 0
  `, [id]);
  return result.rows[0]?.id ?? null;
}

async function readExperience(id: number, caller: Express.User | undefined): Promise<ExperienceDetail | null> {
  const isAdmin = caller?.role === 'admin';
  // Resolved before the row is fetched, because it has to be a parameter
  // inside that query's WHERE — see `maySeeUnreadExperience` for why this is
  // the one place the pending gate opens (ADR-0025).
  const maySeeUnread = await maySeeUnreadExperience(caller?.id, caller?.role, id);

  const result = await pool.query<ExperienceDetailRow>(`
    SELECT
      e.id,
      src.source_id,
      src.external_id,
      e.name,
      e.name_local,
      e.subtitle,
      e.description,
      ${descriptionSourceSql('e')} AS description_source,
      ${descriptionAdaptedSql('e')} AS description_adapted,
      -- The type within the kind the row is shown under: the membership's (ADR-0084),
      -- or for a part with no kind of its own its whole's (ADR-0100 decision 2).
      COALESCE(m.type, wm.type) AS type,
      -- No tags: labels the import derives from facts the row already carries by
      -- name, rendered by nothing, and since #570 written past the curation gate
      -- -- which they can be only while no reader-facing read returns them.
      -- Where it is, by placement: what a curator's place line says (ADR-0232 decision 5).
      ${placeLeafRegionNamesSql('e.id')} AS leaf_region_names,
      e.article_name,
      e.image_url,
      e.metadata,
      ${websitesSql('e')} AS websites,
      e.metadata->'imageCredit' AS image_credit,
      ${claimedSql('e', 'metadata.inscription')} AS inscription_typed,
      ${shownAddressSql('e')},
      -- The inscription's year is the World Heritage kind's, shown while its
      -- membership stands (#2068).
      ${inscribedYearSql('e')} AS date_inscribed,
      e.created_at,
      e.updated_at,
      ${lifecycleSelectSql()},
      ${readerPositionSql('e', '$2')},
      -- The place's ground, as place_ground() derives it (ADR-0218 decision 5).
      e.shape,
      CASE WHEN ${hasPinSql('e')} THEN json_build_array(ST_X(e.pin), ST_Y(e.pin)) END AS pin,
      e.extent,
      e.shape_min_zoom,
      -- What set the shape, the rule shape_rule() says decided it (ADR-0218 decision 3, ADR-0255).
      ruled.decided_by AS shape_by,
      e.path IS NOT NULL AS holds_line,
      -- Stored whole, cut on the way out. An OSM relation traced finely enough
      -- can carry tens of thousands of vertices, which is a megabyte of JSON
      -- for an outline drawn two pixels wide — so what the catalogue holds is
      -- what OpenStreetMap drew, and what a browser is asked to draw is what a
      -- browser can draw. 0.0002° is about 20 m at the equator: invisible at
      -- any zoom that shows a whole site, and PreserveTopology so the result is
      -- still a valid polygon rather than a self-crossing one. An outline of one
      -- piece comes out of it a Polygon, and the answer declares a MultiPolygon,
      -- as the column is: ST_Multi keeps it one (#3708).
      --
      -- The threshold is a count rather than a byte size because vertices are
      -- what cost the renderer, and it is asked of the stored geometry so a
      -- small extent is handed over untouched.
      --
      -- 5,000 is headroom rather than a measured ceiling: a town's square or a
      -- temple stays far below it, and a lake or a national park, Baikal or the
      -- Serengeti, is over it.
      ST_AsGeoJSON(CASE WHEN ST_NPoints(e.boundary) > 5000
                        THEN ST_Multi(ST_SimplifyPreserveTopology(e.boundary, 0.0002))
                        ELSE e.boundary END)::json as boundary_geojson,
      e.area_km2,
      -- Whose outline it is, for its credit, and whether a curator spoke of it (ADR-0354).
      ${shownOutlineSql('e')} AS outline,
      ${claimedSql('e', 'boundary')} AS outline_claimed,
      COALESCE(m.kind_id, wm.kind_id) AS kind_id,
      COALESCE(k.name, wk.name) AS kind_name,
      COALESCE(k.display_priority, wk.display_priority) AS kind_priority,
      -- The site a part belongs to, whose card opens it as its part (ADR-0100).
      pw.id AS part_of_id,
      pw.name AS part_of_name,
      -- Whether the whole has a "k of N", so the line counts its places (#3073).
      ${countedWholeSql('pw.id')} AS part_of_listed,
      -- How many of the whole's places a reader is shown, while a reader may
      -- be sent to the whole: the part's own card says "Part of … · 3 places"
      -- (#2118), the N of the whole's own count (#3073), so Hagia Sophia's
      -- card names the Historic Areas of Istanbul's four, as the site reads.
      CASE WHEN pw.id IS NOT NULL AND ${placeOfferedSql('pw')} THEN
        COALESCE(${leafCountSql('pw.id')}, 0) END AS part_of_places,
      -- And what a link to the whole is built from (ADR-0042): the kind it is
      -- shown under and the regions it is placed in.
      wm.kind_id AS part_of_kind_id,
      CASE WHEN pw.id IS NOT NULL THEN ${readerRegionsJsonSql('pw.id')} END AS part_of_regions,
      -- A pin of its own: on a whole, the pin a tick on which is the
      -- whole's own visit (#2120).
      ${hasPinSql('e')} AS has_own_pin,
      -- The N of its "k of N": its offered leaves, null on a place with none (ADR-0206).
      ${leafCountSql('e.id')} AS leaf_count,
      -- A work cast more than once, "stands in N places" and seen at any one (ADR-0232 decision 4).
      ${castGroupSql('e.id')} AS cast_group,
      -- And the museums that hold a cast of it as their work (ADR-0355).
      ${castMuseumsJsonSql('e.id')} AS cast_museums,
      -- What lies within what (#2125): the places it stands in, and those standing in it.
      ${liesWithinJsonSql('e')} AS lies_within,
      ${holdsWithinJsonSql('e')} AS holds_within,
      ${squareSql('e.id')} AS square,
      -- What stands where it stood, and what stood where it stands (#3022).
      ${replacedByJsonSql('e')} AS replaced_by,
      ${replacesJsonSql('e')} AS replaces,
      -- Its dates, as the card's dates line writes them (#2649).
      ${placeTimeSql('e')} AS time,
      -- Every kind the place is offered in, none the primary one (#1245).
      ${placeKindsSql('e')} AS kinds,
      -- The lives Famous people's places names it by (ADR-0281).
      ${namingLivesSql('e')} AS naming_lives,
      -- The source of the row's first record, its kinds' before any other, beside
      -- the kind it is shown under: a curator's screen names both (#819). A place
      -- belongs to no source (ADR-0084); a part no kind holds is named by its
      -- line's record in its whole.
      s.name as source_name,
      s.description as source_description
    FROM experiences e
    -- The point shape_rule() tests an outline and a line against: the coordinate, else the reference point.
    CROSS JOIN LATERAL (SELECT COALESCE(e.location, place_reference_point(e.id, e.claimed_location)) AS point) here
    CROSS JOIN LATERAL shape_rule(e.id, e.boundary, e.path, here.point, e.shape, e.shape_pinned_at IS NOT NULL, e.curated_fields) ruled
    ${rowKindJoinSql('e', 'm', 'k', TODAY)}
    LEFT JOIN experiences pw ON pw.id = ${wholeOfSql('e.id')}
    ${rowKindJoinSql('pw', 'wm', 'wk', TODAY)}
    JOIN LATERAL (SELECT first_rec.source_id, first_rec.external_id FROM ${MEMBERSHIPS} first_rec
                   WHERE first_rec.experience_id = e.id
                   ORDER BY first_rec.kind_id IS NULL, first_rec.id LIMIT 1) src ON true
    JOIN experience_sources s ON s.id = src.source_id
    WHERE e.id = $1
      -- A by-id read does not offer a *set* to go through, which is what the
      -- lost predicate protects, but it does still offer somewhere to go
      -- (ADR-0024) -- so a refused row answers a reader 404 rather than a card
      -- for something its kind has turned down. An object judged lost is
      -- deliberately not filtered here and never was: that gap predates this
      -- axis, and closing it would be a separate decision about a different
      -- question.
      -- A curator or admin whose scope reaches this experience is served it
      -- unread (ADR-0025) or refused (ADR-0222), to open its Curate dialog; a
      -- reader is served the place only where a membership offers it, as the
      -- lists serve it (#1275). $2 is read twice: here, and by the
      -- position rule in the select list, so the places a curator is
      -- positioned by are the same rows this gate let them have.
      AND ${readableByIdSql('$2::boolean')}
  `, [id, maySeeUnread]);

  if (result.rows.length === 0) return null;

  // Get assigned regions, filtered to world views visible to this caller.
  const regionsResult = await pool.query<PlacedRegion>(`
    SELECT r.id, r.name, r.world_view_id, wv.name as world_view_name, r.parent_region_id
    FROM experience_regions er
    JOIN regions r ON er.region_id = r.id
    JOIN world_views wv ON r.world_view_id = wv.id
    WHERE er.experience_id = $1
      AND wv.is_active = true
      AND ($2::boolean OR wv.is_public = true)
      -- Named to a reader only where a point they may see put the object there
      -- (#521) and no curator turned the pair down. This list is a claim a
      -- reader acts on — the open place offers each region as somewhere to go
      -- (#3691) — so it has to name the regions whose own lists will hold the
      -- object. A pair turned down is named to nobody. The other half is
      -- relaxed on the same boolean as the row itself, and for the ADR's own
      -- reason: a curator reading a queue item has to be shown where publishing
      -- will put it, which is the one thing an unrelaxed list could never say.
      AND ($3::boolean OR ${readerRegionMembershipSql()})
      AND ${placementNotRejectedSql()}
    ORDER BY wv.name, r.name
  `, [id, isAdmin, maySeeUnread]);

  // A closure in force and a season, those of its named parts, its subject lines, its makers and, on a part of a site,
  // when it joined the List with the site its card names, read by the place's id beside its card (#2649, #3378, #2650,
  // #2651, #3560).
  const partOf = result.rows[0].part_of_id;
  const detail = experienceDetailOf(
    result.rows[0], regionsResult.rows, await marksOfPlace(id), await placeSubjectLines(pool, id), await placeMakers(pool, id),
    await curatedWith(caller, id, [...result.rows[0].lies_within, ...result.rows[0].replaced_by, ...result.rows[0].replaces].map(other => other.id)),
    partOf === null ? null : (await joinedListsOf(pool, partOf, id)).get(id) ?? null,
    await partTimesOfPlace(id),
  );
  return { ...detail, commemorates: await withPortraits(detail.commemorates, { forCurator: maySeeUnread }) };
}

/**
 * The places among `otherIds` the caller curates together with the place `id`
 * (`notWithinScope`, the rule of every endpoint whose answer is said on two
 * places): none for a reader, so a card offers *not within it* (#2842), and
 * the dialog the removal of what replaced a place (#3022), only where it would be taken.
 */
async function curatedWith(
  caller: Express.User | undefined, id: number, otherIds: readonly number[],
): Promise<ReadonlySet<number>> {
  if (caller === undefined || (caller.role !== 'curator' && caller.role !== 'admin')) return new Set();
  const scopes = await Promise.all(otherIds.map(otherId => notWithinScope(caller, id, otherId)));
  return new Set(otherIds.filter((_, index) => scopes[index].permitted));
}

/**
 * Get experiences by region
 * GET /api/experiences/by-region/:regionId
 *
 * Uses optionalAuth: curators see rejected items marked with is_rejected,
 * regular users have them filtered out entirely.
 */
export async function getExperiencesByRegion(
  { params: { regionId }, query: q, caller }: {
    params: z.output<typeof regionIdParamSchema>;
    query: z.output<typeof experiencesByRegionQuerySchema>;
    caller: Express.User | undefined;
  },
): Promise<ExperiencesByRegionResponse> {
  // The number the client asks for, up to the whole region
  // (`WHOLE_REGION_LIMIT`, the schema's ceiling): a region is read whole or
  // truncated after its best known, never paged. The default is 100.
  const { limit, offset } = q;
  // Today's read has no section of what is not yet listed: what a list will
  // name after today is not known.
  const { list } = await readRegionList({
    regionId, limit, offset, caller, kindId: q.kindId,
    bbox: parseBbox(q.bbox) ?? undefined, cards: q.cards,
  });
  return list;
}

/**
 * A region's list, its count, its tail's counts and its sections, today's or
 * as of a past `year` (ADR-0217 decisions 6 and 7): the one read behind the
 * region list and the traveller's own read of it as of a year
 * (`pastListController.ts`). Today's has no section of what is not yet
 * listed, and answers it empty.
 *
 * With `kindId`, one kind's: its places, their count and its sections. A place's
 * row is the same either way. The tail's counts stay every kind's, a few rows
 * the caller picks its kind from.
 *
 * With `bbox`, the places a map drawing that view shows, and their count; the
 * sections and the tail's counts stay the region's.
 *
 * With `cards`, only so many of the places carry what their row is drawn with
 * (`withoutCard`); a section's few rows always do.
 */
export async function readRegionList({ regionId, limit, offset, caller, year, kindId, bbox, cards }: {
  regionId: number;
  limit: number;
  offset: number;
  caller: Express.User | undefined;
  year?: number;
  kindId?: number;
  bbox?: Bbox;
  cards?: number;
}): Promise<{ list: ExperiencesByRegionResponse; notYet: NotYetExperience[] }> {

  const userRole = caller?.role;
  const userId = caller?.id;
  const showRejected = await seesRejectedIn(caller, regionId);

  const curateAs = userRole === 'admin' || userRole === 'curator' ? userRole : undefined;
  const { query, countQuery, params, countParams } = buildRegionQueries({
    regionId, showRejected, limit, offset, userId, curateAs, year, kindId, bbox,
  });
  const section = noLongerQuery({ regionId, userId, curateAs, read: { section: 'no-longer', year }, kindId });
  const notYetSection = year === undefined
    ? undefined
    : noLongerQuery({ regionId, userId, curateAs, read: { section: 'not-yet', year }, kindId });

  const result = await pool.query(query, params);
  // Counted rather than measured: `result.rows.length` is the size of the
  // page, which equals the match count only while nothing is cut off and
  // silently agrees with itself the moment something is, so a region at the
  // ceiling would report a confident, wrong total.
  //
  // Against a real count, `offset + experiences.length < total` says one thing:
  // rows remain beyond this window. What that means is the caller's to decide —
  // truncation for one that started at offset 0 and asked for the whole region,
  // which is both callers today, and plain `hasMore` for one that is paging.
  // The server cannot tell those apart, because the difference is intent rather
  // than response shape.
  // Beside it, what the list leaves out of a crowded city, by kind and type
  // (ADR-0172): the counts the list offers its tail by; and each kind's
  // section of what is no longer there or no longer listed (ADR-0217
  // decision 7), which neither the list nor its count holds; and the page's
  // marks (`marksOf`: its closures, seasons and conditions, a closure and
  // a condition on the year's days as of a past year), by its ids, so the list's own plan
  // does not move (#2649, #3135, #3254).
  // As of a past year, the section of what a list kept outside the
  // catalogue named only later; the tail stays today's (ADR-0172).
  // And the portraits of the people the page names, once each, by their items (ADR-0313).
  // The driver's rows, read as the columns `buildRegionQueries` selects.
  const experiences = result.rows.map(row => {
    const place = experienceOf(withDangerFields(row) as ExperienceListRow);
    return cards !== undefined && row.standing > cards ? withoutCard(place) : place;
  });
  const saysWorks = kindId === undefined && bbox === undefined && offset === 0;
  const [countResult, tailCounts, noLonger, marks, portraits, notYet, worksTotal] = await Promise.all([
    pool.query(countQuery, countParams),
    pool.query<{ kind_id: number; type: string | null; count: number }>(regionTailCountsQuery(), [regionId]),
    pool.query(section.query, section.params),
    marksOf(result.rows.map((row: { id: number }) => row.id), { year }),
    listedPortraits(experiences),
    notYetSection ? pool.query(notYetSection.query, notYetSection.params) : undefined,
    saysWorks ? regionWorksTotal(regionId) : undefined,
  ]);

  // Get region info
  const regionResult = await pool.query<{ id: number; name: string; world_view_name: string }>(`
    SELECT r.id, r.name, wv.name as world_view_name
    FROM regions r
    JOIN world_views wv ON r.world_view_id = wv.id
    WHERE r.id = $1
  `, [regionId]);

  if (regionResult.rows.length === 0) throw notFound('Region not found');

  const region = regionResult.rows[0];
  const list: ExperiencesByRegionResponse = {
    region: { id: region.id, name: region.name, world_view_name: region.world_view_name },
    experiences: withMarks(experiences, marks),
    total: countResult.rows[0].total,
    noLonger: noLonger.rows.map(row => noLongerOf(withDangerFields(row) as NoLongerRow)),
    crowdedOut: tailCounts.rows.map(row => ({ kindId: row.kind_id, type: row.type, count: row.count })),
    ...portraits,
    limit,
    offset,
    ...(worksTotal === undefined ? {} : { worksTotal }),
    ...(curateAs ? { curatesRegion: Boolean(showRejected) } : {}),
  };
  return { list, notYet: (notYet?.rows ?? []).map(row => notYetOf(withDangerFields(row) as NotYetRow)) };
}

/**
 * List the kinds a traveller browses by (ADR-0045 decision 1; #819)
 * GET /api/experiences/kinds
 *
 * A kind is offered only while a source fills it (decision 2): one whose
 * every source an admin has switched off leaves the pills and the group
 * headers, the way the source row's own `is_active` took it off this list
 * when the two were one row.
 */
export async function listKinds(): Promise<ExperienceKinds> {
  const result = await pool.query<Pick<ExperienceKindsRow, 'id' | 'name' | 'display_priority'> & { experience_count: string }>(`
    SELECT
      k.id,
      k.name,
      k.display_priority,
      -- A kind's count is of memberships (ADR-0046 decision 8, #822): the
      -- memberships the kind offers, each once — the same three questions
      -- every list under this heading asks. Without them the API reported 128
      -- art museums where the catalogue offers 101 — the 27 rows the kind's
      -- own rule turned down (#503).
      --
      ${kindCountSql('k.id')} as experience_count
    FROM ${KINDS} k
    WHERE EXISTS (SELECT 1 FROM experience_sources s WHERE s.kind_id = k.id AND s.is_active = true)
    ORDER BY k.display_priority, k.name
  `);

  return result.rows.map(row => ({
    id: row.id,
    name: row.name,
    display_priority: row.display_priority,
    experience_count: row.experience_count,
  }));
}

/** Whether either name of a place, the shown one or its article's title, contains the query. */
const NAME_CONTAINS = '(e.name ILIKE $2 OR COALESCE(e.article_name ILIKE $2, false))';
/** The search's order, over the columns of its `matches`: stated once, since the statement asks it twice. */
const SEARCH_ORDER = 'name_is DESC, name_contains DESC, readers DESC NULLS LAST, relevance DESC, id';

/** Which places a query names: a part of either name, or a name like it. */
const NAME_MATCHES = '(e.name ILIKE $2 OR e.name % $1 OR e.article_name ILIKE $2 OR e.article_name % $1)';
/** A name without its case, accents and punctuation, as the web's `plainName` reads a region's: "Al-Hirah" is "al hirah". */
const plainNameSql = (name: string): string =>
  `btrim(regexp_replace(translate(lower(immutable_unaccent(${name})), $$'’ʻʼʾʿ$$, ''), '[^[:alnum:]]+', ' ', 'g'))`;
/** Whether a name is the query itself, so read. */
const nameIs = (name: string): string => `${plainNameSql(name)} = ${plainNameSql('$1')}`;
/** The same for a query of two letters. The length first: it is the cheap half. */
const nameIsWhole = (name: string): string => `(length(${name}) <= 2 AND ${nameIs(name)})`;
const NAME_IS_WHOLE = `(${nameIsWhole('e.name')} OR ${nameIsWhole('e.article_name')})`;

/**
 * Whether a query is two letters of an alphabet, Latin, Greek or Cyrillic: the
 * start of a word, held by up to a third of all names, unless it is the whole name,
 * as Ur is (#3766). Two characters of another writing are often a word.
 */
const isTwoLetters = (query: string): boolean =>
  /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]{2}$/u.test(query);

/**
 * Search experiences by name: the shown one, and the title of the place's
 * English article
 * GET /api/experiences/search
 *
 * Answers about the whole catalogue, and says of each answer where it can be
 * opened: `regions` carries the regions that name the object to a reader, in
 * every world view a visitor may see, most specific first. The visitor's search
 * (#592) opens a result at its region in the world view the reader is already
 * in and offers the rest without a link, rather than hiding them — a catalogue
 * that holds the Great Barrier Reef must not answer "no results" for it because
 * no region has claimed it yet (#469, #470).
 */
export async function searchExperiences(
  { query: { q: query, limit } }: { query: z.output<typeof experienceSearchQuerySchema> },
): Promise<ExperienceSearch> {
  const typed = query.trim().normalize('NFC');
  const whole = isTwoLetters(typed);
  const result = await pool.query<SearchRow>(`
    -- The match and its LIMIT first, the region context after it. A scalar
    -- subquery in the select list of the matching query would be carried
    -- through the sort, so the placement lookup would run for every row whose
    -- name matched rather than for the twenty that are returned.
    WITH matches AS (
      SELECT
        e.id,
        e.name,
        e.description,
        ${descriptionSourceSql('e')} AS description_source,
        ${descriptionAdaptedSql('e')} AS description_adapted,
        em.type,
        -- The kind, off the row's membership (#819). Its own aliases, since
        -- m outside is this CTE.
        ${rowKindSelectSql('em', 'ek')},
        e.image_url,
        -- Beside the picture here too. The curator's "search and assign" dialog
        -- draws each result's photograph at 40 px, and a small picture is still
        -- the picture being shown. The visitor's search draws none, so the
        -- field travels for the one caller that does.
        e.metadata->'imageCredit' as image_credit,
        ${lifecycleSelectSql('e')},
        ${readerPositionSql('e')},
        greatest(similarity(e.name, $1), similarity(e.article_name, $1)) as relevance,
        -- The second name, where it is what answers the query (#3476): the row says it, or a reader who typed
        -- "Sagrada Família" sees no reason for the Basilica and Expiatory Church of the Holy Family.
        CASE WHEN ${whole ? `NOT ${nameIsWhole('e.name')}` : 'NOT e.name ILIKE $2 AND (e.article_name ILIKE $2 OR NOT e.name % $1)'}
             THEN e.article_name END AS also_called,
        -- In a crowded city's tail (ADR-0172): found, never counted, so the
        -- answer says so rather than leading to a list that does not hold it.
        ${placeListedTodaySql('e')} AND NOT ${placeShownSql('e', TODAY)} AS in_tail,
        -- Found only in a kind's section (ADR-0217 decision 7): which kind's,
        -- and what ended, so the answer is marked as the section marks it.
        CASE WHEN NOT ${placeListedTodaySql('e')} THEN
          (SELECT ${noLongerMarkSql('nm', 'e', TODAY)}::jsonb || jsonb_build_object('kind_id', nm.kind_id, 'kind_name', nk.name)
             FROM ${MEMBERSHIPS} nm JOIN ${KINDS} nk ON nk.id = nm.kind_id
            WHERE nm.experience_id = e.id AND ${noLongerSql('nm', TODAY)}
            ORDER BY nk.display_priority, nk.id LIMIT 1)
        END AS no_longer,
        -- Named rather than repeated: the order is stated twice — once here,
        -- once outside, since a join does not carry a CTE's order — and two
        -- spellings of one rule are two things to keep in step.
        ${NAME_CONTAINS} as name_contains,
        (${nameIs('e.name')} OR COALESCE(${nameIs('e.article_name')}, false)) as name_is,
        -- How well known a place whose name contains the query is: a year's readers of its Wikipedia
        -- articles, as the last run counted them, by whichever kind counted the most. Null where nobody
        -- could count them, and for a name that is only similar (#3759). A site of several places is as well
        -- known as the best known of them, whose own record counts those readers (#3814).
        CASE WHEN ${NAME_CONTAINS} THEN
          (SELECT max(f.readers)
             FROM (SELECT e.id UNION ALL SELECT wl.leaf_id FROM whole_leaves wl WHERE wl.whole_id = e.id AND wl.offered) of(id)
             JOIN ${MEMBERSHIPS} fm ON fm.experience_id = of.id JOIN ${FAME} f ON f.membership_id = fm.id
            WHERE f.readers_read_at IS NOT NULL) END AS readers
      FROM experiences e
      ${rowKindJoinSql('e', 'em', 'ek', TODAY)}
      -- The name matches are alternatives to each other, not to the
      -- lifecycle filter: without the brackets, OR would re-admit every
      -- object whose name happens to match by trigram. Today's catalogue, and
      -- what a kind's section holds, marked.
      WHERE ${whole ? NAME_IS_WHOLE : NAME_MATCHES}
        AND (${placeListedTodaySql()} OR ${placeNoLongerSql('e', TODAY)})
      -- A name that is the query, then one that contains it, each the better
      -- known first: "blue mosque" is Istanbul's before Kabul's, whose name is
      -- shorter. A name the trigram index merely thought similar comes last
      -- and by its likeness, since fame says nothing about a typing error.
      ORDER BY ${SEARCH_ORDER}
      LIMIT $3
    )
    SELECT
      m.id,
      -- The name a row shows: a cast by its work's name with where it stands,
      -- "The Thinker (Musée Rodin)" (#2939). Read after the match and its
      -- LIMIT, as the region context is; a place is found by its own name.
      ${shownNameSql('m')} AS name,
      m.description,
      m.description_source,
      m.description_adapted,
      m.type,
      m.kind_id,
      m.kind_name,
      m.kind_priority,
      ${placeKindsSql('m')} AS kinds,
      -- Where it is, by placement: the hint under a curator's search result (ADR-0232 decision 5).
      ${placeLeafRegionNamesSql('m.id')} AS leaf_region_names,
      m.image_url,
      m.image_credit,
      m.source_membership,
      m.gone,
      m.missing_since,
      m.longitude,
      m.latitude,
      m.focus,
      m.relevance,
      m.also_called,
      m.name_is AS bears_name,
      m.in_tail,
      m.no_longer,
      -- Where this object can be opened. Published world views only: an
      -- unpublished one is not a place to send a reader, and this route carries
      -- no session, so "visible" can mean nothing else here. The list is the
      -- one every link from one card to another sends (readerRegions.ts).
      ${readerRegionsJsonSql('m.id')} as regions
    FROM matches m
    -- A join does not carry the CTE's order.
    ORDER BY ${SEARCH_ORDER}
  `, [whole ? typed : query, `%${whole ? typed : query}%`, limit]);

  return {
    query,
    results: result.rows.map(searchResultOf),
    total: result.rows.length,
  };
}

/**
 * Get experience counts per region per kind for a world view
 * GET /api/experiences/region-counts
 *
 * Query params:
 * - worldViewId: Required. The world view to get counts for
 * - parentRegionId: Optional. If provided, returns counts for subregions only
 *
 * Returns an array of { region_id, region_name, has_subregions, kind_counts: { [kindId]: count } }
 * Only returns direct assignment counts (not recursive children).
 */
export async function getExperienceRegionCounts(
  { query: { worldViewId, parentRegionId } }: { query: z.output<typeof experienceRegionCountsQuerySchema> },
): Promise<RegionExperienceCounts> {
  return readRegionCounts(worldViewId, parentRegionId);
}

/**
 * The per-kind counts of one level of a world view's tree, today's or as of a
 * past `year` (ADR-0217 decision 8: a count runs over the list of the date
 * shown): the read behind the tree's counts and the traveller's own read of
 * them as of a year (`pastListController.ts`). The year binds last.
 */
export async function readRegionCounts(
  worldViewId: number, parentRegionId: number | undefined, year?: number,
): Promise<RegionExperienceCounts> {
  const params: number[] = parentRegionId ? [worldViewId, parentRegionId] : [worldViewId];
  const days = year === undefined ? TODAY : yearDaysSql(`$${params.length + 1}`);
  // As of a past year, a place that moved is counted where it stood then (#2893).
  const levelSql = `SELECT id FROM regions WHERE world_view_id = $1 AND ${parentRegionId ? 'parent_region_id = $2' : 'parent_region_id IS NULL'}`;
  // Get counts broken down by kind for regions at the requested level.
  // Rejected and lost are both excluded: these counts say how much there is to
  // go and see in a region, and neither is. A `lost` object someone already
  // visited is not lost to them — that lives in their visit history, which
  // does not filter, so the count shrinking cannot erase a visit.
  //
  // A kind's count is of memberships (ADR-0046 decision 8, #822): a place in
  // two kinds is in both lists and counts once in each. The membership's own
  // admission and gate are asked, the way the list under each header asks
  // them.
  const result = await pool.query<{ region_id: number; kind_id: number; count: string }>(`
    SELECT
      r.id as region_id,
      r.name as region_name,
      r.color as region_color,
      EXISTS(SELECT 1 FROM regions c WHERE c.parent_region_id = r.id LIMIT 1) as has_subregions,
      m.kind_id,
      ${countedMembershipsSql('m')} as count
    FROM regions r
    JOIN ${days === TODAY ? 'experience_regions' : placementsOnDaysSql(levelSql, '$1', days)} er ON r.id = er.region_id
    JOIN experiences e ON er.experience_id = e.id
    JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
    LEFT JOIN experience_rejections rej ON rej.experience_id = e.id AND rej.region_id = r.id
    WHERE r.world_view_id = $1
      AND ${parentRegionId ? 'r.parent_region_id = $2' : 'r.parent_region_id IS NULL'}
      AND rej.id IS NULL
      AND ${countedMembershipSql('m', days)}
      -- Counted the way the region's own list counts them (#521): a number on
      -- the tree that includes an object placed here by a point nobody may see
      -- sends a reader into a region to find one fewer thing than the tree
      -- promised, or none at all.
      AND ${readerRegionMembershipSql()}
    GROUP BY r.id, r.name, r.color, m.kind_id
    ORDER BY r.name
  `, year === undefined ? params : params.concat(year));

  // Also get regions with zero experiences at this level (for complete tree)
  const allRegionsResult = await pool.query<{
    region_id: number; region_name: string; region_color: string | null; has_subregions: boolean;
  }>(`
    SELECT
      r.id as region_id,
      r.name as region_name,
      r.color as region_color,
      EXISTS(SELECT 1 FROM regions c WHERE c.parent_region_id = r.id LIMIT 1) as has_subregions
    FROM regions r
    WHERE r.world_view_id = $1
      AND ${parentRegionId ? 'r.parent_region_id = $2' : 'r.parent_region_id IS NULL'}
    ORDER BY r.name
  `, params);

  // Aggregate into { regionId -> { kindId -> count } }
  const countMap = new Map<number, Record<number, number>>();
  for (const row of result.rows) {
    const rid = row.region_id;
    if (!countMap.has(rid)) countMap.set(rid, {});
    countMap.get(rid)![row.kind_id] = parseInt(row.count);
  }

  const response = allRegionsResult.rows.map(row => ({
    region_id: row.region_id,
    region_name: row.region_name,
    region_color: row.region_color,
    has_subregions: row.has_subregions,
    kind_counts: countMap.get(row.region_id) || {},
  }));

  return response;
}
