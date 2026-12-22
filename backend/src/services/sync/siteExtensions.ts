/**
 * When each part of an extended World Heritage site joined the List (#2662,
 * ADR-0217 decision 4). UNESCO's dataset states the years of a site's
 * decisions (`secondary_dates`) and never which part came with which, so the
 * parts of the 67 serial sites extended by December 2026 are dated by committed data,
 * `db/world-heritage-extensions/extensions.jsonl`, compiled from the sources
 * each of its lines names. A part's line takes its start from there under the
 * same reference and the same name, since the list renumbers its lines when a
 * site is extended (ADR-0090) and within one edition too (#2182).
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tidyLabel } from '@tyr/shared/labels';
import { z } from 'zod';
import { findRepoRoot } from '../../db/repoRoot.js';
import { componentText } from './componentNames.js';

/**
 * When a part's listing began: the year of the decision that added it,
 * `with-site` where it was in the site's first inscription, `not-known` where
 * it may have come later and nothing says when.
 */
export type ListingStart = number | 'with-site' | 'not-known';

/** A site's latest decision later than its inscription, and whether it is of this year or the last. */
export interface Extension {
  year: number;
  recent: boolean;
}

const year = z.number().int().min(1978).max(2100);
const partSchema = z.strictObject({
  ref: z.string().regex(/^\d+[a-z]*-\d+[a-z]*$/),
  name: z.string().min(1),
  /** Where the list gives two parts one reference and one name. */
  lat: z.number().optional(),
  lon: z.number().optional(),
});
type ExtensionPart = z.infer<typeof partSchema>;

const siteSchema = z.strictObject({
  site: z.string().regex(/^[1-9]\d*$/),
  name: z.string().min(1),
  inscribed: year,
  /** In the first inscription, one grown or merged since then among them. */
  original: z.array(partSchema),
  added: z.array(z.strictObject({ year, parts: z.array(partSchema).min(1) })),
  /** Parts no source read dates. */
  undated: z.array(partSchema),
  sources: z.array(z.url()).min(1),
  note: z.string().min(1).optional(),
}).refine(site => site.added.every(({ year: added }) => added > site.inscribed), 'adds a part no later than the inscription');
export type SiteExtensions = z.infer<typeof siteSchema>;

const FILE = join('db', 'world-heritage-extensions', 'extensions.jsonl');

/** Why a line is refused, in one line. */
function refusalOf(error: unknown): string {
  if (!(error instanceof z.ZodError)) return 'is not JSON';
  return error.issues.map(issue => `${issue.path.join('.')} ${issue.message}`.trim()).join('; ');
}

/** The sites of the file's text by their number on the List, or a throw naming every line it refuses. */
export function extensionsOf(text: string): Map<string, SiteExtensions> {
  const sites = new Map<string, SiteExtensions>();
  const refused: string[] = [];
  for (const [index, line] of text.trimEnd().split('\n').entries()) {
    const at = `line ${index + 1}`;
    try {
      const site = siteSchema.parse(JSON.parse(line));
      if (sites.has(site.site)) refused.push(`${at}: site ${site.site} stands twice`);
      sites.set(site.site, site);
    } catch (error) {
      refused.push(`${at}: ${refusalOf(error)}`);
    }
  }
  if (refused.length > 0) throw new Error(`${FILE} is not in its form: ${refused.slice(0, 20).join(' | ')}`);
  return sites;
}

/** The committed file, read. */
export function readSiteExtensions(): Map<string, SiteExtensions> {
  return extensionsOf(readFileSync(join(findRepoRoot(), FILE), 'utf8'));
}

/** Every part of the site with its start. */
function startsOf(site: SiteExtensions): Array<{ part: ExtensionPart; start: ListingStart }> {
  return [
    ...site.original.map(part => ({ part, start: 'with-site' as const })),
    ...site.added.flatMap(({ year: start, parts }) => parts.map(part => ({ part, start }))),
    ...site.undated.map(part => ({ part, start: 'not-known' as const })),
  ];
}

/** A name as both sides are compared: the file holds it as the list gives it, the line as the run reads it. */
const nameKey = (name: string): string => tidyLabel(componentText(name)).toLowerCase();

/**
 * When the part of the list's line joined, as the file says it, or undefined
 * where it holds no part under that reference and name. Two parts under one
 * reference and one name (Koutammakou's, in Togo and in Benin) are told apart
 * by which stands nearer the line.
 */
export function startOfLine(
  site: SiteExtensions | undefined, line: { ref: string; name: string | null; lon: number; lat: number },
): ListingStart | undefined {
  if (!site || line.name === null) return undefined;
  const { ref, name, lon, lat } = line;
  const away = ({ part }: { part: ExtensionPart }) => Math.hypot((part.lat ?? lat) - lat, (part.lon ?? lon) - lon);
  return startsOf(site)
    .filter(({ part }) => part.ref.toLowerCase() === ref.toLowerCase() && nameKey(part.name) === nameKey(name))
    .sort((a, b) => away(a) - away(b))[0]?.start;
}

/**
 * The site's latest decision after its inscription, off the dataset's
 * `secondary_dates` ("1993, 2015"), as of the year `thisYear`; null where the
 * site has had one decision only, and undefined where the record comes without
 * the field, a copy taken before the run asked for it.
 */
export function latestExtension(
  record: { date_inscribed?: string | number; secondary_dates?: string | null }, thisYear: number,
): Extension | null | undefined {
  if (record.secondary_dates === undefined) return undefined;
  const years = (value: unknown) => [...String(value ?? '').matchAll(/\b\d{4}\b/g)].map(([found]) => Number(found));
  const [inscribed] = years(record.date_inscribed);
  const latest = Math.max(...years(record.secondary_dates), 0);
  return inscribed === undefined || latest <= inscribed ? null : { year: latest, recent: latest >= thisYear - 1 };
}
