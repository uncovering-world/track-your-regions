-- What Wikimedia Commons says of the pictures that may show a place of the catalogue or a plaque, cut from
-- its weekly search index (#3463, ADR-0332). No picture is copied, and who took one is asked of Commons live.
--
-- The copy itself is logged and the staging beside it is not: a build reads for hours, and a crash of the
-- database empties what is unlogged, the record of the files read together with their rows.

-- The files kept, one row each. Writer: services/dumps/commonsFiles/fileTables.ts.
-- Reader: services/sync/lifeMarkers/photoStore.ts, for the runs of Famous people's markers and houses.
CREATE TABLE IF NOT EXISTS workbench.commons_files (
    -- its title on Commons, without the namespace: 'Finca Vigía 01.jpg'
    title            text NOT NULL CONSTRAINT commons_files_pkey PRIMARY KEY,
    -- every category it is filed in, the hidden ones too: 'Here-lived plaques in Berlin', 'CC-BY-SA-4.0'
    categories       text[] NOT NULL,
    -- where the camera stood, or where what it shows stands; null where Commons says neither
    point            geometry(Point, 4326),
    -- the Wikidata items it says it depicts
    depicts          text[] NOT NULL,
    mime             text NOT NULL,
    width            integer NOT NULL,
    height           integer NOT NULL,
    bytes            bigint NOT NULL,
    -- the Wikidata items of its licences: 'Q18199165' is CC BY-SA 4.0. Empty where only its page's text says one
    licences         text[] NOT NULL,
    -- the item of its copyright status, 'Q19652' for the public domain, which a file with no licence may state
    copyright_status text,
    -- why it is kept, which is no word on whether it is a good picture of anything
    kept_for         text[] NOT NULL CONSTRAINT commons_files_kept_for_check
        CHECK (cardinality(kept_for) > 0 AND kept_for <@ ARRAY['category', 'depicts', 'near', 'plaque'])
);
-- The photos beside a point, by their distance in metres. Reader: services/sync/lifeMarkers/photoStore.ts.
CREATE INDEX IF NOT EXISTS idx_commons_files_near ON workbench.commons_files USING gist ((point::geography)) WHERE 'near' = ANY (kept_for);

-- What the kept copy was looked through for: the Commons category and the Wikidata item of each place held,
-- each point with no picture, and each place whose picture is this copy's. A marker with no row here was not looked for, which is never "no photo".
-- Writer: services/dumps/commonsFiles/fileTables.ts. Reader: services/sync/lifeMarkers/photoStore.ts.
CREATE TABLE IF NOT EXISTS workbench.commons_files_sought (
    what text NOT NULL CONSTRAINT commons_files_sought_what_check CHECK (what IN ('category', 'item', 'point')),
    -- 'Finca Vigía', 'Q5449801', and for a point 'place/123' or the marker's object, 'node/671785382'
    name text NOT NULL,
    lon  double precision,
    lat  double precision,
    CONSTRAINT commons_files_sought_pkey PRIMARY KEY (what, name),
    CONSTRAINT commons_files_sought_point_check CHECK ((what = 'point') = (lon IS NOT NULL) AND (lon IS NULL) = (lat IS NULL))
);

-- Each build kept, the newest of which is the one in place: the run it was cut from and how many files it kept.
-- Writer and reader: services/dumps/commonsFiles/fileTables.ts.
CREATE TABLE IF NOT EXISTS workbench.commons_files_builds (
    build_id  integer NOT NULL CONSTRAINT commons_files_builds_pkey PRIMARY KEY REFERENCES workbench.dump_builds(id),
    dump_date date NOT NULL,
    files     integer NOT NULL,
    kept_at   timestamptz NOT NULL DEFAULT now()
);

-- The files of the index read so far by the build at work, or by one the network cut.
-- Writer and reader: services/dumps/commonsFiles/fileTables.ts.
CREATE UNLOGGED TABLE IF NOT EXISTS workbench.commons_files_parts (
    file_name text NOT NULL CONSTRAINT commons_files_parts_pkey PRIMARY KEY,
    read_at   timestamptz NOT NULL DEFAULT now()
);
-- What that build looks for: one list for all its files, though places are added while it reads.
-- Writer and reader: services/dumps/commonsFiles/fileTables.ts.
CREATE UNLOGGED TABLE IF NOT EXISTS workbench.commons_sought_staging (LIKE workbench.commons_files_sought INCLUDING ALL);
-- The pictures kept of the files read. Writer and reader: services/dumps/commonsFiles/fileTables.ts.
-- Its NOT NULL constraints carry the names of the copy's, so it is named to be dumped after the copy: restored
-- before it, it would take them, and the copy's would come back renamed.
CREATE UNLOGGED TABLE IF NOT EXISTS workbench.commons_files_staging (
    file_name text NOT NULL,
    LIKE workbench.commons_files INCLUDING CONSTRAINTS
);

COMMENT ON TABLE workbench.commons_files IS 'What Wikimedia Commons says of the pictures that may show a place of the catalogue or a plaque, from its weekly search index (#3463, ADR-0332). Kept is not chosen: which picture a place shows is decided elsewhere.';
