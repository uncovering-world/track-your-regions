/**
 * A World Heritage site's list lines, as its records in World Heritage
 * components (ADR-0198, ADR-0200): the one writer of what the site's list says
 * of each line, and of the parts its lines make (ADR-0100). A serial site's
 * every line is a part, a place of its own with its record in the site, the
 * one named like the site too (ADR-0210); a site of one line holds that line
 * as its record of itself, which claims no part. No line is stored as a point:
 * a part stands where its record's coordinate puts it (`place_stands_at()`,
 * ADR-0244), and is named for its record's name (`followTheirRecords`).
 *
 * **A line is paired with the record it already has.** The list's reference
 * names a component, so a record is its line's under the same reference
 * first, nearest first where the list repeats a reference (a component across
 * a border is listed once per country: `749ter-001` holds three, for Benin,
 * Burkina Faso and Niger); then under the same reference read past the
 * inscription's variant, as the list renumbers every component when a
 * property is extended (`whc_ref_bare`, ADR-0090: Alta's `352` became
 * `352bis`); then by its name within the site, which carries a component
 * across a new number and a new spot (#2182: Getbol's tidal flats, and
 * Western Tien-Shan's Boraldaitau area, `1490-005` to `1490-003` and 85 km).
 * A reference whose line now names another component carries its record
 * only after every name has found its own: the list gave `1490-003` to the
 * Karabastau area before it gave it to Boraldaitau, and the Karabastau record
 * is not renamed Boraldaitau and moved 85 km while Boraldaitau's own record
 * takes the name across. The one line of a site of one line takes the record
 * that site holds.
 * A record keeps its id, and with it its part, the part's visits and every
 * answer keyed on it, whatever the list renumbers or moves.
 *
 * **What the list says of a line is its record's view**, written on it every
 * run: the name, the coordinate, how roughly the coordinate places it
 * (`reported_location_rough`, #1853), the longitude it gave where the run read
 * it from an old meridian (`oldMeridians.ts`, ADR-0360) and the line's position. Behind the gate
 * (ADR-0025 decision 5, ADR-0037): under a source that holds its changes for
 * a curator, a part a reader sees keeps the view it was published with while
 * the run's rename or move waits on the site's card, where publishing writes
 * it (`publishHeldParts.ts`). A rename that only adds a qualifier or rewrites
 * the typesetting passes (#1353, #1834), and so does a short move (ADR-0140,
 * `shortMovePassesSql`) and one inside the ten metres of the same place
 * written more precisely (ADR-0027). A line a curator claimed on its part is
 * written to the record, and the part keeps the curator's value.
 *
 * **A line the list no longer gives keeps its record and its part**, marked
 * (`missing_since`) with no view and no position, since the source has
 * stopped saying anything about it; the part stays standing and shown until a
 * curator answers (ADR-0216), and a list that gives the line again lists it
 * again (`reopenDropped`). When a part joined the List is its record's listing
 * period (`componentListingStarts.ts`, #2662), which a renumbering leaves as it
 * is. A new line of a serial site is a new part, unread
 * where the site's source holds its arrivals for a curator; a site that
 * becomes serial turns its line's record into a part.
 */

import type { PoolClient } from 'pg';
import { LOCATION_UNCHANGED_METERS } from '@tyr/shared/moves';
import { approximateReasons, type ApproximateReason } from '@tyr/shared/precision';
import { tidyLabel } from '@tyr/shared/labels';
import { pool, rollbackQuietly } from '../../db/index.js';
import { claimedSql } from '../../db/claims.js';
import { holdPairingShared, lockExperience, lockPartsAndRegionKeys, type LockedExperience } from '../../db/experienceWriter.js';
import { itemRefusedSql } from '../../db/componentItemRefusal.js';
import { inscribedAreaSql } from '../../db/inscription.js';
import { reopenDropped } from '../../db/listingWriter.js';
import {
  COMPONENT_SOURCE_ID, MEMBERSHIPS, WORLD_HERITAGE_SOURCE_ID, contentArrivesHeldSql, kindRecordSql,
  membershipVisibleSql, partRecordSql, placeJoinsByItemSql, placeOfferedSql, siteMembershipSql,
} from '../../db/membership.js';
import { followTheirRecords, partsBehindSql } from '../../db/partFieldsWriter.js';
import { shortMovePassesSql } from '../../db/shortMove.js';
import type { FieldChange } from './changeSet.js';
import type { OldMeridianReading } from './types.js';
import { heldIn, lineChanges } from './contentsChangeSet.js';
import { startOfNewLine, writeStarts, type StartToWrite } from './componentListingStarts.js';
import { retirePassAfterNewContent } from './curationDecay.js';
import type { Extension } from './decisionYears.js';
import { proposeHeldParts } from './heldProposalPointer.js';
import { sameTypographySql } from './labelFold.js';
import type { ContentItem, ContentsDelta } from './types.js';

/** One line of a site's list: the component's name, reference and coordinate. */
export interface ComponentLine {
  name: string | null;
  ref: string;
  lon: number;
  lat: number;
  /** The line's one Wikidata item, where the reading that gave the line names it (#3078). */
  item?: string | null;
  /** Set where the list counts the longitude from an old meridian: `lon` is then the run's reading of it (`oldMeridians.ts`). */
  oldMeridian?: OldMeridianReading;
}

/**
 * How the site's new lines arrive. `heldWhateverTheGate`: lines a witness
 * weaker than the List gave (Wikidata, where the List gives the site none,
 * #3078) arrive unread for a curator under any source, but for a line whose
 * item a place readers are already offered claims: that place is published,
 * and it joins the site as a part a reader sees (`joinPlacesClaimingOneItem`).
 * `extension`: the site's latest decision after its inscription, null where it
 * had none, absent where the run does not know (`startOfNewLine`).
 */
export interface LineArrival {
  heldWhateverTheGate?: boolean;
  extension?: Extension | null;
}

/** A line as the writer reads it: tidied, in the list's order, with how roughly it is placed. */
interface Line extends ComponentLine {
  ordinal: number;
  rough: ApproximateReason | null;
}

/** A record of the site's list line, as stored. */
interface StoredLine {
  id: number;
  part_id: number;
  external_id: string;
  reported_name: string | null;
  missing: boolean;
  own: boolean;
  /** The record holds no view of a line: none written yet, or cleared when the list stopped giving it. */
  viewless: boolean;
}

/** One line paired with its record. */
interface Pair {
  line: Line;
  record: StoredLine;
}

/** What the write did to the site's lines, named as the list names them (ADR-0026), and the places it moved. */
export interface LinesWritten {
  delta: ContentsDelta;
  /** The places whose coordinate the write gave or moved: the site's new parts and moved ones. */
  placesMoved: number[];
  /** The parts the write created, each a place the run counts as created (#2652). */
  partsCreated: number[];
}

const NOTHING: LinesWritten = {
  delta: { added: [], withdrawn: [], returned: [], changed: [] }, placesMoved: [], partsCreated: [],
};

/**
 * The list's lines as the writer reads them: each name as a person would type
 * it (`tidyLabel`, #835: the World Heritage Centre's component names carry runs
 * of spaces), a line the list repeats with its reference and coordinate read
 * once, numbered in the list's order, and how roughly each places its
 * component (`approximateReasons`, #1853: on a whole minute of arc, or a
 * coordinate the list gives two components), of the longitude the list gave.
 * The number is the line's record's
 * too (`listing_ordinal`) once the lines are written, which no gate holds, so
 * it tells two lines under one reference apart (`lineOfRecordSql`).
 */
export function readLines(offered: readonly ComponentLine[]): Line[] {
  const seen = new Set<string>();
  const lines: ComponentLine[] = [];
  for (const line of offered) {
    const key = `${line.ref.toLowerCase()}|${line.lon}|${line.lat}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push({ ...line, name: line.name === null ? null : tidyLabel(line.name) });
  }
  const rough = approximateReasons(lines.map(({ ref, lon, lat, oldMeridian }) => ({ ref, lon: oldMeridian?.publishedLon ?? lon, lat })));
  return lines.map((line, index) => ({ ...line, ordinal: index + 1, rough: rough[index] }));
}

/** The site's records of its list lines: its parts' in it and its own of itself. */
async function storedLines(client: PoolClient | typeof pool, siteId: number): Promise<StoredLine[]> {
  const { rows } = await client.query<StoredLine>(
    `SELECT rec.id, rec.experience_id AS part_id, rec.external_id, rec.reported_name,
            rec.missing_since IS NOT NULL AS missing, rec.experience_id = rec.whole_id AS own,
            (rec.listing_ordinal IS NULL AND rec.reported_name IS NULL AND rec.reported_location IS NULL
             AND rec.reported_location_rough IS NULL) AS viewless
       FROM ${MEMBERSHIPS} rec
      WHERE rec.source_id = ${COMPONENT_SOURCE_ID} AND rec.whole_id = $1
      ORDER BY rec.id`,
    [siteId],
  );
  return rows;
}

/**
 * Pair the lines with the records (the module note gives the order): every
 * candidate pair the database finds, by reference, by its bare form or by name
 * within the site, taken strongest first — a reference or its bare form under
 * the same name, then the name, then a reference or its bare form whose line
 * names another component — a listed record before a withdrawn
 * one, then the nearer; each line and each record in one pair at most. Then
 * the one line of a site of one line takes the one record left.
 */
async function pairLines(
  client: PoolClient | typeof pool, siteId: number, lines: readonly Line[], stored: readonly StoredLine[],
): Promise<Pair[]> {
  if (lines.length === 0 || stored.length === 0) return [];
  // A component's name is the list's line under another reference, the strongest
  // sign of it after its own reference under the same name: on a site of one
  // line too, whose line an extension may number last (Tsingy de Bemaraha,
  // the fourth of the Andrefana Dry Forests).
  const sameName = `(NOT names_nothing(l.name)
             AND name_match_key(COALESCE(rec.reported_name, part.name)) = name_match_key(l.name))`;
  const agree = `(names_nothing(l.name)
             OR name_match_key(COALESCE(rec.reported_name, part.name)) = name_match_key(l.name))`;
  const { rows } = await client.query<{ ordinal: number; record_id: number; rank: number; listed: boolean; metres: number }>(
    `WITH l AS (SELECT * FROM jsonb_to_recordset($2::jsonb) AS l(ordinal int, name text, ref text, lon float8, lat float8))
     SELECT l.ordinal, rec.id AS record_id,
            CASE WHEN lower(rec.external_id) = lower(l.ref) AND ${agree} THEN 0
                 WHEN whc_ref_bare(rec.external_id) = whc_ref_bare(l.ref) AND ${agree} THEN 1
                 WHEN ${sameName} THEN 2
                 WHEN lower(rec.external_id) = lower(l.ref) THEN 3 ELSE 4 END AS rank,
            rec.missing_since IS NULL AS listed,
            COALESCE(ST_Distance(COALESCE(rec.reported_location, part.pin)::geography,
                                 ST_SetSRID(ST_MakePoint(l.lon, l.lat), 4326)::geography), 1e9) AS metres
       FROM l
       JOIN ${MEMBERSHIPS} rec ON rec.source_id = ${COMPONENT_SOURCE_ID} AND rec.whole_id = $1
       JOIN experiences part ON part.id = rec.experience_id
      WHERE lower(rec.external_id) = lower(l.ref)
         OR whc_ref_bare(rec.external_id) = whc_ref_bare(l.ref)
         OR ${sameName}
      ORDER BY rank, listed DESC, metres, rec.id, l.ordinal`,
    [siteId, JSON.stringify(lines.map(({ ordinal, name, ref, lon, lat }) => ({ ordinal, name, ref, lon, lat })))],
  );
  const byOrdinal = new Map(lines.map(line => [line.ordinal, line]));
  const byId = new Map(stored.map(record => [record.id, record]));
  const pairs: Pair[] = [];
  const takenLines = new Set<number>();
  const takenRecords = new Set<number>();
  for (const row of rows) {
    if (takenLines.has(row.ordinal) || takenRecords.has(row.record_id)) continue;
    takenLines.add(row.ordinal);
    takenRecords.add(row.record_id);
    pairs.push({ line: byOrdinal.get(row.ordinal)!, record: byId.get(row.record_id)! });
  }
  const leftRecords = stored.filter(record => !takenRecords.has(record.id));
  if (lines.length === 1 && pairs.length === 0 && leftRecords.length === 1) {
    pairs.push({ line: lines[0], record: leftRecords[0] });
  }
  return pairs;
}

/**
 * How roughly the line `l` places its component, as the record `rec` is to
 * hold it (`reported_location_rough`): the list's precision (`l.rough`),
 * except for a line that stands for its whole site (`stands_for_whole_site`:
 * the list's one line, `standing` the count of its lines, or one under the
 * site's reference or name) of an area ten cells of its minute or more
 * (`outsizes_its_minute`, #1903), which stands for it well enough anywhere in
 * the minute: the Okavango Delta and Virunga, never the Longmen Grottoes
 * (331 ha, 10 km off). `site` is the site's row.
 */
function lineRoughSql(rec: string, l: string, site: string, standing: string): string {
  return `CASE WHEN ${l}.rough IS NULL THEN NULL
               WHEN outsizes_its_minute(${inscribedAreaSql(site)}, ${l}.lat)
                AND stands_for_whole_site(${l}.name, ${rec}.external_id, ${site}.name,
                                          (SELECT rough_wh.external_id FROM ${MEMBERSHIPS} rough_wh
                                            WHERE rough_wh.experience_id = ${site}.id
                                              AND rough_wh.source_id = ${WORLD_HERITAGE_SOURCE_ID} AND ${kindRecordSql('rough_wh')}
                                            ORDER BY rough_wh.id LIMIT 1),
                                          ${standing})
               THEN NULL
               ELSE ${l}.rough END`;
}

/**
 * What each paired record is to hold, as rows of the record, its old and new
 * view and what the gate is asked with (`changesOf`), and `differs`, whether
 * any of it is not what the record holds.
 * `$1` the site, `$2` the pairs, `$3` the run's source, `$4` the count of the
 * list's lines.
 */
const PAIRED_VIEWS = `WITH p AS (
       SELECT * FROM jsonb_to_recordset($2::jsonb)
                AS p(record_id int, ordinal int, name text, ref text, lon float8, lat float8, rough text,
                     meridian text, published_lon float8)
     ),
     seen AS (
       SELECT p.*, rec.experience_id AS part_id, rec.external_id, rec.reported_name, rec.reported_location,
              rec.reported_location_rough, rec.reported_meridian, rec.published_longitude,
              rec.listing_ordinal, rec.missing_since, rec.source_membership,
              part.curated_fields, ST_SetSRID(ST_MakePoint(p.lon, p.lat), 4326) AS at,
              ${lineRoughSql('rec', 'p', 'site', '$4::int')} AS rough_now,
              -- The gate: a source that holds its changes, a site a reader
              -- sees, and a part's line a reader sees.
              (rec.experience_id <> rec.whole_id AND ${membershipVisibleSql('rec')} AND rec.refused_at IS NULL
               AND (SELECT requires_curation FROM experience_sources WHERE id = $3)
               AND EXISTS (SELECT 1 FROM ${MEMBERSHIPS} site_m
                            WHERE ${siteMembershipSql('site_m', 'rec')} AND ${membershipVisibleSql('site_m')})) AS gated
         FROM p
         JOIN ${MEMBERSHIPS} rec ON rec.id = p.record_id
         JOIN experiences part ON part.id = rec.experience_id
         JOIN experiences site ON site.id = $1
     ),
     judged AS (
       SELECT seen.*,
              (seen.reported_name IS DISTINCT FROM seen.name AND seen.reported_name IS NOT NULL) AS renamed,
              CASE WHEN seen.reported_name IS NULL THEN NULL
                   WHEN COALESCE(length(seen.reported_name) > 0
                                 AND left(seen.name, length(seen.reported_name)) = seen.reported_name
                                 AND substr(seen.name, length(seen.reported_name) + 1) ~ '^(, | \\(| [-–] ).', false)
                     THEN 'qualifier'
                   WHEN ${sameTypographySql('seen.reported_name', 'seen.name')} THEN 'typography' END AS name_pass,
              (seen.reported_location IS NOT NULL
               AND ST_Distance(seen.reported_location::geography, seen.at::geography) >= ${LOCATION_UNCHANGED_METERS}) AS moved
         FROM seen
     )
     SELECT judged.record_id, judged.part_id, judged.ordinal, judged.ref, judged.name, judged.lon, judged.lat,
            judged.rough_now, judged.meridian, judged.published_lon,
            judged.curated_fields AS claims, judged.reported_name AS old_name,
            ST_X(judged.reported_location) AS old_lon, ST_Y(judged.reported_location) AS old_lat,
            judged.source_membership = 'former' AS relists, judged.missing_since IS NOT NULL AS returned,
            judged.gated, judged.name_pass,
            (judged.gated AND judged.moved
             AND ${shortMovePassesSql('judged.part_id', 'judged.reported_location', 'judged.at')}) AS short_move,
            judged.renamed, judged.moved,
            (judged.external_id IS DISTINCT FROM judged.ref
             OR judged.listing_ordinal IS DISTINCT FROM judged.ordinal
             OR judged.missing_since IS NOT NULL OR judged.source_membership <> 'present'
             OR judged.reported_name IS DISTINCT FROM judged.name
             OR judged.reported_location IS NULL OR NOT ST_Equals(judged.reported_location, judged.at)
             OR judged.reported_location_rough IS DISTINCT FROM judged.rough_now
             OR judged.reported_meridian IS DISTINCT FROM judged.meridian
             OR judged.published_longitude IS DISTINCT FROM judged.published_lon) AS differs
       FROM judged`;

/** A paired record's row of `PAIRED_VIEWS`. */
interface PairedView {
  record_id: number;
  part_id: number;
  ordinal: number;
  ref: string;
  name: string | null;
  lon: number;
  lat: number;
  rough_now: ApproximateReason | null;
  meridian: string | null;
  published_lon: number | null;
  claims: string[];
  old_name: string | null;
  old_lon: number | null;
  old_lat: number | null;
  relists: boolean;
  returned: boolean;
  name_pass: 'qualifier' | 'typography' | null;
  /** A reader sees the part's line under a source that holds its changes. */
  gated: boolean;
  /** The line moved so little that the gate lets it (ADR-0140). */
  short_move: boolean;
  renamed: boolean;
  moved: boolean;
  differs: boolean;
}

async function pairedViews(
  client: PoolClient | typeof pool, siteId: number, pairs: readonly Pair[], sourceId: number, standing: number,
): Promise<PairedView[]> {
  if (pairs.length === 0) return [];
  const { rows } = await client.query<PairedView>(PAIRED_VIEWS, [
    siteId,
    JSON.stringify(pairs.map(({ line, record }) => ({
      record_id: record.id, ordinal: line.ordinal, name: line.name, ref: line.ref, lon: line.lon, lat: line.lat,
      rough: line.rough, meridian: line.oldMeridian?.meridian, published_lon: line.oldMeridian?.publishedLon,
    }))),
    sourceId,
    standing,
  ]);
  return rows;
}

/** What the run is to do with the site's lines, decided before any write. */
interface Plan {
  lines: Line[];
  stored: StoredLine[];
  views: PairedView[];
  /** Lines no record holds. */
  fresh: Line[];
  /**
   * Records of lines the list gives no more and still lists. The site's
   * record of its own line is never marked missing, so it leaves once: while
   * it still holds the view the leaving clears.
   */
  leaving: StoredLine[];
  /** The site's record of its own line, where the site has become serial. */
  ownBecomesPart: StoredLine | null;
  serial: boolean;
}

async function planLines(
  client: PoolClient | typeof pool, siteId: number, lines: Line[], sourceId: number,
): Promise<Plan> {
  const stored = await storedLines(client, siteId);
  const pairs = await pairLines(client, siteId, lines, stored);
  const views = await pairedViews(client, siteId, pairs, sourceId, lines.length);
  const pairedOrdinals = new Set(pairs.map(pair => pair.line.ordinal));
  const pairedRecords = new Set(pairs.map(pair => pair.record.id));
  const serial = lines.length >= 2 || stored.some(record => !record.own);
  const own = stored.find(record => record.own) ?? null;
  return {
    lines,
    stored,
    views,
    fresh: lines.filter(line => !pairedOrdinals.has(line.ordinal)),
    leaving: stored.filter(record => !pairedRecords.has(record.id) && !record.missing
      && !(record.own && record.viewless)),
    ownBecomesPart: serial && own && pairedRecords.has(own.id) ? own : null,
    serial,
  };
}

function planWrites(plan: Plan): boolean {
  return plan.fresh.length > 0 || plan.leaving.length > 0 || plan.ownBecomesPart !== null
    || plan.views.some(view => view.differs);
}

/**
 * Write the site `siteId`'s list lines `offered`, as the source `sourceId`'s
 * run `syncLogId` read them: the module note says what. Most sites in most
 * runs are as their records say, and those cost two reads and no write.
 */
export async function writeComponentLines(
  siteId: number,
  offered: readonly ComponentLine[],
  run: { sourceId: number; syncLogId: number | null },
  arrival: LineArrival = {},
): Promise<LinesWritten> {
  const lines = readLines(offered);
  const glance = await planLines(pool, siteId, lines, run.sourceId);
  if (!planWrites(glance) && (await pool.query(partsBehindSql(), [siteId])).rowCount === 0) return NOTHING;

  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    // The pairing key first, shared: a drain's batch and this write never overlap (`PAIRING_LOCK`).
    await holdPairingShared(client);
    // The site, then its parts and the region keys their triggers take: the
    // order every writer of a whole follows (ADR-0206 decision 8).
    const site = await lockExperience(client, siteId);
    if (!site) {
      await client.query('ROLLBACK');
      return NOTHING;
    }
    await lockPartsAndRegionKeys(client, [site.lock]);
    const plan = await planLines(client, siteId, lines, run.sourceId);
    const written = await writePlan(client, site.lock, plan, run, arrival);
    await followTheirRecords(client, site.lock, null);
    await client.query('COMMIT');
    return written;
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

/**
 * What the run would change of a paired line, through the gate: a held name or
 * coordinate stays on the record until a curator answers, and a claim on the
 * part keeps the part's and lets the record take the list's.
 */
function changesOf(view: PairedView): FieldChange[] {
  if (!view.renamed && !view.moved) return [];
  return lineChanges(
    // A record that held no name or no position has no change of it to
    // report: its first is written, whatever else of the line moved.
    { name: view.old_name ?? view.name, lon: Number(view.old_lon ?? view.lon), lat: Number(view.old_lat ?? view.lat) },
    { name: view.name, lon: Number(view.lon), lat: Number(view.lat) },
    view.claims ?? [],
    view.gated,
    { name: view.name_pass ?? undefined, location: view.short_move ? 'short-move' : undefined },
  );
}

async function writePlan(
  client: PoolClient, site: LockedExperience, plan: Plan, run: { sourceId: number; syncLogId: number | null },
  arrival: LineArrival,
): Promise<LinesWritten> {
  const placesMoved = new Set<number>();
  const partsCreated: number[] = [];
  // A site that has become serial: its line's record goes to a part of its own.
  if (plan.ownBecomesPart) {
    const view = plan.views.find(one => one.record_id === plan.ownBecomesPart!.id)!;
    const part = await insertPart(client, site.id, view.name, view.lon, view.lat);
    await client.query(
      `UPDATE ${MEMBERSHIPS} SET experience_id = $2, updated_at = NOW() WHERE id = $1`,
      [view.record_id, part],
    );
    view.part_id = part;
    placesMoved.add(part);
    partsCreated.push(part);
  }

  // The paired records take the list's view, but for what the gate holds; what they take is accepted (ADR-0287).
  const gated = plan.views.map(view => ({ view, changes: changesOf(view) }));
  const rewrite = gated.filter(({ view }) => view.differs).map(({ view, changes }) =>
    ({ ...view, name_held: heldIn(changes, 'name'), location_held: heldIn(changes, 'location') }));
  if (rewrite.length > 0) {
    await client.query(
      `WITH v AS (
         SELECT * FROM jsonb_to_recordset($1::jsonb)
                  AS v(record_id int, ordinal int, name text, ref text, lon float8, lat float8, rough_now text,
                       meridian text, published_lon float8,
                       name_held boolean, location_held boolean)
       )
       UPDATE ${MEMBERSHIPS} rec
          SET external_id = v.ref, listing_ordinal = v.ordinal,
              reported_name = CASE WHEN v.name_held THEN rec.reported_name ELSE v.name END,
              reported_location = CASE WHEN v.location_held THEN rec.reported_location
                                       ELSE ST_SetSRID(ST_MakePoint(v.lon, v.lat), 4326) END,
              accepted_name = CASE WHEN v.name_held THEN rec.accepted_name ELSE v.name END,
              accepted_location = CASE WHEN v.location_held THEN rec.accepted_location
                                       ELSE ST_SetSRID(ST_MakePoint(v.lon, v.lat), 4326) END,
              reported_location_rough = CASE WHEN v.location_held THEN rec.reported_location_rough ELSE v.rough_now END,
              -- What the list gives, written while a move to its reading waits too: readers are told of it once the record stands there.
              reported_meridian = v.meridian, published_longitude = v.published_lon,
              missing_since = NULL,
              last_seen_sync_log_id = COALESCE($2::int, rec.last_seen_sync_log_id), last_seen_at = NOW(),
              updated_at = NOW()
         FROM v
        WHERE rec.id = v.record_id`,
      [JSON.stringify(rewrite), run.syncLogId],
    );
    // A record that held no position is given its first: its part stands anew too.
    for (const view of rewrite) {
      if ((view.moved && !view.location_held) || view.old_lon === null) placesMoved.add(view.part_id);
    }
  }
  await reopenDropped(client, site, plan.views.filter(view => view.relists).map(view => view.record_id));

  // The lines the list gives no more: their records keep their parts, with
  // no view and no position (the module note says why). What the part's item
  // gives it is not the list's, so it stays on the record: a part whose item a
  // curator chose has no run to write it again when the line returns.
  if (plan.leaving.length > 0) {
    await client.query(
      `UPDATE ${MEMBERSHIPS}
          SET missing_since = CASE WHEN experience_id = whole_id THEN missing_since ELSE NOW() END,
              listing_ordinal = NULL, reported_name = NULL, reported_location = NULL, reported_location_rough = NULL,
              reported_meridian = NULL, published_longitude = NULL,
              accepted_name = NULL, accepted_location = NULL,
              updated_at = NOW()
        WHERE id = ANY($1::int[])`,
      [plan.leaving.map(record => record.id)],
    );
  }

  // The new lines: a part each on a serial site, else the site's own line.
  const added = await insertLines(client, site.id, plan, run, arrival);
  await writeStarts(client, site, added.starts);
  for (const part of added.parts) placesMoved.add(part);
  partsCreated.push(...added.parts);
  if (added.parts.length > 0) await retirePassAfterNewContent(client, site.id);

  const named = (name: string | null, ref: string | null): ContentItem => ({ name, ref });
  // What the run rewrote of a line it kept, or the gate held, or a curator's
  // claim kept: a held field is a proposal the card finds through the site's
  // pointer (ADR-0037), set in this transaction with the hold.
  const changed = await proposeHeldParts(client, site.id, run, gated
    .filter(({ view, changes }) => !view.returned && changes.length > 0)
    .map(({ view, changes }) => ({ item: named(view.old_name, view.ref), fields: changes })));
  return {
    delta: {
      added: plan.fresh.map(line => named(line.name, line.ref)),
      withdrawn: plan.leaving.filter(record => !record.own).map(record => named(record.reported_name, record.external_id)),
      returned: plan.views.filter(view => view.returned).map(view => named(view.name, view.ref)),
      changed,
    },
    placesMoved: [...placesMoved],
    partsCreated,
  };
}

/** A new part of the site, a place standing at its line, named by its record once it has one. */
async function insertPart(client: PoolClient, siteId: number, name: string | null, lon: number, lat: number): Promise<number> {
  const { rows } = await client.query<{ id: number }>(
    `INSERT INTO experiences (name, location, created_at, updated_at)
     SELECT COALESCE(NULLIF($2::text, ''), site.name), ST_SetSRID(ST_MakePoint($3::float8, $4::float8), 4326), NOW(), NOW()
       FROM experiences site WHERE site.id = $1
     RETURNING id`,
    [siteId, name, lon, lat],
  );
  return rows[0].id;
}

/**
 * The lines no record holds: on a serial site a part each, whose record in
 * the site arrives unread where the site's source holds its arrivals for a
 * curator (ADR-0213), and wherever `arrival` holds them whatever the gate,
 * but for a line whose item is a place readers are offered (`LineArrival`);
 * on a site of one line its record of itself, which a reader reads through
 * the site. Answers the parts, and when each that came after its site joined.
 */
async function insertLines(
  client: PoolClient, siteId: number, plan: Plan, run: { sourceId: number; syncLogId: number | null },
  arrival: LineArrival,
): Promise<{ parts: number[]; starts: StartToWrite[] }> {
  if (plan.fresh.length === 0) return { parts: [], starts: [] };
  const parts: number[] = [];
  const starts: StartToWrite[] = [];
  const joined = startOfNewLine(arrival.extension, { held: plan.stored.length > 0, loses: plan.leaving.length > 0 });
  const arrivesHeld = plan.serial
    ? (await client.query<{ held: boolean }>(
      `SELECT ${contentArrivesHeldSql('$1::int', '$2::int', '$3::int')}
              OR EXISTS (SELECT 1 FROM ${MEMBERSHIPS} site_m
                          WHERE site_m.experience_id = $1 AND site_m.source_id = $2 AND site_m.curation_state = 'pending')
              AS held`,
      [siteId, run.sourceId, run.syncLogId],
    )).rows[0].held
    : false;
  const offeredItems = plan.serial && arrival.heldWhateverTheGate ? await itemsOffered(client, plan.fresh) : new Set<string>();
  for (const line of plan.fresh) {
    const held = arrivesHeld || (plan.serial && arrival.heldWhateverTheGate === true && !offeredItems.has(line.item ?? ''));
    const holder = plan.serial ? await insertPart(client, siteId, line.name, line.lon, line.lat) : siteId;
    if (plan.serial) parts.push(holder);
    const { rows: [record] } = await client.query<{ id: number }>(
      `INSERT INTO ${MEMBERSHIPS} AS rec
         (experience_id, whole_id, source_id, external_id, curation_state, reported_name, reported_location,
          accepted_name, accepted_location, reported_location_rough, listing_ordinal, first_seen_sync_log_id, last_seen_sync_log_id, last_seen_at,
          reported_meridian, published_longitude)
       SELECT $1, $2, ${COMPONENT_SOURCE_ID}, $3, $4, $5, ST_SetSRID(ST_MakePoint($6::float8, $7::float8), 4326),
              $5, ST_SetSRID(ST_MakePoint($6::float8, $7::float8), 4326), ${lineRoughSql('rec_new', 'l', 'site', '$10::int')}, $8, $9, $9, NOW(), $12, $13
         FROM (SELECT $3::text AS external_id) rec_new,
              (SELECT $5::text AS name, $7::float8 AS lat, $11::text AS rough) l,
              experiences site
        WHERE site.id = $2
       RETURNING id`,
      [holder, siteId, line.ref, held ? 'pending' : 'auto', line.name, line.lon, line.lat, line.ordinal,
        run.syncLogId, plan.lines.length, line.rough,
        line.oldMeridian?.meridian ?? null, line.oldMeridian?.publishedLon ?? null],
    );
    if (plan.serial && joined) starts.push({ recordId: record.id, start: joined });
  }
  return { parts, starts };
}

/**
 * The items of `lines` that a place readers are offered claims as its own
 * (`place_identifiers`, the registry `joinPlacesClaimingOneItem` joins on,
 * once the line's record claims the item too and neither identifies it
 * alone): the line's part folds into that place after the run, published as
 * it is. A serial object is never joined (`placeJoinsByItemSql`, the join's
 * own test), so a line whose item one holds arrives unread like any other.
 */
async function itemsOffered(client: PoolClient, lines: readonly Line[]): Promise<Set<string>> {
  const items = [...new Set(lines.map(line => line.item).filter((item): item is string => !!item))];
  if (items.length === 0) return new Set();
  const { rows } = await client.query<{ item: string }>(
    `SELECT DISTINCT pi.value AS item
       FROM place_identifiers pi
       JOIN experiences e ON e.id = pi.experience_id
      WHERE pi.scheme = 'wikidata' AND pi.claims_identity
        AND pi.value = ANY($1::text[]) AND ${placeOfferedSql('e')} AND ${placeJoinsByItemSql('e')}`,
    [items],
  );
  return new Set(rows.map(row => row.item));
}

/** A component and the Wikidata item it resolved to: `ordinal` set where the list gives its reference to several lines. */
export interface ComponentItem {
  ref: string;
  ordinal?: number;
  item: string;
}

/**
 * The record `rec` holds the line `line` names, a row with a `ref` and an
 * `ordinal` (null where the reference is one line's alone): under its
 * reference, case folded, and at its position in the list where the list
 * gives the reference to several lines.
 */
export function lineOfRecordSql(rec: string, line: string): string {
  return `lower(${rec}.external_id) = lower(${line}.ref) AND ${rec}.listing_ordinal IS NOT DISTINCT FROM COALESCE(${line}.ordinal, ${rec}.listing_ordinal)`;
}

/**
 * Write each component's Wikidata item on the site's record of its line
 * (#1269, ADR-0156 decision 2, ADR-0200): a part's record in the site, or the
 * site's record of its own line, under the reference the item states as its
 * World Heritage Site ID (`lineOfRecordSql`). A reference that resolved to no item is
 * never passed (`resolvedComponents`): the run does not know the item, and the
 * record keeps the one it holds. A curator's item, which the component-items
 * card's confirmation writes and its take-back clears (#1317), is never
 * overridden, and neither is a refusal: an item refused for a component or taken
 * back from it (`componentItemRefusal.ts`) is not written, read here under the
 * lock. Answers how many records changed.
 */
export async function writeLineItems(siteId: number, items: readonly ComponentItem[]): Promise<number> {
  if (items.length === 0) return 0;
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const site = await lockExperience(client, siteId);
    if (!site) {
      await client.query('ROLLBACK');
      return 0;
    }
    const written = await client.query(
      `UPDATE ${MEMBERSHIPS} rec
          SET wikidata_items = ARRAY[r.item], updated_at = NOW()
         FROM unnest($2::text[], $3::text[], $4::int[]) AS r(ref, item, ordinal)
        WHERE rec.source_id = ${COMPONENT_SOURCE_ID} AND rec.whole_id = $1
          AND ${lineOfRecordSql('rec', 'r')}
          AND NOT ${claimedSql('rec', 'wikidata_items')}
          AND rec.wikidata_items IS DISTINCT FROM ARRAY[r.item]
          AND NOT ${itemRefusedSql('rec.experience_id', 'r.item')}`,
      [siteId, items.map(one => one.ref), items.map(one => one.item), items.map(one => one.ordinal ?? null)],
    );
    await client.query('COMMIT');
    return written.rowCount ?? 0;
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

/**
 * Take the Wikidata item off the part records `recordIds` of the locked site:
 * the item its World Heritage number gave each, once the number is not
 * believed (`componentItemRelease.ts`). A curator's item is never taken off.
 * Answers the records written.
 */
export async function clearLineItems(client: PoolClient, site: LockedExperience, recordIds: readonly number[]): Promise<number[]> {
  if (recordIds.length === 0) return [];
  const { rows } = await client.query<{ id: number }>(
    `UPDATE ${MEMBERSHIPS} rec
        SET wikidata_items = NULL, updated_at = NOW()
      WHERE rec.id = ANY($2::int[]) AND rec.whole_id = $1 AND ${partRecordSql('rec')}
        AND NOT ${claimedSql('rec', 'wikidata_items')}
      RETURNING rec.id`,
    [site.id, recordIds],
  );
  return rows.map(row => row.id);
}
