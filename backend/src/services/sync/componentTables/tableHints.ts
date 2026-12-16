/**
 * The hints a State Party's own table of a serial site's components gives its
 * roughly placed parts (#3110): the `party` hints of the *Where is it?* card.
 *
 * Each table is read by its own reader (`COMPONENT_TABLES`) into one row
 * format, and matched to the site's parts by one matcher (`matchRows.ts`).
 * A table is read only by a pass that covers its site and finds a part of it
 * still asked about. A table that cannot be read gives no hints in this pass,
 * and the hints the last pass kept from it stand (`findPointHints`).
 */

import { pool } from '../../../db/index.js';
import { MEMBERSHIPS, componentRecordSql } from '../../../db/membership.js';
import { roughRecordOpenSql } from '../pointHints.js';
import { readLimesRomania } from './limesRomania.js';
import {
  matchTableRows, type MatchedBy, type TableHint, type TableHints, type TablePart, type TableReport, type TableRow,
} from './matchRows.js';

/** One State Party's published table, by the reference of the site it lists. */
interface ComponentTable {
  siteRef: string;
  /** The table, in the pass's report. */
  name: string;
  read: () => Promise<TableRow[]>;
}

/** Every table a pass reads, one reader each. */
export const COMPONENT_TABLES: ComponentTable[] = [
  { siteRef: '1718', name: 'Romania\'s table of the components of Dacia', read: readLimesRomania },
];

/** The site a table lists, by its reference in the World Heritage list, where the catalogue holds it. */
async function siteOf(siteRef: string): Promise<number | null> {
  const { rows } = await pool.query<{ id: number }>(
    `SELECT DISTINCT rec.whole_id AS id FROM ${MEMBERSHIPS} rec
      WHERE ${componentRecordSql('rec')} AND split_part(rec.external_id, '-', 1) = $1`,
    [siteRef],
  );
  return rows.length === 1 ? rows[0].id : null;
}

/** The site's parts, each with whether a curator is still asked where it stands. */
async function partsOf(siteId: number): Promise<(TablePart & { asked: boolean })[]> {
  const { rows } = await pool.query<TablePart & { asked: boolean }>(
    `SELECT rec.id AS "recordId", rec.external_id AS ref, pl.name, ${roughRecordOpenSql('rec', 'pl')} AS asked
       FROM ${MEMBERSHIPS} rec JOIN experiences pl ON pl.id = rec.experience_id
      WHERE ${componentRecordSql('rec')} AND rec.whole_id = $1`,
    [siteId],
  );
  return rows;
}

/** Read one table and match it to its site's parts. */
async function readTable(table: ComponentTable, parts: (TablePart & { asked: boolean })[]):
  Promise<{ hints: TableHint[]; report: TableReport }> {
  const rows = await table.read();
  const { matches, unmatched } = matchTableRows(parts, rows);
  const asked = new Set(parts.filter(part => part.asked).map(part => part.recordId));
  const matched: Record<MatchedBy, number> = { reference: 0, name: 0, order: 0 };
  for (const match of matches) matched[match.by]++;
  const hints = matches.flatMap(({ recordId, row }) => (row.point && asked.has(recordId) ? [{
    recordId,
    ref: row.href,
    label: row.code === null ? row.name : `${row.name} (RAN ${row.code})`,
    latitude: row.point.latitude,
    longitude: row.point.longitude,
  }] : []));
  return {
    hints,
    report: { table: table.name, rows: rows.length, parts: parts.length, matched, unmatched: unmatched.map(part => part.ref), failed: null },
  };
}

/**
 * The hints of every table whose site the pass covers (every site, or the one
 * `siteId` names) and still asks about a part of.
 */
export async function tableHints(siteId?: number): Promise<TableHints> {
  const result: TableHints = { hints: [], reports: [], unread: [] };
  for (const table of COMPONENT_TABLES) {
    const site = await siteOf(table.siteRef);
    if (site === null || (siteId !== undefined && site !== siteId)) continue;
    const parts = await partsOf(site);
    if (!parts.some(part => part.asked)) continue;
    try {
      const { hints, report } = await readTable(table, parts);
      result.hints.push(...hints);
      result.reports.push(report);
    } catch (error) {
      result.unread.push(site);
      result.reports.push({
        table: table.name, rows: 0, parts: parts.length, matched: { reference: 0, name: 0, order: 0 }, unmatched: [],
        failed: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return result;
}
