/**
 * What a reader is shown in a crowded city (ADR-0172, #2201): a place is
 * shown unless ten places of the same kind and type within 10 km of it,
 * holding no work a reader is shown, are better known, and a place holding
 * such a work always is (ADR-0173). This is the run's after-step half of it. It measures how well
 * known every membership with an item is, whether or not its kind declares the
 * rule, since the search orders by it too (#3759), from the workbench's three
 * signals, and writes that to the serving side
 * (`membership_fame`), then asks the schema to score and recount the whole
 * catalogue (`refresh_crowding()`). Between runs the schema recounts around a
 * place whenever its candidacy or what it holds changes
 * (`crowding_follows_membership()`, `crowding_follows_place()`,
 * `crowding_follows_link()`, `crowding_follows_work()`).
 *
 * A signal whose source is not in place is left as last measured rather than
 * read as zero: a readership year not yet folded, a subset or a Wikivoyage
 * build missing would otherwise rank every place as unknown and hide the wrong
 * ones.
 */

import { pool } from '../../db/index.js';
import { MEMBERSHIPS, WORLD_HERITAGE_SOURCE_ID } from '../../db/membership.js';
import { latestSubset, entitiesAreHeld } from '../dumps/wikidata/subsetTables.js';
import { readershipYear, readWorks } from '../dumps/readership/workReadership.js';
import { guideEditions, latestUsage } from '../dumps/wikivoyage/usageTables.js';
import { heritageKnownBy } from './heritageFame.js';
import { subsetWikipediaEditions } from './subset/kit.js';

/** What one refresh did, for the run's closing line. */
export interface CrowdingRefresh {
  /** Memberships measured. */
  measured: number;
  /** The signals left as last measured, since their source is not in place. */
  stale: Array<'readers' | 'guides' | 'editions'>;
  /** Memberships crowded out once it ended. */
  crowded: number;
}

/**
 * Whether a membership's fame can be measured: its source knows the place by a
 * Wikidata item, which readership, editions and guides are read for. A place
 * a curator made by hand, or a kind a curator added with no item, never is.
 */
export function measurableSql(alias: string): string {
  return `${alias}.external_id ~ '^Q[1-9][0-9]*$'`;
}

/**
 * Every membership with an item, whatever its kind: the item a source knows
 * the place by, or, where its own id is another list's (a World Heritage
 * site's number), the items the record names, and those it is known by
 * (`heritageKnownBy`). Those are found in the subset: without it a site
 * and its parts `wait`, and keep what was measured last.
 */
export async function measuredMemberships(subset: boolean): Promise<Array<{ id: number; qids: string[]; waits: boolean }>> {
  const members = await pool.query<{ id: number; qids: string[] | null; heritage: boolean }>(
    `SELECT m.id, (m.source_id = ${WORLD_HERITAGE_SOURCE_ID} OR m.whole_id IS NOT NULL) AS heritage, CASE WHEN ${measurableSql('m')} THEN ARRAY[m.external_id::text] ELSE m.wikidata_items::text[] END AS qids
       FROM ${MEMBERSHIPS} m
      WHERE ${measurableSql('m')} OR cardinality(m.wikidata_items) > 0 OR m.whole_id IS NOT NULL`,
  );
  const known = subset ? await heritageKnownBy() : null;
  return members.rows.map(({ id, qids, heritage }) => ({
    id, qids: [...new Set([...qids ?? [], ...known?.get(id) ?? []])], waits: heritage && known === null,
  })).filter(row => row.waits || row.qids.length > 0);
}

/** Measure every membership with an item, then score the kinds that declare the rule and recount the catalogue. */
export async function refreshCrowding(): Promise<CrowdingRefresh> {
  const subset = (await latestSubset()) !== null && await entitiesAreHeld();
  const held = await measuredMemberships(subset);
  const members = held.filter(row => !row.waits);
  const qids = [...new Set(members.flatMap(row => row.qids))];
  const year = await readershipYear();
  const usage = await latestUsage();
  const [readers, editions, guides] = await Promise.all([
    year ? readWorks(year, qids).then(read => read.views) : null,
    subset ? subsetWikipediaEditions(qids) : null,
    usage ? guideEditions(qids) : null,
  ]);
  const stale: CrowdingRefresh['stale'] = [];
  if (!readers) stale.push('readers');
  if (!guides) stale.push('guides');
  if (!editions) stale.push('editions');

  // Null where a source is not in place, so the statement keeps what was
  // measured last; a membership measured for the first time then counts zero,
  // and its signal's read date stays null, so the place run never takes that
  // zero for a reading (`places/worldMemory.ts`, ADR-0175 decision 6).
  const ids = members.map(row => row.id);
  const read = (signal: Map<string, number> | null) =>
    // A site of two items is as well known as the better known of them.
    members.map(row => (signal ? Math.max(...row.qids.map(qid => signal.get(qid) ?? 0)) : null));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO membership_fame (membership_id, readers, guide_editions, wikipedia_editions,
                                   readers_read_at, guides_read_at, measured_at)
       SELECT i.id, COALESCE(i.readers, old.readers, 0), COALESCE(i.guides, old.guide_editions, 0),
              COALESCE(i.editions, old.wikipedia_editions, 0),
              CASE WHEN i.readers IS NULL THEN old.readers_read_at ELSE NOW() END,
              CASE WHEN i.guides IS NULL THEN old.guides_read_at ELSE NOW() END, NOW()
         FROM unnest($1::int[], $2::int[], $3::int[], $4::int[]) AS i(id, readers, guides, editions)
         LEFT JOIN membership_fame old ON old.membership_id = i.id
       ON CONFLICT (membership_id) DO UPDATE
          SET readers = EXCLUDED.readers, guide_editions = EXCLUDED.guide_editions,
              wikipedia_editions = EXCLUDED.wikipedia_editions, readers_read_at = EXCLUDED.readers_read_at,
              guides_read_at = EXCLUDED.guides_read_at, measured_at = EXCLUDED.measured_at`,
      [ids, read(readers), read(guides), read(editions)],
    );
    // A membership whose item went.
    await client.query('DELETE FROM membership_fame WHERE membership_id <> ALL($1::int[])', [held.map(row => row.id)]);
    const refreshed = await client.query<{ crowded: number }>('SELECT refresh_crowding() AS crowded');
    await client.query('COMMIT');
    return { measured: ids.length, stale, crowded: refreshed.rows[0].crowded };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** The run's closing clause for a refresh. */
export function crowdingSentence(refresh: CrowdingRefresh): string {
  const hidden = `${refresh.crowded} place${refresh.crowded === 1 ? '' : 's'} crowded out of crowded cities`;
  if (refresh.stale.length === 0) return hidden;
  const names = { readers: 'readers', guides: 'Wikivoyage use', editions: 'Wikipedia editions' };
  const kept = `${hidden}, with ${refresh.stale.map(signal => names[signal]).join(' and ')} as last measured, since that source is not in place`;
  // The Wikipedia editions are read in the subset, where a World Heritage Site's known places are found too.
  return refresh.stale.includes('editions') ? `${kept}. Nothing new was measured for World Heritage Sites` : kept;
}
