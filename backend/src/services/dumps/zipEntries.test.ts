/**
 * Reading the entries a zip lists from its directory alone (#2075): what tells
 * GADM's GeoPackage zip from an error page before its sha256 is recorded.
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { storedZip } from './zipEntries.fixtures.js';
import { zipEntryNames } from './zipEntries.js';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'zip-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function at(name: string, bytes: Buffer | string): string {
  const path = join(dir, name);
  writeFileSync(path, bytes);
  return path;
}

describe('the entries a zip lists', () => {
  it('reads the names from the central directory', async () => {
    const zip = storedZip([['gadm_410.gpkg', Buffer.from('SQLite format 3\0')], ['license.txt', Buffer.from('GADM')]]);
    expect(await zipEntryNames(at('gadm.zip', zip))).toEqual(['gadm_410.gpkg', 'license.txt']);
  });

  it('follows the zip64 record where the end record defers to it', async () => {
    const zip = storedZip([['gadm_410.gpkg', Buffer.from('SQLite format 3\0')]], { zip64: true });
    expect(await zipEntryNames(at('gadm.zip', zip))).toEqual(['gadm_410.gpkg']);
  });

  it('says what is wrong with a file that is not a zip, or not a whole one', async () => {
    const zip = storedZip([['gadm_410.gpkg', Buffer.from('SQLite format 3\0')]]);
    expect(await zipEntryNames(at('page.zip', '<html><body>Service unavailable</body></html>'))).toBe('it does not start as a zip does');
    expect(await zipEntryNames(at('empty.zip', ''))).toBe('it does not start as a zip does');
    expect(await zipEntryNames(at('cut.zip', zip.subarray(0, zip.length - 30)))).toBe('it has no zip directory at its end');
  });
});
