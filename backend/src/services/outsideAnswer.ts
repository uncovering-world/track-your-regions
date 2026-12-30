/**
 * The one reader of an outside service's answer (#3389): how much of a body is
 * taken in, and what it has to look like before anything is made of it.
 *
 * A service's answer is data from somebody else's server. Read with a cast, a
 * service that changed its answer shows up as a value that is missing; read
 * whole, a body of any size is held in memory. So a client hands its response
 * here with the service's name, the most it expects, and a schema of the
 * fields it reads. An answer that does not fit is an `OutsideAnswerError`
 * naming the service, and nothing of it is used.
 *
 * What stays with each client is what such a failure means: whether it is
 * asked again, what a run says of it, what a curator is told. A misfit is not
 * worth a second attempt, since the service would answer the same; a body cut
 * on the way is the network's failure and leaves here as `fetch` threw it.
 *
 * The lint refuses a body read anywhere else (`OUTSIDE_ANSWER_RULES` in
 * `eslint.config.mjs`). The dumps are streamed and are not read here.
 */

import type { z } from 'zod/v4';

const BYTES_PER_MB = 1024 * 1024;

/**
 * The most each kind of answer may hold, in megabytes after decompression:
 * well past the largest a client expects, and far short of what the process
 * has. Raising one is raising what one answer may take of the server's memory.
 */
export const ANSWER_MEGABYTES = {
  /** An Action API answer: fifty titles, five hundred members or one page's wikitext, a few megabytes at the most. */
  actionApi: 10,
  /** Fifty Wikidata items with all their statements in one Action API answer: a much described item alone runs to megabytes. */
  wholeItems: 40,
  /** One Wikidata item's own page of data (`Special:EntityData`). */
  oneItem: 20,
  /** A Commons map file, whose outline is drawn vertex by vertex. */
  commonsMap: 60,
  /** One outline a curator names, from either service: past the vertices one may have (`OUTLINE_VERTICES`). */
  curatorOutline: 20,
  /** A run's question to a query service or to Overpass: every row or object of a kind, whole. */
  runQuestion: 256,
  /** A curator's question to the query service, five rows. */
  curatorQuestion: 2,
  /** Nominatim: ten places, or one. */
  nominatim: 2,
  /** Jev's answers to the questions of one call. */
  jev: 2,
  /** A host's `robots.txt`. */
  robots: 2,
  /** The breached passwords sharing five characters of a hash: some two thousand short lines, padded. */
  breachedPasswords: 2,
  /** The price list of every language model: one file. */
  priceList: 20,
  /** A dump host's small text: a listing, a file of checksums, a state file. */
  dumpText: 10,
  /** The page of Romania's table of Dacia's components, about 160 kB. */
  limesRomania: 2,
  /** One picture as Commons holds it: a region's map, at its original size. */
  picture: 60,
} as const;

/**
 * How an answer did not fit: not JSON, JSON of another shape, more of it than
 * its reader takes, or a refusal in an answer's clothes, which the Action API
 * sends with HTTP 200 (`readActionApiAnswer`).
 */
export type OutsideAnswerKind = 'not-json' | 'shape' | 'too-large' | 'refused';

/**
 * An answer refused before anything was made of it. The message names the
 * service and, for a shape, the first path that did not fit; it never quotes
 * the value found there.
 */
export class OutsideAnswerError extends Error {
  override name = 'OutsideAnswerError';

  constructor(readonly service: string, readonly kind: OutsideAnswerKind, what: string) {
    super(`${service} answered with ${what}`);
  }
}

/** Who answered, and the most of the answer that is taken in. */
export interface AnswerLimits {
  /** The service, as a run's report names it: `Wikidata`, `Nominatim`. */
  service: string;
  megabytes: number;
}

/** Let go of a body nobody will read, so its connection closes. A body that will not cancel changes nothing here. */
function drop(cancelled: Promise<void> | undefined): void {
  cancelled?.catch(() => undefined);
}

/** The body's bytes up to `limit`, and whether that is all of them; past it the rest is cancelled unread. */
async function take(response: Response, limit: number): Promise<{ bytes: Buffer; whole: boolean }> {
  const reader = response.body?.getReader();
  if (!reader) return { bytes: Buffer.alloc(0), whole: true };
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return { bytes: Buffer.concat(chunks, size), whole: true };
    if (size + value.byteLength > limit) {
      drop(reader.cancel());
      return { bytes: Buffer.concat([...chunks, value.subarray(0, limit - size)], limit), whole: false };
    }
    size += value.byteLength;
    chunks.push(value);
  }
}

/** The body as bytes: a picture, or an answer handed on to its client. */
export async function readBytesAnswer(response: Response, { service, megabytes }: AnswerLimits): Promise<Buffer> {
  const limit = megabytes * BYTES_PER_MB;
  const tooLarge = () => new OutsideAnswerError(service, 'too-large', `more than ${megabytes} MB`);
  // The length a host names is of the compressed body, so one past the limit is past it whatever it unpacks to.
  if (Number(response.headers.get('content-length')) > limit) {
    drop(response.body?.cancel());
    throw tooLarge();
  }
  const { bytes, whole } = await take(response, limit);
  if (!whole) throw tooLarge();
  return bytes;
}

/** The body as text, read as UTF-8 the way `Response.text()` reads it. */
export async function readTextAnswer(response: Response, limits: AnswerLimits): Promise<string> {
  return new TextDecoder().decode(await readBytesAnswer(response, limits));
}

/** How much of a refusal is read: more than any message quotes of it. */
const REFUSAL_BYTES = 64 * 1024;

/**
 * The start of a refusal's body, for the message that quotes it. The status
 * has already said what the answer means, so a long page beside it is cut
 * rather than refused.
 */
export async function readRefusalText(response: Response): Promise<string> {
  return new TextDecoder().decode((await take(response, REFUSAL_BYTES)).bytes);
}

/** A step of a path as a message writes it. A key is the answer's own text, so an odd one is not repeated. */
function stepOf(step: PropertyKey): string {
  if (typeof step === 'number') return `[${step}]`;
  return /^[\w:*-]{1,40}$/.test(String(step)) ? `.${String(step)}` : '.(a key)';
}

/** Where an answer first left its schema, and what was expected there: `query.pages[3].title is not of the type string`. */
function misfitOf(issue: z.core.$ZodIssue): string {
  const path = issue.path.map(stepOf).join('').replace(/^\./, '') || 'the answer itself';
  return issue.code === 'invalid_type' ? `${path} is not of the type ${issue.expected}` : `${path} does not fit`;
}

/** An answer already parsed, held to its schema. */
export function fitAnswer<S extends z.ZodType>(
  answer: unknown, { service, schema }: { service: string; schema: S },
): z.output<S> {
  const fitted = schema.safeParse(answer);
  if (fitted.success) return fitted.data;
  throw new OutsideAnswerError(service, 'shape', `a shape its reader does not know: ${misfitOf(fitted.error.issues[0])}`);
}

/** Text a service sent as JSON, held to its schema. */
export function parseJsonAnswer<S extends z.ZodType>(
  text: string, { service, schema }: { service: string; schema: S },
): z.output<S> {
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    // The parser's own message quotes the body, so it is not passed on.
    throw new OutsideAnswerError(service, 'not-json', 'something that is not JSON');
  }
  return fitAnswer(answer, { service, schema });
}

/** The body as JSON of the shape its client reads; every field the schema does not name is dropped. */
export async function readJsonAnswer<S extends z.ZodType>(
  response: Response, { schema, ...limits }: AnswerLimits & { schema: S },
): Promise<z.output<S>> {
  return parseJsonAnswer(await readTextAnswer(response, limits), { service: limits.service, schema });
}
