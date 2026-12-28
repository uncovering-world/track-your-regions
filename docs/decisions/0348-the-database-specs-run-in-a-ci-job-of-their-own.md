# ADR-0348: The database specs run in a CI job of their own

**Date:** 2026-12-28
**Status:** Accepted

---

## Context

[ADR-0063](0063-sql-whose-correctness-is-a-row-set-is-tested-on-postgres.md) decision 4 made the
database-backed specs a second step of the `E2E Smoke` job, on the stack its first step had stood up.
The lane then took about 3 minutes, and sharing the stack cost nothing.

By 28 December 2026 the specs took 11 to 20 minutes over 18 passing runs of the merge queue, after 4 to
6 for the smoke step. On run 52335772571 a slow checkout put the job past its 30 minutes. It was
cancelled with every spec that had run passing, and the merge queue threw the pull request out (#3784).

## Decision

This narrows ADR-0063 decision 4. Its first three decisions stand, and so does the lane's place in the
gate map as a `stack`-tier gate with an output key of its own.

**1. The lane is a job, `db-specs` (`Database Specs`), beside `E2E Smoke`.** It stands up, seeds and
takes down a stack of its own, and has its own time limit. Its key, `job_db_specs`, starts the job, so
the containment `scripts/gates.test.mjs` pinned between the step's key and `job_smoke` has nothing left
to guard and is gone.

**2. The job is a required check of `main`.** As a step it held a merge through `E2E Smoke`; as a job
it does so only under its own name.

**3. It is one job, not a matrix of parts.** A skipped matrix reports under its unexpanded name, so its
parts could not be required.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Raise the smoke job's limit | The two lanes do not depend on one another, and a pull request would go on waiting for the sum of them |
| Move the specs into `SQL Database Checks`, which is required already | That job stands up no stack and answers for other inputs; a change to the SQL gate alone would start the specs |
| Cut the specs into a matrix | Its parts could not be required checks, and the specs share one database |

## Consequences

**Positive:**
- The merge queue waits for the slower of the two lanes and not for their sum
- A slow lane fails under its own name

**Negative / Trade-offs:**
- A second stack is built and started, about 2 more runner-minutes a run
- The lane is one job however long it grows: past 25 minutes it has to be made shorter

## References

- Related ADRs: [ADR-0062](0062-a-gate-runs-only-when-its-inputs-changed.md), [ADR-0063](0063-sql-whose-correctness-is-a-row-set-is-tested-on-postgres.md)
- `docs/tech/gates.md` § The job graph
