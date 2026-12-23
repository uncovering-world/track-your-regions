/**
 * The two files of the review over all cities (#3473): the causes written by hand, `findings.yaml`, and the last
 * reading of them, `findings.generated.json`. `gold:check` holds the two to each other, and refuses a complete city the
 * reading does not name: a city is closed when its differences were read with the other cities'.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import type { z } from 'zod';
import { findingsFileSchema, findingsReadSchema, type Finding, type FindingsRead } from './fileSchema.js';

export const FINDINGS_FILE = 'findings.yaml';
export const FINDINGS_READ_FILE = 'findings.generated.json';

const REVIEW = 'run /gold-review (npm run gold:review)';

/** One of the files held to its schema, or undefined with each problem named. */
function readFile<T>(goldDir: string, name: string, schema: z.ZodType<T>, problems: string[]): T | undefined {
  const path = join(goldDir, name);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the repository's gold folder, a name this module spells
  if (!existsSync(path)) return undefined;
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- same
    const parsed = schema.safeParse(parse(readFileSync(path, 'utf8')) ?? []);
    if (parsed.success) return parsed.data;
    for (const issue of parsed.error.issues) problems.push(`${name}: ${issue.path.join('.') || 'the file'}: ${issue.message}`);
  } catch (err) {
    problems.push(`${name}: ${err instanceof Error ? err.message : String(err)}`);
  }
  return undefined;
}

/** Both files, with every fault of theirs added to `problems`: a caller that goes on past one reads a file as empty. */
export function readFindings(goldDir: string, problems: string[]): { findings: Finding[]; last?: FindingsRead } {
  return {
    findings: readFile(goldDir, FINDINGS_FILE, findingsFileSchema, problems) ?? [],
    last: readFile(goldDir, FINDINGS_READ_FILE, findingsReadSchema, problems),
  };
}

/** What is wrong with one cause: written twice, not counted yet, or naming a subject that is none. */
function causeProblems({ cause, match }: Finding, before: Finding[], last: FindingsRead | undefined, subjects: Set<string>): string[] {
  const unknown = match.flatMap((selector) => selector.subjects ?? []).filter((subject) => !subjects.has(subject));
  return [
    ...(before.some((one) => one.cause === cause) ? [`${FINDINGS_FILE}: ${cause} is written twice`] : []),
    ...(last && !Object.hasOwn(last.causes, cause) ? [`${FINDINGS_FILE}: ${cause} is not in the last reading: ${REVIEW}`] : []),
    ...unknown.map((subject) => `${FINDINGS_FILE}: ${cause} names ${subject}, which is no gold subject`),
  ];
}

/** What the review still owes: a complete city it has not read, a cause it has not counted or that is gone. */
export function findingsProblems(goldDir: string, complete: string[], subjects: Set<string>): string[] {
  const problems: string[] = [];
  const { findings, last } = readFindings(goldDir, problems);
  if (problems.length > 0) return problems;
  const causes = new Set(findings.map((finding) => finding.cause));
  return [
    ...complete.filter((city) => !last?.cities.includes(city))
      .map((city) => `${city}: the city is complete, and its differences were not read with the other cities': ${REVIEW}`),
    ...findings.flatMap((finding, at) => causeProblems(finding, findings.slice(0, at), last, subjects)),
    ...Object.keys(last?.causes ?? {}).filter((cause) => !causes.has(cause))
      .map((cause) => `${FINDINGS_READ_FILE}: ${cause} is no cause of ${FINDINGS_FILE}: ${REVIEW}`),
  ];
}
