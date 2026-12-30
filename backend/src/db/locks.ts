/**
 * How a writer locks an object, and in what order.
 *
 * Its own module rather than a line in `db/index.ts`: that module builds the
 * pool, and every test of a curator write mocks it wholesale — a constant living
 * there would come back `undefined` inside those tests while the suite stayed
 * green. Nothing here imports `pg`, so any layer can read it.
 *
 * **Order first: the object, then its points and works.** An audit row's foreign
 * key reaches `experiences` even from a handler that never names it, so a writer
 * that took a point first and logged afterwards was holding one row and waiting
 * for the other.
 *
 * **Two places or more: a whole before its parts, the rest by id.** A writer
 * that locks more than one place locks them in one order
 * (`placeLockOrderSql`): the fewer wholes a place stands under, at any depth,
 * the earlier, and among places under as many wholes the lower id first. A
 * whole stands under fewer wholes than its parts, a loop of records aside
 * (`place_ancestors()`), so a site comes
 * before its parts whatever their ids, which is the order the site's run
 * needs (below); and since the order is one sort key, two writers locking
 * overlapping sets never take two of them the other way round. A part's id is
 * often lower than its site's: a place adopted as a component, or nested by a
 * curator, existed first. `lockTwoExperiences` (a curator's word on a part, a
 * merge, its undo and a merge proposal's answer), `lockPartsAndRegionKeys`,
 * `lockPlacesOfRecords` (a run's marks of missing, refused and admitted
 * records) and the writer of what a place shows (`settle_shown_values()`,
 * `db/init/17-shown-values.sql`) read it. The wholes above a place are read before the locks are taken, so a
 * part relation committed in between can leave two writers ordered by a
 * relation one of them no longer sees; Postgres ends such a cycle by aborting
 * one.
 *
 * Who it binds, exactly: **a transaction that locks a row of an existing object's
 * contents** — a serial site's part records or `experience_treasures`. Those
 * are the rows a lock-holder waits for, so they are the ones that can be the
 * far side of a cycle. Under it: every curator write that answers, corrects or
 * publishes a part or a work, and a World Heritage site's line writer, whose
 * transaction is the longest of them.
 *
 * What sits outside it is named rather than counted — a count above a list is
 * what goes stale when something joins the list below, which is how this
 * paragraph was wrong once already — and each is outside for its own reason
 * rather than by oversight:
 *
 * - `upsertVenueTreasures` writes each work in a transaction that locks that
 *   work and nothing else, links it on the pool with no `BEGIN`, and then
 *   retires the venue's curator pass. It holds one row at a time: it can wait
 *   for a lock, never be half of a cycle. The two writes to the
 *   venue's membership — the pass's decay and the held-proposal pointer — are
 *   the exception, and run in one transaction that takes the venue first,
 *   under the rule and for the reason the snapshot paragraph below gives: each
 *   chooses its rows by the membership's state. The transaction before that —
 *   `reconcileLinks` (ADR-0044), which restores and marks the venue's links in
 *   one `BEGIN` — is under the rule for exactly that reason, and takes the object
 *   first.
 * - `createManualExperience` inserts the object and then its point in one
 *   transaction, and takes no separate lock: its object is new, not existing,
 *   and the INSERT's own row lock *is* the "object first" the order asks for,
 *   since no other transaction can hold a row of an object that did not exist
 *   when it began. Outside the order's statement, then, but not outside the
 *   token: `insertCuratedExperience` hands back the token for that row lock,
 *   and the point insert that follows spends it like every other point write.
 *   With `museumOfCast` it writes existing places too, and takes the pairing
 *   key, the works' locks and their casts' first (`lockCastsWorks`,
 *   `castMuseum.ts`), as the cast writer does.
 * - Missing detection's mark (`flagMissingExperiences`), the picture repair's
 *   removal (`clearUnshowablePicture`) and the lines read from
 *   the OpenStreetMap layer (`writeLines`, `pathWriter.ts`) each write
 *   `experiences` in one statement on the pool, with no `BEGIN`. The
 *   statement's own row locks last only as long as it does — which is why none
 *   takes `lockExperience`'s token. The lines' statement locks its rows in id
 *   order. The removal writes the place's records too, their accepted
 *   picture (ADR-0287): it takes the place's row first and its records after,
 *   which is this order, so it waits for an object's lock and never holds a
 *   record that lock's holder is waiting for.
 * - The curator's region acts (`curationRegionController.ts`: assign,
 *   withdraw, reject, take a rejection back) are under the rule: each takes
 *   the place's object lock, then its region keys, then its rows
 *   (`standingIn`). The object lock holds off another curator's act and the
 *   keys another writer's placement (`refresh_place_regions()`), so the standing a row
 *   records as `before` is the one its write replaces (#863).
 * - `assignExperiencesToRegions` — the full rebuild of a world view, an
 *   admin's or the backend's own after a change of its regions — takes no
 *   object lock and reaches no point row: it shares every view's tree first
 *   (`VIEW_TREE_LOCK` below), then deletes the marks of the view's changes it
 *   sees (`region_change_marks`, ADR-0323), then takes every place's keys
 *   (`refresh_place_shape_regions()` calls `lock_place_regions()`), then
 *   writes where their ground lies (`experience_shape_regions`, which only
 *   placement writes, ADR-0207) and their `experience_regions` rows
 *   (`refresh_place_regions()`), in one transaction (#1152), seconds on the
 *   largest world view. Its reach into `experiences` is a key share,
 *   compatible with the mode below. A write of a region only ever adds a mark,
 *   so it waits for no rebuild and no other writer over it; the one other
 *   statement that deletes them, a world view's deletion, holds that view's
 *   tree alone, so it and the rebuild take turns before either has a mark.
 * - `settle_place_ground()` runs the same two statements at the commit of any
 *   write that moved a place, wrote a hand placement, closed or opened a
 *   region, or changed a world view's tree (#3351, `db/init/19-derived-at-commit.sql`), over the places it
 *   moved and the hand placements around it, after that writer's object
 *   locks. So it and the rebuild wait for each other in one direction only.
 * - `refresh_place_regions()` writes a place's rows of `experience_regions`,
 *   and those of the wholes it is a part of, from inside the writers above: placement
 *   calls it last, and the triggers that follow a record's gate and a part
 *   relation call it in the curator's own transaction, under the object's lock
 *   (ADR-0197). It takes no object lock: it locks the places it rewrites, one
 *   advisory key per place among 1,024 under 1197, in key order
 *   (`lock_place_regions()`), before it computes their rows, so a publish and
 *   a placement refreshing one whole take turns, and the later one computes
 *   with the earlier one's ground. The order is objects, then keys, then
 *   `experience_regions` rows. A refresh holding a key may wait for a row,
 *   so a writer that writes a place's row and then refreshes it in the same
 *   transaction takes the place's keys before the row: withdrawing a
 *   curator's row (`unassignExperienceFromRegion`) and a merge or its undo
 *   (`placeMerge.ts`, after both object locks). A key held is taken again at
 *   no wait. A refresh never waits for an object lock, since every writer
 *   takes its object locks before the writes that fire the triggers and
 *   placement takes none; a writer that writes a part's row after such a
 *   write takes the part's lock before it too (`lockPartsAndRegionKeys`,
 *   below). Once its keys are held it reads the places it
 *   reaches again, and takes the keys a part relation committed meanwhile
 *   adds. Two transactions that take keys out of order that way, or that each
 *   refresh twice with keys in different orders, can still meet in a cycle;
 *   Postgres aborts one, as with the identity registry's keys (ADR-0143).
 * - `refresh_whole_leaves()` writes the `whole_leaves` rows of a whole
 *   (ADR-0206), and the `whole_counted_places` rows of those wholes and of
 *   every whole below them, under the same keys: those of the places changed
 *   and of every whole above and below them at any depth, in key order, read
 *   again until the reach holds still, before it computes and writes its rows. So the order is the
 *   region refresh's, objects, then keys, then `whole_leaves` rows, and only
 *   it writes those rows. Its triggers fire before the region triggers on
 *   the same statement. A kind record's gate refreshes its place's leaves'
 *   rows as well, a reach that goes down (`with_leaves()`, #2862), so the
 *   record's leaf trigger first takes every key that refresh will take, in
 *   one ordered pass (`lock_place_regions()`), and then its own, which go only
 *   up: the region refresh after it takes none out of order. It follows a record in a whole
 *   (`trg_place_leaves_record_insert`), so every such record written takes
 *   its place's keys, and its wholes', inside the writer's transaction. `createManualExperience` takes only its
 *   new place's key, which another place's refresh may hold; it can wait for
 *   it and never be half of a cycle, since nothing waits for a place that did
 *   not exist. With `museumOfCast` it holds the keys of the works and their
 *   casts by then, so its new place's key comes out of order and can close a
 *   cycle: the database ends one of the two, and a curator whose save it was is
 *   told to try again (`castMuseumRefusal`). The site's run (`writeExperienceLocations`) is the longest such
 *   transaction, and after its point writes it names each part for its point,
 *   writing the parts' `experiences` rows (`followTheirRecords`); a curator
 *   holding a part and writing its point asks for the site's key. So the run
 *   takes its parts' locks, in the order above, and then in one ordered pass the
 *   keys of the site, its parts and every whole above any of them, before its
 *   first point write (`lockPartsAndRegionKeys`, `db/experienceWriter.ts`). A
 *   merge or its undo takes the same pair for both places, after both object
 *   locks, since its undo names their parts after moving their points, and
 *   a separation of a kind off a part takes it for the part, which it names
 *   for its line once its last kind has left (`membershipSeparation.ts`). A
 *   merge never takes a whole (ADR-0203), and it cannot cycle with a site's
 *   run: asked to merge a site with its own part, it locks the site first, as
 *   the run does, and refuses; merging a part with another place, it waits
 *   only for region keys, and the run takes those, and the part's rows, only
 *   once it has the part's lock, which the merge holds until it commits. A
 *   place the same transaction makes a part, after those locks, is written
 *   unlocked after keys; that cycle is the out-of-order one above, which
 *   Postgres ends by aborting one, and a run so aborted writes the site again
 *   at its next run.
 * - `parts_follow_records()` writes `experience_parts` from inside a write of
 *   a record in a whole (ADR-0198), so the refresh a part relation sets off
 *   runs in that record writer's transaction, after its object locks: the
 *   World Heritage run's `writeComponentLines` under the site's lock,
 *   which writes no `experience_regions` row before it, and a merge or its
 *   undo, whose record moves remake relations of both places, of the parts of
 *   either and of the wholes either is a part of. The merge takes the keys of
 *   all of those in one ordered pass before its first row (`lockPartsAndRegionKeys`),
 *   so every refresh its moves set off takes keys it already holds. The
 *   derivation itself takes no lock and writes a relation only under the
 *   object locks of the record's writer.
 * - A curator's word on a part (`partRecordController.ts`, #2118) refuses a
 *   loop and a chain over four places by reading `experience_parts` beyond
 *   the two places it locks, so two words on disjoint pairs could each pass
 *   and make a chain too deep together: with B→Z→C standing, A→B and C→D
 *   are four places each and take no region key in common, and both leave
 *   A→B→Z→C→D, five. Every
 *   such word takes one transaction-level key first (`PART_WORDS_LOCK`),
 *   after its two object locks and before the region keys, and reads the
 *   chains in the statement after it: a second word waits for the first and
 *   is judged on what it committed. One key serialises them all, since they
 *   are a curator's presses, seconds apart at most. No other writer takes it,
 *   and none waits for it while holding what a holder waits for: the holder's
 *   objects are locked before it, and the region keys after it are never
 *   held by a writer that then asks for an object. A list line moved to the
 *   place it names (`partLineController.ts`, #2527) is such a word over three
 *   places: their object locks in the place order (`lockPlaces`), then the
 *   key, then the three places' region keys.
 *
 * **Then the mode: `FOR NO KEY UPDATE`, not `FOR UPDATE`.** It self-conflicts, so
 * two writers on one object still serialise, and it still blocks an UPDATE or a
 * DELETE of the row — but it does *not* conflict with the `FOR KEY SHARE` a
 * foreign key takes on the parent, which is what an INSERT of a record or a
 * link needs while its own transaction holds the object. No
 * writer here changes a key column of `experiences`, so nothing gives up anything
 * it had.
 *
 * **And the snapshot: the lock in one statement, the read in the next.** In
 * READ COMMITTED a statement's snapshot is taken when it starts, before it
 * waits for a row lock, and once the lock is granted only the locked row is
 * re-read at its latest version (EvalPlanQual); a row of another table the
 * same statement joins or asks `EXISTS` of — a membership, a point — is still
 * the snapshot's. Measured on 2026-09-05: a `SELECT … FOR NO KEY UPDATE OF e`
 * that waited for a publish answered `false` to "has a membership of `e` been
 * passed?" after that publish had committed; the next statement on the same
 * connection answered `true`. So a writer that decides anything on a
 * membership under the object's lock takes the lock in a statement of its own
 * (`lockExperience`, `db/experienceWriter.ts`) and reads in
 * the next, whose snapshot postdates whatever the lock holder committed: the
 * object upsert's hold and `before` snapshot, and the curator's publish,
 * decline and admission verdict. On `main` the same reads were of the locked
 * row itself and were fresh; moving the state to `source_records`
 * (#822) is what made the second statement necessary. Folding the lock into
 * the writing statement's own sub-select is not the same thing: it waits, but
 * it chooses its rows under the pre-wait snapshot, and a membership a publish
 * moved into the `WHERE` during the wait is skipped outright — never having
 * qualified, it is never re-checked. Measured the same day: a decay written
 * that way updated 0 rows for a membership the publish had just passed; lock
 * first, then the same UPDATE, updated 1. So the treasure writer's pointer and
 * decay run in a transaction of their own that takes the museum first.
 *
 * In `db/` because the sync services take it too, and a service may not import
 * a controller module. The statements that take it are `lockExperience` and
 * `lockSourcedExperience` (`db/experienceWriter.ts`, ADR-0069), whose token a
 * write under the lock requires: the object's, its points' and its works'
 * alike, so the order above is one the curator's writes cannot break.
 */
export const OBJECT_LOCK = 'FOR NO KEY UPDATE';

/**
 * The order places are locked in, as `ORDER BY` terms over the place id `id`:
 * the fewer wholes above it the earlier, then the lower id. The rule above,
 * § Two places or more.
 */
export function placeLockOrderSql(id: string): string {
  return `(SELECT count(*) FROM place_ancestors(ARRAY[${id}])), ${id}`;
}

/**
 * The transaction-level advisory key every curator's word on a part takes
 * (`pg_advisory_xact_lock(PART_WORDS_LOCK, 0)`), after its object locks and
 * before the region keys: the order above, § A curator's word on a part.
 */
export const PART_WORDS_LOCK = 2118;

/**
 * The transaction-level advisory key of a world view's tree (#2833), as
 * `pg_advisory_xact_lock(VIEW_TREE_LOCK, <view id>)`. A hand placement lists
 * its record in every other view by that view's tree (ADR-0219 decision 7),
 * and a region edit lists again the places whose covering region it changes,
 * so the two are ordered on it:
 * - **an edit holds its own view's key alone** (`holdViewTree`,
 *   `db/regionWriter.ts`) before it locks a region row of the view:
 *   `lockRegion`, `lockSubtree`, `setRegionParent`, `retireRegions`, and
 *   `holdWorldViewTree` where a handler locks rows itself. A region made and
 *   a member written (an import's match, a review's accept) take it by a
 *   trigger before the row is touched (`hold_region_tree()`, `hold_member_tree()`): each lists
 *   places again at its commit, and would come to their keys with the
 *   region's row locked. Two such writes of one member row wait on the row
 *   itself first, so of two admins changing one member at once PostgreSQL may
 *   refuse the one;
 * - **a writer of a hand placement shares every view's key**, in id order
 *   (`shareViewTrees`), before any lock of its own: its regions, its places
 *   and a place's region keys. So does the full rebuild
 *   (`regionAssignmentService.ts`), which writes the same rows for every place.
 *
 * The key is the outermost lock on both sides. A placement writes rows that
 * name another view's regions, which takes a key share of each, so an edit
 * that locked a region row first and then waited for the key would wait in a
 * cycle with a placement that held the key and waited for the row. A placement
 * committed first is read by the edit; one waiting for an edit reads the tree
 * it committed. Shared keys never wait for each other, so placements still run
 * side by side; a placement waits only while a region edit, a rare admin act,
 * is open, and an edit only for the placements open when it starts.
 *
 * Every write that moves a place places it at its commit (#3351), and a write
 * of a part or a record refreshes regions in its statement, so any writer may
 * come to a region key. `share_view_trees()` (`db/init/09-placement.sql`) puts
 * the trees before the first one: `lock_place_regions()` and
 * `refresh_whole_leaves()` call it, and it shares none for a transaction that
 * holds a tree alone, the edit itself. An object lock may be held before the
 * trees, since an edit asks a place only for the key share `OBJECT_LOCK`
 * allows; so every lock of a place's row is that one, never `FOR UPDATE`.
 * The crowding recount's key (2201) is the innermost: `recount_crowding()`
 * places what the transaction moved before it takes that key.
 */
export const VIEW_TREE_LOCK = 2833;

/**
 * The near-places pairing's key (#2842): `pg_advisory_xact_lock(PAIRING_LOCK, 0)`.
 *
 * The drain (`drainPairing`, `mergeProposalFinder.ts`) takes it exclusive at
 * the start of each batch transaction, and every writer that could close a
 * cycle with a batch takes it shared at the start of its
 * own (`holdPairingShared`, `db/experienceWriter.ts`). A batch writes the
 * pairs of its places, the parts Wikidata's statements name or what lies
 * within what, whose triggers take the places' region keys and mark places,
 * or clears the marks of the places it paired (`experience_pairing_due`),
 * holding each row to its commit. A writer that holds a pair's row, a mark or
 * the places' keys and then wants another waits on the batch while the batch
 * waits on the writer:
 * a curator's answer or take-back holding the pair's row when its answer
 * trigger marks both places (`lies_within_answer_mark()`), and any writer that
 * takes region keys before it writes a record in a whole or a place's name or
 * pin. Under the key the two never overlap, so neither waits on the other.
 *
 * Who takes it shared: the writers of a pair's answer (a curator's answer,
 * its take-back, a no to lying within), the writers that take region keys
 * before they write a record in a whole (a curator's word on a part, a list
 * line moved, a merge and its undo, a separation, the World Heritage line
 * writer, the cast writer, a cast's museum added by hand). A pair's own advisory key (`merge_proposal:<id>`)
 * comes before it where a writer takes one: the drain never waits on that
 * key (`pg_try_advisory_xact_lock`), and an answer holds it as a session lock
 * across two transactions, so a take-back that held the shared key while it
 * waited on the pair could stall behind a drain that waits on the take-back.
 *
 * A curator's answer derives what lies within what for its two places at its
 * commit (`pair_answer_derives()`), under the key its writer took shared: it
 * writes rows of `experience_lies_within` alone, takes no region key and no
 * tree, and `settle_place_ground()` writes none of those rows, so the two run
 * at one commit in either order.
 *
 * A run's upsert takes it too, one item's transaction at a time: its triggers
 * mark the place and take its region keys, and a run that lost an item to a
 * deadlock would leave the place as it was until its next run, a month on.
 *
 * So does `npm run db:migrate`, exclusive, as the first statement of each
 * domain file it re-applies (`reapply_domain_file`, `scripts/db-migrate.sh`,
 * #2995): a file drops and re-creates triggers on the tables a batch reads and
 * writes, and under the key it waits for the batch rather than deadlocking with
 * it. The runner reads the key from the declaration below, so it stays one line
 * of that shape.
 *
 * Who does not: a curator's edit and a publish, whose region keys come only
 * from the triggers of the statement that marks, which marks first and holds
 * no key across statements before it; placement and the region acts, which
 * mark no place; and the single-statement writers above. Such a writer and a
 * batch that writes a statement's part on one of its places can still meet
 * in a cycle; Postgres ends it by aborting one: the drain's batch rolls back
 * with its marks kept and is redone by the next drain, and a curator's write
 * answers an error the curator can give again.
 *
 * After the view trees: whoever takes this key, shared or alone, shares every
 * view's tree first (`VIEW_TREE_LOCK`, above), since its writes come to region
 * keys and so to the trees. A holder of this key that asked for the trees
 * later would wait for a waiting edit, the edit for a writer that holds the
 * trees, and that writer for this key; one order on every path rules that out.
 *
 * A batch holds it for one batch only (`PAIRING_BATCH`), never across the
 * drain, so a curator's answer waits at most one batch. One drain at a time
 * is the drain's own session key, `(PAIRING_LOCK, 1)`, which no writer takes;
 * the database lane takes it once before its first spec, to wait for the test
 * stack's drain at boot (`dbLane.globalSetup.ts`).
 */
export const PAIRING_LOCK = 2842;
