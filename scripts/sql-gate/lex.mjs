import { scanSync } from './pg.mjs';

/**
 * The lexical reading of a SQL text, from PostgreSQL's own scanner: which lines hold code and
 * which tokens are comments. Every offset the scanner gives is a byte offset of the UTF-8 text,
 * so lines are counted over its bytes.
 */
const COMMENT_TOKENS = new Set(['SQL_COMMENT', 'C_COMMENT']);

export const isComment = (token) => COMMENT_TOKENS.has(token.tokenName);

/** The byte offset of every newline of a text, for lineOf(). */
export function newlineOffsets(text) {
  const buf = Buffer.from(text, 'utf8');
  const out = [];
  for (let i = 0; i < buf.length; i += 1) if (buf[i] === 10) out.push(i);
  return out;
}

/** The 1-based line of a byte offset. */
export function lineOf(newlines, offset) {
  let lo = 0;
  let hi = newlines.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (newlines[mid] < offset) lo = mid + 1;
    else hi = mid;
  }
  return lo + 1;
}

/** The scanner's tokens, or null for a text it refuses (an unterminated string or comment). */
export function tokensOf(text) {
  try {
    return scanSync(text).tokens ?? [];
  } catch {
    return null;
  }
}

/**
 * The lines of a text that hold code: not blank and not only comment. A line inside a token that
 * spans lines (a function body's quotes) counts when its part of the token is not blank, as
 * ESLint's max-lines with skipBlankLines and skipComments counts a template literal. A text the
 * scanner refuses counts its non-blank lines; the parse reports it.
 */
export function codeLineCount(text) {
  const tokens = tokensOf(text);
  if (!tokens) return text.split('\n').filter((line) => line.trim()).length;
  const newlines = newlineOffsets(text);
  const lines = new Set();
  for (const token of tokens) {
    if (isComment(token)) continue;
    const first = lineOf(newlines, token.start);
    token.text.split('\n').forEach((piece, i) => {
      if (piece.trim()) lines.add(first + i);
    });
  }
  return lines.size;
}

/**
 * The comment block directly above a byte offset: the comments that end on the line before it,
 * and those before them with no blank line between, joined in order. An empty string when there
 * is none.
 */
export function commentAbove(tokens, newlines, offset) {
  const before = tokens.filter((token) => token.end <= offset);
  const block = [];
  let next = lineOf(newlines, offset);
  for (let i = before.length - 1; i >= 0 && isComment(before[i]); i -= 1) {
    const token = before[i];
    if (lineOf(newlines, token.end - 1) < next - 1) break;
    block.unshift(token.text);
    next = lineOf(newlines, token.start);
  }
  return block.map((text) => text.replace(/^--\s?|^\/\*|\*\/$/g, '')).join('\n');
}
