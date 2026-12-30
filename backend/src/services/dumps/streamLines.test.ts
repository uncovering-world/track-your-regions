import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { streamLines } from './streamLines.js';

const linesOf = async (chunks: (Buffer | string)[]) => {
  const lines: string[] = [];
  for await (const line of streamLines(Readable.from(chunks))) lines.push(line);
  return lines;
};

describe('the lines of a file', () => {
  it('end at a line feed alone, never at a separator inside the text', async () => {
    expect(await linesOf([Buffer.from('a\u2028b\u2029c\u0085d\n{"e":1}\n')])).toEqual(['a\u2028b\u2029c\u0085d', '{"e":1}']);
  });

  it('are the same however the file is cut into chunks, a letter\'s bytes included', async () => {
    const file = Buffer.from('één\u2028\n\nжук\nlast');
    const bytes = [...file].map(byte => Buffer.from([byte]));
    expect(await linesOf(bytes)).toEqual(['één\u2028', '', 'жук', 'last']);
    expect(await linesOf([file])).toEqual(await linesOf(bytes));
  });

  it('lose a carriage return before their line feed, and keep one inside', async () => {
    expect(await linesOf(['a\r', '\nb\rc\r\n', 'd\r'])).toEqual(['a', 'b\rc', 'd']);
  });

  it('are none in an empty file', async () => {
    expect(await linesOf([])).toEqual([]);
  });
});
