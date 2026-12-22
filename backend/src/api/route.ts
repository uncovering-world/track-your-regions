/**
 * A route, declared once (#793, ADR-0071).
 *
 * A declaration names who may call the route (`access`), how its answer may be
 * cached (`cache`), what it reads (`params`, `query`, `body`) and what it
 * answers (`response`). The middleware follows from those fields, in one order
 * for every route:
 *
 *   limiter → the caller (`access`) → the cache header → the body is read → params → query → body → scope → handler
 *
 * so a caller the route refuses learns nothing about its inputs, and a handler
 * never runs on input its schema did not pass.
 *
 * A body is read off the wire here and nowhere else (ADR-0296): only on a route
 * that declares one, only from a caller the route has let through, and never
 * past `BODY_MEGABYTES` unless the declaration says how much more and why
 * (`bodyLimit`). A `GET` is answered under the time limit of a request's reads
 * (`db/requestReads.ts`), but for a stream, which sets its own, and an admin's
 * read that says why it takes longer (`longRead`).
 *
 * `access` and `cache` have no default: a route that does not say who may call
 * it, or how its answer is kept, does not compile. A path's `:name` segments
 * must be named by its `params` schema, so a parameter nothing validates does
 * not compile either.
 *
 * The handler receives the parsed input, typed from the schemas, and returns the
 * body; the registry sends it through `respond()`, which types it from
 * `response` and parses it outside production (ADR-0066). A handler that
 * answers with no body returns `NO_CONTENT`, and only where the declaration
 * says it may. A handler on a `public` route is not told who is calling at all,
 * so one that shapes its answer by the caller cannot be declared `public`.
 *
 * A route that reads a hidden world view's data names it in `scope`, and the
 * registry answers 404 to anyone but an admin before the handler runs.
 */

import express, { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod/v4';
import { asRequestRead } from '../db/requestReads.js';
import { optionalAuth, requireAdmin, requireAuth, requireCurator, type AuthenticatedRequest } from '../middleware/auth.js';
import { notFound } from '../middleware/errorHandler.js';
import { isVisibleToReaders, type VisibleScope } from '../middleware/worldViewVisibility.js';
import { respond, writeEvent } from './respond.js';

/**
 * Who may call a route.
 *
 * - `public`: anyone, and the answer does not depend on who asks; no token is
 *   read.
 * - `optional`: anyone, and a token, if sent, shapes the answer (a curator sees
 *   what a visitor does not).
 * - `signed-in`, `curator`, `admin`: a token is required, and the role with it.
 */
export type Access = 'public' | 'optional' | 'signed-in' | 'curator' | 'admin';

/**
 * How an answer may be kept.
 *
 * - `no-store`: kept nowhere, the browser included. The caller's own data, a
 *   write's answer.
 * - `revalidate`: stored by the caller's browser only, and revalidated on every
 *   use, so the origin re-authorizes each one. A body shaped by the caller;
 *   public reference data behind a gate — GADM's boundary at full resolution,
 *   the same bytes for every caller and large enough that a `304` beats the
 *   whole body on every dialog open, while `no-cache`
 *   keeps it from a caller who has since lost the gate; and a stream, whose
 *   token rides in the query string, so no `Authorization` keeps a shared
 *   cache off it (RFC 9111 § 3.5) and `private` is the whole guarantee. The
 *   `Vary: Authorization` `requireAuth` appends stays: a stored entry is
 *   selectable only under the token it was stored with, so the first open
 *   after each 15-minute refresh costs the full body.
 * - `shared-revalidate`: stored by any cache, and revalidated on every use. The
 *   same body for everyone; `public` routes only.
 * - `token`: an answer that hands the caller an access token — `no-store`,
 *   with the `Pragma: no-cache` RFC 6749 § 5.1 asks for beside it. Most of
 *   these answer a `POST` no browser stores, and most run before any token is
 *   held, so neither the method nor `requireAuth` can be what says it; `Pragma`
 *   is deprecated in a response (RFC 9111 § 5.4) and read by nothing here, and
 *   states the intent for an auditor. A route whose response schema declares
 *   `accessToken` must say `token`; `routerOf` refuses one that does not.
 * - `{ maxAge }`: kept by the caller's browser for that many seconds without
 *   asking again — an image the editor draws several times over one review.
 *   The lifetime is written onto the answer alone; a failure says `no-store`.
 * - `{ maxAge, shared }`: kept by any cache for that long. `shared` is the
 *   reason the answer is the same for everyone who may ask, stated where the
 *   route is: the one route that says it hands back a public picture unchanged.
 */
export type CachePolicy =
  | 'no-store' | 'revalidate' | 'shared-revalidate' | 'token'
  | { readonly maxAge: number; readonly shared?: string };

const CACHE_HEADER: Record<'no-store' | 'revalidate' | 'shared-revalidate' | 'token', string> = {
  'no-store': 'private, no-store',
  revalidate: 'private, no-cache',
  'shared-revalidate': 'public, no-cache',
  token: 'private, no-store',
};

/** The `Cache-Control` a policy writes on the answer itself. */
function cacheHeaderOf(policy: CachePolicy): string {
  if (typeof policy === 'string') return CACHE_HEADER[policy];
  return `${policy.shared ? 'public' : 'private'}, max-age=${policy.maxAge}`;
}

/**
 * The `Cache-Control` a route's failures carry. A lifetime belongs to the
 * answer alone: a refusal or an upstream's 502 kept for a day would go on
 * answering after the cause has passed, so until the handler has answered a
 * `{ maxAge }` route says `no-store`.
 */
function failureHeaderOf(policy: CachePolicy): string {
  return typeof policy === 'string' ? CACHE_HEADER[policy] : CACHE_HEADER['no-store'];
}

export type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

/** The most a route's body may hold, in megabytes, where its declaration names no other limit. */
export const BODY_MEGABYTES = 1;

/** A route's own limit on its body, above `BODY_MEGABYTES`, and what it takes that is so large. */
export interface BodyLimit {
  readonly megabytes: number;
  readonly why: string;
}

/** The names of a path's `:name` segments: `'/:id/items/:itemId'` → `'id' | 'itemId'`. */
export type PathParams<P extends string> =
  P extends `${string}:${infer Name}/${infer Rest}` ? Name | PathParams<`/${Rest}`>
    : P extends `${string}:${infer Name}` ? Name
      : never;

/**
 * A streamed answer: server-sent events, each held to `events` the way a body
 * is held to its schema (ADR-0066). The registry opens the stream — its type,
 * keep-alive, the headers flushed — and the handler writes events with
 * `send`; the registry ends the stream when the handler returns.
 */
export interface StreamAnswer<E extends z.ZodType> {
  readonly events: E;
}

/** Declare a route's answer as a stream of `events`. */
export function stream<E extends z.ZodType>(events: E): StreamAnswer<E> {
  return { events };
}

export function isStream(response: Answer): response is StreamAnswer<z.ZodType> {
  return 'events' in response && !('safeParse' in response);
}

/**
 * An answer the handler writes itself: a redirect, such as passport's to a
 * provider and back to the web. The handler returns once the response is
 * finished; `whenAnswered` waits for that where something else writes it.
 */
export const REDIRECT = { redirect: true } as const;
export type RedirectAnswer = typeof REDIRECT;

export function isRedirect(response: Answer): response is RedirectAnswer {
  return 'redirect' in response && !('safeParse' in response);
}

/**
 * An image, answered as its bytes: the handler returns them with their type,
 * and says whether a page on another origin may draw them (an `<img>` whose
 * host is not the API's).
 */
export const IMAGE = { image: true } as const;
export type ImageAnswer = typeof IMAGE;
export interface ImageBody {
  readonly contentType: string;
  readonly bytes: Buffer;
  readonly crossOrigin?: boolean;
}

export function isImage(response: Answer): response is ImageAnswer {
  return 'image' in response && !('safeParse' in response);
}

/**
 * A table for a spreadsheet, answered as CSV text: the handler returns the
 * whole text, byte-order mark included where a spreadsheet needs one to read
 * it as UTF-8.
 */
export const CSV = { csv: true } as const;
export type CsvAnswer = typeof CSV;

export function isCsv(response: Answer): response is CsvAnswer {
  return 'csv' in response && !('safeParse' in response);
}

/** What a route may answer with: a body's schema, a stream, a redirect, an image or a CSV table. */
type Answer = z.ZodType | StreamAnswer<z.ZodType> | RedirectAnswer | ImageAnswer | CsvAnswer;

/**
 * Run `start`, which hands the response to middleware of its own (passport),
 * and settle once the response has finished — or with the failure it passes
 * to `next`. Passport answers a redirect without calling `next`, so waiting on
 * it alone would never settle.
 */
export function whenAnswered(res: Response, start: (next: NextFunction) => void): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (res.writableEnded) {
      resolve();
      return;
    }
    res.once('finish', () => resolve());
    res.once('close', () => resolve());
    start((err?: unknown) => (err ? reject(err) : reject(new Error('The response was handed on without an answer'))));
  });
}

/** Whether a response schema hands the caller an access token, in any of the answers it may be. */
function declaresAccessToken(response: Answer): boolean {
  if (response instanceof z.ZodUnion) return response.options.some(option => declaresAccessToken(option as z.ZodType));
  const shape = (response as { shape?: Record<string, unknown> }).shape;
  return typeof shape === 'object' && shape !== null && 'accessToken' in shape;
}

/** What a streaming handler writes with. */
export interface StreamExchange<Event> extends RouteExchange {
  readonly send: (event: Event) => void;
}

/**
 * The answer of a route that never has a body: every success is a 204. Declared
 * with `noContent: true`, and its handler returns `NO_CONTENT`.
 */
export const NO_BODY = z.never();

/** Answers with no body: a 204. Returned by a handler whose route declares `noContent`. */
export const NO_CONTENT: unique symbol = Symbol('no content');

type OutputOf<S> = S extends z.ZodType ? z.output<S> : undefined;

/** What a handler receives: its input, parsed. */
export interface RouteParts<Params, Query, Body> {
  readonly params: Params;
  readonly query: Query;
  readonly body: Body;
}

/**
 * What a handler receives: its input, and who is calling. A `public` route's
 * handler has no `caller`, so a handler that needs one does not compile there.
 */
export type RouteInput<Params, Query, Body, A extends Access> = RouteParts<Params, Query, Body>
  & (A extends 'public' ? unknown
    : { readonly caller: A extends 'optional' ? Express.User | undefined : Express.User });

/** The request and response, for a handler that needs a header or a cookie. */
export interface RouteExchange {
  readonly req: Request;
  readonly res: Response;
}

type ParamsField<P extends string, PS> = [PathParams<P>] extends [never]
  ? { readonly params?: never }
  : { readonly params: PS & z.ZodType<{ [K in PathParams<P>]: unknown }> };

export type RouteDeclaration<
  P extends string,
  A extends Access,
  PS extends z.ZodType | undefined,
  QS extends z.ZodType | undefined,
  BS extends z.ZodType | undefined,
  RS extends Answer,
  NC extends boolean,
> = {
  readonly method: Method;
  readonly path: P;
  /**
   * What the route does for its caller, in one line: the operation's summary
   * in the OpenAPI document (ADR-0072) and the method a generated client is
   * read by. Required, so a route with no description does not compile.
   */
  readonly summary: string;
  readonly access: A;
  readonly cache: A extends 'public' ? CachePolicy : Exclude<CachePolicy, 'shared-revalidate'>;
  readonly limiter?: RequestHandler;
  readonly query?: QS;
  /**
   * Why this route's query is written by a third party rather than a client of
   * the API — an OAuth provider's redirect — so the registry holds it to no
   * schema and does not refuse the parameters the provider adds (#1099). A
   * route that says so declares no `query`; `routerOf` refuses an empty reason.
   */
  readonly foreignQuery?: QS extends undefined ? string : never;
  readonly body?: BS;
  /** How much the body may hold where `BODY_MEGABYTES` is too little; `routerOf` refuses an empty reason. */
  readonly bodyLimit?: BS extends undefined ? never : BodyLimit;
  /**
   * A limiter that reads the body to decide, so it runs once the body is read
   * and not before: the extraction's answer asks a paid model for some of its
   * actions and none for the rest. The caller is known by then, so a `public`
   * or `optional` route takes a `limiter` instead.
   */
  readonly bodyLimiter?: BS extends undefined ? never : A extends 'public' | 'optional' ? never : RequestHandler;
  /**
   * Why this route's body is a form a third party posts, which the handler
   * reads from the request itself: Apple's answer to a sign-in. It is held to
   * no schema, as a `foreignQuery` is, so the route declares no `body`.
   */
  readonly foreignForm?: BS extends undefined ? string : never;
  /**
   * Why this read may run past the time limit of a request's reads: what it
   * works out over a whole world view or the whole catalogue. An admin's alone,
   * since the limit is there for what anybody may ask.
   */
  readonly longRead?: A extends 'admin' ? string : never;
  readonly response: RS;
  /** A success status other than 200, for a create. */
  readonly status?: 201;
  /** Whether the handler may answer 204 by returning `NO_CONTENT`. */
  readonly noContent?: NC;
  /**
   * The world view the answer belongs to, read from the parsed input; a
   * hidden one answers 404 to anyone but an admin. `undefined` where the
   * input names none, for an optional filter.
   */
  readonly scope?: (input: RouteParts<OutputOf<PS>, OutputOf<QS>, OutputOf<BS>>) => VisibleScope | undefined;
  readonly handler: RS extends StreamAnswer<infer E>
    ? (input: RouteInput<OutputOf<PS>, OutputOf<QS>, OutputOf<BS>, A>, exchange: StreamExchange<z.output<E>>) => Promise<void>
    : RS extends ImageAnswer
    ? (input: RouteInput<OutputOf<PS>, OutputOf<QS>, OutputOf<BS>, A>, exchange: RouteExchange) => Promise<ImageBody>
    : RS extends CsvAnswer
    ? (input: RouteInput<OutputOf<PS>, OutputOf<QS>, OutputOf<BS>, A>, exchange: RouteExchange) => Promise<string>
    : RS extends RedirectAnswer
    ? (input: RouteInput<OutputOf<PS>, OutputOf<QS>, OutputOf<BS>, A>, exchange: RouteExchange) => Promise<void>
    : (
      input: RouteInput<OutputOf<PS>, OutputOf<QS>, OutputOf<BS>, A>,
      exchange: RouteExchange,
    ) => Promise<z.output<RS & z.ZodType> | (NC extends true ? typeof NO_CONTENT : never)>;
} & ParamsField<P, PS>;

/** A declared route, its types erased: what the registry builds and a spec reads. */
export interface Route {
  readonly method: Method;
  readonly path: string;
  readonly summary: string;
  readonly access: Access;
  readonly cache: CachePolicy;
  readonly limiter?: RequestHandler;
  readonly params?: z.ZodType;
  readonly query?: z.ZodType;
  readonly foreignQuery?: string;
  readonly body?: z.ZodType;
  readonly bodyLimit?: BodyLimit;
  readonly bodyLimiter?: RequestHandler;
  readonly foreignForm?: string;
  readonly longRead?: string;
  readonly response: Answer;
  readonly status?: number;
  readonly noContent?: boolean;
  readonly scope?: (input: RouteParts<unknown, unknown, unknown>) => VisibleScope | undefined;
  readonly handler: (
    input: RouteParts<unknown, unknown, unknown> & { readonly caller?: Express.User },
    exchange: RouteExchange & { readonly send?: (event: unknown) => void },
  ) => Promise<unknown>;
}

/** Declare a route. The declaration is checked by the compiler; `routerOf` builds it. */
export function defineRoute<
  const P extends string,
  A extends Access,
  RS extends Answer,
  PS extends z.ZodType | undefined = undefined,
  QS extends z.ZodType | undefined = undefined,
  BS extends z.ZodType | undefined = undefined,
  NC extends boolean = false,
>(declaration: RouteDeclaration<P, A, PS, QS, BS, RS, NC>): Route {
  return declaration as unknown as Route;
}

/** The middleware that establishes the caller, in the order they run. */
const CALLER: Record<Access, readonly RequestHandler[]> = {
  public: [],
  optional: [optionalAuth as RequestHandler],
  'signed-in': [requireAuth as RequestHandler],
  curator: [requireAuth as RequestHandler, requireCurator as RequestHandler],
  admin: [requireAuth as RequestHandler, requireAdmin as RequestHandler],
};

/**
 * What reads the request's body into `req.body`: JSON up to the route's limit,
 * a third party's form up to the parser's own 100 kB, and nothing on a route
 * that takes neither, whose body, if one is sent, is thrown away unread. A body
 * over the limit is refused by its `Content-Length`, or as soon as it passes
 * the limit where it has none, and the error handler answers 413.
 */
function bodyReaderOf(route: Route): RequestHandler[] {
  if (route.foreignForm !== undefined) return [express.urlencoded({ extended: false })];
  if (!route.body) return [];
  const megabytes = route.bodyLimit?.megabytes ?? BODY_MEGABYTES;
  return [express.json({ limit: megabytes * 1024 * 1024 }), ...(route.bodyLimiter ? [route.bodyLimiter] : [])];
}

/** Parse one part of the request, or pass the Zod error to the error handler as a 400. */
function parsed(schema: z.ZodType | undefined, value: unknown): unknown {
  if (!schema) return undefined;
  const result = schema.safeParse(value);
  if (!result.success) throw result.error;
  return result.data;
}

/**
 * Answer as a stream: its headers go out before the handler runs, so a failure
 * after them cannot become a status. It is logged and the stream ended; a
 * handler that means to tell the reader writes its own error event first.
 */
async function openStream(
  events: z.ZodType, input: unknown, route: Route, req: Request, res: Response,
): Promise<void> {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Connection', 'keep-alive');
  // A proxy in front must pass each event on as it is written, and the socket
  // must not hold a small write back waiting for more.
  res.setHeader('X-Accel-Buffering', 'no');
  res.socket?.setNoDelay(true);
  res.flushHeaders();
  const send = (event: unknown): void => writeEvent(res, events, event);
  try {
    await route.handler(input as Parameters<Route['handler']>[0], { req, res, send });
  } catch (err) {
    console.error('Stream %s %s failed:', route.method.toUpperCase(), route.path, err);
  } finally {
    if (!res.writableEnded) res.end();
  }
}

/**
 * The query schema a request is held to: the declared one, strict, or an empty
 * strict one where the route declares none (#1099). A parameter a route does
 * not declare is refused with 400, as any other request that does not fit its
 * schema, rather than answered as if it were absent: a client that misspells
 * `worldViewId` gets an error, not the default world view's answer. A stream's
 * `token` is declared by its schema like any other parameter. The one
 * exception is a query a third party writes (`foreignQuery`), held to nothing:
 * Google's redirect carries what Google puts there. Every query schema is an
 * object, and one that is not is refused when the router is built, since it
 * would have no keys to be strict about. The spec harness reads the same rule.
 */
export function strictQueryOf(route: Route): z.ZodType | undefined {
  if (route.foreignQuery !== undefined) return undefined;
  if (!route.query) return z.strictObject({});
  if (!(route.query instanceof z.ZodObject)) {
    throw new Error(`${route.method.toUpperCase()} ${route.path}: a query schema must be an object`);
  }
  return route.query.strict();
}

/**
 * The request's params, query and body, each held to its schema. The query is
 * parsed whether or not the route declares one, so an undeclared parameter is
 * refused on a route that takes none.
 */
function partsOf(route: Route, query: z.ZodType | undefined, req: Request): { params: unknown; query: unknown; body: unknown } {
  // In the module comment's order: params, then query, then body.
  const params = parsed(route.params, req.params);
  const parsedQuery = parsed(query, req.query);
  return { params, query: route.query ? parsedQuery : undefined, body: parsed(route.body, req.body) };
}

/** Send an image's bytes, or a CSV table's text, with its type. */
function sendBytes(res: Response, answer: ImageBody | string): void {
  if (typeof answer === 'string') {
    res.type('text/csv').send(answer);
    return;
  }
  res.type(answer.contentType);
  if (answer.crossOrigin) res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.end(answer.bytes);
}

/** The chain one declaration builds, in the order the module comment gives; `scope` is checked after the body. */
function chainOf(route: Route): RequestHandler[] {
  const query = strictQueryOf(route);
  const cacheHeader: RequestHandler = (_req, res, next) => {
    res.setHeader('Cache-Control', failureHeaderOf(route.cache));
    if (route.cache === 'token') res.setHeader('Pragma', 'no-cache');
    next();
  };
  // Every failure goes to `next`, and from there to the error handler: a
  // validation error as the 400, a thrown `createError` as its status. Not left
  // to `express-async-errors`, which only a server that imports it has.
  const handle = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parts = partsOf(route, query, req);
      const caller = route.access === 'public' ? undefined : (req as AuthenticatedRequest).user;
      const scope = route.scope?.(parts);
      // A missing row and a hidden world view answer the same 404, which
      // says nothing about which world views exist.
      if (scope && caller?.role !== 'admin' && !(await isVisibleToReaders(scope))) {
        throw notFound('Not found');
      }
      const input = route.access === 'public' ? parts : { ...parts, caller };
      if (isStream(route.response)) {
        await openStream(route.response.events, input, route, req, res);
        return;
      }
      if (isImage(route.response) || isCsv(route.response)) {
        const answer = await route.handler(input, { req, res }) as ImageBody | string;
        res.setHeader('Cache-Control', cacheHeaderOf(route.cache));
        sendBytes(res, answer);
        return;
      }
      if (isRedirect(route.response)) {
        await route.handler(input, { req, res });
        // A caller that left before the answer settles `whenAnswered` too, with
        // nothing written; only a live connection left unanswered is a fault.
        if (!res.headersSent && !res.destroyed) throw new Error(`${route.method.toUpperCase()} ${route.path} returned without answering`);
        return;
      }
      const body = await route.handler(input, { req, res });
      res.setHeader('Cache-Control', cacheHeaderOf(route.cache));
      if (body === NO_CONTENT) {
        res.status(204).send();
        return;
      }
      respond(route.status ? res.status(route.status) : res, route.response as z.ZodType, body);
    } catch (err) {
      next(err);
    }
  };
  // A stream's work is a computation that sets its own limit on its own client.
  const isRead = route.method === 'get' && !isStream(route.response) && route.longRead === undefined;
  const answered: RequestHandler = isRead
    ? (req, res, next) => { void asRequestRead(() => handle(req, res, next)); }
    : handle as RequestHandler;
  return [
    ...(route.limiter ? [route.limiter] : []),
    ...CALLER[route.access],
    cacheHeader,
    ...bodyReaderOf(route),
    answered,
  ];
}

/** A path as segments, each a literal or a parameter. */
function segmentsOf(path: string): readonly string[] {
  return path.split('/').filter(segment => segment.length > 0);
}

/**
 * The earlier route that answers every request `later` would, if one does.
 *
 * Express tries routes in the order they are added, so `/:id` above `/search`
 * takes the word `search` as an id and the search is never reached. A route is
 * shadowed when an earlier one of its method has as many segments and, at every
 * one, a parameter or the same literal.
 */
export function shadowOf(earlier: readonly Route[], later: Route): Route | undefined {
  const own = segmentsOf(later.path);
  return earlier.find(route => {
    if (route.method !== later.method) return false;
    const theirs = segmentsOf(route.path);
    if (theirs.length !== own.length) return false;
    return theirs.every((segment, i) => segment.startsWith(':') || segment === own[i]);
  });
}

/**
 * Build an Express router from declarations, in the order given.
 *
 * Throws at startup on a route an earlier one shadows, and on a `public`
 * cache policy the access does not allow (the compiler refuses the literal
 * case; this holds a declaration built any other way).
 */
export function routerOf(routes: readonly Route[]): Router {
  const router = Router();
  routes.forEach((route, i) => {
    const shadow = shadowOf(routes.slice(0, i), route);
    if (shadow) {
      throw new Error(`${route.method.toUpperCase()} ${route.path} is never reached: ${shadow.path} above it answers first`);
    }
    if (typeof route.cache === 'object' && route.cache.shared !== undefined && route.cache.shared.trim() === '') {
      throw new Error(`${route.method.toUpperCase()} ${route.path} lets a shared cache keep its answer without saying why`);
    }
    if (route.cache === 'shared-revalidate' && route.access !== 'public') {
      throw new Error(`${route.method.toUpperCase()} ${route.path} is ${route.access}, and its answer may not be kept by a shared cache`);
    }
    if (route.foreignQuery !== undefined && (route.foreignQuery.trim() === '' || route.query)) {
      throw new Error(`${route.method.toUpperCase()} ${route.path} takes a third party's query without saying why, or declares a query besides`);
    }
    if (route.bodyLimit && (route.bodyLimit.why.trim() === '' || route.bodyLimit.megabytes <= BODY_MEGABYTES || !route.body)) {
      throw new Error(`${route.method.toUpperCase()} ${route.path} sets a limit on its body without a body, a larger limit or a reason`);
    }
    if (route.foreignForm !== undefined && (route.foreignForm.trim() === '' || route.body)) {
      throw new Error(`${route.method.toUpperCase()} ${route.path} takes a third party's form without saying why, or declares a body besides`);
    }
    if (route.longRead !== undefined && (route.longRead.trim() === '' || route.method !== 'get' || route.access !== 'admin')) {
      throw new Error(`${route.method.toUpperCase()} ${route.path} reads past the time limit without saying why, or is not an admin's read`);
    }
    if (declaresAccessToken(route.response) && route.cache !== 'token') {
      throw new Error(`${route.method.toUpperCase()} ${route.path} hands out an access token, and must declare the token cache policy`);
    }
    router[route.method](route.path, ...chainOf(route));
  });
  return router;
}
