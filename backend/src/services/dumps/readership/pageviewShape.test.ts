import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { shapeFindings } from '../shapeCheck.js';
import { PAGEVIEW_SHAPE } from './pageviewShape.js';

/** The real month's lines: the cut of November 2026's user file the readership cut spec builds from (`cuts/README.md`). */
function cutLines(): string[] {
  const path = fileURLToPath(new URL('../cuts/readership/pageviews-202611-user.bz2', import.meta.url));
  return execFileSync('/usr/bin/bzip2', ['-dc', path], { encoding: 'utf8' }).split('\n').filter(line => line !== '');
}

const LINES = [
  'aa.wikibooks Main_Page null desktop 41 A2B1C3',
  'en.wikipedia Cologne_Cathedral 6127 mobile-web 41267 A1328B1290C1411',
  // A row with no page id has five columns, not six.
  'de.wikipedia Kölner_Dom desktop 18479 A640B597',
];

describe('the shape of a monthly page views file readership relies on (#2077)', () => {
  it("holds on every line of the real month's cut", () => {
    const lines = cutLines();
    expect(lines.length).toBeGreaterThan(40);
    expect(shapeFindings(lines, PAGEVIEW_SHAPE)).toEqual([]);
  });

  it("holds on every project's line, with or without a page id", () => {
    expect(shapeFindings(LINES, PAGEVIEW_SHAPE)).toEqual([]);
  });

  it('names a file whose columns moved, which readership would read as no Wikipedia line at all', () => {
    const swapped = LINES.map(line => {
      const parts = line.split(' ');
      [parts[parts.length - 3], parts[parts.length - 2]] = [parts[parts.length - 2], parts[parts.length - 3]];
      return parts.join(' ');
    });
    expect(shapeFindings(swapped, PAGEVIEW_SHAPE)).toEqual([
      "a line's access method, month's total and daily counts are not where readership reads them, from its end in 3 of 3 records",
    ]);
  });

  it('names a file whose daily counts are written another way', () => {
    const spelled = LINES.map(line => line.replace(/ [A-Z]\d.*$/, ' 1:2,2:1'));
    expect(shapeFindings(spelled, PAGEVIEW_SHAPE)).toHaveLength(1);
  });
});
