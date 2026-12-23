import { readCoverageFiles } from '../services/catalogueCoverage/files.js';
import { goldRegistry } from '../services/goldStandard/registry.js';
import { validateGold, type GoldRead } from '../services/goldStandard/validate.js';
import { repoFile } from './repoFile.js';

/**
 * The committed gold standard, read and validated whole.
 *
 * Every reference city adds to it, so a test that reads it takes `WHOLE_GOLD_MS`
 * for its limit and not the runner's default, which a loaded CI machine passes.
 * One spec file reads it once, however many of its tests ask: they share the
 * read and must not change it.
 */
export const WHOLE_GOLD_MS = 30_000;

let read: GoldRead | undefined;

export function wholeGold(): GoldRead {
  read ??= validateGold(repoFile('db', 'catalogue-coverage', 'gold'), goldRegistry(), readCoverageFiles(repoFile('db', 'catalogue-coverage')));
  return read;
}
