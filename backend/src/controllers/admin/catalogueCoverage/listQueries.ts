/**
 * What the loaded lists ask, entry by entry (#3459): a digest of each survey entry and of each top, so
 * that two states are compared over the same questions and an entry somebody edited is never taken for
 * a place the catalogue lost.
 */
import type { PoolClient } from 'pg';

export interface Top { kind: string; slug: string; name: string; sitelinks: number | null; asks: string }

export interface ListsRead {
  /** By `region/entry`. */
  surveys: Record<string, string>;
  tops: Top[];
  /** By city: a digest of its files. */
  gold: Record<string, string>;
}

/** The note and the count of sitelinks say something of an entry and ask nothing of the catalogue. */
const ASKS = "- 'note' - 'sitelinks'";

export async function readLoadedLists(client: PoolClient): Promise<Pick<ListsRead, 'surveys' | 'tops'>> {
  const { rows: surveys } = await client.query<{ key: string; asks: string }>(`
    SELECT e.region_slug || '/' || e.slug AS key,
           left(md5(concat_ws('|', (to_jsonb(e) ${ASKS})::text,
             (SELECT string_agg(to_jsonb(k)::text, ',' ORDER BY to_jsonb(k)::text) FROM coverage_expectation_kinds k
               WHERE k.region_slug = e.region_slug AND k.expectation_slug = e.slug))), 12) AS asks
      FROM coverage_expectations e ORDER BY key`);
  const { rows: tops } = await client.query<Top>(`
    SELECT c.kind_slug AS kind, c.slug, c.name, c.sitelinks, left(md5((to_jsonb(c) ${ASKS})::text), 12) AS asks
      FROM coverage_calibration_entries c ORDER BY c.kind_slug, c.slug`);
  return { surveys: Object.fromEntries(surveys.map(row => [row.key, row.asks])), tops };
}
