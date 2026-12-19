-- 334-wikidata-query-service-v2.sql
--
-- The Wikidata sources record where they are asked (experience_sources.api_endpoint), and every
-- live question now goes to the QLever-backed Wikidata Query Service at query-next.wikidata.org
-- (#3099): the Blazegraph service at query.wikidata.org may degrade from February 2027 and is
-- switched off in June 2027, and its hostname does not move over. Nothing reads the column to
-- send a request; it says where the source is read, so it names the service the code asks.
-- The cache table's comment names the service rather than the retired host. db/init/01-schema.sql
-- seeds and declares the same.
--
-- Re-runnable: only a row still naming the old endpoint is changed.

BEGIN;

UPDATE experience_sources
   SET api_endpoint = 'https://query-next.wikidata.org/sparql'
 WHERE api_endpoint = 'https://query.wikidata.org/sparql';

COMMENT ON TABLE workbench.wikidata_query_cache IS 'Answers from the Wikidata Query Service, kept so a failed run resumes where it stopped and a repeated question costs their cluster nothing. Never a source of truth: every row carries its own expiry, a run can be told to ignore the cache entirely, and the admin panel shows each kind''s age and expiry with a button to drop it.';

COMMIT;
