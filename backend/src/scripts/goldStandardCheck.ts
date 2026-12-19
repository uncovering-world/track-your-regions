/**
 * The gold standard's gate (#3176): every problem the gold folder holds, and
 * whether the JSON Schema an editor reads is the one its files are held to.
 *
 *   npm --prefix backend run gold:check                  validate, and fail on a stale schema
 *   npm --prefix backend run gold:check -- --write       write db/catalogue-coverage/gold/schema.generated.json
 *
 * The schema an editor reads is the gold file's Zod schema rendered as JSON
 * Schema, so the editor and the gate hold a file to one shape; a refinement
 * (a role allowed months, a period's order) is the gate's alone.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { defaultCoverageDir, readCoverageFiles } from '../services/catalogueCoverage/files.js';
import { goldFileSchema } from '../services/goldStandard/fileSchema.js';
import { readGoldRegistry } from '../services/goldStandard/registry.js';
import { goldKinds, validateGold } from '../services/goldStandard/validate.js';

const SCHEMA_FILE = 'schema.generated.json';

function main(): void {
  const coverageDir = defaultCoverageDir();
  const goldDir = join(coverageDir, 'gold');
  const registry = readGoldRegistry(goldDir);
  const coverage = readCoverageFiles(coverageDir);
  const rendered = `${JSON.stringify(z.toJSONSchema(goldFileSchema(registry, goldKinds(coverage)), { unrepresentable: 'any', reused: 'ref' }), null, 2)}\n`;
  const schemaPath = join(goldDir, SCHEMA_FILE);

  if (process.argv.includes('--write')) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the repository's gold folder
    writeFileSync(schemaPath, rendered);
    console.log(`wrote db/catalogue-coverage/gold/${SCHEMA_FILE}`);
    return;
  }

  const problems: string[] = [];
  let held = '';
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- same
    held = readFileSync(schemaPath, 'utf8');
  } catch {
    held = '';
  }
  if (held !== rendered) problems.push(`${SCHEMA_FILE} is not the gold file's schema: run npm --prefix backend run gold:check -- --write`);
  const { subjects, problems: found } = validateGold(goldDir, registry, coverage);
  problems.push(...found);
  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);
    console.error(`\n${problems.length} problem(s) in the gold standard`);
    process.exit(1);
  }
  console.log(`gold standard: ${subjects.size} subject(s), no problem`);
}

// Only run main() when invoked directly, not when imported by a spec.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
