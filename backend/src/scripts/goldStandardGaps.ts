/**
 * The gap register tallied by class (#3294):
 *
 *   npm run gold:gaps      print, per class, the facts, the cities, the subjects and one example, in Markdown
 *
 * It reads `gold/gaps.yaml` and `gold/gap-classes.yaml` and refuses to count a register `gold:check` would refuse.
 */
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { defaultCoverageDir, readCoverageFiles } from '../services/catalogueCoverage/files.js';
import { renderGaps, tallyGaps } from '../services/goldStandard/gaps.js';
import { goldRegistry } from '../services/goldStandard/registry.js';
import { validateGold } from '../services/goldStandard/validate.js';

function main(): void {
  const coverageDir = defaultCoverageDir();
  const gold = validateGold(join(coverageDir, 'gold'), goldRegistry(), readCoverageFiles(coverageDir));
  if (gold.problems.length > 0) {
    console.error(`The gold has ${gold.problems.length} problem(s); run npm run gold:check first.`);
    process.exit(1);
  }
  process.stdout.write(renderGaps(tallyGaps(gold.gaps, gold.gapClasses)));
}

// Only run main() when invoked directly, not when imported by a spec.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
