/**
 * What the coverage report reads: the loaded expectation tables, and for each
 * expectation what the catalogue holds under its identifiers and at its spot
 * (ADR-0081).
 *
 * "Offered to a reader" is never spelled here. A place is offered when a kind's
 * count would count it (`countedMembershipSql`), a work when it is passed and a
 * museum a reader may go to shows it (`venuesShowingSql`): the same fragments
 * the lists and the counts compose, so the report cannot call found what a
 * visitor does not see. That is why this lives in the controller layer, as the
 * Catalogue Checks rules do.
 */

import type { PoolClient } from 'pg';
import { pool } from '../../../db/index.js';
import type { AdmissionWhy } from '@tyr/shared/admission';
import {
  MEMBERSHIPS, admissionWhySql, membershipAdmittedSql, membershipCrowdedSql, membershipVisibleSql, kindRecordSql, siteLineRecordSql,
} from '../../../db/membership.js';
import { publishedContentSql } from '../../../db/readerPredicates.js';
import { TODAY, placeStandsSql } from '../../../db/readDays.js';
import type {
  CoverageCalibrationEntriesRow, CoverageCalibrationSourcesRow, CoverageExpectationKindsRow, CoverageExpectationsRow, CoverageJudgementsRow,
  CoverageKindsRow,
  CoverageRegionsRow, ExperiencesRow,
} from '../../../db/schema.generated.js';
import { countedMembershipSql } from '../../experience/experienceCounts.js';
import { arrivalWaitingSql } from '../../experience/waitingCounts.js';
import { venuesShowingSql } from '../../experience/siteFinds.js';
import { placePinsSql } from '../../../db/placePins.js';
import { neutralPovSql } from '../../../db/placeRegionNames.js';
import { PLACE_KIND_SOURCES } from '../../../services/sync/passes.js';
import { readClassReach, type ClassReach } from '../../../services/catalogueCoverage/classReach.js';
import { whyLine } from '../../../services/sync/whyLine.js';

export type KindRow = Pick<CoverageKindsRow, 'slug' | 'name' | 'form' | 'status' | 'experience_kind_id' | 'issue_number' | 'in_venue'> & {
  /** The sitelinks a place needs to enter this kind's world tier, where its source states one. */
  enter_sitelinks: number | null;
  /** For a kind of work, the finds' line a source row states: a find under it links to no venue. */
  find_enter_sitelinks: number | null;
  /**
   * The editions bar of the kind's last live, closed run that read its pool
   * (`experience_sync_bars`), where the kind admits by the world bars and such a run exists; null otherwise. A
   * later run that read no pool writes no bars and keeps its places as they stand, so the bar
   * last read is the one they stand by (ADR-0175 decision 6).
   */
  world_editions: number | null;
  /** Whether a source of the place pass fills the kind, so its places enter by the world bars (ADR-0175) rather than by a line its source row states. */
  by_world_bars: boolean;
  /** How many places of a kind and type a crowded city shows (ADR-0172), from the kind's `experience_kinds` row; null where it shows all. */
  crowding_limit: number | null;
  /** The radius `crowding_limit` is counted within, in kilometres; set with it or not at all. */
  crowding_radius_km: number | null;
  /** The kind's types a crowded city never hides (ADR-0179): every entry filed under one is demanded. */
  crowding_exempt_types: string[];
};

export type RegionRow = Pick<CoverageRegionsRow, 'slug' | 'name' | 'country'> & { surveyed: string };

export type ExpectationRow = Pick<
  CoverageExpectationsRow, 'region_slug' | 'slug' | 'name' | 'type' | 'source_count' | 'sitelinks'
> & {
  kinds: string[];
  /** The type each filing carries in its kind (#2246), by kind slug: null where the kind has no types or the item none. */
  kind_types: Record<string, CoverageExpectationKindsRow['type']>;
  /** The survey file's own coordinate of the entry; null where it records none. */
  lat: number | null;
  lon: number | null;
};

/** One catalogue row an expectation's identifiers match. `kind_id` is null for a work. */
export interface MatchRow {
  region_slug: string;
  slug: string;
  catalogue_name: ExperiencesRow['name'];
  kind_id: number | null;
  offered: boolean;
  /** Admitted, and crowded out of what a reader is shown: ten better-known places of its kind and type stand near it (ADR-0172), or a curator keeps it in the shadow (ADR-0180). Never set for a work. */
  shadowed: boolean;
}

/** One offered catalogue pin within reach of an expectation the catalogue was not matched to by id. */
export interface NearbyRow {
  region_slug: string;
  slug: string;
  place: ExperiencesRow['name'];
  /** The part's name where the pin is a part's of the place, empty where it is the place's own. */
  point: ExperiencesRow['name'];
  metres: number;
}

/** One line of the judgement ledger as loaded; `judged` as a date string. */
export type JudgementRow = Pick<CoverageJudgementsRow, 'region_slug' | 'entry_slug' | 'kind_slug' | 'row_wikidata_id' | 'cause' | 'issue_number' | 'note'> & { judged: string };

/** One offered place within a surveyed region's reach that no entry of the region names (#1601). */
export interface UnnamedRow {
  region_slug: string;
  experience_id: number;
  name: ExperiencesRow['name'];
  /** The Wikidata id the place is known by, its own before a membership's; null for a place only a source's id names. */
  wikidata_id: string | null;
  /** The kinds that offer it, by `experience_kinds` id. */
  kind_ids: number[];
  /** The place's own sitelinks as its source recorded them; null where the source records none (a museum, an inscribed property). */
  sitelinks: number | null;
  /** Whether it stands only in other countries than the region's (#2406). */
  abroad: boolean;
  /** Kilometres from the region's centre to its nearest offered point, rounded. */
  km: number;
}

/**
 * One top of a kind's calibration list (#1864) with where it stands to the kind: offered
 * by it, held in the catalogue and not offered, refused by the kind with the reason its
 * membership's code or its latest real run gives, or absent, nothing holding it and no run
 * naming it.
 */
export type CalibrationRow = Pick<CoverageCalibrationEntriesRow, 'kind_slug' | 'slug' | 'name' | 'wikidata_id' | 'sitelinks'> & {
  sources: string[];
  /** A kind of place offers a place known by the item; for a kind of work, a venue a reader may go to shows a treasure the item names. */
  offered: boolean;
  /** The kind admits a place known by the item, which a reader does not see yet: it waits for a curator. Never set for a work. */
  admitted: boolean;
  /** The kind admits a place known by the item and crowds it out of a crowded city (ADR-0172). Never set for a work. */
  crowded: boolean;
  /**
   * Not offered, and the catalogue holds the item all the same: the name of one place known by it that the kind
   * does not offer, or for a work the name of the treasure no such venue shows; else null.
   */
  held_as: string | null;
  /**
   * Offered, by a place that holds the item rather than by the item itself (#2151): the name of
   * that place, the J. Paul Getty Museum for the Getty Center; null where the item is offered as itself.
   */
  offered_as: string | null;
  /**
   * Why the kind refuses the item: its membership's own code and figures, which a run rewrites
   * on each pass and logs only when they change (#2688); for an item the kind holds no
   * coded refusal of, what the latest real, closed run of one of its sources said when it
   * refused it; null where neither does.
   */
  refused_for: string | null;
};

/** A calibration row as the statement answers it: the membership's reason, still to be worded. */
type CalibrationStatementRow = CalibrationRow & { refused_why: AdmissionWhy | null };

export type CalibrationSourceRow = Pick<CoverageCalibrationSourcesRow, 'slug' | 'name' | 'url' | 'note'> & { read: string };

export interface CoverageFacts {
  kinds: KindRow[];
  regions: RegionRow[];
  expectations: ExpectationRow[];
  matches: MatchRow[];
  nearby: NearbyRow[];
  judgements: JudgementRow[];
  unnamed: UnnamedRow[];
  calibration: CalibrationRow[];
  calibrationSources: CalibrationSourceRow[];
  /** Which kinds' classes reach each top's item (#2146), read off the local Wikidata subset; null where none is built. */
  classReach: ClassReach | null;
}

const KINDS_SQL = `
  SELECT ck.slug, ck.name, ck.form, ck.status, ck.experience_kind_id, ck.issue_number, ck.in_venue,
         (SELECT MIN((s.api_config->>'enterSitelinks')::int)
            FROM experience_sources s
           WHERE s.kind_id = ck.experience_kind_id AND s.is_active) AS enter_sitelinks,
         (SELECT MIN((s.api_config->>'findEnterSitelinks')::int)
            FROM experience_sources s
           WHERE ck.form = 'work' AND s.is_active) AS find_enter_sitelinks,
         (SELECT b.value::int
            FROM experience_sync_bars b
            JOIN experience_sync_logs l ON l.id = b.sync_log_id
            JOIN experience_sources s ON s.id = l.source_id
           WHERE s.kind_id = ck.experience_kind_id AND s.is_active
             AND l.mode = 'live' AND l.status IN ('success', 'partial')
             AND b.tier = 'world' AND b.signal = 'editions'
           ORDER BY l.id DESC LIMIT 1) AS world_editions,
         EXISTS (SELECT 1 FROM experience_sources s
                  WHERE s.kind_id = ck.experience_kind_id AND s.is_active AND s.id = ANY($1::int[])) AS by_world_bars,
         (SELECT k.crowding_limit FROM experience_kinds k WHERE k.id = ck.experience_kind_id) AS crowding_limit,
         (SELECT k.crowding_radius_km FROM experience_kinds k WHERE k.id = ck.experience_kind_id) AS crowding_radius_km,
         COALESCE((SELECT k.crowding_exempt_types FROM experience_kinds k WHERE k.id = ck.experience_kind_id), '{}') AS crowding_exempt_types
    FROM coverage_kinds ck
   ORDER BY ck.slug`;

const REGIONS_SQL = `
  SELECT cr.slug, cr.name, cr.country, to_char(cr.surveyed, 'YYYY-MM-DD') AS surveyed
    FROM coverage_regions cr
   WHERE ($1::text[] IS NULL OR cr.slug = ANY($1))
   ORDER BY cr.name`;

const EXPECTATIONS_SQL = `
  SELECT x.region_slug, x.slug, x.name, x.type, x.source_count, x.sitelinks,
         ST_Y(x.location) AS lat, ST_X(x.location) AS lon,
         ARRAY(SELECT xk.kind_slug
                 FROM coverage_expectation_kinds xk
                WHERE xk.region_slug = x.region_slug AND xk.expectation_slug = x.slug
                ORDER BY xk.kind_slug) AS kinds,
         COALESCE((SELECT jsonb_object_agg(xk.kind_slug, xk.type)
                     FROM coverage_expectation_kinds xk
                    WHERE xk.region_slug = x.region_slug AND xk.expectation_slug = x.slug), '{}'::jsonb) AS kind_types
    FROM coverage_expectations x
   WHERE ($1::text[] IS NULL OR x.region_slug = ANY($1))
   ORDER BY x.region_slug, x.source_count DESC, x.sitelinks DESC NULLS LAST, x.name`;

/**
 * Every identifier a place is known by: each membership's (a run finds a place
 * by the id on its membership, ADR-0084), and the Wikidata items a membership
 * resolves a site to. A UNESCO-first place Archaeology knows by its Wikidata
 * item is found by either id. `own` marks the id of the place's first
 * membership, the source that brought it.
 */
const KNOWN_AS_SQL = `
    SELECT experience_id, id, own FROM (
      SELECT DISTINCT ON (m.experience_id) m.experience_id, m.external_id AS id, true AS own
        FROM ${MEMBERSHIPS} m WHERE ${kindRecordSql('m')}
       ORDER BY m.experience_id, m.id) first_membership
    UNION
    SELECT m.experience_id, m.external_id, false FROM ${MEMBERSHIPS} m WHERE ${kindRecordSql('m')}
    UNION
    SELECT m.experience_id, item, false FROM ${MEMBERSHIPS} m CROSS JOIN LATERAL unnest(m.wikidata_items) AS item
     WHERE ${kindRecordSql('m')}`;

/**
 * By identifier and never by name. An entry's identifiers are its Wikidata id,
 * the ids named as the same place, and UNESCO's id of an inscribed property;
 * each is looked up among the places, by every id a place is known by, and
 * among the works, whatever the entry's type, since a statue a guide calls a
 * work is a place in the catalogue. A UNESCO id is digits and a Wikidata id
 * starts with Q, so one column of identifiers answers for both without
 * mistaking them.
 *
 * A place a kind admits and crowds out of a crowded city (ADR-0172) is not
 * offered, since no list, map or count holds it, and is told apart as shadowed:
 * the kind holds it and the display decides that no reader is shown it.
 */
const MATCHES_SQL = `
  WITH ids AS (
    SELECT x.region_slug, x.slug, x.wikidata_id AS id
      FROM coverage_expectations x
     WHERE x.wikidata_id IS NOT NULL AND ($1::text[] IS NULL OR x.region_slug = ANY($1))
    UNION
    SELECT x.region_slug, x.slug, same.id
      FROM coverage_expectations x
      CROSS JOIN LATERAL unnest(x.same_as) AS same(id)
     WHERE ($1::text[] IS NULL OR x.region_slug = ANY($1))
    UNION
    SELECT x.region_slug, x.slug, x.unesco_id
      FROM coverage_expectations x
     WHERE x.unesco_id IS NOT NULL AND ($1::text[] IS NULL OR x.region_slug = ANY($1))
  ), known_as AS (${KNOWN_AS_SQL}
  )
  SELECT DISTINCT ids.region_slug, ids.slug, e.name AS catalogue_name, m.kind_id,
         (${countedMembershipSql('m', TODAY)}) AS offered,
         (${membershipAdmittedSql('m')} AND ${membershipVisibleSql('m')} AND ${kindRecordSql('m')} AND ${placeStandsSql('e', TODAY)} AND ${membershipCrowdedSql('m')}) AS shadowed
    FROM ids
    JOIN known_as k ON k.id = ids.id
    JOIN experiences e ON e.id = k.experience_id
    -- A site's record of its own list line (ADR-0200) is neither a kind nor a work.
    JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id AND NOT ${siteLineRecordSql('m')}
  UNION ALL
  SELECT ids.region_slug, ids.slug, t.name AS catalogue_name, NULL::int AS kind_id,
         (${publishedContentSql('t')} AND EXISTS (SELECT 1 ${venuesShowingSql('t')})) AS offered,
         false AS shadowed
    FROM ids
    JOIN treasures t ON t.external_id = ids.id`;

/**
 * What stands where an expectation is: every pin an offered place shows
 * within the given metres, its own or a part's (ADR-0232 decision 3). The
 * degree test is the index's prefilter and the geography test is the measure.
 */
const NEARBY_SQL = `
  SELECT x.region_slug, x.slug, e.name AS place, CASE WHEN pl.id <> e.id THEN pl.name ELSE '' END AS point,
         round(ST_Distance(pl.pin::geography, x.location::geography))::int AS metres
    FROM coverage_expectations x
    JOIN experiences pl
      ON ST_DWithin(pl.pin, x.location, 0.01)
     AND ST_DWithin(pl.pin::geography, x.location::geography, $2)
    -- Under every place that shows the pin, a part's site included (ADR-0100).
    JOIN ${placePinsSql()} pp ON pp.pin_id = pl.id
    JOIN experiences e ON e.id = pp.place_id
   -- An expectation with no location joins no pin: ST_DWithin is strict.
   WHERE ($1::text[] IS NULL OR x.region_slug = ANY($1))
     AND EXISTS (SELECT 1 FROM ${MEMBERSHIPS} m WHERE m.experience_id = e.id AND ${countedMembershipSql('m', TODAY)})
   ORDER BY x.region_slug, x.slug, metres, e.name`;

/** The ledger as loaded (ADR-0116): every judgement of the regions asked for, entries and rows alike. */
const JUDGEMENTS_SQL = `
  SELECT j.region_slug, j.entry_slug, j.kind_slug, j.row_wikidata_id, j.cause, j.issue_number,
         to_char(j.judged, 'YYYY-MM-DD') AS judged, j.note
    FROM coverage_judgements j
   WHERE ($1::text[] IS NULL OR j.region_slug = ANY($1))
   ORDER BY j.region_slug, j.entry_slug NULLS LAST, j.kind_slug, j.row_wikidata_id`;

/**
 * The other direction (#1601): what a region offers that no guide names. Every
 * offered place with an offered, published point within the region's reach,
 * none of whose identifiers (`KNOWN_AS_SQL`) matches an identifier an entry of
 * the region names: the same identifiers and the same `named` set as
 * `MATCHES_SQL`, so a place the lists find is never also a place the lists do
 * not name. The place's own sitelinks are what its source recorded on it; a
 * museum and an inscribed property carry none.
 *
 * The identifiers are read once for the places reached and joined, not asked
 * per row: the `known_as` set is the whole catalogue's, and a correlated
 * subquery over it ran for seconds where the joins run in tens of milliseconds.
 *
 * A place that stands only in other countries than the region's is marked `abroad` (#2406):
 * the circle takes it in, and the region's guides may not name it, since a border lies
 * between. Seoul's 60 km take in Kaesong, in North Korea across the closed border. Its
 * countries are those of the leaves it is placed in, under the neutral point of view
 * (`place_countries()`, `neutralPovSql`, ADR-0232 decision 5), never a country a source names
 * (ADR-0252): a place placed in leaves of both countries, or in no leaf with a country, is not
 * abroad.
 */
const UNNAMED_SQL = `
  WITH named AS (
    SELECT x.region_slug, x.wikidata_id AS id
      FROM coverage_expectations x
     WHERE x.wikidata_id IS NOT NULL AND ($1::text[] IS NULL OR x.region_slug = ANY($1))
    UNION
    SELECT x.region_slug, same.id
      FROM coverage_expectations x
      CROSS JOIN LATERAL unnest(x.same_as) AS same(id)
     WHERE ($1::text[] IS NULL OR x.region_slug = ANY($1))
    UNION
    SELECT x.region_slug, x.unesco_id
      FROM coverage_expectations x
     WHERE x.unesco_id IS NOT NULL AND ($1::text[] IS NULL OR x.region_slug = ANY($1))
  ), reach AS (
    -- The reach in degrees, for the index's prefilter: a degree of longitude is 111 km at the
    -- equator and shrinks with the cosine of the latitude, so the circle in degree space is
    -- drawn at the reach over that cosine, with a tenth over for the ellipsoid. A reach that
    -- comes within six degrees of a pole is drawn over the whole world instead: there a
    -- circle in degrees misses a point a kilometre away across the meridians, and no reach
    -- in degree space is wider than 360. The geography test is the measure.
    SELECT r.slug, r.centre, r.radius_km, r.country_code,
           CASE WHEN abs(ST_Y(r.centre)) + r.radius_km / 111.0 >= 84 THEN 360
                ELSE r.radius_km / 111.0 / cos(radians(ST_Y(r.centre))) * 1.1 END AS degrees,
           -- The centre's twin across the antimeridian, so a reach over it is tested on both sides.
           ST_Translate(r.centre, CASE WHEN ST_X(r.centre) >= 0 THEN -360 ELSE 360 END, 0) AS twin
      FROM coverage_regions r
     WHERE ($1::text[] IS NULL OR r.slug = ANY($1))
  ), reached AS (
    SELECT rc.slug AS region_slug, rc.country_code AS region_country, e.id AS experience_id, e.name, e.metadata,
           round(MIN(ST_Distance(pl.pin::geography, rc.centre::geography)) / 1000)::int AS km
      FROM reach rc
      JOIN experiences pl
        ON (ST_DWithin(pl.pin, rc.centre, rc.degrees) OR ST_DWithin(pl.pin, rc.twin, rc.degrees))
       AND ST_DWithin(pl.pin::geography, rc.centre::geography, rc.radius_km * 1000)
      -- Under every place that shows the pin, a part's site included (ADR-0100).
      JOIN ${placePinsSql()} pp ON pp.pin_id = pl.id
      JOIN experiences e ON e.id = pp.place_id
     WHERE EXISTS (SELECT 1 FROM ${MEMBERSHIPS} m WHERE m.experience_id = e.id AND ${countedMembershipSql('m', TODAY)})
     GROUP BY rc.slug, rc.country_code, e.id
  ), known_as AS (
    SELECT k.* FROM (${KNOWN_AS_SQL}
    ) k
     WHERE k.experience_id IN (SELECT experience_id FROM reached)
  ), named_places AS (
    SELECT DISTINCT k.experience_id, n.region_slug
      FROM known_as k
      JOIN named n ON n.id = k.id
  ), items AS (
    SELECT k.experience_id, (array_agg(k.id ORDER BY k.own DESC, k.id))[1] AS wikidata_id
      FROM known_as k
     WHERE k.id ~ '^Q[1-9][0-9]*$'
     GROUP BY k.experience_id
  ), offering AS (
    SELECT m.experience_id, array_agg(DISTINCT m.kind_id ORDER BY m.kind_id) AS kind_ids
      FROM ${MEMBERSHIPS} m
      JOIN experiences e ON e.id = m.experience_id
     WHERE m.experience_id IN (SELECT experience_id FROM reached)
       AND ${countedMembershipSql('m', TODAY)}
     GROUP BY m.experience_id
  ), place_codes AS (
    SELECT pc.experience_id, reg.key AS code
      FROM place_countries(ARRAY(SELECT DISTINCT experience_id FROM reached), ${neutralPovSql}) pc
      JOIN countries reg ON reg.id = pc.country_id
  ), abroad AS (
    SELECT rd.region_slug, rd.experience_id
      FROM reached rd
     WHERE EXISTS (SELECT 1 FROM place_codes pc WHERE pc.experience_id = rd.experience_id)
       AND NOT EXISTS (SELECT 1 FROM place_codes pc WHERE pc.experience_id = rd.experience_id AND pc.code = rd.region_country)
  )
  SELECT rd.region_slug, rd.experience_id, rd.name, rd.km,
         i.wikidata_id, o.kind_ids,
         EXISTS (SELECT 1 FROM abroad a WHERE a.region_slug = rd.region_slug AND a.experience_id = rd.experience_id) AS abroad,
         (rd.metadata->>'sitelinksCount')::int AS sitelinks
    FROM reached rd
    LEFT JOIN named_places np ON np.experience_id = rd.experience_id AND np.region_slug = rd.region_slug
    LEFT JOIN items i ON i.experience_id = rd.experience_id
    JOIN offering o ON o.experience_id = rd.experience_id
   WHERE np.experience_id IS NULL
   ORDER BY rd.region_slug, sitelinks NULLS LAST, rd.name`;

/**
 * The places that hold a calibration entry's item (#2151): what Wikidata says
 * the entry is part of (`P361`) or stands in (`P276`), or what says it has the
 * entry as a part (`P527`). A museum is often two items, the place a guide names
 * and the institution its works name in their collection, and Art Museums admits
 * the institution: the J. Paul Getty Museum has the Getty Center as a part, and
 * the Getty Center is offered through it. Only that way round. A place that is a
 * part of the entry offers a part, not the entry: Songo Mnara is a part of Kilwa
 * Kisiwani's listing and another island. Read off the copy of Wikidata
 * (`wikidata_claims`); without one, no entry is held another way.
 */
const ENTRY_WHOLES_SQL = `
    SELECT wc.subject AS entry_item, wc.value_item AS whole
      FROM wikidata_claims wc
     WHERE wc.property IN ('P361', 'P276') AND wc.rank >= 0 AND wc.value_item IS NOT NULL
       AND wc.subject IN (SELECT wikidata_id FROM coverage_calibration_entries)
    UNION
    SELECT wc.value_item, wc.subject
      FROM wikidata_claims wc
     WHERE wc.property = 'P527' AND wc.rank >= 0
       AND wc.value_item IN (SELECT wikidata_id FROM coverage_calibration_entries)`;

/** The same, empty, for a deployment with no copy of Wikidata. */
const NO_WHOLES_SQL = `SELECT NULL::text AS entry_item, NULL::text AS whole WHERE false`;

/**
 * Where each top of a calibration list stands to its kind (#1864): offered when a place known
 * by the item (`KNOWN_AS_SQL`, the identifiers the survey lists match by) has a counted
 * membership in the kind, or when the kind offers a place that holds the item
 * (`ENTRY_WHOLES_SQL`), which is then named (`offered_as`) unless the item's own place is
 * offered; admitted when its arrival waits in the review queue
 * (`arrivalWaitingSql`, the queue's own fragment: admitted, unread, not marked missing — the
 * line let it through and a curator will see it; a place a curator passed that no longer
 * stands, or an arrival the next run marked missing, waits for nobody and stays held); held when
 * such a place exists and the kind neither offers nor admits it, named by the
 * place's own id before a membership's; refused when the kind's membership of the item is
 * refused with a code (`refused_memberships`, worded by `calibrationRow`), or else when the
 * latest real, closed run of one of the kind's active sources filtered the item, with the
 * reason the run recorded (`experience_sync_changes`): a refusal that stands writes no
 * changeset row (#2688); absent otherwise. A kind of
 * place is joined by its `experience_kind_id`. A kind of work has no catalogue kind (#1988): a work
 * is offered where a treasure the item names is shown by a venue a reader may go to
 * (`venuesShowingSql`, the survey matches' own fragment), and held where such a treasure exists
 * and no such venue shows it.
 *
 * The identifiers are joined once and aggregated per entry, as `MATCHES_SQL` joins them: a
 * subquery per entry over the whole `known_as` union ran it once per top, with no index, and
 * the report is read on every Catalogue Checks collect.
 */
const calibrationSql = (wholes: string) => `
  WITH known_as AS (${KNOWN_AS_SQL}
  ), entry_items AS (
    -- An entry's own item, and each place that holds it (ENTRY_WHOLES_SQL).
    SELECT c.kind_slug, c.slug, c.wikidata_id AS item, true AS own FROM coverage_calibration_entries c
    UNION
    SELECT c.kind_slug, c.slug, w.whole, false
      FROM coverage_calibration_entries c JOIN (${wholes}) w ON w.entry_item = c.wikidata_id
     WHERE w.whole <> c.wikidata_id
  ), latest_run AS (
    SELECT DISTINCT ON (s.kind_id) s.kind_id, l.id AS log_id
      FROM experience_sync_logs l
      JOIN experience_sources s ON s.id = l.source_id
     WHERE l.mode = 'live' AND l.status IN ('success', 'partial') AND s.is_active
     ORDER BY s.kind_id, l.id DESC
  ), holding AS (
    -- Admitted, crowded and held are said of the entry's own item; offered also of a
    -- place that holds it, which is then named (offered_as).
    SELECT c.kind_slug, c.slug,
           bool_or(COALESCE(counted.offered, false)) AS offered,
           bool_or(ei.own AND COALESCE(counted.admitted, false)) AS admitted,
           bool_or(ei.own AND COALESCE(counted.crowded, false)) AS crowded,
           (array_agg(e.name ORDER BY k.own DESC, e.id) FILTER (WHERE ei.own))[1] AS held_as,
           CASE WHEN NOT bool_or(ei.own AND COALESCE(counted.offered, false))
                THEN (array_agg(e.name ORDER BY e.id) FILTER (WHERE NOT ei.own AND COALESCE(counted.offered, false)))[1]
           END AS offered_as
      FROM coverage_calibration_entries c
      JOIN coverage_kinds ck ON ck.slug = c.kind_slug AND ck.form = 'place'
      JOIN entry_items ei ON (ei.kind_slug, ei.slug) = (c.kind_slug, c.slug)
      JOIN known_as k ON k.id = ei.item
      JOIN experiences e ON e.id = k.experience_id
      LEFT JOIN LATERAL (
        SELECT bool_or(${countedMembershipSql('m', TODAY)}) AS offered,
               bool_or(${arrivalWaitingSql('e', 'm')}) AS admitted,
               bool_or(${membershipAdmittedSql('m')} AND ${membershipCrowdedSql('m')}) AS crowded
          FROM ${MEMBERSHIPS} m
         WHERE m.experience_id = e.id AND m.kind_id = ck.experience_kind_id
      ) counted ON true
     GROUP BY c.kind_slug, c.slug
  ), works AS (
    SELECT c.kind_slug, c.slug,
           bool_or(${publishedContentSql('t')} AND EXISTS (SELECT 1 ${venuesShowingSql('t')})) AS offered,
           (array_agg(t.name ORDER BY t.id))[1] AS held_as
      FROM coverage_calibration_entries c
      JOIN coverage_kinds ck ON ck.slug = c.kind_slug AND ck.form = 'work'
      JOIN treasures t ON t.external_id = c.wikidata_id
     GROUP BY c.kind_slug, c.slug
  ), refused_memberships AS (
    -- A refusal that stands is rewritten on the membership and written to no changeset (#2688).
    SELECT ck.slug AS kind_slug, m.external_id, (array_agg(${admissionWhySql('m', 'admission')} ORDER BY m.source_id))[1] AS why
      FROM coverage_kinds ck
      JOIN ${MEMBERSHIPS} m ON m.kind_id = ck.experience_kind_id
     WHERE ${kindRecordSql('m')} AND NOT ${membershipAdmittedSql('m')} AND m.admission_code IS NOT NULL
     GROUP BY ck.slug, m.external_id
  ), refusals AS (
    SELECT ck.slug AS kind_slug, ch.external_id, (array_agg(ch.error ORDER BY ch.id DESC))[1] AS error
      FROM latest_run lr
      JOIN coverage_kinds ck ON ck.experience_kind_id = lr.kind_id
      JOIN experience_sync_changes ch ON ch.sync_log_id = lr.log_id AND ch.change_type = 'filtered'
     GROUP BY ck.slug, ch.external_id
  )
  SELECT c.kind_slug, c.slug, c.name, c.wikidata_id, c.sitelinks,
         ARRAY(SELECT cs.source_slug FROM coverage_calibration_entry_sources cs
                WHERE cs.kind_slug = c.kind_slug AND cs.entry_slug = c.slug ORDER BY cs.source_slug) AS sources,
         COALESCE(h.offered, w.offered, false) AS offered,
         COALESCE(h.admitted, false) AS admitted,
         COALESCE(h.crowded, false) AS crowded,
         COALESCE(h.held_as, w.held_as) AS held_as,
         h.offered_as,
         rm.why AS refused_why,
         r.error AS refused_for
    FROM coverage_calibration_entries c
    LEFT JOIN holding h ON (h.kind_slug, h.slug) = (c.kind_slug, c.slug)
    LEFT JOIN works w ON (w.kind_slug, w.slug) = (c.kind_slug, c.slug)
    LEFT JOIN refused_memberships rm ON rm.kind_slug = c.kind_slug AND rm.external_id = c.wikidata_id
    LEFT JOIN refusals r ON r.kind_slug = c.kind_slug AND r.external_id = c.wikidata_id
   ORDER BY c.kind_slug, c.slug`;

const CALIBRATION_SQL = calibrationSql(ENTRY_WHOLES_SQL);
const CALIBRATION_WITHOUT_CLAIMS_SQL = calibrationSql(NO_WHOLES_SQL);

const CALIBRATION_SOURCES_SQL = `
  SELECT s.slug, s.name, s.url, to_char(s.read, 'YYYY-MM-DD') AS read, s.note
    FROM coverage_calibration_sources s
   ORDER BY s.slug`;

/** How near a catalogue point must be to count as standing at an expectation's spot. */
export const SAME_SPOT_METRES = 250;

/** A calibration row with the membership's reason worded as the run's changeset words it (`whyLine`). */
export function calibrationRow({ refused_why, ...row }: CalibrationStatementRow): CalibrationRow {
  return refused_why ? { ...row, refused_for: whyLine(refused_why) } : row;
}

/** What the report's facts are read through: the pool, or one client in a snapshot of its own. */
export type CoverageDb = Pick<PoolClient, 'query'>;

/**
 * Read everything the report is built from, for every region or for `regionSlugs`. The class reach is
 * read off the copy of Wikidata through its own door, whatever `db` is.
 */
export async function readCoverageFacts(regionSlugs?: string[], db: CoverageDb = pool): Promise<CoverageFacts> {
  const only = regionSlugs ?? null;
  // The places that hold an entry are read off the copy of Wikidata, where there is one.
  const claims = await db.query<{ present: boolean }>(`SELECT to_regclass('workbench.wikidata_claims') IS NOT NULL AS present`);
  const calibrationStatement = claims.rows[0]?.present ? CALIBRATION_SQL : CALIBRATION_WITHOUT_CLAIMS_SQL;
  const [kinds, regions, expectations, matches, nearby, judgements, unnamed, calibration, calibrationSources] = await Promise.all([
    db.query<KindRow>(KINDS_SQL, [PLACE_KIND_SOURCES]),
    db.query<RegionRow>(REGIONS_SQL, [only]),
    db.query<ExpectationRow>(EXPECTATIONS_SQL, [only]),
    db.query<MatchRow>(MATCHES_SQL, [only]),
    db.query<NearbyRow>(NEARBY_SQL, [only, SAME_SPOT_METRES]),
    db.query<JudgementRow>(JUDGEMENTS_SQL, [only]),
    db.query<UnnamedRow>(UNNAMED_SQL, [only]),
    // A kind's list is the whole world's, so a region never narrows it.
    db.query<CalibrationStatementRow>(calibrationStatement),
    db.query<CalibrationSourceRow>(CALIBRATION_SOURCES_SQL),
  ]);
  // A top's class reach is read once the tops are known, off the subset's copy of the kinds' trees.
  const classReach = await readClassReach(calibration.rows.map(row => row.wikidata_id));
  return {
    kinds: kinds.rows,
    regions: regions.rows,
    expectations: expectations.rows,
    matches: matches.rows,
    nearby: nearby.rows,
    judgements: judgements.rows,
    unnamed: unnamed.rows,
    calibration: calibration.rows.map(calibrationRow),
    calibrationSources: calibrationSources.rows,
    classReach,
  };
}

/** The statements, for the spec that holds them to the fragments they compose. */
export const coverageSql = { KINDS_SQL, REGIONS_SQL, EXPECTATIONS_SQL, MATCHES_SQL, NEARBY_SQL, JUDGEMENTS_SQL, UNNAMED_SQL, CALIBRATION_SQL };
