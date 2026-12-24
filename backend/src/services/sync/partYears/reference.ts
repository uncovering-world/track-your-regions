/**
 * The reference the reading of the parts' years is measured against (#3562,
 * ADR-0322): `db/world-heritage-extensions/extensions.jsonl`, the parts of the
 * serial sites extended by December 2026, each dated by a person's and an
 * agent's reading of the sources its line names. No run reads it.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tidyLabel } from '@tyr/shared/labels';
import { z } from 'zod/v4';
import { findRepoRoot } from '../../../db/repoRoot.js';
import { componentText } from '../componentNames.js';

const partSchema = z.strictObject({
  ref: z.string(), name: z.string(),
  /** Where the list gives two parts one number and one name. */
  lat: z.number().optional(), lon: z.number().optional(),
});
const siteSchema = z.strictObject({
  site: z.string(), name: z.string(), inscribed: z.number().int(),
  /** In the first inscription, one grown or merged since then among them. */
  original: z.array(partSchema),
  added: z.array(z.strictObject({ year: z.number().int(), parts: z.array(partSchema).min(1) })),
  /** Parts no source read dates. */
  undated: z.array(partSchema),
  sources: z.array(z.url()).min(1), note: z.string().optional(),
});
export type ReferenceSite = z.output<typeof siteSchema>;

export const REFERENCE_FILE = join('db', 'world-heritage-extensions', 'extensions.jsonl');

/** The reference, a site a line. */
export function readReference(): ReferenceSite[] {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the repository's root and a name spelled above
  return readFileSync(join(findRepoRoot(), REFERENCE_FILE), 'utf8').trimEnd().split('\n').map((line) => siteSchema.parse(JSON.parse(line)));
}

/** A name as both sides are compared: the reference holds it as the list gives it, a record as the run reads it. */
const nameKey = (name: string): string => tidyLabel(componentText(name)).toLowerCase();

/** The year the reference gives a part, null where it dates it by none, and undefined where it holds no such part. */
export function yearInReference(
  site: ReferenceSite, { ref, listed, lon, lat }: { ref: string; listed: string | null; lon: number | null; lat: number | null },
): number | null | undefined {
  const dated = [
    ...site.original.map((part) => ({ part, year: site.inscribed })),
    ...site.added.flatMap(({ year, parts }) => parts.map((part) => ({ part, year }))),
    ...site.undated.map((part) => ({ part, year: null })),
  ];
  const away = ({ part }: { part: z.output<typeof partSchema> }) =>
    Math.hypot((part.lat ?? lat ?? 0) - (lat ?? 0), (part.lon ?? lon ?? 0) - (lon ?? 0));
  return dated
    .filter(({ part }) => part.ref.toLowerCase() === ref.toLowerCase() && nameKey(part.name) === nameKey(listed ?? ''))
    .sort((a, b) => away(a) - away(b))[0]?.year;
}
