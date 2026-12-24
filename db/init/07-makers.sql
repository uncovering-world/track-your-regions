-- Makers (#2651, ADR-0225 decisions 7 and 11, ADR-0227): who made a place and in what role, the
-- card's makers list. The Arc de Triomphe's architects are Jean Chalgrin, Louis-Robert Goust,
-- Jean-Nicolas Huyot and Abel Blouet; the Lincoln Memorial was made by Daniel Chester French to
-- Henry Bacon's design. The list is the place's, whichever kind offers it, and each source's view
-- of it is on its membership. The table is created empty and filled by the seven place kinds'
-- runs.

-- One maker of a place, in the list's order, with the role it holds (MAKER_ROLES of
-- @tyr/shared/makers): creator, read from P170; architect, read from P84 or from a creator
-- statement whose role qualifier names an architect; engineer and cast_by, which a curator sets,
-- and cast_by also from a creator statement naming a bell founder. A maker read from Wikidata
-- carries its item; one a curator typed carries none. No row: the place names no maker, or the
-- list was never read. A curator's word that it names none is their claim on the list (makers in
-- experiences.curated_fields), which every run keeps. Writer: db/makerWriter.ts, for a run's
-- step (services/sync/makerWrites.ts), a curator's edit and the publish of a held list, under the
-- place's lock. Reader: controllers/experience/experienceQueryController.ts (the place's answer).
CREATE TABLE IF NOT EXISTS experience_makers (
    experience_id integer NOT NULL
        CONSTRAINT experience_makers_experience_id_fkey REFERENCES experiences(id) ON DELETE CASCADE,
    -- the list's order: Nelson's Pillar 0 = its architect, 1 = its sculptor
    ordinal       smallint NOT NULL CONSTRAINT experience_makers_ordinal_check CHECK (ordinal >= 0),
    -- the maker's Wikidata item; NULL for a maker a curator named by hand
    maker_item    varchar(16) CONSTRAINT experience_makers_maker_item_check CHECK (maker_item ~ '^Q[1-9][0-9]*$'),
    -- the shown name, within Wikidata's 250-character label limit: 'Jean Chalgrin'
    maker_label   varchar(250) NOT NULL,
    role          varchar(9) NOT NULL
        CONSTRAINT experience_makers_role_check CHECK (role IN ('creator', 'architect', 'engineer', 'cast_by')),
    CONSTRAINT experience_makers_pkey PRIMARY KEY (experience_id, ordinal),
    CONSTRAINT experience_makers_label_stored CHECK (maker_label = btrim(maker_label) AND maker_label <> ''),
    -- MAX_MAKERS of @tyr/shared/makers
    CONSTRAINT experience_makers_cap CHECK (ordinal < 50)
);
-- The maker's English Wikipedia article, the item's enwiki sitelink, which the card links the name
-- to (#2712): Gian Lorenzo Bernini's on Saint Peter's Square. NULL for a maker with no item, or an
-- item with no English article. Read by the run with the list; a curator's maker with an item takes
-- the article the place holds for that item. Added here rather than in the table so a database that
-- already holds the table gains it when the file is re-applied.
ALTER TABLE experience_makers ADD COLUMN IF NOT EXISTS maker_article_url varchar(1000);
ALTER TABLE experience_makers DROP CONSTRAINT IF EXISTS experience_makers_maker_article_url_check;
ALTER TABLE experience_makers ADD CONSTRAINT experience_makers_maker_article_url_check
    CHECK (maker_article_url ~ '^https://en\.wikipedia\.org/wiki/.+');
ALTER TABLE experience_makers DROP CONSTRAINT IF EXISTS experience_makers_article_has_item;
ALTER TABLE experience_makers ADD CONSTRAINT experience_makers_article_has_item
    CHECK (maker_article_url IS NULL OR maker_item IS NOT NULL);
-- The maker is named by attribution alone (ADR-0320): Sōami and Kobori Enshū at Shōren-in, whose
-- statements say "allegedly". The card says so beside the name. Read by the run with the list, set by
-- a curator with it.
ALTER TABLE experience_makers ADD COLUMN IF NOT EXISTS attributed boolean NOT NULL DEFAULT false;

-- A maker holds a role once on a place: the Statue of Liberty names Bartholdi as its maker once.
CREATE UNIQUE INDEX IF NOT EXISTS experience_makers_once
    ON experience_makers (experience_id, maker_item, role) WHERE maker_item IS NOT NULL;

-- A source's view of the place's makers, as its run last read them: a list of {item, label,
-- role, article, attributed}, the article where the item has an English one and attributed: true
-- where the maker is held by attribution alone, written whole by the run's
-- upsert (services/sync/experienceUpsert.ts) every pass and compared as a set with another
-- source's view (services/sync/makerWrites.ts), never filtered in SQL. Where two standing
-- sources' views differ, the place keeps the list it holds (#1246). NULL: the source reads no
-- makers (Art Museums, UNESCO); an empty list: it read none.
ALTER TABLE source_records ADD COLUMN IF NOT EXISTS reported_makers jsonb;
ALTER TABLE source_records DROP CONSTRAINT IF EXISTS source_records_reported_makers_check;
ALTER TABLE source_records ADD CONSTRAINT source_records_reported_makers_check
    CHECK (reported_makers IS NULL OR jsonb_typeof(reported_makers) = 'array');
