/**
 * Builds the two statements a region read needs.
 *
 * Its own file because the read has accumulated one conditional per feature —
 * curator scope, descendant rejections, the reader's id for the "New" chip — and it was the branching that grew rather than the work.
 * Leaving it inline pushed the controller past the 500-line guideline and its
 * handler past the complexity one; neither number is the point, but both were
 * measuring the same thing.
 */

import { pictureShapeSql } from '../../db/pictureShapes.js';
import { canCurateExperienceSql } from '../../middleware/auth.js';
import {
  lifecycleSelectSql,
  offeredLinkSql,
  publishedContentSql,
  placedInReaderRegionsSql,
  readerRegionMembershipSql,
  yearDaysSql,
} from '../../db/readerPredicates.js';
// A region's count is of places (ADR-0046 decision 8, #822): the cards it
// offers, each once, whatever kinds they belong to.
import { countedPlacesSql } from './experienceCounts.js';
import { FAMOUS_PEOPLES_PLACES_KIND_ID } from '@tyr/shared/placeTypes';
import {
  FAME, KINDS, knownSql, MEMBERSHIPS, membershipAdmittedSql, placeKindsSql, placeShownInKindSql, placeShownKindsSql, placeShownSql, rowKindJoinSql, rowKindSelectSql,
  shownSql,
} from '../../db/membership.js';
import { TODAY, type ReadDays } from '../../db/readDays.js';
import { isNewSql, type NewBadgeReaderParam } from './experienceNewBadge.js';
import { dangerSelectSql } from './experienceDanger.js';
import { findsOnViewCountSql } from './siteFinds.js';
import { shownAddressSql } from './shownAddress.js';
import { bboxIntersectsSql, type Bbox } from '../../db/bboxEnvelopes.js';
import { pinsShownSql, readerPositionSql, wholesOfPinSql } from '../../db/placePins.js';
import { castGroupSql, leafCountSql, showsPartsSql } from '../../db/visits.js';
import { namingLivesSql } from '../../db/lifePlaceNames.js';
import { namesALifeSql } from '../../db/lifeSubjects.js';
import { placedOnDaysInReaderRegionsSql, placementsOnDaysSql, stoodAtOnDaysSql } from '../../db/pastPositions.js';

/**
 * Not rejected by a curator from any of the regions `regionsSql` selects
 * (`SELECT id FROM read_regions`). `experience` is the `experiences`
 * alias.
 *
 * An anti-join rather than `LEFT JOIN experience_rejections ... WHERE rej.id
 * IS NULL`: the planner cannot estimate that filter over a table this small
 * and takes it to keep half a percent of the rows, and plans a region's
 * crowded-out tail as a walk over every place in the catalogue.
 */
export function notRejectedInSql(regionsSql: string, experience = 'e'): string {
  return `NOT EXISTS (SELECT 1 FROM experience_rejections rej
                       WHERE rej.experience_id = ${experience}.id AND rej.region_id IN (${regionsSql}))`;
}

/**
 * Whether Famous people's places admits the place for one of the world list's
 * people (ADR-0277 decision 2), off the evidence it was admitted on, whatever
 * kind the row is under: Casa Azul is an art museum too. A curator's own yes
 * carries no evidence, so a marker they let back in shows no badge until a run
 * admits it again.
 */
const knownWorldwideSql = (experience: string): string =>
  `EXISTS (SELECT 1 FROM ${MEMBERSHIPS} lm
            WHERE lm.experience_id = ${experience}.id AND lm.kind_id = ${FAMOUS_PEOPLES_PLACES_KIND_ID} AND ${membershipAdmittedSql('lm')}
              AND lm.admission_code = 'famous-life' AND lm.admission_evidence->>'list' = 'world')`;

/**
 * Who each person of a place of a famous person's life was, what they did there
 * and when, for the line under its name (ADR-0280, #3363); NULL where nobody's
 * life is held. The answer carries it where the row's kinds hold Famous
 * people's places (`experienceOf`).
 */
const markedLivesSql = (experience: string): string =>
  `(SELECT jsonb_agg(jsonb_build_object('qid', s.item, 'label', s.label, 'description', s.description, 'acts', s.acts, 'near', s.near,
                                      'from_year', s.from_year, 'until_year', s.until_year) ORDER BY s.ordinal)
      FROM experience_subjects s
     WHERE s.experience_id = ${experience}.id AND ${namesALifeSql('s')})`;

/**
 * The rejection columns of a read that includes children: aggregated where the
 * places are grouped, since that is the statement that sees their rejections,
 * and read off the grouped row by the statement around it.
 */
function groupedRejectionColumns(showRejected: boolean): { rejectionAggregate: string; rejectionSelect: string } {
  if (!showRejected) return { rejectionAggregate: '', rejectionSelect: '' };
  return {
    rejectionAggregate: ', bool_or(rej.id IS NOT NULL) as is_rejected, MAX(rej.reason) as rejection_reason',
    rejectionSelect: ', p.is_rejected, p.rejection_reason',
  };
}

/**
 * The columns of one row of a region's list, over `e` and the row's kind as
 * `m` and `k` (`rowKindJoinSql`): what a row of the list, of its tail
 * (`experienceTailQuery.ts`) and of a kind's section shows, and what the list
 * sorts, filters and badges it by. A card reads the rest of the place, its
 * paragraph and where it is placed among them, from the place's own read
 * (#657). `readerParam` names the reader for the New
 * chip; the two selects are the curator's columns, empty for a reader.
 * `everyKind` names every kind the place is offered in, for a tail's row, which
 * no list groups by kind; a list's row names the kinds that show it on the
 * list's `days`.
 */
export function rowColumnsSql(
  readerParam: NewBadgeReaderParam, rejectionSelect: string, canCurateSelect: string, everyKind: boolean, days: ReadDays,
): string {
  return `
      SELECT
        e.id,
        e.name,
        e.subtitle,
        -- The type within that kind is the membership's too (ADR-0084).
        m.type,
        -- The kind, off the row's membership: what a colour and a group are
        -- decided by (#814, #819).
        ${rowKindSelectSql()},
        -- And every kind the place is offered in, none of them the primary one
        -- (ADR-0084, #1245).
        ${everyKind ? placeKindsSql('e', true) : placeShownKindsSql('e', days, true)} AS kinds,
        -- Whether it is a work cast more than once, seen at any one cast (ADR-0232 decision 4).
        ${castGroupSql('e.id')} AS cast_group,
        -- Whether it is a whole a reader is shown by its parts, whose visit is
        -- read from them: its row shows the state and ticks nothing (#2120).
        ${showsPartsSql('e.id')} AS has_parts,
        -- The N of its "k of N": its offered leaves, null on a place with none (ADR-0206).
        ${leafCountSql('e.id')} AS leaf_count,
        -- The wholes that draw its pin among their places, so a list that holds both reads it under one (#3268).
        ${wholesOfPinSql('e')} AS part_of,
        e.image_url,
        -- Beside the picture, always: these are hosted by UNESCO and Wikimedia
        -- Commons, and the licences most of them carry ask one thing of a page
        -- showing a picture: that whoever took it is named wherever it appears.
        e.metadata->'imageCredit' as image_credit,
        ${pictureShapeSql('e')} AS image_shape,
      ${readerPositionSql('e')},
        -- As of a past date, where it stood then if it has moved since (#2893); NULL today.
        ${days === TODAY ? 'NULL::jsonb' : stoodAtOnDaysSql('e', days)} AS stood_at,
        ${dangerSelectSql('e', days)},
        -- The places a reader finds it at: its own pin and its offered
        -- leaves' (ADR-0232 decision 3). With no curator relaxation, unlike
        -- the place's own read (ADR-0025): this number answers what the
        -- catalogue offers, the same for every caller of a region's list.
        (SELECT COUNT(*)::int FROM ${pinsShownSql('e.id', 'lc_pin')}) as location_count,
        -- What a reader can look at inside: the offered, published works of
        -- the place (ADR-0044's offeredLinkSql, ADR-0025's published state on
        -- the link and on the work). A church admitted for its own fame counts
        -- zero; one admitted for its Pietà counts it -- the "treasures inside"
        -- marker (#753). The schema's place_shows_works() reads the same set:
        -- a place it counts is never crowded out (ADR-0173).
        (SELECT COUNT(*)::int FROM experience_treasures et
           JOIN treasures t ON t.id = et.treasure_id
          WHERE et.experience_id = e.id AND ${offeredLinkSql('et')}
            AND ${publishedContentSql('et')} AND ${publishedContentSql('t')}) as treasure_count,
        -- What was dug up at a site, or taken from a place by a curator's
        -- confirmed link (#2242), and is on view in a museum somewhere else
        -- -- the "finds on view" mark on the row (#907). Zero on every row with
        -- neither, and composed from the conditions the place's own list of
        -- finds reads with, so the row and the card cannot disagree; the card
        -- reads the list wherever this count is above zero (cardAsksFinds).
        ${findsOnViewCountSql('e')} AS finds_count,
        -- Whether it marks the life of one of the world list's people (ADR-0277),
        -- whatever kind the row is under.
        ${knownWorldwideSql('e')} AS person_known_worldwide,
        ${markedLivesSql('e')} AS marked_lives,
        ${shownAddressSql('e')},
        -- The lives Famous people's places names it by (ADR-0281), whatever
        -- kind the row is under.
        ${namingLivesSql('e')} AS naming_lives,
        ${lifecycleSelectSql()},
        ${isNewSql('e', readerParam)} AS is_new
        ${rejectionSelect}
        ${canCurateSelect}`;
}

/**
 * The parameters of a region read's two statements, and the days each is read
 * as of, today's or a past year's. Identical in both branches: `regionId, limit, offset`, the
 * reader's id fourth when there is one (what `isNewSql`'s `$4` is written
 * against), then a past read's year, the kind where the read names one, and the
 * view last; the count binds the region, and the same three after it.
 */
function regionQueryParams({ regionId, limit, offset, userId, year, kindId, bbox }: {
  regionId: number; limit: number; offset: number; userId?: number; year?: number; kindId?: number; bbox?: Bbox;
}): {
  params: (number | string)[]; countParams: (number | string)[];
  listDays: ReadDays; countDays: ReadDays; listKind?: string; countKind?: string;
  listView: string; countView: string;
} {
  const params: (number | string)[] = userId ? [regionId, limit, offset, userId] : [regionId, limit, offset];
  const countParams: (number | string)[] = [regionId];
  /** Binds the value in both statements, and answers its two placeholders. */
  const bind = (value: number): [string, string] => [`$${params.push(value)}`, `$${countParams.push(value)}`];
  const [listYear, countYear] = year === undefined ? [] : bind(year);
  const [listKind, countKind] = kindId === undefined ? [] : bind(kindId);
  const [listView, countView] = bbox === undefined ? ['', ''] : bindView(bbox, params, countParams);
  return {
    params, countParams, listKind, countKind, listView, countView,
    listDays: listYear === undefined ? TODAY : yearDaysSql(listYear),
    countDays: countYear === undefined ? TODAY : yearDaysSql(countYear),
  };
}

/** The places a map looking at `box` draws a pin of, asked of `e` in each statement, whose four numbers it binds. */
function bindView(box: Bbox, ...statements: (number | string)[][]): string[] {
  return statements.map(params => {
    const at = params.push(box.west, box.south, box.east, box.north) - 3;
    return ` AND EXISTS (SELECT 1 FROM ${pinsShownSql('e.id', 'vp')}
                      WHERE ${bboxIntersectsSql('vp.pin', box, { west: at, south: at + 1, east: at + 2, north: at + 3 })})`;
  });
}

/**
 * Where a region read with its subregions finds the region's places: today
 * the placements joined to the places; as of a past year the region's rows
 * read first and held (`region_rows`), since the dated question is a subquery
 * per membership the planner cannot estimate, and left to it, it walked every
 * place in the catalogue before it joined the region (the United Kingdom as
 * of 2015 on the development catalogue, 2026-12-08: 54 ms, 24 to 31 ms read
 * this way, against 11 to 15 ms for today's list).
 */
function placementsSql(listDays: ReadDays, membershipFilter: string): { cte: string; from: string } {
  if (listDays === TODAY) return { cte: '', from: 'experiences e JOIN experience_regions er ON e.id = er.experience_id' };
  // A place that moved is where it stood then (#2893, `placementsOnDaysSql`).
  return {
    cte: `region_rows AS MATERIALIZED (
        SELECT er.* FROM ${placementsOnDaysSql('SELECT id FROM read_regions', REGION_WORLD_VIEW, listDays)} er
        WHERE TRUE ${membershipFilter}
      ),`,
    from: 'region_rows er JOIN experiences e ON e.id = er.experience_id',
  };
}

/** The world view of the region bound as `$1`, which every region read binds first. */
const REGION_WORLD_VIEW = '(SELECT world_view_id FROM regions WHERE id = $1)';

/** The regions a read is over, as `read_regions`: the region itself, or it and every region under it. */
const readRegionsSql = (includeChildren: boolean): string => (includeChildren
  ? `read_regions AS (
        SELECT id FROM regions WHERE id = $1
        UNION ALL
        SELECT r.id FROM regions r JOIN read_regions rr ON r.parent_region_id = rr.id
      )`
  : 'read_regions AS (SELECT $1::int AS id)');

/**
 * The `places` with how each stands, as `standing (id, rank)`: its place in the
 * order of its kind, best known first, and in the kind it stands highest in
 * where it has several. A list taken by it has the first of each kind, then
 * the second of each, so one that ends before its last place
 * (`WHOLE_REGION_LIMIT`) leaves out the least known of the fullest kinds:
 * Europe's keeps the Prado and the Rijksmuseum and leaves out village churches.
 * Two kinds are never compared (`knownSql`): a cathedral has more
 * readers than any bridge. A kind with no crowding rule goes by name, its readers being the search's (#3759). The client orders
 * what it draws (`byFame`).
 *
 * It holds every place of `places`, each being there for a membership it ranks, and what a curator
 * is told of a rejection. The list reads it alone: joined back to `places`, whose size PostgreSQL
 * cannot know, the two were compared row by row, 7 s for Europe's 9,818.
 */
const standingSql = (days: ReadDays, showRejected: boolean, kind?: string): string => `standing AS (
        SELECT ranked.id, MIN(ranked.rank) AS rank${showRejected ? ', bool_or(ranked.is_rejected) AS is_rejected, MAX(ranked.rejection_reason) AS rejection_reason' : ''}
          FROM (SELECT sp.*,
                       row_number() OVER (PARTITION BY sm.kind_id ORDER BY ${knownSql('sf')} DESC, se.name, se.id) AS rank
                  FROM places sp
                  JOIN experiences se ON se.id = sp.id
                  JOIN ${MEMBERSHIPS} sm ON sm.experience_id = sp.id
                  JOIN ${KINDS} sk ON sk.id = sm.kind_id
                  LEFT JOIN ${FAME} sf ON sf.membership_id = sm.id AND sk.crowding_limit IS NOT NULL
                 WHERE ${shownSql('sm', days)}${kind === undefined ? '' : ` AND sm.kind_id = ${kind}`}) ranked
         GROUP BY ranked.id
      )`;

/**
 * The two statements a region read needs, and their parameters.
 *
 * Extracted because the handler had accumulated one conditional per feature —
 * curator scope, descendant rejections, the reader's id —
 * and the branching was the part that grew, not the work.
 *
 * Both statements' reads bind `regionId, limit, offset` in that order, and the reader's
 * id fourth when there is one; the `is_new` fragment is written against `$4`
 * for that reason. A read as of a past `year` (ADR-0217 decision 6) and a read
 * of one kind bind theirs after those (`regionQueryParams`).
 */
export function buildRegionQueries(opts: {
  regionId: number;
  includeChildren: boolean;
  showRejected: boolean;
  limit: number;
  offset: number;
  userId?: number;
  /** Who asks, where the rows say whether the caller may curate each place (#613): an admin may curate every one. */
  curateAs?: 'admin' | 'curator';
  /** The year the list is read as of, a traveller's own; today's catalogue where absent. */
  year?: number;
  /** The one kind whose places are read, as Discover's list opens one (#3410); every kind's where absent. */
  kindId?: number;
  /** The view whose places are read, as a map zoomed into a region too large for one list asks (#3658); the whole region's where absent. */
  bbox?: Bbox;
}): { query: string; countQuery: string; params: (number | string)[]; countParams: (number | string)[] } {
  const { regionId, includeChildren, showRejected, limit, offset, userId, curateAs, year, kindId, bbox } = opts;
  // Per row, whether the caller may curate the place itself (#613): the rule
  // the server's own check applies on every write, computed here only so the
  // UI offers nothing a write would refuse. The caller is `$4` in both branches.
  let canCurateSelect = '';
  if (curateAs === 'admin') canCurateSelect = ', TRUE AS can_curate';
  else if (curateAs === 'curator' && userId) canCurateSelect = `, ${canCurateExperienceSql('$4')} AS can_curate`;

  // What stands and is listed on the list's days (ADR-0217 decision 6). What
  // no longer stands, or a list kept outside the catalogue no longer names, is
  // in its kind's section, read beside the list (`noLongerSection.ts`), so
  // neither the list nor its count holds it.
  //
  // A refusal is in no list and no section: a row its kind's rule turned down
  // is not something the reader is missing, it is something that should never
  // have been offered (ADR-0024). The curation queue reads it through its own
  // query.
  //
  // The unread half is not shown either: a region list is a *set*, and the
  // curator relaxation (ADR-0025) stops at the three by-id reads precisely so
  // a curator's set matches a reader's — see `maySeeUnreadExperience`. One
  // question of the memberships, not two (#1275): a place is listed where one
  // membership is offered, stands, is listed and is not crowded out of a
  // crowded city (`placeShownSql`, ADR-0172), which is the kind it is listed
  // under and the pin the map draws.
  //
  // As of a past year the list binds the year after its other parameters, its
  // count after the region.
  //
  // One kind's list asks the kind here, before the limit: the limit then cuts
  // that kind alone, and all of Europe's World Heritage Sites are in their list
  // rather than those among 5,000 places of every kind (#3410).
  const {
    params, countParams, listDays, countDays, listKind, countKind, listView, countView,
  } = regionQueryParams({ regionId, limit, offset, userId, year, kindId, bbox });
  const lifecycleFilter = ` AND ${shownPlaceSql(listDays, listKind)}`;
  const countedPredicate = shownPlaceSql(countDays, countKind);
  // What puts an object in this region: a point a reader may see, as its row
  // says (#521, ADR-0197) — `readerRegionMembershipSql` says why a row alone
  // is not enough without that mark. It goes on the WHERE of all four
  // statements (the whole-region count asks it of the place, through
  // `placedInReaderRegionsSql`) rather than into the lifecycle filter:
  // membership is not a lifecycle question. A list and the count beside it
  // disagreeing about the set is the same defect twice.
  const membershipFilter = ` AND ${readerRegionMembershipSql()}`;
  // The chip's personal half needs to know who is asking. Anonymous readers
  // bind nothing and fall back to the source's window, which is the whole rule
  // for them — there is nobody to have shown it to. Every read binds
  // regionId, limit and offset in that order, so the reader lands on $4.
  const readerParam = userId ? '$4' : 'NULL';

  const { rejectionAggregate, rejectionSelect } = groupedRejectionColumns(showRejected);
  const regions = 'SELECT id FROM read_regions';
  // A place joins once per region of the read it is assigned to and once per
  // rejection, so the set is deduplicated by id first and the wide columns
  // are read once per place after it. Grouping the joined rows with every
  // selected column in the sort sorted 4.8 MB for Europe, past the default
  // work_mem, and the sort went to disk (#1766).
  const placements = placementsSql(listDays, membershipFilter);
  const query = `
      WITH RECURSIVE ${readRegionsSql(includeChildren)},
      ${placements.cte}
      places AS (
        SELECT e.id${rejectionAggregate}
        FROM ${placements.from}
        -- Against every region of the read, not the open one alone.
        LEFT JOIN experience_rejections rej ON rej.experience_id = e.id AND rej.region_id IN (${regions})
        WHERE er.region_id IN (${regions})
        ${showRejected ? '' : 'AND rej.id IS NULL'}
        ${membershipFilter}
        ${lifecycleFilter}${listView}
        GROUP BY e.id
      ),
      ${standingSql(listDays, showRejected, listKind)}
      SELECT listed.* FROM (
      ${rowColumnsSql(readerParam, rejectionSelect, canCurateSelect, false, listDays)},
        -- Which rows carry their card (#3718): a wall shows the photographed first, so they are numbered first.
        row_number() OVER (ORDER BY e.image_url IS NULL, p.rank, k.display_priority, e.id)::int AS standing
      FROM standing p
      JOIN experiences e ON e.id = p.id
      ${rowKindJoinSql('e', 'm', 'k', listDays)}
      -- The id breaks a tie between places standing alike in two kinds, so a
      -- page boundary never repeats or drops one.
      ORDER BY p.rank, k.display_priority, e.id
      LIMIT $2 OFFSET $3
      ) listed
      -- What was taken is sent by name, which gzips 18 kB smaller for Europe.
      ORDER BY listed.name, listed.id
    `;
  // One row per place rather than one per region row that holds it, so each
  // place's lifecycle is asked once: a large region's rows are mostly places
  // waiting for a curator (#2283). `placedInReaderRegionsSql` is the
  // membership the list joins, asked of the place.
  const countQuery = `
      WITH RECURSIVE ${readRegionsSql(includeChildren)}
      SELECT
        ${countedPlacesSql('e')} FILTER (WHERE ${countedPredicate})::int AS total
      FROM experiences e
      WHERE ${countDays === TODAY ? placedInReaderRegionsSql(regions) : placedOnDaysInReaderRegionsSql(regions, REGION_WORLD_VIEW, countDays)}
      ${showRejected ? '' : `AND ${notRejectedInSql(regions)}`}${countView}
    `;

  return { query, countQuery, params, countParams };
}

/** A place a region's list holds on its days, and shown in the kind `kind` names where the list is one kind's. */
function shownPlaceSql(days: ReadDays, kind?: string): string {
  const shown = placeShownSql('e', days);
  return kind === undefined ? shown : `(${shown} AND ${placeShownInKindSql('e', kind, days)})`;
}
