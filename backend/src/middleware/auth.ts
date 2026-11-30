import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken, updateUserLastSeen } from '../services/authService.js';
import type { JWTPayload, UserRole } from '../types/auth.js';
import { pool } from '../db/index.js';
// =============================================================================
// Extended Request Types
// =============================================================================

export interface AuthenticatedRequest extends Request {
  user?: Express.User;
  jwtPayload?: JWTPayload;
}

// =============================================================================
// Middleware: requireAuth
// =============================================================================
/**
 * Requires a valid JWT access token.
 * Populates req.user with the authenticated user.
 *
 * And marks the response the caller's own, so no cache keeps it — the
 * browser's included. What sits behind this middleware is one reader's data:
 * their visited regions and experiences, their profile with its email, an
 * admin's or a curator's screen — a traveller's history and personal contacts,
 * the levels only their owner reads (`docs/security/SECURITY.md` § Data
 * Classification). A shared cache is already kept out of most
 * of it by RFC 9111 § 3.5, which excludes the answer to a request that carried
 * `Authorization` — though not from everything this middleware fronts: it
 * takes the token from the query string too (below), for the one caller that
 * cannot send a header at all — the streams `EventSource` opens. Their
 * requests carry no `Authorization`, so `private` rather than § 3.5 is what
 * forbids the shared cache there, and the `Vary` appended below selects
 * nothing for them. The browser's private cache is not
 * kept out by either, and with Express's defaults — an ETag, no freshness —
 * it stores the body and serves it back on `304` after sign-out, on whatever
 * machine the traveller signed in from. `no-store` where `optionalAuth` says
 * `no-cache`: those bodies are public data shaped by the caller, large, and
 * worth a revalidation round-trip; the ones this rule is *for* are the
 * caller's own and small — an id list, a profile.
 *
 * Not everything behind this middleware is. Some of it is public reference
 * data that happens to be admin-gated — GADM's boundaries at full resolution,
 * gated because the editor is the only caller rather than because the answer
 * is anyone's own. Every route
 * states its own policy (`api/route.ts`, ADR-0071), and the registry sets it
 * after this middleware, where `setHeader` replaces: those reads and the
 * streams say `private, no-cache` (`revalidate`), the admin images
 * `private, max-age` (`{ maxAge }`). `shared-revalidate` belongs to `public`
 * routes alone, and a gated route lets a shared cache keep its answer only
 * by writing down why (`{ maxAge, shared: reason }`) — the admin image proxy,
 * `public, max-age=86400`, because what it returns is a Wikimedia Commons
 * picture unchanged. `routerOf` refuses the rest, and a route written around
 * the registry with its path spelled out fails the backend's lint.
 * The header itself goes on ahead of the token check, so every
 * answer out of here carries it, the 401s included (#710, the `requireAuth`
 * half of #597's rule).
 */
export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'private, no-store');
  // `res.vary` appends; `setHeader('Vary', …)` would replace the `Origin`
  // CORS put there.
  res.vary('Authorization');

  const authHeader = req.headers.authorization;

  // Support token in query parameter for SSE (EventSource can't send headers)
  const queryToken = typeof req.query.token === 'string' ? req.query.token : null;

  if (!authHeader?.startsWith('Bearer ') && !queryToken) {
    res.status(401).json({ error: 'Authorization header required' });
    return;
  }

  const token = queryToken || authHeader!.substring(7);
  const payload = verifyAccessToken(token);

  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired token' });
    return;
  }

  // Set user info on request
  req.jwtPayload = payload;
  req.user = {
    id: payload.sub,
    uuid: payload.uuid,
    email: null,
    displayName: null,
    role: payload.role,
    avatarUrl: null,
    emailVerified: false,
  };

  // Update last seen (fire and forget)
  updateUserLastSeen(payload.sub).catch(() => {});

  next();
}

// =============================================================================
// Middleware: requireAdmin
// =============================================================================
/**
 * Requires the authenticated user to have admin role.
 * Must be used AFTER requireAuth.
 */
export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  if (req.user.role !== 'admin') {
    res.status(403).json({ error: 'Admin access required' });
    return;
  }

  next();
}

// =============================================================================
// Middleware: optionalAuth
// =============================================================================
/**
 * Attempts to authenticate the user but doesn't fail if no auth provided.
 * Useful for endpoints that behave differently for authenticated users.
 *
 * Which is why it also marks the response private to its caller. A handler
 * behind this middleware reads `req.user` to shape its answer — curator
 * rejection visibility, an admin's 200 where a visitor gets 404, a reader's
 * own `is_new` — so the body is not a shared representation of one URL, and
 * Express's default ETag + `Vary: Origin` says nothing about who asked. A
 * proxy, or a future CDN, could store one caller's answer under the URL alone
 * and hand it to the next. `private` forbids that for any shared cache;
 * `no-cache` (not `no-store`) leaves the browser its revalidation round-trip —
 * a region's list, its locations and its geometry all answer 304 to a
 * conditional request today, and the origin answers every revalidation for
 * the *current* caller, so a stored variant is never served to the wrong one.
 * `Vary: Authorization` keys whatever private cache does store it on the
 * caller — which also bounds the round-trip for a signed-in reader: a stored
 * variant is selectable only under the token it was stored with, and the
 * access token rotates every 15 minutes, so they get the 304 within one
 * token's lifetime and a full body on the first read after each refresh. An
 * anonymous reader, who sends no token, keeps it unconditionally. The rule
 * lives here rather than on each route so a read added tomorrow carries it
 * by carrying the middleware (#597).
 */
export function optionalAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'private, no-cache');
  // `res.vary` appends; `setHeader('Vary', …)` replaces. CORS already puts
  // `Origin` there, and clobbering it would trade one caching bug for another.
  res.vary('Authorization');

  const authHeader = req.headers.authorization;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.substring(7);
    const payload = verifyAccessToken(token);

    if (payload) {
      req.jwtPayload = payload;
      req.user = {
        id: payload.sub,
        uuid: payload.uuid,
        email: null,
        displayName: null,
        role: payload.role,
        avatarUrl: null,
        emailVerified: false,
      };

      updateUserLastSeen(payload.sub).catch(() => {});
    }
  }

  next();
}

// =============================================================================
// Middleware: requireCurator
// =============================================================================
/**
 * Requires the authenticated user to have curator or admin role.
 * Must be used AFTER requireAuth.
 */
export function requireCurator(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  if (req.user.role !== 'curator' && req.user.role !== 'admin') {
    res.status(403).json({ error: 'Curator access required' });
    return;
  }

  next();
}

// =============================================================================
// Helper: Check Curator Scope
// =============================================================================
/**
 * Checks if a curator has permission for the given region, and optionally for
 * the place `experienceId` whose place in it is being changed. Admin always has
 * access. Checks global scope, then a source scope over a source the place
 * holds a membership of (the place as a whole, `curatorPlaceScopeExists`'s
 * rule, #1893), then walks up the region hierarchy via recursive CTE.
 */
export async function checkCuratorScope(
  userId: number,
  userRole: UserRole,
  regionId: number,
  experienceId?: number,
): Promise<boolean> {
  // Admin bypass
  if (userRole === 'admin') return true;

  // Check global scope
  const globalResult = await pool.query(
    `SELECT id FROM curator_assignments WHERE user_id = $1 AND scope_type = 'global' LIMIT 1`,
    [userId],
  );
  if (globalResult.rows.length > 0) return true;

  // Check a source scope over the place, where the caller names one
  if (experienceId !== undefined) {
    const sourceResult = await pool.query(
      `SELECT ${curatorPlaceScopeExists('$2')} AS permitted`,
      [userId, experienceId],
    );
    if (sourceResult.rows[0]?.permitted === true) return true;
  }

  // Check region scope: walk up the region hierarchy
  const regionResult = await pool.query(
    `WITH RECURSIVE ancestors AS (
       SELECT id FROM regions WHERE id = $2
       UNION ALL
       SELECT r.id FROM regions r
       JOIN ancestors a ON r.id = (SELECT parent_region_id FROM regions WHERE id = a.id)
       WHERE (SELECT parent_region_id FROM regions WHERE id = a.id) IS NOT NULL
     )
     SELECT ca.id FROM curator_assignments ca
     JOIN ancestors a ON ca.region_id = a.id
     WHERE ca.user_id = $1 AND ca.scope_type = 'region'
     LIMIT 1`,
    [userId, regionId],
  );

  return regionResult.rows.length > 0;
}

/**
 * The region a curator's act is logged under (#863): the one they had open,
 * where the place lies in it or below it and the actor's own scope covers it,
 * else the region their scope check found. A row's region decides which
 * curators read it (`curator_scoped_regions`) and whether a curator may read
 * the place's log at all (`resolveCurationLogScope`), so a region outside the
 * actor's scope would hide the act from the curators of the region it happened
 * in, and a region the place is not in would open its log to that region's
 * curators.
 */
export async function loggedRegion(
  caller: Express.User,
  experienceId: number,
  openRegionId: number | undefined,
  logRegionId: number | null,
): Promise<number | null> {
  if (openRegionId === undefined || openRegionId === logRegionId) return logRegionId;
  const placed = await pool.query<{ placed: boolean }>(
    `WITH RECURSIVE below AS (
       SELECT id FROM regions WHERE id = $2
       UNION ALL
       SELECT r.id FROM regions r JOIN below b ON r.parent_region_id = b.id
     )
     SELECT EXISTS (SELECT 1 FROM experience_regions er
                     WHERE er.experience_id = $1 AND er.region_id IN (SELECT id FROM below)) AS placed`,
    [experienceId, openRegionId],
  );
  if (!placed.rows[0]?.placed) return logRegionId;
  return await checkCuratorScope(caller.id, caller.role, openRegionId) ? openRegionId : logRegionId;
}

// =============================================================================
// Helper: Curator-Scoped Regions
// =============================================================================
/**
 * SQL prelude naming `curator_scoped_regions`: every region a curator's
 * region-scoped assignments cover — each assigned region plus everything
 * beneath it. Same set as `checkCuratorScope`'s ancestor walk, reached from
 * the other end, so it can filter a result set rather than answer about one
 * region. Prepend it to a query and reference the CTE in a predicate.
 *
 * The curator's user id must be `$1` in any query that uses this.
 */
export const CURATOR_SCOPED_REGIONS_CTE = `
  WITH RECURSIVE curator_scoped_regions AS (
    SELECT ca.region_id AS id
    FROM curator_assignments ca
    WHERE ca.user_id = $1 AND ca.scope_type = 'region' AND ca.region_id IS NOT NULL
    UNION
    SELECT r.id
    FROM regions r
    JOIN curator_scoped_regions s ON r.parent_region_id = s.id
  )`;

/**
 * SQL fragment: is this caller's curator scope unrestricted for an experience
 * of the given source? True for a global assignment, or a source assignment
 * naming that source — the two scope types that reach past any one region, so
 * a caller holding either sees the experience whole.
 *
 * It matches nothing else `curator_assignments.scope_type` may hold. That is a
 * property, not an omission: a legacy `source` row (#452) yields *no* scope
 * rather than wrong scope, which `docs/security/asvs-checklist.yaml` V8.2.2
 * asserts. Kept here in one piece so the two queries that ask this question
 * cannot drift apart when the scope set changes.
 *
 * Expects `$1` = curator user id. Where the source comes from is the caller's
 * choice, and it is not a free-form string: a query about one experience knows
 * the source up front and binds it as `$3`, while a query returning many rows
 * has a different source per row and must correlate on the column instead.
 * Passing `$3` there would compare every row against one request parameter, and
 * a source curator who did not happen to filter by their own source would
 * silently lose the scope they hold. `m.source_id` is the column for a row a
 * membership asks about (#1264): the review queue's arrivals and held proposals
 * belong to the membership's source, not to the source that brought the place.
 * A question about the place as a whole asks `curatorPlaceScopeExists` instead:
 * the source that first brought a place decides nothing (ADR-0143 decision 6).
 */
export function curatorUnrestrictedScopeExists(
  source: '$3' | 'm.source_id' = '$3',
  user: '$1' | '$4' = '$1',
): string {
  return `
    EXISTS (
      SELECT 1 FROM curator_assignments ca
      WHERE ca.user_id = ${user}
        AND (ca.scope_type = 'global' OR (ca.scope_type = 'source' AND ca.source_id = ${source}))
    )`;
}

/**
 * SQL fragment: is this caller's curator scope unrestricted for the place
 * `place` as a whole: its name, picture and coordinate, which every kind of
 * the place shows? True for a global assignment, or a source assignment naming
 * a source the place holds a membership of. One such source is enough (the
 * maintainer's decision on #1893): a Places of worship curator curates the
 * Ajanta Caves, which UNESCO brought first, since Places of worship holds them
 * too. The source that first brought the place decides nothing (ADR-0143
 * decision 6). `place` is an SQL expression naming the place's id; `$1` or `$4`
 * the curator, as for `curatorUnrestrictedScopeExists`.
 */
export function curatorPlaceScopeExists(place: '$2' | `${string}.id`, user: '$1' | '$2' | '$4' = '$1'): string {
  return `
    EXISTS (
      SELECT 1 FROM curator_assignments ca
      WHERE ca.user_id = ${user}
        AND (ca.scope_type = 'global'
             OR (ca.scope_type = 'source'
                 AND EXISTS (SELECT 1 FROM source_records held_by
                              WHERE held_by.experience_id = ${place} AND held_by.source_id = ca.source_id)))
    )`;
}

/**
 * SQL expression: may this curator act on the row's experience `e` as a whole?
 * The question `resolveExperienceScope` answers for one experience, asked of
 * every row of a list (#613): an unrestricted scope for the place
 * (`curatorPlaceScopeExists`), or a region-scoped assignment on any region the experience sits in
 * or on an ancestor of one. That is `CURATOR_SCOPED_REGIONS_CTE`'s set reached
 * from the other end, walking up from the row rather than down from the
 * assignments, so it needs no prelude and takes the user from whichever
 * parameter the list binds it as. The UI shows a curate affordance by it; the
 * server's own check on every write stays what decides. `alias` names the
 * row's experience where a list calls it something else than `e`.
 */
export function canCurateExperienceSql(user: '$1' | '$2' | '$4', alias = 'e'): string {
  const place: `${string}.id` = `${alias}.id`;
  return `(${curatorPlaceScopeExists(place, user)}
    OR EXISTS (
      WITH RECURSIVE up AS (
        SELECT er_up.region_id AS id FROM experience_regions er_up WHERE er_up.experience_id = ${alias}.id
        UNION
        SELECT r_up.parent_region_id FROM regions r_up JOIN up ON r_up.id = up.id WHERE r_up.parent_region_id IS NOT NULL
      )
      SELECT 1 FROM up JOIN curator_assignments ca_up
        ON ca_up.region_id = up.id AND ca_up.user_id = ${user} AND ca_up.scope_type = 'region'
    ))`;
}

/** The single-experience form, which binds the source as `$3`. */
export const CURATOR_UNRESTRICTED_SCOPE_EXISTS = curatorUnrestrictedScopeExists();

/** The single-place form, which binds the place as `$2`. */
export const CURATOR_PLACE_SCOPE_EXISTS = curatorPlaceScopeExists('$2');
