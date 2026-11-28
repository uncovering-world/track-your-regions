-- =============================================================================================
-- 9. One queue. The curator's work list is a view (queue) over what waits: an arrival (a record 'proposed'), a
--    change or a new statement (a version 'proposed'), and the questions that are not claims, held in questions with
--    their answers: a record a source stopped listing, a pair of places (one place? a part?), a pin,
--    a rough point, a run's admission against the curator's, a place the model reads nothing to see at, a place that
--    may be a series, two sources' outlines of one place that differ, a work no venue is known to show; a part_of
--    edge settle left out (part_cycles) and a region-valued fact whose region was deleted (region_keys) are read where
--    they stand. Nothing is asked twice: a record's status never goes back to 'proposed', a refused value
--    restated is no new version, and a pair is asked once in its lifetime. An undo clears an answer, and the question
--    is open again. Every answer is a curator's, named (answered_by_a_curator()). The view queue is made in § 14
--    (schema/14-shown-rule.sql), after the rule of what is shown that it reads.
-- =============================================================================================

-- How far two sources' accepted outlines of a place agree, measured once a pair (ADR-0146 d3, #2583): the pair's two
-- versions, the lower first, and the land they share over the land either holds, as outline_pairs() states it. The one
-- home of a pair's measure, asked or not: written by record_outline_measure() alone, which the opener
-- (services/questions/dueOpener.ts) calls on each pair the due set marks, so a measure is the pair reader's number for
-- a pair the reader states and never one the application computed (the Nazca Lines' protected area against the lines
-- alone is recorded far under the line, never as agreeing); read by settle(), which marks no pair measured here, so two
-- tracings of one footprint that agree are measured once in their lifetime, and a source's new outline is a new pair.
-- An outline question references its pair's measure (questions_outline_measured): a pair asked is a pair measured, and
-- its card reads the agreement here. A measure is never rewritten: its writer runs as tyr_settle, which inserts and
-- reads it and nothing else, and the application's role reads it (§ 17).
CREATE TABLE IF NOT EXISTS outline_agreements (
    version_id       int CONSTRAINT outline_agreements_version_id_fkey REFERENCES claim_versions,
    other_version_id int CONSTRAINT outline_agreements_other_version_id_fkey REFERENCES claim_versions,
    agreement        double precision NOT NULL,
    measured_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT outline_agreements_pkey PRIMARY KEY (version_id, other_version_id),
    CONSTRAINT outline_agreements_ordered CHECK (version_id < other_version_id)
);

-- Writers, all of them the application's: the missing detection (a run) opens 'missing'; the pairing pass, the replica
-- check and a curator open 'pair'; a run's admission sweep opens 'admission' where the run disagrees with the curators'
-- shown admission; the visitability pass opens 'visitable'; the series-candidate check opens 'series'; the works run
-- opens 'venue'; the opener opens and closes what the due set marks (questions_due: 'member', 'outline', 'map_reason',
-- 'map_flag', a settle's 'admission' and the moot closings of 'missing' and 'admission', with the run that read them,
-- closed_run_id: a record's return, ADR-0020 d1, ADR-0021); the answer dispatch writes answer, answered_*, closed_at and
-- note, and an undo clears them.
CREATE TABLE IF NOT EXISTS questions (
    id             int GENERATED ALWAYS AS IDENTITY CONSTRAINT questions_pkey PRIMARY KEY,
    -- pin (#1367): is this place's pin where it is? Opened by the pairing pass when a source's point lies far
    -- from the place's own outline or line, or from another source's point; answered by a curator's location. It names
    -- the two versions it compares and is asked once per pair of them (questions_pin_once, #1730): Căpâlna's UNESCO
    -- and Wikidata points are asked about once, and again only when a source states a new point.
    -- rough (#2243): is a part's rough point good enough? Opened by the pass when OpenStreetMap names
    -- nothing like the part within 2 km; asked once in the part's lifetime (questions_rough_once), so the card does not
    -- ask again on every visit; answered kept, or moved by a curator's location.
    -- admission (#1367, ADR-0045 d6, ADR-0067, ADR-0097): the source's admission version named (version_id) refuses a
    -- place its kind admitted, or no longer agrees with the curators' shown admission. Kept: the place is put back, for
    -- now while that version is the source's shown one (ADR-0067 d2, ADR-0097 d1), for good where the curator states
    -- the curators' admission in the same step (remembered); or the curators' admission stands. Released: the refusal
    -- stands (a card's confirmation states the curators' refusal in the same step, ADR-0097 d2), or the curator
    -- withdraws the curators' admission in the same step. One open per record.
    -- visitable (ADR-0128, #2059, ADR-0213): the model reads nothing to see at the place, from the record it read; kept or
    -- refused. Asked once in the place's lifetime (questions_visitable_once), whatever a later suggestion says.
    -- member: which region of the release does this view member name now? Opened by publishing the release that
    -- replaces the mirror, for a member naming a mirror region no region of the release holds exactly (the mirror's
    -- Zealand, a part of the release's Denmark); the member keeps its ground meanwhile, and the view's curator answers
    -- repointed by re-pointing it to a region member_offers() offers. Asked of no place: a view's question.
    -- series (#2126): may this place be a series or a cast group? Opened by the series-candidate check
    -- from one measured signal (basis), once per place and signal (questions_series_once); answered series (the
    -- curator states its shape 'none' in the same step, and its parts as part_of members when it has any: the Egyptian
    -- pyramids lose their pin in Cairo before a part arrives, and the Svanetian tower, a class item whose article reads
    -- like a sight in Svaneti, becomes the whole of Ushguli's towers and Mestia's), not_series, or same: one
    -- place with the candidate the answer names (other_place_id, Medinet Habu and the Mortuary Temple of
    -- Ramesses III, 56 m apart), which lets the two merge (places_merge_guard).
    -- outline (ADR-0146 d3, #2583): which of two sources' outlines of this place is shown? Opened by the opener for a
    -- pair the due set marks (outline_pairs()) whose agreement, recorded by record_outline_measure() (outline_agreements),
    -- is under its line (the Nazca Lines' World Heritage protected area against an OpenStreetMap outline of the lines
    -- alone), and only on a pair so measured (questions_outline_measured), once per pair of versions, so a source's new
    -- outline asks again (questions_outline_once); answered preferred (the curator ranks one of the two preferred) or own (the curator
    -- states an outline of their own). Moot by the queue once either version is superseded or a curator's outline stands.
    -- venue (#1751): where is this work shown? Opened by the works run for a work no held_at places that has
    -- candidate venues (evidence lists them; a work with none raises no card: the Khufu ship, placed nowhere by its
    -- source, is asked with the Grand Egyptian Museum among them); answered placed (the curator states held_at in the
    -- same step) or nowhere (not shown anywhere a visitor can go). A work's question, asked once in its lifetime
    -- (questions_venue_once); moot by the queue once a held_at places the work.
    -- map_reason: does a map's refusal under a reason that asks stand? (the architecture export's provisional
    -- off_field); answered kept (the reason stands, asked no more). map_flag: a node's row under a term that asks (an
    -- editor's open flag, a candidate item); answered kept (the note stays as the node's history) or resolved (the
    -- curator did what it asked, in the same step). Each names its row and goes with it; asked of no place.
    ask            varchar(10) NOT NULL CONSTRAINT questions_ask_check CHECK (ask IN ('missing', 'pair', 'pin', 'rough', 'admission', 'visitable', 'member', 'series', 'outline', 'venue',
                                                                                     'map_reason', 'map_flag')),
    place_id       int CONSTRAINT questions_place_id_fkey REFERENCES places,
    work_id        int CONSTRAINT questions_work_id_fkey REFERENCES works,   -- venue: the work asked about
    region_member_id int CONSTRAINT questions_region_member_id_fkey REFERENCES region_members ON DELETE CASCADE,   -- member
    canon_region_id  int CONSTRAINT questions_canon_region_id_fkey REFERENCES canon_regions,   -- member: the region it names
    map_value_id     int CONSTRAINT questions_map_value_id_fkey REFERENCES map_values (id) ON DELETE CASCADE,   -- map_reason
    map_node_term_id int CONSTRAINT questions_map_node_term_id_fkey REFERENCES map_node_terms ON DELETE CASCADE,   -- map_flag
    record_id      int,                              -- missing, admission, visitable: the record asked about
    -- pair: the other place; series: the candidate a "same" names, cleared with the answer by an undo
    other_place_id int CONSTRAINT questions_other_place_id_fkey REFERENCES places,
    -- pair of two works (work_id and this one): two records of one painting, which fold into one work on a curator's
    -- "same" (merge_guard), or Matisse's Dance at MoMA and Dance II at the Hermitage, which stay two
    other_work_id  int CONSTRAINT questions_other_work_id_fkey REFERENCES works,
    -- pair: what brought the two together. item: one Wikidata item (Baalbek); component_ref: one
    -- reference on two places; similar (the names' similarity), words (every word of one name in the other;
    -- evidence names the words) and near: the pairing pass, each the signal that found the pair (ADR-0120:
    -- Geghard and "Monastery of Geghard and the Upper Azat Valley" by words); replica: the replica check, a source
    -- reading the place as a copy of the other (#2581: Lascaux IV of the Lascaux cave); curator: asked from a card.
    -- series: the signal (#2126). distant_parts: parts a source states with points far from the place;
    -- second_point: a second coordinate far from the first; ensemble: an ensemble class; part_claims: catalogue places
    -- a source states as its parts; class_sight: a class item whose article reads like a sight (the Svanetian tower).
    basis          varchar(14) CONSTRAINT questions_basis_check CHECK (basis IN ('item', 'component_ref', 'similar', 'words', 'near', 'replica', 'curator',
                                                                                  'distant_parts', 'second_point', 'ensemble', 'part_claims', 'class_sight')),
    -- admission: the source's version asked about; outline: the two versions asked about, each an accepted outline of
    -- the place from another source's record; pin: the point asked about and the point, outline or line it lies far from
    version_id       int CONSTRAINT questions_version_id_fkey REFERENCES claim_versions,
    other_version_id int CONSTRAINT questions_other_version_id_fkey REFERENCES claim_versions,
    -- outline: its pair, the lower version first, which names the pair's measure (questions_outline_measured); no other
    -- ask names one
    outline_version_id       int GENERATED ALWAYS AS (CASE WHEN ask = 'outline' THEN version_id END) STORED,
    outline_other_version_id int GENERATED ALWAYS AS (CASE WHEN ask = 'outline' THEN other_version_id END) STORED,
    evidence       jsonb,                            -- printed only: the distance, the names and words compared, a work's candidate venues
    -- who asked. A run names its run; the pairing pass, a release's publishing and a curator name none (opened_by
    -- is the curator).
    opener         varchar(8) NOT NULL CONSTRAINT questions_opener_check CHECK (opener IN ('run', 'pass', 'curator', 'release')),
    opened_run_id  int CONSTRAINT questions_opened_run_id_fkey REFERENCES runs,
    opened_by      int CONSTRAINT questions_opened_by_fkey REFERENCES users ON DELETE SET NULL,
    opened_at      timestamptz NOT NULL DEFAULT now(),
    -- missing: ended (the curator states its end as a claim in the same step) or listed (still there).
    -- admission: kept or released. visitable: kept or refused.
    -- pair: same (one place: merged), part (this is a part of the other),
    -- whole (the other is a part of this), same_as_part (this is one of the other's parts), unrelated; replica (this is
    -- a copy of the other: the curator states replica_of in the same step) and original (the other is a copy of this).
    -- series: series, not_series or same. outline: preferred or own. venue: placed or nowhere.
    answer         varchar(14),
    answered_by    int CONSTRAINT questions_answered_by_fkey REFERENCES users ON DELETE SET NULL,
    answered_at    timestamptz,
    closed_at      timestamptz,                      -- answered, or moot
    -- the run whose reading made it moot: a missing record's return, a superseded admission version's run
    closed_run_id  int CONSTRAINT questions_closed_run_id_fkey REFERENCES runs,
    note           text,
    CONSTRAINT questions_record_place_fkey FOREIGN KEY (record_id, place_id) REFERENCES records (id, place_id) ON UPDATE CASCADE,
    CONSTRAINT questions_record_when_of_a_record CHECK ((ask IN ('missing', 'admission', 'visitable')) = (record_id IS NOT NULL)),
    -- a pair names the other place, or the other work, and what brought the two together; a series its signal, and
    -- the other place only with a "same"; no other ask names either
    CONSTRAINT questions_basis_fits_ask CHECK (coalesce(CASE ask
        WHEN 'pair'   THEN num_nonnulls(other_place_id, other_work_id) = 1 AND basis IN ('item', 'component_ref', 'similar', 'words', 'near', 'replica', 'curator')
        WHEN 'series' THEN basis IN ('distant_parts', 'second_point', 'ensemble', 'part_claims', 'class_sight') AND other_work_id IS NULL
                           AND (other_place_id IS NOT NULL) = coalesce(answer = 'same', false)
        ELSE other_place_id IS NULL AND other_work_id IS NULL AND basis IS NULL END, false)),
    CONSTRAINT questions_versions_named CHECK ((ask IN ('outline', 'pin')) = (version_id IS NOT NULL AND other_version_id IS NOT NULL)),
    CONSTRAINT questions_version_of_an_ask CHECK ((ask IN ('admission', 'outline', 'pin')) = (version_id IS NOT NULL)),
    -- a pair asked is a pair measured: an outline question is opened only on a measure record_outline_measure() recorded,
    -- so settle, which marks no measured pair, never marks an asked one again
    CONSTRAINT questions_outline_measured FOREIGN KEY (outline_version_id, outline_other_version_id) REFERENCES outline_agreements,
    CONSTRAINT questions_closed_by_a_run CHECK (closed_run_id IS NULL OR (closed_at IS NOT NULL AND answer IS NULL)),
    CONSTRAINT questions_two_versions CHECK (other_version_id <> version_id),
    CONSTRAINT questions_two_places CHECK (other_place_id <> place_id),
    CONSTRAINT questions_two_works CHECK (other_work_id <> work_id),
    CONSTRAINT questions_member_of_a_view CHECK ((ask IN ('member', 'venue', 'map_reason', 'map_flag') OR other_work_id IS NOT NULL) = (place_id IS NULL)
        AND (ask = 'member') = (region_member_id IS NOT NULL AND canon_region_id IS NOT NULL)),
    -- a venue question and a pair of two works name a work, and no place
    CONSTRAINT questions_venue_of_a_work CHECK ((ask = 'venue' OR other_work_id IS NOT NULL) = (work_id IS NOT NULL)),
    -- BEGIN GENERATED by scripts/db-fields.mjs from @tyr/shared/maps (asks): do not edit here
    CONSTRAINT questions_of_a_map CHECK ((ask = 'map_reason') = (map_value_id IS NOT NULL) AND (ask = 'map_flag') = (map_node_term_id IS NOT NULL)
        AND (ask NOT IN ('map_reason', 'map_flag') OR answer IS NULL OR (ask, answer) IN (('map_reason', 'kept'), ('map_flag', 'kept'), ('map_flag', 'resolved')))),
    -- END GENERATED
    CONSTRAINT questions_opened_by_a_run CHECK ((opener = 'run') = (opened_run_id IS NOT NULL)),
    -- a map's ask takes the answers questions_of_a_map lists
    CONSTRAINT questions_answer_fits_ask CHECK (answer IS NULL OR ask IN ('map_reason', 'map_flag') OR (ask, answer) IN (('missing', 'ended'), ('missing', 'listed'),
        ('pair', 'same'), ('pair', 'part'), ('pair', 'whole'), ('pair', 'same_as_part'), ('pair', 'unrelated'), ('pair', 'replica'), ('pair', 'original'),
        ('series', 'series'), ('series', 'not_series'), ('series', 'same'), ('outline', 'preferred'), ('outline', 'own'),
        ('pin', 'kept'), ('pin', 'moved'), ('rough', 'kept'), ('rough', 'moved'), ('admission', 'kept'), ('admission', 'released'),
        ('visitable', 'kept'), ('visitable', 'refused'), ('member', 'repointed'), ('venue', 'placed'), ('venue', 'nowhere'))),
    CONSTRAINT questions_answered_pair CHECK ((answer IS NULL) = (answered_at IS NULL)
        AND (answered_by IS NULL OR answered_at IS NOT NULL) AND (answer IS NULL OR closed_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS questions_missing_open ON questions (record_id) WHERE ask = 'missing' AND closed_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS questions_pair_once ON questions (least(place_id, other_place_id), greatest(place_id, other_place_id)) WHERE ask = 'pair';
CREATE UNIQUE INDEX IF NOT EXISTS questions_work_pair_once ON questions (least(work_id, other_work_id), greatest(work_id, other_work_id)) WHERE ask = 'pair' AND other_work_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS questions_pin_open ON questions (place_id) WHERE ask = 'pin' AND closed_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS questions_pin_once ON questions (least(version_id, other_version_id), greatest(version_id, other_version_id)) WHERE ask = 'pin';
CREATE UNIQUE INDEX IF NOT EXISTS questions_rough_once ON questions (place_id) WHERE ask = 'rough';
CREATE UNIQUE INDEX IF NOT EXISTS questions_admission_open ON questions (record_id) WHERE ask = 'admission' AND closed_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS questions_visitable_once ON questions (place_id) WHERE ask = 'visitable';
CREATE UNIQUE INDEX IF NOT EXISTS questions_member_open ON questions (region_member_id, canon_region_id) WHERE ask = 'member' AND closed_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS questions_series_once ON questions (place_id, basis) WHERE ask = 'series';
CREATE UNIQUE INDEX IF NOT EXISTS questions_outline_once ON questions (version_id, other_version_id) WHERE ask = 'outline';
CREATE UNIQUE INDEX IF NOT EXISTS questions_venue_once ON questions (work_id) WHERE ask = 'venue';
CREATE UNIQUE INDEX IF NOT EXISTS questions_map_value_open ON questions (map_value_id) WHERE map_value_id IS NOT NULL AND closed_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS questions_map_node_term_open ON questions (map_node_term_id) WHERE map_node_term_id IS NOT NULL AND closed_at IS NULL;
CREATE INDEX IF NOT EXISTS questions_place ON questions (place_id);
CREATE INDEX IF NOT EXISTS questions_other ON questions (other_place_id) WHERE other_place_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS questions_record ON questions (record_id, place_id) WHERE record_id IS NOT NULL;
-- settle()'s read of an admission question by the version it names (the put-back, a refusal asked once)
CREATE INDEX IF NOT EXISTS questions_version ON questions (version_id) WHERE version_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS questions_open ON questions (ask, opened_at) WHERE closed_at IS NULL;

-- The due set: the questions that follow a state and are owed to the queue, marked by the database on the write that
-- makes them due, so no writer can skip the mark, and opened or closed by the application's opener (#2634, ruling 117
-- amended). Derived state: written by the definers that mark it and by its one reader, take_due_questions(), which
-- hands the marks to the opener in the opener's own transaction, so a mark taken by a transaction that rolls back is
-- there for the next sweep, and stays until a transaction acting on it commits. One mark a subject, its last
-- direction kept (closes: the open question of the subject is moot): a term made to ask and then not, before the
-- opener ran, leaves one close. Marked by:
--   member: a release going live (release_goes_live()), for a view member naming a mirror region no region of the
--     release holds exactly (the mirror's Zealand), once for each region it names;
--   outline: settle(), for a pair of two sources' accepted outlines of a place (outline_pairs()) that no opener has
--     measured (outline_agreements), whichever write brought it, naming its two versions, the lower first: the opener
--     has record_outline_measure() record the pair's measure and asks where they agree less than its own line (the Nazca Lines' World Heritage
--     protected area against an OpenStreetMap outline of the lines alone);
--   map_reason, map_flag: a map's row entering or leaving a term that asks, or a term made to ask or not
--     (map_value_questions(), map_node_term_questions(), map_questions());
--   admission, missing: settle() (settle_memberships()), where a source's refusal takes out a membership admitted on
--     its own (the Guggenheim refused by a rule change on Art Museums' next run), naming the refusing version, its
--     record and its run, and where a reading makes an open question moot (a missing record listed again, an
--     admission version superseded), naming the run that read it.
CREATE TABLE IF NOT EXISTS questions_due (
    id               bigint GENERATED ALWAYS AS IDENTITY CONSTRAINT questions_due_pkey PRIMARY KEY,
    ask              varchar(10) NOT NULL CONSTRAINT questions_due_ask_check CHECK (ask IN ('member', 'outline', 'map_reason', 'map_flag', 'admission', 'missing')),
    closes           boolean NOT NULL DEFAULT false,
    place_id         int CONSTRAINT questions_due_place_id_fkey REFERENCES places ON DELETE CASCADE,
    record_id        int,
    version_id       int CONSTRAINT questions_due_version_id_fkey REFERENCES claim_versions,
    other_version_id int CONSTRAINT questions_due_other_version_id_fkey REFERENCES claim_versions,   -- outline: the pair's higher version
    region_member_id int CONSTRAINT questions_due_region_member_id_fkey REFERENCES region_members ON DELETE CASCADE,
    canon_region_id  int CONSTRAINT questions_due_canon_region_id_fkey REFERENCES canon_regions,
    map_value_id     int CONSTRAINT questions_due_map_value_id_fkey REFERENCES map_values (id) ON DELETE CASCADE,
    map_node_term_id int CONSTRAINT questions_due_map_node_term_id_fkey REFERENCES map_node_terms ON DELETE CASCADE,
    run_id           int CONSTRAINT questions_due_run_id_fkey REFERENCES runs,   -- opens a run's question, or closes one moot
    marked_at        timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT questions_due_record_place_fkey FOREIGN KEY (record_id, place_id) REFERENCES records (id, place_id) ON UPDATE CASCADE,
    CONSTRAINT questions_due_once UNIQUE NULLS NOT DISTINCT (ask, place_id, record_id, version_id, other_version_id, region_member_id, canon_region_id,
                                                             map_value_id, map_node_term_id),
    CONSTRAINT questions_due_subject CHECK (coalesce(CASE ask
        WHEN 'member'     THEN region_member_id IS NOT NULL AND canon_region_id IS NOT NULL AND NOT closes
        WHEN 'outline'    THEN place_id IS NOT NULL AND version_id < other_version_id AND NOT closes
        WHEN 'map_reason' THEN map_value_id IS NOT NULL
        WHEN 'map_flag'   THEN map_node_term_id IS NOT NULL
        WHEN 'admission'  THEN record_id IS NOT NULL AND version_id IS NOT NULL
        WHEN 'missing'    THEN record_id IS NOT NULL AND closes END, false)),
    -- only an outline mark names a second version
    CONSTRAINT questions_due_pair_of_an_outline CHECK ((ask = 'outline') = (other_version_id IS NOT NULL))
);
-- a record's id moving (a fold of its place) moves its marks
CREATE INDEX IF NOT EXISTS questions_due_record ON questions_due (record_id, place_id);
-- The due set's one reader: the opener, after each write path that can mark it (a run's after-step, the answer
-- dispatch, the map editor, publishing a release) and on its sweep, takes the marks of an ask (every ask with none),
-- oldest first, and opens or closes the questions they name in the same transaction. Two openers never take one mark.
CREATE OR REPLACE FUNCTION take_due_questions(p_ask text, p_limit int)
RETURNS TABLE (id bigint, ask varchar, closes boolean, place_id int, record_id int, version_id int, other_version_id int,
               region_member_id int, canon_region_id int, map_value_id int, map_node_term_id int, run_id int, marked_at timestamptz)
LANGUAGE sql AS $$
  DELETE FROM questions_due d
   WHERE d.id IN (SELECT x.id FROM questions_due x WHERE p_ask IS NULL OR x.ask = p_ask ORDER BY x.id LIMIT p_limit
                     FOR UPDATE SKIP LOCKED)
  RETURNING d.id, d.ask, d.closes, d.place_id, d.record_id, d.version_id, d.other_version_id, d.region_member_id, d.canon_region_id,
            d.map_value_id, d.map_node_term_id, d.run_id, d.marked_at
$$;

-- A candidate Wikidata item for a World Heritage component line no item records (#1272, today
-- experience_component_item_proposals), with what the match rests on: the item says it is part of the
-- site (part_of), lies near the point and is of a class the site's resolved lines are of (near), carries the line's
-- number under another variant of the inscription (numbered), or is named for a place in the line's name (toponym); the
-- item's label and point as the finder read them, the distance, the name similarity, whether the names are the same, the
-- item's national register code (a Struve Arc station's three candidates), and whether that code's group differs from the
-- group most of the site's coded candidates carry (register_disagrees: the finder reads the grouping rule, and a batch
-- confirmation of exact names leaves such a candidate to the card). A curator answers it in the queue, or the
-- catalogue does (ADR-0141): the line's only exact candidate (the line's own name at the point), whose register agrees
-- and whose item is open for no other line, is accepted by the catalogue's rule (answered_by_catalogue), and the
-- history shows it as the catalogue's (a Struve Arc station's own observatory). An accepted item becomes the line's
-- identifier; a refused one is kept, so it is never proposed again; one taken back is open again and keeps its mark
-- (taken_back_at), so neither the catalogue nor a batch confirmation takes it a second time, and a curator's later
-- answer is newer than the mark. Jev's judgement of it is a suggestion (task component_item). Writers: the World
-- Heritage run's finder opens, and accepts what the catalogue's rule accepts (acceptExactCandidates); the answer
-- dispatch answers.
CREATE TABLE IF NOT EXISTS item_candidates (
    id              int GENERATED ALWAYS AS IDENTITY CONSTRAINT item_candidates_pkey PRIMARY KEY,
    record_id       int NOT NULL CONSTRAINT item_candidates_record_id_fkey REFERENCES records,   -- the component line's record
    item            varchar(20) NOT NULL CONSTRAINT item_candidates_item_check CHECK (item ~ '^Q[1-9][0-9]*$'),
    label           text NOT NULL,
    item_point      geometry(Point, 4326),
    distance_m      int NOT NULL CONSTRAINT item_candidates_distance_m_check CHECK (distance_m >= 0),
    name_similarity real NOT NULL CONSTRAINT item_candidates_name_similarity_check CHECK (name_similarity BETWEEN 0 AND 1),
    exact           boolean NOT NULL DEFAULT false,
    basis           varchar(10) NOT NULL CONSTRAINT item_candidates_basis_check CHECK (basis IN ('part_of', 'near', 'numbered', 'toponym')),
    register_code   text,
    register_disagrees boolean NOT NULL DEFAULT false,
    opened_run_id   int CONSTRAINT item_candidates_opened_run_id_fkey REFERENCES runs,
    proposed_at     timestamptz NOT NULL DEFAULT now(),
    answer          varchar(8) CONSTRAINT item_candidates_answer_check CHECK (answer IN ('accepted', 'refused')),
    answered_by     int CONSTRAINT item_candidates_answered_by_fkey REFERENCES users ON DELETE SET NULL,
    answered_at     timestamptz,
    answered_by_catalogue boolean NOT NULL DEFAULT false,
    taken_back_at   timestamptz,
    CONSTRAINT item_candidates_record_id_item_key UNIQUE (record_id, item),
    CONSTRAINT item_candidates_answered_pair CHECK ((answer IS NULL) = (answered_at IS NULL)),
    CONSTRAINT item_candidates_taken_back_open CHECK (taken_back_at IS NULL OR answer IS NULL OR answered_at > taken_back_at),
    -- the catalogue accepts an exact candidate nothing contradicts and no one has taken back, and names no one
    CONSTRAINT item_candidates_catalogue_answer CHECK (NOT answered_by_catalogue
        OR (answer = 'accepted' AND exact AND NOT register_disagrees AND answered_by IS NULL AND taken_back_at IS NULL))
);
CREATE INDEX IF NOT EXISTS item_candidates_open ON item_candidates (record_id) WHERE answer IS NULL;

-- Every move of an identifier between subjects, so a merge, a separation and a hand-over are undone by moving the
-- same identifiers back. A move and its undo are a curator's, who is named (answered_by_a_curator()), and a merge names
-- the question whose "same" it follows. An identifier changes subject only with its move or its undo written
-- in the same transaction (identifiers_guard), so every move is in this history. Writer: the move writer, in the
-- transaction that moves identifiers; records, claims and questions follow the identifier by their keys, and nothing
-- else is written. A history: the application's role appends a move and
-- writes its undo (undone_at, undone_by), nothing else (§ 17).
CREATE TABLE IF NOT EXISTS identifier_moves (
    id            int GENERATED ALWAYS AS IDENTITY CONSTRAINT identifier_moves_pkey PRIMARY KEY,
    identifier_id int NOT NULL CONSTRAINT identifier_moves_identifier_id_fkey REFERENCES identifiers ON DELETE CASCADE,
    from_place_id int CONSTRAINT identifier_moves_from_place_id_fkey REFERENCES places,
    to_place_id   int CONSTRAINT identifier_moves_to_place_id_fkey REFERENCES places,
    from_work_id  int CONSTRAINT identifier_moves_from_work_id_fkey REFERENCES works,
    to_work_id    int CONSTRAINT identifier_moves_to_work_id_fkey REFERENCES works,
    cause         varchar(10) NOT NULL CONSTRAINT identifier_moves_cause_check CHECK (cause IN ('merge', 'separation', 'hand_over')),
    question_id   int CONSTRAINT identifier_moves_question_id_fkey REFERENCES questions,   -- the question whose "same" it follows
    moved_by      int CONSTRAINT identifier_moves_moved_by_fkey REFERENCES users ON DELETE SET NULL,
    moved_at      timestamptz NOT NULL DEFAULT now(),
    undone_at     timestamptz,
    undone_by     int CONSTRAINT identifier_moves_undone_by_fkey REFERENCES users ON DELETE SET NULL,
    CONSTRAINT identifier_moves_one_kind CHECK ((num_nonnulls(from_place_id, to_place_id) = 2 AND num_nonnulls(from_work_id, to_work_id) = 0)
                                             OR (num_nonnulls(from_place_id, to_place_id) = 0 AND num_nonnulls(from_work_id, to_work_id) = 2)
                                             -- a hand-over: a place a kind refused becomes a work held in another place
                                             OR (cause = 'hand_over' AND from_place_id IS NOT NULL AND to_work_id IS NOT NULL
                                                 AND to_place_id IS NULL AND from_work_id IS NULL)),
    CONSTRAINT identifier_moves_two_subjects CHECK (coalesce(from_place_id <> to_place_id, false) OR coalesce(from_work_id <> to_work_id, false)
                                                  OR cause = 'hand_over'),
    CONSTRAINT identifier_moves_merge_answers CHECK (cause <> 'merge' OR question_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS identifier_moves_live ON identifier_moves (from_place_id, to_place_id) WHERE undone_at IS NULL;
CREATE INDEX IF NOT EXISTS identifier_moves_identifier ON identifier_moves (identifier_id);

-- What a kind's rule refused as another place's, and the places it found the item held in, nearest first (ADR-0102
-- d1): Public art refuses Bernini's Ecstasy of Saint Teresa as inside the Cornaro chapel, then Santa Maria della
-- Vittoria, whether or not the catalogue ever held the item. A works run that admits one of those places takes the work
-- and names who handed it (d2, d3). A curator's hand-over of a place the catalogue holds is a move (identifier_moves).
-- Writer: the refusing run (services/sync/handOvers.ts), which on a complete run drops what it no longer
-- refuses this way.
CREATE TABLE IF NOT EXISTS hand_overs (
    source_id   smallint NOT NULL CONSTRAINT hand_overs_source_id_fkey REFERENCES sources,
    item        varchar(20) NOT NULL CONSTRAINT hand_overs_item_check CHECK (item ~ '^Q[1-9][0-9]*$'),
    label       text,                             -- the name the run read
    reason      text NOT NULL,                    -- the rule's refusal, as the run states it
    held_in     varchar(20)[] NOT NULL CONSTRAINT hand_overs_held_in_check
                CHECK (cardinality(held_in) > 0 AND array_to_string(held_in, ',') ~ '^Q[1-9][0-9]*(,Q[1-9][0-9]*)*$'),
    run_id      int CONSTRAINT hand_overs_run_id_fkey REFERENCES runs ON DELETE SET NULL,
    recorded_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT hand_overs_pkey PRIMARY KEY (source_id, item)
);
CREATE INDEX IF NOT EXISTS hand_overs_held_in ON hand_overs USING gin (held_in);   -- the works run: what its venue holds


-- A curator who set a run's items aside on the review page (today curator_queue_set_aside). Writer: the review page.
CREATE TABLE IF NOT EXISTS queue_set_aside (
    user_id    int NOT NULL CONSTRAINT queue_set_aside_user_id_fkey REFERENCES users ON DELETE CASCADE,
    run_id     int NOT NULL CONSTRAINT queue_set_aside_run_id_fkey REFERENCES runs ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT queue_set_aside_pkey PRIMARY KEY (user_id, run_id)
);

-- What a person or the catalogue did (ADR-0040 d7; today experience_curation_log): append-only, typed filter
-- columns, details printed. The acts, the reason codes and the acts a curator's row carries a reason for are the
-- model's own, declared in @tyr/shared/curationLog (CURATION_LOG_ACTS, CURATION_REASON_CODES, REASON_REQUIRED_ACTS)
-- and emitted below by scripts/db-fields.mjs (ADR-0065): an act on a record, a statement, a question or an identifier,
-- never today's CURATION_LOG_ACTIONS of a column's edit. An answer is one act: question_answered names its question
-- (which names its ask: a missing record, a pair, a pin, a series, a venue), candidate_answered its item candidate,
-- and the take-back of either is an undone naming it. A correction of a work is stated as a place's is (work_id), a
-- crowding override is a statement of the crowding, an overlap answered is a rank, and a merge taken back is an
-- undone naming the merged act. The catalogue's own acts (an exact item candidate it accepts, ADR-0141) are actor
-- catalogue and name no one.
-- Writer: the curation log writer, in the step it logs. The application's role appends a row and writes an undo's
-- undone_seen_at, nothing else (its grants, § 17): no statement of the backend rewrites or deletes an act.
CREATE TABLE IF NOT EXISTS curation_log (
    id           int GENERATED ALWAYS AS IDENTITY CONSTRAINT curation_log_pkey PRIMARY KEY,
    at           timestamptz NOT NULL DEFAULT now(),
    actor        varchar(10) NOT NULL DEFAULT 'curator' CONSTRAINT curation_log_actor_check CHECK (actor IN ('curator', 'catalogue', 'model')),
    user_id      int CONSTRAINT curation_log_user_id_fkey REFERENCES users ON DELETE SET NULL,   -- "a deleted account"
    -- BEGIN GENERATED by scripts/db-fields.mjs from @tyr/shared/curationLog (acts): do not edit here
    act          varchar(24) NOT NULL CONSTRAINT curation_log_act_check CHECK (act IN (
                 'arrival_accepted', 'arrival_refused', 'version_accepted', 'version_refused', 'stated', 'withdrew',
                 'ranked', 'question_answered', 'candidate_answered', 'merged', 'separated', 'handed_over',
                 'region_answered', 'cycle_answered', 'undone', 'identifier_settled', 'ticks_moved')),
    -- END GENERATED
    place_id     int CONSTRAINT curation_log_place_id_fkey REFERENCES places,
    work_id      int CONSTRAINT curation_log_work_id_fkey REFERENCES works,
    other_place_id int CONSTRAINT curation_log_other_place_id_fkey REFERENCES places,   -- the whole, the survivor, the pair
    record_id    int CONSTRAINT curation_log_record_id_fkey REFERENCES records,
    claim_id     int CONSTRAINT curation_log_claim_id_fkey REFERENCES claims,
    version_id   int CONSTRAINT curation_log_version_id_fkey REFERENCES claim_versions,
    question_id  int CONSTRAINT curation_log_question_id_fkey REFERENCES questions,
    item_candidate_id int CONSTRAINT curation_log_item_candidate_id_fkey REFERENCES item_candidates,
    kind_id      smallint CONSTRAINT curation_log_kind_id_fkey REFERENCES kinds,
    -- the region open when acting, by its key: a view's region or a canon region
    region_key_id int CONSTRAINT curation_log_region_key_id_fkey REFERENCES region_keys ON DELETE SET NULL,
    -- the field stated or withdrawn, under its name of the time (ADR-0040 d7: never migrated, so a field the registry
    -- renames or retires leaves the act as it was): what tells a part added from the Parts section from any other
    -- statement
    field        varchar(40),
    -- the scope of an act one click made over many rows, at most one (curation_log_one_scope): run_id, a run's bulk
    -- publish (everything the run brought, released at once), a key with no delete action, so no delete of the run
    -- turns the act into one that reads as considered; batch_id, one batch call's rows (one answer over a selection
    -- of many on the review page, or a publish of everything waiting across runs). A considered act carries neither,
    -- and the run a row answers is read through what it names (its record's, version's or question's run)
    run_id       int CONSTRAINT curation_log_run_id_fkey REFERENCES runs,
    batch_id     uuid,
    -- BEGIN GENERATED by scripts/db-fields.mjs from @tyr/shared/curationLog (reason codes): do not edit here
    reason_code  varchar(20) CONSTRAINT curation_log_reason_code_check CHECK (reason_code IN (
                 'not-this-kind', 'not-worth-a-visit', 'not-one-place', 'wrong-place', 'duplicate', 'source-text',
                 'missing-from-rule', 'never-gone', 'never-built', 'rebuilt', 'other')),
    -- END GENERATED
    reason_text  text,
    -- an admission question's answer: whether the curator's word holds on later runs (a remembered put-back, a card's
    -- confirmation) or for now (a batch answer, an unremembered put-back), ADR-0067 d2, ADR-0097 d3
    pinned       boolean,
    undoes_id    int CONSTRAINT curation_log_undoes_id_fkey REFERENCES curation_log ON DELETE SET NULL,
    -- when the curator whose act this undoes read it; NULL while unread
    undone_seen_at timestamptz,
    details      jsonb,
    CONSTRAINT curation_log_curator_names_user CHECK (actor = 'curator' OR user_id IS NULL),
    CONSTRAINT curation_log_reason_text_with_code CHECK (reason_text IS NULL OR reason_code IS NOT NULL),
    CONSTRAINT curation_log_one_scope CHECK (batch_id IS NULL OR run_id IS NULL),
    CONSTRAINT curation_log_pinned_on_an_answer CHECK (pinned IS NULL OR question_id IS NOT NULL),
    CONSTRAINT curation_log_seen_on_undo CHECK (undone_seen_at IS NULL OR act = 'undone'),
    CONSTRAINT curation_log_answer_names_it CHECK ((act <> 'question_answered' OR question_id IS NOT NULL)
        AND (act <> 'candidate_answered' OR item_candidate_id IS NOT NULL)),
    -- a part added to or taken out of its whole from the Parts section takes no code (immediate with Undo,
    -- an optional reason); every other refusal, withdrawal, statement (an override, a work's correction, a crowding
    -- pin), rank, word on an identifier or undo carries one. An acceptance takes none, and nor does
    -- an answer to a question, a candidate, a gone region or a cycle: the answer, from its ask's closed list, is its why
    -- (a pin kept, a pair "same"), and a merge, a separation or a hand-over follows such an answer or the curator's
    -- statement it moves
    -- BEGIN GENERATED by scripts/db-fields.mjs from @tyr/shared/curationLog (acts that need a reason): do not edit here
    CONSTRAINT curation_log_reason_required CHECK (actor <> 'curator' OR reason_code IS NOT NULL
        OR (act IN ('stated', 'withdrew') AND field = 'part_of' AND other_place_id IS NOT NULL)
        OR act NOT IN ('arrival_refused', 'version_refused', 'withdrew', 'stated', 'ranked', 'undone', 'identifier_settled'))
    -- END GENERATED
);
CREATE INDEX IF NOT EXISTS curation_log_place ON curation_log (place_id, at DESC);
CREATE INDEX IF NOT EXISTS curation_log_user ON curation_log (user_id, at DESC);
-- what one batch call or one run's bulk publish did, read back as one act
CREATE INDEX IF NOT EXISTS curation_log_batch ON curation_log (batch_id) WHERE batch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS curation_log_run ON curation_log (run_id) WHERE run_id IS NOT NULL;
-- the acts taken with a region open: what a key writer reads before it deletes a key, and the key's delete checks
CREATE INDEX IF NOT EXISTS curation_log_region_key ON curation_log (region_key_id) WHERE region_key_id IS NOT NULL;
-- an act is undone once
CREATE UNIQUE INDEX IF NOT EXISTS curation_log_undone_once ON curation_log (undoes_id) WHERE undoes_id IS NOT NULL;


