/**
 * Fetch utility for API calls
 */

import type { SessionStarted } from './client.generated';
import { jwtDecode } from 'jwt-decode';

export const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001';
export const MARTIN_URL = import.meta.env.VITE_MARTIN_URL || 'http://localhost:3000';

// In-memory access token (set by auth provider)
let accessToken: string | null = null;

// Deduplicates concurrent refresh calls — only one refresh request at a time.
// Shared across apiFetch and useAuth to prevent token rotation race conditions.
let pendingRefresh: Promise<SessionStarted | RefreshFailed> | null = null;

// Listener notified after every successful refresh — useAuth registers here
// so its local tokenExpiresAt + user state stays in sync when refreshSession
// is invoked from outside the hook (e.g. ensureFreshToken / apiFetch's 401
// retry). Without this, useAuth.isTokenExpired() would still see the old
// expiry and trigger a redundant refresh on the next request.
type RefreshSuccessListener = (data: SessionStarted) => void;
let onRefreshSuccess: RefreshSuccessListener | null = null;

export function setRefreshSuccessListener(listener: RefreshSuccessListener | null): void {
  onRefreshSuccess = listener;
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

/**
 * Why a refresh renewed nothing: `refused`, the server answered that the
 * refresh cookie holds no session (401: none, revoked or expired), so the
 * session is over; `unreachable`, no answer about the session came back (the
 * network, the server failing, `refreshLimiter`'s 429), so nothing is known
 * about it and the tab keeps what it holds (#2506).
 */
export interface RefreshFailed { failed: 'refused' | 'unreachable' }

/** Whether a refresh renewed the session. */
export function renewed(result: SessionStarted | RefreshFailed): result is SessionStarted {
  return !('failed' in result);
}

/** How long a tab waits for another's renewal. */
const RENEWAL_WAIT_MS = 10_000;

/**
 * Runs `renew` in one tab of the browser at a time. The tabs share the refresh
 * cookie and each token renews once, so of two tabs renewing together the
 * second would send a used one, which the server reads as a theft and ends the
 * session in both. Waiting its turn, it sends the cookie the first was given.
 * The wait has an end, so a request that stalls in one tab does not hold the
 * others: a tab that gave up reads as one the server did not answer. Only the
 * wait is cut short, since a renewal under way may already have spent the token.
 * A page without the lock (one not served over HTTPS) renews as it did.
 */
async function oneTabAtATime<T>(renew: () => Promise<T>): Promise<T> {
  const locks = (navigator as Partial<Navigator>).locks;
  return locks ? locks.request('tyr-session-renewal', { signal: AbortSignal.timeout(RENEWAL_WAIT_MS) }, renew) : renew();
}

/**
 * Reads an answer nobody needs to its end. A request ends for the browser only
 * once its body is read: left unread, it holds a connection to the server open.
 * Never waited for, and a body that fails to arrive changes nothing.
 */
export async function readToEnd(response: Response): Promise<void> {
  try {
    await response.arrayBuffer();
  } catch {
    // The status was the answer; the body only had to stop.
  }
}

/**
 * Centralized token refresh — deduplicates concurrent calls across the entire app,
 * and takes its turn among the browser's tabs (`oneTabAtATime`).
 * Both apiFetch and useAuth must use this to prevent token rotation race conditions
 * (concurrent refreshes trigger reuse detection which revokes the entire token family).
 */
export async function refreshSession(): Promise<SessionStarted | RefreshFailed> {
  if (pendingRefresh) return pendingRefresh;

  pendingRefresh = (async (): Promise<SessionStarted | RefreshFailed> => {
    try {
      const response = await oneTabAtATime(() => fetch(`${API_URL}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
      }));
      if (response.ok) {
        // The session the refresh cookie renewed, held to SessionStarted on the server.
        const data = await response.json() as SessionStarted;
        accessToken = data.accessToken;
        // Notify useAuth so it can update its local tokenExpiresAt + user state.
        onRefreshSuccess?.(data);
        return data;
      }
      void readToEnd(response);
      return { failed: response.status === 401 ? 'refused' : 'unreachable' };
    } catch {
      return { failed: 'unreachable' };
    } finally {
      pendingRefresh = null;
    }
  })();

  return pendingRefresh;
}

/**
 * Is the token in hand good for more than another minute?
 *
 * A token that cannot be decoded counts as not fresh — the refresh path is the
 * safe place for something unreadable to end up.
 */
function tokenIsFresh(token: string): boolean {
  return secondsLeftOn(token) > 60;
}

/**
 * Is the token in hand still accepted at all?
 *
 * Weaker than `tokenIsFresh` by exactly the 60-second margin, and the two are
 * not interchangeable: *expiring* is a reason to refresh, *spent* is a reason to
 * give up. Conflating them signs people out of live sessions.
 */
function tokenNotExpired(token: string): boolean {
  return secondsLeftOn(token) > 0;
}

/**
 * How much life the token has left, in seconds. Zero for one that cannot be
 * decoded — the refresh path is the safe place for something unreadable to end
 * up, and a token nobody can read is not one to send.
 */
function secondsLeftOn(token: string): number {
  // Decode JWT payload to check expiry (no verification needed — server validates)
  try {
    const payload = jwtDecode<{ exp?: number }>(token);
    if (!payload.exp) return 0;
    return payload.exp - Math.floor(Date.now() / 1000);
  } catch {
    return 0;
  }
}

/**
 * The account a token names (`sub`, the user's id), or null for no token or
 * one that cannot be read.
 */
function accountOf(token: string | null): number | null {
  if (!token) return null;
  try {
    return jwtDecode<{ sub?: number }>(token).sub ?? null;
  } catch {
    return null;
  }
}

const ACCOUNT_CHANGED = 'Nothing was sent. Another tab signed in to a different account, and this tab now uses it.';

// The account the tab holds: the signed-in traveller `useAuth` last committed,
// or the one a refresh has just returned, and null for none. A call made with
// no token in hand is made as this account.
let heldAccount: number | null = null;

export function setHeldAccount(account: number | null): void {
  heldAccount = account;
}

export function getHeldAccount(): number | null {
  return heldAccount;
}

/** The account a call is made as: the one its token names, or the tab's where it holds no token. */
export function accountMadeAs(): number | null {
  return accountOf(accessToken) ?? heldAccount;
}

/**
 * A request is sent as the account it was made by, and never as another. The
 * refresh cookie is shared by every tab, so a refresh can return the session
 * another tab signed in: a request the tab made as one traveller, a restored
 * visit or a trip's date, would then be sent, or retried, as the other. The
 * call fails instead, and `useAuth` forgets the first traveller on the same
 * refresh (`forgetIdentity`). Only a tab that has held no account, as before
 * the first refresh on page load, makes a call as no one, which any session
 * may then take; a send with no token goes as no one. An act of two requests
 * asks it between them too (`deleteAccount`).
 */
export function refuseAnotherAccount(madeAs: number | null): void {
  const sending = accountOf(accessToken);
  if (madeAs !== null && sending !== null && sending !== madeAs) throw new Error(ACCOUNT_CHANGED);
}

/**
 * Ensure the access token is fresh (not expired or expiring within 60s).
 * Used before SSE connections where EventSource can't handle 401 retry.
 *
 * **Best-effort**: when the refresh fails it hands back the token it already
 * had. That is deliberate, and the 60-second margin is why — a refresh is
 * attempted while the token in hand is still valid, so a transient failure (a
 * network blip, `refreshLimiter` answering 429) leaves a token that works for
 * up to another minute, and an SSE caller that opens its stream with it gets
 * its work done. See `requireFreshToken` for the caller that must not guess.
 */
export async function ensureFreshToken(): Promise<string | null> {
  if (!accessToken) return null;
  if (tokenIsFresh(accessToken)) return accessToken;

  // Token expired or expiring soon — refresh via centralized shared refresh
  await refreshSession();
  return accessToken;
}

/**
 * The token, or `null` when there is no *live* one to send.
 *
 * The strict counterpart of `ensureFreshToken`, for the caller whose endpoint
 * answers 401 for a reason of its own (`changePassword`): a spent token there
 * collects `requireAuth`'s own 401 and turns "your session is over" into a
 * sentence about the request, and the two must not be confused.
 *
 * Strict about what is *spent*, not about what is merely *expiring*. A failed
 * refresh is not proof of anything — `refreshSession()` answers a failure for a
 * rejected refresh, for `refreshLimiter`'s 429 and for a network blip alike —
 * so a token with seconds left is still handed over: it reaches the endpoint and
 * gets the real answer. Refusing it would sign someone out of a live session
 * over a blip. The narrow window where such a token expires *in flight* is left
 * to the endpoint's own 401 — a race worth losing occasionally, against a false
 * sign-out that would happen every time.
 */
export async function requireFreshToken(): Promise<string | null> {
  if (!accessToken) return null;
  if (tokenIsFresh(accessToken)) return accessToken;

  if (renewed(await refreshSession())) return accessToken;

  return tokenNotExpired(accessToken) ? accessToken : null;
}

/**
 * A request's headers, with the token given. A caller's own `Authorization`
 * wins: `getCurrentUser` sends the token the OAuth flow has just received,
 * before it is the in-memory one (ADR-0073 decision 2).
 *
 * `Content-Type` goes only on a request with a body. `application/json` is not
 * a CORS-safelisted type, so on a bodiless GET it made every read a
 * non-simple request and cost an anonymous reader a preflight before each one
 * (#1542); without it, and without a token, the read is a simple request. The
 * generated client names the type itself on every call that sends JSON.
 */
function buildJsonHeaders(options?: RequestInit, token: string | null = accessToken): Headers {
  const headers = new Headers(options?.headers);
  if (options?.body != null && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (token && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`);
  return headers;
}

/** One field a refusal names: where in the body, and what was wrong with it. */
export interface FieldIssue {
  /** The field's path in the request body, dotted (`description`, `members.0.id`). */
  path: string;
  message: string;
}

/**
 * The field issues a validation refusal carries in `details`
 * (`errorHandler.ts` answers a Zod failure with its issues there). Anything
 * that is not an issue list reads as none.
 */
function fieldIssuesOf(details: unknown): FieldIssue[] {
  if (!Array.isArray(details)) return [];
  return details.flatMap((issue: unknown) => {
    if (typeof issue !== 'object' || issue === null) return [];
    const { path, message } = issue as { path?: unknown; message?: unknown };
    if (typeof message !== 'string') return [];
    const dotted = Array.isArray(path) ? path.map(String).join('.') : '';
    return [{ path: dotted, message }];
  });
}

/**
 * The message a refusal is shown with: the server's sentence, and where the
 * refusal names fields, the first of them — "Validation error" alone names
 * nothing a person can change (#448).
 */
function refusalMessage(sentence: string | undefined, status: number, issues: FieldIssue[]): string {
  const base = sentence || `HTTP ${status}`;
  if (issues.length === 0) return base;
  const [first] = issues;
  const named = first.path ? `${first.path}: ${first.message}` : first.message;
  const more = issues.length > 1 ? ` (and ${issues.length - 1} more)` : '';
  return `${base} — ${named}${more}`;
}

/**
 * A refused request: its message is the server's sentence where it sent one,
 * with the first field a validation refusal names; `code` is the
 * machine-readable reason some answers carry (`SIGN_UP_LINK_DEAD`),
 * `fieldIssues` every field the refusal names, and `answer` the whole body,
 * for a refusal that carries more than its sentence (the regions a world view
 * cannot be made visible without).
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** The server's own sentence, absent where the answer carried none. */
    readonly sentence: string | undefined,
    readonly code: string | undefined,
    readonly fieldIssues: readonly FieldIssue[] = [],
    readonly answer: Readonly<Record<string, unknown>> = {},
  ) {
    super(message);
  }
}

async function parseJsonResponse<T>(response: Response, noContent: () => T): Promise<T> {
  if (response.status === 204) return noContent();
  if (!response.ok) {
    const error: { error?: string; code?: string; details?: unknown } = await response.json().catch(() => ({}));
    const issues = fieldIssuesOf(error.details);
    throw new ApiError(refusalMessage(error.error, response.status, issues), response.status, error.error, error.code, issues, error);
  }
  // A picture and a table are answered as bytes, which the generated types call a Blob: a table read as text loses its byte-order mark.
  if (/^(?:image\/|text\/csv)/.test(response.headers?.get('Content-Type') ?? '')) return response.blob() as Promise<T>;
  return response.json();
}

/** What a call says when its session could not be renewed for want of an answer, and nothing was sent again (#2506). */
const SESSION_UNREACHABLE = 'Your session could not be renewed just now, so nothing was done. Try again in a moment.';

async function authFetchParsed<T>(url: string, options: RequestInit | undefined, noContent: () => T): Promise<T> {
  const madeAs = accountMadeAs();
  // Proactively refresh token before it expires (prevents 401 round-trip)
  await ensureFreshToken();
  refuseAnotherAccount(madeAs);

  const response = await fetch(url, { ...options, headers: buildJsonHeaders(options) });
  if (response.status !== 401) return parseJsonResponse<T>(response, noContent);

  // Token may have expired, try centralized refresh. Uses shared
  // refreshSession() to prevent token rotation race conditions.
  const result = await refreshSession();
  if (!renewed(result)) {
    // A refused refresh ends the session: the app leaves the signed-in state.
    // An unreachable one says nothing of it, so the traveller stays signed in
    // and the call says why nothing was done (#2506).
    if (result.failed === 'unreachable') {
      void readToEnd(response);
      throw new ApiError(SESSION_UNREACHABLE, 503, undefined, 'SESSION_UNREACHABLE');
    }
    window.dispatchEvent(new CustomEvent('auth:session-expired'));
    return parseJsonResponse<T>(response, noContent);
  }

  void readToEnd(response);
  refuseAnotherAccount(madeAs);
  const retryResponse = await fetch(url, { ...options, headers: buildJsonHeaders(options) });
  return parseJsonResponse<T>(retryResponse, noContent);
}

/**
 * How a call carries the session's token, before the request and on a 401
 * (ADR-0073 decision 2):
 * - `session`, the default: refreshed before the call when it is about to
 *   expire, and refreshed once more and retried on a 401;
 * - `strict`: `requireFreshToken()` before the call, and a spent token ends the
 *   session without sending anything; a 401 is the endpoint's own answer
 *   (`changePassword`, whose 401 means a wrong current password);
 * - `as-held`: the token in hand, or none, never freshened and never refreshed
 *   (the calls that need no session, and logout, which must not rotate the
 *   cookie it revokes).
 */
export type TokenPolicy = 'session' | 'strict' | 'as-held';

/** What the generated client passes on: a request, and the call's token policy. */
export interface ApiRequestInit extends RequestInit {
  tokenPolicy?: TokenPolicy;
}

const SESSION_EXPIRED = 'Your session has expired. Please sign in again.';

/**
 * The one fetch the generated client calls for every request (ADR-0073).
 *
 * Orval passes the path the OpenAPI document names, with its query string, and
 * the method, headers and body; this adds the origin, the cookies and the
 * token by the call's policy, and throws an `ApiError` with the server's
 * sentence. A 204 is `undefined`, which the generated types already allow
 * wherever the document says the route may answer one. The refresh cookie is
 * scoped to `/api/auth`, so `credentials: 'include'` sends it there alone.
 */
export async function apiFetch<T>(path: string, options: ApiRequestInit = {}): Promise<T> {
  const { tokenPolicy = 'session', ...init } = options;
  const url = `${API_URL}${path}`;
  const request: RequestInit = { ...init, credentials: 'include' };
  const noContent = () => undefined as T;
  if (tokenPolicy === 'session') return authFetchParsed<T>(url, request, noContent);
  if (tokenPolicy === 'strict') {
    const madeAs = accountMadeAs();
    const token = await requireFreshToken();
    if (!token) {
      // The event the session policy fires on a dead session, so the app leaves the
      // signed-in state once rather than sitting in a phantom one.
      window.dispatchEvent(new CustomEvent('auth:session-expired'));
      throw new Error(SESSION_EXPIRED);
    }
    refuseAnotherAccount(madeAs);
    return parseJsonResponse<T>(await fetch(url, { ...request, headers: buildJsonHeaders(init, token) }), noContent);
  }
  return parseJsonResponse<T>(await fetch(url, { ...request, headers: buildJsonHeaders(init) }), noContent);
}
