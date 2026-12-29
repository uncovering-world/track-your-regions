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
import type { RegionWorksResponse } from '../../api/responses/regionWorks.js';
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
import { shownPictureColumns } from './shownPicture.js';

/**
 * The region `$1`, whose rows hold the places of every region under it too,
 * its places that show a work (`venues`), and which work each shows (`shown`).
 */
const SHOWN_SQL = `
  WITH scope_regions AS (SELECT $1::int AS id),
  venues AS MATERIALIZED (
    SELECT e.id, e.name
      FROM experiences e
     WHERE EXISTS (SELECT 1 FROM experience_treasures held WHERE held.experience_id = e.id)
       AND ${placedInReaderRegionsSql('SELECT id FROM scope_regions')}
       AND ${notRejectedInSql('SELECT id FROM scope_regions')}
       AND ${placeOfferedSql('e')}
       AND ${placeStandsSql('e', TODAY)}
  ),
  shown AS MATERIALIZED (
    SELECT et.id AS link_id, et.treasure_id, v.id AS venue_id, v.name AS venue_name
      FROM venues v
      JOIN experience_treasures et ON et.experience_id = v.id
      JOIN treasures t ON t.id = et.treasure_id
     WHERE ${offeredLinkSql('et')}
       AND ${publishedContentSql('et')}
       AND ${publishedContentSql('t')}
  )`;

const TITLE_AND_MAKERS = "t.name || ' ' || array_to_string(t.artists, ' ')";
const plain = (text: string): string => `lower(immutable_unaccent(${text}))`;

/**
 * The works `t` one place shows (`$2`) and a search names (`$3`), each null
 * where nothing was asked. A search reads the title and the makers: "klimt"
 * finds *The Kiss*, "bruegel" every Bruegel.
 */
const ASKED_SQL = `
  EXISTS (SELECT 1 FROM shown s WHERE s.treasure_id = t.id AND ($2::int IS NULL OR s.venue_id = $2))
  AND ($3::text IS NULL OR strpos(${plain(TITLE_AND_MAKERS)}, ${plain('$3')}) > 0)`;

/** A page of the works, each through its link where one place alone shows it ("the MAK's *Great Wave*"), so that it shows that place's own copy (#1733). */
const PAGE_SQL = `${SHOWN_SQL},
  page AS (
    SELECT t.* FROM treasures t
     WHERE ${ASKED_SQL}
     ORDER BY t.is_iconic DESC, t.sitelinks_count DESC, t.id
     LIMIT $4 OFFSET $5
  )
  SELECT t.id, t.name, t.treasure_type, t.artists, t.attributed_artists, ${claimedSql('t', 'artists')} AS artists_curated,
         ${madeJsonSql('t')} AS made, t.wikipedia_url, t.is_iconic, ${shownPictureColumns('t', 'et')},
         (SELECT json_agg(json_build_object('id', s.venue_id, 'name', s.venue_name) ORDER BY s.venue_name, s.venue_id)
            FROM shown s WHERE s.treasure_id = t.id) AS shown_at
    FROM page t
    LEFT JOIN LATERAL (
      SELECT min(s.link_id) AS id FROM shown s
       WHERE s.treasure_id = t.id AND ($2::int IS NULL OR s.venue_id = $2) HAVING COUNT(*) = 1
    ) only_link ON true
    LEFT JOIN experience_treasures et ON et.id = only_link.id
   ORDER BY t.is_iconic DESC, t.sitelinks_count DESC, t.id`;

const COUNT_SQL = `${SHOWN_SQL}
  SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE t.is_iconic)::int AS famous FROM treasures t WHERE ${ASKED_SQL}`;

const counted = async (asked: (number | string | null)[]) =>
  (await pool.query<{ total: number; famous: number }>(COUNT_SQL, asked)).rows[0];

/** How many works a region's places show, for its list to say before the works are asked for. */
export const regionWorksTotal = async (regionId: number): Promise<number> => (await counted([regionId, null, null])).total;

const VENUES_SQL = `${SHOWN_SQL}
  SELECT venue_id AS id, venue_name AS name, COUNT(*)::int AS works
    FROM shown GROUP BY venue_id, venue_name ORDER BY works DESC, name, id`;

export async function getRegionWorks(
  { params: { regionId }, query: { venueId, search, limit, offset } }: {
    params: z.output<typeof regionIdParamSchema>;
    query: z.output<typeof regionWorksQuerySchema>;
  },
): Promise<RegionWorksResponse> {
  const asked = [regionId, venueId ?? null, search || null];
  const [page, count, venues] = await Promise.all([
    pool.query<RegionWorkRow>(PAGE_SQL, [...asked, limit, offset]),
    counted(asked),
    pool.query<{ id: number; name: string; works: number }>(VENUES_SQL, [regionId]),
  ]);
  return { works: page.rows.map(regionWorkOf), ...count, venues: venues.rows };
}
