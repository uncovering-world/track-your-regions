import { Request, Response, NextFunction } from 'express';
import { z } from 'zod/v4';
import { ReaderFacingError } from '../api/readerFacingError.js';
import { isQueryCanceled } from '../db/queryCanceled.js';
import { loggedError } from './loggedError.js';

export interface ApiError extends Error {
  statusCode: number;
  details?: unknown;
  /** A cause the reader can act on, named for the client to branch on (`quota_exceeded`). */
  code?: string;
}

export function createError(message: string, statusCode: number, details?: unknown): ApiError {
  const error = new Error(message) as ApiError;
  error.statusCode = statusCode;
  error.details = details;
  return error;
}

export function notFound(message = 'Resource not found'): ApiError {
  return createError(message, 404);
}

export function badRequest(message = 'Bad request', details?: unknown): ApiError {
  return createError(message, 400, details);
}

/**
 * A failure the product names, whatever its status: the sentence reaches the
 * reader in production too, where a 5xx's own text is otherwise masked. For a
 * sentence this codebase wrote ("AI features are not available"), never for
 * text an upstream or a driver put in an error (#1021).
 */
export function failure(message: string, statusCode: number, code?: string): ApiError {
  const error = new ReaderFacingError(message) as ReaderFacingError & ApiError;
  error.statusCode = statusCode;
  if (code) error.code = code;
  return error;
}

/**
 * What a handler throws where its read failed: 500 with the product's sentence,
 * or the database's own cancel as it came, which is answered 503 (a read past
 * the time limit of a request's reads, `db/requestReads.ts`).
 */
export function readFailure(error: unknown, message: string): unknown {
  return isQueryCanceled(error) ? error : failure(message, 500);
}

/**
 * A refusal whose answer carries more than its sentence — the row as it now
 * stands, for the client to redraw from — sent as written. `error` is a
 * sentence the product wrote; every other key is the handler's own, never an
 * error's text.
 */
export class Refusal extends Error {
  override name = 'Refusal';

  constructor(
    readonly statusCode: number,
    readonly body: { readonly error: string; readonly [detail: string]: unknown },
  ) {
    super(body.error);
  }
}

/**
 * How a body `express.json()` did not take is answered and logged, or null for
 * any other error.
 *
 * One that is not JSON (`entity.parse.failed`): the error holds the raw body
 * and the parser's message quotes it, so neither is logged nor answered. A
 * body is the caller's own: a password, or the year of a trip
 * (`docs/security/SECURITY.md` § Personal data). One over its route's limit
 * (`entity.too.large`) was refused before it was read.
 */
function unreadBody(err: object): { status: number; error: string; log: string } | null {
  if (!('type' in err)) return null;
  if (err.type === 'entity.parse.failed') {
    return { status: 400, error: 'The request body is not valid JSON.', log: 'a request body that is not valid JSON' };
  }
  if (err.type !== 'entity.too.large') return null;
  const megabytes = 'limit' in err && typeof err.limit === 'number' ? err.limit / (1024 * 1024) : 0;
  const accepted = megabytes >= 1 ? `: at most ${megabytes} MB is accepted` : '';
  return { status: 413, error: `This is too large to send${accepted}.`, log: `a request body over ${megabytes} MB` };
}

// Error handling middleware
export function errorHandler(
  err: Error | ApiError,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  // An answer the handler wrote, not a failure: nothing to log.
  if (err instanceof Refusal) {
    res.status(err.statusCode).json(err.body);
    return;
  }

  const unread = unreadBody(err);
  if (unread) {
    console.error('Error: %s', unread.log);
    res.status(unread.status).json({ error: unread.error });
    return;
  }

  console.error('Error:', loggedError(err));

  if (err instanceof z.ZodError) {
    res.status(400).json({
      error: 'Validation error',
      details: err.issues,
    });
    return;
  }

  // Handle database connection errors
  if ('code' in err && (err.code === 'ECONNREFUSED' || err.code === 'ETIMEDOUT' || err.message?.includes('Connection terminated'))) {
    res.status(503).json({
      error: 'Database connection error',
      message: 'Unable to connect to the database. Please ensure PostgreSQL is running.',
    });
    return;
  }

  // A statement the database cancelled: a read past the time limit of a
  // request's reads (`db/requestReads.ts`), or a computation past its own.
  if (isQueryCanceled(err)) {
    res.status(503).json({ error: 'This took too long to answer. Please try again in a few minutes.' });
    return;
  }

  // A value that did not fit its column (22001, string_data_right_truncation).
  // Without this branch the driver error carries no statusCode, so an input a
  // request schema let through too wide comes back as a 500 — masked to
  // "Internal server error" in production, naming nothing.
  //
  // Postgres reports the type and its width here but never the column or the
  // table (checked against a live server with VERBOSITY verbose), so the answer
  // states the limit and leaves the field to the bound in types/index.ts that
  // should have caught it at the boundary. Reaching this branch at all means
  // one of those bounds has drifted from its column again.
  if ('code' in err && err.code === '22001') {
    const width = /character varying\((\d+)\)/.exec(err.message)?.[1];
    res.status(400).json({
      error: width
        ? `A submitted value is longer than the ${width} characters this field allows.`
        : 'A submitted value is longer than this field allows.',
    });
    return;
  }

  // A submitted number past its column's range (22003, numeric_value_out_of_range),
  // or a character the database cannot store: a NUL byte in text (22021,
  // character_not_in_repertoire). Both answer 400, as a value too long does
  // above. Only the 22003 that quotes the value it refused is the request's:
  // Postgres words a bound parameter's overflow `value "…" is out of range`,
  // while an overflow of the query's own arithmetic, a `SUM(…)::int` past its
  // type, says `integer out of range` and is the server's to answer as a 500.
  // The ids are bounded at the boundary (`types/rowId.ts`), so reaching this
  // branch for a number means a bound is missing.
  if ('code' in err && err.code === '22003' && /^value ".*" is out of range/.test(err.message)) {
    res.status(400).json({ error: 'A submitted number is outside the range this field allows.' });
    return;
  }
  if ('code' in err && err.code === '22021') {
    res.status(400).json({ error: 'A submitted value holds a character that cannot be stored, such as a NUL byte.' });
    return;
  }

  const statusCode = 'statusCode' in err ? err.statusCode : 500;
  res.status(statusCode).json(ordinaryAnswer(err, statusCode));
}

/** The body of any other failure: its sentence, masked where it may be a library's. */
function ordinaryAnswer(err: Error | ApiError, statusCode: number): Record<string, unknown> {
  // In production, mask internal error messages on 500s to avoid leaking implementation details
  const message = statusCode >= 500 && process.env.NODE_ENV === 'production' && !(err instanceof ReaderFacingError)
    ? 'Internal server error'
    : err.message || 'Internal server error';

  return {
    error: message,
    ...('details' in err && err.details ? { details: err.details } : {}),
    ...(err instanceof ReaderFacingError && 'code' in err && typeof err.code === 'string' ? { code: err.code } : {}),
  };
}
