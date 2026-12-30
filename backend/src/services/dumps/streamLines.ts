/**
 * The lines of a file of one record a line, ended by a line feed alone.
 *
 * `node:readline` ends a line at U+2028 and U+2029 too, which `JSON.stringify`
 * and a MySQL dump write as they are, so a label holding one of them would be
 * read as two broken lines. A carriage return before the line feed is dropped,
 * as `linesOf` (`wikidata/textLines.ts`) drops it from a piece held in memory.
 */

import { StringDecoder } from 'node:string_decoder';

const withoutReturn = (line: string): string => (line.endsWith('\r') ? line.slice(0, -1) : line);

/** Each line of `input` without its line feed; a last line without one is a line too. */
export async function* streamLines(input: AsyncIterable<Buffer | string>): AsyncGenerator<string> {
  const decoder = new StringDecoder('utf8');
  let line = '';
  for await (const chunk of input) {
    const text = typeof chunk === 'string' ? chunk : decoder.write(chunk);
    let from = 0;
    for (let end = text.indexOf('\n'); end >= 0; end = text.indexOf('\n', from)) {
      yield withoutReturn(line + text.slice(from, end));
      line = '';
      from = end + 1;
    }
    line += text.slice(from);
  }
  line += decoder.end();
  if (line) yield withoutReturn(line);
}
