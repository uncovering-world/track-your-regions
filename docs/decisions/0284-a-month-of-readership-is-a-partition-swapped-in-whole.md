# ADR-0284: A month of readership is a partition, folded into a table of its own and swapped in whole

**Date:** 2026-12-22
**Status:** Accepted
**Issue:** [#3322](https://github.com/uncovering-world/track-your-regions/issues/3322)

---

## Context

Readership (ADR-0055) is one row per Wikidata item, Wikipedia edition and month: 114 million rows over
twelve months on the development database. Every month is folded again each time a new copy of the
redirects is swapped in, so a refold replaces the whole table, a month at a time.

A month was replaced by deleting its nine or so million rows and inserting as many, in one
transaction. Nothing cleared the dead rows between two months, so each month left the table and its
key larger for the next. During the refold of 21 and 22 December 2026:

- **The fold slowed down.** A month took 6.5 minutes right after the key was rebuilt and 17.5 minutes
  three months later, while the key grew from 4.4 to 7.2 GB. Before any rebuild a month took about 28.
- **The reads slowed down.** The new rows landed wherever there was room, so the table lost its order
  by item. The read of every item over a bar (`readAtLeast`) took 48 minutes in the Archaeology run.
  With an index that holds the views it took 24 seconds.

A reader has to see each month whole at every moment, the old one or the new one.

## Decision

**1. `readership_months` is partitioned by month, and a month is replaced by swapping its partition.**
- A build writes the month into a table of its own, `readership_months_2026_09_next`, in order of item
  and edition. It builds the key once the table is full, and runs `VACUUM (FREEZE, ANALYZE)` on it.
- One short transaction drops the old partition, attaches the new one and records the file the month
  came from. No row is deleted, so no month leaves anything behind for the next.
- Dropping a month is dropping its partition.

**2. The key carries the views:** `PRIMARY KEY (item, site, month) INCLUDE (views, mobile)`. Every read
of a year but the burst flag's sums the views, the automated-traffic check sums the phone's beside them,
and each reads the key alone. The index on the month goes, since the partition is the month.

**3. A swap that waits holds other readers up for seconds at most.** Dropping a partition locks the
whole table. The swap waits for the runs as every copy's swap does (ADR-0195), then gives its lock up
after a few seconds where some other query still reads the year, and the build tries again later.
Without the limit, every reader that came after the swap would wait behind it for as long as that
query ran.

**4. The partitions are `UNLOGGED` and the table they make up is not.** They stay in the `workbench`
schema (ADR-0124), and a crash empties them together with the record of the months kept, as before.
PostgreSQL 18 refuses an unlogged partitioned table, and it holds no row that could be logged.

## Alternatives Considered

Measured on 22 December 2026 in a throwaway PostgreSQL 17 at a tenth of the size: about a million rows a
month, twelve months folded twice through the build's own code.

| | Before: rows deleted and inserted | One table, the key with the views, `VACUUM` after each month | Partitions |
|---|---|---|---|
| Folding a month into an empty year, seconds | 12 to 15 | 14 to 33 | 10 to 11 |
| Folding a month again, seconds | 22 to 47 | 30 to 58, the `VACUUM` among them | 10 to 12 |
| Rows and indexes before the refold, MB | 1518 | 1662 | 1420 |
| Rows and indexes after it, MB | 2059 | 1889 | 1420 |
| Every item over a bar (`readAtLeast`), first read and later ones, seconds | 51; 35 and 20 | 18; 12 and 2.7 | 6.5; 6.3 and 6.2 |
| Readers at a rank (`readersAtRank`), later reads, seconds | 3.4 and 3.0 | 2.5 and 2.9 | 2.4 and 2.0 |
| 5,000 items' readers (`readWorks`), later reads, seconds | 2.2 and 0.24 | 0.06 and 0.08 | 0.41 and 0.26 |
| 5,000 items' bursts (`burstsAmong`), later reads, seconds | 0.25 and 0.26 | 0.31 and 0.39 | 0.54 and 0.40 |

Other work ran on the machine, so a difference of a few tens of percent says nothing. At this size the
way before is about twice as slow on a refold but does not climb from month to month: the climb is what
the development database showed, where the table is larger than the memory. Its growth shows at both sizes.

| Option | Why rejected |
|--------|-------------|
| One table with the views in its key, and a `VACUUM` after every month | The least change, and its reads are as good or better once in memory. But a month still inserts its rows into one key shared by the whole year, so a refold stays about three times slower, and the key kept growing through the refold: 808 MB before it, 962 after. A month's old rows and its new ones stand in the table together, and the rows lose their order by item |
| Partitions with the three columns in the key and nothing beside them | The key takes a fifth less room, 463 MB against 567, but every read goes to the rows: 5,000 items' readers took 0.8 to 1.3 seconds and every item over a bar 7 to 10. With `views` alone the key is as large as with both, since PostgreSQL rounds an entry's size up |
| `REINDEX` or `CLUSTER` after a refold | Puts right what the refold did only once it is over: the months slow down all the same. `CLUSTER` keeps every reader out while it rewrites the whole year |
| Delete and insert, with the build's rows sorted | The dead rows are the cause, and sorting leaves them |
| `DETACH PARTITION CONCURRENTLY` before the drop, which takes a weaker lock | It cannot run inside a transaction, so between the detach and the attach a reader would see a year without the month |
| Swap a whole new year at once, as the other copies do | Takes the room of two years, and shows a reader nothing until the twelfth month is folded |

## Consequences

**Positive:**
- The twelfth month of a refold takes as long as the first, and the table ends a refold at the size it
  began.
- The rows stay in order of item, and the reads of a whole year no longer go to them at all.
- A fold holds no lock the readers meet. The swap that does takes milliseconds.

**Negative / Trade-offs:**
- **A month being folded takes its own room twice**, about 1.2 GB on the development database, until the
  swap drops the old one.
- **The key is about a fifth larger** for the two columns it carries. Without the index on the month,
  the indexes together come out no larger than they were.
- **A read of the whole year in order of item merges twelve partitions**, and a read of some items asks
  twelve keys. Both are slower than one index in memory that holds the whole year.
- **Nothing can be inserted into a month that has no partition**, so a spec that writes readership's
  rows itself makes its months first (`monthTables.fixtures.ts`).
- **PostgreSQL keeps no statistics of a partitioned table by itself**, so the build vacuums and
  analyzes it once it ends.

## References

- Related ADRs: ADR-0055 (what readership is), ADR-0124 (the workbench schema), ADR-0195 (no swap lands
  under a run), ADR-0227 (the schema's files)
- Related docs: `docs/tech/dumps.md` § Readership
- Issue: #3322
