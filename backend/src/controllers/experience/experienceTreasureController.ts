/**
 * Experience Treasure Controller
 *
 * Treasure (artwork) browsing and viewed-treasure tracking.
 */

import type { z } from 'zod/v4';
import type { ExperienceTreasuresResponse } from '../../api/responses/experiences.js';
import type { Ticked, TreasureViewMarked, TreasureViewUnmarked, ViewedTreasureIds } from '../../api/responses/visited.js';
import { pool } from '../../db/index.js';
import type { TreasuresRow, UserVisitsRow } from '../../db/schema.generated.js';
import { MEMBERSHIPS, linkKindsSql, membershipOfferedSql, placeOfferedSql, rowKindJoinSql } from '../../db/membership.js';
import {
  readableByIdSql,
  linkHeldSinceFirstVisitDaySql,
  linkSeenOnVisitSql,
  placedLinkSql,
  publishedContentSql,
  venueCountSql,
  venuesSql,
} from '../../db/readerPredicates.js';
import { TODAY, placeStandsSql } from '../../db/readDays.js';
import { treasureOf, type TreasureRow } from './experienceAnswerRows.js';
import { maySeeUnreadExperience } from './experienceScope.js';
import { readerRegionsJsonSql } from './readerRegions.js';
import { notFound } from '../../middleware/errorHandler.js';
import type {
  idParamSchema, markTreasureViewedBodySchema, treasureIdParamSchema, viewedTreasureIdsQuerySchema,
} from '../../types/index.js';
import { placeStandsAtSql } from '../../db/placePins.js';
import { seenWorksSql, tickedJsonSql, tickedPlaceJsonSql, workTickPlacesSql } from '../../db/visits.js';
import { removedVisitsOf, removeVisits, tickWork } from '../../db/visitWriter.js';
import { claimedSql } from '../../db/claims.js';
import { findSpotJsonSql, madeJsonSql } from '../../db/workColumns.js';
import { otherCastsJsonSql } from './castLinks.js';
import { shownPictureColumns } from './shownPicture.js';

/**
 * Get contents (treasures) for an experience
 * GET /api/experiences/:id/treasures
 *
 * optionalAuth: one of the three by-id reads ADR-0025 relaxes the pending gate
 * for (see `maySeeUnreadExperience`), so a curator or admin reaching a gated
 * museum's page from the queue also sees its unread treasures and links,
 * rather than a container that opened onto an empty list.
 */
export async function getExperienceTreasures(
  { params: { id: experienceId }, caller }: { params: z.output<typeof idParamSchema>; caller: Express.User | undefined },
): Promise<ExperienceTreasuresResponse> {
  const maySeeUnread = await maySeeUnreadExperience(caller?.id, caller?.role, experienceId);

  const result = await pool.query<TreasureRow>(`
    SELECT
      t.id, t.external_id, t.name, t.treasure_type, t.artists, t.attributed_artists,
      -- Whether anyone has vouched for the order the makers are stored in. The
      -- stored order is a query planner's, not the source's (ADR-0040), so a row
      -- leads with a name only where a curator claimed the column.
      ${claimedSql('t', 'artists')} AS artists_curated, ${madeJsonSql('t')} AS made,
      -- And the whole set beside it, for the curator's half of the same row: a
      -- title or a date a curator corrected reads as the source's unless the row
      -- says otherwise, and the correction is offered from this list (#731).
      -- Read, never derived — the claim is a fact on the row.
      -- The picture of this museum's own copy of a print is claimed on the link (#3823).
      CASE WHEN et.copy_curated THEN t.curated_fields || 'copy_image_url'::varchar ELSE t.curated_fields END AS curated_fields,
      -- Every museum this work hangs in, since a correction made from one is
      -- the row all of them carry (ADR-0025 decision 2). What it counts is where
      -- the work hangs rather than who can see it today; venueCountSql says why.
      ${venueCountSql('t')} AS venue_count,
      -- And which they are, for the caller this read widens its gate for: the
      -- list names venues whatever their state, which the dialog that corrects
      -- the work needs and a reader must not be served (venuesSql).
      CASE WHEN $2::boolean THEN ${venuesSql('t')} END AS venues,
      t.sitelinks_count, t.is_iconic,
      -- The article a works run chose, in its own edition (#1608, #2717).
      t.wikipedia_url,
      -- The kinds that hold the work here, so a place in several lists each
      -- work once and marks it with its kinds (#1263).
      ${linkKindsSql('et')} AS kind_ids,
      -- Whether the work is here today, and where it is not, when and how it
      -- left (#2622): the last period of the link, which has ended.
      et.here_today, ${workLeftSql('et')} AS left_at,
      -- Whether this caller may mark it seen (#2856): a work a curator's list
      -- shows before it is published takes no tick, since the tick's own gate
      -- refuses it, and nor does one that left before a visit can be recorded.
      ${publishedContentSql('t')} AND ${linkHeldSinceFirstVisitDaySql('et')} AS tickable,
      -- Beside the picture, as it is on the object itself: these files are
      -- served from Wikimedia Commons and a share of them are CC BY or CC BY-SA,
      -- which of a screen that shows a picture ask one thing -- that whoever
      -- took it is named wherever it appears. A list of works is showing them.
      -- A museum with a picture of its own copy of a print shows that one (#1733).
      ${shownPictureColumns('t', 'et')},
      -- And, for a museum that holds one copy of several, the picture they all share, which its curator corrects apart.
      CASE WHEN et.holds_copy
           THEN json_build_object('image_url', t.image_url, 'image_credit', t.metadata->'imageCredit') END AS shared_picture,
      -- Where the object was dug up, for the kind whose works are finds: an
      -- archaeology museum's holdings are things taken from somewhere, and
      -- that somewhere is half of what the object is (ADR-0058). The Rosetta
      -- Stone is a British Museum object and a Fort Julien one -- the fort at
      -- Rashid the run stores from its discovery place -- and a row naming
      -- only the museum tells a traveller the smaller half. Null on every
      -- work no run wrote it for — a painting has a maker, not a find spot.
      ${findSpotJsonSql('t')} AS found_at,
      -- And the site row that spot names, where the catalogue holds one, so
      -- "found at Mycenae" is a way to Mycenae rather than a name (#894): the
      -- Archaeology site with that Wikidata id, if a reader may open it, with
      -- the regions that name it to a reader — the list a link is built from
      -- (readerRegions.ts). Null where the spot is a city, a region, or a
      -- place no site door has written, and the row keeps the words.
      (SELECT json_build_object(
                'id', site.id, 'name', site.name, 'kind_id', sk.id,
                'regions', ${readerRegionsJsonSql('site.id')})
         FROM experiences site
         ${rowKindJoinSql('site', 'sm', 'sk', TODAY)}
        -- The Archaeology membership's type and id (ADR-0084).
        WHERE EXISTS (SELECT 1 FROM ${MEMBERSHIPS} site_member
                       WHERE site_member.experience_id = site.id
                         AND site_member.type = 'site'
                         AND site_member.external_id = t.found_at_item
                         AND ${membershipOfferedSql('site_member')})
          AND ${placeOfferedSql('site')}
          AND ${placeStandsSql('site', TODAY)}
        ORDER BY site.id
        LIMIT 1) AS found_at_site,
      -- The site a curator confirmed the work comes from, where its item names
      -- no place of discovery (#2242): the Dendera zodiac's row in the Louvre
      -- reads "from the Dendera Temple complex". Gated as the spot's site is,
      -- since it is the same way out of a museum's list.
      (SELECT json_build_object(
                'id', site.id, 'name', site.name, 'kind_id', sk.id,
                'regions', ${readerRegionsJsonSql('site.id')})
         FROM find_site_links fsl
         JOIN experiences site ON site.id = fsl.site_id
         ${rowKindJoinSql('site', 'sm', 'sk', TODAY)}
        WHERE fsl.treasure_id = t.id AND fsl.state = 'confirmed'
          -- Only where the item names no find spot: one a later run reads
          -- off the item is the row's own claim, and the link stands behind it.
          AND t.found_at_item IS NULL
          AND ${placeOfferedSql('site')}
          AND ${placeStandsSql('site', TODAY)}
        ORDER BY site.id
        LIMIT 1) AS from_site,
      -- The work it is one cast of, and where the others stand (ADR-0355).
      ${otherCastsJsonSql('t.id', 'et.experience_id')} AS other_casts
    FROM treasures t
    JOIN experience_treasures et ON t.id = et.treasure_id
    JOIN experiences e ON e.id = et.experience_id
    WHERE et.experience_id = $1
      -- The contents follow the container: a refused museum's works are not on
      -- offer to a reader either, and answering with them would put back on
      -- screen exactly what hiding the museum took off it (ADR-0024). A curator
      -- whose scope reaches the museum reads them with it (ADR-0222).
      -- Three predicates, not one: ADR-0025 gates the experience, the link and
      -- the treasure separately, because a published museum can hold newly
      -- written, unread paintings the container gate never reaches. All three
      -- widen on the same boolean, so a curator let past one is let past all;
      -- a reader is served the container only where a membership offers it
      -- (#1275).
      AND ${readableByIdSql('$2::boolean')}
      AND ($2::boolean OR ${publishedContentSql('et')})
      AND ($2::boolean OR ${publishedContentSql('t')})
      -- Not widened with them: a link the source stopped placing here is not
      -- an unread row a curator is being asked about, it is a work the run
      -- found elsewhere or nowhere (ADR-0044), and a curator's list showing it
      -- would put back on screen what the run took off. A work that left on a
      -- stated day is still placed, and goes to the section (#2622).
      AND ${placedLinkSql('et')}
    ORDER BY t.sitelinks_count DESC
  `, [experienceId, maySeeUnread]);

  const today = result.rows.filter((row) => row.here_today);
  return {
    experienceId,
    treasures: today.map(treasureOf),
    total: today.length,
    // Only a dated departure: a work that left on a day nobody states stays off both lists.
    noLonger: result.rows.flatMap((row) => (row.here_today || !row.left_at?.until ? [] : [{ ...treasureOf(row), left: row.left_at }])),
  };
}

/**
 * When and how a work left the place, as `json`: the end of the link's last
 * period, how it ended, and whether seeing it here can be recorded (held on a
 * day a visit can be recorded on, `linkHeldSinceFirstVisitDaySql`). Null on a link
 * with no ended period. `link` is the `experience_treasures` alias.
 */
function workLeftSql(link: string): string {
  return `(SELECT json_build_object(
             'ending', lp.ending,
             'until', CASE WHEN lp.until_year IS NULL THEN NULL ELSE json_build_object(
               'year', lp.until_year, 'month', lp.until_month, 'day', lp.until_day,
               'span', lp.until_span, 'circa', lp.until_circa) END,
             'tickable', ${linkHeldSinceFirstVisitDaySql(link)})
           FROM experience_treasure_periods lp
          WHERE lp.link_id = ${link}.id AND lp.ended
          ORDER BY lp.ordinal DESC
          LIMIT 1)`;
}

/**
 * Get viewed treasure IDs for current user
 * GET /api/users/me/viewed-treasures/ids
 *
 * The works the traveller has seen (`seenWorksSql`): with a visit of their own,
 * or one object with a place they ticked (ADR-0225 decision 28, #3092), the
 * Temple of Dendur ticked reading seen in the Met's list.
 */
export async function getViewedTreasureIds(
  { query: q, caller }: { query: z.output<typeof viewedTreasureIdsQuerySchema>; caller: Express.User },
): Promise<ViewedTreasureIds> {
  const userId = caller.id;
  const experienceId = q.experienceId ?? null;

  let query = `
    SELECT uvt.treasure_id
    FROM ${seenWorksSql('$1')} uvt
  `;

  const params: number[] = [userId];

  if (experienceId) {
    // The record itself is never touched, and stays reachable through the
    // unscoped form below; it is only not *offered* on a work the source no
    // longer places here, exactly as a visit is not offered on a withdrawn point
    // (ADR-0022 decision 4, ADR-0044).
    query += `
      JOIN experience_treasures et ON uvt.treasure_id = et.treasure_id
      WHERE et.experience_id = $2
        AND ${placedLinkSql('et')}
    `;
    params.push(experienceId);
  }

  const result = await pool.query<{ treasure_id: NonNullable<UserVisitsRow['treasure_id']> }>(query, params);

  return {
    viewedTreasureIds: result.rows.map(r => r.treasure_id),
  };
}

/**
 * Mark a treasure as viewed
 * POST /api/users/me/viewed-treasures/:treasureId
 * Body: { experienceId } — the venue it was seen at (a work can be in several),
 * whose visit seeing it writes too (ADR-0199 decision 6, ADR-0219 decision 2).
 */
export async function markTreasureViewed(
  { params: { treasureId }, body, caller }: {
    params: z.output<typeof treasureIdParamSchema>;
    body: z.output<typeof markTreasureViewedBodySchema>;
    caller: Express.User;
  },
): Promise<TreasureViewMarked> {
  // The treasure must exist *and* be one a read could have shown this caller,
  // gated on its own curation_state (ADR-0025): without this, any
  // authenticated caller could POST a guessed id for a `pending` work, get its
  // name echoed back below, and have a visit written on something no read
  // ever offered them (#520's reasoning, unchanged from a place to a work).
  const treasureResult = await pool.query<Pick<TreasuresRow, 'id' | 'name'>>(
    `SELECT t.id, t.name FROM treasures t WHERE t.id = $1 AND ${publishedContentSql('t')}`,
    [treasureId],
  );
  if (treasureResult.rows.length === 0) throw notFound('Treasure not found');
  const treasure = treasureResult.rows[0];

  // The venue, where named, only where the work is linked to it and neither
  // the venue nor the link is unread: without that, a caller who could see
  // this work (checked above) but not this museum, or not this link, would
  // have the venue's visit written and its name echoed back. Read with what
  // the answer's `ticked` says of the two, at the venue's point.
  const named = body.experienceId ?? null;
  const venue = named === null ? undefined : (await pool.query<{ name: string; work: Ticked | null; place: Ticked | null }>(
    `SELECT e.name,
            ${tickedJsonSql({ of: 'work', id: 'et.treasure_id' }, '$3::text', placeStandsAtSql('e'), 'e.id')} AS work,
            ${tickedPlaceJsonSql('e')} AS place
       FROM experience_treasures et
       JOIN experiences e ON e.id = et.experience_id
      WHERE et.experience_id = $1 AND et.treasure_id = $2
        AND ${linkSeenOnVisitSql()}`,
    [named, treasureId, treasure.name],
  )).rows[0];

  // The work's visit, and the venue's on the venue as it stands when the row
  // is written, under the share lock every visit write takes: a venue a merge
  // folds meanwhile takes no visit. The venue's visit and nothing else
  // (#2120): its own points read visited through it, and a whole it is a part
  // of reads it through its part. Seeing a work in Antwerp Cathedral marks the
  // cathedral, which the Belfries of Belgium and France read as one of their
  // belfries, and marks no other belfry.
  const written = await tickWork(caller.id, treasureId, venue ? named : null);

  // What the offer of a date after the tick covers: the work, and the venue
  // where the tick gave it a visit, each at the venue's point. With no venue
  // there is nowhere to read a trip from, and no date is offered.
  const ticked: Ticked[] = [];
  if (venue?.work && written.work_ticked) ticked.push(venue.work);
  if (venue?.place && written.venue_ticked) ticked.push(venue.place);
  return {
    success: true,
    treasureId,
    treasureName: treasure.name,
    experienceId: venue ? named : null,
    experienceName: venue?.name ?? null,
    ticked,
  };
}

/**
 * Unmark a treasure as viewed
 * DELETE /api/users/me/viewed-treasures/:treasureId
 * The work's visit goes with its trips, which the answer carries for its
 * Undo (#2120), and so does the own visit of a place it is one object with,
 * the two being one tick (`workTickPlacesSql`, ADR-0225 decision 28): the
 * Temple of Dendur unseen is the place unticked. A place a reader may no
 * longer be shown keeps its visit, which no Undo could put back. Does NOT
 * unvisit the venue.
 */
export async function unmarkTreasureViewed(
  { params: { treasureId }, caller }: { params: z.output<typeof treasureIdParamSchema>; caller: Express.User },
): Promise<TreasureViewUnmarked> {
  const rows = await removeVisits(
    `SELECT v.id FROM user_visits v
       LEFT JOIN (${workTickPlacesSql('$2')}) pl ON v.experience_id = pl.id
      WHERE v.user_id = $1 AND (v.treasure_id = $2 OR pl.id IS NOT NULL)
      FOR UPDATE OF v`,
    [caller.id, treasureId],
  );
  return { success: true, treasureId, removed: removedVisitsOf(rows) };
}
