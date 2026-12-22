/**
 * The series check (#2126, ADR-0218 decisions 3 and 9): which places of the
 * Wikidata place kinds may be a group of places rather than one place, asked
 * of a curator on the review queue. Outside the World Heritage list no rule
 * makes a place a whole: the check only asks, and the answer decides
 * (`controllers/experience/seriesAnswers.ts`).
 *
 * It reads the local Wikidata subset (ADR-0105) for the places with no part,
 * not folded, whose shape no curator pinned, holding no class item, and whose
 * item no whole holds (a shared item is a question of its own, ADR-0218
 * decision 14). Four signals, each calibrated on the development catalogue,
 * the first that holds naming the question:
 *
 * - **far parts:** two or more of the item's parts (P527 out, P361 in) with
 *   coordinates of their own, over 3 km apart. The Catacombs of Rome: 43
 *   parts, 20.1 km apart. Under 3 km it is a site's own buildings: Ostia,
 *   Pompeii, Charles Bridge;
 * - **a group class:** a group of buildings, of works, a sculpture series or a
 *   series of works stated directly (P31). Through the class closure those
 *   classes catch every monastery and shopping street; directly, the Airlift
 *   Memorial, a sculpture series of three memorials;
 * - **part claims:** a catalogue place among its parts over 1 km from its
 *   pin: Angkor, the Theban Necropolis. Catalogue places nearer are a site's
 *   own buildings, however many: Pompeii's five, the Acropolis's eight;
 * - **read as a group:** Jev reads the place, as it stands, as a group of
 *   separate places known under one name, at the bar a visit question is
 *   raised at (`readAsGroupSql`, #3308): Senegambian stone circles, whose
 *   item names no part with a coordinate. Such a place is never offered a
 *   refusal for being a group: this question is what it is asked instead. The
 *   check reads the place kinds alone (`PLACE_KIND_SOURCES`), so a place only
 *   Art Museums offers, read as a group, is asked nothing.
 *
 * The item's own coordinates ask nothing (#3165): several far apart are what
 * the run chooses the place's coordinate among (ADR-0204), and what nothing
 * decides between is the catalogue check `item-coordinates-disagree`'s
 * question, a pin to correct. They are other readings of one place, a line's
 * two ends (ADR-0218 decision 3: the Gleinalm Tunnel's portals), or where it
 * stood before a move, ended (P582) or outranked: the Temple of Taffeh in
 * Nubia before Leiden. Nothing in them tells a group of places from those,
 * and a curator who knows one is a group says so on its card (ADR-0250
 * decision 1). They are still read for the card to show: at the best rank, as
 * the run reads them, and none ended.
 *
 * The question row keeps what the check read, which the card shows, since a
 * curator's route reads no workbench table (ADR-0124); it offers as members
 * catalogue matches for linking and the other items for explicit review. Where the World Heritage
 * list answers the question, no curator is asked: the after-step answers it
 * once the check has written it (`controllers/experience/seriesListAnswers.ts`,
 * ADR-0260), keying each part's record by the statement read here
 * (`groupStatements`).
 */

import type { PoolClient } from 'pg';
import { inTransaction } from '../../db/index.js';
import { MEMBERSHIPS, kindRecordSql, membershipAdmittedSql } from '../../db/membership.js';
import { writeSeriesQuestions, type SeriesQuestion } from '../../db/seriesQuestionWriter.js';
import { PLACE_KIND_SOURCES } from './passes.js';
import { statementKeySql } from './statementPairs.js';
import { BEST, STANDING } from './subset/entities.js';
import { onEarthSql } from './subset/kit.js';
import { readAsGroupSql } from './visit/visitQuestions.js';

/** Parts spread over this many metres make a group: Ostia's and Pompeii's spread under it. */
export const FAR_PARTS_M = 3000;
/** A catalogue place naming it as its whole this far from its pin is a claim on its own. */
export const FAR_CLAIM_M = 1000;

/**
 * The group classes a place states directly (P31): group of structures or
 * buildings, group of works, sculpture series, series of creative works.
 */
export const GROUP_CLASSES = ['Q18247357', 'Q17489659', 'Q19479037', 'Q7725310'] as const;

/** The English label of the item `item` (an expression), as the subset holds it. */
function labelSql(item: string): string {
  return `(SELECT l.label FROM wikidata_labels l WHERE l.id = ${item} AND l.language = 'en')`;
}

/** A coordinate statement `c` as a point on the planet. */
function claimPointSql(c: string): string {
  return `ST_SetSRID(ST_MakePoint((${c}.value->>'longitude')::float8, (${c}.value->>'latitude')::float8), 4326)`;
}

/**
 * The longest distance between two points `pt` of each group `id` of the
 * relation `points`, in metres, measured on the ground for every pair: a
 * longest line picked in degrees picks the wrong pair across the antimeridian
 * and near a pole. The largest item has under a thousand parts.
 */
function spreadSql(points: string): string {
  return `SELECT a.id, max(ST_Distance(a.pt::geography, b.pt::geography)) AS spread_m
      FROM ${points} a JOIN ${points} b ON b.id = a.id GROUP BY a.id`;
}

/**
 * The places the check may ask (above), `ids` an int[] expression or NULL for
 * every place: the place, its pin, and the item of its admitted record in a
 * Wikidata place kind.
 */
function placesSql(ids: string): string {
  return `SELECT e.id, e.pin, i.item FROM experiences e
      CROSS JOIN LATERAL (SELECT ${seriesItemSql('e')} AS item) i
     WHERE i.item IS NOT NULL
       AND e.merged_into_id IS NULL AND e.shape_pinned_at IS NULL AND e.class_item IS NULL
       AND NOT EXISTS (SELECT 1 FROM experience_parts x WHERE x.whole_id = e.id)
       AND NOT EXISTS (SELECT 1 FROM place_identifiers pi JOIN experience_parts x ON x.whole_id = pi.experience_id
                        WHERE pi.scheme = 'wikidata' AND pi.value = i.item AND pi.experience_id <> e.id)
       AND (${ids} IS NULL OR e.id = ANY(${ids}))`;
}

/**
 * The item the place `e` is asked about by: the id of its admitted record in a
 * Wikidata place kind, the first kind's where it has two; null where it has none.
 */
export function seriesItemSql(e: string): string {
  return `(SELECT r.external_id FROM ${MEMBERSHIPS} r
            WHERE r.experience_id = ${e}.id AND ${kindRecordSql('r')} AND ${membershipAdmittedSql('r')}
              AND r.source_id = ANY('{${PLACE_KIND_SOURCES.join(',')}}'::int[]) AND r.external_id ~ '^Q[0-9]+$'
            ORDER BY r.source_id LIMIT 1)`;
}

/**
 * The CTEs of the signals, ending in `series_signals`, one row per place read:
 * every part its item names, with its review evidence; how far apart
 * those with a coordinate lie and how far the nearest is from its pin; how far
 * apart its own coordinates lie, at its best rank as the run reads them
 * (`itemPointsOf`) and none ended (P582), and whether one states its part; the group
 * class it states; how many of the catalogue places among its parts lie over
 * 1 km from its pin, and those places, which are what a group of places is
 * offered as its parts, never every part its item names.
 */
function seriesSignalsCte(ids: string): string {
  return `series_places AS MATERIALIZED (${placesSql(ids)}),
  series_parts AS MATERIALIZED (
    SELECT p.id, c.value_item AS part FROM series_places p
      JOIN wikidata_claims c ON c.subject = p.item AND c.property = 'P527' AND c.rank >= 0 AND c.value_item IS NOT NULL
    UNION
    SELECT p.id, c.subject FROM series_places p
      JOIN wikidata_claims c ON c.property = 'P361' AND c.value_item = p.item AND c.rank >= 0),
  series_part_located AS MATERIALIZED (
    SELECT pa.id, pa.part, k.pt FROM series_parts pa
      CROSS JOIN LATERAL (SELECT ${claimPointSql('c')} AS pt FROM wikidata_claims c
                           WHERE c.subject = pa.part AND c.property = 'P625' AND c.rank >= 0 AND c.value ? 'latitude'
                             AND ${onEarthSql('c')}
                           ORDER BY c.rank DESC, c.statement_id LIMIT 1) k),
  series_part_spread AS (${spreadSql('series_part_located')}),
  series_part_points AS (
    SELECT l.id, count(*) AS located, min(ST_Distance(l.pt::geography, p.pin::geography)) AS nearest_m, sp.spread_m
      FROM series_part_located l JOIN series_places p ON p.id = l.id JOIN series_part_spread sp ON sp.id = l.id
     GROUP BY l.id, sp.spread_m),
  series_own_located AS MATERIALIZED (
    SELECT p.id, ${claimPointSql('c')} AS pt, coalesce(c.qualifiers ? 'P518', false) AS for_a_part
      FROM series_places p
      JOIN wikidata_claims c ON c.subject = p.item AND c.property = 'P625' AND c.rank >= 0 AND c.value ? 'latitude'
       AND ${onEarthSql('c')} AND ${BEST('c')} AND ${STANDING('c')}),
  series_own_spread AS (${spreadSql('series_own_located')}),
  series_own_points AS (
    SELECT l.id, count(*) AS n, bool_or(l.for_a_part) AS for_a_part, sp.spread_m
      FROM series_own_located l JOIN series_own_spread sp ON sp.id = l.id
     GROUP BY l.id, sp.spread_m),
  series_members AS MATERIALIZED (
    SELECT DISTINCT ON (pa.id, pi.experience_id) pa.id, pi.experience_id AS member, pa.part AS item
      FROM series_parts pa
      JOIN place_identifiers pi ON pi.scheme = 'wikidata' AND pi.value = pa.part AND pi.claims_identity AND pi.experience_id <> pa.id
      JOIN experiences o ON o.id = pi.experience_id AND o.merged_into_id IS NULL
     ORDER BY pa.id, pi.experience_id, pa.part),
  series_claims AS (
    SELECT mb.id, count(*) FILTER (WHERE ST_Distance(o.pin::geography, p.pin::geography) > ${FAR_CLAIM_M}) AS far
      FROM series_members mb JOIN series_places p ON p.id = mb.id JOIN experiences o ON o.id = mb.member
     GROUP BY mb.id),
  series_signals AS (
    SELECT p.id,
           (SELECT count(*) FROM series_parts pa WHERE pa.id = p.id)::int AS parts,
           (SELECT jsonb_agg(jsonb_build_object(
                     'item', pa.part, 'label', ${labelSql('pa.part')},
                     'latitude', ST_Y(loc.pt), 'longitude', ST_X(loc.pt),
                     'parent', p.item,
                     'redirected', EXISTS (SELECT 1 FROM workbench.wikidata_redirects d WHERE d.source = pa.part),
                     'aliases', ARRAY(SELECT d.source FROM workbench.wikidata_redirects d WHERE d.target = pa.part)
                   ) ORDER BY pa.part)
              FROM series_parts pa LEFT JOIN series_part_located loc USING (id, part)
             WHERE pa.id = p.id) AS named_parts,
           CASE WHEN pp.located >= 2 THEN pp.spread_m END AS parts_spread_m, pp.nearest_m AS nearest_part_m,
           CASE WHEN op.n >= 2 THEN op.spread_m END AS own_spread_m, coalesce(op.for_a_part, false) AS own_for_a_part,
           gc.item AS group_class, ${labelSql('gc.item')} AS group_class_label,
           coalesce(cl.far, 0)::int AS far_claims,
           ARRAY(SELECT mb.member FROM series_members mb WHERE mb.id = p.id ORDER BY mb.member) AS offered_ids,
           (SELECT ${readAsGroupSql('ge')} FROM experiences ge WHERE ge.id = p.id) AS read_as_group
      FROM series_places p
      LEFT JOIN series_part_points pp ON pp.id = p.id
      LEFT JOIN series_own_points op ON op.id = p.id
      LEFT JOIN series_claims cl ON cl.id = p.id
      LEFT JOIN LATERAL (SELECT c.value_item AS item FROM wikidata_claims c
                          WHERE c.subject = p.item AND c.property = 'P31' AND c.rank >= 0
                            AND c.value_item = ANY('{${GROUP_CLASSES.join(',')}}'::text[])
                          ORDER BY c.value_item LIMIT 1) gc ON true)`;
}

/** One place's signals as `series_signals` reads them. */
export interface SeriesSignals {
  id: number;
  parts: number;
  named_parts: SeriesQuestion['namedParts'];
  parts_spread_m: number | null;
  nearest_part_m: number | null;
  own_spread_m: number | null;
  own_for_a_part: boolean;
  group_class: string | null;
  group_class_label: string | null;
  far_claims: number;
  offered_ids: number[];
  read_as_group: boolean;
}

/** The first signal that asks the place, in the table's order, or null where none does. */
function foundByOf(row: SeriesSignals): SeriesQuestion['foundBy'] | null {
  if (row.parts_spread_m !== null && Number(row.parts_spread_m) > FAR_PARTS_M) return 'far_parts';
  if (row.group_class !== null) return 'ensemble_class';
  if (row.far_claims >= 1) return 'part_claims';
  if (row.read_as_group) return 'read_as_group';
  return null;
}

/** The question the place's signals ask, with what the check read, or null where none asks it. */
export function questionOf(row: SeriesSignals): SeriesQuestion | null {
  const foundBy = foundByOf(row);
  if (foundBy === null) return null;
  const metres = (value: number | null) => (value === null ? null : Math.round(Number(value)));
  return {
    experienceId: row.id, foundBy, parts: row.parts, namedParts: row.named_parts,
    partsSpreadM: metres(row.parts_spread_m), nearestPartM: metres(row.nearest_part_m),
    ownSpreadM: row.own_for_a_part ? null : metres(row.own_spread_m),
    groupClass: row.group_class, groupClassLabel: row.group_class_label, offeredIds: row.offered_ids,
  };
}

/**
 * Ask the places `ids` (every place where null), and take back the open
 * questions of those it no longer asks. Answers how many places it asked anew
 * and how many open questions it took back.
 */
export async function askSeriesQuestions(ids: readonly number[] | null): Promise<{ asked: number; withdrawn: number }> {
  return inTransaction(async (client) => {
    const read = await client.query<SeriesSignals>(
      `WITH ${seriesSignalsCte('$1::int[]')} SELECT * FROM series_signals`, [ids],
    );
    const asked = read.rows.flatMap(row => questionOf(row) ?? []);
    return writeSeriesQuestions(client, asked, ids);
  });
}

/**
 * The statement naming each place of `partIds` a part of the place
 * `placeId`, as the check read it: P527 on the place's item, or P361 on the
 * part's toward it. What the record of a part the World Heritage list's answer
 * makes is keyed by (ADR-0260). One that can key a record before one that
 * cannot, then P361 before P527, as the near-places pass records it
 * (ADR-0150), then the best rank. A place no statement of the subset names a
 * part any more is left out.
 */
export async function groupStatements(
  client: Pick<PoolClient, 'query'>, placeId: number, partIds: readonly number[],
): Promise<Map<number, string>> {
  const read = await client.query<{ part_id: number; statement_id: string }>(
    `WITH place AS (SELECT ${seriesItemSql('e')} AS item FROM experiences e WHERE e.id = $1)
     SELECT m.id AS part_id, st.statement_id
       FROM place CROSS JOIN unnest($2::int[]) AS m(id)
       CROSS JOIN LATERAL (
         SELECT x.statement_id FROM (
           SELECT ${statementKeySql('c')} AS statement_id, c.property, c.rank
             FROM place_identifiers pi
             JOIN wikidata_claims c ON c.subject = place.item AND c.property = 'P527' AND c.value_item = pi.value
            WHERE pi.experience_id = m.id AND pi.scheme = 'wikidata' AND pi.claims_identity AND c.rank >= 0
           UNION ALL
           SELECT ${statementKeySql('c')}, c.property, c.rank
             FROM place_identifiers pi
             JOIN wikidata_claims c ON c.subject = pi.value AND c.property = 'P361' AND c.value_item = place.item
            WHERE pi.experience_id = m.id AND pi.scheme = 'wikidata' AND pi.claims_identity AND c.rank >= 0) x
         ORDER BY source_id_fits_scheme('wikidata-statement', x.statement_id) DESC, x.property = 'P361' DESC,
                  x.rank DESC, x.statement_id
         LIMIT 1) st`,
    [placeId, partIds],
  );
  return new Map(read.rows.map(row => [row.part_id, row.statement_id]));
}

/** What the step did: the places it asked anew, the open questions it took back, the groups the list answered. */
export interface SeriesStep {
  asked: number;
  withdrawn: number;
  answered: number;
}

/** The step's clause on the run's card. */
export function seriesSentence({ asked, withdrawn, answered }: SeriesStep): string {
  const places = (n: number) => `${n.toLocaleString('en')} ${n === 1 ? 'place' : 'places'}`;
  const groups = (n: number) => `${places(n)} ${n === 1 ? 'is a group' : 'are groups'} of places`;
  const said = asked === 0 ? 'no new place to ask whether it is a group of places' : `asked whether ${groups(asked)}`;
  const clauses = [
    withdrawn === 0 ? null : `took back ${withdrawn.toLocaleString('en')} no longer asked`,
    answered === 0 ? null : `answered that ${groups(answered)} from the World Heritage list`,
  ].filter((clause): clause is string => clause !== null);
  if (clauses.length === 0) return said;
  return clauses.length === 1 ? `${said}, and ${clauses[0]}` : `${said}, ${clauses[0]}, and ${clauses[1]}`;
}
