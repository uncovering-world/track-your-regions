/**
 * Two places near each other with similar names are proposed as one place,
 * and a person answers (#1249, ADR-0046 decisions 2 to 4, ADR-0120).
 *
 * Three rules find a pair (`found_by`). Names alike by trigrams, below; one
 * name's significant words all standing in the other's (#1652), since a short
 * name drowns in a long World Heritage title: Geghard and "Monastery of
 * Geghard and the Upper Azat Valley", 7 m apart, are 0.17 alike. On the
 * development catalogue on 2026-10-18 the second rule found 43 pairs the first
 * did not, most a World Heritage property and the monument inside it (Córdoba's
 * Mosque-Cathedral, Westminster Abbey, Florence Cathedral), some one place
 * (Tikal, Machu Picchu) and a few two places that share a town's name (the
 * Bremen Roland and Bremen Cathedral), which a curator answers. ADR-0120
 * makes it the third universal signal and records why no guard narrows it.
 * And two places drawn with one outline, whatever their names (`outline`,
 * #2125): Castel Sant'Angelo and its national museum, whose outlines hold
 * each other, are one place, two, or one part of the other, and neither lies
 * within the other until a curator says which.
 *
 * The drain also writes the part records of the *part of* answers it read off
 * Wikidata (`writeCatalogueParts`, ADR-0225 decision 20) and derives what lies
 * within what for the places it drained (`refresh_lies_within()`), whose
 * inputs leave the same marks.
 *
 * An equal Wikidata item never reaches a proposal: a run finds the place its
 * item names before it creates one (ADR-0143), and an item recorded on a place
 * that exists is joined without a question (`equalItemMerges.ts`). A place
 * made of parts is never found by its item (ADR-0203), so an item a kind's
 * place shares with one is a question instead (`shared_item`, ADR-0218
 * decision 14, #2126): Places of worship's Khajuraho Group of Monuments and
 * the World Heritage site of that name.
 * And a Wikidata part statement toward a place that has parts proposes a
 * pair whatever the names and the distance (`statement`, `statementPairs.ts`,
 * ADR-0259): Hadrian's Wall, whose item states P361 toward the Frontiers of
 * the Roman Empire's, a serial site no near rule pairs. The pass answers it
 * *part of* only within 10 km of the whole's nearest place.
 * And two components of one site that nothing ties further are answered *two
 * places* from the World Heritage list (`componentPairs.ts`, ADR-0272): two
 * lines of one list are never one place (ADR-0203 decision 4), and the
 * sixteen shelters of Barranc de l'Infern, at one rough point, made 120 pairs.
 * The second universal signal is weaker and is a proposal: two places whose
 * pins stand within the pair's reach and whose names reach a
 * trigram similarity of 0.5 on unaccented lower case — the Statue of Liberty
 * as a World Heritage site and as public art, Durham Cathedral beside the
 * site "Durham Castle and Cathedral", the National Gallery of Ireland 160 m
 * from the National Museum of Ireland. Which of the three they are — one
 * place, two places, or one part of the other — is a person's to give, and
 * an answered pair is kept so it is never proposed again.
 *
 * The reach is the place's (ADR-0046 decision 3): 300 m, and for a World
 * Heritage property the radius of a circle of its inscribed area up to 3 km,
 * since a mining landscape or a city wall is one place over kilometres; a pair
 * is found under the larger reach of its two places. No kind declares a reach
 * of its own yet.
 *
 * A serial site's part is a place like any other (ADR-0100, #1250), offered
 * through its site, and is paired by the same rule: Svetitskhoveli Cathedral,
 * a part of the Historical Monuments of Mtskheta, 62 m from the Places of
 * worship row of the same name; the merge moves the part's relations onto the
 * place that stays. A cast is such a part too, compared by its work's names,
 * since its own name says where it stands (`foldedNamesSql`, #2940). A name
 * made of a person's life, "John Wesley: lived here", is compared with nothing,
 * since it says who lived there and not what the place is called (#3349). Left
 * out, on purpose: a serial object (`place_is_whole()`) — a serial site is
 * never merged as a whole with one of its parts' twins (ADR-0100 decision 6),
 * while an area or a line with parts is paired as any place is (ADR-0218
 * decision 13); a place and its own part (`ownPartSql`); a pair in one kind,
 * which one place cannot hold twice (ADR-0086 decision 4), found and not
 * proposed, two parts among them, since each holds its record in World
 * Heritage components (ADR-0156); and a place no reader sees yet, which has
 * an arrival card of its own.
 *
 * Nobody runs the pass (#1950). A trigger on every table the rule reads marks
 * a place whose inputs change (`mark_pairing_due()`), and the backend drains
 * the marks (`drainPairing`) after every real run, after a curator's publish
 * or override (off the request, `pairAfterCommit`, #2719), at startup and
 * every few minutes: the whole pass's statement over the marked places, so a
 * pair is never answered two ways. A change of the rule raises `PAIRING_RULE_VERSION`, and the first
 * drain that finds the database's version different pairs the whole
 * catalogue.
 *
 * A proposal records which rule found it (`found_by`) and, for the words rule,
 * the words that matched (`matched_words`, #2194), so the card says the word
 * rather than "one name within the other", which overstates a match on a town's
 * name alone: on the development catalogue on 2026-10-31, 53 of the 56 open
 * pairs so found stood on one word both names carry — "Historic Centre (Old
 * Town) of Tallinn" beside "Freedom Square (Tallinn)".
 */

import type { PoolClient } from 'pg';
import { pool } from '../../db/index.js';
import { logCurationActs } from '../../db/curationLogWriter.js';
import { MEMBERSHIPS, membershipAdmittedInKindSql } from '../../db/membership.js';
import { madeOfLivesSql } from '../../db/lifePlaceNames.js';
import { inscribedAreaSql } from '../../db/inscription.js';
import { hasPinSql, placeOrPartOfferedSql } from '../../db/readerPredicates.js';
import { TODAY, placeStandsSql } from '../../db/readDays.js';
import { ownPartSql } from '../../db/placeWholes.js';
import { PAIRING_LOCK } from '../../db/locks.js';
import { keptApartSql, partsMakingWholes, writeStatementPartRecords, type StatementPart } from './statementPartWriter.js';
import {
  STATEMENT_ANSWER_REACH_M, partItemSql, statementKeySql, statementPairsSql, waitsOnStoredTwinSql, waitsOnTwinSql,
} from './statementPairs.js';
import { BEST } from './subset/entities.js';
import { componentsApartSql } from './componentPairs.js';
import { WORLD_HERITAGE_LIST } from '../../db/seriesQuestionWriter.js';

/** The reach every place has. */
export const BASE_REACH_M = 300;
/** The widest reach a property's area can give it. */
export const WIDEST_REACH_M = 3000;
/** Two places carrying one folded name this close are an exact pair, the ones a batch confirms. */
export const EXACT_DISTANCE_M = 50;
/** The trigram similarity two names must reach (ADR-0046 decision 2). */
export const MIN_SIMILARITY = 0.5;
/** The shortest word a name's words are compared by: shorter ones are articles and connectives. */
export const MIN_WORD_LENGTH = 3;

/**
 * The words a name is not compared by, because they say what kind of thing a
 * place is or connect its parts rather than which place it is (#1652): with
 * them, "Toledo Cathedral" would not stand inside "Historic City of Toledo",
 * nor "Mosque-Cathedral of Cordoba" inside "Historic Centre of Cordoba", though
 * each is a monument of the property its town names.
 * Each group is one reason:
 * - connectives and articles of the languages a name arrives in, over the
 *   length line: *and*, *with*, *the*, *del*, *und*, *von*, *los*;
 * - what a place is: a monument's kind (*cathedral*, *mosque*, *temple*,
 *   *monastery*, *palace*, *castle*, *museum*), and a site's (*complex*,
 *   *ensemble*, *remains*, *ruins*, *landscape*);
 * - what a World Heritage title adds around the place's name: *historic*,
 *   *centre*, *city*, *town*, *old*, *site*, *area*, *archaeological*,
 *   *national*, *park*;
 * - the saint's word of a church's name (*saint*, *san*, *santa*), which
 *   names its patron, never the place.
 * Folded as the names are: unaccented, lower case.
 */
export const GENERIC_NAME_WORDS: readonly string[] = [
  'and', 'with', 'the', 'its', 'for', 'from', 'del', 'des', 'der', 'die', 'das', 'den', 'und', 'von', 'van',
  'les', 'los', 'las', 'sur', 'dei', 'della', 'delle',
  'cathedral', 'basilica', 'church', 'churches', 'chapel', 'mosque', 'mosques', 'temple', 'temples', 'shrine',
  'monastery', 'monasteries', 'abbey', 'convent', 'palace', 'castle', 'fortress', 'fort', 'citadel', 'tower',
  'museum', 'museums', 'gallery', 'complex', 'ensemble', 'remains', 'ruins', 'landscape', 'cultural',
  'historic', 'historical', 'centre', 'center', 'city', 'town', 'old', 'site', 'sites', 'area', 'archaeological',
  'ancient', 'national', 'park', 'saint', 'san', 'santa', 'sant',
];

/** The generic words as a list of SQL literals: fixed words of this file, never input. */
const GENERIC_WORDS_SQL = GENERIC_NAME_WORDS.map(word => "'" + word + "'").join(', ');

/**
 * A name's words as the containment rule reads them: split on anything not a
 * letter or a digit, at `MIN_WORD_LENGTH` or longer, less `GENERIC_NAME_WORDS`.
 * `name` is a folded name (`foldedNamesSql`).
 */
function wordsSql(name: string): string {
  // In the order the name says them, each once: what the card prints as the matched words (#2194).
  return `ARRAY(SELECT t.w FROM regexp_split_to_table(${name}, '[^[:alnum:]]+') WITH ORDINALITY AS t(w, n)
                 WHERE length(t.w) >= ${MIN_WORD_LENGTH}
                   AND t.w <> ALL (ARRAY[${GENERIC_WORDS_SQL}])
                 GROUP BY t.w ORDER BY min(t.n))`;
}

/**
 * Whether one of a place's names has every word of one of the other's (#1652):
 * "Geghard" within "Monastery of Geghard and the Upper Azat Valley", "Westminster
 * Abbey" within "Palace of Westminster and Westminster Abbey including Saint
 * Margaret's Church". A name left with no word after the generic ones are taken
 * out says nothing and matches nothing.
 */
function nameWithinSql(a: string, b: string): string {
  return `EXISTS (SELECT 1 FROM unnest(${a}) AS an, unnest(${b}) AS bn,
                  LATERAL (SELECT ${wordsSql('an')} AS wa, ${wordsSql('bn')} AS wb) AS words
                  WHERE cardinality(words.wa) > 0 AND cardinality(words.wb) > 0
                    AND (words.wa <@ words.wb OR words.wb <@ words.wa))`;
}

/**
 * The words the containment stands on (#2194): the contained name's words,
 * the fewest over every pair of names that matches, so the card says what
 * matched rather than "one name within the other" — one word where a town's
 * name is all two names share ("tallinn", 53 of the 56 open pairs so found on
 * the development catalogue on 2026-10-31), several where a name stands whole
 * in a title ("westminster", "abbey"). Null where no pair of names matches.
 */
function matchedWordsSql(a: string, b: string): string {
  return `(SELECT CASE WHEN words.wa <@ words.wb THEN words.wa ELSE words.wb END
             FROM unnest(${a}) AS an, unnest(${b}) AS bn,
                  LATERAL (SELECT ${wordsSql('an')} AS wa, ${wordsSql('bn')} AS wb) AS words
            WHERE cardinality(words.wa) > 0 AND cardinality(words.wb) > 0
              AND (words.wa <@ words.wb OR words.wb <@ words.wa)
            ORDER BY cardinality(CASE WHEN words.wa <@ words.wb THEN words.wa ELSE words.wb END), 1
            LIMIT 1)`;
}

/**
 * A place's reach in metres: `BASE_REACH_M`, or the radius of a circle of its
 * inscribed area (`inscribedAreaSql`, its World Heritage membership's) where
 * that is wider, up to `WIDEST_REACH_M`.
 */
export function reachSql(e = 'e'): string {
  return `GREATEST(${BASE_REACH_M}, LEAST(${WIDEST_REACH_M},
            sqrt(COALESCE(${inscribedAreaSql(e)}, 0) * 10000 / pi())))::int`;
}

/**
 * The places whose names `e` is compared by: its work for a cast, a part of
 * the reason `copy` (ADR-0232 decision 4), else `e` itself. A cast is named
 * after where it stands — *Maman*'s are Bilbao, London, Minato and Ottawa — so
 * its own name says which city it is in, not what it is, and would pair it
 * with any place of that city's name: the Millennium Bridge (London) 283 m
 * from *Maman*'s London cast, on one word, "london" (#2940).
 */
function namedPlacesSql(e: string): string {
  return `SELECT cw.whole_id FROM experience_parts cw WHERE cw.part_id = ${e}.id AND cw.reason = 'copy'
          UNION ALL
          SELECT ${e}.id WHERE NOT EXISTS (SELECT 1 FROM experience_parts cc WHERE cc.part_id = ${e}.id AND cc.reason = 'copy')`;
}

/**
 * The names a place is known by, folded for comparison: its own name, each
 * source's view of it (`reported_name`, a part's in its site among them) and its names in other languages
 * (`name_local`), unaccented and in lower case, as an array of distinct
 * strings. A cast is known by its work's (`namedPlacesSql`). A name made of
 * the lives a place was part of is none of them (`madeOfLivesSql`): "John
 * Wesley: lived here" says who, not what the place is called, and Wesley's Chapel
 * 12 m away is no other name of it. A place with no other name has an empty
 * list, which no name is like.
 */
export function foldedNamesSql(e = 'e'): string {
  return `ARRAY(SELECT DISTINCT unaccent(lower(btrim(named.n)))
            FROM experiences nm
            CROSS JOIN LATERAL (
                  SELECT nm.name AS n
                  -- A site's record of its own list line (ADR-0200) names a
                  -- component of it, not the place.
                  UNION ALL SELECT rn.reported_name FROM ${MEMBERSHIPS} rn
                             WHERE rn.experience_id = nm.id AND rn.whole_id IS DISTINCT FROM rn.experience_id
                  UNION ALL SELECT loc.v FROM jsonb_each_text(
                    CASE WHEN jsonb_typeof(nm.name_local) = 'object' THEN nm.name_local ELSE '{}'::jsonb END) AS loc(k, v)
                 ) named
           WHERE nm.id IN (${namedPlacesSql(e)})
             AND named.n IS NOT NULL AND btrim(named.n) <> '' AND NOT ${madeOfLivesSql('named.n', 'nm.id')})`;
}

/**
 * Whether `e` may be one of a pair: offered to readers, a serial site's part
 * through its site, standing, not folded into another and no serial object
 * (ADR-0100, `place_is_whole()`, ADR-0218 decision 13). An area or a line with
 * parts pairs as a place without parts does: it may be one place with
 * another kind's record of it.
 */
function pairableSql(e: string): string {
  return `${e}.merged_into_id IS NULL
     AND ${placeOrPartOfferedSql(e)} AND ${placeStandsSql(e, TODAY)}
     AND NOT place_is_whole(${e}.id)`;
}

/**
 * Every pair the rule finds that holds one of the places `among` names (an
 * `int[]` expression), or every pair of the catalogue for null; one row each
 * in id order: how far apart, how alike, whether exact, under what reach, and
 * whether the two share a kind.
 *
 * Read from the places paired again outward (#2719): their pins
 * (`due_points`, ADR-0218 decision 5), the pins near each through the pins'
 * spatial index (`near_points`), and only then the names, kinds and reach of
 * those places, so a drain over one place reads its neighbourhood and not the
 * catalogue. The prefilter is in degrees — a degree of longitude shrinks with
 * the cosine of the latitude, near a pole the box is the whole world, and a
 * pin's twin across the antimeridian is tested too, as the coverage report
 * draws its reach — and both arms read the near place's own pin, so its index
 * answers either. The prefilter is as wide as the widest reach from either pin
 * of a pair, so the pairs it reads from one side are the pairs it would read
 * from the other, and the metre test on the geography then keeps the ones
 * within the pair's reach.
 *
 * A pair is read once: from its lower id where both its places are paired
 * again, else from the one that is. With `among` null it reads every place at
 * once: no drain asks it, and the specs hold the drain's statement to it.
 */
export function candidatePairsSql(among: string | null = null): string {
  return `
  WITH due_points AS (
    SELECT e.id AS place_id, e.pin AS location,
           CASE WHEN abs(ST_Y(e.pin)) + ${WIDEST_REACH_M} / 111000.0 >= 84 THEN 360
                ELSE ${WIDEST_REACH_M} / 111000.0 / cos(radians(ST_Y(e.pin))) * 1.1 END AS degrees,
           ST_Translate(e.pin, CASE WHEN ST_X(e.pin) >= 0 THEN -360 ELSE 360 END, 0) AS twin
      FROM experiences e
     WHERE ${among === null ? '' : `e.id = ANY(${among}) AND `}${pairableSql('e')} AND ${hasPinSql('e')}
  ), near_points AS (
    SELECT pa.place_id AS due_id, pb.id AS other_id, pa.location AS due_location, pb.pin AS other_location
      FROM due_points pa
      JOIN experiences pb
        ON (ST_DWithin(pb.pin, pa.location, pa.degrees) OR ST_DWithin(pb.pin, pa.twin, pa.degrees))
     WHERE pb.id <> pa.place_id AND ${hasPinSql('pb')}
       AND ${among === null ? 'pa.place_id < pb.id' : `(pa.place_id < pb.id OR pb.id <> ALL(${among}))`}
  ), places AS (
    -- The places the near pins stand for, and only those, with what the rule reads of each.
    SELECT e.id, e.name, ${reachSql('e')} AS reach_m, ${foldedNamesSql('e')} AS names,
           ARRAY(SELECT DISTINCT km.kind_id FROM ${MEMBERSHIPS} km WHERE km.experience_id = e.id) AS kind_ids
      FROM experiences e
     WHERE e.id IN (SELECT n.due_id FROM near_points n UNION SELECT n.other_id FROM near_points n)
       AND ${pairableSql('e')}
  ), near AS (
    -- Measured between the pair's pins.
    SELECT LEAST(n.due_id, n.other_id) AS place_a, GREATEST(n.due_id, n.other_id) AS place_b,
           min(round(ST_Distance(n.due_location::geography, n.other_location::geography)))::int AS distance_m,
           GREATEST(pd.reach_m, po.reach_m) AS reach_m
      FROM near_points n
      JOIN places pd ON pd.id = n.due_id
      JOIN places po ON po.id = n.other_id
     WHERE ST_DWithin(n.due_location::geography, n.other_location::geography, GREATEST(pd.reach_m, po.reach_m))
     GROUP BY LEAST(n.due_id, n.other_id), GREATEST(n.due_id, n.other_id), GREATEST(pd.reach_m, po.reach_m)
  ), measured AS (
    SELECT n.place_a, n.place_b, n.distance_m, n.reach_m,
           COALESCE((SELECT max(similarity(an, bn)) FROM unnest(a.names) AS an, unnest(b.names) AS bn), 0)::real AS name_similarity,
           (n.distance_m <= ${EXACT_DISTANCE_M}
            AND EXISTS (SELECT 1 FROM unnest(a.names) AS an JOIN unnest(b.names) AS bn ON an = bn)) AS exact,
           a.kind_ids && b.kind_ids AS shared_kind,
           a.names AS a_names, b.names AS b_names
      FROM near n
      JOIN places a ON a.id = n.place_a
      JOIN places b ON b.id = n.place_b
  ), outlined AS (
    -- Two places whose own outlines hold each other (lies_within_candidates(), mutual), whatever
    -- their names: the Roman Forum and the Historic Centre of Rome's component drawn with one polygon.
    SELECT DISTINCT LEAST(c.inner_id, c.outer_id) AS place_a, GREATEST(c.inner_id, c.outer_id) AS place_b
      FROM lies_within_candidates(${among === null ? 'NULL::int[]' : among}) c
      JOIN experiences ea ON ea.id = c.inner_id AND ${pairableSql('ea')} AND ${hasPinSql('ea')}
      JOIN experiences eb ON eb.id = c.outer_id AND ${pairableSql('eb')} AND ${hasPinSql('eb')}
     WHERE c.basis = 'mutual'
  ), outline_pairs AS (
    SELECT o.place_a, o.place_b,
           round(ST_Distance(oa.pin::geography, ob.pin::geography))::int AS distance_m,
           GREATEST(${reachSql('oa')}, ${reachSql('ob')}) AS reach_m,
           COALESCE((SELECT max(similarity(an, bn)) FROM unnest(${foldedNamesSql('oa')}) AS an, unnest(${foldedNamesSql('ob')}) AS bn), 0)::real
             AS name_similarity,
           EXISTS (SELECT 1 FROM ${MEMBERSHIPS} ka JOIN ${MEMBERSHIPS} kb ON kb.kind_id = ka.kind_id
                    WHERE ka.experience_id = o.place_a AND kb.experience_id = o.place_b) AS shared_kind
      FROM outlined o
      JOIN experiences oa ON oa.id = o.place_a
      JOIN experiences ob ON ob.id = o.place_b
  ), asked AS (
    SELECT m.place_a, m.place_b, m.distance_m, m.reach_m, m.name_similarity, m.exact, m.shared_kind,
           CASE WHEN m.name_similarity >= ${MIN_SIMILARITY} THEN 'similar' ELSE 'words' END AS found_by,
           CASE WHEN m.name_similarity >= ${MIN_SIMILARITY} THEN NULL ELSE ${matchedWordsSql('m.a_names', 'm.b_names')} END AS matched_words
      FROM measured m
     WHERE (m.name_similarity >= ${MIN_SIMILARITY} OR ${nameWithinSql('m.a_names', 'm.b_names')})
    UNION ALL
    -- A pair the names find is asked as the names found it.
    SELECT o.place_a, o.place_b, o.distance_m, o.reach_m, o.name_similarity, false, o.shared_kind, 'outline', NULL
      FROM outline_pairs o
     WHERE NOT EXISTS (SELECT 1 FROM measured m
                        WHERE m.place_a = o.place_a AND m.place_b = o.place_b
                          AND (m.name_similarity >= ${MIN_SIMILARITY} OR ${nameWithinSql('m.a_names', 'm.b_names')}))
  )
  SELECT f.* FROM asked f
   -- Two places a curator separated are two places (ADR-0144): never proposed as one.
   WHERE NOT EXISTS (SELECT 1 FROM experience_separations sep
                      WHERE sep.undone_at IS NULL
                        AND ((sep.original_id = f.place_a AND sep.separated_id = f.place_b)
                          OR (sep.original_id = f.place_b AND sep.separated_id = f.place_a)))
     -- Nor a place and its own part (ADR-0203): an area with parts pairs as any place does
     -- (ADR-0218 decision 13), and its outline holds its parts'.
     AND NOT ${ownPartSql('f.place_a', 'f.place_b')}`;
}

/**
 * Every pair of a kind's place and a serial object that holds the item
 * of the kind's place (ADR-0218 decision 14, #2126), holding one of the places
 * `among` names, in the columns `candidatePairsSql` answers, with the item as
 * `shared_item`. Places of worship's Khajuraho Group of Monuments carries
 * Q167298 on its admitted record, and the World Heritage site of that name
 * holds it as referring: the item proposes the question and never answers it,
 * whatever the two are named and however far apart they stand. The kind's
 * place is pairable (`pairableSql`), so it is no serial object; the whole is
 * one (`place_is_whole()`) and is offered,
 * standing and not folded; a place already a part of the whole, or that a
 * curator separated from it, is not asked. Measured from the kind's pin to
 * the nearest part's, which the card does not show; `shared_kind` is false,
 * since the answers other than *the same group* hold for two places of one
 * kind, and the merge refuses that one with its reason.
 */
function sharedItemPairsSql(among: string): string {
  return `
  SELECT LEAST(k.id, w.id) AS place_a, GREATEST(k.id, w.id) AS place_b,
         COALESCE((SELECT round(min(ST_Distance(k.pin::geography, pp.pin::geography)))::int
                     FROM experience_parts x JOIN experiences pp ON pp.id = x.part_id
                    WHERE x.whole_id = w.id AND ${hasPinSql('pp')}), 0) AS distance_m,
         0 AS reach_m,
         similarity(unaccent(lower(k.name)), unaccent(lower(w.name)))::real AS name_similarity,
         false AS exact, false AS shared_kind, 'shared_item' AS found_by, NULL::text[] AS matched_words,
         min(r.external_id) AS shared_item
    FROM experiences k
    JOIN ${MEMBERSHIPS} r ON r.experience_id = k.id AND ${membershipAdmittedInKindSql('r')} AND r.external_id ~ '^Q[1-9][0-9]*$'
    JOIN place_identifiers pi ON pi.scheme = 'wikidata' AND pi.value = r.external_id AND pi.experience_id <> k.id
    JOIN experiences w ON w.id = pi.experience_id
   WHERE (k.id = ANY(${among}) OR w.id = ANY(${among}))
     AND ${pairableSql('k')}
     AND w.merged_into_id IS NULL AND ${placeOrPartOfferedSql('w')} AND ${placeStandsSql('w', TODAY)}
     AND place_is_whole(w.id)
     AND NOT ${ownPartSql('k.id', 'w.id')}
     AND NOT EXISTS (SELECT 1 FROM experience_separations sep
                      WHERE sep.undone_at IS NULL
                        AND ((sep.original_id = k.id AND sep.separated_id = w.id)
                          OR (sep.original_id = w.id AND sep.separated_id = k.id)))
   GROUP BY k.id, w.id`;
}

/**
 * Find the pairs holding one of the places `among` and write them, inside the
 * caller's transaction: forget the open proposals the rule no longer finds,
 * propose the new ones and refresh the measures of the open ones; an answered
 * pair is left as it is, which is what keeps a refused pair from coming back.
 * An open pair keeps the date it was first asked, by which the review queue
 * sorts (ADR-0174), unless another rule, item or statement finds it now: its
 * card then asks something else.
 * Every pair holding none of those places stands as it was. Leaves what it
 * found in the temporary table `found`, until the commit.
 */
async function writeProposals(client: PoolClient, among: readonly number[]): Promise<void> {
  const holdsOne = (row: string) => `(${row}.place_a = ANY($1::int[]) OR ${row}.place_b = ANY($1::int[]))`;
  // The pairs holding one of those places, read from them outward (#2719); the
  // whole pass is the same statement over every place in batches, so the two
  // cannot measure a pair differently.
  // And the pairs one item proposes (#2126), which no name or reach finds: their whole has parts.
  await client.query(
    `CREATE TEMP TABLE found ON COMMIT DROP AS
       SELECT c.*, NULL::text AS shared_item, NULL::jsonb AS found_statement FROM (${candidatePairsSql('$1::int[]')}) c
       UNION ALL SELECT si.*, NULL::jsonb AS found_statement FROM (${sharedItemPairsSql('$1::int[]')}) si`,
    [among],
  );
  // Then the pairs a Wikidata part statement proposes toward a place with parts
  // (ADR-0259), at any distance: a pair the rules above found is asked as they
  // found it, and one whose part has an open twin question below its whole
  // waits for that answer.
  await client.query(
    `CREATE TEMP TABLE stated ON COMMIT DROP AS
       SELECT sp.* FROM (${statementPairsSql('$1::int[]')}) sp
        WHERE NOT EXISTS (SELECT 1 FROM found f WHERE f.place_a = sp.place_a AND f.place_b = sp.place_b)`,
    [among],
  );
  await client.query(`INSERT INTO found SELECT s.* FROM stated s WHERE NOT ${waitsOnTwinSql('s', '$1::int[]')}`, [among]);
  // A pair a curator's answer holds (`answerMergeProposalsOneByOne`) is left for
  // that answer: a group answered *all one place* folds its places pair by
  // pair, and the pairs of a place it folded, which this pass no longer finds,
  // are still to be answered. One the answer leaves open asks nothing once a
  // place of it is merged (`mergeProposalOpenSql`). A statement's pair a
  // curator took back stays while it waits on its twin, so its mark that the
  // pass never answers it again stays with it.
  await client.query(
    `DELETE FROM experience_merge_proposals p
      WHERE p.answer IS NULL AND ${holdsOne('p')}
        AND NOT EXISTS (SELECT 1 FROM found f WHERE f.place_a = p.place_a AND f.place_b = p.place_b AND NOT f.shared_kind)
        AND NOT (p.taken_back_at IS NOT NULL
                 AND EXISTS (SELECT 1 FROM stated s WHERE s.place_a = p.place_a AND s.place_b = p.place_b))
        AND pg_try_advisory_xact_lock(hashtext('merge_proposal:' || p.id))`,
    [among],
  );
  // The pairs found, and a statement's pair a curator took back that waits on
  // its twin, whose measures are refreshed as well, since its card shows them.
  await client.query(
    `INSERT INTO experience_merge_proposals AS p
       (place_a, place_b, distance_m, name_similarity, exact, reach_m, found_by, matched_words, shared_item, found_statement)
     SELECT f.place_a, f.place_b, f.distance_m, f.name_similarity, f.exact, f.reach_m, f.found_by, f.matched_words, f.shared_item,
            f.found_statement
       FROM (SELECT * FROM found WHERE NOT found.shared_kind
             UNION ALL
             SELECT s.* FROM stated s
              WHERE NOT EXISTS (SELECT 1 FROM found x WHERE x.place_a = s.place_a AND x.place_b = s.place_b)
                AND EXISTS (SELECT 1 FROM experience_merge_proposals k
                             WHERE k.place_a = s.place_a AND k.place_b = s.place_b
                               AND k.answer IS NULL AND k.taken_back_at IS NOT NULL)) f
     ON CONFLICT (place_a, place_b) DO UPDATE
        SET distance_m = EXCLUDED.distance_m, name_similarity = EXCLUDED.name_similarity,
            exact = EXCLUDED.exact, reach_m = EXCLUDED.reach_m, found_by = EXCLUDED.found_by,
            matched_words = EXCLUDED.matched_words, shared_item = EXCLUDED.shared_item,
            found_statement = EXCLUDED.found_statement,
            proposed_at = CASE WHEN (p.found_by, p.shared_item, p.found_statement)
                                      IS DISTINCT FROM (EXCLUDED.found_by, EXCLUDED.shared_item, EXCLUDED.found_statement)
                               THEN NOW() ELSE p.proposed_at END
      WHERE p.answer IS NULL`,
  );
}

/**
 * The open pairs Wikidata answers, with the part it names and the statement
 * that names it (#1991, ADR-0150): one place's item states P361 "part of"
 * toward the other's, or the other's states P527 "has part" toward it, read
 * on the part's items that claim its identity (`place_identifiers`), or a
 * serial object's that its own kind records are keyed by (`partItemSql`,
 * ADR-0259 decision 3), on every
 * item the whole carries, since a place made of parts claims none (ADR-0203)
 * and the Town Hall and Roland on the Marketplace of Bremen, once the Roland
 * is its part, still names the Town Hall by its P527, and on the local
 * subset's best statements whose id can key the part's record
 * (`statementKeySql`). A pair whose statements name both places as the part
 * is asked, as is one with only P276 "location", one with none, one a curator
 * took back, one an item proposed, whose four answers are a curator's (#2126),
 * one a statement proposed whose part stands farther than
 * `STATEMENT_ANSWER_REACH_M` from its whole's nearest place (ADR-0259
 * decision 2), and every pair where the subset is absent. P361 is the
 * statement recorded where both state the one relation.
 */
function wikidataPartsSql(scope: string): string {
  return `
  WITH items AS (
    SELECT pi.experience_id AS place, pi.value AS item, ${partItemSql('pi')} AS part_item
      FROM place_identifiers pi
     WHERE pi.scheme = 'wikidata'
  ), statements AS (
    SELECT p.id, part.place AS part_id,
           jsonb_build_object('property', c.property, 'subject', c.subject, 'value', c.value_item) AS statement
      FROM experience_merge_proposals p
      JOIN items part ON part.place IN (p.place_a, p.place_b) AND part.part_item
      JOIN items whole ON whole.place IN (p.place_a, p.place_b) AND whole.place <> part.place
      JOIN wikidata_claims c
        ON (c.property = 'P361' AND c.subject = part.item AND c.value_item = whole.item)
        OR (c.property = 'P527' AND c.subject = whole.item AND c.value_item = part.item)
     WHERE p.answer IS NULL AND p.taken_back_at IS NULL AND p.found_by <> 'shared_item' AND ${scope}
       AND (p.found_by <> 'statement' OR p.distance_m <= ${STATEMENT_ANSWER_REACH_M})
       AND c.rank >= 0 AND ${BEST('c')} AND source_id_fits_scheme('wikidata-statement', ${statementKeySql('c')})
  )
  SELECT s.id, min(s.part_id) AS part_id,
         (array_agg(s.statement ORDER BY s.statement->>'property', s.statement->>'subject', s.statement->>'value'))[1] AS statement
    FROM statements s
   GROUP BY s.id
  HAVING count(DISTINCT s.part_id) = 1`;
}

/**
 * Take back the statement pairs among `among` that wait on a twin question
 * another batch of the round found (`waitsOnStoredTwinSql`, ADR-0259 decision
 * 4), once every batch has written its pairs and before any is answered: a
 * whole of more than a batch of places is paired in a batch before its
 * part's twin may be. A pair a curator took back stays, for its mark.
 */
async function holdForTwins(client: PoolClient, among: readonly number[]): Promise<void> {
  await client.query(
    `DELETE FROM experience_merge_proposals p
      WHERE p.answer IS NULL AND p.found_by = 'statement' AND p.taken_back_at IS NULL AND ${HOLDS_ONE}
        AND ${waitsOnStoredTwinSql('p')}
        AND pg_try_advisory_xact_lock(hashtext('merge_proposal:' || p.id))`,
    [among],
  );
}

/** A pair `p` holding one of the batch's places, `$1`. */
const HOLDS_ONE = '(p.place_a = ANY($1::int[]) OR p.place_b = ANY($1::int[]))';

/** The whole of a pair `p` whose part is `d.part_id`. */
const WHOLE_OF_D = '(CASE WHEN d.part_id = p.place_a THEN p.place_b ELSE p.place_a END)';

/** Whether the pair `p` is a statement's pair that waits on its twin question (`waitsOnStoredTwinSql`). */
const WAITS_ON_TWIN = `(p.found_by = 'statement' AND ${waitsOnStoredTwinSql('p')})`;

/**
 * Answer "part of" every open pair Wikidata answers (`wikidataPartsSql`),
 * inside the drain's transaction, naming no curator, where the curator rules
 * let its part stand on the parts as they stand (`keptApartSql`). The
 * answer's row in the curation history is written with its part
 * (`writeCatalogueParts`). Nor is a pair whose part would make its whole a
 * serial object, a place a kind finds by its item or one another place is
 * merged into (`partsMakingWholes`, ADR-0255): it waits for a curator. A pair
 * a curator is answering at that moment holds its advisory lock
 * (`answerMergeProposalsOneByOne`) and is left for the curator. Nor is a
 * statement's pair whose twin question is still open, which `holdForTwins`
 * leaves standing when a curator held its lock: it waits for that answer.
 */
async function answerFromWikidata(client: PoolClient, among: readonly number[]): Promise<void> {
  const answerable = await client.query<{ id: number; whole_id: number; part_id: number }>(
    `SELECT p.id, ${WHOLE_OF_D} AS whole_id, d.part_id
       FROM experience_merge_proposals p JOIN (${wikidataPartsSql(HOLDS_ONE)}) d ON d.id = p.id
      WHERE p.answer IS NULL AND NOT ${keptApartSql(WHOLE_OF_D, 'd.part_id')} AND NOT ${WAITS_ON_TWIN}`,
    [among],
  );
  const making = new Set((await partsMakingWholes(client, answerable.rows.map(row => ({ wholeId: row.whole_id, partId: row.part_id }))))
    .map(pair => `${pair.wholeId}>${pair.partId}`));
  const ids = answerable.rows.filter(row => !making.has(`${row.whole_id}>${row.part_id}`)).map(row => row.id);
  await client.query(
    `UPDATE experience_merge_proposals p
        SET answer = 'part_of', part_id = d.part_id, answered_by = NULL, answered_at = NOW(),
            answered_by_catalogue = true, answer_statement = d.statement
       FROM (${wikidataPartsSql(HOLDS_ONE)}) d
      WHERE p.id = d.id AND p.id = ANY($2::int[]) AND p.answer IS NULL
        AND NOT ${keptApartSql(WHOLE_OF_D, 'd.part_id')} AND NOT ${WAITS_ON_TWIN}
        AND pg_try_advisory_xact_lock(hashtext('merge_proposal:' || p.id))`,
    [among, ids],
  );
}

/**
 * Answer "two places" every open pair whose two places are components of one
 * site under distinct references that nothing ties further
 * (`componentsApartSql`, ADR-0272), inside the drain's transaction, naming no
 * curator, each with its row in the curation history on the pair's lower
 * place: the World Heritage list's answer, with the site and the two
 * references it rests on. A pair a curator is answering at that moment holds
 * its advisory lock and is left for the curator. Answers how many it
 * answered.
 */
async function answerComponentsApart(client: PoolClient, among: readonly number[]): Promise<number> {
  const answered = await client.query<{
    id: number; place_a: number; place_b: number; other_name: string;
    site_id: number; site_name: string; ref_a: string; ref_b: string;
  }>(
    `WITH apart AS (${componentsApartSql(HOLDS_ONE)})
     UPDATE experience_merge_proposals p
        SET answer = 'two', answered_by = NULL, answered_at = NOW(), answered_by_catalogue = true
       FROM apart
      WHERE p.id = apart.id AND p.answer IS NULL
        AND pg_try_advisory_xact_lock(hashtext('merge_proposal:' || p.id))
      RETURNING p.id, p.place_a, p.place_b, (SELECT b.name FROM experiences b WHERE b.id = p.place_b) AS other_name,
                apart.site_id, apart.site_name, apart.ref_a, apart.ref_b`,
    [among],
  );
  await logCurationActs(client, answered.rows.map(pair => ({
    experienceId: pair.place_a, curatorId: null, action: 'merge_proposal_answered' as const,
    details: {
      proposalId: pair.id, otherId: pair.place_b, otherName: pair.other_name, answer: 'two', catalogue: WORLD_HERITAGE_LIST,
      basis: { siteId: pair.site_id, siteName: pair.site_name, ref: pair.ref_a, otherRef: pair.ref_b },
    },
  })));
  return answered.rows.length;
}

/**
 * Write the part each answer of the catalogue names (#2125, ADR-0225 decision
 * 20): for every pair the pass answered part of from Wikidata among `among`,
 * the record of the statement it rests on, read again from the subset by its
 * subject, property and value for the statement's id (`statementKeySql`), one
 * that can key the record before one that cannot, in the whole
 * (`writeStatementPartRecords`), which makes the part, and the
 * answer's row in the curation history, naming no curator. A pair that holds its record
 * already and one whose statement the subset no longer holds get none. A pair
 * the curator rules keep apart once the parts written before it stand, a loop
 * or a chain too deep among them, is opened again, so it waits on the review
 * queue for a curator rather than standing answered with no part: Milecastle
 * 39's gateway, answered in the round that also made the milecastle the fourth
 * place under the Frontiers of the Roman Empire. The next round's answer sees
 * the chain and leaves the pair open, so the drain ends. Every pair the
 * catalogue answered part of whose record these rules refuse is opened this
 * way, whenever it was answered, the next time one of its places is drained,
 * and keeps the history row of its answer: on the development
 * catalogue on 2026-12-09, the Qutb Minar, the Burana Tower and the Leaning
 * Tower of Pisa, each under a whole another place is merged into. Read under
 * the batch's key (`PAIRING_LOCK`), which a take-back holds shared: a
 * take-back that commits before the batch is read here as taken back, and one
 * that starts during the batch waits for it and withdraws what it wrote.
 * Answers how many parts it wrote.
 */
async function writeCatalogueParts(client: PoolClient, among: readonly number[]): Promise<number> {
  const said = await client.query<{
    id: number; place_a: number; place_b: number; other_name: string; whole_id: number; part_id: number;
    statement_id: string; answer_statement: unknown;
  }>(
    `SELECT DISTINCT ON (p.id) p.id, p.place_a, p.place_b,
            (SELECT b.name FROM experiences b WHERE b.id = p.place_b) AS other_name,
            CASE WHEN p.part_id = p.place_a THEN p.place_b ELSE p.place_a END AS whole_id, p.part_id,
            ${statementKeySql('c')} AS statement_id, p.answer_statement
       FROM experience_merge_proposals p
       JOIN wikidata_claims c
         ON c.subject = p.answer_statement->>'subject' AND c.property = p.answer_statement->>'property'
        AND c.value_item = p.answer_statement->>'value'
      WHERE p.answer = 'part_of' AND p.answered_by_catalogue AND ${HOLDS_ONE}
      ORDER BY p.id, source_id_fits_scheme('wikidata-statement', ${statementKeySql('c')}) DESC, c.rank DESC, c.statement_id`,
    [among],
  );
  const { written, refused } = await writeStatementPartRecords(client, said.rows.map(row => ({
    wholeId: row.whole_id, partId: row.part_id, statementId: row.statement_id,
  })));
  const byPair = new Map(said.rows.map(row => [`${row.whole_id}>${row.part_id}`, row]));
  const pairOf = (pair: StatementPart) => byPair.get(`${pair.wholeId}>${pair.partId}`)!;
  await logCurationActs(client, written.map(pairOf).map(pair => ({
    experienceId: pair.place_a, curatorId: null, action: 'merge_proposal_answered' as const,
    details: {
      proposalId: pair.id, otherId: pair.place_b, otherName: pair.other_name, answer: 'part_of',
      partId: pair.part_id, catalogue: 'wikidata', statement: pair.answer_statement,
    },
  })));
  await client.query(
    `UPDATE experience_merge_proposals p
        SET answer = NULL, part_id = NULL, answered_at = NULL, answered_by_catalogue = false, answer_statement = NULL
      WHERE p.id = ANY($1::int[]) AND p.answer = 'part_of' AND p.answered_by_catalogue`,
    [refused.map(pairOf).map(pair => pair.id)],
  );
  return written.length;
}

/**
 * The version of the rule above. Raise it with any change to what pairs two
 * places — a reach, a threshold, a word list, a name the rule reads — and the
 * next drain pairs the whole catalogue under the new rule by itself: the
 * database records the version its proposals were found under
 * (`experience_pairing_rule`). 1 is the trigram rule of #1249; 2 adds one
 * name's words standing in the other's (ADR-0120); 3 answers "part of"
 * from Wikidata (ADR-0150); 4 pairs a serial site's part like any place
 * (#1250); 5 records the words a containment stands on (#2194), which pairs
 * nothing new and fills `matched_words` on every open pair; 6 measures a pair
 * between the places' pins rather than their stored points (#2652); 7 asks two
 * places whose outlines hold each other, writes the part each answer from
 * Wikidata names, and derives what lies within what (#2125); 8 asks a kind's
 * place and the place made of parts that holds its item (#2126); 9 compares a
 * cast by its work's names rather than the name of where it stands (#2940);
 * 10 pairs an area or a line with parts as any place, never with its own part,
 * and asks the shared item only of a serial object (ADR-0218 decision 13,
 * #2934); 11 asks a place whose item states a part statement toward a place
 * with parts at any distance, and answers it within 10 km (ADR-0259, #3073);
 * 12 keeps apart only two components of one site, so a section of a site by a
 * statement is asked about the site's components (ADR-0263, #3120); 13 answers
 * two places to two components of one site that nothing ties further, from the
 * World Heritage list (ADR-0272, #3162); 14 compares no name made of the lives
 * a place was part of (#3349).
 */
export const PAIRING_RULE_VERSION = 14;

/**
 * What one drain did: how many marked places it paired again, whether it ran
 * over the whole catalogue, how many pairs it left open among them, how many
 * it answered "part of" from Wikidata, each with its part written, and how
 * many "two places" from the World Heritage list (ADR-0272).
 */
export interface PairingDrain {
  places: number;
  wholeCatalogue: boolean;
  open: number;
  fromWikidata: number;
  fromList: number;
}

/**
 * The most places one batch of the drain works on in one transaction: what
 * bounds how long a batch holds the pairing key (`PAIRING_LOCK`), and so how
 * long a curator's answer waits for one.
 */
export const PAIRING_BATCH = 200;

/**
 * What one round of the drain pairs: its places, and the marks it found on
 * them, each as it stood (`marked_at`), so the round clears only a mark no
 * writer has set again since.
 */
interface Round {
  places: number[];
  marks: Map<number, string>;
}

/**
 * Pair again every place whose pairing inputs changed since the last drain
 * (#1950): the places `mark_pairing_due()` marked — a renamed place, a moved
 * pin, a refusal taken back, a pin that admits a place, a publish, a part
 * added, a merge or its undo, a separation — through the one statement the
 * whole pass uses (`writeProposals`), so the narrowed and the whole pass never
 * measure a pair differently. When the database's rule version differs from
 * `PAIRING_RULE_VERSION` it pairs the whole catalogue first and records the
 * version once that round has committed; a pass that stops before it is done
 * is begun again by the next drain. Else, when a Wikidata subset build was
 * swapped in since the part statements were last read
 * (`experience_pairing_rule.statements_build_id`), it pairs the places of
 * every statement pair and of every pair the World Heritage list answers
 * first (`statementRound`), and records the build alike.
 *
 * A round works in batches of `batch` places, each its own transaction under
 * the pairing key (`PAIRING_LOCK`, #2842), so a curator's answer waits for
 * one batch at most, never for the drain. It takes each step over every batch
 * before the next (`pairRound`), so every pair of the round is found before
 * any part is written: a part takes its whole out of the pairs a batch looks
 * for. Marks the round's own writes leave are paired by the next round,
 * until a round finds none. One drain at a time: a drain holds its own session
 * key across its rounds, and a second waits for it. A mark a writer still
 * holds uncommitted is skipped and stays for the next drain, which pairs the
 * place as that writer left it. A failed batch rolls back and is logged,
 * never undoing what the caller or an earlier batch wrote, and the marks it
 * had not cleared stay for the next drain; the drain then returns null.
 */
export async function drainPairing(batch = PAIRING_BATCH): Promise<PairingDrain | null> {
  let client: PoolClient | undefined;
  let draining = false;
  try {
    client = await pool.connect();
    await client.query('SELECT pg_advisory_lock($1, 1)', [PAIRING_LOCK]);
    draining = true;
    const rule = await client.query<{ rule_version: number; statements_build_id: number | null }>(
      'SELECT rule_version, statements_build_id FROM experience_pairing_rule',
    );
    const wholeCatalogue = rule.rows[0]?.rule_version !== PAIRING_RULE_VERSION;
    const build = await latestSubsetBuild(client);
    const paired = new Set<number>();
    const answered = { fromWikidata: 0, fromList: 0 };
    const pair = async (round: Round) => {
      const counted = await pairRound(client!, round, batch);
      answered.fromWikidata += counted.fromWikidata;
      answered.fromList += counted.fromList;
      for (const place of round.places) paired.add(place);
    };
    if (wholeCatalogue) {
      await pair(await roundOf(client, true));
      await client.query('UPDATE experience_pairing_rule SET rule_version = $1, statements_build_id = $2', [PAIRING_RULE_VERSION, build]);
    } else if (build !== null && build !== rule.rows[0]?.statements_build_id) {
      await pair(await statementRound(client));
      await client.query('UPDATE experience_pairing_rule SET statements_build_id = $1', [build]);
    }
    for (let round = await roundOf(client, false); round.places.length > 0; round = await roundOf(client, false)) {
      await pair(round);
    }
    const open = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM experience_merge_proposals p
        WHERE p.answer IS NULL AND (p.place_a = ANY($1::int[]) OR p.place_b = ANY($1::int[]))`,
      [[...paired]],
    );
    return { places: paired.size, wholeCatalogue, open: open.rows[0].n, ...answered };
  } catch (error) {
    await client?.query('ROLLBACK').catch(() => undefined);
    console.error('[merge] pairing the changed places with near places failed:', error);
    return null;
  } finally {
    // A connection that could not give the drain's key back is closed, not
    // pooled: it would hold the key and keep every later drain waiting.
    const kept = draining
      ? await client!.query('SELECT pg_advisory_unlock($1, 1)', [PAIRING_LOCK]).then(() => undefined, (error: Error) => error)
      : undefined;
    client?.release(kept);
  }
}

/**
 * The local Wikidata subset build the wikidata_* tables hold
 * (`wikidata_subset_builds`), or null where none was swapped in.
 */
async function latestSubsetBuild(client: PoolClient): Promise<number | null> {
  const latest = await client.query<{ build_id: number }>(
    'SELECT build_id FROM wikidata_subset_builds ORDER BY swapped_at DESC, build_id DESC LIMIT 1',
  );
  return latest.rows[0]?.build_id ?? null;
}

/**
 * The round a newly swapped-in subset build asks for (ADR-0259): a build
 * that adds or drops a part statement marks no place, so the places of every
 * pair a statement proposes over the whole catalogue (`statementPairsSql`),
 * and those of every open statement pair, which a dropped statement takes
 * back, are paired again. So are those of every open pair the World Heritage
 * list answers on this build (`componentsApartSql`, ADR-0272), which waited
 * while no build, or an emptied one, was held. Clears no mark: the marked
 * rounds that follow pair those places as their writers left them.
 */
async function statementRound(client: PoolClient): Promise<Round> {
  const places = await client.query<{ id: number }>(
    `WITH stated AS (${statementPairsSql(null)}), apart AS (${componentsApartSql('true')})
     SELECT place_a AS id FROM stated UNION SELECT place_b FROM stated
     UNION SELECT unnest(ARRAY[p.place_a, p.place_b]) FROM experience_merge_proposals p
      WHERE p.answer IS NULL AND p.found_by = 'statement'
     UNION SELECT unnest(ARRAY[place_a, place_b]) FROM apart
     ORDER BY 1`,
  );
  return { places: places.rows.map(row => row.id), marks: new Map() };
}

/**
 * The next round: every place, for the whole pass, or the marked places, the
 * parts of the wholes among them and their leaves at any depth. A part is
 * paired while its whole is offered (`placeOrPartOfferedSql`, any relation),
 * so a whole marked for a change of its own state is paired with its parts:
 * published, refused or taken back, the whole itself is in no pair (#1250).
 * And a leaf holds what lies within it only while a whole above it is offered
 * (`lies_within_outer()`), so the round reaches the ponds of an Oshino Hakkai
 * a curator nests inside Fujisan when Fujisan's own standing changes (#2863).
 * And the wholes above a marked place, whose ground a statement's pair is
 * measured on (ADR-0259): a stretch of a wall that moves moves the distance
 * of the site's pairs, unmarked themselves.
 * A mark a writer holds is skipped (`SKIP LOCKED`), and stays for a later round.
 */
async function roundOf(client: PoolClient, wholeCatalogue: boolean): Promise<Round> {
  const marked = await client.query<{ experience_id: number; marked_at: string }>(
    'SELECT experience_id, marked_at::text AS marked_at FROM experience_pairing_due ORDER BY experience_id FOR UPDATE SKIP LOCKED',
  );
  const marks = new Map(marked.rows.map(row => [row.experience_id, row.marked_at]));
  const places = wholeCatalogue
    ? await client.query<{ id: number }>('SELECT id FROM experiences ORDER BY id')
    : await client.query<{ id: number }>(
      `SELECT u.id FROM unnest($1::int[]) AS u(id)
        UNION SELECT part_id FROM experience_parts WHERE whole_id = ANY($1::int[])
        UNION SELECT leaf_id FROM whole_leaves WHERE whole_id = ANY($1::int[])
        UNION SELECT place_ancestors($1::int[]) ORDER BY 1`,
      [[...marks.keys()]],
    );
  return { places: places.rows.map(row => row.id), marks };
}

/**
 * Pair a round's places, one step at a time over all of them, in batches of
 * `batch` places, each batch its own transaction under the pairing key taken
 * first (`PAIRING_LOCK`): their pairs; the statement pairs a twin another
 * batch found holds back (`holdForTwins`); the answers Wikidata gives; the
 * answers the World Heritage list gives (ADR-0272); the parts Wikidata's
 * answers name; then what lies within what (ADR-0232 decision 6) and the
 * round's marks on them cleared. Every pair is found before any part is
 * written, as the parts would take their wholes out of pairing. Answers how
 * many pairs Wikidata answered with a part written, and how many the list
 * answered.
 */
async function pairRound(
  client: PoolClient, round: Round, batch: number,
): Promise<Pick<PairingDrain, 'fromWikidata' | 'fromList'>> {
  const answered = { fromWikidata: 0, fromList: 0 };
  const steps: ((places: number[]) => Promise<unknown>)[] = [
    places => writeProposals(client, places),
    places => holdForTwins(client, places),
    places => answerFromWikidata(client, places),
    async places => { answered.fromList += await answerComponentsApart(client, places); },
    async places => { answered.fromWikidata += await writeCatalogueParts(client, places); },
    async places => {
      await client.query('SELECT refresh_lies_within($1::int[])', [places]);
      await clearMarks(client, places, round.marks);
    },
  ];
  for (const step of steps) {
    for (let at = 0; at < round.places.length; at += batch) {
      await client.query('BEGIN');
      await client.query('SELECT share_view_trees()');
      await client.query('SELECT pg_advisory_xact_lock($1, 0)', [PAIRING_LOCK]);
      await step(round.places.slice(at, at + batch));
      await client.query('COMMIT');
    }
  }
  return answered;
}

/**
 * Clear the marks the round found on `places`, each only as the round found
 * it: a mark a writer set again since (a later `marked_at`) stays, and so
 * does one a writer holds, for the next round.
 */
async function clearMarks(client: PoolClient, places: readonly number[], marks: ReadonlyMap<number, string>): Promise<void> {
  const found = places.filter(place => marks.has(place));
  if (found.length === 0) return;
  await client.query(
    `DELETE FROM experience_pairing_due d
      WHERE d.experience_id IN (
        SELECT m.experience_id FROM experience_pairing_due m
          JOIN unnest($1::int[], $2::timestamptz[]) AS s(id, marked_at)
            ON s.id = m.experience_id AND s.marked_at = m.marked_at
           FOR UPDATE OF m SKIP LOCKED)`,
    [found, found.map(place => marks.get(place))],
  );
}

/** A drain in words, for a run's closing line and the server log. */
export function pairingSentence(drain: PairingDrain | null): string {
  if (drain === null) return 'the pairing of near places failed; the server log has the cause';
  const answered = (drain.fromWikidata === 0 ? '' : `, ${drain.fromWikidata} answered part of from Wikidata`)
    + (drain.fromList === 0 ? '' : `, ${drain.fromList} answered two places from the World Heritage list`);
  const open = `${drain.open} near pair${drain.open === 1 ? '' : 's'} open${answered}`;
  if (drain.wholeCatalogue) return `the whole catalogue paired again under the pairing rule's new version, ${open}`;
  if (drain.places === 0) return 'no place changed what pairs it with near places';
  return `${drain.places} changed place${drain.places === 1 ? '' : 's'} paired again with near places, ${open} among them`;
}
