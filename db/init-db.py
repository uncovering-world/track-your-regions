#!/usr/bin/env python3
"""
Load GADM's units into the base layer (`administrative_divisions`).

The units are the ones GADM publishes, by one contract (`gadm_units.py`,
docs/tech/gadm-mapping.md): a unit per key at its level, never merged or parsed
by name. The load writes the edition it read (`division_providers`), its units
and the report of every decision (`division_load_report`) in one transaction, so
a load that stops leaves nothing behind, and the same file is loaded once.

Requires the schema of db/init/ to be loaded first (npm run db:create).
`precalculate-geometries.py` then draws the units above the leaves.

Usage:
    python init-db.py -s /path/to/gadm_410.gpkg
"""

import argparse
import hashlib
import os
import re
import sqlite3
import sys
import time
from collections import Counter
from datetime import timedelta
from typing import NamedTuple

import psycopg2
from psycopg2 import sql
from psycopg2.extras import execute_values

from gadm_countries import leaf_readings
from gadm_sample import continents, ogr_filter, resolve_continent, sql_filter
from gadm_units import COLUMNS, ContractError, read_units

try:
    from osgeo import ogr

    ogr.UseExceptions()
except ImportError:
    ogr = None


class DatabaseConnectionManager:
    """Manages PostgreSQL and SQLite connections."""

    def __init__(self, gadm_file=None):
        self.db_name, self.db_user, self.db_password, self.db_host = get_db_credentials()
        self.gadm_file = gadm_file
        self.conn_pg = None
        self.cur_pg = None
        self.conn_sqlite = None
        self.cur_sqlite = None

    def __enter__(self):
        print(f"Connecting to PostgreSQL database {self.db_name}@{self.db_host}...", end=" ")
        try:
            self.conn_pg = psycopg2.connect(
                dbname=self.db_name,
                user=self.db_user,
                password=self.db_password,
                host=self.db_host,
                port=5432,
            )
            self.cur_pg = self.conn_pg.cursor()
        except psycopg2.OperationalError as e:
            print(f"\nError: Could not connect to database: {e}")
            sys.exit(1)
        print("done.")

        if self.gadm_file:
            print(f"Opening {self.gadm_file} as SQLite database...", end=" ")
            try:
                self.conn_sqlite = sqlite3.connect(self.gadm_file)
                self.cur_sqlite = self.conn_sqlite.cursor()
            except sqlite3.OperationalError as e:
                print(f"\nError: Could not open GADM file: {e}")
                sys.exit(1)
            print("done.")

        return self.conn_pg, self.cur_pg, self.cur_sqlite

    def __exit__(self, exc_type, exc_val, exc_tb):
        try:
            if self.conn_pg:
                if exc_type is None:
                    self.conn_pg.commit()
                else:
                    self.conn_pg.rollback()
        finally:
            if self.cur_pg:
                self.cur_pg.close()
            if self.conn_pg:
                self.conn_pg.close()
            if self.cur_sqlite:
                self.cur_sqlite.close()
            if self.conn_sqlite:
                self.conn_sqlite.close()


class ProgressTracker:
    """Tracks and displays progress for long-running operations."""

    def __init__(self, total_items, item_name="items"):
        self.start_time = time.perf_counter()
        self.total_items = total_items
        self.item_name = item_name
        self.current = 0
        self.print_interval = max(1, total_items // 100)

    def update(self, count=1):
        self.current += count
        if self.current % self.print_interval == 0 or self.current == self.total_items:
            self._print_progress()

    def _print_progress(self):
        elapsed = time.perf_counter() - self.start_time
        pct = self.current / self.total_items if self.total_items > 0 else 1
        eta = (elapsed / pct - elapsed) if pct > 0 else 0
        print(
            f"\r  {pct * 100:5.1f}% ({self.current}/{self.total_items} {self.item_name}) "
            f"- Elapsed: {timedelta(seconds=int(elapsed))} "
            f"- ETA: {timedelta(seconds=int(eta))}",
            end="",
            flush=True,
        )

    def finish(self):
        elapsed = time.perf_counter() - self.start_time
        print(f"\n  Completed {self.total_items} {self.item_name} in {timedelta(seconds=int(elapsed))}")


def get_db_credentials():
    """Load database credentials from environment."""
    env_files = [".env", "../.env", "../../.env"]
    try:
        from dotenv import load_dotenv
    except ImportError:
        # The loader image passes its settings as environment variables and
        # ships no python-dotenv (#1782): a .env is read only where it is installed.
        env_files = []
    for env_file in env_files:
        if os.path.exists(env_file):
            print(f"Loading environment from {env_file}")
            load_dotenv(env_file, override=True)
            break

    db_name = os.getenv("DB_NAME")
    db_user = os.getenv("DB_USER")
    db_password = os.getenv("DB_PASSWORD")
    db_host = os.getenv("DB_HOST", "localhost")

    if not all([db_name, db_user, db_password]):
        print("Error: DB_NAME, DB_USER, and DB_PASSWORD must be set in .env")
        sys.exit(1)

    return db_name, db_user, db_password, db_host


class Edition(NamedTuple):
    """The edition of GADM a file is, as `division_providers` states it."""

    pin: str
    label: str


#: GADM's own name, licence and address, as its edition's row states them.
PROVIDER = "GADM"
LICENCE = "GADM licence: free for academic and other non-commercial use, no redistribution"
LICENCE_URL = "https://gadm.org/license.html"

#: What GADM calls the release whose layer has this name.
LABELS = {"gadm_410": "4.1"}


def sha256_of(path):
    """The pin of a file: what tells one edition from another, whatever the file is called."""
    with open(path, "rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


class GADMProcessor:
    """Reads a GADM GeoPackage and writes its units into PostgreSQL."""

    # A GeoPackage layer name is chosen by whoever produced the file, and it is
    # interpolated into SQL as an identifier. Accept only plain identifiers.
    TABLE_NAME_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")

    # The triggers a bulk load computes the results of in one pass instead
    # (`_batch_compute_derived_columns`), five PostGIS operations a row.
    BULK_TRIGGERS = ("trigger_simplify_geom", "trg_admin_div_geom_3857", "trigger_division_focus_data")

    def __init__(self, pg_cursor, sqlite_cursor, gadm_file, continent=None):
        self.pg_cursor = pg_cursor
        self.sqlite_cursor = sqlite_cursor
        self.gadm_file = gadm_file
        self.table_name = self._get_gadm_table_name()
        # A sample load reads one continent's rows (#610); None reads them all.
        self.continent = self._resolve_continent(continent)
        self.record_count = self._count_records()

    def _get_gadm_table_name(self):
        """Find the main data table in the GeoPackage."""
        self.sqlite_cursor.execute("""
            SELECT name FROM sqlite_master
            WHERE type='table'
              AND name NOT LIKE 'sqlite_%'
              AND name NOT LIKE 'rtree_%'
              AND name NOT LIKE 'idx_%'
              AND name NOT LIKE 'gidx_%'
              AND name NOT LIKE 'gpkg_%'
        """)
        layers = [row[0] for row in self.sqlite_cursor.fetchall()]
        if not layers:
            print("Error: No data tables found in GeoPackage")
            sys.exit(1)
        table_name = layers[0]
        # The layer name reaches SQL as an identifier, and identifiers cannot be
        # bound as parameters. Everything downstream that interpolates
        # self.table_name relies on this check, so a GeoPackage carrying a
        # crafted layer name is rejected here rather than quoted there.
        if not self.TABLE_NAME_RE.match(table_name):
            print(f"Error: GeoPackage layer name is not a plain identifier: {table_name!r}")
            sys.exit(1)
        return table_name

    def _resolve_continent(self, requested):
        """The continent a sample load asks for, as the file spells it, or None."""
        if requested is None:
            return None
        try:
            return resolve_continent(requested, continents(self.sqlite_cursor, self.table_name))
        except ValueError as error:
            print(f"Error: {error}")
            sys.exit(1)

    def _count_records(self):
        """Count the records this load reads: the file's, or one continent's."""
        where, params = sql_filter(self.continent)
        # nosemgrep: python.lang.security.audit.formatted-sql-query.formatted-sql-query,python.sqlalchemy.security.sqlalchemy-execute-raw-query.sqlalchemy-execute-raw-query -- sqlite3, not SQLAlchemy; table_name is an identifier (unbindable) validated against TABLE_NAME_RE in _get_gadm_table_name, and where is a constant clause whose value is bound
        self.sqlite_cursor.execute(f'SELECT COUNT(*) FROM "{self.table_name}"{where}', params)  # noqa: S608  # nosec B608 -- see the nosemgrep line above
        return self.sqlite_cursor.fetchone()[0]

    def load(self):
        """Load the file's edition: its row, its units, its report and what a map draws of the leaves.

        One transaction, the caller's: the edition is in the database whole or
        not at all. Returns False, and writes nothing, where it is there already.
        """
        print(f"\nReading {self.gadm_file}...")
        edition = Edition(sha256_of(self.gadm_file), LABELS.get(self.table_name, self.table_name))
        provider_id = self._insert_edition(edition)
        if provider_id is None:
            print(f"  {PROVIDER} {edition.label} is loaded already (pin {edition.pin[:12]}): nothing to do.")
            return False
        print(f"  {PROVIDER} {edition.label}, pin {edition.pin[:12]}, edition {provider_id}")

        units, report = self._read_units()
        self._write_report(provider_id, report)
        self._say_whether_a_sample()
        self._set_bulk_triggers("DISABLE")
        ids = self._insert_parents(provider_id, units)
        self._insert_leaves(provider_id, units, ids)
        self._clean(provider_id)
        self._batch_compute_derived_columns()
        self._set_bulk_triggers("ENABLE")
        return True

    def _insert_edition(self, edition):
        """The edition's row, or None where the database holds it: the same file is the same edition."""
        self.pg_cursor.execute(
            """
            INSERT INTO division_providers (name, pin, read_on, label, licence, url)
            VALUES (%s, %s, current_date, %s, %s, %s)
            ON CONFLICT (name, pin) DO NOTHING
            RETURNING id
        """,
            (PROVIDER, edition.pin, edition.label, LICENCE, LICENCE_URL),
        )
        row = self.pg_cursor.fetchone()
        return row[0] if row else None

    def _read_units(self):
        """The units the file's rows publish, and every decision the contract took."""
        cols = ", ".join(COLUMNS)
        where, params = sql_filter(self.continent)
        # nosemgrep: python.lang.security.audit.formatted-sql-query.formatted-sql-query,python.sqlalchemy.security.sqlalchemy-execute-raw-query.sqlalchemy-execute-raw-query -- sqlite3, not SQLAlchemy; cols is the COLUMNS module constant, table_name is validated against TABLE_NAME_RE in _get_gadm_table_name, and where is a constant clause whose value is bound
        self.sqlite_cursor.execute(f'SELECT {cols} FROM "{self.table_name}"{where}', params)  # noqa: S608  # nosec B608 -- see the nosemgrep line above
        units, report = read_units(dict(zip(COLUMNS, row, strict=True)) for row in self.sqlite_cursor)
        leaves = sum(1 for unit in units if unit.uids)
        print(f"  {len(units):,} units, {leaves:,} of them leaves, from {self.record_count:,} rows")
        return units, report

    def _write_report(self, provider_id, report):
        """Every decision, kept with the edition, and their count per kind on the screen."""
        execute_values(
            self.pg_cursor,
            "INSERT INTO workbench.division_load_report (provider_id, kind, key, source_rows, note) VALUES %s",
            [(provider_id, entry.kind, entry.key, list(entry.uids), entry.note) for entry in report],
            page_size=1000,
        )
        kinds = Counter(entry.kind for entry in report)
        print("  What the contract had to decide (workbench.division_load_report):")
        for kind, count in kinds.most_common():
            print(f"    {count:,} {kind}")

    def _say_whether_a_sample(self):
        """Say on the database itself that it holds one continent, or that it does not (#610).

        `npm run db:status` reads it, so a sample is never taken for the world.
        The command that starts the load gives the words (`GADM_SAMPLE_PREFIX`).
        """
        prefix = os.getenv("GADM_SAMPLE_PREFIX")
        if prefix is None:
            return
        self.pg_cursor.execute("SELECT current_database()")
        name = sql.Identifier(self.pg_cursor.fetchone()[0])
        said = sql.Literal(f"{prefix} {self.continent}") if self.continent else sql.SQL("NULL")
        # A COMMENT takes no bind parameter, so psycopg quotes both parts.
        # nosemgrep: python.sqlalchemy.security.sqlalchemy-execute-raw-query.sqlalchemy-execute-raw-query -- Identifier and Literal are escaped
        self.pg_cursor.execute(sql.SQL("COMMENT ON DATABASE {} IS {}").format(name, said))

    def _set_bulk_triggers(self, state):
        for trigger in self.BULK_TRIGGERS:
            # nosemgrep: python.sqlalchemy.security.sqlalchemy-execute-raw-query.sqlalchemy-execute-raw-query -- both parts are this class's own words
            self.pg_cursor.execute(
                sql.SQL("ALTER TABLE administrative_divisions {} TRIGGER {}").format(
                    sql.SQL(state), sql.Identifier(trigger)
                )
            )

    def _insert_parents(self, provider_id, units):
        """The units other units lie under, each after its parent; returns every unit's id, by key.

        The ids are drawn first, so a leaf can be written when the file reaches
        its polygon, with no unit's id read back.
        """
        self.pg_cursor.execute(
            "SELECT nextval(pg_get_serial_sequence('administrative_divisions', 'id')) FROM generate_series(1, %s)",
            (len(units),),
        )
        drawn = [row[0] for row in self.pg_cursor.fetchall()]
        ids = {unit.key: id_ for unit, id_ in zip(units, drawn, strict=True)}
        execute_values(
            self.pg_cursor,
            """
            INSERT INTO administrative_divisions
                (id, name, parent_id, has_children, provider_id, provider_key, provider_level, provider_continent)
            VALUES %s
        """,
            [
                (
                    ids[unit.key],
                    unit.name,
                    ids.get(unit.parent),
                    True,
                    provider_id,
                    unit.key,
                    unit.level,
                    unit.continent,
                )
                for unit in units
                if not unit.uids
            ],
            page_size=5000,
        )
        return ids

    def _insert_leaves(self, provider_id, units, ids):
        """The units that carry the file's polygons, written as the file is read.

        Only a unit of several rows waits, until its last one is read, so the
        file is never in memory whole.
        """
        leaves = {uid: unit for unit in units for uid in unit.uids}
        waiting: dict[str, list[bytes]] = {}
        batch = []
        written = 0
        progress = ProgressTracker(len(leaves), "polygons")
        for uid, shape in self._polygons():
            unit = leaves[uid]
            shapes = [*waiting.pop(unit.key, []), shape]
            progress.update()
            if len(shapes) < len(unit.uids):
                waiting[unit.key] = shapes
                continue
            batch.append(
                (
                    ids[unit.key],
                    unit.name,
                    ids.get(unit.parent),
                    provider_id,
                    unit.key,
                    unit.level,
                    unit.continent,
                    shapes,
                )
            )
            written += 1
            if len(batch) == 500:
                self._write_leaves(batch)
                batch = []
        self._write_leaves(batch)
        progress.finish()
        wanted = sum(1 for unit in units if unit.uids)
        if written != wanted:
            raise ContractError(
                f"{wanted - written} units have a row with no polygon; the first is {next(iter(waiting), '?')}"
            )

    def _write_leaves(self, batch):
        """A batch of leaves; a unit of several rows is the union of their shapes."""
        if not batch:
            return
        execute_values(
            self.pg_cursor,
            """
            INSERT INTO administrative_divisions
                (id, name, parent_id, provider_id, provider_key, provider_level, provider_continent, geom)
            SELECT v.id, v.name, v.parent_id, v.provider_id, v.key, v.level, v.continent,
                   CASE WHEN cardinality(v.shapes) = 1
                        THEN validate_multipolygon(ST_GeomFromWKB(v.shapes[1], 4326))
                        ELSE (SELECT validate_multipolygon(ST_Union(validate_multipolygon(ST_GeomFromWKB(s, 4326))))
                                FROM unnest(v.shapes) s) END
              FROM (VALUES %s) AS v (id, name, parent_id, provider_id, key, level, continent, shapes)
        """,
            [(*row[:-1], [psycopg2.Binary(shape) for shape in row[-1]]) for row in batch],
            template="(%s, %s, %s::integer, %s::smallint, %s, %s::smallint, %s::varchar, %s::bytea[])",
            page_size=100,
        )

    def _polygons(self):
        """Each row's `UID` and polygon, as WKB, in the file's order."""
        ds = ogr.Open(self.gadm_file)
        if ds is None:
            print(f"Error: Could not open {self.gadm_file} with GDAL")
            sys.exit(1)
        layer = ds.GetLayerByName(self.table_name)
        if self.continent is not None:
            layer.SetAttributeFilter(ogr_filter(self.continent))
        for feature in layer:
            geom = feature.GetGeometryRef()
            if geom:
                yield feature.GetField("UID"), bytes(geom.ExportToWkb())

    def _clean(self, provider_id):
        """Clean the leaves as one coverage, before anything is drawn from them (`clean_units()`).

        Ground two leaves both draw goes to one of them. A leaf left with none
        keeps its row, and the report names it.
        """
        print("\n  Cleaning the leaves as one coverage...", end=" ", flush=True)
        start = time.perf_counter()
        self.pg_cursor.execute("SELECT clean_units(%s::smallint)", (provider_id,))
        changed = self.pg_cursor.fetchone()[0]
        self.pg_cursor.execute(
            """
            INSERT INTO workbench.division_load_report (provider_id, kind, key, source_rows, note)
            SELECT provider_id, 'no ground left', provider_key, '{}', 'all it draws is drawn by its neighbours too'
              FROM administrative_divisions
             WHERE provider_id = %s AND NOT has_children AND geom IS NULL
        """,
            (provider_id,),
        )
        print(f"{changed:,} changed, {self.pg_cursor.rowcount} left no ground ({time.perf_counter() - start:.1f}s)")

    def _batch_compute_derived_columns(self):
        """Compute what a map draws of the leaves, in one pass over them.

        1. geom_simplified_low/medium (4326 simplification)
        2. geom_3857 (transform to Web Mercator)
        3. geom_simplified_low_3857/medium_3857 and the two cheap rungs,
           geom_overview_3857 and geom_simplified_coarse_3857 (3857 simplification)
        4. focus_bbox, anchor_point and geom_area_km2 (the focus data and the area)

        Much faster than per-row trigger execution during INSERT.
        precalculate-geometries.py then overwrites the simplified columns with
        coverage-aware versions where a division has siblings.
        """
        print("\n  Computing derived geometry columns...")
        start = time.perf_counter()

        # Step 1: 4326 simplification (same as trigger_simplify_geom)
        print("    Step 1/4: Simplifying geometries (4326)...", end=" ", flush=True)
        self.pg_cursor.execute("""
            UPDATE administrative_divisions
            SET geom_simplified_low = validate_multipolygon(
                    ST_SimplifyPreserveTopology(geom, 0.1)),
                geom_simplified_medium = validate_multipolygon(
                    ST_SimplifyPreserveTopology(geom, 0.01)),
                updated_at = NOW()
            WHERE geom IS NOT NULL AND geom_simplified_low IS NULL
        """)
        print(f"done ({time.perf_counter() - start:.1f}s)")

        # Step 2: Transform to 3857 (with polar clipping fallback)
        step2_start = time.perf_counter()
        print("    Step 2/4: Transforming to Web Mercator (3857)...", end=" ", flush=True)
        self.pg_cursor.execute("""
            UPDATE administrative_divisions
            SET geom_3857 = validate_multipolygon(
                ST_Transform(
                    CASE
                        WHEN ST_YMin(geom) < -85.06 OR ST_YMax(geom) > 85.06
                        THEN ST_Intersection(geom, ST_MakeEnvelope(-180, -85.06, 180, 85.06, 4326))
                        ELSE geom
                    END,
                    3857
                )
            )
            WHERE geom IS NOT NULL AND geom_3857 IS NULL
        """)
        print(f"done ({time.perf_counter() - step2_start:.1f}s)")

        # Step 3: 3857 simplification
        step3_start = time.perf_counter()
        print("    Step 3/4: Simplifying geometries (3857)...", end=" ", flush=True)
        self.pg_cursor.execute("""
            UPDATE administrative_divisions
            SET geom_simplified_low_3857 = simplify_for_zoom(geom_3857, 5000, 0, 0),
                geom_simplified_medium_3857 = simplify_for_zoom(geom_3857, 1000, 0, 0)
            WHERE geom_3857 IS NOT NULL AND geom_simplified_low_3857 IS NULL
        """)
        # Separate statement so the cheap rungs read the low rung this step just
        # wrote, matching how the trigger derives them. It cannot be left to the
        # trigger: it is disabled for the bulk import, and the UPDATE above
        # changes neither geom nor geom_simplified_low, so re-enabling it would
        # not fire either. Without this a freshly imported database serves the
        # slow pre-computation path on the default world view.
        self.pg_cursor.execute("""
            UPDATE administrative_divisions
            SET geom_overview_3857 =
                    simplify_for_overview(geom_simplified_low_3857, 25000),
                geom_simplified_coarse_3857 =
                    simplify_for_overview(geom_simplified_low_3857, 10000)
            WHERE geom_simplified_low_3857 IS NOT NULL
              AND (geom_overview_3857 IS NULL OR geom_simplified_coarse_3857 IS NULL)
        """)
        print(f"done ({time.perf_counter() - step3_start:.1f}s)")

        # Step 4: focus data and area (same as trigger_division_focus_data). The
        # trigger is disabled for the bulk insert, so the load computes them the
        # way it would, once, with no per-row cost.
        step4_start = time.perf_counter()
        print("    Step 4/4: Measuring focus data and area...", end=" ", flush=True)
        self.pg_cursor.execute("""
            UPDATE administrative_divisions d
            SET (focus_bbox, anchor_point) = (
              SELECT ARRAY[f.west, f.south, f.east, f.north],
                     ST_SetSRID(ST_MakePoint(f.center_lng, f.center_lat), 4326)
              FROM geometry_focus(d.geom) f
            ),
            geom_area_km2 = ST_Area(d.geom::geography) / 1000000
            WHERE d.geom IS NOT NULL AND (d.focus_bbox IS NULL OR d.geom_area_km2 IS NULL)
        """)
        print(f"done ({time.perf_counter() - step4_start:.1f}s)")

        elapsed = time.perf_counter() - start
        print(f"  Derived columns complete ({elapsed:.1f}s)")


def write_attributions(pg_cursor):
    """Write each base-layer leaf's country under GADM's point of view (#2135).

    GADM's loader states its reading of its own codes, as the model's provider
    mirror does (`mirror_provider()`): the keys of the country units each leaf's
    divisions lie in, read as keys of the registry (`leaf_readings`). Written
    for every leaf of every base-layer world view, its review open or closed
    (`source_type` `base_layer` or `base_layer_done`), so it runs after the view
    is built from the loaded tree, and again after it is rebuilt; its rows
    replace every row GADM's point of view held on those views. No division
    stores a country.
    """
    print("\nWriting the base-layer leaves' countries under GADM's point of view...")
    pg_cursor.execute("SELECT EXISTS (SELECT 1 FROM administrative_divisions WHERE provider_level IS NULL)")
    if pg_cursor.fetchone()[0]:
        print("Error: this database holds divisions loaded by name, which carry no code of GADM's (#2982).")
        print("The countries it has stay as they are; a database loaded by the contract can write them.")
        sys.exit(1)
    # Every leaf, a leaf whose members were all taken off it too: it reads none, and says so.
    pg_cursor.execute("""
        WITH RECURSIVE leaf AS (
            SELECT r.id FROM regions r
              JOIN world_views w ON w.id = r.world_view_id AND w.source_type IN ('base_layer', 'base_layer_done')
             WHERE r.is_leaf
        ),
        up AS (
            SELECT leaf.id AS region_id, d.parent_id, d.provider_key, d.provider_level
              FROM leaf
              JOIN region_members rm ON rm.region_id = leaf.id
              JOIN administrative_divisions d ON d.id = rm.division_id
            UNION
            SELECT up.region_id, d.parent_id, d.provider_key, d.provider_level
              FROM up JOIN administrative_divisions d ON d.id = up.parent_id
        )
        SELECT leaf.id, coalesce(array_agg(up.provider_key) FILTER (WHERE up.provider_level = 0), '{}')
          FROM leaf LEFT JOIN up ON up.region_id = leaf.id
         GROUP BY leaf.id
    """)
    read, unread = leaf_readings(dict(pg_cursor.fetchall()))
    pg_cursor.execute("""
        CREATE TEMP TABLE gadm_readings (region_id integer PRIMARY KEY, key text, basis text) ON COMMIT DROP
    """)
    if read:
        execute_values(
            pg_cursor,
            "INSERT INTO gadm_readings (region_id, key, basis) VALUES %s",
            [(leaf, reading.key, reading.no_country_basis) for leaf, reading in read.items()],
            page_size=10000,
        )
    pg_cursor.execute("""
        SELECT DISTINCT g.key FROM gadm_readings g
         WHERE g.key IS NOT NULL AND NOT EXISTS (SELECT 1 FROM countries c WHERE c.key = g.key)
    """)
    missing = [row[0] for row in pg_cursor.fetchall()]
    pg_cursor.execute("""
        DELETE FROM attributions a
         USING points_of_view p, regions r, world_views w
         WHERE p.id = a.pov_id AND p.key = 'gadm' AND r.id = a.region_id
           AND w.id = r.world_view_id AND w.source_type IN ('base_layer', 'base_layer_done')
    """)
    pg_cursor.execute("""
        INSERT INTO attributions (pov_id, region_id, country_id, no_country_basis)
        SELECT p.id, g.region_id, c.id, g.basis
          FROM gadm_readings g
          JOIN points_of_view p ON p.key = 'gadm'
          LEFT JOIN countries c ON c.key = g.key
         WHERE g.key IS NULL OR c.id IS NOT NULL
    """)
    written = pg_cursor.rowcount
    print(f"  {written:,} of {len(read) + len(unread):,} base-layer leaves read a country, or why none")
    for key in missing:
        print(f"  The registry holds no country {key}; its leaves read none")
    for leaf, why in sorted(unread.items()):
        print(f"  Leaf region {leaf} reads none: {why}")


def print_stats(cursor):
    """Print database statistics."""
    print("\n" + "=" * 50)
    print("Database Statistics:")
    print("=" * 50)

    cursor.execute("""
        SELECT COUNT(*), COUNT(*) FILTER (WHERE parent_id IS NULL), COUNT(*) FILTER (WHERE geom IS NOT NULL)
          FROM administrative_divisions
    """)
    total, roots, with_geom = cursor.fetchone()
    print(f"  Total administrative divisions: {total:,}")
    print(f"  Country units: {roots:,}")
    print(f"  Divisions with geometry: {with_geom:,}")

    print("=" * 50)


def load_file(source, continent):
    """Load one GeoPackage's edition; the whole load is one transaction."""
    if not os.path.exists(source):
        print(f"Error: Source file not found: {source}")
        sys.exit(1)
    if ogr is None:
        print("Error: GDAL/OGR is not available, and the units' shapes cannot be read without it.")
        sys.exit(1)

    with DatabaseConnectionManager(source) as (_, pg_cur, sqlite_cur):
        processor = GADMProcessor(pg_cur, sqlite_cur, source, continent=continent)
        if not processor.load():
            return
        print_stats(pg_cur)

    if processor.continent is None:
        print("\nGADM data import complete!")
    else:
        print(f"\nGADM sample import complete: {processor.continent} only.")


def main():
    parser = argparse.ArgumentParser(description="Load GADM's units into the base layer")
    work = parser.add_mutually_exclusive_group(required=True)
    work.add_argument("-s", "--source", help="Path to the GADM GeoPackage file to load")
    work.add_argument(
        "--attributions",
        action="store_true",
        help="Only write the base-layer leaves' countries under GADM's point of view (#2135), "
        "after the base-layer world view is built: nothing else is read or written.",
    )
    parser.add_argument(
        "--continent",
        help="Sample load: only the rows of this continent, as GADM's CONTINENT "
        "column names it (e.g. Antarctica, Oceania). Omitted, the whole file.",
    )
    args = parser.parse_args()

    if args.attributions:
        with DatabaseConnectionManager() as (_, pg_cur, _):
            write_attributions(pg_cur)
        return
    load_file(args.source, args.continent)


if __name__ == "__main__":
    main()
