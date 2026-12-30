import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { OUTLINE_LICENCES } from '@tyr/shared/outlineCredits';
import { repoFile } from '../testSupport/repoFile.js';

/**
 * The licences an outline may be taken under are said twice: by code with their
 * words and links (`OUTLINE_LICENCES`), and by the constraint that keeps any
 * other out of the table (`record_geometries_licence_free`). Both hold the same.
 */
const schema = readFileSync(repoFile('db', 'init', '08-ground.sql'), 'utf8');
const migration = readFileSync(repoFile('db', 'migrations', '382-a-curator-corrects-an-outline.sql'), 'utf8');
const pattern = (sql: string) => /licence ~ '([^']+)'/.exec(sql)?.[1];

describe('the licences the schema lets an outline be kept under', () => {
  const allowed = new RegExp(pattern(schema) ?? '(?!)');

  it('are the ones a credit can be written for, each also as any later version', () => {
    for (const code of Object.keys(OUTLINE_LICENCES)) {
      expect(code).toMatch(allowed);
      expect(`${code}+`).toMatch(allowed);
    }
  });

  it.each(['CC-BY-NC-4.0', 'CC-BY-ND-4.0', 'CC-BY-SA-9.0', 'CC-BY', 'GPL-3.0', '', 'CC-BY-SA-4.0 '])('leave out %j', (code) => {
    expect(code).not.toMatch(allowed);
    expect(Object.hasOwn(OUTLINE_LICENCES, code)).toBe(false);
  });

  it('are as many as the codes', () => {
    const [cc0, by, odbl, zero, german] = [1, 2 * 5, 1, 1, 2];
    expect(Object.keys(OUTLINE_LICENCES)).toHaveLength(cc0 + by + odbl + zero + german);
  });

  it('are the same on a database that was migrated', () => {
    expect(pattern(migration)).toBe(pattern(schema));
  });
});
