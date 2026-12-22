import { inspect } from 'node:util';

/** What a database error quotes: the row it is about, which may hold a person's email or their notes. */
const QUOTES_A_ROW = ['detail', 'where', 'parameters'];

/**
 * The `@` of an email address and the mail server after it, by name or by
 * number (`ana@[192.0.2.1]`). The last part of a name is letters, so a version
 * (`pkg@1.2.3`) is none.
 */
const AT_A_SERVER = /@(?:(?:[\p{L}\p{N}-]+\.)+(?:xn--[a-z\d-]+|\p{L}{2,})|\[[a-z\d:.]{2,64}\])/giu;
/** What may stand before the `@`, a half of a character outside the basic plane among it. */
const BEFORE_THE_AT = /[\p{L}\p{N}\uD800-\uDFFF.!#$%&'*+=?^_`{|}~-]/u;
/** What an address may open with: an apostrophe belongs to one, but opens none, or the quote around it would go with it. */
const OPENS_AN_ADDRESS = /[\p{L}\p{N}\uD800-\uDFFF_+-]/u;

/**
 * The text with every email address masked. An address is read back from its
 * `@`, however long it is, and no further than the one before it, so the text
 * is passed over once. With nothing before the `@` it is none: a scoped
 * package in a stack (`node_modules/@scope/file.js`).
 */
function withoutAddresses(text: string): string {
  let masked = '';
  let done = 0;
  for (const { index, 0: server } of text.matchAll(AT_A_SERVER)) {
    let start = index;
    while (start > done && BEFORE_THE_AT.test(text[start - 1])) start -= 1;
    while (start < index && !OPENS_AN_ADDRESS.test(text[start])) start += 1;
    if (start === index) continue;
    masked += `${text.slice(done, start)}<email>`;
    done = index + server.length;
  }
  return masked + text.slice(done);
}

/** The error without what quotes a row, and so for every error it carries. The error itself is untouched. */
function withoutRows(value: unknown, seen: Map<Error, unknown>): unknown {
  if (Array.isArray(value)) return value.map(each => withoutRows(each, seen));
  if (!(value instanceof Error)) return value;
  if (seen.has(value)) return seen.get(value);
  const copy = Object.create(Object.getPrototypeOf(value) as object) as object;
  seen.set(value, copy);
  for (const [key, { enumerable }] of Object.entries(Object.getOwnPropertyDescriptors(value))) {
    if (QUOTES_A_ROW.includes(key)) continue;
    const held = withoutRows(Reflect.get(value, key), seen);
    Object.defineProperty(copy, key, { value: held, enumerable, writable: true, configurable: true });
  }
  return copy;
}

/**
 * A caught error as the text to log: its message, stack, codes and causes,
 * with no row quoted and every email address masked. An address is never in a
 * log (`docs/security/SECURITY.md` § Data Classification), and a mail server's
 * refusal and a unique violation both name one.
 */
export function loggedError(error: unknown): string {
  return withoutAddresses(inspect(withoutRows(error, new Map())));
}
