/**
 * The differences of all the complete cities by cause (#3473):
 *
 *   npm run gold:review                 print the causes, what moved since the last reading, and what has no cause yet
 *   npm run gold:review -- --cause X    print the differences one cause takes, for its issue
 *   npm run gold:review -- --write      keep the reading in db/catalogue-coverage/gold/findings.generated.json
 *
 * It reads the live database as `gold:compare` does, every city in one read-only transaction, and takes the same
 * measurement slot. It keeps no reading while a group of differences is owed a cause.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { defaultCoverageDir } from '../services/catalogueCoverage/files.js';
import { table } from '../services/goldStandard/compare/report.js';
import { FINDINGS_READ_FILE, readFindings } from '../services/goldStandard/findings.js';
import { differencesOf, owedACause, readingOf, renderReview, review } from '../services/goldStandard/review.js';
import { CityReadError, readCities, reportOf } from './goldStandardCompare.js';

async function main(): Promise<void> {
  const goldDir = join(defaultCoverageDir(), 'gold');
  const problems: string[] = [];
  const { findings, last } = readFindings(goldDir, problems);
  if (problems.length > 0) throw new CityReadError(problems.join('\n'), 2);
  const reads = await readCities();
  const cities = reads.map((read) => read.city);
  const found = review(reads.flatMap((read) => differencesOf(reportOf(read), read.subjects)), findings);

  const wanted = process.argv.indexOf('--cause');
  if (wanted >= 0) {
    const cause = found.causes.find(({ finding }) => finding.cause === process.argv[wanted + 1]);
    if (!cause) throw new CityReadError(`No such cause in findings.yaml: ${process.argv[wanted + 1] ?? '(none named)'}`, 2);
    process.stdout.write(`${table(['gold', 'field', 'outcome', 'the gold says', 'the catalogue says'],
      cause.differences.map((one) => [one.subject, one.field, one.outcome, one.gold || '—', one.catalogue || '—']))}\n`);
    return;
  }

  process.stdout.write(renderReview(found, cities, last));
  if (!process.argv.includes('--write')) return;
  const owed = owedACause(found);
  if (owed.length > 0) throw new CityReadError(`${owed.length} group(s) of differences are owed a cause in findings.yaml: ${owed.map((group) => group.name).join('; ')}`, 1);
  const reading = readingOf(found, cities, new Date().toISOString().slice(0, 10), last);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the repository's gold folder, a name the module spells
  writeFileSync(join(goldDir, FINDINGS_READ_FILE), `${JSON.stringify(reading, null, 2)}\n`);
  console.error(`wrote db/catalogue-coverage/gold/${FINDINGS_READ_FILE}`);
}

// Only run main() when invoked directly, not when imported by a spec.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err instanceof CityReadError ? err.message : err);
    process.exit(err instanceof CityReadError ? err.exitCode : 1);
  });
}
