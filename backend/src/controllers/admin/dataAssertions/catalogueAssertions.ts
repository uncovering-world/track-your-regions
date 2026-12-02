/**
 * What must be true of the catalogue's own rows, said as queries that return
 * nothing.
 *
 * Every other lane in this repository watches the code. `npm run check` reads
 * the source, Semgrep and Trivy read it again, the schema guards read two SQL
 * files as text, and the e2e smoke drives a browser over a fixture. None of
 * them can see a defect that writes *wrong rows* into a database that is
 * otherwise healthy — a sync run that ends in `success` because a withdrawal
 * plus an arrival is an ordinary outcome, whatever the two rows mean together.
 *
 * That is not hypothetical. From 2026-08-10 the catalogue held a withdrawn
 * point for Bilbao Fine Arts Museum whose replacement stood 1.2 cm away: the
 * same museum door, written to more decimal places. Nothing reported it. It
 * surfaced nine days later because a human read a card that happened to print
 * the distance — and by then a curator had answered `location_marked_former`
 * on a working museum.
 *
 * Three neighbouring lanes were considered and are separate on purpose (#547):
 * #522 is the executable SQL lane that catches a predicate meaning the wrong
 * thing *before* it ships, #497 is the per-run anomaly report that catches a
 * defect *as it happens*, and this one is the cheapest of the three and the
 * only one that watches the **resting state** — what the database holds right
 * now, whoever put it there and whenever.
 *
 * **A rule is absolute; the catalogue it is asked about is not.** This list
 * will grow — points without coordinates, objects no region holds, geometry
 * that covers nothing, whatever a new kind of data brings with it — and much
 * of what it will find is already there. Measured on the dev catalogue the day
 * this landed: 28 objects a reader is offered sit in no region at all, and 173
 * points the source still offers carry no region row. A lane that demanded
 * zero everywhere would be red from its first run and would stay red, which is
 * how a check becomes wallpaper.
 *
 * So the rule stays absolute and the *debt* is what gets recorded
 * (ADR-0032): `data_assertion_acceptances` holds the count each assertion
 * returned when a person last looked and accepted it, and the panel asks
 * whether the number has **grown**. A new assertion arrives with no accepted
 * count, so its first appearance shows everything it found — which is the
 * honest thing for a rule nobody has answered for yet, and the moment to
 * decide between fixing it and carrying it knowingly.
 *
 * **Why this sits in the controller layer.** Most of the assertions have to ask
 * the product's own question — is this a row a reader may be shown, is this a
 * point placement should have placed, is this a proposal the queue is holding —
 * and the only correct way to ask it is to compose the fragments those reads
 * compose (`db/readerPredicates.ts`, `waitingCounts.ts`). The second is a
 * controller module, which the service layer may not import, so these live in
 * the controller layer where they can read both real predicates rather than
 * copies — and a copy is exactly what would rot. An assertion that
 * asks a *slightly* different question than the read it guards is worse than no
 * assertion: it reports clear while the screens disagree.
 */

import {
  placeOrPartOfferedSql,
  hideLostSql,
  offeredLocationSql,
  publishedContentSql,
} from '../../../db/readerPredicates.js';
import { MEMBERSHIPS, placeHoldsKindSql, placeOfferedSql } from '../../../db/membership.js';
import {
  answeringPlaceSql, pointOfComponentSql, pointsShownSql,
} from '../../../db/placePoints.js';
import { heldWaitingSql } from '../../experience/waitingCounts.js';
import { heldFieldRefusedSql, heldPartRefusedSql, partGoneSql } from '../../experience/heldDecisions.js';
import { changeFieldEntriesSql } from '../../../db/changeFields.js';
import { LOCATION_UNCHANGED_METERS } from '@tyr/shared/moves';

import { PICTURE_HOSTS, PICTURE_EXTENSIONS } from '@tyr/shared/pictures';

import { count, text } from './assertion.js';
import type { AnyAssertion, AssertionRow, CatalogueAssertion } from './assertion.js';
import { coverageAssertions } from './coverageAssertions.js';
import { divisionTreeAssertions } from './divisionTreeAssertions.js';
import { objectAssertions } from './objectAssertions.js';
import { identifierAssertions } from './identifierAssertions.js';
import { partAssertions } from './partAssertions.js';
import { partLineAssertions } from './partLineAssertions.js';
import { coordinateAssertions, itemCoordinateAssertions } from './coordinateAssertions.js';
import { roughPointAssertions } from './roughPointAssertions.js';
import { workAssertions } from './workAssertions.js';
import { regionGeometryAssertions } from './regionGeometryAssertions.js';
import { borderPlacementAssertions } from './borderPlacementAssertions.js';
import { unplacedAssertions } from './unplacedAssertions.js';
import { outlineAssertions } from './outlineAssertions.js';
import { closureAssertions } from './closureAssertions.js';

export type { AnyAssertion, AssertionRow, CatalogueAssertion } from './assertion.js';

/**
 * Metres to millimetres, because the case this file exists for is 12 mm and
 * "0.0 m" would read as nothing at all.
 */
const metres = (row: AssertionRow, key: string): string => Number(row[key] ?? 0).toFixed(3);
/** A `timestamptz` arrives as a `Date`; the day is the part an operator needs. */
const day = (row: AssertionRow, key: string): string => {
  const value = row[key];
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value ?? 'an unknown day');
};

/**
 * Two stored rows of one object that the source is talking about as one place.
 *
 * The pair rule of ADR-0027 — the reference decides which row is a candidate,
 * the geometry decides whether the source means the same place — applied
 * between two rows *already in the table* rather than between a stored row and
 * an incoming one. `samePointSql` cannot be reused for it: it compares against
 * the incoming list, which is not what either of the first two assertions is
 * about. The tolerance is imported rather than spelled, so a change to it
 * cannot leave the assertion guarding the old number.
 *
 * A null reference never matches. Without one there is nothing to make a
 * candidate of, and a distance-only pairing would be catastrophic here for the
 * same reason it is in the writer: 4172 pairs of points of one experience lie
 * within a kilometre of each other, many at exactly nought metres, because
 * what separates two rock shelters in one cliff is the component number.
 */
function samePlaceSql(left: string, right: string): string {
  return `${left}.external_ref IS NOT NULL
      AND ${right}.external_ref IS NOT DISTINCT FROM ${left}.external_ref
      AND ST_DWithin(${left}.location::geography, ${right}.location::geography,
                     ${LOCATION_UNCHANGED_METERS})`;
}

/**
 * A place marked as withdrawn while its replacement stands beside it.
 *
 * #543's shape exactly, and the query is the detection half of
 * `db/migrations/026-collapse-false-withdrawals.sql` — promoting it from a
 * one-shot repair into a standing assertion is most of what #547 is worth.
 *
 * Wider than the repair, deliberately. The migration takes only pairs it can
 * collapse safely, so it wants a survivor holding an ordinal and a ghost
 * carrying neither a visit nor a region assignment. An assertion is not
 * repairing anything: a pair a migration must leave standing because a
 * traveller's visit hangs off it is still a pair the catalogue should not
 * hold, and it is the one a person most needs to be told about, since only a
 * curator can decide which place that person went to.
 *
 * The **survivor** is offered in the sense every reader-facing read means it,
 * which is `offeredLocationSql` and not the flag alone. `location_marked_lost`
 * is a real verdict a curator can record on a place, and a survivor carrying
 * it is on no map: calling it "the one offered under reference" would be a
 * sentence that is simply untrue, and the pair would report for ever with
 * nobody able to act on it.
 *
 * The **ghost** keeps its own predicate, and that asymmetry is the finding
 * rather than an oversight. A ghost is by definition not offered — that is
 * what marks it — and a curator's verdict on it is what this assertion is
 * reporting *about*: #543 is a curator answering `location_marked_former` on a
 * museum that never moved. A pair does not stop being a false withdrawal
 * because somebody answered the false question.
 *
 * What the ghost must be is **published** (`publishedContentSql`): the defect
 * is a pin readers had and lost. A point still `pending` was never on a
 * reader's map and the queue asks nothing about it once withdrawn — the
 * renumbered arrival ADR-0090 folds into the row it repeats is withdrawn on
 * purpose, beside that row, at that reference.
 */
const withdrawnBesideItsReplacement: CatalogueAssertion = {
  id: 'withdrawn-beside-its-replacement',
  area: 'places',
  title: 'A place marked as withdrawn while its replacement stands within ten metres of it',
  kind: 'invariant',
  meaning:
    'The source rewrote a coordinate rather than moving a place, and the run read it as a departure. '
    + 'Only a point readers had is counted: the pin left every reader-facing read and a curator is being asked a question with no true answer. '
    + 'Repair with db/migrations/026-collapse-false-withdrawals.sql, which collapses the pairs it can '
    + 'and names the ones a curator has to settle.',
  sql: `SELECT ghost.id AS ghost_id,
               survivor.id AS survivor_id,
               ghost.missing_since AS marked_at,
               ghost.external_ref AS external_ref,
               e.name AS experience_name,
               ST_Distance(ghost.location::geography, survivor.location::geography) AS metres
          FROM experience_locations ghost
          JOIN experience_locations survivor
            ON ${answeringPlaceSql('survivor')} = ${answeringPlaceSql('ghost')}
           AND survivor.id <> ghost.id
           AND ${offeredLocationSql('survivor')}
           AND ${samePlaceSql('ghost', 'survivor')}
          JOIN experiences e ON e.id = ${answeringPlaceSql('ghost')}
         WHERE ghost.missing_since IS NOT NULL
           AND ${publishedContentSql('ghost')}
         ORDER BY e.name, ghost.id`,
  describe: row =>
    `${text(row, 'experience_name')}: a place marked as withdrawn on ${day(row, 'marked_at')} `
    + `stands ${metres(row, 'metres')} m from the one offered under reference `
    + `${text(row, 'external_ref')} (locations ${count(row, 'ghost_id')} and ${count(row, 'survivor_id')})`,
};

/**
 * Two places of one object, on offer, at one reference, within ten metres.
 *
 * The floor under the writer. ADR-0027 stopped it creating this shape and
 * migration 026 removed the ones it had already made, so a row matching here
 * means either the writer regressed or something wrote points around it.
 *
 * It is also where the *held* shape lands. Under a gated source a false
 * withdrawal is not a marked row at all: the arrival waits beside the visible
 * point, both offered, and only the arrival's `curation_state` tells them
 * apart. The sentence says which one is unread, because the two shapes are
 * repaired in opposite directions.
 *
 * "On offer" is `offeredLocationSql` on both rows rather than the flag alone,
 * for the reason the assertion above states about its survivor: a curator who
 * settles a duplicate by recording one of the two as gone has taken it off
 * every map, and a rule that went on reporting "a reader is shown the same
 * door as two destinations" would be describing a screen nobody sees.
 */
const twoOfferedPlacesAtOneReference: CatalogueAssertion = {
  id: 'two-offered-places-at-one-reference',
  area: 'places',
  title: 'Two places of one object on offer under one reference, within ten metres of each other',
  kind: 'invariant',
  meaning:
    'One place is stored twice. A reader is shown the same door as two destinations, and every count '
    + 'of the object disagrees with every other by one. Where one of the two is unread, this is a '
    + 'false withdrawal held by the gate rather than marked.',
  sql: `SELECT first.id AS first_id,
               second.id AS second_id,
               first.external_ref AS external_ref,
               first.curation_state AS first_state,
               second.curation_state AS second_state,
               e.name AS experience_name,
               ST_Distance(first.location::geography, second.location::geography) AS metres
          FROM experience_locations first
          JOIN experience_locations second
            ON ${answeringPlaceSql('second')} = ${answeringPlaceSql('first')}
           AND second.id > first.id
           AND ${offeredLocationSql('second')}
           AND ${samePlaceSql('first', 'second')}
          JOIN experiences e ON e.id = ${answeringPlaceSql('first')}
         WHERE ${offeredLocationSql('first')}
         ORDER BY e.name, first.id`,
  describe: row => {
    const unread = [
      text(row, 'first_state') === 'pending' ? count(row, 'first_id') : null,
      text(row, 'second_state') === 'pending' ? count(row, 'second_id') : null,
    ].filter(id => id !== null);
    const note = unread.length > 0 ? `, unread: ${unread.join(' and ')}` : '';
    return `${text(row, 'experience_name')}: two places on offer under reference `
      + `${text(row, 'external_ref')} stand ${metres(row, 'metres')} m apart `
      + `(locations ${count(row, 'first_id')} and ${count(row, 'second_id')}${note})`;
  },
};

/**
 * An object a reader can reach, with no place a reader can see.
 *
 * A list entry with no pin, in a product where the list and the map are two
 * views of one set — the failure ADR-0025 decision 5 exists to prevent, and
 * for a one-place object it is the whole object: named in every list, absent
 * from the map, and opening it shows nowhere to go.
 *
 * Two routes reach it and both are live. Under a gate, an object's only place
 * can be written unread while the object itself is published. Without one, a
 * withdrawal applied with no arrival to hold it leaves the same emptiness. A
 * third is a curator's manual region claim outliving every visible point of
 * the object it holds: the residue a manual row's always being `offered`
 * leaves (#521, ADR-0197).
 *
 * `lost` objects are excluded rather than counted: a place that no longer
 * stands is deliberately off every list and map while staying in a visit
 * history, so it has no pin to be missing. The rest of "a reader can reach"
 * is the composite itself, never a subset of it — this family of predicates
 * was written as a subset of itself six times on one branch.
 */
const listedWithNowhereToGo: CatalogueAssertion = {
  id: 'listed-with-nowhere-to-go',
  area: 'places',
  title: 'An object offered to readers with no place a reader can see',
  kind: 'invariant',
  meaning:
    'The object is in lists, counts and search, and the map has nothing to draw for it. Either its '
    + 'places are unread and want publishing, or the source withdrew them and a curator has to say '
    + 'whether the object is still somewhere a traveller can go.',
  sql: `SELECT e.id AS experience_id,
               e.name AS experience_name,
               e.external_id AS external_id,
               (SELECT count(*) FROM ${pointsShownSql('e.id', 'el')}) AS places_held
          FROM experiences e
         WHERE ${hideLostSql()}
           AND ${placeOfferedSql()}
           AND NOT EXISTS (SELECT 1 FROM ${pointsShownSql('e.id', 'el')}
                            WHERE ${offeredLocationSql()}
                              AND ${publishedContentSql('el')})
         ORDER BY e.name`,
  describe: row => {
    const held = count(row, 'places_held');
    const stock = held === 0 ? 'holds no place at all' : `holds ${held} none of which a reader may see`;
    return `${text(row, 'experience_name')} (${text(row, 'external_id')}): offered to readers and `
      + `${stock} (experience ${count(row, 'experience_id')})`;
  },
};

/**
 * Visits recorded against a place no reader-facing read offers.
 *
 * A count to watch rather than a zero to hold, and ADR-0022 is why: a
 * traveller who stood somewhere stood there, and the record of it cannot
 * depend on a source still listing the place or on the place still standing.
 * So these rows are legitimate and expected — what carries meaning is the
 * number *moving*, since every one of them is a person's record that has
 * stopped being displayed to them.
 *
 * Grouped by place, never by person. The report is a maintainer's, and who
 * went where is not a maintainer's business — the count is the whole of what
 * this assertion has to say, and printing a user beside it would put personal
 * whereabouts in a terminal and a paste buffer for nothing.
 */
const visitsOnPlacesNoReaderIsShown: CatalogueAssertion = {
  id: 'visits-on-places-no-reader-is-shown',
  area: 'places',
  title: 'Visits recorded against a place no reader-facing read offers',
  kind: 'watch',
  meaning:
    'Expected, and accepted by ADR-0022: a visit outlives the source listing the place. Watch the '
    + 'number rather than the rows — a jump means a run took a batch of places off the map, and each '
    + 'one is a record somebody can no longer see.',
  // A visit is a row on the place ticked (#2120). No reader is shown the
  // place: it is not one a reader may claim (a part through its site,
  // ADR-0100), or no point it shows, its own or its parts', is offered. A
  // visit on a place a merge folded is never read and is not counted.
  sql: `SELECT v.experience_id,
               e.name AS experience_name,
               count(*) AS ticks
          FROM user_visited_experiences v
          JOIN experiences e ON e.id = v.experience_id AND e.merged_into_id IS NULL
         WHERE NOT (${placeOrPartOfferedSql('e')}
                    AND EXISTS (SELECT 1 FROM ${pointsShownSql('e.id', 'sp')}
                                 WHERE ${offeredLocationSql('sp')} AND ${publishedContentSql('sp')}))
         GROUP BY v.experience_id, e.name
         ORDER BY count(*) DESC, e.name`,
  describe: row => {
    const ticks = count(row, 'ticks');
    return `${text(row, 'experience_name')}: ${ticks} ${ticks === 1 ? 'visit' : 'visits'} on a place `
      + `no reader is shown (experience ${count(row, 'experience_id')})`;
  },
};

/**
 * A picture on screen with nobody credited.
 *
 * The one term the licences ask for. Most Commons files are CC BY or CC BY-SA,
 * which of a page that merely shows a photograph ask that its author be named
 * wherever it appears — and every picture the product draws is a Commons file
 * (ADR-0043), so that is the only term in play. `imageCredit.ts` captures the
 * credit at sync time into `metadata.imageCredit` on every table that holds a
 * picture — objects, works and, since #1270, a component's own — and
 * `ImageCreditLine` renders it — so a row holding a picture the product draws
 * and no credit is a picture displayed with nobody named. A picture on a host
 * the drawing side refuses is not drawn, so it is not this check's: it is
 * `picture-the-product-may-not-show`'s, and its remedy is the repair button.
 *
 * Measured the day this landed (2026-08-24): 1590 of 1604 objects and 1321 of
 * 1321 works — the largest debt this lane carried. 1414 of those objects had a
 * `held` change naming `imageCredit` waiting in the queue: the portal's own
 * photographer, fetched from its export for a photograph the product does not
 * draw (ADR-0043). Under ADR-0043 the World Heritage rows carry a Commons
 * file *with* its credit, written by the repair rather than proposed, so on
 * the dev database this check reports the 330 Commons pictures that really
 * lack one (2026-09-02). What the
 * `credit_waiting` flag still tells apart is the same two afternoons — a credit
 * a run fetched and the gate is holding, against one nobody has fetched — and
 * the line says which of the two a row is.
 *
 * **On the works, nothing had fetched one when this landed** — 1321 of 1321,
 * with one shape excepted since ADR-0037. `treasureWriter` writes a work's
 * credit straight into its row, and a museum run is what writes these, so the
 * runs since have brought that to 77 (2026-09-02); but a *held* picture holds
 * its credit with it,
 * and the credit the run fetched for that picture rides in the museum's contents
 * record as a `metadata.imageCredit` entry beside the held `image_url`. So the
 * work arm below asks the museum's pointer for exactly that entry, and a work
 * reads "waiting" only where its picture is itself waiting on a curator.
 *
 * That distinction is the whole value of saying it per row: "publish what is
 * waiting" and "go and fetch it" are different afternoons, and a report that
 * called all 2911 one thing would send a person to the wrong one.
 *
 * No lifecycle gate on either side. A credit is owed wherever the picture is
 * shown, and the curation screens show pending rows to curators: working on the
 * catalogue rather than publishing it does not change whose photograph it is.
 * A curator's own chosen picture is included for the same reason — the run
 * leaves a claimed image alone, so nothing else will ever name its author.
 *
 * `metadata->>'imageCredit' IS NULL` covers both shapes of "nothing is claimed
 * about this picture": the key absent, and the key present holding JSON null,
 * which is what a run writes for a claimed image it may not describe.
 */
const pictureWithNobodyCredited: CatalogueAssertion = {
  id: 'picture-with-nobody-credited',
  area: 'pictures',
  title: 'A picture shown with nobody credited',
  kind: 'invariant',
  meaning:
    'The page shows a photograph and names no author, which is the one thing CC BY and CC BY-SA '
    + 'ask of a page that shows a picture. '
    + 'Where the line says the author is waiting, a run has already fetched it and the gate is '
    + 'holding it — publishing that change names them. Where it does not, a sync run has to fetch '
    + 'one, and a picture a curator chose by hand needs one entered.',
  // "Waiting" is the queue's own question, composed rather than re-spelled.
  // `experience_sync_changes` is provenance and nothing deletes it (#480), while
  // the pointer is cleared the moment a run proposes nothing — a Commons fetch
  // that 429s for one file does exactly that. A flag keyed on the changeset
  // alone would therefore say "waiting on a curator" for ever over an empty
  // queue, and send a person to publish something nobody is holding.
  //
  // The narrow half beside it asks whether what is waiting is *this*, and has to
  // ask it of both record shapes because both are live. Since ADR-0039 the held
  // field is `metadata.imageCredit` and its value is the credit; a card filed
  // before it holds `metadata` as a whole, where the question is whether the
  // payload carries an `imageCredit` the stored row does not have. The second is
  // the compatibility half, not the first. Both key on the same pointer.
  //
  // A work is asked too, since ADR-0037, and its question is shaped by where a
  // held credit lives: the treasures upsert holds a work's credit only with its
  // picture, and the credit the run fetched for the held picture rides in the
  // museum's contents record as a `metadata.imageCredit` entry beside the
  // `image_url` one (`treasureWriter.ts`, `creditChange`). So the work arm walks
  // the museum's pointer to that record and looks for a held credit naming this
  // work — through this venue's link, since the pointer is the museum's. A
  // credit fetched for a picture the row already shows is written, not held, so
  // a work with a picture and no credit is "go and fetch one" unless its picture
  // is itself waiting on a curator.
  //
  // Waiting, and not merely proposed: a credit a curator refused (#722) is
  // settled, no card offers it any more, and reporting the row as waiting would
  // point at a screen that has nothing to say about it.
  //
  // **Refused, not merely answered** — the one place this asks a narrower
  // question than the queue does, and the reason is `creditPin`'s: on a card
  // filed before ADR-0039, publishing the object's source-data row while its
  // picture is still open and different deliberately withholds the run's credit,
  // and publishing the picture afterwards finishes what that call had to leave.
  // Since ADR-0039 the credit is its own row and `partnerOf` couples it to the
  // picture, so the two move together and this cannot arise on a newer card. So a *published* credit can
  // still be one click from being written, and reading it as settled would drop
  // "waiting on a curator" from a row that is — sending an admin to find a
  // photographer the queue could have named. A refusal is the only answer after
  // which nothing will come. Keyed on the field on one side and on the part on
  // the other, from the same module the queue and the count compose.
  sql: `SELECT 'object' AS holder, e.id AS row_id, e.name AS row_name,
               split_part(split_part(e.image_url, '//', 2), '/', 1) AS host,
               -- Through the membership, whose pointer names the run (#822).
               EXISTS (SELECT 1 FROM ${MEMBERSHIPS} m
                        WHERE m.experience_id = e.id
                          AND ${heldWaitingSql('e', 'm')}
                          AND EXISTS (SELECT 1 FROM experience_sync_changes ch
                            CROSS JOIN LATERAL ${changeFieldEntriesSql('ch')} AS cfe
                             WHERE ch.experience_id = e.id
                               AND ch.sync_log_id = m.pending_change_sync_log_id
                               AND cfe.held
                               AND NOT ${heldFieldRefusedSql('e.id', 'ch.sync_log_id', 'cfe')}
                               -- The credit's own entry, whose new value is the
                               -- credit, and only where it carries one: a run that
                               -- removes a credit files the same name with no new
                               -- value, and naming that waiting would append "its
                               -- author fetched and waiting on a curator" to a row
                               -- where no author is on offer at all.
                               AND cfe.field = 'metadata.imageCredit'
                               AND jsonb_typeof(cfe.new) = 'object'
                               )) AS credit_waiting
          FROM experiences e
         WHERE e.image_url IS NOT NULL AND e.image_url <> ''
           -- A picture on a host the drawing side refuses is not shown, so
           -- nobody is uncredited for it: that row is the other assertion's,
           -- and its remedy is the repair button rather than a run. Without
           -- this, every row still carrying the portal's photograph read as a
           -- photograph on show needing a photographer (ADR-0043).
           AND ${drawableHostSql('e.image_url')}
           AND e.metadata->>'imageCredit' IS NULL
           -- A serial site's part with no kind of its own is reported through
           -- its point below, whose credit waits on its site's card (ADR-0156).
           AND (${placeHoldsKindSql('e.id')}
                OR NOT EXISTS (SELECT 1 FROM experience_parts own_part
                                WHERE own_part.part_id = e.id AND own_part.reason = 'component'))
         UNION ALL
        SELECT 'work', t.id, t.name,
               split_part(split_part(t.image_url, '//', 2), '/', 1),
               EXISTS (SELECT 1
                         FROM experience_treasures et
                         JOIN experiences e ON e.id = et.experience_id
                         JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
                         JOIN experience_sync_changes ch ON ch.experience_id = e.id
                                                        AND ch.sync_log_id = m.pending_change_sync_log_id
                         CROSS JOIN LATERAL jsonb_array_elements(
                           COALESCE(ch.contents -> 'treasures' -> 'changed', '[]'::jsonb)) AS c
                         CROSS JOIN LATERAL jsonb_array_elements(c -> 'fields') AS f
                        WHERE et.treasure_id = t.id
                          -- The queue's own question, composed as the object arm
                          -- composes it: a refused or missing museum keeps its
                          -- pointer while the held card hides it, and keyed on the
                          -- pointer alone this would say "waiting" about a change
                          -- no screen offers to publish.
                          AND ${heldWaitingSql('e', 'm')}
                          AND c -> 'item' ->> 'ref' = t.external_id
                          AND f ->> 'field' = 'metadata.imageCredit'
                          AND (f->>'held')::boolean
                          AND NOT ${heldPartRefusedSql('e.id', "'treasures'", 'ch.sync_log_id')}
                          AND jsonb_typeof(f -> 'new') = 'object') AS credit_waiting
          FROM treasures t
         WHERE t.image_url IS NOT NULL AND t.image_url <> ''
           AND ${drawableHostSql('t.image_url')}
           AND t.metadata->>'imageCredit' IS NULL
         UNION ALL
        -- A component's own picture (#1270), on its part's row (ADR-0156),
        -- whose held credit rides in its site's contents record the way a
        -- work's does in its museum's. A point of any other place holds none
        -- (#2117).
        SELECT 'point', el.id, COALESCE(el.name, el.external_ref),
               split_part(split_part(shown.image_url, '//', 2), '/', 1),
               EXISTS (SELECT 1
                         FROM experiences e
                         JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
                         JOIN experience_sync_changes ch ON ch.experience_id = e.id
                                                        AND ch.sync_log_id = m.pending_change_sync_log_id
                         CROSS JOIN LATERAL jsonb_array_elements(
                           COALESCE(ch.contents -> 'locations' -> 'changed', '[]'::jsonb)) AS c
                         CROSS JOIN LATERAL jsonb_array_elements(c -> 'fields') AS f
                        WHERE e.id = ${answeringPlaceSql()}
                          AND ${heldWaitingSql('e', 'm')}
                          AND c -> 'item' ->> 'ref' = el.external_ref
                          AND f ->> 'field' = 'metadata.imageCredit'
                          AND (f->>'held')::boolean
                          AND NOT ${heldPartRefusedSql('e.id', "'locations'", 'ch.sync_log_id')}
                          AND jsonb_typeof(f -> 'new') = 'object') AS credit_waiting
          FROM experience_locations el
          JOIN experiences shown ON shown.id = el.experience_id
         WHERE shown.image_url IS NOT NULL AND shown.image_url <> '' AND el.merged_into_id IS NULL
           AND ${pointOfComponentSql('el')} AND NOT ${placeHoldsKindSql('el.experience_id')}
           AND ${drawableHostSql('shown.image_url')}
           AND shown.metadata->>'imageCredit' IS NULL
         ORDER BY 1, 3`,
  describe: row => {
    const waiting = row.credit_waiting === true
      ? ', its author fetched and waiting on a curator'
      : '';
    return `${text(row, 'row_name')}: a picture from ${text(row, 'host') || 'an unnamed host'} `
      + `with nobody credited${waiting} (${text(row, 'holder')} ${count(row, 'row_id')})`;
  },
};

/**
 * A held proposal about a part that names nothing a curator could answer for.
 *
 * A held field of a part is answered by what it is about (#2650, ADR-0225):
 * a serial site's point by its record in the site, a museum's work by the
 * work, any other place's point by the point. An entry that resolves to none
 * of them (a point withdrawn since, or one its siblings under the same
 * reference leave unidentified, a work the catalogue no longer holds) is not asked, since an
 * answer could be about nothing, and the queue counts it settled. This check
 * keeps that from being silent: each row is a proposal a run held that no card
 * shows, with the part's reference and name as the run sent them, so a person
 * can tell a part the list renumbered from a writer that filed the wrong kind.
 */
const heldPartWithNothingToAnswer: CatalogueAssertion = {
  id: 'held-part-with-nothing-to-answer',
  area: 'objects',
  title: 'A held proposal about a part that names no record, work or point',
  kind: 'invariant',
  meaning:
    'A run held a change to one of a place\'s parts. The part names no record of the site, no work '
    + 'the catalogue holds and no point a card can tell apart. So no card asks about it.',
  sql: `SELECT e.id AS experience_id, e.name AS experience_name, k.key AS contents_key,
               c -> 'item' ->> 'ref' AS item_ref, c -> 'item' ->> 'name' AS item_name,
               string_agg(DISTINCT f ->> 'field', ', ') AS fields, ch.sync_log_id
          FROM experiences e
          JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
          JOIN experience_sync_changes ch ON ch.experience_id = e.id
                                         AND ch.sync_log_id = m.pending_change_sync_log_id
          CROSS JOIN LATERAL jsonb_each(COALESCE(ch.contents, '{}'::jsonb)) AS k
          CROSS JOIN LATERAL jsonb_array_elements(
            CASE WHEN jsonb_typeof(k.value -> 'changed') = 'array' THEN k.value -> 'changed' ELSE '[]'::jsonb END) AS c
          CROSS JOIN LATERAL jsonb_array_elements(COALESCE(c -> 'fields', '[]'::jsonb)) AS f
         WHERE ${heldWaitingSql('e', 'm')}
           AND k.key IN ('locations', 'treasures')
           AND (f ->> 'held')::boolean
           AND ${partGoneSql('e.id', 'k.key', 'c')}
         GROUP BY e.id, e.name, k.key, c -> 'item' ->> 'ref', c -> 'item' ->> 'name', ch.sync_log_id
         ORDER BY e.name, item_ref`,
  describe: row => `${text(row, 'experience_name')}: run ${count(row, 'sync_log_id')} holds `
    + `${text(row, 'fields')} of ${text(row, 'contents_key') === 'treasures' ? 'work' : 'point'} `
    + `${text(row, 'item_ref')} (${text(row, 'item_name')}), which names no record, work or point `
    + `(experience ${count(row, 'experience_id')})`,
};

/**
 * Is this stored picture one the product draws?
 *
 * `isDisplayablePictureUrl`, spelled in SQL from the same two lists
 * (ADR-0043): a Commons host or a subdomain of one — under `/wikipedia/commons/`
 * on the upload host — naming a picture file and not the `/wiki/File:` page
 * about one, or an `/images/` path on our own origin, the one local shape the
 * drawing side maps. All four arms, not the host alone, so that the two picture
 * assertions partition the rows: a Commons PDF is not a picture nobody is
 * credited for, it is a picture the product may not show. `split_part` twice
 * reads the authority out of a url without a parser, which is enough for a
 * stored value the writers have already judged.
 */
function drawableHostSql(column: string): string {
  const hosts = PICTURE_HOSTS.map((host) => `'${host}'`).join(', ');
  // A subdomain of a listed host counts, as it does for `isPictureHost`.
  const subdomains = PICTURE_HOSTS.map((host) => `'%.${host}'`).join(', ');
  // The host as the parser reads it — lowercased, without a port — and the
  // path behind any-case scheme letters, so the SQL agrees with `new URL()`.
  const host = `lower(split_part(split_part(split_part(${column}, '//', 2), '/', 1), ':', 1))`;
  const path = `substring(${column} FROM '^[A-Za-z]+://[^/]+(/[^?#]*)')`;
  const extensions = PICTURE_EXTENSIONS.map((ext) => ext.slice(1)).join('|');
  return `(${column} LIKE '/images/%'
           OR ((${host} = ANY (ARRAY[${hosts}]) OR ${host} LIKE ANY (ARRAY[${subdomains}]))
               AND (${host} NOT LIKE '%upload.wikimedia.org' OR ${path} LIKE '%/wikipedia/commons/%')
               AND ${path} !~* '^/wiki/File:'
               AND ${path} ~* '\\.(${extensions})$'))`;
}

/**
 * A stored picture the product may not draw.
 *
 * ADR-0043's own invariant over live rows: every `image_url` names a Commons
 * file or a file we host, because the World Heritage Centre's terms do not
 * let this product show its photographs and every writer refuses any other
 * host now. What this catches is the past — 1260 rows carried
 * `whc.unesco.org/document/<id>` on the day the rule landed, and a database
 * restored from before it carries them still. Such a row shows no picture at
 * all (the drawing side refuses the host), so nothing is being shown wrongly;
 * what is wrong is a card with an empty frame and a stored value nothing will
 * ever draw. The remedy is one button, *Fix pictures* on the source's card in
 * the sync panel, which is why the sentence names it rather than a run.
 *
 * Every table that holds one, because each is shown: a work's photograph is
 * drawn on the same terms as the object's, and a component's own (#1270) is
 * its part's row's, read with the objects' (ADR-0156 decision 3).
 */
const pictureTheProductMayNotShow: CatalogueAssertion = {
  id: 'picture-the-product-may-not-show',
  area: 'pictures',
  title: 'A stored picture on a host whose terms do not let us show it',
  kind: 'invariant',
  meaning:
    'The row names a photograph on a host the product may not draw from — the World Heritage '
    + 'portal\'s own, on every row imported before ADR-0043 — so the card shows an empty frame '
    + 'and the stored value is one nothing will ever draw. Press Fix pictures on the source\'s '
    + 'card in the sync panel: it replaces each one from Commons where Wikidata states a '
    + 'picture, and takes the rest off. A picture a curator chose by hand from elsewhere is '
    + 'refused on the way in now; one stored before that needs a curator to replace it.',
  sql: `SELECT 'object' AS holder, e.id AS row_id, e.name AS row_name,
               split_part(split_part(e.image_url, '//', 2), '/', 1) AS host
          FROM experiences e
         WHERE e.image_url IS NOT NULL AND e.image_url <> ''
           AND NOT ${drawableHostSql('e.image_url')}
         UNION ALL
        SELECT 'work', t.id, t.name,
               split_part(split_part(t.image_url, '//', 2), '/', 1)
          FROM treasures t
         WHERE t.image_url IS NOT NULL AND t.image_url <> ''
           AND NOT ${drawableHostSql('t.image_url')}

         ORDER BY 1, 3`,
  describe: row =>
    `${text(row, 'row_name')}: a picture stored from ${text(row, 'host') || 'an unnamed host'}, `
    + `which the product may not show (${text(row, 'holder')} ${count(row, 'row_id')})`,
};

/**
 * The list, in the order a person reads it: the two that say a place is stored
 * twice, the one that says an object has nowhere to go, the count that is not
 * a violation, the two about where things are, the rules about regions and
 * about the boundaries under them, the rules about an object as a row, and the
 * pair about pictures — a stored one the product may not draw, then a drawn
 * one nobody is credited for.
 *
 * Adding to it is the whole extension mechanism — an object with an id, an
 * area, a sentence, a query and a way to say one of its rows out loud. Nothing
 * else needs touching, and a new assertion's first run reports what it finds
 * rather than pretending the catalogue was always clean. A rule joins the file
 * of its area where one exists, and the registry spreads that file's list.
 */
export const catalogueAssertions: CatalogueAssertion[] = [
  withdrawnBesideItsReplacement,
  twoOfferedPlacesAtOneReference,
  ...partAssertions,
  ...partLineAssertions,
  ...coordinateAssertions,
  listedWithNowhereToGo,
  visitsOnPlacesNoReaderIsShown,
  ...unplacedAssertions,
  ...outlineAssertions,
  ...regionGeometryAssertions,
  ...borderPlacementAssertions,
  ...divisionTreeAssertions,
  ...objectAssertions,
  ...identifierAssertions,
  ...roughPointAssertions,
  ...workAssertions,
  ...closureAssertions,
  pictureTheProductMayNotShow,
  pictureWithNobodyCredited,
  heldPartWithNothingToAnswer,
];

/**
 * Every check the panel reports: the statements above, then the checks a
 * decision in code answers, which come last because they ask what the catalogue
 * lacks rather than what its rows mean.
 */
export const everyAssertion: AnyAssertion[] = [
  ...catalogueAssertions,
  ...coverageAssertions,
  ...itemCoordinateAssertions,
];
