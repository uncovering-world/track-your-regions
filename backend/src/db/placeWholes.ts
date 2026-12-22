/**
 * The places a place is made of and the wholes above it (ADR-0100, ADR-0211):
 * the rule a read or a write about a whole and its parts composes. A reader is
 * told where a place is by its pin, and a whole by its leaves' pins (ADR-0232
 * decision 3, `placePins.ts`); a serial site's lines are its records in World
 * Heritage components (ADR-0198, ADR-0200).
 *
 * - `madeOfSql` is the places a place is made of, itself among them, and
 *   `withWholesSql` the places given and every whole above them;
 * - `wholeOfSql`, `partOfNameSql` and `partOfFactsSql` name the whole a part
 *   is in, as a card reads it, and `partOfReasonSql` how it belongs to it;
 * - `shownNameSql` is the name a place is shown by on a row of its own, a
 *   work's cast by its work's name with where it stands;
 * - `answeringPlaceOfSql` is the place a curator's write about a place is
 *   judged and locked under;
 * - `itemHeldSql` asks whether a list line already is an item, and
 *   `partsAnItemHoldsSql` which other parts of a site an item holds (#1944),
 *   and `candidateHoldsSql` those a candidate for a record holds,
 *   which `partItemSettledSql` says a curator already answered;
 * - `standingMergeOntoSql` asks whether a place stands merged into another,
 *   which keeps it from being made a whole, save a *same group* answer's
 *   (`SAME_GROUP`, ADR-0218 decision 14).
 */

import { MEMBERSHIPS, componentRecordSql, partRecordSql, placeHoldsKindSql, siteMembershipSql } from './membership.js';
import { partRecordShownSql } from './readerPredicates.js';
import { claimedSql } from './claims.js';

/**
 * The places a place is made of, itself among them: the place, the places
 * that are its parts and its leaves, as an int[] for `= ANY(...)`. `places`
 * is an int[] expression, `ARRAY[e.id]` for one place.
 *
 * The leaves, because a reader is shown a nested whole's leaves' pins, and a
 * read or write about one of them from the whole (its picture on a pin,
 * placing the whole) has to find it. The direct parts too, because a site's
 * run and a curator's write find the site's lines on them: a part that is a
 * whole holds its own line's record, which no reader shows on the site. For a
 * whole none of whose parts is a whole the two are the same places. Its
 * aliases are its own, so a caller that names the place by `prt` or `wl`
 * (#1430) is not read as the table inside.
 */
export function madeOfSql(places: string): string {
  return `ARRAY(SELECT unnest(${places})
    UNION ALL SELECT made_part.part_id FROM experience_parts made_part WHERE made_part.whole_id = ANY(${places})
    UNION ALL SELECT made_leaf.leaf_id FROM whole_leaves made_leaf WHERE made_leaf.whole_id = ANY(${places}))`;
}

/**
 * The places given and every whole above them, as an int[]: the places whose
 * own answer moves when the given places' pins move — Ancient Thebes is
 * placed again when the Temple of Karnak's pin is, and Fujisan when a pond
 * of an Oshino Hakkai nested in it is (ADR-0211).
 */
export function withWholesSql(places: string): string {
  return `ARRAY(SELECT unnest(${places}) UNION SELECT place_ancestors(${places}))`;
}

/**
 * The whole the place `place` is a part of, or NULL when it is a part of
 * none: the site a component belongs to (ADR-0100). A part of two wholes
 * answers the lower id, so every lookup names the same one.
 */
export function wholeOfSql(place: string): string {
  return `(SELECT min(whole_of.whole_id) FROM experience_parts whole_of WHERE whole_of.part_id = ${place})`;
}

/**
 * The name of the serial site the place `place` (an id expression) is a part
 * of, or NULL: what a part is read by where it is in no kind of its own, on
 * the near-places card (#1250). The same whole as
 * `wholeOfSql`.
 */
export function partOfNameSql(place: string): string {
  return `(SELECT whole_name.name FROM experiences whole_name WHERE whole_name.id = ${wholeOfSql(place)})`;
}

/**
 * How the place `place` belongs to the whole `partOfNameSql` names, or NULL:
 * the reason of that pair (`experience_parts.reason`), `component` for a World
 * Heritage site's component and `copy` for a work's cast, otherwise a part a
 * Wikidata statement or a curator claims (#2861). The Roland in Bremen is a
 * part of its marketplace, not a component of a World Heritage site.
 */
export function partOfReasonSql(place: string): string {
  return `(SELECT whole_reason.reason FROM experience_parts whole_reason
            WHERE whole_reason.part_id = ${place} AND whole_reason.whole_id = ${wholeOfSql(place)})`;
}

/**
 * Whether `name` already names `work`, as whole words in any case: "Maman" and
 * "Maman (Tokyo)" name *Maman*, while "Cleveland Museum of Art" does not name
 * *Eve*, which it holds only inside a word. The work's name is matched as
 * text: every character that is neither a letter, a digit nor a space is
 * escaped before it goes into the pattern, and it is bounded by the name's
 * ends or a character that is no part of a word, so a work whose name ends in
 * punctuation, "Spider (1997)", still names itself.
 */
function namesItsWorkSql(name: string, work: string): string {
  return `(lower(${name}) ~ ('(^|\\W)' || regexp_replace(lower(${work}), '([^[:alnum:][:space:]])', '\\\\\\1', 'g') || '(\\W|$)'))`;
}

/**
 * The name the place under the `experiences` alias `e` is shown by on a row of
 * its own: a work's cast by the work's name with where it stands, "Maman
 * (London)", and every other place by its name. A cast is a place named for
 * where it stands (`writeCasts`, ADR-0232 decision 4), and "London" alone,
 * beside the Millennium Bridge on the near-places card, reads as the city. The
 * stored name stays where it stands, as the work's card lists its casts: there
 * the work's name is on screen, and a read for such a card names the place
 * whose card it is as `onScreen` (an id expression), so a cast of that work
 * keeps its bare name. A cast of two works is shown by the lower id's, as
 * `wholeOfSql` names one whole; a cast whose name names its work already (one
 * the source gave no place, called by its work) is shown as it stands.
 * Reads only `e.id` and `e.name`, so `e` may be a row a CTE carries them on.
 */
export function shownNameSql(e: string, onScreen?: string): string {
  const besideItsWork = onScreen === undefined ? '' : `
        AND NOT EXISTS (SELECT 1 FROM experience_parts on_screen
                         WHERE on_screen.part_id = ${e}.id AND on_screen.whole_id = ${onScreen} AND on_screen.reason = 'copy')`;
  const ownName = e + '.name';
  const work = `(SELECT shown_work.name FROM experiences shown_work
      WHERE shown_work.id = (SELECT min(cast_of.whole_id) FROM experience_parts cast_of
                              WHERE cast_of.part_id = ${e}.id AND cast_of.reason = 'copy')
        AND NOT ${namesItsWorkSql(ownName, 'shown_work.name')}${besideItsWork})`;
  return `COALESCE(${work} || ' (' || ${e}.name || ')', ${e}.name)`;
}

/**
 * The same whole as `partOfNameSql`, as a jsonb object a queue card names it
 * by (#2158), or NULL: its id, which the card opens it by (#2293), its name, the World Heritage id its site's run knows it
 * by and its page on the World Heritage list, and the reference the list gives
 * the part ("1209-002"). A part found through Wikidata's "part of" or named by
 * a curator carries no reference and no site membership, so those are null.
 */
export function partOfFactsSql(place: string): string {
  return `(SELECT jsonb_build_object(
             'id', whole_facts.id,
             'name', whole_facts.name,
             'unesco_id', site_facts.external_id,
             'unesco_url', whole_facts.metadata->>'unescoUrl',
             'component_ref', part_rec.external_id)
           FROM experience_parts part_facts
           JOIN experiences whole_facts ON whole_facts.id = part_facts.whole_id
           LEFT JOIN ${MEMBERSHIPS} site_facts ON part_facts.reason = 'component' AND ${siteMembershipSql('site_facts', 'part_facts')}
           LEFT JOIN ${MEMBERSHIPS} part_rec ON part_rec.experience_id = part_facts.part_id
                                            AND part_rec.whole_id = part_facts.whole_id AND ${componentRecordSql('part_rec')}
          WHERE part_facts.part_id = ${place} AND part_facts.whole_id = ${wholeOfSql(place)})`;
}

/**
 * The place a curator answers for a place under: the site it is a part of
 * where it holds no kind of its own (ADR-0100), and itself otherwise. Its
 * scope, its source and its lock are the ones a write on the place is judged
 * and taken under, as the site's are for a component. A part that holds a kind
 * of its own is a place in its own right (ADR-0100 decision 2): the Karnak
 * Temple Complex, once the Temple of Karnak is merged into it, answers for
 * itself under its own source, regions and history (#1250). A part of two
 * sites answers to the lower id, so every lookup names the same one.
 */
export function answeringPlaceOfSql(place: string): string {
  return `COALESCE(CASE WHEN NOT ${placeHoldsKindSql(place)}
                        THEN ${wholeOfSql(place)} END, ${place})`;
}

/**
 * Some component already is the item `item` (an SQL expression): a record of
 * a list line carries it, a part's or a site's own (ADR-0200), since a
 * component is one item and an item one component.
 */
export function itemHeldSql(item: string): string {
  return `EXISTS (SELECT 1 FROM ${MEMBERSHIPS} held_rec
                   WHERE ${componentRecordSql('held_rec')} AND held_rec.wikidata_items @> ARRAY[(${item})::text])`;
}

/**
 * The reason a merge records when a place folds into the place made of parts
 * it is one group with (ADR-0218 decision 14, #2126): a curator's answer that
 * a kind's place and the place made of parts that holds its item are the same
 * group, or the undo of a kind's separation from such a place
 * (`undoSeparation`). It is the one merge onto a place made of parts that stands.
 * The merge asks it (`partsBarMerge`), a curator's part word reads past such a
 * merge (`standingMergeOntoSql`), and the Catalogue Check lists every other.
 */
export const SAME_GROUP = 'same_group';

/**
 * Whether a merge into the place `survivor` (an SQL expression) stands that
 * is not a *same group* answer: the place another place was folded into,
 * which a first part may make a serial object (ADR-0203, ADR-0218 decision
 * 13).
 */
export function standingMergeOntoSql(survivor: string): string {
  return `EXISTS (SELECT 1 FROM experience_merges m
                   WHERE m.survivor_id = ${survivor} AND m.undone_at IS NULL AND m.reason <> '${SAME_GROUP}')`;
}

/**
 * Whether one of places `a` and `b` (SQL expressions over integers) is a
 * part of the other at some level (`place_ancestors()`): two places on the
 * ground whatever the whole's shape, the Fonserannes locks and the Canal du
 * Midi. The merge refuses the pair (`partsBarMerge`), the same-place search
 * says so before a curator chooses, and the near-places pass never asks it.
 */
export function ownPartSql(a: string, b: string): string {
  return `((${a})::int IN (SELECT place_ancestors(ARRAY[(${b})::int]))
           OR (${b})::int IN (SELECT place_ancestors(ARRAY[(${a})::int])))`;
}

/**
 * Whether making `part` a part of `whole` (SQL expressions over integers) would
 * put one component of a site under another of the same site: the whole is, or
 * lies under, a component of a site, and the part is, or holds at any depth,
 * another component of it (each holding a World Heritage components record in
 * the same whole, a part relation of reason `component`, `part_claim_reason()`).
 * Two components of one site are never part and whole of each other by a
 * statement, directly or through a third place (ADR-0263, narrowing ADR-0259
 * decision 4): Lokrum Island states P361 toward the item of the Old City of
 * Dubrovnik, which the site and its old town component both carry, and the
 * island is the site's other component, never a part of the old town. A place
 * that is a part of the site only by a statement or a curator's word is a
 * section of it, and may hold the site's components: the Upper
 * Germanic-Rhaetian Limes, a part of the Frontiers of the Roman Empire by a
 * statement, holds the Frontiers' watchtowers along it.
 *
 * The walk up from the whole and the walk down from the part are each read once
 * into an array, which the index on a part answers. A walk asked inside the
 * self-join runs again for every two components of every site (#3382).
 */
export function componentsOfOneSiteSql(whole: string, part: string): string {
  return `EXISTS (SELECT 1 FROM experience_parts comp_up
                    JOIN experience_parts comp_down
                      ON comp_down.whole_id = comp_up.whole_id AND comp_down.part_id <> comp_up.part_id
                   WHERE comp_up.reason = 'component' AND comp_down.reason = 'component'
                     AND comp_up.part_id = ANY (ARRAY[(${whole})::int]
                                                || ARRAY(SELECT place_ancestors(ARRAY[(${whole})::int])))
                     AND comp_down.part_id = ANY (ARRAY[(${part})::int]
                                                  || ARRAY(SELECT place_descendants(ARRAY[(${part})::int]))))`;
}

/**
 * The other parts of the site `whole` that the Wikidata item `item` holds, as
 * a jsonb array of `{ ref, name }` in reference order, empty where it holds
 * none (#1944). `part` is the place the item is held by or offered to, left
 * out with the site itself.
 *
 * An item holds a part when it has the part's item as its part (`P527`), or
 * when the part's item names it as its whole (`P361`). The part's item is the
 * one on its record, or any item that carries its number (`P757`), since
 * Wikidata puts a line's number on the item it takes the line to be. Such an
 * item may name something wider than one line: Köln's Praetorium (`1631-076`)
 * bound to Q23048, the whole Roman city, which holds Köln-Deutz (`1631-077`).
 * It may as well be right, a route holding its stages or an ensemble its
 * buildings, so this is what a curator is shown, never a refusal (the
 * maintainer's decision on #1944, 2026-12-14). Only a shown part of the site
 * counts. It reads the local Wikidata subset, so it finds nothing before the
 * subset's first build.
 */
export function partsAnItemHoldsSql(item: string, whole: string, part: string): string {
  return `COALESCE((SELECT jsonb_agg(jsonb_build_object('ref', held.ref, 'name', held.name) ORDER BY held.ref, held.name)
      FROM (SELECT DISTINCT held_rec.external_id AS ref, held_part.name
              FROM ${MEMBERSHIPS} held_rec
              JOIN experiences held_part ON held_part.id = held_rec.experience_id AND held_part.merged_into_id IS NULL
             WHERE held_rec.whole_id = ${whole} AND held_rec.experience_id <> ${part}
               AND ${partRecordSql('held_rec')} AND ${partRecordShownSql('held_rec', 'held_part')}
               AND EXISTS (
                 SELECT 1
                   FROM (SELECT has_part.value_item AS item
                           FROM workbench.wikidata_claims has_part
                          WHERE has_part.subject = ${item} AND has_part.property = 'P527' AND has_part.rank >= 0
                            AND has_part.value_item IS NOT NULL
                         UNION ALL
                         SELECT part_of.subject
                           FROM workbench.wikidata_claims part_of
                          WHERE part_of.property = 'P361' AND part_of.value_item = ${item} AND part_of.rank >= 0) held_item
                  WHERE held_item.item <> ${item}
                    AND (held_item.item = ANY(held_rec.wikidata_items)
                         OR EXISTS (SELECT 1 FROM workbench.wikidata_claims numbered
                                     WHERE numbered.subject = held_item.item AND numbered.property = 'P757'
                                       AND numbered.rank >= 0 AND numbered.value #>> '{}' = held_rec.external_id)))) held),
    '[]'::jsonb)`;
}

/**
 * The other parts of its site that a candidate item for the record `rec`
 * holds (`partsAnItemHoldsSql`), what the candidate card warns about and no
 * batch confirms (#1944). A site's own line's item is the site's, which holds
 * its parts by right, so it holds none here.
 */
export function candidateHoldsSql(item: string, rec: string): string {
  return `CASE WHEN ${rec}.whole_id <> ${rec}.experience_id
               THEN ${partsAnItemHoldsSql(item, `${rec}.whole_id`, `${rec}.experience_id`)}
               ELSE '[]'::jsonb END`;
}

/**
 * Whether a curator already answered for the item on the part's record `rec`
 * (#1944): chose it, or chose none, on the part's card, or said under
 * *Identifiers* that it only refers to the part or, before the part's own
 * editor existed, that it is taken off. A wider item answered for is neither
 * listed by the watch nor warned about on the card again: a route kept for
 * its stage stays kept.
 */
export function partItemSettledSql(rec: string): string {
  return `(${claimedSql(rec, 'wikidata_items')}
    OR EXISTS (SELECT 1 FROM place_identifier_verdicts settled
                WHERE settled.experience_id = ${rec}.experience_id AND settled.scheme = 'wikidata'
                  AND settled.value = ${rec}.wikidata_items[1] AND settled.verdict IN ('refers', 'removed')))`;
}
