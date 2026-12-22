-- What the sources of a place in a kind make it show (#3350, ADR-0287): its name, subtitle, picture
-- with its credit, coordinate and Wikipedia article, derived from what is accepted of its sources
-- (accepted_* on source_records) by an order of the sources per field. The same accepted readings give
-- the same answer whatever order the runs went in: Cologne Cathedral reads "Cologne Cathedral", as the
-- World Heritage list has it, whether its Places of worship record came before the list's or after.
-- A curator's choice of a source stands over the order. A part no kind holds a record of is named and
-- placed for its line instead (partFollowsSql, backend/src/db/partFieldsWriter.ts). The two divide the
-- parts by one test, whether a record in a kind exists (placeHoldsKindSql), refused, missing or unread
-- ones included: a part whose one kind turned it down is not followed there, so its line names it here.
-- No table is created here.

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
-- ('record'), a component's record under that item its subtitle, picture and article ('item'), once a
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
-- curator count, since whoever reads the arrival reads what its source last said.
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

-- Class (b): the records of a place that count towards what it shows (record_counts()), each with what
-- it says of the five fields (said_of_field()): a record in a kind, and a part's record of World
-- Heritage components. A record nothing is accepted of speaks only of the fields a curator claimed. A
-- picture comes with the credit of the reading that gave it.
-- brought, where given, is a record as a run would leave it, read in place of the stored one: the
-- form in which a run asks what the place would show if what it brings were accepted. What it reads of
-- a Wikidata item, every record of the item reads (reads_of_brought()). waiting names the fields a
-- record reports a value of and has none accepted of. Where one record of an item reports none, the
-- item was read without it and that is what was accepted: another record of it, read before, still
-- carries the old value and waits for nobody.
CREATE OR REPLACE FUNCTION counted_views(place integer, brought source_records DEFAULT NULL)
RETURNS TABLE (record_id integer, kind_id integer, source_id integer, whole_id integer, external_id text,
               priority integer, name text, subtitle text, image_url text, image_credit jsonb,
               location geometry, wikipedia_url text, waiting text[])
LANGUAGE sql STABLE AS $$
  WITH records AS MATERIALIZED (
    SELECT held.rec, held.in_its_site FROM records_with(place, brought) held
  ),
  place_is AS MATERIALIZED (
    SELECT bool_or((rec).kind_id IS NOT NULL) AS in_a_kind,
           bool_or(coalesce(in_its_site, false) OR read_in_its_kind(rec)) AS offered,
           bool_or(read_in_its_kind(rec) AND (rec).external_id = (brought).external_id) AS item_offered
      FROM records
  ),
  read AS (
    SELECT rec, CASE WHEN of_brought.reads = 'record' THEN brought ELSE rec END AS own,
           CASE WHEN of_brought.reads IS NOT NULL THEN brought ELSE rec END AS item
      FROM records CROSS JOIN place_is
     CROSS JOIN LATERAL (SELECT reads_of_brought(rec, brought, place_is.item_offered) AS reads) of_brought
     WHERE place_is.in_a_kind AND record_counts(rec, in_its_site, place_is.offered)
  )
  SELECT (rec).id, (rec).kind_id, (rec).source_id, (rec).whole_id, (rec).external_id::text, s.display_priority,
         v.name, v.subtitle, v.image_url,
         CASE WHEN v.image_url IS NULL THEN NULL
              WHEN (item).accepted_image_url IS NULL THEN (item).reported_image_credit ELSE (item).accepted_image_credit END,
         v.location, v.wikipedia_url,
         array_remove(ARRAY[
           waits_in_field('subtitle', v.subtitle, min(coalesce((item).reported_subtitle, '')) OVER same_item),
           waits_in_field('imageUrl', v.image_url, min(coalesce((item).reported_image_url, '')) OVER same_item),
           waits_in_field('wikipediaUrl', v.wikipedia_url, min(coalesce((item).reported_wikipedia_url, '')) OVER same_item)], NULL)
    FROM read
    JOIN experience_sources s ON s.id = (rec).source_id
    JOIN experiences e ON e.id = place
   CROSS JOIN LATERAL (
     SELECT said_of_field((own).accepted_name, (own).reported_name, e.curated_fields, 'name') AS name,
            said_of_field((item).accepted_subtitle, (item).reported_subtitle, e.curated_fields, 'subtitle') AS subtitle,
            said_of_field((item).accepted_image_url, (item).reported_image_url, e.curated_fields, 'image_url') AS image_url,
            coalesce((own).accepted_location, CASE WHEN 'location' = ANY (e.curated_fields) THEN (own).reported_location END) AS location,
            said_of_field((item).accepted_wikipedia_url, (item).reported_wikipedia_url, e.curated_fields, 'metadata.wikipediaUrl')
              AS wikipedia_url) v
   WHERE coalesce((own).accepted_name, (item).accepted_subtitle, (item).accepted_image_url, (item).accepted_wikipedia_url,
                  v.name, v.subtitle, v.image_url, v.wikipedia_url) IS NOT NULL
      OR v.location IS NOT NULL
  WINDOW same_item AS (PARTITION BY (rec).external_id, (rec).kind_id IS NULL)
$$;

-- Class (b): what the counted records make a place show (ADR-0287 decisions 3 and 4), a curator's
-- claims left out: a claimed field is the place's own. Per field the source a curator chose
-- (experience_view_choices), else the first of the field's order that gives a value, else the older
-- record. The World Heritage list (source 1) comes first for a name, a subtitle and an article and
-- last for a picture; its line of a part (source 10) names the part only where no kind does. A
-- coordinate of another source comes before the list's within 3 km of the list's point and after it
-- beyond: Maijishan stands where Wikidata puts it, 304 m from the list's point; Trelleborg in Denmark,
-- whose record carries the item of the Trelleborg in Sweden, where the list does, 119 km away. The
-- coordinate is then stood on the part's own outline (part_stands_at(), ADR-0244), and on_outline
-- says it was. What no source gives stays as the place has it where one of them reports a value that
-- waits, and a name or a coordinate always; else it is empty.
-- No row where no record counts: the place keeps what it shows.
CREATE OR REPLACE FUNCTION shown_reading(place integer, brought source_records DEFAULT NULL)
RETURNS TABLE (name text, subtitle text, image_url text, image_credit jsonb, location geometry,
               on_outline boolean, wikipedia_url text)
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
           array_agg(r.location ORDER BY r.location_rank, r.priority, r.record_id) FILTER (WHERE r.location IS NOT NULL) AS points,
           bool_or('subtitle' = ANY (r.waiting)) AS subtitle_waits,
           bool_or('imageUrl' = ANY (r.waiting)) AS picture_waits,
           bool_or('wikipediaUrl' = ANY (r.waiting)) AS article_waits
      FROM ranked r HAVING count(*) > 0
  )
  SELECT coalesce(b.name, e.name),
         coalesce(b.subtitle, CASE WHEN b.subtitle_waits THEN nullif(e.subtitle, '') END),
         coalesce(b.picture ->> 'url', CASE WHEN b.picture_waits THEN nullif(e.image_url, '') END),
         nullif(CASE WHEN b.picture IS NOT NULL THEN b.picture -> 'credit'
                     WHEN b.picture_waits THEN e.metadata -> 'imageCredit' END, 'null'::jsonb),
         coalesce(stood.point, e.location), stood.stands,
         coalesce(b.article, CASE WHEN b.article_waits THEN nullif(e.metadata ->> 'wikipediaUrl', '') END)
    FROM best b
    JOIN experiences e ON e.id = place
   CROSS JOIN LATERAL part_stands_at(place, b.points[1], b.points[2]) stood
$$;
