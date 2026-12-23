/**
 * The gold standard's gate (#3176, #3249): every problem the gold folder holds,
 * and whether the registry and the JSON Schema beside it are the ones the field
 * table and the files are held to.
 *
 *   npm run gold:check                                   validate, and fail on a stale registry or schema
 *   npm --prefix backend run gold:check -- --write       write registry.generated.json and schema.generated.json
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
import { findingsProblems } from '../services/goldStandard/findings.js';
import { REGISTRY_FILE, goldRegistry, renderRegistry } from '../services/goldStandard/registry.js';
import { goldKinds, validateGold } from '../services/goldStandard/validate.js';

const SCHEMA_FILE = 'schema.generated.json';

function main(): void {
  const coverageDir = defaultCoverageDir();
  const goldDir = join(coverageDir, 'gold');
  const registry = goldRegistry();
  const coverage = readCoverageFiles(coverageDir);
  const generated = {
    [REGISTRY_FILE]: renderRegistry(registry),
    [SCHEMA_FILE]: `${JSON.stringify(z.toJSONSchema(goldFileSchema(registry, goldKinds(coverage)), { unrepresentable: 'any', reused: 'ref' }), null, 2)}\n`,
  };

  if (process.argv.includes('--write')) {
    for (const [name, text] of Object.entries(generated)) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- the repository's gold folder, a name this module spells
      writeFileSync(join(goldDir, name), text);
      console.log(`wrote db/catalogue-coverage/gold/${name}`);
    }
    return;
  }

  const problems: string[] = [];
  for (const [name, text] of Object.entries(generated)) {
    let held = '';
    try {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- same
      held = readFileSync(join(goldDir, name), 'utf8');
    } catch {
      held = '';
    }
    if (held !== text) problems.push(`${name} is not what the field table and the gold file's schema give: run npm --prefix backend run gold:check -- --write`);
  }
  const { subjects, complete, problems: found } = validateGold(goldDir, registry, coverage);
  problems.push(...found);
  // held here and not by validateGold: the review reads the comparison, which needs a gold without problems
  problems.push(...findingsProblems(goldDir, complete, new Set(subjects.keys())));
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
