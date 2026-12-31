-- Admission (#2650, ADR-0225, ADR-0227): what admitted a membership into its kind. A run's rule
-- reads a place and admits or refuses it; what it read is kept on the membership's record
-- (record_rule_reads), with the tier that admitted it (source_records.tier). The bars a place
-- kind's run measured on its pool are the run's own (experience_sync_pools, experience_sync_bars),
-- and whether a run wrote anything at all is its mode (experience_sync_logs.mode). The tables are
-- created empty and filled by the runs.

-- The tier of a kind that admitted, or refused, the membership (ADR-0048, ADR-0171, ADR-0178):
-- world, by the kind's bars over its whole pool; surroundings, by the neighbourhood of a place
-- the world tier holds. Aqua Claudia is in Archaeology's world tier; a chapel admitted because it
-- stands among the famous churches of its town is in the surroundings tier. NULL on a kind with no
-- tiers: World Heritage Sites (the List is the kind) and Art Museums (by the works they hold), and
-- on a membership no run has judged yet: a curator's, put into a kind from the place's card, which
-- the readers count with the world tier until the kind's next run writes its tier. Written by the
-- run's upsert (services/sync/experienceUpsert.ts) from the record its rule judged.
ALTER TABLE source_records ADD COLUMN IF NOT EXISTS tier varchar(12);
ALTER TABLE source_records DROP CONSTRAINT IF EXISTS source_records_tier_check;
ALTER TABLE source_records ADD CONSTRAINT source_records_tier_check CHECK (tier IN ('world', 'surroundings'));

-- Why the kind's rule admitted or refused the membership (#2650, ADR-0225 decision 7): a code
-- from the closed list of @tyr/shared/admission, and the figures and names the rule read. Aqua
-- Claudia's refusal is below-world-bars with its editions, readers and marks; the card words the
-- two, and the bars it was measured against are its run's (experience_sync_bars). The evidence is
-- printed, never filtered into. Written by the run's admission step (services/sync/admission.ts)
-- and, for a curator's refusal (curator, no-longer-listed, nothing-to-see), by the curator's
-- writers (controllers/experience/membershipWriter.ts); NULL where no rule has said why yet.
ALTER TABLE source_records ADD COLUMN IF NOT EXISTS admission_code varchar(40);
ALTER TABLE source_records ADD COLUMN IF NOT EXISTS admission_evidence jsonb;
-- The view a curator's pin answered, and the view a later run asks about it with (#1367): the
-- code and the figures beside admission_pin_verdict and admission_question_verdict. A run asks
-- again when its code differs or one of the code's asked figures moved (ASKED_EVIDENCE), never
-- when a count ticked or the rule was reworded (#2430).
ALTER TABLE source_records ADD COLUMN IF NOT EXISTS admission_pin_code varchar(40);
ALTER TABLE source_records ADD COLUMN IF NOT EXISTS admission_pin_evidence jsonb;
ALTER TABLE source_records ADD COLUMN IF NOT EXISTS admission_question_code varchar(40);
ALTER TABLE source_records ADD COLUMN IF NOT EXISTS admission_question_evidence jsonb;
ALTER TABLE source_records DROP CONSTRAINT IF EXISTS source_records_admission_code_check;
ALTER TABLE source_records ADD CONSTRAINT source_records_admission_code_check CHECK (
  admission_code IN (
    'below-world-bars', 'admitted-by-a-mark', 'kept-as-last-read', 'admitted-surroundings',
    'stays-surroundings', 'kept-surroundings-unread', 'below-surroundings-cut',
    'under-surroundings-editions', 'under-surroundings-readers', 'too-few-neighbours',
    'needs-a-guide', 'no-class', 'not-this-kind', 'another-kind', 'no-kind-yet', 'not-built',
    'not-a-place-to-visit', 'no-coordinate', 'off-earth', 'inside-a-venue', 'held-by',
    'part-of-a-whole', 'folded-into', 'container-unread', 'typed-not-this-kind',
    'type-not-place', 'placed-at-no-venue', 'ambiguous-venue', 'painting-share',
    'another-purpose', 'nothing-to-judge', 'site-not-venue', 'kill-list', 'not-a-museum-class',
    'works-unseen', 'editorial', 'no-row', 'natural-history', 'not-archaeology-museum',
    'antiquities-department', 'below-line', 'held-part', 'in-use-today', 'living-place',
    'no-ruin', 'retreat-center', 'tower-not-worship', 'street-art-kind', 'street-art-unmarked',
    'held-work', 'named-by-category', 'osm-site', 'famous-life', 'no-famous-work', 'work-shown-elsewhere',
    'work-held-widely', 'only-studied', 'no-part-of-life', 'beside-their-place', 'gone-from-source', 'not-in-run', 'curator',
    'no-longer-listed', 'nothing-to-see'));
ALTER TABLE source_records DROP CONSTRAINT IF EXISTS source_records_admission_pin_code_check;
ALTER TABLE source_records ADD CONSTRAINT source_records_admission_pin_code_check CHECK (
  admission_pin_code IN (
    'below-world-bars', 'admitted-by-a-mark', 'kept-as-last-read', 'admitted-surroundings',
    'stays-surroundings', 'kept-surroundings-unread', 'below-surroundings-cut',
    'under-surroundings-editions', 'under-surroundings-readers', 'too-few-neighbours',
    'needs-a-guide', 'no-class', 'not-this-kind', 'another-kind', 'no-kind-yet', 'not-built',
    'not-a-place-to-visit', 'no-coordinate', 'off-earth', 'inside-a-venue', 'held-by',
    'part-of-a-whole', 'folded-into', 'container-unread', 'typed-not-this-kind',
    'type-not-place', 'placed-at-no-venue', 'ambiguous-venue', 'painting-share',
    'another-purpose', 'nothing-to-judge', 'site-not-venue', 'kill-list', 'not-a-museum-class',
    'works-unseen', 'editorial', 'no-row', 'natural-history', 'not-archaeology-museum',
    'antiquities-department', 'below-line', 'held-part', 'in-use-today', 'living-place',
    'no-ruin', 'retreat-center', 'tower-not-worship', 'street-art-kind', 'street-art-unmarked',
    'held-work', 'named-by-category', 'osm-site', 'famous-life', 'no-famous-work', 'work-shown-elsewhere',
    'work-held-widely', 'only-studied', 'no-part-of-life', 'beside-their-place', 'gone-from-source', 'not-in-run', 'curator',
    'no-longer-listed', 'nothing-to-see'));
ALTER TABLE source_records DROP CONSTRAINT IF EXISTS source_records_admission_question_code_check;
ALTER TABLE source_records ADD CONSTRAINT source_records_admission_question_code_check CHECK (
  admission_question_code IN (
    'below-world-bars', 'admitted-by-a-mark', 'kept-as-last-read', 'admitted-surroundings',
    'stays-surroundings', 'kept-surroundings-unread', 'below-surroundings-cut',
    'under-surroundings-editions', 'under-surroundings-readers', 'too-few-neighbours',
    'needs-a-guide', 'no-class', 'not-this-kind', 'another-kind', 'no-kind-yet', 'not-built',
    'not-a-place-to-visit', 'no-coordinate', 'off-earth', 'inside-a-venue', 'held-by',
    'part-of-a-whole', 'folded-into', 'container-unread', 'typed-not-this-kind',
    'type-not-place', 'placed-at-no-venue', 'ambiguous-venue', 'painting-share',
    'another-purpose', 'nothing-to-judge', 'site-not-venue', 'kill-list', 'not-a-museum-class',
    'works-unseen', 'editorial', 'no-row', 'natural-history', 'not-archaeology-museum',
    'antiquities-department', 'below-line', 'held-part', 'in-use-today', 'living-place',
    'no-ruin', 'retreat-center', 'tower-not-worship', 'street-art-kind', 'street-art-unmarked',
    'held-work', 'named-by-category', 'osm-site', 'famous-life', 'no-famous-work', 'work-shown-elsewhere',
    'work-held-widely', 'only-studied', 'no-part-of-life', 'beside-their-place', 'gone-from-source', 'not-in-run', 'curator',
    'no-longer-listed', 'nothing-to-see'));
ALTER TABLE source_records DROP CONSTRAINT IF EXISTS source_records_admission_evidence_check;
ALTER TABLE source_records ADD CONSTRAINT source_records_admission_evidence_check CHECK (
  jsonb_typeof(admission_evidence) = 'object' AND jsonb_typeof(admission_pin_evidence) = 'object'
  AND jsonb_typeof(admission_question_evidence) = 'object');

-- Whether a run wrote the catalogue (live) or only recorded the changeset it would have written
-- (preview). A preview names no place as placed, moves no admission and is never "the last run"
-- of its source. Written by the run's log (services/sync/syncUtils.ts createSyncLog) when it opens.
ALTER TABLE experience_sync_logs ADD COLUMN IF NOT EXISTS mode varchar(8) NOT NULL DEFAULT 'live';
ALTER TABLE experience_sync_logs DROP CONSTRAINT IF EXISTS experience_sync_logs_mode_check;
ALTER TABLE experience_sync_logs ADD CONSTRAINT experience_sync_logs_mode_check CHECK (mode IN ('live', 'preview'));
-- A source's last live run, the one the admin panel says it last ran: the newest by id.
CREATE INDEX IF NOT EXISTS idx_experience_sync_logs_source_live
    ON experience_sync_logs (source_id, id DESC) WHERE mode = 'live';

-- What a kind's rule read of the place when its run last judged the membership: one row per
-- record, written whole on every pass, so what a run cannot read is gone with the run that read it
-- (ADR-0175 decision 6 keeps a signal the run cannot read through membership_fame and the bars,
-- never through this row). Bookkeeping a curator's card and the Catalogue Checks read, never a
-- reader's filter. Writer: services/sync/ruleReads.ts, called by the run's upsert in the place's
-- transaction; no curator writes it. Readers: controllers/admin/dataAssertions/objectAssertions.ts
-- (what an admitted row is typed as) and services/sync/publicArt/monumentCategories.ts (the
-- categories a monument was admitted by, kept while a run cannot read them).
CREATE TABLE IF NOT EXISTS record_rule_reads (
    record_id integer CONSTRAINT record_rule_reads_pkey PRIMARY KEY
        CONSTRAINT record_rule_reads_record_id_fkey REFERENCES source_records(id) ON DELETE CASCADE,
    -- The classes the rule read (P31 through the subset's closure), each a Wikidata item: Cologne
    -- Cathedral in Places of worship holds the item of 'cathedral', never a label.
    wikidata_classes text[] NOT NULL DEFAULT '{}'
        CONSTRAINT record_rule_reads_wikidata_classes_check CHECK (array_position(wikidata_classes, NULL) IS NULL
            AND array_to_string(wikidata_classes, ',') ~ '^(Q[1-9][0-9]*(,Q[1-9][0-9]*)*)?$'),
    -- What English Wikipedia files the article under, where a rule read it as a second vote
    -- (ADR-0060 decision 3): the British Museum is in 'Archaeological museums in London'.
    wikipedia_categories text[] NOT NULL DEFAULT '{}',
    -- Archaeology's reading of a museum: archaeological, a department of a larger museum, or none
    -- of its own and held for a famous find (ADR-0103).
    archaeology_nature varchar(14)
        CONSTRAINT record_rule_reads_archaeology_nature_check CHECK (archaeology_nature IN ('archaeological', 'department', 'find')),
    -- How many works the run placed in the venue, and their summed Wikipedia editions (ADR-0023).
    artwork_count integer CONSTRAINT record_rule_reads_artwork_count_check CHECK (artwork_count >= 0),
    total_artwork_sitelinks integer CONSTRAINT record_rule_reads_total_artwork_sitelinks_check CHECK (total_artwork_sitelinks >= 0),
    -- Whether an artwork class answered Public art's and Monuments & memorials' rule: the Rock
    -- Garden of Chandigarh answered yes. NULL where the kind asks no such question.
    answered_artwork boolean,
    -- The one item the rule admitted the membership for, where the place's own fame did not carry
    -- it (ADR-0023, ADR-0225 decision 13): Delphi's Archaeology museum for the Charioteer of Delphi
    -- (Q1230882), the Louvre for the Mona Lisa. An item and its label as read, never a work's row.
    admitted_for_item varchar(16)
        CONSTRAINT record_rule_reads_admitted_for_item_check CHECK (admitted_for_item ~ '^Q[1-9][0-9]*$'),
    admitted_for_label text,
    read_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT record_rule_reads_admitted_for_pair CHECK ((admitted_for_item IS NULL) = (admitted_for_label IS NULL))
);
-- The photo of the kept copy of Wikimedia Commons a run gave a famous person's place as its picture, by its
-- title, where the place's own source names none (#3463, ADR-0332): 'Kohlmarkt 11.jpg' shows where Haydn lived
-- in Vienna. NULL where the picture is the source's own. Writer: services/sync/ruleReads.ts. Readers:
-- services/dumps/commonsFiles/sought.ts, so a build looks around the place again, and
-- services/sync/lifeMarkers/placePhotos.ts, so a run the copy says nothing to leaves the photo.
ALTER TABLE record_rule_reads ADD COLUMN IF NOT EXISTS photo text;
ALTER TABLE record_rule_reads DROP CONSTRAINT IF EXISTS record_rule_reads_photo_check;
ALTER TABLE record_rule_reads ADD CONSTRAINT record_rule_reads_photo_check CHECK (photo <> '');

-- The pool a place kind's run measured its bars on (ADR-0175 decisions 1 and 5): how many
-- candidates the kind's admission pool held, and the readership year the readers' bars were read
-- over, from its first month to its last. A run that read no year keeps the readers' bars of the
-- source's last live run that read one and names it (decision 6). The surroundings row is the
-- pass's surroundings pool the run measured its surroundings tier in (ADR-0171, #3095): every item
-- of the live kinds' and the museums' classes with a point (2,152,319 on 2026-12-16), and the year
-- its readers were read over, with no bar, since each place's lines are its own neighbours'. Every
-- source of the pass that read the pool keeps the same row, for a later reader to compare a
-- pool's growth by; none reads it yet. Writer:
-- services/sync/places/worldMemory.ts, when the run's world tier opens and when its surroundings
-- tier reads the pool; nothing else. Readers:
-- services/sync/places/worldMemory.ts (the kept readers' bars), controllers/experience/kindRule.ts
-- (the rule behind a card's i) and controllers/admin/catalogueCoverage/reportQueries.ts (the
-- coverage report's editions line).
CREATE TABLE IF NOT EXISTS experience_sync_pools (
    sync_log_id integer NOT NULL
        CONSTRAINT experience_sync_pools_sync_log_id_fkey REFERENCES experience_sync_logs(id) ON DELETE CASCADE,
    tier varchar(12) NOT NULL CONSTRAINT experience_sync_pools_tier_check CHECK (tier IN ('world', 'surroundings')),
    pool_size integer NOT NULL CONSTRAINT experience_sync_pools_pool_size_check CHECK (pool_size >= 0),
    -- The first and last month of the readership year, each its first day: 2025-11-01 and
    -- 2026-10-01 for the year run 1054 read. NULL where no year was read and none kept.
    readers_from date,
    readers_until date,
    readers_kept_from_sync_log_id integer
        CONSTRAINT experience_sync_pools_readers_kept_from_fkey REFERENCES experience_sync_logs(id) ON DELETE SET NULL,
    CONSTRAINT experience_sync_pools_pkey PRIMARY KEY (sync_log_id, tier),
    CONSTRAINT experience_sync_pools_readers_window CHECK ((readers_from IS NULL) = (readers_until IS NULL)
        AND (readers_from IS NULL OR (extract(day FROM readers_from) = 1 AND extract(day FROM readers_until) = 1
                                      AND readers_until >= readers_from)))
);

-- The bars a place kind's run measured on its pool (ADR-0175 decisions 1 and 5): a kind's line
-- is the bar of its last live, closed run that read the pool. Places of worship's run 1054 entered
-- a place at 16 Wikipedia editions, 48,299 readers a year, or 10,351 readers where a guide uses
-- it. Each is the bar a place enters by; a held place stays at the register's stay share of it.
-- Writer: services/sync/places/worldMemory.ts, with the bars' pool; nothing else. Readers: the
-- pool's, services/sync/places/worldMemory.ts, controllers/experience/kindRule.ts and
-- controllers/admin/catalogueCoverage/reportQueries.ts.
CREATE TABLE IF NOT EXISTS experience_sync_bars (
    sync_log_id integer NOT NULL,
    tier varchar(12) NOT NULL,
    -- editions: Wikipedia editions; readers: readers a year; guided_readers: readers a year of a
    -- place a travel guide uses, or Atlas Obscura lists.
    signal varchar(16) NOT NULL
        CONSTRAINT experience_sync_bars_signal_check CHECK (signal IN ('editions', 'readers', 'guided_readers')),
    value real NOT NULL CONSTRAINT experience_sync_bars_value_check CHECK (value >= 0),
    CONSTRAINT experience_sync_bars_pkey PRIMARY KEY (sync_log_id, tier, signal),
    CONSTRAINT experience_sync_bars_pool_fkey FOREIGN KEY (sync_log_id, tier)
        REFERENCES experience_sync_pools (sync_log_id, tier) ON DELETE CASCADE
);
