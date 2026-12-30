/**
 * What must be true of a whole's parts (ADR-0100, ADR-0198): one line of a
 * source's list is one part, and an item names one place.
 *
 * Both read the parts' records in their whole (`partRecordSql`), the column
 * that makes a place a part, rather than the relation derived from it.
 */

import {
  MEMBERSHIPS, componentRecordSql, membershipAdmittedSql, partRecordSql, placeOfferedSql,
} from '../../../db/membership.js';
import {
  hasPinSql, partRecordShownSql, placeOrPartOfferedSql,
} from '../../../db/readerPredicates.js';
import { TODAY, placeStandsSql } from '../../../db/readDays.js';
import { partItemSettledSql, partsAnItemHoldsSql } from '../../../db/placeWholes.js';
import { count, text } from './assertion.js';
import type { AssertionRow, CatalogueAssertion } from './assertion.js';

/** How far apart two parts under one reference may stand and still be one line read twice. */
const ONE_SPOT_M = 10;
/** How far apart two parts carrying one item stand before the item cannot be both. */
const FAR_APART_M = 1000;

/**
 * A copy of a line still standing: its part is still in the world, and its
 * record in the whole `rec` is not turned down. A curator who turns the copy's
 * line down settles the row (ADR-0053).
 */
const standingLineSql = (rec: string, part: string) => `${placeStandsSql(part, TODAY)} AND ${membershipAdmittedSql(rec)}`;

/**
 * Two parts of one whole under one reference, standing at one spot.
 *
 * The list gives each line a reference, and a run pairs a line it reads again
 * with the part already standing there (ADR-0137). Two parts at one spot under
 * one reference are that line read twice, so a row means a writer wrote a
 * line twice. Hidden copies count too, since they hide the part's reference
 * from the run's lookup (the registry holds a reference two places claim as
 * identifying neither).
 */
const partsOfOneWholeAtOneSpot: CatalogueAssertion = {
  id: 'parts-of-one-whole-at-one-spot',
  area: 'places',
  title: 'Two parts of one site under one reference, at one spot',
  kind: 'invariant',
  meaning:
    'One line of the site\'s list stands twice, as two parts at the same spot. '
    + 'A curator turns down the copy that waits unread on the site\'s card. '
    + 'A copy no card shows means a run wrote the line twice, so tell the admin who runs it.',
  sql: `SELECT w.id AS whole_id, w.name AS whole_name, ra.external_id AS reference,
               a.id AS first_id, a.name AS first_name, b.id AS second_id, b.name AS second_name,
               ST_Distance(a.pin::geography, b.pin::geography) AS metres
          FROM ${MEMBERSHIPS} ra
          JOIN ${MEMBERSHIPS} rb
            ON rb.source_id = ra.source_id AND rb.whole_id = ra.whole_id
           AND rb.external_id = ra.external_id AND rb.experience_id > ra.experience_id
           AND ${partRecordSql('rb')}
          JOIN experiences a ON a.id = ra.experience_id AND a.merged_into_id IS NULL
          JOIN experiences b ON b.id = rb.experience_id AND b.merged_into_id IS NULL
          JOIN experiences w ON w.id = ra.whole_id
         WHERE ${partRecordSql('ra')}
           AND ST_DWithin(a.pin::geography, b.pin::geography, ${ONE_SPOT_M})
           AND ${standingLineSql('ra', 'a')} AND ${standingLineSql('rb', 'b')}
         ORDER BY w.name, ra.external_id, a.id`,
  describe: (row: AssertionRow) => `${text(row, 'whole_name')} (#${count(row, 'whole_id')}), `
    + `${text(row, 'reference')}: ${text(row, 'first_name')} (#${count(row, 'first_id')}) and `
    + `${text(row, 'second_name')} (#${count(row, 'second_id')}), `
    + `${Math.round(count(row, 'metres'))} m apart`,
};

/**
 * One Wikidata item on parts of one whole that stand far apart.
 *
 * A list line's item is its part's (ADR-0200), and parts a kilometre or more
 * apart are not one place, so the item names one of them, or the whole they
 * make up. Measured on the development catalogue on 2026-11-13: 10 items on
 * parts a reader is shown, among them Masoala National Park on its six
 * parcels, 73 km apart, and the Daursky reserve on both Dauria parts, 78 km
 * apart. The registry already holds such an item as referring on every part,
 * so nothing is joined by it; what is wrong is the picture and article each
 * part takes from it. Only parts a reader is shown are asked about, since a
 * part no reader sees still waits for a curator who can settle its item then.
 * A part given its own item or none on its card (#1944) no longer carries this
 * one, and a part a curator says it only refers to (`place_identifier_verdicts`)
 * is settled.
 */
const itemOnFarParts: CatalogueAssertion = {
  id: 'item-on-far-parts',
  area: 'places',
  title: 'One Wikidata item on parts of one site more than a kilometre apart',
  kind: 'invariant',
  meaning:
    'Parts this far apart are not one place, so the item names at most one of them. '
    + 'On each other part\'s card, a curator gives the part its own item or takes this one off. '
    + 'Where the item rightly covers a part, Identifiers says it only refers to the place.',
  sql: `WITH carried AS (
          SELECT rec.whole_id, item, part.id AS part_id, part.name, part.pin AS location
            FROM ${MEMBERSHIPS} rec
            JOIN experiences part ON part.id = rec.experience_id AND part.merged_into_id IS NULL
            JOIN experiences whole ON whole.id = rec.whole_id
           CROSS JOIN LATERAL unnest(rec.wikidata_items) AS item
           WHERE ${partRecordSql('rec')} AND ${placeOfferedSql('whole')}
             AND ${partRecordShownSql('rec', 'part')} AND ${hasPinSql('part')}
             AND NOT EXISTS (SELECT 1 FROM place_identifier_verdicts v
                              WHERE v.experience_id = part.id AND v.scheme = 'wikidata' AND v.value = item
                                AND v.verdict IN ('refers', 'removed'))
        ), far AS (
          SELECT a.whole_id, a.item, max(ST_Distance(a.location::geography, b.location::geography)) AS metres
            FROM carried a
            JOIN carried b ON b.whole_id = a.whole_id AND b.item = a.item AND b.part_id <> a.part_id
           GROUP BY a.whole_id, a.item
          HAVING max(ST_Distance(a.location::geography, b.location::geography)) > ${FAR_APART_M}
        )
        SELECT far.whole_id, w.name AS whole_name, far.item, label.label, far.metres,
               array_agg(c.name || ' (#' || c.part_id || ')' ORDER BY c.name, c.part_id) AS parts
          FROM far
          JOIN experiences w ON w.id = far.whole_id
          JOIN carried c ON c.whole_id = far.whole_id AND c.item = far.item
          LEFT JOIN workbench.wikidata_labels label ON label.id = far.item AND label.language = 'en'
         GROUP BY far.whole_id, w.name, far.item, label.label, far.metres
         ORDER BY far.metres DESC, far.item`,
  describe: (row: AssertionRow) => {
    const label = text(row, 'label');
    const item = label ? `${text(row, 'item')} (${label})` : text(row, 'item');
    // Names come from outside; each is read as `text` reads a column.
    const parts = Array.isArray(row.parts) ? (row.parts as unknown[]).map(one => text({ one }, 'one')) : [];
    return `${text(row, 'whole_name')} (#${count(row, 'whole_id')}): ${item} on parts up to `
      + `${(count(row, 'metres') / 1000).toFixed(1)} km apart, ${parts.join(', ')}`;
  },
};

/**
 * A part whose one Wikidata item holds another part of its own site (#1944).
 *
 * A list line's item is its part's (ADR-0200), and an item that has another
 * line of the same site as its part (`P527`), or that another line's item
 * names as its whole (`P361`), names something wider than this line: Köln's
 * Praetorium (`1631-076`) bound to Q23048, the whole Roman city, which holds
 * the Praetorium's neighbour `1631-077`. The other line is named by its item
 * or by any item carrying its number (`P757`), since Wikidata puts a number on
 * the item it thinks the line is. Measured on the development catalogue on
 * 2026-12-14: 25 parts, of which one, Köln, was wrong; the others are routes
 * holding their stages and ensembles holding their buildings, the Camino
 * Primitivo and Pushkin's palaces among them. So it is a watch: each row is a
 * curator's look, never a refusal (the maintainer's decision on #1944,
 * 2026-12-14). A curator who chose the part's item on its card has looked, as
 * has one who said the item only refers to the part or took it off.
 */
const itemHoldingAnotherPart: CatalogueAssertion = {
  id: 'item-holding-another-part',
  area: 'places',
  title: 'A part whose Wikidata item holds another part of its own site',
  kind: 'watch',
  meaning:
    'The item may name something wider than this part, such as a whole route, a town or an ensemble. '
    + 'Where it does, a curator names the part\'s own item on the part\'s card, and its picture, subtitle and article follow. '
    + 'Choosing the item already there settles the row too.',
  sql: `SELECT held.whole_id, w.name AS whole_name, held.part_id, p.name AS part_name, held.reference, held.item,
               label.label, held.holds
          FROM (SELECT rec.whole_id, rec.experience_id AS part_id, rec.external_id AS reference,
                       rec.wikidata_items[1] AS item,
                       ${partsAnItemHoldsSql('rec.wikidata_items[1]', 'rec.whole_id', 'rec.experience_id')} AS holds
                  FROM ${MEMBERSHIPS} rec
                  JOIN experiences part ON part.id = rec.experience_id AND part.merged_into_id IS NULL
                  JOIN experiences whole ON whole.id = rec.whole_id
                 WHERE ${partRecordSql('rec')} AND ${partRecordShownSql('rec', 'part')} AND ${placeOfferedSql('whole')}
                   AND cardinality(rec.wikidata_items) = 1 AND NOT ${partItemSettledSql('rec')}) held
          JOIN experiences w ON w.id = held.whole_id
          JOIN experiences p ON p.id = held.part_id
          LEFT JOIN workbench.wikidata_labels label ON label.id = held.item AND label.language = 'en'
         WHERE held.holds <> '[]'::jsonb
         ORDER BY w.name, held.reference`,
  describe: (row: AssertionRow) => {
    const label = text(row, 'label');
    const item = label ? `${text(row, 'item')} (${label})` : text(row, 'item');
    // Names come from outside; each is read as `text` reads a column.
    const holds = Array.isArray(row.holds)
      ? (row.holds as Array<{ ref?: unknown; name?: unknown }>).map(one => `${text({ one: one.name }, 'one')} (${text({ one: one.ref }, 'one')})`)
      : [];
    return `${text(row, 'whole_name')} (#${count(row, 'whole_id')}), ${text(row, 'reference')} `
      + `${text(row, 'part_name')} (#${count(row, 'part_id')}): ${item} holds ${holds.join(', ')}`;
  },
};

/**
 * A component candidate the catalogue refused on Jev's reading (#3139,
 * ADR-0271): Jev read it as another place, sure of it, standing 150 m or more
 * from the component, with nothing on its card for it. Each row is legitimate
 * by that rule, so it is a watch: the list is where the catalogue's refusals
 * are read back across every site, with the reading and the distance that
 * made each (the last reading of *other* before the refusal, which stays
 * the one it rested on after the component is renamed and the question
 * reworded), and a refusal a curator reads as wrong is taken back from the
 * History of the site's card. Measured on the development catalogue on
 * 2026-12-19, before the first pass refused any: four candidates, all four
 * another place by the hand review on #3139.
 */
const candidateRefusedOnReading: CatalogueAssertion = {
  id: 'component-candidate-refused-on-reading',
  area: 'places',
  title: "A component candidate the catalogue refused on Jev's reading",
  kind: 'watch',
  meaning:
    'Jev was sure the item is another place, standing apart from the component or stating no coordinate, so the catalogue refused it without a curator. '
    + 'One marked "held by its number" was the component\'s item by its World Heritage number, and was taken off it. '
    + 'Where it is the component after all, a curator takes the refusal back in the History of the site\'s card.',
  sql: `SELECT rec.whole_id, w.name AS whole_name, rec.external_id AS reference, part.name AS part_name,
               p.wikidata_item AS item, p.item_label AS label, p.distance_m AS metres,
               p.basis = 'own_number' AS by_number,
               (SELECT g.confidence FROM experience_component_item_suggestions g
                 WHERE g.record_id = p.record_id AND g.wikidata_item = p.wikidata_item
                   AND g.judgement = 'other' AND g.asked_at <= p.answered_at
                 ORDER BY g.asked_at DESC, g.id DESC LIMIT 1) AS confidence
          FROM experience_component_item_proposals p
          JOIN ${MEMBERSHIPS} rec ON rec.id = p.record_id AND ${componentRecordSql('rec')}
          JOIN experiences part ON part.id = rec.experience_id
          JOIN experiences w ON w.id = rec.whole_id
         WHERE p.answer = 'refused' AND p.answered_by_catalogue
         ORDER BY w.name, rec.external_id, p.wikidata_item`,
  describe: (row: AssertionRow) => {
    const confidence = row.confidence === null || row.confidence === undefined
      ? '' : `, Jev sure at ${Number(row.confidence).toFixed(2)}`;
    const metres = count(row, 'metres');
    const apart = metres < 0 ? 'states no coordinate' : `${metres} m away`;
    return `${text(row, 'whole_name')} (#${count(row, 'whole_id')}), ${text(row, 'reference')} ${text(row, 'part_name')}: `
      + `${text(row, 'label')} (${text(row, 'item')}), ${row.by_number === true ? 'held by its number, ' : ''}`
      + `${apart}${confidence}`;
  },
};

/**
 * How far the check walks a chain down, past any depth a writer makes: a chain
 * to this many places, and a loop of up to this many, whose closing step back
 * to its start is taken at the limit.
 */
const WALK_LIMIT = 32;

/**
 * A whole that is, through its parts, a part of itself, or a chain of wholes
 * and parts longer than the most places they nest (`part_chain_most_levels()`,
 * the one statement of the limit; #2118, #2126).
 *
 * A curator's word and a Wikidata statement's record refuse both before they
 * are written (`part_chain_refusal()`, read by `partRecordController.ts` and
 * `statementPartWriter.ts`), and curators' words take one key in turn, so two
 * of them cannot close a loop together.
 * A merge asks after its record moves and rolls them back where they take a
 * relation past the limit (`placeMerge.ts`). The World Heritage run does not
 * ask: it makes a site's component its part (`writeComponentLines`) whatever
 * the site is a part of, so a site a curator made a part of a place, whose
 * component the run then finds that place to be, closes a loop. The longest chain on the development catalogue on
 * 2026-11-13 held two places (Zacatecas in the Camino Real de Tierra
 * Adentro). A loop would make every walk up a whole's chain circle, and a
 * visit cascade up it. A curator takes the wrong part out on the card of a
 * place the row names.
 *
 * One row per place a loop starts at, its least id, with the places the
 * shortest such loop goes round (a second loop through the same least place
 * shows once the first is undone);
 * one row per topmost whole of a chain too deep, with its longest chain, how
 * many places that is, counted to `WALK_LIMIT`, and the limit.
 */
const partsInALoopOrTooDeep: CatalogueAssertion = {
  id: 'parts-in-a-loop-or-too-deep',
  area: 'places',
  title: 'A place that is a part of itself, or a chain of wholes nested too deep',
  kind: 'invariant',
  meaning:
    'A place cannot be a part of its own part, and wholes nest only so many places deep: each row says how many. '
    + 'A curator takes the wrong part out under Parts on the card of a place named.',
  sql: `WITH RECURSIVE chain AS (
          SELECT ARRAY[prt.whole_id, prt.part_id] AS path, prt.part_id AS last, false AS closes, false AS revisits
            FROM experience_parts prt
          UNION ALL
          SELECT c.path || prt.part_id, prt.part_id, prt.part_id = c.path[1], prt.part_id = ANY(c.path[2:])
            FROM chain c JOIN experience_parts prt ON prt.whole_id = c.last
           WHERE NOT c.closes AND NOT c.revisits
             AND (cardinality(c.path) < ${WALK_LIMIT} OR prt.part_id = c.path[1])
        ), loops AS (
          SELECT DISTINCT ON (c.path[1]) c.path[1] AS whole_id, true AS loop, cardinality(c.path) - 1 AS places, c.path
            FROM chain c
           WHERE c.closes AND c.path[1] = (SELECT min(member) FROM unnest(c.path) AS member)
           ORDER BY c.path[1], cardinality(c.path)
        ), deep AS (
          SELECT DISTINCT ON (c.path[1]) c.path[1] AS whole_id, false AS loop, cardinality(c.path) AS places, c.path
            FROM chain c
           WHERE NOT c.closes AND NOT c.revisits AND cardinality(c.path) > part_chain_most_levels()
             AND NOT EXISTS (SELECT 1 FROM experience_parts up WHERE up.part_id = c.path[1])
           ORDER BY c.path[1], cardinality(c.path) DESC
        )
        SELECT found.whole_id, found.loop, found.places, part_chain_most_levels() AS most_levels,
               ARRAY(SELECT e.name || ' (#' || e.id || ')' FROM unnest(found.path) WITH ORDINALITY AS u(id, n)
                       JOIN experiences e ON e.id = u.id ORDER BY u.n) AS chain
          FROM (SELECT * FROM loops UNION ALL SELECT * FROM deep) found
         ORDER BY found.loop DESC, found.whole_id`,
  describe: (row: AssertionRow) => {
    // Names come from outside; each is read as `text` reads a column.
    const chain = Array.isArray(row.chain) ? (row.chain as unknown[]).map(one => text({ one }, 'one')) : [];
    const places = count(row, 'places');
    let shape = `A loop of ${places} places`;
    if (!row.loop) {
      const deep = places >= WALK_LIMIT ? `${WALK_LIMIT} places deep or more` : `${places} places deep`;
      shape = `${deep}, of ${count(row, 'most_levels')} at most`;
    }
    return `${shape}: ${chain.join(' › ')}`;
  },
};

/**
 * A record whose shape is not the one its parts and records give it
 * (ADR-0218 decision 3).
 *
 * `place_ground()` settles the shape on every write of the place, and its
 * part and record triggers on every write of what the default reads
 * (`default_shape()`, `db/init/08-ground.sql`), so a row here is a writer that
 * went around them: a serial World Heritage site that is not `none`, a square
 * that is not an area, a whole of points whose parts lie over a kilometre apart
 * that is not `none` (ADR-0255: the shape follows what the place holds, never
 * what it held). A place left with no point to take back stands on its own line or
 * outline (`unlocated_shape()`), as the trigger settles it; one that holds
 * neither is `none` and is listed as well, and a curator gives it a point or a
 * part. Only a place some kind offers, or a part of one, is read: a place every
 * kind refused (Clinton Square, MG Road) is on no map, no run writes it again,
 * and it reshapes on its next write, as on admission.
 */
const wholeShapeDrift: CatalogueAssertion = {
  id: 'whole-shape-drift',
  area: 'places',
  title: 'A place whose shape is not the one its parts, kinds and outline give it',
  kind: 'invariant',
  meaning:
    'A serial World Heritage site is "none", a street a "line", and a square or a place with an outline over 1 ha '
    + 'an "area". '
    + 'A place with parts is a "line" on its own line, else an "area" while they lie within a walk, "none" past a kilometre. '
    + 'Any other row means a writer went around the database\'s rule, so tell the admin who runs it.',
  sql: `SELECT e.id, e.name, e.shape, expected.by_default AS expected
          FROM experiences e
         CROSS JOIN LATERAL (SELECT COALESCE(e.location, place_reference_point(e.id, e.claimed_location)) AS point) here
         CROSS JOIN LATERAL (
           SELECT default_shape(e.id, e.boundary, e.path, here.point, e.shape, e.shape_pinned_at IS NOT NULL, e.curated_fields) AS settled,
                  e.shape_pinned_at IS NULL AND here.point IS NULL AS unlocated) d
         CROSS JOIN LATERAL (
           SELECT CASE WHEN d.unlocated AND d.settled <> 'none' AND unlocated_shape(d.settled, e.boundary, e.path) <> 'none'
                       THEN unlocated_shape(d.settled, e.boundary, e.path) ELSE d.settled END AS by_default) expected
         WHERE e.merged_into_id IS NULL
           AND ${placeOrPartOfferedSql('e')}
           AND e.shape IS DISTINCT FROM expected.by_default
         ORDER BY e.id`,
  describe: (row: AssertionRow) =>
    `${text(row, 'name')} (#${count(row, 'id')}) is ${text(row, 'shape')}, `
    + `and its parts, kinds and outline make it ${text(row, 'expected')}`,
};

/**
 * The parts' rules: one line, one part; one item, one place, and no wider than
 * its part; no loop, four places at most; and a whole's shape as its parts
 * give it.
 */
export const partAssertions: CatalogueAssertion[] = [
  partsOfOneWholeAtOneSpot,
  itemOnFarParts,
  itemHoldingAnotherPart,
  candidateRefusedOnReading,
  partsInALoopOrTooDeep,
  wholeShapeDrift,
];
