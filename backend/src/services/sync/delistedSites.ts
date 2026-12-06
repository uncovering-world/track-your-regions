/**
 * The World Heritage Sites the List struck off, taken in from Wikidata (#2648):
 * UNESCO's dataset names only the sites on the List today, so a site delisted
 * before the catalogue first read it never arrives from it. Three have been:
 * the Arabian Oryx Sanctuary (`654`, 1994 -> 2007), the Dresden Elbe Valley
 * (`1156`, 2004 -> 2009) and Liverpool – Maritime Mercantile City (`1150`,
 * 2004 -> 21 July 2021), each an item whose World Heritage designation
 * (`P1435` = `Q9259`) states its end, read from the local Wikidata subset.
 *
 * Each arrives under World Heritage Sites as a former site: its listing ended,
 * delisted, on the day the designation's end gives, its stays on the List of
 * World Heritage in Danger ended with it (Liverpool's, open in Wikidata since
 * 2012), its criteria (`P2614`) and its area (`P2046` of the inscribed property,
 * `P518` = `Q9259`: Liverpool's 136 ha, never its 750.5 ha buffer zone). It
 * waits for a curator whatever the source's gate (`arrivesHeld`), since what
 * Wikidata calls a delisted site is no decision of the World Heritage Committee
 * a run has read.
 *
 * A site another property took in never left the List: the Burgess Shale
 * (`133`, 1980 -> 1984, into the Canadian Rocky Mountain Parks, `304`) and the
 * Château de Chambord (`161`, 1981 -> 2000, into the Loire Valley, `933`).
 * Their items state an open designation as part of a World Heritage Site
 * (`P1435` = `Q43113623`), which the three delisted ones do not, or name a
 * reference the dataset lists (`P757`). The run takes such a site in as the
 * others, its own listing ended *dropped* rather than delisted: the List
 * stopped giving it under its own number, and no Committee struck it off. It
 * is no part of the property that took it in: the Loire Valley is one
 * landscape with its own ground, and Chambord stands inside it, so a part
 * relation would draw the valley as Chambord's pin and count it "1 of 1".
 * What ties the two is that Chambord stands inside the valley, which is read
 * from the ground (#2652); until it is, a visit to Chambord counts Chambord
 * alone.
 *
 * A site the catalogue already holds, listed or former, is not taken in again
 * (`heldAlready`): a listed one's silence on the List is a curator's question
 * (`missing_since`), whose card offers the day the designation ended, and a
 * former one is never flagged missing, since the absence sweep reads only the
 * memberships that are `present`.
 */

import { pool } from '../../db/index.js';
import { MEMBERSHIPS } from '../../db/membership.js';
import type { CompactStatement } from '../dumps/wikidata/compactEntity.js';
import { criteriaOf, historyOfSite, type Designation, type HeritageStatements } from './heritageStatements.js';
import { UNESCO_SOURCE_ID, type HeritageReading } from './heritageWrites.js';
import { entitiesOf } from './subset/entities.js';
import type { HeldRecord } from './heldHistory.js';
import { bestStatements, itemOf } from './subset/values.js';

/** Wikidata's hectare and square kilometre, the units an area is read in. */
const HECTARES: Readonly<Record<string, number>> = { Q35852: 1, Q712226: 100 };

/** What the run reads of a site struck off, or taken in by another property. */
interface StruckOffSite {
  /** UNESCO's reference for the site: `1150`. */
  site: string;
  item: string;
  name: string;
  reading: HeritageReading;
}

/** A delisted site, as the run takes it in: at its point, with no record yet. */
export interface DelistedSite extends StruckOffSite { lat: number; lon: number; held: null }

/** A delisted site the catalogue already holds as former, whose record gets the history alone. */
export interface HeldDelistedSite extends StruckOffSite { held: HeldRecord }

/** The inscribed property's area in hectares (`P518` = `Q9259`), never a buffer zone's, or null. */
export function areaOf(statements: CompactStatement[] | undefined): number | null {
  for (const statement of bestStatements(statements)) {
    const parts = statement.qualifiers?.P518 ?? [];
    if (!parts.some((part) => itemOf(part) === 'Q9259')) continue;
    const value = statement.value as { amount?: string; unit?: string } | null;
    const factor = HECTARES[String(value?.unit ?? '').split('/').pop() ?? ''];
    const amount = Number(value?.amount);
    if (factor && Number.isFinite(amount) && amount > 0) return Math.round(amount * factor * 10_000) / 10_000;
  }
  return null;
}

/**
 * The sites whose own items state a designation that ended and none still
 * open, and that the dataset does not list, each with whether another
 * property took it in (`absorbed`): its item is still designated part of a
 * World Heritage Site, or names a reference the dataset lists.
 */
function struckOff(
  statements: HeritageStatements, listed: ReadonlySet<string>,
): Array<{ site: string; designation: Designation; absorbed: boolean }> {
  const inListed = new Set([...listed].flatMap((site) => {
    const items = statements.itemsBySite.get(site);
    return items ? [...items.own, ...items.components] : [];
  }));
  const found: Array<{ site: string; designation: Designation; absorbed: boolean }> = [];
  for (const [site, { own }] of statements.itemsBySite) {
    if (listed.has(site)) continue;
    const designations = own.flatMap((item) => statements.designations.get(item) ?? []);
    if (designations.length === 0 || designations.some((d) => !d.ended)) continue;
    const absorbed = own.some((item) => statements.partOfSite.has(item) || inListed.has(item));
    found.push({ site, designation: designations.find((d) => d.until !== null) ?? designations[0], absorbed });
  }
  return found;
}

/**
 * The World Heritage records the catalogue already holds of the sites struck
 * off, by reference. One held as listed is the List's silence, which its
 * missing card asks about; one held as former is matched, never taken in
 * again: Wikidata gives no description and no components, which would
 * overwrite UNESCO's, and its end is a curator's. A former one whose history
 * this model has not written (`written`: no inscription row) gets that history
 * alone (`heldHistory.ts`).
 */
async function heldRecords(sites: readonly string[]): Promise<Map<string, HeldRecord & { former: boolean; written: boolean }>> {
  const result = await pool.query<{ external_id: string; id: number; experience_id: number; former: boolean; written: boolean }>(
    `SELECT m.external_id, m.id, m.experience_id, m.source_membership = 'former' AS former,
            EXISTS (SELECT 1 FROM record_heritage_inscriptions i WHERE i.record_id = m.id) AS written
       FROM ${MEMBERSHIPS} m
      WHERE m.source_id = $1 AND m.external_id = ANY($2::text[]) AND m.kind_id IS NOT NULL`,
    [UNESCO_SOURCE_ID, sites],
  );
  return new Map(result.rows.map((row) => [row.external_id, {
    recordId: row.id, experienceId: row.experience_id, former: row.former, written: row.written,
  }]));
}

/** The delisted sites to take in on this run, each with its reading. `listed` is every reference the dataset names. */
export async function delistedSites(statements: HeritageStatements, listed: ReadonlySet<string>): Promise<Array<DelistedSite | HeldDelistedSite>> {
  const candidates = struckOff(statements, listed);
  const held = await heldRecords(candidates.map((c) => c.site));
  const kept = await entitiesOf(candidates.map((c) => c.designation.item));
  const sites: Array<DelistedSite | HeldDelistedSite> = [];
  for (const { site, designation, absorbed } of candidates) {
    const { item } = designation;
    const record = held.get(site);
    if (record && (!record.former || record.written)) continue;
    const entity = kept.get(item)?.entity;
    const point = bestStatements(entity?.claims.P625)[0]?.value as { latitude?: number; longitude?: number } | undefined;
    if (!entity) continue;
    const read = {
      site, item, name: entity.labels.en ?? entity.labels.mul ?? item,
      reading: {
        criteria: criteriaOf(entity.claims.P2614),
        areaHa: areaOf(entity.claims.P2046),
        listing: { from: designation.from, ended: true, until: designation.until, ending: absorbed ? 'dropped' : 'delisted' },
        openStay: null,
        stated: historyOfSite(statements, site).stays,
        // The dataset no longer holds a site struck off the List.
        statesParties: null,
      } satisfies HeritageReading,
    };
    if (record) sites.push({ ...read, held: { recordId: record.recordId, experienceId: record.experienceId } });
    // A site taken in needs its point; a held one keeps the place it has.
    else if (Number.isFinite(point?.latitude) && Number.isFinite(point?.longitude)) sites.push({ ...read, lat: point!.latitude!, lon: point!.longitude!, held: null });
  }
  return sites;
}
