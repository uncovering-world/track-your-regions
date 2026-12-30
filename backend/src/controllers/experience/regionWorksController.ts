/**
 * The works a traveller can see in a region, whichever museum shows them.
 * GET /api/experiences/by-region/:regionId/works
 *
 * One entry per work, the famous ones first and the best known of each first, with the region's places that show
 * it: *The Great Wave* is in Vienna at the MAK, and once in Europe's list
 * although nine European museums hold a print. The places are the ones a
 * reader may be sent to (`venues`): offered, standing, in the region by a point
 * a reader may see and not rejected from it, whether or not a crowded city
 * leaves them out of the region's list, since what they hold is no less there.
 */

import type { z } from 'zod/v4';
import type { RegionWorksResponse, RegionWorkVenue } from '../../api/responses/regionWorks.js';
import { parseBbox, type Bbox } from '../../db/bboxEnvelopes.js';
import { claimedSql } from '../../db/claims.js';
import { pool } from '../../db/index.js';
import { placeOfferedSql } from '../../db/membership.js';
import { TODAY, placeStandsSql } from '../../db/readDays.js';
import { offeredLinkSql, placedInReaderRegionsSql, publishedContentSql } from '../../db/readerPredicates.js';
import { madeJsonSql } from '../../db/workColumns.js';
import type { regionIdParamSchema } from '../../types/index.js';
import type { regionWorksQuerySchema } from '../../types/regionWorksSchema.js';
import { regionWorkOf, type RegionWorkRow } from './experienceAnswerRows.js';
import { notRejectedInSql } from './experienceRegionQuery.js';
import { tailInViewSql } from './experienceTailView.js';
import { shownPictureColumns } from './shownPicture.js';

/** What is asked of a region's works: one place's (`venueId`), those a search names, those the map shows (`view`). */
interface WorksAsked {
  regionId: number;
  venueId?: number;
  search?: string;
  view?: { box: Bbox; zoom: number };
}

/**
 * The region `$1`, whose rows hold the places of every region under it too,
 * its places that show a work (`venues`), and which work each shows (`shown`).
 * With a view, whose numbers are `$2` to `$6`, each place says whether that view
 * shows it, as the counts of the folded places read it (`tailInViewSql`).
 */
const shownSql = ({ view }: WorksAsked): string => `
  WITH scope_regions AS (SELECT $1::int AS id),
  venues AS MATERIALIZED (
    SELECT e.id, e.name, ${view ? `COALESCE(${tailInViewSql(view.box)}, false)` : 'true'} AS in_view
      FROM experiences e
     WHERE EXISTS (SELECT 1 FROM experience_treasures held WHERE held.experience_id = e.id)
       AND ${placedInReaderRegionsSql('SELECT id FROM scope_regions')}
       AND ${notRejectedInSql('SELECT id FROM scope_regions')}
       AND ${placeOfferedSql('e')}
       AND ${placeStandsSql('e', TODAY)}
  ),
  shown AS MATERIALIZED (
    SELECT et.id AS link_id, et.treasure_id, v.id AS venue_id, v.name AS venue_name, v.in_view
      FROM venues v
      JOIN experience_treasures et ON et.experience_id = v.id
      JOIN treasures t ON t.id = et.treasure_id
     WHERE ${offeredLinkSql('et')}
       AND ${publishedContentSql('et')}
       AND ${publishedContentSql('t')}
  )`;

/** The values `shownSql` binds, in its order. */
const shownParams = ({ regionId, view }: WorksAsked): number[] =>
  (view ? [regionId, view.box.west, view.box.south, view.box.east, view.box.north, view.zoom] : [regionId]);

const TITLE_AND_MAKERS = "t.name || ' ' || array_to_string(t.artists, ' ')";
const plain = (text: string): string => `lower(immutable_unaccent(${text}))`;

/**
 * The works `t` one place shows and a search names, each null where nothing was
 * asked, and whether a place that shows the work is in the view (`asked.on_map`):
 * a print of four museums is there while one of them is. A search reads the title
 * and the makers: "klimt" finds *The Kiss*, "bruegel" every Bruegel.
 */
function askedSql(asked: WorksAsked): { from: string; where: string; venue: string; params: (number | string | null)[] } {
  const params = [...shownParams(asked), asked.venueId ?? null, asked.search || null];
  const venue = `$${params.length - 1}::int`;
  const search = `$${params.length}`;
  return {
    from: `treasures t
      JOIN (SELECT treasure_id, bool_or(in_view) AS on_map FROM shown
             WHERE ${venue} IS NULL OR venue_id = ${venue} GROUP BY treasure_id) asked ON asked.treasure_id = t.id`,
    where: `(${search}::text IS NULL OR strpos(${plain(TITLE_AND_MAKERS)}, ${plain(search)}) > 0)`,
    venue, params,
  };
}

/** A page of the works, each through its link where one place alone shows it ("the MAK's *Great Wave*"), so that it shows that place's own copy (#1733). */
function readPage(asked: WorksAsked, limit: number, offset: number) {
  const { from, where, venue, params } = askedSql(asked);
  return pool.query<RegionWorkRow>(`${shownSql(asked)},
  page AS (
    SELECT t.* FROM ${from}
     WHERE ${where} AND asked.on_map
     ORDER BY t.is_iconic DESC, t.sitelinks_count DESC, t.id
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}
  )
  SELECT t.id, t.name, t.treasure_type, t.artists, t.attributed_artists, ${claimedSql('t', 'artists')} AS artists_curated,
         ${madeJsonSql('t')} AS made, t.wikipedia_url, t.is_iconic, ${shownPictureColumns('t', 'et')},
         (SELECT json_agg(json_build_object('id', s.venue_id, 'name', s.venue_name) ORDER BY s.venue_name, s.venue_id)
            FROM shown s WHERE s.treasure_id = t.id) AS shown_at
    FROM page t
    LEFT JOIN LATERAL (
      SELECT min(s.link_id) AS id FROM shown s
       WHERE s.treasure_id = t.id AND (${venue} IS NULL OR s.venue_id = ${venue}) HAVING COUNT(*) = 1
    ) only_link ON true
    LEFT JOIN experience_treasures et ON et.id = only_link.id
   ORDER BY t.is_iconic DESC, t.sitelinks_count DESC, t.id`, [...params, limit, offset]);
}

async function countWorks(asked: WorksAsked): Promise<{ total: number; famous: number; region_total: number }> {
  const { from, where, params } = askedSql(asked);
  const { rows } = await pool.query<{ total: number; famous: number; region_total: number }>(`${shownSql(asked)}
  SELECT COUNT(*) FILTER (WHERE asked.on_map)::int AS total, COUNT(*) FILTER (WHERE asked.on_map AND t.is_iconic)::int AS famous,
         COUNT(*)::int AS region_total
    FROM ${from} WHERE ${where}`, params);
  return rows[0];
}

/** How many works a region's places show, for its list to say before the works are asked for. */
export const regionWorksTotal = async (regionId: number): Promise<number> => (await countWorks({ regionId })).total;

const readVenues = (asked: WorksAsked) => pool.query<RegionWorkVenue>(`${shownSql(asked)}
  SELECT venue_id AS id, venue_name AS name, COUNT(*)::int AS works${asked.view ? ', in_view' : ''}
    FROM shown GROUP BY venue_id, venue_name, in_view ORDER BY works DESC, name, id`, shownParams(asked));

export async function getRegionWorks(
  { params: { regionId }, query: { venueId, search, bbox, zoom, limit, offset } }: {
    params: z.output<typeof regionIdParamSchema>;
    query: z.output<typeof regionWorksQuerySchema>;
  },
): Promise<RegionWorksResponse> {
  const box = parseBbox(bbox);
  const asked: WorksAsked = { regionId, venueId, search, view: box ? { box, zoom } : undefined };
  const [page, count, venues] = await Promise.all([readPage(asked, limit, offset), countWorks(asked), readVenues(asked)]);
  return { works: page.rows.map(regionWorkOf), ...count, venues: venues.rows };
}
