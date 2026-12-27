/**
 * What a kind's rule read of a place when its run last judged the membership,
 * kept on the membership's record (`record_rule_reads`, db/init/03-admission.sql,
 * #2650): the classes the rule matched, the Wikipedia categories it read as a
 * second vote, Archaeology's nature of a museum, the counts a run makes of a
 * venue's works, whether an artwork class answered, the photo of Commons it
 * showed a famous person's place by, and the one item the rule
 * admitted the membership for where the place's own fame did not carry it
 * (ADR-0023, ADR-0225 decision 13): the Charioteer of Delphi for Delphi's
 * Archaeology museum.
 *
 * The run's bookkeeping, re-derived from live data on every pass, so it is
 * written whole by the run's upsert, past the gate and no curator's question
 * (#571): a run whose record reads nothing leaves no row. Catalogue Checks read
 * the classes (`objectAssertions.ts`); the Monuments entrance reads the
 * categories it admitted a monument by, while a run cannot read them
 * (`monumentCategories.ts`, ADR-0175 decision 6). The writer of the table, and
 * its one module.
 */

import type { PoolClient } from 'pg';
import { pool } from '../../db/index.js';
import { MEMBERSHIPS } from '../../db/membership.js';
import type { RecordRuleReadsRow } from '../../db/schema.generated.js';

/** What a kind's rule read of a place, as its run's record carries it. */
export interface RuleReads {
  /** The classes the rule read, each a Wikidata item. */
  wikidataClasses?: readonly string[];
  /** What English Wikipedia files the article under, where a rule read it. */
  wikipediaCategories?: readonly string[];
  /** Archaeology's nature of a museum (ADR-0103). */
  archaeologyNature?: 'archaeological' | 'department' | 'find';
  /** How many works the run placed in the venue, and their summed Wikipedia editions. */
  artworkCount?: number;
  totalArtworkSitelinks?: number;
  /** Whether an artwork class answered Public art's and Monuments & memorials' rule. */
  answeredArtwork?: boolean;
  /** The photo of the kept copy of Commons the run gave the place as its picture, by its title (`lifeMarkers/placePhotos.ts`). */
  photo?: string;
}

/** The item the rule admitted a membership for, and its label as read. */
export interface AdmittedFor {
  qid: string;
  label: string;
}

/**
 * Write what the run's rule read of the place on its membership `recordId`,
 * whole, in the place's transaction: a record that read nothing and admitted
 * for nothing holds no row.
 */
export async function writeRuleReads(
  client: PoolClient,
  recordId: number,
  reads: RuleReads | null | undefined,
  admittedFor: AdmittedFor | null | undefined,
): Promise<void> {
  if (!reads && !admittedFor) {
    await client.query('DELETE FROM record_rule_reads WHERE record_id = $1', [recordId]);
    return;
  }
  await client.query(
    `INSERT INTO record_rule_reads (record_id, wikidata_classes, wikipedia_categories, archaeology_nature,
                                    artwork_count, total_artwork_sitelinks, answered_artwork,
                                    admitted_for_item, admitted_for_label, photo, read_at)
     VALUES ($1, $2::text[], $3::text[], $4, $5, $6, $7, $8, $9, $10, now())
     ON CONFLICT (record_id) DO UPDATE SET
       wikidata_classes = EXCLUDED.wikidata_classes, wikipedia_categories = EXCLUDED.wikipedia_categories,
       archaeology_nature = EXCLUDED.archaeology_nature, artwork_count = EXCLUDED.artwork_count,
       total_artwork_sitelinks = EXCLUDED.total_artwork_sitelinks, answered_artwork = EXCLUDED.answered_artwork,
       admitted_for_item = EXCLUDED.admitted_for_item, admitted_for_label = EXCLUDED.admitted_for_label,
       photo = EXCLUDED.photo, read_at = EXCLUDED.read_at`,
    [
      recordId,
      [...(reads?.wikidataClasses ?? [])],
      [...(reads?.wikipediaCategories ?? [])],
      reads?.archaeologyNature ?? null,
      reads?.artworkCount ?? null,
      reads?.totalArtworkSitelinks ?? null,
      reads?.answeredArtwork ?? null,
      admittedFor?.qid ?? null,
      admittedFor?.label ?? null,
      reads?.photo ?? null,
    ],
  );
}

/**
 * The Wikipedia categories each membership `sourceId` admits was last read
 * under, by the id the source knows it by: what an entrance admitted a row by,
 * for the entrance to keep it in place when it cannot read them again
 * (ADR-0175 decision 6) — the monuments categories that named a monument
 * (#2171). A curator's own row is left out: no run speaks about it.
 */
export async function admittedCategories(sourceId: number): Promise<Map<string, readonly string[]>> {
  const result = await pool.query<{ external_id: string } & Pick<RecordRuleReadsRow, 'wikipedia_categories'>>(
    `SELECT m.external_id, r.wikipedia_categories
       FROM ${MEMBERSHIPS} m
       JOIN record_rule_reads r ON r.record_id = m.id
       JOIN experiences e ON e.id = m.experience_id
      WHERE m.source_id = $1 AND m.admission = 'admitted' AND e.is_manual = FALSE
        AND cardinality(r.wikipedia_categories) > 0`,
    [sourceId],
  );
  return new Map(result.rows.map((row) => [row.external_id, row.wikipedia_categories]));
}
