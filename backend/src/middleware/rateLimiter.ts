/**
 * Shared Rate Limiters
 *
 * ALL rate limiters are defined here for consistency.
 * See docs/tech/rate-limiting.md for the full strategy.
 *
 * Tiers:
 * 1. Auth-specific: strict limits on login, register, refresh, etc.
 * 2. Search: moderate limits on search/geocode endpoints (30 req/min)
 * 3. Public read: generous limits for UI-serving read endpoints (60 req/min)
 * 4. Authenticated user: per-IP limits for logged-in user actions (60 req/min)
 * 5. Admin/curator: exempt — protected by requireAuth + requireAdmin/requireCurator,
 *    except the named routes whose repeat costs more than the request, and every
 *    route that asks a paid model (20 req/min, a budget of its own)
 */
import type { RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';

/**
 * A read tier's ceiling, raised only where one IP is not one visitor.
 *
 * Every request in the isolated E2E stack comes from a single browser
 * container, so the per-IP assumption these limits rest on does not hold there:
 * a dozen specs' page loads share one budget. The suite crossed 60 reads a
 * minute the day a twelfth spec arrived (#592), and what that looked like was
 * not a rate-limit error — `GET /api/world-views` answered 429, the client read
 * the rejection as an empty list, and the app drew the "fresh installation"
 * screen with no world view to adopt. Nothing in the failure named the limit.
 *
 * The default is the production value, so an unset or unreadable environment is
 * the strict one, and `docker-compose.test.yml` is the only place that raises
 * it. Raised rather than switched off: a runaway loop should still be stopped
 * by something.
 */
export function readCeiling(variable: string, production: number): number {
  const raw = process.env[variable];
  const parsed = raw === undefined ? NaN : Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : production;
}

// =============================================================================
// Auth Rate Limiters (strict)
// =============================================================================

export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 attempts per window
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many login attempts, please try again later' },
});

/**
 * Asking for a sign-up letter, the first or another. Whoever asks names the
 * address, so this is also how many letters one IP can have us send to
 * somebody else: enough for a sign-up whose letter goes astray, and no more.
 */
export const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5, // 5 letters per hour per IP
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many sign-up letters asked for. Try again in an hour.' },
});

/** Asking for a letter to a person who forgot the password (#640), for the reason `registerLimiter` gives and in a bucket of its own. */
export const forgotPasswordLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5, // 5 letters per hour per IP
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many letters asked for. Try again in an hour.' },
});

export const refreshLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 30, // 30 refreshes per minute
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later' },
});

/** Reading a sign-up link and finishing the sign-up with it, one budget for both: each takes a token of 32 random bytes. */
export const signUpLinkLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 10, // 10 attempts per minute per IP
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later' },
});

/** Reading the link of a letter about a forgotten password and choosing another password with it, one budget for both, as a sign-up's. */
export const passwordResetLinkLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 10, // 10 attempts per minute per IP
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later' },
});

export const exchangeCodeLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 10, // 10 attempts per minute per IP
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later' },
});

/** Cancelling a deletion and erasing at once, one budget for both: each takes a one-time token of 32 random bytes. */
export const deletionChoiceLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 10, // 10 attempts per minute per IP
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later' },
});

// =============================================================================
// Search Rate Limiter
// =============================================================================

export const searchLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: readCeiling('RATE_LIMIT_SEARCH_MAX', 30), // 30 searches per minute per IP
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many search requests, please try again later' },
});

// =============================================================================
// Public Read Rate Limiter
// =============================================================================

/**
 * Public read endpoints (world views, regions, experiences, etc.)
 * Generous limit since these serve the main UI for all visitors.
 */
export const publicReadLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: readCeiling('RATE_LIMIT_PUBLIC_READ_MAX', 60), // 60 requests per minute per IP
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later' },
});

/**
 * The world map's hover card asking for one place's picture once the pointer
 * rests on a pin (#927): its own budget, so a visitor running the pointer over
 * a dense map spends none of the reads the region lists and cards share.
 */
export const pictureHoverLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120, // rests per minute per IP: twice the public read's, since a rest costs one indexed row
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later' },
});

/**
 * A region's map asking for the outlines and lines in its view as it comes to
 * rest (ADR-0241): its own budget, so a reader zooming and panning a region
 * spends none of the reads its list and cards share. It asks once per whole
 * zoom and per pan past the box it holds, each a statement of tens of
 * milliseconds.
 */
export const groundsInViewLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120, // views per minute per IP: twice the public read's, as the hover picture's
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later' },
});

/**
 * A region's list asking for the lines and pictures of the rows it comes to
 * (#3718): its own budget, so somebody scrolling through Europe spends none of
 * the reads its cards share. A read is one indexed statement over a hundred ids.
 */
export const placeCardsLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120, // per minute per IP: at a hundred places each, more than twice Europe's whole list
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later' },
});

// =============================================================================
// Authenticated User Rate Limiter
// =============================================================================

/**
 * Authenticated user actions (visited regions, experiences, treasures, etc.)
 * Per-IP limiting for logged-in users.
 */
export const authenticatedLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 60, // 60 requests per minute per IP
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later' },
});

/**
 * A traveller's download of everything they recorded (#591): a whole-account
 * read, which holds one pool client for its transaction and runs a statement
 * per world view, so sixty a minute of it from one address could keep the pool
 * from every other request. Six are both files and a few tries again.
 */
export const dataExportLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 6,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many downloads, please try again in a minute' },
});

/**
 * A curator reading an outline off OpenStreetMap or Commons (#2471), for its
 * preview and again for its save: each may send one request to a service that
 * asks for restraint, and repairs a shape of up to a quarter of a million
 * vertices. Twenty a minute is ten outlines looked at and saved.
 */
export const outlineReadLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many outlines at once. Try again in a minute.' },
});

// =============================================================================
// Expensive Admin Operation Rate Limiter
// =============================================================================

/**
 * Admin operations that are long-running *and* destructive, where a repeat
 * request costs more than the request itself.
 *
 * A re-match deletes every `region_members` row for a world view and then spends
 * 20–130 seconds re-resolving them, holding a pool client for the write
 * transaction at the end. The endpoint already answers 409 while one is running,
 * which stops concurrent runs but not a rapid succession of them — each destroys
 * the previous one's output. The limit is deliberately small: firing this more
 * than a few times a minute is a mistake, not a workflow.
 *
 * Kept separate from `authenticatedLimiter` rather than applied to the whole
 * admin mount, because admin bulk workflows (batch match acceptance, geometry
 * compute) legitimately issue many requests in a minute and must not be caught
 * by a limit sized for this one.
 */
export const expensiveAdminLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests for this operation, please try again later' },
});

// =============================================================================
// Paid Model Call Rate Limiter
// =============================================================================

/**
 * Every route whose request asks a paid language model (#2929): the curator's
 * AI geocode, the world-view editor's group suggestions, and the admin's
 * import, extraction and review calls. Each request spends on the
 * deployment's key, so a repeat costs money whoever sends it.
 *
 * A bucket of its own rather than `expensiveAdminLimiter`'s: that one's five a
 * minute is sized for a single long, destructive operation, and a person asking
 * a model about one division, region or interview question after another sends
 * more than five in ordinary work; sharing it would also let a re-match or a
 * dump build spend the budget of a model call, and the reverse. Twenty a minute
 * is above a person reading each answer, which takes seconds to arrive, and
 * holds a runaway client to 1,200 calls an hour.
 */
export const modelCallLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many AI requests, please try again later' },
});

/** The extraction answer's actions that ask the interview model. */
const EXTRACTION_ACTIONS_THAT_ASK: ReadonlySet<unknown> = new Set(['answer', 'delete_rule']);

/**
 * `POST /api/admin/wv-extract/answer`: the model-call budget for the actions
 * that ask the interview model, and none for the rest. Accepting or skipping a
 * question, or saving or discarding a proposed rule, asks no model, so a run
 * of quick presses neither meets a refusal nor spends the budget the other
 * model routes share. A route mounts it as its `bodyLimiter`, since it reads the
 * body the route has parsed.
 */
export const extractionAnswerLimiter: RequestHandler = (req, res, next) => {
  const action: unknown = (req.body as { action?: unknown } | undefined)?.action;
  if (EXTRACTION_ACTIONS_THAT_ASK.has(action)) return modelCallLimiter(req, res, next);
  next();
};
