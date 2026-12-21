/**
 * The committed quality sheets (#3286): each parses whole, so a sheet edited by hand that the score would refuse
 * fails the unit lane rather than the next reading.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoFile } from '../../../testSupport/repoFile.js';
import { parseSheet } from './sheet.js';

const QUALITY = repoFile('db', 'catalogue-coverage', 'quality');

/** Every sheet of every city, as `<city>/<file>`. */
function committedSheets(): string[] {
  if (!existsSync(QUALITY)) return [];
  return readdirSync(QUALITY, { withFileTypes: true }).filter((entry) => entry.isDirectory())
    .flatMap((city) => readdirSync(join(QUALITY, city.name)).filter((name) => name.endsWith('.yaml')).map((name) => `${city.name}/${name}`));
}

describe('the committed quality sheets', () => {
  it('holds Rome\'s first sheet', () => {
    expect(committedSheets()).toContain('rome/2026-12-21.yaml');
  });

  it.each(committedSheets())('parses %s, its city its folder', (path) => {
    const sheet = parseSheet(readFileSync(join(QUALITY, path), 'utf8'));
    expect(sheet.city).toBe(path.split('/')[0]);
  });
});
