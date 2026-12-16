# ADR-0262: The review queue keeps an admin's keys between reads, and a write marks them stale

**Date:** 2026-12-17
**Status:** Accepted
**Built by:** #2728

---

## Context

The review queue is one union of every open question's keys, ordered and paged across all of them (ADR-0051, `reviewQueueKeys.ts`). Every read of the review page, its map and its article leads built that union again. On the development catalogue on 2026-12-16 it held 2,264 keys:

- `GET /review/queue` answered in 424–521 ms (median about 450) over six loads;
- the keys-and-facets statement alone took 296–394 ms;
- one branch, *waiting*, took 129 ms, and four others 21–54 ms each.

Since #2725 a curator's answer no longer waits on the read, but every first load and every change of filter still paid for it. On 2026-12-16 the union read 27 tables, and its question for one kind of row is spelled once (`reviewQueuePredicates.ts`), so a second statement of any branch is ruled out (ADR-0051 decision 2).

A curator of some sources or regions sees the union under a scope that sits inside its branches: the *waiting* key folds a place's memberships into one row after the scope has dropped the ones outside it. An admin sees it with every scope true. The maintainer and every admin read the queue as admins.

The database and the application divide this work by a line the maintainer set on 2026-11-22: the database keeps derived state and the marks of what is due, and TypeScript opens the questions.

## Decision

1. **An admin's keys are kept in a table, `review_queue_admin_keys`.** It holds what the union selects with every scope true, and an admin's read takes its keys from it. A curator with a narrower scope reads the union live, as before.
2. **A write marks the kept keys stale.** A statement-level trigger, `review_queue_marks_dirty()`, sits on every table the union reads. It inserts one row into `review_queue_dirty` per writing transaction, guarded by a transaction-local flag. It takes no lock that another writer waits on. The keys also follow the union's SQL, which a deploy can change without writing a table, so every backend start puts a mark too (`markKeptKeysStale`, `bootWriters.ts`).
3. **The first admin read after a mark builds the keys again, from the same union.** A read-only preview (`PREVIEW_READ_ONLY`), which cannot write, reads the union live instead. The rebuild (`freshAdminKeys`, `reviewQueueKept.ts`) holds a session advisory lock. In one REPEATABLE READ snapshot it deletes the marks that snapshot sees, replaces the keys and commits. A write committing during the rebuild keeps its mark, and the next read builds again. Every read until the next write takes the keys as they stand.
4. **The list of marked tables is the union's own plan.** `reviewQueueKept.db.test.ts` reads every relation the admin union's `EXPLAIN` names, and every table a SQL function it calls reads. It fails unless the marked tables are exactly those.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Triggers that keep each key themselves, per row | Each of the 18 kinds' questions would be stated a second time in PL/pgSQL, beside `reviewQueuePredicates.ts`, against ADR-0051 decision 2. Each table would need its own rule for which keys a row reaches. |
| A version counter on one row, bumped at commit (as `tile_version` is, ADR-0075) | Every writing transaction would update one row and wait on every other. A run's transaction of minutes would hold back every curator's answer. |
| A sequence as the version | `nextval` is not transactional. A rebuild could record a version whose write had not committed yet, and keep keys that miss it until the next write. |
| Making the slow branches faster | Making *waiting*, *merge-proposals*, *sources* and the two approximate-point branches fast would still leave a union of about 150 ms on every read, and each new kind adds its own. |
| Keeping every curator's keys | The scope folds memberships inside the union, so the kept rows would have to carry each membership's scope and fold again on read. That is a second statement of the waiting key. The curators with a narrow scope are few, and their read stays as it was. |

## Consequences

**Positive:**
- An admin's read after the first one takes the keys from a table of a few thousand rows, instead of building them from every table the union reads.
- The kept keys are built from the same statement as the live union, and every kind's question is stated once (`reviewQueuePredicates.ts`), so a rebuild holds what the union held in its snapshot. The cards are read in later statements, as they were before: a write between the keys and the cards can still show a card's state newer than its key's, as it could with the live union.
- A table the union starts reading fails the coverage test until it carries the trigger.

**Negative / Trade-offs:**
- The read after a write pays for the union as before, and once for the write of the kept keys. During a run, which writes all the time, nearly every read rebuilds, and the rebuilds are taken one after another under the lock: two admin reads at once (the list and its map's names, or two admins) wait for each other. A reader that waited does not take the keys the other just built, since that snapshot may predate a write the reader itself committed. Whether this costs enough to change is for the measurement #2728 asks for on the development stack after the merge.
- Every table the union reads carries one more statement-level trigger, and each writing transaction inserts one row into `review_queue_dirty`.
- An admin's read may write: the endpoint is a GET that can replace the kept keys.
- A table read only inside a PL/pgSQL function's dynamic SQL would escape the coverage test, which follows the functions the union calls, and the functions those call, through their bodies. None of them builds SQL at run time.

## References

- Related ADRs: ADR-0051 (one list of dated questions), ADR-0075 (the tile version bump), ADR-0124 (every table declares its tier), ADR-0227 (domain files)
- Related docs: `docs/tech/experiences.md` § Review Queue, `db/init/14-review-queue.sql`
- PR / issue: #2728
