/**
 * Curator scope for actions on an experience as a whole.
 *
 * Lives apart from the controllers because more than one of them needs it: an
 * edit, a lifecycle decision, or accepting a source value all change the
 * experience itself rather than its place in one region, and all ask the same
 * question of the caller's scope.
 */

import type { PoolClient } from 'pg';
import { pool } from '../../db/index.js';
import { MEMBERSHIPS, membershipToAnswerSql, placeHoldsKindSql } from '../../db/membership.js';
import { answeringPlaceOfSql } from '../../db/placeWholes.js';
import { placeViewSourcesSql } from '../../db/sourceViews.js';
import { contentsMembershipToAnswerSql } from './waitingCounts.js';
import type { UserRole } from '../../types/auth.js';
import {
  checkCuratorScope, CURATOR_PLACE_SCOPE_EXISTS, CURATOR_SCOPED_REGIONS_CTE, CURATOR_UNRESTRICTED_SCOPE_EXISTS,
} from '../../middleware/auth.js';

/** Whether a region's reads show this caller the places a curator rejected from it, marked: a curator whose scope covers the region, and an admin. */
export async function seesRejectedIn(caller: Express.User | undefined, regionId: number): Promise<boolean> {
  if (caller === undefined || (caller.role !== 'curator' && caller.role !== 'admin')) return false;
  return checkCuratorScope(caller.id, caller.role, regionId);
}

/**
 * Resolve whether a caller may act on this experience, and which region the
 * audit row should name.
 *
 * Such an action changes the experience itself, not its place in one region, so the
 * grant is "any region the experience sits in falls within the caller's
 * scope" — not "the first row Postgres happened to return does" (#450).
 * `CURATOR_SCOPED_REGIONS_CTE` answers that in one query, by intersecting the
 * experience's assignments with the caller's closure.
 *
 * `sourceId` names the source whose answer this is: a membership's, for an
 * answer about one membership of the place. `'place'` asks about the place as a
 * whole, and a curator scoped to a source reaches it when the place holds a
 * membership of that source (`CURATOR_PLACE_SCOPE_EXISTS`, the maintainer's
 * decision on #1893); the source that first brought the place decides nothing
 * (ADR-0143 decision 6).
 *
 * The region it hands back is the audit row's, and deliberately not just some
 * region the experience sits in. `unrestricted` callers — admins, global
 * curators, curators of the experience's source — get `null`: no single
 * region is where their authority came from, and since #442 the log is
 * filtered per row, so naming one arbitrarily would hide the edit from every
 * curator except whoever happens to cover that region. A row naming no region
 * stays visible to all of them. A region-scoped curator gets the lowest-id
 * region of the experience their scope covers — every candidate is a region
 * they genuinely cover, so a fixed choice among them is truthful and keeps the
 * row reproducible.
 *
 * `db` is the client a caller already holds, where it holds one: asking the
 * pool for a second while holding the first waits on itself once every client
 * is held.
 */
export async function resolveExperienceScope(
  userId: number,
  userRole: UserRole,
  experienceId: number,
  sourceId: number | 'place',
  db: Pick<PoolClient, 'query'> = pool,
): Promise<{ permitted: boolean; logRegionId: number | null }> {
  if (userRole === 'admin') return { permitted: true, logRegionId: null };

  // A parameter a statement never names has no type Postgres can infer, so the
  // place's form binds two and the source's three.
  const [unrestricted, params] = sourceId === 'place'
    ? [CURATOR_PLACE_SCOPE_EXISTS, [userId, experienceId]]
    : [CURATOR_UNRESTRICTED_SCOPE_EXISTS, [userId, experienceId, sourceId]];
  const result = await db.query(`${CURATOR_SCOPED_REGIONS_CTE}
    SELECT
      ${unrestricted} AS unrestricted,
      (
        SELECT MIN(er.region_id)
        FROM experience_regions er
        JOIN curator_scoped_regions s ON s.id = er.region_id
        WHERE er.experience_id = $2
      ) AS scoped_region_id
  `, params);

  const row = result.rows[0] as { unrestricted: boolean; scoped_region_id: number | null };
  if (row.unrestricted === true) return { permitted: true, logRegionId: null };
  return { permitted: row.scoped_region_id !== null, logRegionId: row.scoped_region_id };
}

/**
 * The source whose curators may answer a question about this place (#1264),
 * or null where there is no such place.
 *
 * The membership the writer answers decides: an answer about the Capitoline
 * Museums' Archaeology arrival is Archaeology's to give, and a curator scoped
 * to Art Museums alone must not reach it by naming it, nor by naming none. So
 * the membership is chosen as the writer chooses it (`membershipToAnswerSql`):
 * the named one, or, unnamed, the one `prefer` picks: the one waiting for a
 * publish or a decline, or the refused one for a verdict. `'named'` takes only
 * a named membership, for a question the place answers as a whole when none is
 * named (a lifecycle verdict, a conflict). Where no membership answers, the
 * question is the place's as a whole (`'place'`, `resolveExperienceScope`), and
 * a writer refuses a membership the place does not hold.
 */
export async function answeredSourceId(
  experienceId: number,
  membershipId: number | null | undefined,
  prefer: 'waiting' | 'refused' | 'named',
): Promise<number | 'place' | null> {
  const named = membershipId ?? null;
  const answering = prefer === 'named'
    ? `(SELECT own.id FROM ${MEMBERSHIPS} own WHERE own.experience_id = e.id AND own.id = $2::int)`
    : membershipToAnswerSql('e.id', prefer, '$2::int');
  const result = await pool.query<{ source_id: number | null }>(
    `SELECT (SELECT m.source_id FROM ${MEMBERSHIPS} m WHERE m.id = ${answering}) AS source_id
       FROM experiences e WHERE e.id = $1`,
    [experienceId, named],
  );
  if (result.rows.length === 0) return null;
  return result.rows[0].source_id ?? 'place';
}

/**
 * The membership a refusal of unread contents, or its take-back, answers
 * through (`contentsMembershipToAnswerSql`, #1264, #1290) — the one the body
 * names, else the first holding such rows — so its scope is that membership's
 * source's; undefined where none does, and the question is then the place's as
 * a whole ('place', `curatorPlaceScopeExists`).
 */
export async function contentsMembershipId(
  experienceId: number, which: 'unread' | 'refused', named: number | undefined,
): Promise<number | undefined> {
  const result = await pool.query<{ id: number | null }>(
    `SELECT ${contentsMembershipToAnswerSql('$1::int', '$2::int', which)} AS id`, [experienceId, named ?? null],
  );
  return result.rows[0]?.id ?? undefined;
}

/**
 * May this caller see a `pending` row through one of the three by-id reads
 * (`GET /:id`, `/:id/locations`, `/:id/treasures` — ADR-0025)? Admins always
 * may. A curator may when `resolveExperienceScope` says their scope reaches
 * this experience — the same question that function already answers for a
 * curator's *write* actions, asked here for a read instead, so a curator
 * following a queue item through to an object's page sees exactly the object
 * their queue named. Everyone else may not, and the check costs them nothing:
 * an anonymous or non-curator caller returns before touching the database.
 *
 * The relaxation stops here on purpose. It widens `GET /:id`, `/:id/locations`
 * and `/:id/treasures` only — never a list, a count, the map feed or search —
 * because those describe a *set*, and a curator's set has to match a reader's
 * or the two could never agree on what the catalogue offers.
 *
 * Takes `experienceId` alone rather than a pre-fetched `sourceId`, unlike
 * `resolveExperienceScope`: none of the three by-id reads has a source to
 * hand before its row is fetched — the row is exactly what the pending gate
 * is deciding whether to return — so the lookup lives here once instead of
 * being repeated at each of the three call sites.
 *
 * A part of a serial site (ADR-0100) is asked about through its whole: it has
 * no regions of its own, and a curator who answers for Ancient Thebes answers
 * for the Temple of Karnak, as a write on the temple's point is judged. A part
 * that holds a kind of its own answers for itself (`answeringPlaceOfSql`).
 */
export async function maySeeUnreadExperience(
  userId: number | undefined,
  userRole: UserRole | undefined,
  experienceId: number,
): Promise<boolean> {
  if (userRole === 'admin') return true;
  if (!userId || userRole !== 'curator') return false;

  const placeResult = await pool.query<{ scoped_id: number }>(
    `SELECT ${answeringPlaceOfSql('e.id')} AS scoped_id FROM experiences e WHERE e.id = $1`,
    [experienceId],
  );
  if (placeResult.rows.length === 0) return false;

  const { scoped_id: scopedId } = placeResult.rows[0];
  const { permitted } = await resolveExperienceScope(userId, userRole, scopedId, 'place');
  return permitted;
}


/**
 * Scope over every source a place's views come from (`placeViewSourcesSql`):
 * a question about all of them — which of two sources' views the place shows
 * (#1246) — is answered only by a curator who answers for each, the source of
 * a serial site whose view of the place as its component stands included
 * (#2063). The audit row names the first region the authority came from. A
 * place with no membership is out of scope. The sources it was resolved over
 * come back with it, so a writer can refuse once the place holds another (a
 * merge between the check and its lock).
 */
export async function resolveEverySourceScope(
  userId: number,
  userRole: UserRole,
  experienceId: number,
): Promise<{ permitted: boolean; logRegionId: number | null; sourceIds: number[] }> {
  const sources = await pool.query<{ source_ids: number[]; holds: boolean }>(
    `SELECT ${placeViewSourcesSql('$1::int')} AS source_ids,
            ${placeHoldsKindSql('$1::int')} AS holds`, [experienceId],
  );
  const sourceIds = sources.rows[0].source_ids;
  if (!sources.rows[0].holds) return { permitted: false, logRegionId: null, sourceIds };
  let logRegionId: number | null = null;
  for (const sourceId of sourceIds) {
    const scope = await resolveExperienceScope(userId, userRole, experienceId, sourceId);
    if (!scope.permitted) return { permitted: false, logRegionId: null, sourceIds };
    logRegionId ??= scope.logRegionId;
  }
  return { permitted: true, logRegionId, sourceIds };
}

/**
 * Whether the curator's scope reaches a kind's source: what `canAnswer` tells
 * the screen, asked again under the place's lock on the client that holds it,
 * since a role or a scope may have changed between the read and the answer.
 */
export async function answersKind(client: PoolClient, userId: number, experienceId: number, sourceId: number): Promise<boolean> {
  const { rows: [user] } = await client.query<{ role: UserRole }>('SELECT role FROM users WHERE id = $1', [userId]);
  return user !== undefined && (await resolveExperienceScope(userId, user.role, experienceId, sourceId, client)).permitted;
}
