import { inspect } from 'node:util';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Readable } from 'node:stream';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createError, notFound, badRequest, errorHandler, failure, readFailure, Refusal } from './errorHandler.js';

describe('createError', () => {
  it('creates an error with message and status code', () => {
    const err = createError('Something went wrong', 500);
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toBe('Something went wrong');
    expect(err.statusCode).toBe(500);
  });

  it('attaches optional details', () => {
    const details = { field: 'email', issue: 'invalid format' };
    const err = createError('Validation failed', 422, details);
    expect(err.details).toEqual(details);
  });

  it('sets details to undefined when not provided', () => {
    const err = createError('Oops', 500);
    expect(err.details).toBeUndefined();
  });

  it('works with various status codes', () => {
    expect(createError('a', 400).statusCode).toBe(400);
    expect(createError('b', 401).statusCode).toBe(401);
    expect(createError('c', 403).statusCode).toBe(403);
    expect(createError('d', 409).statusCode).toBe(409);
    expect(createError('e', 503).statusCode).toBe(503);
  });
});

describe('notFound', () => {
  it('creates a 404 error with default message', () => {
    const err = notFound();
    expect(err.statusCode).toBe(404);
    expect(err.message).toBe('Resource not found');
  });

  it('accepts a custom message', () => {
    const err = notFound('Region not found');
    expect(err.statusCode).toBe(404);
    expect(err.message).toBe('Region not found');
  });
});

describe('badRequest', () => {
  it('creates a 400 error with default message', () => {
    const err = badRequest();
    expect(err.statusCode).toBe(400);
    expect(err.message).toBe('Bad request');
  });

  it('accepts custom message and details', () => {
    const details = [{ field: 'name', error: 'required' }];
    const err = badRequest('Invalid input', details);
    expect(err.statusCode).toBe(400);
    expect(err.message).toBe('Invalid input');
    expect(err.details).toEqual(details);
  });
});

/** Collects what the handler answered, standing in for an Express response. */
function captureResponse() {
  const sent: { status?: number; body?: { error?: string; code?: string } } = {};
  const res = {
    status(code: number) {
      sent.status = code;
      return this;
    },
    json(body: unknown) {
      sent.body = body as { error?: string; code?: string };
      return this;
    },
  } as unknown as Response;

  return { res, sent };
}

/**
 * A pg DatabaseError as the driver actually raises it for 22001: code,
 * severity and a message naming the type — no column, no table, no detail
 * (probed against Postgres 16 through the running backend container).
 */
function valueTooLong(width: number): Error {
  return Object.assign(new Error(`value too long for type character varying(${width})`), {
    code: '22001',
    severity: 'ERROR',
    file: 'varchar.c',
    routine: 'varchar',
  });
}

describe('errorHandler', () => {
  beforeEach(() => {
    // The handler logs every error it answers; keep the run readable.
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function handle(err: Error) {
    const { res, sent } = captureResponse();
    errorHandler(err, {} as Request, res, (() => {}) as NextFunction);
    return sent;
  }

  it('answers an over-long value with 400 and the limit it broke', () => {
    const sent = handle(valueTooLong(1000));

    expect(sent.status).toBe(400);
    expect(sent.body?.error).toContain('1000');
  });

  it('still answers 400 when the message names no width', () => {
    // Same class from a type whose message the width regex does not cover.
    const err = Object.assign(new Error('value too long for type character(4)'), { code: '22001' });

    const sent = handle(err);

    expect(sent.status).toBe(400);
    expect(sent.body?.error).toBe('A submitted value is longer than this field allows.');
  });

  it('answers a number past its column\'s range with 400, not the driver\'s text', () => {
    // As the driver raises it for an id bound as a parameter past a Postgres
    // integer, e.g. GET /api/experiences/9007199254740990 without the bound.
    const err = Object.assign(new Error('value "9007199254740990" is out of range for type integer'), { code: '22003' });

    const sent = handle(err);

    expect(sent.status).toBe(400);
    expect(sent.body?.error).toBe('A submitted number is outside the range this field allows.');
  });

  it('leaves an overflow of the query\'s own arithmetic a 500, since the caller sent nothing out of range', () => {
    // As Postgres words it for SUM(…)::int past an integer.
    const err = Object.assign(new Error('integer out of range'), { code: '22003' });

    expect(handle(err).status).toBe(500);
  });

  it('answers a NUL byte in text with 400, not the driver\'s text', () => {
    const err = Object.assign(new Error('invalid byte sequence for encoding "UTF8": 0x00'), { code: '22021' });

    const sent = handle(err);

    expect(sent.status).toBe(400);
    expect(sent.body?.error).toContain('NUL');
  });

  it('leaves a foreign key on the ordinary path', () => {
    const err = Object.assign(new Error('violates foreign key constraint "region_members_region_id_fkey"'), {
      code: '23503', constraint: 'region_members_region_id_fkey',
    });

    expect(handle(err).status).toBe(500);
  });

  it('neither logs nor answers a body that is not JSON, which the parser\'s error holds and quotes', async () => {
    // The parser's own error, from a past list's body with a trailing comma (#2653).
    const parsed = await new Promise<Error>((resolve) => {
      const req = Object.assign(Readable.from([Buffer.from('{"year":1987,}')]), {
        headers: { 'content-type': 'application/json', 'content-length': '14' },
      });
      express.json()(req as unknown as Request, {} as Response, (err?: unknown) => resolve(err as Error));
    });
    const sent = handle(parsed);

    expect(sent.status).toBe(400);
    expect(JSON.stringify(sent.body)).not.toContain('1987');
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('1987');
    expect(console.error).toHaveBeenCalledTimes(1);
  });

  it('logs a database error without the row it quotes', () => {
    handle(Object.assign(new Error('duplicate key value violates unique constraint "users_email_key"'), {
      code: '23505', detail: 'Key (email)=(ana@example.org) already exists.',
    }));
    const logged = inspect(vi.mocked(console.error).mock.calls);
    expect(logged).toContain('users_email_key');
    expect(logged).not.toMatch(/ana@example\.org|Key \(email\)/);
  });

  it('answers 503 for a statement the database cancelled, also from a handler that names its failed read', () => {
    const cancelled = Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' });
    const tooLong = { error: 'This took too long to answer. Please try again in a few minutes.' };

    expect(handle(cancelled)).toMatchObject({ status: 503, body: tooLong });
    expect(handle(readFailure(cancelled, 'Failed to get user') as Error)).toMatchObject({ status: 503, body: tooLong });
    expect(handle(readFailure(new Error('boom'), 'Failed to get user') as Error)).toMatchObject({ status: 500, body: { error: 'Failed to get user' } });
  });

  it('leaves an ordinary error on 500', () => {
    // The branch above must answer for 22001 only — a genuine fault that
    // happens to reach the handler is still a server error.
    const sent = handle(new Error('boom'));

    expect(sent.status).toBe(500);
  });

  it('answers a refusal with its body as written and its status, and logs nothing', () => {
    // A stale card's 409 carries the row as it now stands, which the client
    // redraws from: the keys beside the sentence are the answer, not details.
    const sent = handle(new Refusal(409, { error: 'Someone else answered this first', gone: true }));

    expect(sent.status).toBe(409);
    expect(sent.body).toEqual({ error: 'Someone else answered this first', gone: true });
    expect(console.error).not.toHaveBeenCalled();
  });

  describe('in production', () => {
    beforeEach(() => {
      vi.stubEnv('NODE_ENV', 'production');
    });

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it("masks a 5xx's own text, which a driver or an upstream wrote", () => {
      expect(handle(createError('relation "regions" does not exist', 500)).body).toEqual({ error: 'Internal server error' });
    });

    it('keeps the sentence a failure() carries, at a 5xx too', () => {
      const sent = handle(failure('AI features are not available', 503));

      expect(sent.status).toBe(503);
      expect(sent.body).toEqual({ error: 'AI features are not available' });
    });

    it('passes on the code a failure() names for the client to act on', () => {
      expect(handle(failure('AI quota exceeded', 429, 'quota_exceeded')).body)
        .toEqual({ error: 'AI quota exceeded', code: 'quota_exceeded' });
    });

    it("never passes on a driver's code", () => {
      const err = Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505', statusCode: 409 });

      expect(handle(err).body).not.toHaveProperty('code');
    });
  });
});
