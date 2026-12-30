-- What a place in a kind shows (#3350, #3549, ADR-0287): its name, subtitle, picture with its credit,
-- coordinate, Wikipedia article, website and makers, derived from what is accepted of its sources (accepted_* on
-- source_records) by an order of the sources per field. The same accepted readings give the same
-- place whatever order the runs went in: Cologne Cathedral reads "Cologne Cathedral", as the World
-- Heritage list has it, whether its Places of worship record came before the list's or after.
-- A curator's claim on a field stands over all of it, and a curator's choice of a source over the
-- order. A part no kind holds a record of is named and placed for its line instead (partFollowsSql,
-- backend/src/db/partFieldsWriter.ts). The two divide the parts by one test, whether a record in a
-- kind exists (placeHoldsKindSql), refused, missing or unread ones included: a part whose one kind
-- turned it down is not followed there, so its line names it here. No table is created here.

-- What a record's source says of the place's own website, and what of that is accepted, beside the five
-- fields of its view in 01-schema.sql. Two sources that name different websites ask no curator: the
-- order of the sources decides, so the website is no field of the sources card or of a curator's choice.
ALTER TABLE source_records ADD COLUMN IF NOT EXISTS reported_website TEXT;
ALTER TABLE source_records ADD COLUMN IF NOT EXISTS accepted_website TEXT;
COMMENT ON COLUMN source_records.reported_website IS 'The website of the place this record''s source last reported (#3549), the shape of metadata.website: Wikidata''s official website (P856) in every source that reads an item. NULL where the source gives none, as the World Heritage list does; a component''s record holds the one of its Wikidata item, read by the World Heritage run or by a record in a kind (#3650).';
COMMENT ON COLUMN source_records.accepted_website IS 'The website of this record''s source that is accepted (ADR-0287), beside reported_website as accepted_name is beside reported_name.';

-- Class (b): whether the World Heritage list still gives the place part as a component of the site
-- whole: source 10's record of a part in its whole, a component relation behind it, and the site's
-- own record listed, admitted and read. The rule placeViewsSql (backend/src/db/sourceViews.ts) asks of
-- the sources card's component views, less a site nobody has read.
CREATE OR REPLACE FUNCTION listed_in_its_site(part integer, whole integer, source integer) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT source = 10 AND whole <> part
     AND EXISTS (SELECT 1 FROM experience_parts p WHERE p.part_id = part AND p.whole_id = whole AND p.reason = 'component')
     AND EXISTS (SELECT 1 FROM source_records w
                  WHERE w.experience_id = whole AND w.source_id = 1 AND w.missing_since IS NULL
                    AND w.source_membership = 'present' AND w.admission <> 'refused' AND w.curation_state <> 'pending')
$$;

-- Class (b): a record in a kind that admits the place and a reader is shown.
CREATE OR REPLACE FUNCTION read_in_its_kind(rec source_records) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT (rec).kind_id IS NOT NULL AND (rec).admission <> 'refused' AND (rec).curation_state <> 'pending'
$$;

-- Class (b): the records of a place, brought in place of the one it would leave, each with whether the
-- World Heritage list gives the place as a component of the site it names (listed_in_its_site()).
CREATE OR REPLACE FUNCTION records_with(place integer, brought source_records)
RETURNS TABLE (rec source_records, in_its_site boolean)
LANGUAGE sql STABLE AS $$
  SELECT held.rec, (held.rec).kind_id IS NULL AND (held.rec).missing_since IS NULL AND (held.rec).curation_state <> 'pending'
                   AND listed_in_its_site(place, (held.rec).whole_id, (held.rec).source_id)
    FROM (SELECT r AS rec FROM source_records r WHERE r.experience_id = place AND r.id IS DISTINCT FROM (brought).id
          UNION ALL
          SELECT brought WHERE (brought).source_id IS NOT NULL) held
$$;

-- Class (b): what a record reads of a record a run brings (ADR-0085), as acceptReadings and
-- writeItemReadings write it (backend/src/db/): one in a kind under the same Wikidata item all of it
-- ('record'), a component's record under that item its subtitle, picture, article and website ('item'), once a
-- reader is shown the item's record (item_offered). Null where it reads another thing.
CREATE OR REPLACE FUNCTION reads_of_brought(rec source_records, brought source_records, item_offered boolean) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN (rec).kind_id IS NOT NULL
              THEN CASE WHEN (brought).kind_id IS NOT NULL AND (rec).external_id = (brought).external_id THEN 'record' END
              WHEN (brought).kind_id IS NULL
              THEN CASE WHEN (rec).wikidata_items = (brought).wikidata_items THEN 'item' END
              WHEN item_offered AND (brought).external_id = ANY ((rec).wikidata_items) THEN 'item' END
$$;

-- Class (b): whether a record counts towards what its place shows (ADR-0287 decision 3): its source
-- still lists it and its kind admits it, and a reader is shown it, or it is a line of a site that counts
-- the same way (in_its_site). On a place no reader is shown yet (offered), the records waiting for a
-- curator count: there is nothing to protect, and a curator reviews the newest state (ADR-0037 decision 1).
CREATE OR REPLACE FUNCTION record_counts(rec source_records, in_its_site boolean, offered boolean) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT (rec).missing_since IS NULL AND (rec).source_membership = 'present' AND (rec).admission <> 'refused'
     AND CASE WHEN (rec).kind_id IS NOT NULL THEN (rec).curation_state <> 'pending' OR NOT offered ELSE in_its_site END
$$;

-- Class (b): what a record says of a field: what is accepted of it, or, where a curator claimed the
-- field and so refused the rest, what the source last reported, which still says which source would be
-- asked about. An empty text says nothing.
CREATE OR REPLACE FUNCTION said_of_field(accepted text, reported text, claims varchar[], claim text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT nullif(coalesce(accepted, CASE WHEN claim = ANY (claims) THEN reported END), '')
$$;

-- Class (b): the field, where a record reports a value of it and says none (said_of_field()).
CREATE OR REPLACE FUNCTION waits_in_field(field text, said text, reported text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN said IS NULL AND reported <> '' THEN field END
$$;

-- Class (b): what a record says of who made the place, as said_of_field() says it of a text: a list that
-- names nobody says nothing.
CREATE OR REPLACE FUNCTION said_of_makers(accepted jsonb, reported jsonb, claims varchar[]) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT nullif(coalesce(accepted, CASE WHEN 'makers' = ANY (claims) THEN reported END), '[]')
$$;

-- The two that answer a column per field are dropped first: CREATE OR REPLACE gives a function no other column.
-- With them goes said_of_website(), which nothing calls: a component's record says its website as it says its article.
DROP FUNCTION IF EXISTS counted_views(integer, source_records);
DROP FUNCTION IF EXISTS shown_reading(integer, source_records);
DROP FUNCTION IF EXISTS said_of_website(source_records, source_records, text[], varchar[]);

-- Class (b): the records of a place that count towards what it shows (record_counts()), each with what
-- it says of the fields it shows (said_of_field()): a record in a kind, and a part's record of World
-- Heritage components. A record nothing is accepted of speaks only of the fields a curator claimed. A
-- picture comes with the credit of the reading that gave it.
-- brought, where given, is a record as a run would leave it, read in place of the stored one: the
-- form in which a run asks what the place would show if what it brings were accepted. What it reads of
-- a Wikidata item, every record of the item reads (reads_of_brought()), but for the makers where the run
-- read none (Art Museums): what was accepted of them stands. waiting names the fields a
-- record reports a value of and has none accepted of. Where one record of an item reports none, the
-- item was read without it and that is what was accepted: another record of it, read before, still
-- carries the old value and waits for nobody. Nor does a component's record wait with a website where a
-- published record in a kind reads its item (kind_items): that record decides it, one it reads none of included.
CREATE FUNCTION counted_views(place integer, brought source_records DEFAULT NULL)
RETURNS TABLE (record_id integer, kind_id integer, source_id integer, whole_id integer, external_id text,
               priority integer, name text, subtitle text, image_url text, image_credit jsonb,
               location geometry, wikipedia_url text, website text, makers jsonb, waiting text[])
LANGUAGE sql STABLE AS $$
  WITH records AS MATERIALIZED (
    SELECT held.rec, held.in_its_site FROM records_with(place, brought) held
  ),
  place_is AS MATERIALIZED (
    SELECT bool_or((rec).kind_id IS NOT NULL) AS in_a_kind,
           array_agg((rec).external_id::text) FILTER (WHERE read_in_its_kind(rec)) AS kind_items,
           bool_or(coalesce(in_its_site, false) OR read_in_its_kind(rec)) AS offered,
           bool_or(read_in_its_kind(rec) AND (rec).external_id = (brought).external_id) AS item_offered
      FROM records
  ),
  read AS (
    SELECT rec, (rec).kind_id IS NULL AND coalesce((rec).wikidata_items && place_is.kind_items, false) AS kind_decides,
           CASE WHEN of_brought.reads = 'record' THEN brought ELSE rec END AS own,
           CASE WHEN of_brought.reads IS NOT NULL THEN brought ELSE rec END AS item,
           CASE WHEN of_brought.reads = 'record' AND (brought).reported_makers IS NOT NULL THEN brought ELSE rec END AS made
      FROM records CROSS JOIN place_is
     CROSS JOIN LATERAL (SELECT reads_of_brought(rec, brought, place_is.item_offered) AS reads) of_brought
     WHERE place_is.in_a_kind AND record_counts(rec, in_its_site, place_is.offered)
  )
  SELECT (rec).id, (rec).kind_id, (rec).source_id, (rec).whole_id, (rec).external_id::text, s.display_priority,
         v.name, v.subtitle, v.image_url,
         CASE WHEN v.image_url IS NULL THEN NULL
              WHEN (item).accepted_image_url IS NULL THEN (item).reported_image_credit ELSE (item).accepted_image_credit END,
         v.location, v.wikipedia_url, v.website, v.makers,
         array_remove(ARRAY[
           waits_in_field('subtitle', v.subtitle, min(coalesce((item).reported_subtitle, '')) OVER same_item),
           waits_in_field('imageUrl', v.image_url, min(coalesce((item).reported_image_url, '')) OVER same_item),
           waits_in_field('wikipediaUrl', v.wikipedia_url, min(coalesce((item).reported_wikipedia_url, '')) OVER same_item),
           CASE WHEN NOT kind_decides THEN waits_in_field('website', v.website, min(coalesce((item).reported_website, '')) OVER same_item) END,
           waits_in_field('makers', v.makers::text, min(coalesce((made).reported_makers ->> 0, '')) FILTER (WHERE (made).reported_makers IS NOT NULL) OVER same_item)], NULL)
    FROM read
    JOIN experience_sources s ON s.id = (rec).source_id
    JOIN experiences e ON e.id = place
   CROSS JOIN LATERAL (
     SELECT said_of_field((own).accepted_name, (own).reported_name, e.curated_fields, 'name') AS name,
            said_of_field((item).accepted_subtitle, (item).reported_subtitle, e.curated_fields, 'subtitle') AS subtitle,
            said_of_field((item).accepted_image_url, (item).reported_image_url, e.curated_fields, 'image_url') AS image_url,
            coalesce((own).accepted_location, CASE WHEN 'location' = ANY (e.curated_fields) THEN (own).reported_location END) AS location,
            said_of_field((item).accepted_wikipedia_url, (item).reported_wikipedia_url, e.curated_fields, 'metadata.wikipediaUrl')
              AS wikipedia_url,
            said_of_field((item).accepted_website, (item).reported_website, e.curated_fields, 'metadata.website') AS website,
            said_of_makers((made).accepted_makers, (made).reported_makers, e.curated_fields) AS makers) v
   WHERE coalesce((own).accepted_name, (item).accepted_subtitle, (item).accepted_image_url, (item).accepted_wikipedia_url,
                  v.name, v.subtitle, v.image_url, v.wikipedia_url, v.website) IS NOT NULL
      OR v.location IS NOT NULL OR v.makers IS NOT NULL
  WINDOW same_item AS (PARTITION BY (rec).external_id, (rec).kind_id IS NULL)
$$;

-- Class (b): the value of a view field, named by its word, as the text a curator's answer records it in
-- (viewValueSql, backend/src/db/sourceViews.ts): a coordinate as its WKT.
CREATE OR REPLACE FUNCTION value_of_field(field text, name text, subtitle text, image_url text, location geometry, wikipedia_url text)
RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE field WHEN 'name' THEN name WHEN 'subtitle' THEN subtitle WHEN 'imageUrl' THEN image_url
                    WHEN 'location' THEN ST_AsText(location) WHEN 'wikipediaUrl' THEN wikipedia_url END
$$;

-- Class (b): whether a source of a place has come to give a field a value that answered, the views a
-- curator's answer recorded by record id, does not hold: it reports another one, or is a source that
-- arrived since, and that value is accepted. One that waits for a curator changes nothing yet. A
-- component's record gives the name and the coordinate alone, as placeViewsSql reads it.
CREATE OR REPLACE FUNCTION answered_otherwise(place integer, field text, answered jsonb, brought source_records) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM records_with(place, brought) held
     CROSS JOIN LATERAL (SELECT
       value_of_field(field, (rec).reported_name, (rec).reported_subtitle, (rec).reported_image_url, (rec).reported_location,
                      (rec).reported_wikipedia_url) AS reported,
       value_of_field(field, (rec).accepted_name, (rec).accepted_subtitle, (rec).accepted_image_url, (rec).accepted_location,
                      (rec).accepted_wikipedia_url) AS accepted) gives
     WHERE record_counts(rec, in_its_site, false) AND ((rec).kind_id IS NOT NULL OR field IN ('name', 'location'))
       AND gives.reported <> '' AND gives.accepted = gives.reported
       AND answered ->> (rec).id::text IS DISTINCT FROM gives.reported)
$$;

-- Class (b): the fields of a place that keep the value it holds, as a curator answered. One is a
-- choice that names no source: what readers saw was no source's value, and stays until one of the
-- sources gives something the answer did not weigh (answered_otherwise(), over the record brought as
-- a run would leave it). A choice whose record was deleted names none either, and is told apart by the value the
-- place holds: one a recorded view gave was a source's, as openViewFieldsSql
-- (backend/src/db/sourceViews.ts) reads the same row. The other is a choice of a record that still
-- waits for a curator and does not count yet: its value was written as it was chosen, and is the
-- record's to give once it is published.
CREATE OR REPLACE FUNCTION kept_as_held(place integer, brought source_records DEFAULT NULL) RETURNS text[]
LANGUAGE sql STABLE AS $$
  SELECT coalesce(array_agg(c.field::text), '{}')
    FROM experience_view_choices c JOIN experiences e ON e.id = c.experience_id
   WHERE c.experience_id = place
     AND CASE WHEN c.chosen_membership_id IS NULL THEN NOT EXISTS (
                SELECT 1 FROM jsonb_each_text(c.views) gave
                 WHERE gave.value = value_of_field(c.field, e.name, e.subtitle, e.image_url, e.location, e.metadata ->> 'wikipediaUrl'))
                AND NOT answered_otherwise(place, c.field, c.views, brought)
              ELSE EXISTS (
                SELECT 1 FROM source_records r
                 WHERE r.id = c.chosen_membership_id AND r.experience_id = place AND r.curation_state = 'pending' AND r.admission <> 'refused'
                   AND r.missing_since IS NULL AND r.source_membership = 'present'
                   AND NOT EXISTS (SELECT 1 FROM counted_views(place) v WHERE v.record_id = r.id)) END
$$;

-- Class (b): whether a place keeps the value it holds of a field: a curator's answer keeps it
-- (kept_as_held()), or no source gives one while one of them reports a value that waits.
CREATE OR REPLACE FUNCTION keeps_field(field text, kept text[], given text, waits boolean) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT field = ANY (kept) OR given IS NULL AND waits
$$;

-- Class (b): the text a place shows of a field: the one it holds where it keeps that (keeps_field()),
-- else the one its sources give.
CREATE OR REPLACE FUNCTION given_or_held(field text, kept text[], given text, waits boolean, held text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN keeps_field(field, kept, given, waits) THEN nullif(held, '') ELSE given END
$$;

-- Class (b): the makers a place shows, whole and from one source: the ones it holds where it keeps them
-- (keeps_field()), else the ones its sources give, or nobody.
CREATE OR REPLACE FUNCTION makers_given_or_held(place integer, kept text[], given jsonb, waits boolean) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN keeps_field('makers', kept, given::text, waits) THEN makers_of_place(place) ELSE coalesce(given, '[]') END
$$;

-- Class (b): the point a place's own outline is tested against beside the first of points, where the
-- place would stand: the list's, or the next one where the first is the list's, or the list gives none.
CREATE OR REPLACE FUNCTION tested_beside(points geometry[], listed geometry) RETURNS geometry
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN listed IS NULL OR ST_OrderingEquals(points[1], listed) THEN points[2] ELSE listed END
$$;

-- Class (b): what the counted records make a place show (ADR-0287 decisions 3 and 4), a curator's
-- claims left out: the writer keeps those. Per field the source a curator chose
-- (experience_view_choices), else the first of the field's order that gives a value, else the older
-- record. The World Heritage list (source 1) comes first for a name, a subtitle, an article, a
-- website and the makers and last for a picture; its line of a part (source 10) names the part only where no kind does. A
-- coordinate of another source comes before the list's within 3 km of the list's point and after it
-- beyond: Maijishan stands where Wikidata puts it, 304 m from the list's point; Trelleborg in Denmark,
-- whose record carries the item of the Trelleborg in Sweden, where the list does, 119 km away. The
-- coordinate is then stood on the place's own outline (place_stands_at(), tested_beside(), ADR-0244, ADR-0352),
-- and on_outline says the outline decided it. One of a source a curator chose is not: the answer names whose point is
-- right, and the outline would give the place back to the other source's. A field a curator's answer keeps is the place's own, and so is one that
-- waits (keeps_field()); a name or a coordinate no source gives always stays, another is empty.
-- No row where no record counts: the place keeps what it shows.
-- The order of the website and of the makers is the one a field without one of its own has, not one a
-- measurement gave: no source but Wikidata states either yet (#3549).
CREATE FUNCTION shown_reading(place integer, brought source_records DEFAULT NULL)
RETURNS TABLE (name text, subtitle text, image_url text, image_credit jsonb, location geometry,
               on_outline boolean, wikipedia_url text, website text, makers jsonb)
LANGUAGE sql STABLE AS $$
  WITH views AS MATERIALIZED (
    SELECT v.*, (SELECT array_agg(c.field::text) FROM experience_view_choices c
                  WHERE c.experience_id = place AND c.chosen_membership_id = v.record_id) AS chosen
      FROM counted_views(place, brought) v
  ),
  listed AS (
    SELECT v.location AS point FROM views v
     WHERE v.source_id IN (1, 10) AND v.location IS NOT NULL
     ORDER BY v.priority, v.record_id LIMIT 1
  ),
  ranked AS (
    SELECT v.*, coalesce('name' = ANY (v.chosen), false) AS name_chosen,
           CASE WHEN v.kind_id IS NOT NULL THEN v.name
                WHEN v.name IS NOT NULL THEN component_part_name_apart(
                  component_part_name(v.name, coalesce(v.wikipedia_url, e.metadata ->> 'wikipediaUrl'), v.external_id, whole.name),
                  place, whole.id) END AS called,
           CASE WHEN 'location' = ANY (v.chosen) THEN 0
                WHEN v.source_id IN (1, 10) THEN 2
                WHEN ST_DistanceSphere(v.location, listed.point) > 3000 THEN 3 ELSE 1 END AS location_rank
      FROM views v
      JOIN experiences e ON e.id = place
      LEFT JOIN experiences whole ON whole.id = v.whole_id AND v.kind_id IS NULL
      LEFT JOIN listed ON true
  ),
  best AS (
    SELECT (array_agg(r.called ORDER BY r.name_chosen DESC, r.kind_id IS NULL, r.source_id <> 1, r.priority, r.record_id)
              FILTER (WHERE r.called IS NOT NULL))[1] AS name,
           (array_agg(r.subtitle ORDER BY coalesce('subtitle' = ANY (r.chosen), false) DESC, r.source_id <> 1, r.priority, r.record_id)
              FILTER (WHERE r.subtitle IS NOT NULL))[1] AS subtitle,
           (array_agg(jsonb_build_object('url', r.image_url, 'credit', r.image_credit)
                      ORDER BY coalesce('imageUrl' = ANY (r.chosen), false) DESC, r.source_id = 1, r.priority, r.record_id)
              FILTER (WHERE r.image_url IS NOT NULL))[1] AS picture,
           (array_agg(r.wikipedia_url ORDER BY coalesce('wikipediaUrl' = ANY (r.chosen), false) DESC, r.source_id <> 1, r.priority, r.record_id)
              FILTER (WHERE r.wikipedia_url IS NOT NULL))[1] AS article,
           (array_agg(r.website ORDER BY r.source_id <> 1, r.priority, r.record_id) FILTER (WHERE r.website IS NOT NULL))[1] AS website,
           (array_agg(r.makers ORDER BY r.source_id <> 1, r.priority, r.record_id) FILTER (WHERE r.makers IS NOT NULL))[1] AS makers,
           array_agg(r.location ORDER BY r.location_rank, r.priority, r.record_id) FILTER (WHERE r.location IS NOT NULL) AS points,
           min(r.location_rank) FILTER (WHERE r.location IS NOT NULL) AS point_rank,
           bool_or('subtitle' = ANY (r.waiting)) AS subtitle_waits,
           bool_or('imageUrl' = ANY (r.waiting)) AS picture_waits,
           bool_or('wikipediaUrl' = ANY (r.waiting)) AS article_waits,
           bool_or('website' = ANY (r.waiting)) AS website_waits,
           bool_or('makers' = ANY (r.waiting)) AS makers_wait
      FROM ranked r HAVING count(*) > 0
  )
  SELECT CASE WHEN 'name' = ANY (kept) THEN e.name ELSE coalesce(b.name, e.name) END,
         given_or_held('subtitle', kept, b.subtitle, b.subtitle_waits, e.subtitle),
         CASE WHEN held.picture THEN nullif(e.image_url, '') ELSE b.picture ->> 'url' END,
         nullif(CASE WHEN held.picture THEN e.metadata -> 'imageCredit' ELSE b.picture -> 'credit' END, 'null'::jsonb),
         CASE WHEN 'location' = ANY (kept) THEN e.location ELSE coalesce(stood.point, b.points[1], e.location) END,
         coalesce(stood.stands, false) AND NOT 'location' = ANY (kept),
         given_or_held('wikipediaUrl', kept, b.article, b.article_waits, e.metadata ->> 'wikipediaUrl'),
         given_or_held('website', kept, b.website, b.website_waits, e.metadata ->> 'website'),
         makers_given_or_held(place, kept, b.makers, b.makers_wait)
    FROM best b
    JOIN experiences e ON e.id = place
   CROSS JOIN kept_as_held(place, brought) kept
   CROSS JOIN LATERAL (SELECT keeps_field('imageUrl', kept, b.picture ->> 'url', b.picture_waits) AS picture) held
   LEFT JOIN listed ON true
   LEFT JOIN LATERAL place_stands_at(place, b.points[1], tested_beside(b.points, listed.point)) stood ON b.point_rank IS DISTINCT FROM 0
$$;

-- Class (b): a value under its metadata key, or nothing where there is none.
CREATE OR REPLACE FUNCTION under_key(key text, value jsonb) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN value IS NULL THEN '{}'::jsonb ELSE jsonb_build_object(key, value) END
$$;

-- Class (b): writes each place's makers whole from lists, an object of them by the place's id, for
-- settle_shown_values(), which holds the places' locks and names only the lists that differ.
CREATE OR REPLACE FUNCTION write_shown_makers(lists jsonb) RETURNS void
LANGUAGE sql AS $$
  DELETE FROM experience_makers m USING jsonb_object_keys(lists) changed(id) WHERE m.experience_id = changed.id::integer;
  INSERT INTO experience_makers (experience_id, ordinal, maker_item, maker_label, role, maker_article_url, attributed)
  SELECT changed.id::integer, m.place - 1, m.maker ->> 'item', m.maker ->> 'label', m.maker ->> 'role', m.maker ->> 'article',
         coalesce((m.maker ->> 'attributed')::boolean, false)
    FROM jsonb_each(lists) changed(id, makers) CROSS JOIN LATERAL jsonb_array_elements(changed.makers) WITH ORDINALITY m(maker, place);
$$;

-- Class (b): the website a place in no kind shows (#3650): the one accepted of its component's Wikidata
-- item, held where the item reports one that waits, as given_or_held() says it. Of a part of several
-- sites the record its list still gives answers first, then the one whose item a curator chose, then
-- one that gives a website, then the older.
CREATE OR REPLACE FUNCTION website_of_item(place integer, held text) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT (SELECT given_or_held('website', '{}', nullif(r.accepted_website, ''), r.reported_website <> '', held)
            FROM source_records r
           WHERE r.experience_id = place AND r.source_id = 10 AND r.whole_id <> place
           ORDER BY r.missing_since IS NULL DESC, 'wikidata_items' = ANY (r.curated_fields) DESC,
                    coalesce(r.accepted_website, '') = '', r.id
           LIMIT 1)
$$;

-- Class (b): takes the makers off each of places whose last kind left it, and has it show the website of its
-- component's item (website_of_item()), or none, but for one a curator claimed: its line gives neither, as
-- it gives no address (address_of_records()). Such a place holds records and none in a kind. One with no
-- record at all keeps both: a merge has emptied it, and the undo brings its records back.
CREATE OR REPLACE FUNCTION clear_left_by_kinds(places integer[]) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  bereft integer[] := ARRAY(SELECT r.experience_id FROM source_records r WHERE r.experience_id = ANY (places)
                             GROUP BY r.experience_id HAVING bool_and(r.kind_id IS NULL));
BEGIN
  IF bereft <> '{}' THEN
    UPDATE experiences e
       SET metadata = coalesce(e.metadata, '{}'::jsonb) - 'website' || under_key('website', to_jsonb(website_of_item(e.id, e.metadata ->> 'website'))),
           updated_at = now()
     WHERE e.id = ANY (bereft) AND NOT 'metadata.website' = ANY (e.curated_fields)
       AND nullif(e.metadata ->> 'website', '') IS DISTINCT FROM website_of_item(e.id, e.metadata ->> 'website');
    DELETE FROM experience_makers m USING experiences e
     WHERE e.id = m.experience_id AND e.id = ANY (bereft) AND NOT 'makers' = ANY (e.curated_fields);
  END IF;
END;
$$;

-- Class (b): each place of movers stands at its point of points, the one shown_reading() gives it, for
-- settle_shown_values(), which holds the places' locks: not a record shown by its parts, and not a place
-- its own outline or line stands for.
CREATE OR REPLACE FUNCTION move_to_shown_points(movers integer[], points geometry[]) RETURNS void
LANGUAGE sql AS $$
  UPDATE experiences e
     SET location = shown.point, updated_at = now()
    FROM unnest(movers, points) shown(id, point)
   WHERE e.id = shown.id
     AND NOT (e.shape = 'none' AND (e.shape_pinned_at IS NOT NULL OR e.class_item IS NOT NULL
                                    OR EXISTS (SELECT 1 FROM experience_parts held WHERE held.whole_id = e.id)))
     AND NOT (e.location IS NULL AND ground_is_own(e.shape, e.boundary, e.path, e.curated_fields, shown.point));
$$;

-- Class (b): each place of places shows what shown_reading() makes of its records (ADR-0287
-- decision 7), the one writer of a derived value: written only where it differs, and never over a
-- field a curator claimed. The places are locked first, a whole before its parts and then by id, the
-- order every writer locks them in (placeLockOrderSql, backend/src/db/locks.ts), so each is read as
-- committed.
-- The coordinate is written apart (move_to_shown_points()), since a write of it has place_ground()
-- settle the shape again.
-- A part whose last kind left it is named and pictured for its line, and shows the website of its item
-- and no makers (clear_left_by_kinds()).
-- All of it comes from one statement over shown_reading(): planning that once more costs a session's
-- first writes more than all they run.
CREATE OR REPLACE FUNCTION settle_shown_values(places integer[]) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  lists jsonb;
  movers integer[];
  points geometry[];
BEGIN
  PERFORM 1 FROM experiences e WHERE e.id = ANY (places)
    ORDER BY (SELECT count(*) FROM place_ancestors(ARRAY[e.id])), e.id FOR NO KEY UPDATE;
  WITH shown AS MATERIALIZED (
    SELECT e.id,
           CASE WHEN 'name' = ANY (e.curated_fields) THEN e.name ELSE s.name END AS name,
           CASE WHEN 'subtitle' = ANY (e.curated_fields) THEN e.subtitle ELSE s.subtitle END AS subtitle,
           CASE WHEN 'image_url' = ANY (e.curated_fields) THEN e.image_url ELSE s.image_url END AS image_url,
           CASE WHEN 'image_url' = ANY (e.curated_fields) THEN e.metadata -> 'imageCredit' ELSE s.image_credit END AS credit,
           CASE WHEN 'metadata.wikipediaUrl' = ANY (e.curated_fields) THEN e.metadata -> 'wikipediaUrl'
                ELSE to_jsonb(s.wikipedia_url) END AS article,
           CASE WHEN 'metadata.website' = ANY (e.curated_fields) THEN e.metadata -> 'website' ELSE to_jsonb(s.website) END AS website,
           CASE WHEN NOT 'makers' = ANY (e.curated_fields) THEN s.makers END AS makers,
           makers_of_place(e.id) AS held_makers, s.location,
           s.location IS NOT NULL AND NOT 'location' = ANY (e.curated_fields)
             AND (e.location IS NULL OR NOT ST_OrderingEquals(e.location, s.location)) AS moves
      FROM experiences e CROSS JOIN LATERAL shown_reading(e.id) s
     WHERE e.id = ANY (places)
  ), written AS (
    UPDATE experiences e
       SET name = shown.name, subtitle = shown.subtitle, image_url = shown.image_url,
           metadata = coalesce(e.metadata, '{}'::jsonb) - 'imageCredit' - 'wikipediaUrl' - 'website'
                      || under_key('imageCredit', shown.credit) || under_key('wikipediaUrl', shown.article) || under_key('website', shown.website),
           updated_at = now()
      FROM shown
     WHERE e.id = shown.id
       AND (e.name, nullif(e.subtitle, ''), nullif(e.image_url, ''), e.metadata -> 'imageCredit', e.metadata -> 'wikipediaUrl',
            nullif(e.metadata -> 'website', 'null'))
           IS DISTINCT FROM (shown.name, nullif(shown.subtitle, ''), nullif(shown.image_url, ''), shown.credit, shown.article,
                             nullif(shown.website, 'null'))
  )
  SELECT jsonb_object_agg(shown.id, shown.makers) FILTER (WHERE shown.makers <> shown.held_makers),
         array_agg(shown.id) FILTER (WHERE shown.moves), array_agg(shown.location) FILTER (WHERE shown.moves)
    INTO lists, movers, points FROM shown;
  IF lists IS NOT NULL THEN
    PERFORM write_shown_makers(lists);
  END IF;
  IF movers IS NOT NULL THEN
    PERFORM move_to_shown_points(movers, points);
  END IF;
  PERFORM clear_left_by_kinds(places);
END;
$$;

-- Class (b): a place shows what its records say as they are written: a reading accepted, a record
-- gained, lost or moved to another place by a merge or a separation, and one that starts or stops
-- counting. A World Heritage site that does moves its parts too, whose lines count with it.
CREATE OR REPLACE FUNCTION shown_follows_records() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  moved integer[] := ARRAY[]::integer[];
BEGIN
  IF TG_OP <> 'INSERT' THEN
    moved := moved || OLD.experience_id;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    moved := moved || NEW.experience_id;
  END IF;
  PERFORM settle_shown_values(moved);
  IF 1 IN (OLD.source_id, NEW.source_id) THEN
    PERFORM settle_shown_values(ARRAY(
      SELECT part.experience_id FROM source_records part
       WHERE part.whole_id = ANY (moved) AND part.source_id = 10 AND part.experience_id <> part.whole_id
         AND EXISTS (SELECT 1 FROM source_records k WHERE k.experience_id = part.experience_id AND k.kind_id IS NOT NULL)));
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_shown_follows_record_insert ON source_records;
CREATE TRIGGER trg_shown_follows_record_insert
    AFTER INSERT ON source_records
    FOR EACH ROW EXECUTE FUNCTION shown_follows_records();
DROP TRIGGER IF EXISTS trg_shown_follows_record_delete ON source_records;
CREATE TRIGGER trg_shown_follows_record_delete
    AFTER DELETE ON source_records
    FOR EACH ROW EXECUTE FUNCTION shown_follows_records();
DROP TRIGGER IF EXISTS trg_shown_follows_record_update ON source_records;
CREATE TRIGGER trg_shown_follows_record_update
    AFTER UPDATE ON source_records
    FOR EACH ROW
    WHEN ((OLD.experience_id, OLD.kind_id, OLD.whole_id, OLD.missing_since IS NULL, OLD.source_membership, OLD.admission,
           OLD.curation_state = 'pending', OLD.accepted_name, OLD.accepted_subtitle, OLD.accepted_image_url,
           OLD.accepted_image_credit, OLD.accepted_wikipedia_url, OLD.accepted_website, OLD.accepted_makers,
           OLD.accepted_location IS NULL)
          IS DISTINCT FROM
          (NEW.experience_id, NEW.kind_id, NEW.whole_id, NEW.missing_since IS NULL, NEW.source_membership, NEW.admission,
           NEW.curation_state = 'pending', NEW.accepted_name, NEW.accepted_subtitle, NEW.accepted_image_url,
           NEW.accepted_image_credit, NEW.accepted_wikipedia_url, NEW.accepted_website, NEW.accepted_makers,
           NEW.accepted_location IS NULL)
          OR NOT ST_OrderingEquals(OLD.accepted_location, NEW.accepted_location))
    EXECUTE FUNCTION shown_follows_records();

-- Class (b): a place shows the source a curator chose for a field, or goes back to the order once the
-- choice is gone; a choice a merge moved settles both places.
CREATE OR REPLACE FUNCTION shown_follows_choices() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    PERFORM settle_shown_values(ARRAY[OLD.experience_id]);
  END IF;
  IF TG_OP <> 'DELETE' THEN
    PERFORM settle_shown_values(ARRAY[NEW.experience_id]);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_shown_follows_choices ON experience_view_choices;
CREATE TRIGGER trg_shown_follows_choices
    AFTER INSERT OR UPDATE OR DELETE ON experience_view_choices
    FOR EACH ROW EXECUTE FUNCTION shown_follows_choices();

-- Class (b): a field a curator lets go shows its sources again; a place that takes a coordinate
-- back, its outline or line gone, stands where the order puts it rather than at the reference point
-- place_ground() gave it; and a place given another name, in any language, or that gains or loses a line
-- of its own, asks again whether its outline says where it stands (place_own_outline()).
-- The second write finds nothing to change, so the two never chase each other.
CREATE OR REPLACE FUNCTION shown_follows_place() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM settle_shown_values(ARRAY[NEW.id]);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_shown_follows_place ON experiences;
CREATE TRIGGER trg_shown_follows_place
    AFTER UPDATE ON experiences
    FOR EACH ROW
    WHEN (OLD.curated_fields IS DISTINCT FROM NEW.curated_fields OR (OLD.location IS NULL AND NEW.location IS NOT NULL)
          OR (NEW.boundary IS NOT NULL AND (OLD.name, OLD.name_local, OLD.path_view_id IS NULL)
                                           IS DISTINCT FROM (NEW.name, NEW.name_local, NEW.path_view_id IS NULL)))
    EXECUTE FUNCTION shown_follows_place();

-- Class (b): a place in a kind stands on the outline of its own its source draws, changes, names or takes
-- away (place_stands_at(), ADR-0244, ADR-0352), as a part in no kind does once the layer's build has it
-- follow its line. It fires after trg_ground_follows_views, so the place's outline is already the new one.
-- An outline read again as it was settles nothing: a layer build writes every one it draws.
CREATE OR REPLACE FUNCTION shown_follows_outlines() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND ST_OrderingEquals(OLD.geom, NEW.geom)
     AND (OLD.experience_id, OLD.tag_read, OLD.object_names, OLD.missing_since IS NULL)
         IS NOT DISTINCT FROM (NEW.experience_id, NEW.tag_read, NEW.object_names, NEW.missing_since IS NULL) THEN
    RETURN NULL;
  END IF;
  IF 'outline' IN (OLD.role, NEW.role) THEN
    PERFORM settle_shown_values(array_remove(ARRAY[OLD.experience_id, NEW.experience_id], NULL));
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_shown_follows_outlines ON record_geometries;
CREATE TRIGGER trg_shown_follows_outlines
    AFTER INSERT OR UPDATE OR DELETE ON record_geometries
    FOR EACH ROW EXECUTE FUNCTION shown_follows_outlines();

-- Class (b): what a place of several sources shows follows the order an admin gives the sources.
CREATE OR REPLACE FUNCTION shown_follows_source_order() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM settle_shown_values(ARRAY(
    SELECT r.experience_id FROM source_records r GROUP BY r.experience_id HAVING count(DISTINCT r.source_id) > 1));
  RETURN NULL;
END;
$$;

-- A database that gets this file for the first time settles every place once: it shows values each
-- source wrote in the order the sources arrived. The last trigger says whether it has been here. The
-- places whose coordinate moved are named, since their regions are read from where they stood before:
-- the admin panel's Region Assignment places every place of a world view again. At INFO, which psql
-- prints whatever client_min_messages db:migrate sets.
DO $$
DECLARE
  place_ids integer[];
  stood geometry[];
  moved integer[];
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgname = 'trg_shown_follows_source_order') THEN
    SELECT array_agg(e.id ORDER BY e.id), array_agg(e.location ORDER BY e.id) INTO place_ids, stood
      FROM experiences e WHERE e.merged_into_id IS NULL;
    PERFORM settle_shown_values(place_ids);
    SELECT array_agg(e.id ORDER BY e.id) INTO moved
      FROM unnest(place_ids, stood) AS was(id, location) JOIN experiences e ON e.id = was.id
     WHERE ST_AsEWKB(e.location) IS DISTINCT FROM ST_AsEWKB(was.location);
    IF moved IS NOT NULL THEN
      RAISE INFO '% places moved to the coordinate their sources give. Run Region Assignment in the admin panel for each world view: %',
        cardinality(moved), array_to_string(moved, ' ');
    END IF;
  END IF;
END;
$$;

CREATE OR REPLACE TRIGGER trg_shown_follows_source_order
    AFTER UPDATE OF display_priority ON experience_sources
    FOR EACH STATEMENT EXECUTE FUNCTION shown_follows_source_order();

-- A database that stood only a serial site's parts on their outlines (part_stands_at()) settles once the
-- places that show an outline whose objects are named (ADR-0352), which 381-outline-object-names.sql
-- filled, or one a curator named, and names those that moved. Their regions follow in the same commit
-- (19-derived-at-commit.sql). The two functions go with it, so a later load finds nothing to do.
DO $$
DECLARE
  place_ids integer[];
  stood geometry[];
  moved text[];
BEGIN
  IF to_regprocedure('public.part_stands_at(integer, public.geometry, public.geometry)') IS NOT NULL THEN
    SELECT array_agg(e.id ORDER BY e.id), array_agg(e.pin ORDER BY e.id) INTO place_ids, stood
      FROM experiences e JOIN record_geometries g ON g.id = e.boundary_view_id
     WHERE e.merged_into_id IS NULL AND (g.object_names IS NOT NULL OR g.record_id IS NULL);
    PERFORM settle_shown_values(place_ids);
    SELECT array_agg(e.id || ' ' || e.name ORDER BY e.id) INTO moved
      FROM unnest(place_ids, stood) AS was(id, pin) JOIN experiences e ON e.id = was.id
     WHERE ST_AsEWKB(e.pin) IS DISTINCT FROM ST_AsEWKB(was.pin);
    RAISE INFO '% places moved onto the outline that carries their name: %',
      coalesce(cardinality(moved), 0), array_to_string(moved, ', ');
  END IF;
END;
$$;
DROP FUNCTION IF EXISTS part_stands_at(integer, geometry, geometry);
DROP FUNCTION IF EXISTS part_own_outline(integer);
